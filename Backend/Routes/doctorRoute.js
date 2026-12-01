const express = require('express');
const bcrypt = require('bcrypt');
const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');
const Doctor = require('../model/doctor');
const Patient = require('../model/patient');
const Appointment = require('../model/appointment');
const MedicalRecord = require('../model/medicalRecord');
const DoctorFeedback = require('../model/doctorFeedback');
const AdminMessage = require('../model/adminMessage');
const sendMail = require('../nodemailer/sentMail');
const { requireDoctorAuth, createDoctorAccessToken } = require('../middleware/medicalRecordsAuth');
const {
    generateAvailableSlots,
    isValidTimeZone,
    markExpiredAppointments,
} = require('../utils/appointmentScheduling');
const {
    emitAppointmentUpdate,
    emitDoctorAvailabilityUpdate,
} = require('../utils/appointmentEvents');
const {
    resolveDateKey,
    startCurrentWellnessDay,
} = require('../utils/fitnessTelemetry');

const router = express.Router();

function sanitizeDoctor(doc) {
    if (!doc) return null;
    return {
        username: doc.username,
        displayName: doc.displayName || `Dr. ${doc.username}`,
        mailid: doc.mailid,
        role: 'doctor',
        gender: doc.gender || '',
        profilePic: doc.profilePic || '',
        specialty: doc.specialty || 'Internal Medicine & Preventive Care',
        qualifications: doc.qualifications || 'MBBS, MD',
        licenseNumber: doc.licenseNumber || '',
        consultationFee: doc.consultationFee || '$45 / session',
        verifiedDoctor: Boolean(doc.verifiedDoctor),
        appointmentAvailability: doc.appointmentAvailability || {
            timeZone: 'UTC',
            slotDurationMinutes: 30,
            weeklyAvailability: [],
        },
    };
}

function validPassword(password) {
    return typeof password === 'string' &&
        password.length >= 8 &&
        Buffer.byteLength(password, 'utf8') <= 72;
}


router.post('/register', async (req, res) => {
    try {
        const {
            username,
            mailid,
            password,
            gender,
            displayName,
            specialty,
            qualifications,
            licenseNumber,
            consultationFee,
        } = req.body;

        if (!username || !mailid || !password) {
            return res.status(400).json({ error: 'Username, email, and password are required.' });
        }

        if (!validPassword(password)) {
            return res.status(400).json({ error: 'Password must be between 8 and 72 characters.' });
        }

        const normalizedUsername = username.trim();
        const normalizedEmail = mailid.trim().toLowerCase();

        
        const [existingDoctor, existingPatient] = await Promise.all([
            Doctor.findOne({ $or: [{ username: normalizedUsername }, { mailid: normalizedEmail }] }),
            Patient.findOne({ $or: [{ username: normalizedUsername }, { mailid: normalizedEmail }] }),
        ]);

        if (existingDoctor || existingPatient) {
            return res.status(400).json({ error: 'An account with that username or email already exists.' });
        }

        const hashedPassword = await bcrypt.hash(password, 10);
        const otp = crypto.randomInt(100000, 999999);
        const otpHash = await bcrypt.hash(String(otp), 10);

        const newDoctor = new Doctor({
            username: normalizedUsername,
            displayName: displayName ? displayName.trim() : `Dr. ${normalizedUsername}`,
            mailid: normalizedEmail,
            password: hashedPassword,
            gender: gender || '',
            role: 'doctor',
            specialty: specialty?.trim() || 'Internal Medicine & Preventive Care',
            qualifications: qualifications?.trim() || 'MBBS, MD',
            licenseNumber: licenseNumber?.trim() || '',
            consultationFee: consultationFee?.trim() || '$45 / session',
            verifiedDoctor: true,
            isVerified: false,
            otp,
            otpHash,
            otpPurpose: 'verification',
            otpExpiry: new Date(Date.now() + 10 * 60 * 1000),
            otpAttempts: 0,
        });

        await newDoctor.save();

        try {
            await sendMail(newDoctor.mailid, otp, 'verification');
        } catch (mailErr) {
            await Doctor.deleteOne({ _id: newDoctor._id }).catch(() => {});
            console.error('Failed to send registration OTP email to doctor:', mailErr);
            return res.status(500).json({ error: 'Registration failed: could not send verification email. Please try again.' });
        }

        return res.status(201).json({
            message: 'Doctor account registered successfully. Please verify your email with the OTP sent.',
            user: sanitizeDoctor(newDoctor),
            requiresVerification: true,
        });
    } catch (err) {
        console.error('Doctor register error:', err);
        return res.status(500).json({ error: 'Registration failed. Please try again.' });
    }
});


router.post('/login', async (req, res) => {
    try {
        const { username, password } = req.body;
        if (!username || !password) {
            return res.status(400).json({ error: 'Username or email and password are required.' });
        }

        const normalized = username.trim();
        let doctor = await Doctor.findOne({
            $or: [{ username: normalized }, { mailid: normalized.toLowerCase() }],
        });

        if (!doctor) {
            return res.status(404).json({ error: "User doesn't exist, register instead" });
        }

        if (doctor.removedByAdmin) {
            return res.status(403).json({
                error: 'This doctor account was removed by an administrator. Contact platform administration to restore it.',
                code: 'ACCOUNT_REMOVED_BY_ADMIN',
            });
        }

        if (doctor.deletionScheduledFor) {
            if (doctor.deletionScheduledFor > new Date()) {
                return res.status(403).json({
                    error: 'This account is scheduled for deletion. Would you like to restore it?',
                    code: 'ACCOUNT_PENDING_DELETION',
                    pendingDeletion: true,
                    username: doctor.username,
                    role: 'doctor',
                });
            }
            return res.status(403).json({
                error: 'This account has been permanently deleted.',
                code: 'ACCOUNT_DELETED',
            });
        }

        if (doctor.isVerified === false) {
            return res.status(403).json({
                error: 'Please verify your email address before signing in. Check your inbox for the OTP code.',
                unverified: true,
                username: doctor.username,
                mailid: doctor.mailid,
                role: 'doctor',
            });
        }

        const isMatch = await bcrypt.compare(password, doctor.password);
        if (!isMatch) {
            return res.status(401).json({ error: 'Incorrect password. Please try again.' });
        }

        const token = createDoctorAccessToken(doctor);
        return res.status(200).json({
            message: 'Signed in as clinician successfully.',
            user: sanitizeDoctor(doctor),
            role: 'doctor',
            token,
            doctorAccessToken: token,
        });
    } catch (err) {
        console.error('Doctor login error:', err);
        return res.status(500).json({ error: 'Login failed. Please try again.' });
    }
});


router.post(['/send-otp', '/forgotpassword'], async (req, res) => {
    try {
        const { username, purpose = 'password-reset' } = req.body;
        if (!username) {
            return res.status(400).json({ error: 'Username or email is required.' });
        }

        const normalized = username.trim();
        let doctor = await Doctor.findOne({
            $or: [{ username: normalized }, { mailid: normalized.toLowerCase() }],
        });

        if (!doctor) {
            return res.status(200).json({
                message: "If that account exists, we've sent a 6-digit code to your email.",
            });
        }

        const otp = crypto.randomInt(100000, 999999);
        const otpHash = await bcrypt.hash(String(otp), 10);

        doctor.otp = otp;
        doctor.otpHash = otpHash;
        doctor.otpPurpose = purpose;
        doctor.otpExpiry = new Date(Date.now() + 10 * 60 * 1000);
        doctor.otpAttempts = 0;
        await doctor.save();

        await sendMail(
            doctor.mailid,
            otp,
            purpose
        );

        return res.status(200).json({
            message: "If that account exists, we've sent a 6-digit code to your email.",
        });
    } catch (err) {
        console.error('Doctor send-otp error:', err);
        return res.status(500).json({ error: 'Failed to send OTP.' });
    }
});


router.post('/verify-otp', async (req, res) => {
    try {
        const { username, otp } = req.body;
        if (!username || !otp) {
            return res.status(400).json({ error: 'Username and OTP are required.' });
        }

        const normalized = username.trim();
        let doctor = await Doctor.findOne({
            $or: [{ username: normalized }, { mailid: normalized.toLowerCase() }],
        }).select('+otpHash');

        const purposeToValidate = req.body.purpose || doctor?.otpPurpose || 'verification';
        if (!doctor || doctor.otpPurpose !== purposeToValidate || !doctor.otpHash) {
            return res.status(400).json({ error: 'Invalid or expired OTP.' });
        }

        if (!doctor.otpExpiry || doctor.otpExpiry <= new Date()) {
            doctor.otp = null;
            doctor.otpHash = undefined;
            await doctor.save();
            return res.status(400).json({ error: 'OTP has expired.' });
        }

        const isMatch = await bcrypt.compare(String(otp), doctor.otpHash);
        if (!isMatch) {
            doctor.otpAttempts = (doctor.otpAttempts || 0) + 1;
            await doctor.save();
            return res.status(400).json({ error: 'Incorrect OTP.' });
        }

        doctor.otp = null;
        doctor.otpHash = undefined;
        doctor.isVerified = true;
        await doctor.save();
        const token = createDoctorAccessToken(doctor);
        return res.status(200).json({
            message: 'OTP verified successfully.',
            user: sanitizeDoctor(doctor),
            role: 'doctor',
            token,
            doctorAccessToken: token,
        });
    } catch (err) {
        console.error('Doctor verify-otp error:', err);
        return res.status(500).json({ error: 'Failed to verify OTP.' });
    }
});


router.post('/reset-password', async (req, res) => {
    try {
        const { username, otp, newPassword } = req.body;
        if (!username || !otp || !newPassword) {
            return res.status(400).json({ error: 'Missing required fields.' });
        }

        if (!validPassword(newPassword)) {
            return res.status(400).json({ error: 'Password must be between 8 and 72 characters.' });
        }

        const normalized = username.trim();
        let doctor = await Doctor.findOne({
            $or: [{ username: normalized }, { mailid: normalized.toLowerCase() }],
        }).select('+otpHash');

        if (!doctor) {
            return res.status(400).json({ error: 'Invalid request.' });
        }

        doctor.password = await bcrypt.hash(newPassword, 10);
        doctor.otp = null;
        doctor.otpHash = undefined;
        await doctor.save();

        return res.status(200).json({ message: 'Password reset successfully. You can now sign in.' });
    } catch (err) {
        console.error('Doctor reset-password error:', err);
        return res.status(500).json({ error: 'Failed to reset password.' });
    }
});

function isValidClockTime(value) {
    return typeof value === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
}

function getClinicalRecordAppointmentLabel(appointment) {
    const appointmentTime =
        appointment.status === 'Completed' && appointment.completedAt
            ? appointment.completedAt
            : appointment.scheduledStart;
    if (!appointmentTime) return 'Consultation';

    const timeZone = isValidTimeZone(appointment.timeZone)
        ? appointment.timeZone
        : 'UTC';
    const formattedTime = new Intl.DateTimeFormat('en-US', {
        dateStyle: 'medium',
        timeStyle: 'short',
        timeZone,
    }).format(new Date(appointmentTime));
    return `${formattedTime} (${timeZone})`;
}

async function availableSlotsForDoctor(doctor, excludeAppointmentId) {
    const now = new Date();
    const end = new Date(now.getTime() + 31 * 24 * 60 * 60 * 1000);
    const bookedAppointments = await Appointment.find({
        doctorUsername: doctor.username,
        status: { $in: ['Scheduled', 'Pending', 'Ongoing'] },
        scheduledStart: { $lt: end },
        scheduledEnd: { $gt: now },
        ...(excludeAppointmentId ? { _id: { $ne: excludeAppointmentId } } : {}),
    }).select('scheduledStart scheduledEnd status').lean();
    return generateAvailableSlots(
        doctor.appointmentAvailability || {},
        bookedAppointments,
        now,
        31
    );
}

async function validateDoctorSlot(doctor, scheduledStart, excludeAppointmentId) {
    const requestedTime = new Date(scheduledStart);
    if (!Number.isFinite(requestedTime.getTime())) return null;
    const slots = await availableSlotsForDoctor(doctor, excludeAppointmentId);
    return slots.find(
        (slot) => new Date(slot.scheduledStart).getTime() === requestedTime.getTime()
    ) || null;
}

async function validateManualDoctorTime(doctor, scheduledStart, excludeAppointmentId) {
    const start = new Date(scheduledStart);
    if (!Number.isFinite(start.getTime()) || start <= new Date()) return null;
    const durationMinutes = Number(doctor.appointmentAvailability?.slotDurationMinutes) || 30;
    const end = new Date(start.getTime() + durationMinutes * 60 * 1000);
    const conflict = await Appointment.exists({
        doctorUsername: doctor.username,
        status: { $in: ['Scheduled', 'Pending', 'Ongoing'] },
        scheduledStart: { $lt: end },
        scheduledEnd: { $gt: start },
        ...(excludeAppointmentId ? { _id: { $ne: excludeAppointmentId } } : {}),
    });
    if (conflict) return null;
    return { scheduledStart: start, scheduledEnd: end, timeZone: doctor.appointmentAvailability?.timeZone || 'UTC', slot: `Doctor-set time: ${start.toISOString()}` };
}

router.get('/public/:doctorUsername', async (req, res) => {
    try {
        const doctorUsername = String(req.params.doctorUsername || '').trim();
        const [doctorDoc, blockedSet] = await Promise.all([
            Doctor.findOne(
                { username: doctorUsername, deletionScheduledFor: null },
                'username displayName specialty qualifications licenseNumber consultationFee verifiedDoctor profilePic appointmentAvailability createdAt'
            ).lean(),
            getOptionalBlockedDoctorSet(req),
        ]);

        if (!doctorDoc) {
            return res.status(404).json({ error: 'Doctor profile not found.' });
        }
        if (blockedSet.has(doctorDoc.username)) {
            return res.status(403).json({
                error: 'You have blocked this doctor. Unblock them in Settings to view their profile.',
                blocked: true,
            });
        }

        const reviews = await DoctorFeedback.find({ doctorUsername: doctorDoc.username })
            .select('_id patientUsername patientDisplayName rating feedback createdAt updatedAt')
            .sort({ updatedAt: -1 })
            .lean();

        const ratingCount = reviews.length;
        const averageRating = ratingCount
            ? Number(
                (
                    reviews.reduce((sum, item) => sum + Number(item.rating || 0), 0) /
                    ratingCount
                ).toFixed(1)
            )
            : 0;

        return res.status(200).json({
            doctor: {
                ...doctorDoc,
                averageRating,
                ratingCount,
            },
            reviews,
        });
    } catch (error) {
        console.error('Failed to load public doctor profile:', error);
        return res.status(500).json({ error: 'Failed to load doctor profile.' });
    }
});

router.get('/:doctorUsername/availability', async (req, res) => {
    try {
        const doctor = await Doctor.findOne({
            username: req.params.doctorUsername,
            deletionScheduledFor: null,
        }).select('username appointmentAvailability');
        if (!doctor) return res.status(404).json({ error: 'Doctor not found.' });

        return res.status(200).json({
            availability: doctor.appointmentAvailability || {
                timeZone: 'UTC',
                slotDurationMinutes: 30,
                weeklyAvailability: [],
            },
            slots: await availableSlotsForDoctor(doctor),
        });
    } catch (error) {
        console.error('Failed to load doctor availability:', error);
        return res.status(500).json({ error: 'Failed to load available appointment slots.' });
    }
});

router.put('/:doctorUsername/availability', requireDoctorAuth, async (req, res) => {
    try {
        if (req.accountUser.username !== req.params.doctorUsername) {
            return res.status(403).json({ error: 'You can only edit your own availability.' });
        }

        const { timeZone, slotDurationMinutes, weeklyAvailability } = req.body;
        if (
            !isValidTimeZone(timeZone) ||
            ![15, 30, 45, 60].includes(Number(slotDurationMinutes)) ||
            !Array.isArray(weeklyAvailability) ||
            weeklyAvailability.length > 21
        ) {
            return res.status(400).json({ error: 'Provide a valid time zone, appointment length, and weekly schedule.' });
        }

        const windowsByDay = new Map();
        for (const window of weeklyAvailability) {
            if (
                !Number.isInteger(window.day) ||
                window.day < 0 ||
                window.day > 6 ||
                !isValidClockTime(window.start) ||
                !isValidClockTime(window.end) ||
                window.start >= window.end
            ) {
                return res.status(400).json({ error: 'Each availability window needs a valid weekday and start/end time.' });
            }
            const dayWindows = windowsByDay.get(window.day) || [];
            dayWindows.push(window);
            windowsByDay.set(window.day, dayWindows);
        }
        for (const dayWindows of windowsByDay.values()) {
            dayWindows.sort((first, second) => first.start.localeCompare(second.start));
            for (let index = 1; index < dayWindows.length; index += 1) {
                if (dayWindows[index].start < dayWindows[index - 1].end) {
                    return res.status(400).json({ error: 'Availability windows on the same day cannot overlap.' });
                }
            }
        }

        req.accountUser.appointmentAvailability = {
            timeZone,
            slotDurationMinutes: Number(slotDurationMinutes),
            weeklyAvailability: weeklyAvailability
                .map(({ day, start, end }) => ({ day, start, end }))
                .sort((first, second) =>
                    first.day - second.day || first.start.localeCompare(second.start)
                ),
        };
        req.accountUser.markModified('appointmentAvailability');
        await req.accountUser.save();
        emitDoctorAvailabilityUpdate(req, req.accountUser.username);
        return res.status(200).json({
            message: 'Appointment availability saved.',
            availability: req.accountUser.appointmentAvailability,
        });
    } catch (error) {
        console.error('Failed to save doctor availability:', error);
        return res.status(500).json({ error: 'Failed to save appointment availability.' });
    }
});

async function upsertClinicalRecord({
    patientUsername,
    appointmentId,
    recordType,
    originalName,
    category,
    content,
    doctorName,
    slot,
}) {
    const patient = await Patient.findOne({
            username: patientUsername,
            deletionScheduledFor: null,
        }).select('_id');
    if (!patient) return;

    if (!content) {
        await MedicalRecord.deleteOne({
            owner: patient._id,
            appointmentId,
            recordType,
        });
        return;
    }

    await MedicalRecord.findOneAndUpdate(
        {
            owner: patient._id,
            appointmentId,
            recordType,
        },
        {
            $set: {
                originalName,
                category,
                notes: `${doctorName} • ${slot}`,
                bytes: Buffer.byteLength(content, 'utf8'),
                publicId: '',
                content,
            },
            $setOnInsert: {
                owner: patient._id,
                appointmentId,
                recordType,
            },
        },
        { upsert: true, new: true, runValidators: true }
    );
}
async function getDoctorRatingStatsMap(doctorUsernames) {
    if (!Array.isArray(doctorUsernames) || doctorUsernames.length === 0) {
        return new Map();
    }
    const rows = await DoctorFeedback.aggregate([
        { $match: { doctorUsername: { $in: doctorUsernames } } },
        {
            $group: {
                _id: '$doctorUsername',
                averageRating: { $avg: '$rating' },
                ratingCount: { $sum: 1 },
            },
        },
    ]);
    return new Map(
        rows.map((row) => [
            row._id,
            {
                averageRating: Number(row.averageRating.toFixed(1)),
                ratingCount: row.ratingCount,
            },
        ])
    );
}

async function getOptionalBlockedDoctorSet(req) {
    const token = req.get('authorization')?.replace(/^Bearer\s+/i, '');
    if (!token) return new Set();
    try {
        const decoded = jwt.decode(token);
        if (!decoded?.sub || !mongoose.isValidObjectId(decoded.sub)) return new Set();
        const patient = await Patient.findOne({
            _id: decoded.sub,
            deletionScheduledFor: null,
        }).select('password blockedDoctors');
        if (!patient) return new Set();
        const verified = jwt.verify(token, patient.password);
        if (verified.sub !== patient._id.toString()) return new Set();
        return new Set(
            (patient.blockedDoctors || [])
                .map((entry) => entry.doctorUsername)
                .filter(Boolean)
        );
    } catch {
        return new Set();
    }
}

router.get('/', async (req, res) => {
    try {
        const [doctors, blockedSet] = await Promise.all([
            Doctor.find(
                { deletionScheduledFor: null },
                'username displayName mailid specialty qualifications licenseNumber consultationFee verifiedDoctor'
            ).sort({ createdAt: -1 }).lean(),
            getOptionalBlockedDoctorSet(req),
        ]);

        const visibleDoctors = blockedSet.size
            ? doctors.filter((doc) => !blockedSet.has(doc.username))
            : doctors;
        const statsMap = await getDoctorRatingStatsMap(
            visibleDoctors.map((doc) => doc.username)
        );

        return res.status(200).json({
            doctors: visibleDoctors.map((doc) => {
                const stats = statsMap.get(doc.username);
                return {
                    ...doc,
                    averageRating: stats ? stats.averageRating : 0,
                    ratingCount: stats ? stats.ratingCount : 0,
                };
            }),
        });
    } catch (error) {
        console.log(error);
        return res.status(500).json({ error: 'Failed to fetch doctors' });
    }
});
router.get('/:doctorUsername/consultations', requireDoctorAuth, async (req, res) => {
    try {
        const { doctorUsername } = req.params;
        if (req.accountUser.username !== doctorUsername) {
            return res.status(403).json({ error: 'You can only view your own consultations.' });
        }

        const [doctorDoc, blockingPatients, feedbacks] = await Promise.all([
            Doctor.findOne(
                { username: doctorUsername, deletionScheduledFor: null },
                'username displayName mailid role specialty qualifications licenseNumber consultationFee verifiedDoctor'
            ).lean(),
            Patient.find(
                { 'blockedDoctors.doctorUsername': doctorUsername },
                'username'
            ).lean(),
            DoctorFeedback.find({ doctorUsername }).sort({ updatedAt: -1 }).lean(),
        ]);
        if (!doctorDoc) {
            return res.status(404).json({ error: 'Doctor not found' });
        }

        const ratingCount = feedbacks.length;
        const averageRating = ratingCount
            ? Number(
                (
                    feedbacks.reduce((sum, item) => sum + Number(item.rating || 0), 0) /
                    ratingCount
                ).toFixed(1)
            )
            : 0;
        const doctor = {
            ...doctorDoc,
            averageRating,
            ratingCount,
        };

        const blockedPatientUsernames = blockingPatients.map((p) => p.username);

        await markExpiredAppointments({ doctorUsername });
        const appointments = await Appointment.find({
            doctorUsername,
            ...(blockedPatientUsernames.length
                ? { patientUsername: { $nin: blockedPatientUsernames } }
                : {}),
        }).sort({ createdAt: -1 });
        const patientUsernames = [
            ...new Set(
                appointments
                    .filter(
                        (appointment) =>
                            appointment.status !== 'Cancelled' &&
                            (Boolean(appointment.shareWellnessData) ||
                                Boolean(appointment.shareMedicalRecords))
                    )
                    .map((appointment) => appointment.patientUsername)
            ),
        ];

        const todayStr = resolveDateKey(req.query.date || req.headers['x-client-date']);
        const patients = await Patient.find(
            { username: { $in: patientUsernames }, deletionScheduledFor: null },
            'username displayName mailid gender questionnaire wellnessMetrics dailyHistory womensHealthData mealLogs cycleLogs fitnessSamples'
        );

        const patientMap = {};
        for (const pt of patients) {
            if (startCurrentWellnessDay(pt, todayStr)) {
                pt.markModified('wellnessMetrics');
                pt.markModified('dailyHistory');
                await pt.save().catch(() => {});
            }
            patientMap[pt.username] = {
                username: pt.username,
                displayName: pt.displayName || pt.username,
                mailid: pt.mailid,
                gender: pt.gender || pt.questionnaire?.gender || 'Not specified',
                questionnaire: pt.questionnaire || {},
                wellnessMetrics: pt.wellnessMetrics || {},
                dailyHistory: pt.dailyHistory || [],
                womensHealthData: pt.womensHealthData || {},
                mealLogs: pt.mealLogs || [],
                cycleLogs: pt.cycleLogs || [],
            };
        }

        const sharedPatientUsernames = [
            ...new Set(
                appointments
                    .filter(
                        (appointment) =>
                            appointment.status !== 'Cancelled' &&
                            Boolean(appointment.shareMedicalRecords)
                    )
                    .map((appointment) => appointment.patientUsername)
            ),
        ];
        const sharedPatients = patients.filter((patient) =>
            sharedPatientUsernames.includes(patient.username)
        );
        const sharedRecords = sharedPatients.length
            ? await MedicalRecord.find({
                owner: { $in: sharedPatients.map((patient) => patient._id) },
            })
                .select('_id owner originalName category notes bytes recordType appointmentId content createdAt')
                .sort({ createdAt: -1 })
                .lean()
            : [];
        const recordsByUsername = {};
        const patientNameById = Object.fromEntries(
            sharedPatients.map((patient) => [patient._id.toString(), patient.username])
        );
        for (const record of sharedRecords) {
            const patientUsername = patientNameById[record.owner.toString()];
            if (!recordsByUsername[patientUsername]) recordsByUsername[patientUsername] = [];
            recordsByUsername[patientUsername].push({
                _id: record._id,
                originalName: record.originalName,
                category: record.category,
                notes: record.notes,
                bytes: record.bytes,
                recordType: record.recordType,
                appointmentId: record.appointmentId,
                content: record.content,
                createdAt: record.createdAt,
            });
        }

        const consultations = appointments.map((appt) => {
            const canShareWellness = appt.status !== 'Cancelled' && Boolean(appt.shareWellnessData);
            const canShareRecords = appt.status !== 'Cancelled' && Boolean(appt.shareMedicalRecords);
            return {
                _id: appt._id,
                patientUsername: appt.patientUsername,
                patientAlias: appt.patientAlias || '',
                patientMail: canShareWellness ? appt.patientMail : '',
                doctorUsername: appt.doctorUsername,
                doctorName: appt.doctorName,
                specialty: appt.specialty,
                slot: appt.slot,
                scheduledStart: appt.scheduledStart,
                scheduledEnd: appt.scheduledEnd,
                timeZone: appt.timeZone,
                reason: appt.reason,
                mode: appt.mode,
                status: appt.status,
                completedAt: appt.completedAt,
                cancelledAt: appt.cancelledAt,
                rescheduleHistory: appt.rescheduleHistory || [],
                statusHistory: appt.statusHistory || [],
                doctorArchivedAt: appt.doctorArchivedAt,
                patientJoinedAt: appt.patientJoinedAt,
                doctorJoinedAt: appt.doctorJoinedAt,
                shareWellnessData: canShareWellness,
                shareMedicalRecords: canShareRecords,
                patientRecords: canShareRecords ? recordsByUsername[appt.patientUsername] || [] : [],
                prescription: appt.prescription,
                clinicalNote: appt.clinicalNote,
                womensHealthPlan: appt.womensHealthPlan || null,
                createdAt: appt.createdAt,
                patientDetails: canShareWellness
                    ? patientMap[appt.patientUsername] || {
                        username: appt.patientUsername,
                        displayName: appt.patientUsername,
                        mailid: appt.patientMail,
                        gender: 'Not specified',
                        questionnaire: {},
                        wellnessMetrics: {},
                        dailyHistory: [],
                        womensHealthData: {},
                        mealLogs: [],
                        cycleLogs: [],
                    }
                    : null,
            };
        });

        return res.status(200).json({
            doctor,
            consultations,
            feedbacks,
            currentDateKey: todayStr,
            ratingSummary: {
                averageRating,
                ratingCount,
            },
        });
    } catch (error) {
        console.log(error);
        return res.status(500).json({
            error: 'Failed to load doctor consultations',
        });
    }
});

router.post('/appointments/:appointmentId/join', requireDoctorAuth, async (req, res) => {
    try {
        await markExpiredAppointments({
            _id: req.params.appointmentId,
            doctorUsername: req.accountUser.username,
        });
        const appointment = await Appointment.findOne({
            _id: req.params.appointmentId,
            doctorUsername: req.accountUser.username,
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
        const joinedAt = new Date();
        appointment.doctorJoinedAt = joinedAt;
        if (['Scheduled', 'Pending'].includes(appointment.status)) {
            const previousStatus = appointment.status;
            appointment.status = 'Ongoing';
            appointment.statusHistory = [
                ...(appointment.statusHistory || []),
                {
                    previousStatus,
                    nextStatus: 'Ongoing',
                    changedAt: joinedAt,
                    changedBy: req.accountUser.username,
                    reason: 'Doctor joined consultation call',
                },
            ].slice(-50);
        }
        await appointment.save();
        emitAppointmentUpdate(req, appointment, 'joined');
        return res.status(200).json({ message: 'Appointment join recorded.', appointment });
    } catch (error) {
        console.error('Failed to record doctor appointment join:', error);
        return res.status(500).json({ error: 'Could not join this appointment.' });
    }
});

router.patch('/appointments/:appointmentId/status', requireDoctorAuth, async (req, res) => {
    try {
        const allowedStatuses = ['Scheduled', 'Pending', 'Ongoing', 'Completed', 'Cancelled'];
        const { status } = req.body;
        if (!allowedStatuses.includes(status)) {
            return res.status(400).json({ error: 'Choose a valid appointment status.' });
        }

        const appointment = await Appointment.findOne({
            _id: req.params.appointmentId,
            doctorUsername: req.accountUser.username,
        });
        if (!appointment) return res.status(404).json({ error: 'Appointment not found.' });
        if (appointment.status === 'Missed') {
            return res.status(409).json({ error: 'Reschedule this missed appointment to a future available time before changing its status.' });
        }
        if (appointment.status === status) {
            return res.status(409).json({ error: `This appointment is already ${status.toLowerCase()}.` });
        }

        const wasTerminal = ['Completed', 'Cancelled'].includes(appointment.status);
        const willBeActive = ['Scheduled', 'Pending', 'Ongoing'].includes(status);
        if (wasTerminal && willBeActive) {
            const slot = await validateDoctorSlot(
                req.accountUser,
                appointment.scheduledStart,
                appointment._id
            );
            if (!slot) {
                return res.status(409).json({
                    error: 'This appointment has no future available slot. Edit its time first, then reopen it.',
                });
            }
        }

        const previousStatus = appointment.status;
        const changedAt = new Date();
        appointment.statusHistory = [
            ...(appointment.statusHistory || []),
            {
                previousStatus,
                nextStatus: status,
                changedBy: req.accountUser.username,
                changedAt,
            },
        ].slice(-50);
        appointment.status = status;
        if (status === 'Completed') {
            appointment.completedAt = changedAt;
        } else if (wasTerminal && willBeActive) {
            appointment.completedAt = null;
        }
        appointment.cancelledAt = status === 'Cancelled' ? changedAt : null;
        appointment.doctorArchivedAt = status === 'Cancelled' ? changedAt : null;
        if (wasTerminal && willBeActive) {
            appointment.missedAt = null;
            appointment.patientJoinedAt = null;
            appointment.doctorJoinedAt = null;
        }
        await appointment.save();
        emitAppointmentUpdate(req, appointment, 'status-changed');

        return res.status(200).json({
            message: status === 'Cancelled'
                ? 'Appointment cancelled. The patient will see the cancellation.'
                : wasTerminal && willBeActive
                    ? 'Appointment reopened. The patient will see the updated status.'
                    : 'Appointment status updated.',
            appointment,
        });
    } catch (error) {
        if (error.code === 11000) {
            return res.status(409).json({ error: 'That appointment slot is already booked. Edit its time before reopening it.' });
        }
        console.error('Failed to update appointment status:', error);
        return res.status(500).json({ error: 'Failed to update appointment status.' });
    }
});

router.post('/appointments', requireDoctorAuth, async (req, res) => {
    try {
        const patientUsername =
            typeof req.body.patientUsername === 'string'
                ? req.body.patientUsername.trim()
                : '';
        if (!patientUsername) {
            return res.status(400).json({ error: 'Choose a patient for this appointment.' });
        }

        const patient = await Patient.findOne({
            username: patientUsername,
            deletionScheduledFor: null,
        }).select('username blockedDoctors');
        if (!patient) {
            return res.status(404).json({ error: 'An active patient account was not found.' });
        }
        const blockedByPatient = (patient.blockedDoctors || []).some(
            (entry) => entry.doctorUsername === req.accountUser.username
        );
        if (blockedByPatient) {
            return res.status(403).json({ error: 'This patient is not available for scheduling.' });
        }

        const slot =
            (await validateDoctorSlot(req.accountUser, req.body.scheduledStart)) ||
            (await validateManualDoctorTime(req.accountUser, req.body.scheduledStart));
        if (!slot) {
            return res.status(409).json({
                error: 'Choose a future time that does not overlap another active appointment.',
            });
        }

        const appointment = new Appointment({
            patientUsername: patient.username,
            patientMail: '',
            doctorUsername: req.accountUser.username,
            doctorName: `Dr. ${req.accountUser.displayName || req.accountUser.username}`,
            specialty: req.accountUser.specialty || 'General Consultation',
            slot: slot.slot,
            scheduledStart: new Date(slot.scheduledStart),
            scheduledEnd: new Date(slot.scheduledEnd),
            timeZone: slot.timeZone,
            reason: typeof req.body.reason === 'string' && req.body.reason.trim()
                ? req.body.reason.trim().slice(0, 500)
                : 'Doctor-scheduled consultation',
            mode: 'HD Video Consultation',
            consentVersion: 0,
            shareWellnessData: false,
            shareMedicalRecords: false,
            status: 'Scheduled',
        });
        await appointment.save();
        emitAppointmentUpdate(req, appointment, 'scheduled-by-doctor');

        return res.status(201).json({
            message: 'Appointment scheduled for the selected patient.',
            appointment,
        });
    } catch (error) {
        if (error.code === 11000) {
            return res.status(409).json({ error: 'That appointment time has just been booked. Choose another available slot.' });
        }
        console.error('Failed to schedule an appointment for a patient:', error);
        return res.status(500).json({ error: 'Failed to schedule this appointment.' });
    }
});

router.patch('/appointments/:appointmentId/archive', requireDoctorAuth, async (req, res) => {
    try {
        if (typeof req.body.archived !== 'boolean') {
            return res.status(400).json({ error: 'Choose whether to archive or restore this appointment.' });
        }

        const appointment = await Appointment.findOne({
            _id: req.params.appointmentId,
            doctorUsername: req.accountUser.username,
        });
        if (!appointment) return res.status(404).json({ error: 'Appointment not found.' });
        if (!['Completed', 'Missed'].includes(appointment.status)) {
            return res.status(409).json({ error: 'Only completed or missed appointments can be archived.' });
        }

        appointment.doctorArchivedAt = req.body.archived ? new Date() : null;
        await appointment.save();
        emitAppointmentUpdate(
            req,
            appointment,
            req.body.archived ? 'archived' : 'restored'
        );

        return res.status(200).json({
            message: req.body.archived
                ? 'Appointment archived. Its history and medical records are preserved.'
                : 'Appointment restored to your consultation list.',
            appointment,
        });
    } catch (error) {
        console.error('Failed to archive appointment:', error);
        return res.status(500).json({ error: 'Failed to update appointment archive.' });
    }
});

router.delete('/appointments/:appointmentId', requireDoctorAuth, async (req, res) => {
    try {
        const appointment = await Appointment.findOne({
            _id: req.params.appointmentId,
            doctorUsername: req.accountUser.username,
        });
        if (!appointment) return res.status(404).json({ error: 'Appointment not found.' });
        if (!['Completed', 'Missed', 'Cancelled'].includes(appointment.status)) {
            return res.status(409).json({
                error: 'Only completed, missed, or cancelled appointments can be permanently deleted. Cancel an active appointment first.',
            });
        }

        const prescription = appointment.prescription?.trim();
        const clinicalNote = appointment.clinicalNote?.trim();
        const recordLabel = getClinicalRecordAppointmentLabel(appointment);
        await Promise.all([
            prescription
                ? upsertClinicalRecord({
                    patientUsername: appointment.patientUsername,
                    appointmentId: appointment._id,
                    recordType: 'e-prescription',
                    originalName: `E-Prescription — ${recordLabel}`,
                    category: 'Prescription',
                    content: prescription,
                    doctorName: appointment.doctorName,
                    slot: recordLabel,
                })
                : Promise.resolve(),
            clinicalNote
                ? upsertClinicalRecord({
                    patientUsername: appointment.patientUsername,
                    appointmentId: appointment._id,
                    recordType: 'lifestyle-suggestion',
                    originalName: `Lifestyle & Follow-up — ${recordLabel}`,
                    category: 'Other',
                    content: clinicalNote,
                    doctorName: appointment.doctorName,
                    slot: recordLabel,
                })
                : Promise.resolve(),
        ]);

        const deletion = await Appointment.deleteOne({
            _id: appointment._id,
            doctorUsername: req.accountUser.username,
            status: { $in: ['Completed', 'Missed', 'Cancelled'] },
        });
        if (deletion.deletedCount !== 1) {
            return res.status(409).json({ error: 'This appointment changed and can no longer be deleted.' });
        }

        emitAppointmentUpdate(req, appointment, 'deleted');
        return res.status(200).json({
            message: 'Appointment deleted. Its linked patient medical-record entries are preserved.',
        });
    } catch (error) {
        console.error('Failed to delete appointment:', error);
        return res.status(500).json({ error: 'Failed to delete this appointment.' });
    }
});

router.put('/appointments/:appointmentId/reschedule', requireDoctorAuth, async (req, res) => {
    try {
        const appointment = await Appointment.findOne({
            _id: req.params.appointmentId,
            doctorUsername: req.accountUser.username,
        });
        if (!appointment) return res.status(404).json({ error: 'Appointment not found.' });
        if (!['Requested', 'Scheduled', 'Pending', 'Missed', 'Completed', 'Cancelled'].includes(appointment.status)) {
            return res.status(409).json({ error: 'An ongoing appointment cannot be rescheduled.' });
        }
        if (
            ['Scheduled', 'Pending'].includes(appointment.status) &&
            (appointment.patientJoinedAt || appointment.doctorJoinedAt)
        ) {
            return res.status(409).json({ error: 'An appointment that has already been joined cannot be rescheduled.' });
        }

        const slot = await validateManualDoctorTime(
            req.accountUser,
            req.body.scheduledStart,
            appointment._id
        );
        if (!slot) {
            return res.status(409).json({ error: 'Choose a future time that does not overlap another active appointment.' });
        }

        const previousStatus = appointment.status;
        const changedAt = new Date();
        appointment.rescheduleHistory = [
            ...(appointment.rescheduleHistory || []),
            {
                previousStart: appointment.scheduledStart,
                nextStart: new Date(slot.scheduledStart),
                changedBy: req.accountUser.username,
                changedAt,
            },
        ].slice(-20);
        appointment.statusHistory = [
            ...(appointment.statusHistory || []),
            {
                previousStatus,
                nextStatus: 'Scheduled',
                changedBy: req.accountUser.username,
                changedAt,
            },
        ].slice(-50);
        appointment.scheduledStart = new Date(slot.scheduledStart);
        appointment.scheduledEnd = new Date(slot.scheduledEnd);
        appointment.timeZone = slot.timeZone;
        appointment.slot = slot.slot;
        appointment.status = 'Scheduled';
        appointment.completedAt = null;
        appointment.cancelledAt = null;
        appointment.doctorArchivedAt = null;
        appointment.missedAt = null;
        appointment.patientJoinedAt = null;
        appointment.doctorJoinedAt = null;
        await appointment.save();
        emitAppointmentUpdate(req, appointment, 'rescheduled');

        return res.status(200).json({
            message: 'Appointment rescheduled.',
            appointment,
        });
    } catch (error) {
        if (error.code === 11000) {
            return res.status(409).json({ error: 'That time has just been booked. Choose another available slot.' });
        }
        console.error('Failed to reschedule appointment:', error);
        return res.status(500).json({ error: 'Failed to reschedule appointment.' });
    }
});
router.put(
    '/appointments/:appointmentId/clinical-note',
    requireDoctorAuth,
    async (req, res) => {
        try {
            const { appointmentId } = req.params;
            const { prescription, clinicalNote } = req.body;

            if (typeof prescription !== 'undefined' &&
                (typeof prescription !== 'string' || prescription.length > 5000)) {
                return res.status(400).json({ error: 'E-prescription must be 5,000 characters or fewer.' });
            }
            if (typeof clinicalNote !== 'undefined' &&
                (typeof clinicalNote !== 'string' || clinicalNote.length > 5000)) {
                return res.status(400).json({ error: 'Lifestyle and follow-up instructions must be 5,000 characters or fewer.' });
            }

            const appointment = await Appointment.findOne({
                _id: appointmentId,
                doctorUsername: req.accountUser.username,
            });
            if (!appointment) {
                return res.status(404).json({ error: 'Consultation not found' });
            }
            if (['Cancelled', 'Missed'].includes(appointment.status)) {
                return res.status(409).json({ error: `A ${appointment.status.toLowerCase()} appointment cannot be completed.` });
            }

            const previousStatus = appointment.status;
            const changedAt = new Date();
            if (prescription !== undefined) {
                appointment.prescription = prescription;
            }
            if (clinicalNote !== undefined) {
                appointment.clinicalNote = clinicalNote;
            }
            appointment.status = 'Completed';
            appointment.completedAt = appointment.completedAt || changedAt;
            appointment.cancelledAt = null;
            appointment.doctorArchivedAt = null;
            if (previousStatus !== 'Completed') {
                appointment.statusHistory = [
                    ...(appointment.statusHistory || []),
                    {
                        previousStatus,
                        nextStatus: 'Completed',
                        changedBy: req.accountUser.username,
                        changedAt,
                    },
                ].slice(-50);
            }

            await appointment.save();

            const prescriptionText = typeof prescription === 'string' ? prescription.trim() : '';
            const lifestyleText = typeof clinicalNote === 'string' ? clinicalNote.trim() : '';
            const recordLabel = getClinicalRecordAppointmentLabel(appointment);
            await Promise.all([
                upsertClinicalRecord({
                    patientUsername: appointment.patientUsername,
                    appointmentId: appointment._id,
                    recordType: 'e-prescription',
                    originalName: `E-Prescription — ${recordLabel}`,
                    category: 'Prescription',
                    content: prescriptionText,
                    doctorName: appointment.doctorName,
                    slot: recordLabel,
                }),
                upsertClinicalRecord({
                    patientUsername: appointment.patientUsername,
                    appointmentId: appointment._id,
                    recordType: 'lifestyle-suggestion',
                    originalName: `Lifestyle & Follow-up — ${recordLabel}`,
                    category: 'Other',
                    content: lifestyleText,
                    doctorName: appointment.doctorName,
                    slot: recordLabel,
                }),
            ]);
            emitAppointmentUpdate(req, appointment, 'clinical-note-updated');

            return res.status(200).json({
                message: 'Prescription and consultation note saved successfully',
                appointment,
            });
        } catch (error) {
            console.log(error);
            return res.status(500).json({
                error: 'Failed to save clinical note',
            });
        }
    }
);

router.put(
    '/appointments/:appointmentId/womens-health-plan',
    requireDoctorAuth,
    async (req, res) => {
        try {
            const { assessment, carePlan, followUpDate, screeningNotes, checklist } = req.body;
            const fields = { assessment, carePlan, followUpDate, screeningNotes };
            for (const [key, value] of Object.entries(fields)) {
                if (value !== undefined && (typeof value !== 'string' || value.length > 3000)) {
                    return res.status(400).json({ error: `${key} must be text with 3,000 characters or fewer.` });
                }
            }
            if (followUpDate && !/^\d{4}-\d{2}-\d{2}$/.test(followUpDate)) {
                return res.status(400).json({ error: 'Follow-up date must use YYYY-MM-DD.' });
            }
            if (checklist !== undefined && !Array.isArray(checklist)) {
                return res.status(400).json({ error: 'Checklist must be a list of care-plan items.' });
            }
            if (Array.isArray(checklist) && checklist.length > 30) {
                return res.status(400).json({ error: 'A care plan can have up to 30 checklist items.' });
            }
            if (Array.isArray(checklist) && checklist.some((item) => !item || typeof item.label !== 'string' || !item.label.trim() || item.label.trim().length > 200)) {
                return res.status(400).json({ error: 'Each checklist item must be between 1 and 200 characters.' });
            }
            const normalizedChecklist = (checklist || []).map((item, index) => {
                const status = 'pending';
                return {
                    id: typeof item.id === 'string' && item.id.trim() ? item.id.trim().slice(0, 80) : `${Date.now()}-${index}`,
                    label: item.label.trim(),
                    status,
                };
            });

            const appointment = await Appointment.findOne({
                _id: req.params.appointmentId,
                doctorUsername: req.accountUser.username,
            });
            if (!appointment) return res.status(404).json({ error: 'Consultation not found.' });
            if (!appointment.shareWellnessData) {
                return res.status(403).json({ error: 'The patient has not consented to share wellness information for this consultation.' });
            }
            if (['Cancelled', 'Missed'].includes(appointment.status)) {
                return res.status(409).json({ error: 'A cancelled or missed consultation cannot be updated.' });
            }

            appointment.womensHealthPlan = {
                assessment: String(assessment || '').trim(),
                carePlan: String(carePlan || '').trim(),
                followUpDate: String(followUpDate || '').trim(),
                screeningNotes: String(screeningNotes || '').trim(),
                checklist: normalizedChecklist,
                authorName: appointment.doctorName,
                authorUsername: req.accountUser.username,
                updatedAt: new Date(),
            };
            await appointment.save();
            emitAppointmentUpdate(req, appointment, 'womens-health-plan-updated');
            return res.status(200).json({
                message: 'Women’s Health care plan saved.',
                womensHealthPlan: appointment.womensHealthPlan,
            });
        } catch (error) {
            console.error('Failed to save Women’s Health care plan:', error);
            return res.status(500).json({ error: 'Failed to save Women’s Health care plan.' });
        }
    }
);

router.put(
    '/:doctorUsername/appointments/:appointmentId/patient-alias',
    requireDoctorAuth,
    async (req, res) => {
        try {
            const { doctorUsername, appointmentId } = req.params;
            const patientAlias = req.body.patientAlias;
            if (req.accountUser.username !== doctorUsername) {
                return res.status(403).json({ error: 'You can only update your own patient list.' });
            }
            if (typeof patientAlias !== 'string' || patientAlias.trim().length > 80) {
                return res.status(400).json({ error: 'Patient nickname must be 80 characters or fewer.' });
            }

            const appointment = await Appointment.findOne({
                _id: appointmentId,
                doctorUsername,
            });
            if (!appointment) {
                return res.status(404).json({ error: 'Consultation not found.' });
            }

            await Appointment.updateMany(
                {
                    doctorUsername,
                    patientUsername: appointment.patientUsername,
                },
                { $set: { patientAlias: patientAlias.trim() } }
            );
            return res.status(200).json({
                message: 'Patient nickname saved.',
                patientAlias: patientAlias.trim(),
            });
        } catch (error) {
            console.error('Failed to update patient nickname:', error);
            return res.status(500).json({ error: 'Failed to save patient nickname.' });
        }
    }
);


router.post('/restore-account', async (req, res) => {
    try {
        const username = String(req.body.username || '').trim();
        const { password } = req.body;

        const doctor = await Doctor.findOne({
            $or: [{ username }, { mailid: username.toLowerCase() }],
        });
        if (!doctor || !doctor.deletionScheduledFor) {
            return res.status(400).json({ error: 'No restorable doctor account was found.' });
        }
        if (doctor.deletionScheduledFor <= new Date()) {
            return res.status(410).json({ error: 'The 30-day restoration period has ended.' });
        }
        if (typeof password !== 'string' || !(await bcrypt.compare(password, doctor.password))) {
            return res.status(401).json({ error: 'Incorrect password.' });
        }

        doctor.deletionScheduledFor = null;
        doctor.isVerified = true;
        await doctor.save();
        const token = createDoctorAccessToken(doctor);
        return res.status(200).json({
            message: 'Doctor account restored successfully.',
            user: sanitizeDoctor(doctor),
            token,
            doctorAccessToken: token,
        });
    } catch (error) {
        console.error('Doctor restore-account error:', error);
        return res.status(500).json({ error: 'Failed to restore doctor account.' });
    }
});


router.get('/profile/:username', requireDoctorAuth, async (req, res) => {
    try {
        if (req.accountUser.username !== req.params.username) {
            return res.status(403).json({ error: 'You can only access your own profile.' });
        }
        const doctor = await Doctor.findOne({
            username: req.params.username,
            deletionScheduledFor: null,
        });
        if (!doctor) {
            return res.status(404).json({ error: 'Doctor account not found.' });
        }
        const statsMap = await getDoctorRatingStatsMap([doctor.username]);
        const stats = statsMap.get(doctor.username);
        return res.status(200).json({
            user: {
                ...sanitizeDoctor(doctor),
                averageRating: stats ? stats.averageRating : 0,
                ratingCount: stats ? stats.ratingCount : 0,
            },
        });
    } catch (error) {
        console.error('Doctor get-profile error:', error);
        return res.status(500).json({ error: 'Failed to fetch doctor profile.' });
    }
});


router.put('/profile/:username', requireDoctorAuth, async (req, res) => {
    try {
        const oldUsername = req.params.username;
        if (req.accountUser.username !== oldUsername) {
            return res.status(403).json({ error: 'You can only update your own profile.' });
        }
        const doctor = await Doctor.findOne({
            username: oldUsername,
            deletionScheduledFor: null,
        });
        if (!doctor) {
            return res.status(404).json({ error: 'Doctor account not found.' });
        }

        const {
            newUsername,
            currentPassword,
            displayName,
            mailid,
            profilePic,
            gender,
            specialty,
            qualifications,
            licenseNumber,
            consultationFee,
        } = req.body;

        const normalizedUsername = typeof newUsername === 'string'
            ? newUsername.trim()
            : oldUsername;
        const usernameChanged = normalizedUsername !== oldUsername;
        if (usernameChanged) {
            if (!/^[A-Za-z0-9_.-]{3,30}$/.test(normalizedUsername)) {
                return res.status(400).json({
                    error: 'Username must be 3–30 characters using letters, numbers, dots, underscores, or hyphens.',
                });
            }
            if (typeof currentPassword !== 'string' ||
                !(await bcrypt.compare(currentPassword, doctor.password))) {
                return res.status(401).json({
                    error: 'Enter your current password to change your username.',
                });
            }
            const [takenDoctor, takenPatient] = await Promise.all([
                Doctor.exists({ username: normalizedUsername }),
                Patient.exists({ username: normalizedUsername }),
            ]);
            if (takenDoctor || takenPatient) {
                return res.status(409).json({ error: 'That username is already in use.' });
            }
        }

        if (mailid !== undefined &&
            (typeof mailid !== 'string' || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(mailid.trim()))) {
            return res.status(400).json({ error: 'Enter a valid email address.' });
        }
        if (mailid !== undefined && mailid.trim().toLowerCase() !== doctor.mailid.toLowerCase()) {
            const normalizedEmail = mailid.trim().toLowerCase();
            const [emailInDoctor, emailInPatient] = await Promise.all([
                Doctor.exists({ _id: { $ne: doctor._id }, mailid: normalizedEmail }),
                Patient.exists({ mailid: normalizedEmail }),
            ]);
            if (emailInDoctor || emailInPatient) {
                return res.status(409).json({ error: 'An account with this email address already exists.' });
            }
        }
        if (displayName !== undefined &&
            (typeof displayName !== 'string' || displayName.trim().length > 60)) {
            return res.status(400).json({ error: 'Display name must be 60 characters or fewer.' });
        }
        if (profilePic !== undefined &&
            (typeof profilePic !== 'string' || profilePic.length > 7_000_000)) {
            return res.status(400).json({ error: 'Profile image must be smaller than 5 MB.' });
        }

        if (usernameChanged) {
            doctor.username = normalizedUsername;
        }
        if (displayName !== undefined) doctor.displayName = displayName.trim();
        if (mailid !== undefined) doctor.mailid = mailid.trim().toLowerCase();
        if (profilePic !== undefined) doctor.profilePic = profilePic;
        if (gender !== undefined) doctor.gender = String(gender);
        if (specialty !== undefined) doctor.specialty = String(specialty).trim();
        if (qualifications !== undefined) doctor.qualifications = String(qualifications).trim();
        if (licenseNumber !== undefined) doctor.licenseNumber = String(licenseNumber).trim();
        if (consultationFee !== undefined) doctor.consultationFee = String(consultationFee).trim();

        await doctor.save();

        if (usernameChanged) {
            await Appointment.updateMany(
                { doctorUsername: oldUsername },
                { $set: { doctorUsername: normalizedUsername } }
            );
        }

        return res.status(200).json({
            message: 'Profile updated successfully',
            user: sanitizeDoctor(doctor),
        });
    } catch (error) {
        console.error('Doctor update-profile error:', error);
        return res.status(500).json({ error: 'Failed to update doctor profile.' });
    }
});


router.post('/change-password', async (req, res) => {
    try {
        const { username, currentPassword, newPassword } = req.body;
        if (!username || !currentPassword || !validPassword(newPassword)) {
            return res.status(400).json({
                error: 'All fields are required. New passwords must have at least 8 characters.',
            });
        }
        const doctor = await Doctor.findOne({ username: username.trim(), deletionScheduledFor: null });
        if (!doctor) {
            return res.status(404).json({ error: 'Doctor account not found.' });
        }
        const match = await bcrypt.compare(currentPassword, doctor.password);
        if (!match) {
            return res.status(400).json({ error: 'Current password does not match.' });
        }

        doctor.password = await bcrypt.hash(newPassword, 11);
        doctor.otp = null;
        doctor.otpHash = undefined;
        doctor.otpPurpose = null;
        doctor.otpExpiry = null;
        doctor.otpAttempts = 0;
        await doctor.save();

        const token = createDoctorAccessToken(doctor);
        return res.status(200).json({
            message: 'Password changed successfully',
            doctorAccessToken: token,
        });
    } catch (error) {
        console.error('Doctor change-password error:', error);
        return res.status(500).json({ error: 'Failed to change password.' });
    }
});


router.delete('/profile/:username', requireDoctorAuth, async (req, res) => {
    try {
        const { username } = req.params;
        const { password } = req.body;
        if (req.accountUser.username !== username) {
            return res.status(403).json({ error: 'You can only delete your own account.' });
        }
        const doctor = await Doctor.findOne({ username, deletionScheduledFor: null });
        if (!doctor) {
            return res.status(404).json({ error: 'Doctor account not found.' });
        }
        if (typeof password !== 'string' || !(await bcrypt.compare(password, doctor.password))) {
            return res.status(401).json({ error: 'Incorrect password.' });
        }

        const deletionScheduledFor = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
        doctor.deletionScheduledFor = deletionScheduledFor;
        doctor.otp = null;
        doctor.otpHash = undefined;
        doctor.otpPurpose = null;
        doctor.otpExpiry = null;
        doctor.otpAttempts = 0;
        await doctor.save();
        await AdminMessage.deleteMany({
            participantRole: 'doctor',
            participantUsername: doctor.username,
        });

        return res.status(200).json({
            message: 'Doctor account scheduled for deletion. You can restore it within 30 days by signing in.',
            deletionScheduledFor,
        });
    } catch (error) {
        console.error('Doctor delete-profile error:', error);
        return res.status(500).json({ error: 'Failed to schedule account deletion.' });
    }
});

module.exports = router;
