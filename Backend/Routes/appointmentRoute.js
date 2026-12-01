const express = require('express');
const Appointment = require('../model/appointment');
const Patient = require('../model/patient');
const Doctor = require('../model/doctor');
const { requireMedicalRecordsAuth } = require('../middleware/medicalRecordsAuth');
const { generateAvailableSlots, markExpiredAppointments } = require('../utils/appointmentScheduling');
const {
    emitAppointmentUpdate,
    emitDoctorAvailabilityUpdate,
} = require('../utils/appointmentEvents');

const router = express.Router();

function localDateKey(value, timeZone) {
    try {
        return new Intl.DateTimeFormat('en-CA', {
            timeZone: timeZone || 'UTC', year: 'numeric', month: '2-digit', day: '2-digit',
        }).format(new Date(value));
    } catch {
        return new Date(value).toISOString().slice(0, 10);
    }
}

async function addTokenNumbers(appointments) {
    const doctorUsernames = [...new Set(appointments.map((appointment) => appointment.doctorUsername))];
    if (!doctorUsernames.length) return appointments;
    const scheduled = await Appointment.find({
        doctorUsername: { $in: doctorUsernames },
        status: { $in: ['Scheduled', 'Pending', 'Ongoing'] },
        scheduledStart: { $type: 'date' },
    }).select('_id doctorUsername scheduledStart timeZone').lean();
    const queues = new Map();
    for (const appointment of scheduled) {
        const key = `${appointment.doctorUsername}|${localDateKey(appointment.scheduledStart, appointment.timeZone)}`;
        queues.set(key, [...(queues.get(key) || []), appointment]);
    }
    for (const queue of queues.values()) queue.sort((first, second) => new Date(first.scheduledStart) - new Date(second.scheduledStart));
    return appointments.map((appointment) => {
        const item = appointment.toObject ? appointment.toObject() : appointment;
        if (!item.scheduledStart || !['Scheduled', 'Pending', 'Ongoing'].includes(item.status)) return item;
        const key = `${item.doctorUsername}|${localDateKey(item.scheduledStart, item.timeZone)}`;
        const tokenNumber = (queues.get(key) || []).findIndex((queued) => queued._id.toString() === item._id.toString()) + 1;
        return { ...item, tokenNumber: tokenNumber || null };
    });
}

async function getDoctorSlots(doctor) {
    const now = new Date();
    const end = new Date(now.getTime() + 31 * 24 * 60 * 60 * 1000);
    const booked = await Appointment.find({
        doctorUsername: doctor.username,
        status: { $in: ['Scheduled', 'Pending', 'Ongoing'] },
        scheduledStart: { $lt: end },
        scheduledEnd: { $gt: now },
    }).select('scheduledStart scheduledEnd status').lean();
    return generateAvailableSlots(
        doctor.appointmentAvailability || {},
        booked,
        now,
        31
    );
}

router.post('/book', requireMedicalRecordsAuth, async (req, res) => {
    try {
        const { doctorUsername, reason, mode } = req.body;
        if (typeof doctorUsername !== 'string' || !doctorUsername.trim()) {
            return res.status(400).json({ error: 'Choose a doctor for your consultation request.' });
        }

        const [patient, doctor] = await Promise.all([
            Patient.findOne({
                _id: req.medicalRecordsUser._id,
                deletionScheduledFor: null,
            }),
            Doctor.findOne({
                username: doctorUsername,
                deletionScheduledFor: null,
            }),
        ]);
        if (!patient || !doctor) {
            return res.status(404).json({
                error: 'An active patient and doctor account are required to book.',
            });
        }
        const isBlocked = (patient.blockedDoctors || []).some(
            (entry) => entry.doctorUsername === doctor.username
        );
        if (isBlocked) {
            return res.status(403).json({
                error: 'You have blocked this doctor. Unblock them in Settings to book a consultation.',
            });
        }

        const appointment = new Appointment({
            patientUsername: patient.username,
            patientMail: patient.mailid || '',
            doctorUsername: doctor.username,
            doctorName: `Dr. ${doctor.displayName || doctor.username}`,
            specialty: doctor.specialty || 'General Consultation',
            slot: '',
            scheduledStart: null,
            scheduledEnd: null,
            timeZone: doctor.appointmentAvailability?.timeZone || '',
            reason: typeof reason === 'string' && reason.trim()
                ? reason.trim().slice(0, 500)
                : 'General Wellness & Health Consultation',
            mode: typeof mode === 'string' ? mode.slice(0, 80) : 'HD Video Consultation',
            shareWellnessData: req.body.shareWellnessData === true,
            shareMedicalRecords: req.body.shareMedicalRecords === true,
            consentVersion: 1,
            status: 'Requested',
        });

        await appointment.save();
        emitAppointmentUpdate(req, appointment, 'booked');
        return res.status(201).json({
            message: 'Consultation request sent. Your doctor will choose the appointment time.',
            appointment,
        });
    } catch (error) {
        console.error('Failed to book consultation:', error);
        return res.status(500).json({ error: 'Failed to book consultation.' });
    }
});

router.patch('/:appointmentId/clinician-checklist/:itemId', requireMedicalRecordsAuth, async (req, res) => {
    try {
        const status = req.body?.status;
        if (!['pending', 'in-progress', 'done'].includes(status)) {
            return res.status(400).json({ error: 'Choose Pending, In progress, or Done.' });
        }
        const appointment = await Appointment.findOne({
            _id: req.params.appointmentId,
            patientUsername: req.medicalRecordsUser.username,
            consentVersion: 1,
        });
        if (!appointment) return res.status(404).json({ error: 'Care plan not found.' });
        const checklist = appointment.womensHealthPlan?.checklist || [];
        const item = checklist.find((entry) => entry.id === req.params.itemId);
        if (!item) return res.status(404).json({ error: 'Checklist item not found.' });
        item.status = status;
        appointment.womensHealthPlan.checklist = checklist;
        await appointment.save();
        emitAppointmentUpdate(req, appointment, 'clinician-checklist-updated');
        return res.status(200).json({ womensHealthPlan: appointment.womensHealthPlan });
    } catch (error) {
        console.error('Failed to update clinician checklist:', error);
        return res.status(500).json({ error: 'Could not update the checklist item.' });
    }
});

router.post('/:appointmentId/join', requireMedicalRecordsAuth, async (req, res) => {
    try {
        await markExpiredAppointments({
            _id: req.params.appointmentId,
            patientUsername: req.medicalRecordsUser.username,
        });
        const appointment = await Appointment.findOne({
            _id: req.params.appointmentId,
            patientUsername: req.medicalRecordsUser.username,
        });
        if (!appointment) return res.status(404).json({ error: 'Appointment not found.' });
        if (!['Scheduled', 'Pending', 'Ongoing'].includes(appointment.status)) {
            return res.status(409).json({ error: `This appointment is ${appointment.status.toLowerCase()}.` });
        }

        const now = Date.now();
        if (
            appointment.scheduledStart &&
            now < new Date(appointment.scheduledStart).getTime() - 15 * 60 * 1000
        ) {
            return res.status(409).json({ error: 'The call can be joined 15 minutes before its scheduled start.' });
        }
        if (
            appointment.scheduledEnd &&
            now > new Date(appointment.scheduledEnd).getTime() + 10 * 60 * 1000
        ) {
            appointment.status = 'Missed';
            appointment.missedAt = new Date();
            await appointment.save();
            emitAppointmentUpdate(req, appointment, 'missed');
            return res.status(409).json({ error: 'The grace period has ended. Ask the doctor to reschedule.' });
        }

        const joinedAt = new Date();
        appointment.patientJoinedAt = joinedAt;
        if (appointment.doctorJoinedAt && ['Scheduled', 'Pending'].includes(appointment.status)) {
            const previousStatus = appointment.status;
            appointment.status = 'Ongoing';
            appointment.statusHistory = [
                ...(appointment.statusHistory || []),
                {
                    previousStatus,
                    nextStatus: 'Ongoing',
                    changedAt: joinedAt,
                    changedBy: req.medicalRecordsUser.username,
                    reason: 'Patient joined consultation call',
                },
            ].slice(-50);
        }
        await appointment.save();
        emitAppointmentUpdate(req, appointment, 'joined');
        return res.status(200).json({ message: 'Appointment join recorded.', appointment });
    } catch (error) {
        console.error('Failed to record patient appointment join:', error);
        return res.status(500).json({ error: 'Could not join this appointment.' });
    }
});

router.patch('/:appointmentId/cancel', requireMedicalRecordsAuth, async (req, res) => {
    try {
        const patientUsername = req.medicalRecordsUser.username;
        await markExpiredAppointments({
            _id: req.params.appointmentId,
            patientUsername,
        });

        const appointment = await Appointment.findOne({
            _id: req.params.appointmentId,
            patientUsername,
        });
        if (!appointment) return res.status(404).json({ error: 'Appointment not found.' });
        if (!['Requested', 'Scheduled', 'Pending'].includes(appointment.status)) {
            return res.status(409).json({
                error: `A ${appointment.status.toLowerCase()} appointment cannot be cancelled.`,
            });
        }

        const changedAt = new Date();
        if (appointment.scheduledStart && new Date(appointment.scheduledStart) <= changedAt) {
            return res.status(409).json({
                error: 'An appointment cannot be cancelled after its scheduled start time.',
            });
        }
        if (appointment.patientJoinedAt || appointment.doctorJoinedAt) {
            return res.status(409).json({
                error: 'An appointment that has already been joined cannot be cancelled.',
            });
        }

        const previousStatus = appointment.status;
        appointment.status = 'Cancelled';
        appointment.cancelledAt = changedAt;
        appointment.doctorArchivedAt = null;
        appointment.statusHistory = [
            ...(appointment.statusHistory || []),
            {
                previousStatus,
                nextStatus: 'Cancelled',
                changedBy: patientUsername,
                changedAt,
            },
        ].slice(-50);
        await appointment.save();

        emitAppointmentUpdate(req, appointment, 'patient-cancelled');
        emitDoctorAvailabilityUpdate(req, appointment.doctorUsername);

        return res.status(200).json({
            message: 'Appointment cancelled. Your doctor has been notified.',
            appointment,
        });
    } catch (error) {
        console.error('Failed to cancel patient appointment:', error);
        return res.status(500).json({ error: 'Failed to cancel this appointment.' });
    }
});

router.patch('/:appointmentId/archive', requireMedicalRecordsAuth, async (req, res) => {
    try {
        if (typeof req.body.archived !== 'boolean') {
            return res.status(400).json({ error: 'Choose whether to archive or restore this appointment.' });
        }
        const appointment = await Appointment.findOne({
            _id: req.params.appointmentId,
            patientUsername: req.medicalRecordsUser.username,
        });
        if (!appointment) return res.status(404).json({ error: 'Appointment not found.' });
        if (!['Completed', 'Cancelled', 'Missed'].includes(appointment.status)) {
            return res.status(409).json({ error: 'Only completed, cancelled, or missed appointments can be archived.' });
        }
        appointment.patientArchivedAt = req.body.archived ? new Date() : null;
        await appointment.save();
        emitAppointmentUpdate(req, appointment, req.body.archived ? 'patient-archived' : 'patient-restored');
        return res.status(200).json({
            message: req.body.archived ? 'Appointment archived.' : 'Appointment restored.',
            appointment,
        });
    } catch (error) {
        console.error('Failed to archive patient appointment:', error);
        return res.status(500).json({ error: 'Failed to update appointment archive.' });
    }
});

router.delete('/:appointmentId', requireMedicalRecordsAuth, async (req, res) => {
    try {
        const appointment = await Appointment.findOne({
            _id: req.params.appointmentId,
            patientUsername: req.medicalRecordsUser.username,
        });
        if (!appointment) return res.status(404).json({ error: 'Appointment not found.' });
        if (!['Completed', 'Cancelled', 'Missed'].includes(appointment.status)) {
            return res.status(409).json({ error: 'Only completed, cancelled, or missed appointments can be removed.' });
        }
        appointment.patientDeletedAt = new Date();
        await appointment.save();
        emitAppointmentUpdate(req, appointment, 'patient-deleted');
        return res.status(200).json({ message: 'Appointment removed from your portal.' });
    } catch (error) {
        console.error('Failed to remove patient appointment:', error);
        return res.status(500).json({ error: 'Failed to remove this appointment.' });
    }
});

router.get('/patient/:patientUsername', requireMedicalRecordsAuth, async (req, res) => {
    try {
        if (req.medicalRecordsUser.username !== req.params.patientUsername) {
            return res.status(403).json({ error: 'You can only view your own appointments.' });
        }

        await markExpiredAppointments({ patientUsername: req.medicalRecordsUser.username });
        const blockedDoctorUsernames = (req.medicalRecordsUser.blockedDoctors || [])
            .map((entry) => entry.doctorUsername)
            .filter(Boolean);
        const query = {
            patientUsername: req.medicalRecordsUser.username,
            patientDeletedAt: null,
            ...(blockedDoctorUsernames.length
                ? { doctorUsername: { $nin: blockedDoctorUsernames } }
                : {}),
        };
        const appointments = await Appointment.find(query)
            .select('-patientAlias')
            .sort({ scheduledStart: -1, createdAt: -1 });

        return res.status(200).json({ appointments: await addTokenNumbers(appointments) });
    } catch (error) {
        console.error('Failed to fetch patient appointments:', error);
        return res.status(500).json({ error: 'Failed to fetch patient appointments.' });
    }
});

module.exports = router;
