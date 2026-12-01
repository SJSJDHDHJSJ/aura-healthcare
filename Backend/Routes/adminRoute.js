const express = require('express');
const bcrypt = require('bcrypt');
const mongoose = require('mongoose');
const Admin = require('../model/admin');
const Patient = require('../model/patient');
const Doctor = require('../model/doctor');
const Appointment = require('../model/appointment');
const DoctorReport = require('../model/doctorReport');
const DoctorFeedback = require('../model/doctorFeedback');
const AdminMessage = require('../model/adminMessage');
const { requireAdminAuth, createAdminAccessToken, createMedicalRecordsToken } = require('../middleware/medicalRecordsAuth');

const router = express.Router();

function sanitizeAdmin(adminDoc) {
  if (!adminDoc) return null;
  return {
    username: adminDoc.username,
    displayName: adminDoc.displayName || adminDoc.username,
    mailid: adminDoc.mailid,
    role: 'admin',
    permissions: adminDoc.permissions || ['verify_doctors', 'manage_users', 'view_analytics', 'system_config'],
  };
}


router.post('/login', async (req, res) => {
  try {
    const { username, password } = req.body;
    if (!username || !password) {
      return res.status(400).json({ error: 'Username and password are required.' });
    }

    const normalized = username.trim();
    let admin = await Admin.findOne({
      $or: [{ username: normalized }, { mailid: normalized.toLowerCase() }],
    });

    
    if (!admin) {
      return res.status(401).json({ error: 'Invalid administrator credentials.' });
    }

    if (admin.deletionScheduledFor) {
      return res.status(403).json({ error: 'This administrator account is disabled.' });
    }

    const isMatch = await bcrypt.compare(password, admin.password);
    if (!isMatch) {
      return res.status(401).json({ error: 'Invalid administrator credentials.' });
    }

    
    if (admin instanceof Admin) {
      admin.lastLoginAt = new Date();
      await admin.save();
    }

    const token = createAdminAccessToken(admin) || createMedicalRecordsToken(admin);
    return res.status(200).json({
      message: 'Signed in as administrator successfully.',
      user: sanitizeAdmin(admin),
      role: 'admin',
      token,
      medicalRecordsToken: token,
      adminAccessToken: token,
    });
  } catch (err) {
    console.error('Admin login error:', err);
    return res.status(500).json({ error: 'Administrator login failed.' });
  }
});


router.post('/register', async (req, res) => {
  try {
    const { username, mailid, password, displayName, adminKey } = req.body;

    
    const requiredKey = process.env.ADMIN_SECRET_KEY;
    if (!requiredKey || adminKey !== requiredKey) {
      return res.status(403).json({ error: 'Unauthorized to create an administrator account.' });
    }

    if (!username || !mailid || !password) {
      return res.status(400).json({ error: 'Username, email, and password are required.' });
    }

    const normalizedUsername = username.trim();
    const normalizedEmail = mailid.trim().toLowerCase();

    const exists = await Admin.findOne({
      $or: [{ username: normalizedUsername }, { mailid: normalizedEmail }],
    });
    if (exists) {
      return res.status(400).json({ error: 'Administrator with that username or email already exists.' });
    }

    const hashedPassword = await bcrypt.hash(password, 10);
    const newAdmin = new Admin({
      username: normalizedUsername,
      mailid: normalizedEmail,
      displayName: displayName?.trim() || 'Administrator',
      password: hashedPassword,
      role: 'admin',
    });

    await newAdmin.save();
    const token = createAdminAccessToken(newAdmin);

    return res.status(201).json({
      message: 'Administrator registered successfully.',
      user: sanitizeAdmin(newAdmin),
      token,
      adminAccessToken: token,
    });
  } catch (err) {
    console.error('Admin register error:', err);
    return res.status(500).json({ error: 'Failed to provision administrator.' });
  }
});


router.get('/overview', requireAdminAuth, async (req, res) => {
  try {
    const [patients, doctors, removedDoctors, appointmentCount, appointments, reports, feedbacks] = await Promise.all([
      Patient.find({ deletionScheduledFor: null }, 'username displayName mailid role gender createdAt').sort({ createdAt: -1 }).lean(),
      Doctor.find({ deletionScheduledFor: null, removedByAdmin: { $ne: true } }, 'username displayName mailid specialty qualifications licenseNumber consultationFee verifiedDoctor createdAt').sort({ createdAt: -1 }).lean(),
      Doctor.find(
        { $or: [{ deletionScheduledFor: { $ne: null } }, { removedByAdmin: true }] },
        'username displayName mailid specialty qualifications licenseNumber consultationFee verifiedDoctor deletionScheduledFor removedByAdmin removedAt removedBy createdAt updatedAt'
      ).sort({ removedAt: -1, updatedAt: -1 }).lean(),
      Appointment.countDocuments(),
      Appointment.find({}, 'patientUsername doctorUsername scheduledStart status mode reason createdAt')
        .sort({ createdAt: -1 })
        .limit(100)
        .lean(),
      DoctorReport.find({}).sort({ createdAt: -1 }).limit(200).lean(),
      DoctorFeedback.find({}).sort({ updatedAt: -1 }).limit(300).lean(),
    ]);

    const activePatientUsernames = patients.map((p) => p.username);
    const activeDoctorUsernames = doctors.map((d) => d.username);
    await AdminMessage.deleteMany({
      $or: [
        { participantRole: 'user', participantUsername: { $nin: activePatientUsernames } },
        { participantRole: 'doctor', participantUsername: { $nin: activeDoctorUsernames } },
      ],
    });
    const messageCount = await AdminMessage.countDocuments({
      deletedByAdmin: { $ne: true },
      archivedByAdmin: { $ne: true },
    });

    const ratingBuckets = new Map();
    for (const item of feedbacks) {
      const bucket = ratingBuckets.get(item.doctorUsername) || { sum: 0, count: 0 };
      bucket.sum += Number(item.rating || 0);
      bucket.count += 1;
      ratingBuckets.set(item.doctorUsername, bucket);
    }

    const allUsers = patients.map((p) => ({ ...p, role: 'user' }));
    const allDoctors = doctors.map((d) => {
      const stats = ratingBuckets.get(d.username);
      return {
        ...d,
        role: 'doctor',
        averageRating: stats ? Number((stats.sum / stats.count).toFixed(1)) : 0,
        ratingCount: stats ? stats.count : 0,
      };
    });

    return res.json({
      users: allUsers,
      doctors: allDoctors,
      removedDoctors,
      appointments,
      reports,
      feedbacks,
      counts: {
        users: allUsers.length,
        doctors: allDoctors.length,
        removedDoctors: removedDoctors.length,
        verifiedDoctors: allDoctors.filter((doc) => doc.verifiedDoctor).length,
        appointments: appointmentCount,
        openReports: reports.filter((r) => r.status === 'Open' && !r.archived).length,
        feedbackCount: feedbacks.length,
        messageCount,
      },
    });
  } catch (error) {
    console.error('Failed to load admin overview:', error);
    return res.status(500).json({ error: 'Could not load the admin portal.' });
  }
});


router.patch('/doctors/:username/verification', requireAdminAuth, async (req, res) => {
  try {
    if (typeof req.body?.verifiedDoctor !== 'boolean') {
      return res.status(400).json({ error: 'Choose a doctor verification status.' });
    }

    let doctor = await Doctor.findOneAndUpdate(
      { username: req.params.username, deletionScheduledFor: null },
      { $set: { verifiedDoctor: req.body.verifiedDoctor } },
      { new: true }
    ).select('username displayName mailid specialty qualifications licenseNumber consultationFee verifiedDoctor createdAt');

    if (!doctor) return res.status(404).json({ error: 'Doctor account not found.' });
    return res.json({ doctor });
  } catch (error) {
    console.error('Failed to update doctor verification:', error);
    return res.status(500).json({ error: 'Could not update doctor verification.' });
  }
});

router.patch('/reports/:reportId', requireAdminAuth, async (req, res) => {
  try {
    const status = req.body?.status;
    if (!['Open', 'Dismissed'].includes(status)) {
      return res.status(400).json({ error: 'Choose a valid report status.' });
    }
    const report = await DoctorReport.findByIdAndUpdate(
      req.params.reportId,
      {
        $set: {
          status,
          resolvedAt: status === 'Dismissed' ? new Date() : null,
          resolvedBy: status === 'Dismissed' ? req.accountUser.username : '',
        },
      },
      { new: true }
    );
    if (!report) {
      return res.status(404).json({ error: 'Report not found.' });
    }
    return res.status(200).json({ report });
  } catch (error) {
    console.error('Failed to update report status:', error);
    return res.status(500).json({ error: 'Could not update report status.' });
  }
});

router.patch('/reports/:reportId/archive', requireAdminAuth, async (req, res) => {
  try {
    const { reportId } = req.params;
    if (!mongoose.isValidObjectId(reportId)) {
      return res.status(400).json({ error: 'Invalid report identifier.' });
    }
    const archived = Boolean(req.body?.archived);
    const report = await DoctorReport.findByIdAndUpdate(
      reportId,
      {
        $set: {
          archived,
          archivedAt: archived ? new Date() : null,
        },
      },
      { new: true }
    );
    if (!report) {
      return res.status(404).json({ error: 'Report not found.' });
    }
    return res.status(200).json({
      message: archived ? 'Report archived.' : 'Report restored to active list.',
      report,
    });
  } catch (error) {
    console.error('Failed to archive report:', error);
    return res.status(500).json({ error: 'Could not update report archive status.' });
  }
});

router.delete('/reports/:reportId', requireAdminAuth, async (req, res) => {
  try {
    const { reportId } = req.params;
    if (!mongoose.isValidObjectId(reportId)) {
      return res.status(400).json({ error: 'Invalid report identifier.' });
    }
    const deleted = await DoctorReport.findByIdAndDelete(reportId);
    if (!deleted) {
      return res.status(404).json({ error: 'Report not found.' });
    }
    return res.status(200).json({
      message: 'Report deleted.',
      deletedId: reportId,
    });
  } catch (error) {
    console.error('Failed to delete report:', error);
    return res.status(500).json({ error: 'Could not delete this report.' });
  }
});

router.post('/doctors/:username/restore', requireAdminAuth, async (req, res) => {
  try {
    const doctorUsername = String(req.params.username || '').trim();
    const doctor = await Doctor.findOne({ username: doctorUsername });
    if (!doctor) {
      return res.status(404).json({ error: 'Doctor account not found.' });
    }
    if (!doctor.deletionScheduledFor && !doctor.removedByAdmin) {
      return res.status(400).json({ error: 'This doctor account is already active.' });
    }

    doctor.deletionScheduledFor = null;
    doctor.removedByAdmin = false;
    doctor.removedAt = null;
    doctor.removedBy = '';
    doctor.verifiedDoctor = true;
    await doctor.save();

    return res.status(200).json({
      message: `Dr. ${doctor.displayName || doctor.username} has been restored to active doctors.`,
      doctor: {
        username: doctor.username,
        displayName: doctor.displayName,
        mailid: doctor.mailid,
        specialty: doctor.specialty,
        verifiedDoctor: doctor.verifiedDoctor,
      },
    });
  } catch (error) {
    console.error('Failed to restore doctor account:', error);
    return res.status(500).json({ error: 'Could not restore this doctor account.' });
  }
});

router.delete('/doctors/:username/permanent', requireAdminAuth, async (req, res) => {
  try {
    const doctorUsername = String(req.params.username || '').trim();
    const doctor = await Doctor.findOne({ username: doctorUsername });
    if (!doctor) {
      return res.status(404).json({ error: 'Doctor account not found.' });
    }

    const removedAt = new Date();
    await Promise.all([
      Doctor.deleteOne({ _id: doctor._id }),
      Appointment.updateMany(
        {
          doctorUsername,
          status: { $in: ['Requested', 'Scheduled', 'Pending', 'Ongoing'] },
        },
        {
          $set: {
            status: 'Cancelled',
            cancelledAt: removedAt,
            shareWellnessData: false,
            shareMedicalRecords: false,
          },
          $push: {
            statusHistory: {
              previousStatus: 'Scheduled',
              nextStatus: 'Cancelled',
              changedAt: removedAt,
              changedBy: req.accountUser.username,
              reason: 'Doctor account permanently purged by administrator',
            },
          },
        }
      ),
      Patient.updateMany(
        { 'blockedDoctors.doctorUsername': doctorUsername },
        { $pull: { blockedDoctors: { doctorUsername } } }
      ),
      DoctorFeedback.deleteMany({ doctorUsername }),
      AdminMessage.deleteMany({ participantRole: 'doctor', participantUsername: doctorUsername }),
      DoctorReport.updateMany(
        { doctorUsername, status: 'Open' },
        {
          $set: {
            status: 'Doctor Removed',
            resolvedAt: removedAt,
            resolvedBy: req.accountUser.username,
          },
        }
      ),
    ]);

    return res.status(200).json({
      message: `Dr. ${doctor.displayName || doctor.username} has been permanently purged.`,
      removedDoctorUsername: doctorUsername,
    });
  } catch (error) {
    console.error('Failed to permanently purge doctor:', error);
    return res.status(500).json({ error: 'Could not permanently delete this doctor.' });
  }
});

router.delete('/doctors/:username', requireAdminAuth, async (req, res) => {
  try {
    const doctorUsername = String(req.params.username || '').trim();
    const doctor = await Doctor.findOne({ username: doctorUsername });
    if (!doctor) {
      return res.status(404).json({ error: 'Doctor account not found.' });
    }

    const removedAt = new Date();
    const deletionScheduledFor = new Date(removedAt.getTime() + 30 * 24 * 60 * 60 * 1000);
    doctor.removedByAdmin = true;
    doctor.removedAt = removedAt;
    doctor.removedBy = req.accountUser.username;
    doctor.deletionScheduledFor = deletionScheduledFor;
    doctor.verifiedDoctor = false;

    await Promise.all([
      doctor.save(),
      Appointment.updateMany(
        {
          doctorUsername,
          status: { $in: ['Requested', 'Scheduled', 'Pending', 'Ongoing'] },
        },
        {
          $set: {
            status: 'Cancelled',
            cancelledAt: removedAt,
            shareWellnessData: false,
            shareMedicalRecords: false,
          },
          $push: {
            statusHistory: {
              previousStatus: 'Scheduled',
              nextStatus: 'Cancelled',
              changedAt: removedAt,
              changedBy: req.accountUser.username,
              reason: 'Doctor account removed by administrator',
            },
          },
        }
      ),
      Patient.updateMany(
        { 'blockedDoctors.doctorUsername': doctorUsername },
        { $pull: { blockedDoctors: { doctorUsername } } }
      ),
      AdminMessage.deleteMany({ participantRole: 'doctor', participantUsername: doctorUsername }),
      DoctorReport.updateMany(
        { doctorUsername, status: 'Open' },
        {
          $set: {
            status: 'Doctor Removed',
            resolvedAt: removedAt,
            resolvedBy: req.accountUser.username,
          },
        }
      ),
    ]);

    return res.status(200).json({
      message: `Dr. ${doctor.displayName || doctor.username} has been removed/banned from AURA. You can restore the account anytime from Removed / Banned Doctors.`,
      removedDoctorUsername: doctorUsername,
    });
  } catch (error) {
    console.error('Failed to remove doctor:', error);
    return res.status(500).json({ error: 'Could not remove this doctor.' });
  }
});

module.exports = router;
