const express = require('express');
const mongoose = require('mongoose');
const Patient = require('../model/patient');
const Doctor = require('../model/doctor');
const DoctorReport = require('../model/doctorReport');
const DoctorFeedback = require('../model/doctorFeedback');
const AdminMessage = require('../model/adminMessage');
const {
  requireAccountAuth,
  requireDoctorAuth,
  requireAdminAuth,
  requireMedicalRecordsAuth,
} = require('../middleware/medicalRecordsAuth');

const router = express.Router();

async function getDoctorRatingSummary(doctorUsername) {
  const stats = await DoctorFeedback.aggregate([
    { $match: { doctorUsername } },
    {
      $group: {
        _id: '$doctorUsername',
        averageRating: { $avg: '$rating' },
        ratingCount: { $sum: 1 },
      },
    },
  ]);
  if (!stats.length) {
    return { averageRating: 0, ratingCount: 0 };
  }
  return {
    averageRating: Number(stats[0].averageRating.toFixed(1)),
    ratingCount: stats[0].ratingCount,
  };
}

function normalizeParticipantRole(role) {
  if (role === 'doctor') return 'doctor';
  if (role === 'user' || role === 'patient') return 'user';
  return null;
}

router.get('/blocked-doctors', requireMedicalRecordsAuth, async (req, res) => {
  try {
    const blocked = Array.isArray(req.medicalRecordsUser.blockedDoctors)
      ? req.medicalRecordsUser.blockedDoctors
      : [];
    const usernames = blocked.map((item) => item.doctorUsername).filter(Boolean);
    const liveDoctors = usernames.length
      ? await Doctor.find(
          { username: { $in: usernames }, deletionScheduledFor: null },
          'username displayName specialty qualifications'
        ).lean()
      : [];
    const liveMap = new Map(liveDoctors.map((doc) => [doc.username, doc]));

    const enriched = blocked
      .map((entry) => {
        const live = liveMap.get(entry.doctorUsername);
        return {
          doctorUsername: entry.doctorUsername,
          doctorName: live
            ? `Dr. ${live.displayName || live.username}`
            : entry.doctorName || `Dr. ${entry.doctorUsername}`,
          specialty: live?.specialty || entry.specialty || 'Medical Specialist',
          blockedAt: entry.blockedAt || null,
        };
      })
      .sort((a, b) => new Date(b.blockedAt || 0) - new Date(a.blockedAt || 0));

    return res.status(200).json({ blockedDoctors: enriched });
  } catch (error) {
    console.error('Failed to fetch blocked doctors:', error);
    return res.status(500).json({ error: 'Could not load blocked accounts.' });
  }
});

router.post('/blocked-doctors/:doctorUsername', requireMedicalRecordsAuth, async (req, res) => {
  try {
    const doctorUsername = String(req.params.doctorUsername || '').trim();
    if (!doctorUsername) {
      return res.status(400).json({ error: 'Doctor username is required.' });
    }

    const doctor = await Doctor.findOne(
      { username: doctorUsername, deletionScheduledFor: null },
      'username displayName specialty'
    ).lean();
    if (!doctor) {
      return res.status(404).json({ error: 'Doctor account not found.' });
    }

    const patient = req.medicalRecordsUser;
    const current = Array.isArray(patient.blockedDoctors) ? patient.blockedDoctors : [];
    const alreadyBlocked = current.some((entry) => entry.doctorUsername === doctor.username);

    if (!alreadyBlocked) {
      current.push({
        doctorUsername: doctor.username,
        doctorName: `Dr. ${doctor.displayName || doctor.username}`,
        specialty: doctor.specialty || 'Medical Specialist',
        blockedAt: new Date(),
      });
      patient.blockedDoctors = current;
      patient.markModified('blockedDoctors');
      await patient.save();
    }

    const namespace = req.app.get('appointmentUpdates');
    if (namespace) {
      namespace.to(`account:${doctor.username}`).emit('appointment-updated', {
        action: 'patient-blocked-doctor',
        doctorUsername: doctor.username,
        patientUsername: patient.username,
      });
    }

    return res.status(200).json({
      message: `Dr. ${doctor.displayName || doctor.username} has been blocked. Manage blocked accounts in Settings.`,
      blockedDoctors: patient.blockedDoctors,
    });
  } catch (error) {
    console.error('Failed to block doctor:', error);
    return res.status(500).json({ error: 'Could not block this doctor.' });
  }
});

router.delete('/blocked-doctors/:doctorUsername', requireMedicalRecordsAuth, async (req, res) => {
  try {
    const doctorUsername = String(req.params.doctorUsername || '').trim();
    const patient = req.medicalRecordsUser;
    const current = Array.isArray(patient.blockedDoctors) ? patient.blockedDoctors : [];
    const next = current.filter((entry) => entry.doctorUsername !== doctorUsername);

    patient.blockedDoctors = next;
    patient.markModified('blockedDoctors');
    await patient.save();

    const namespace = req.app.get('appointmentUpdates');
    if (namespace && doctorUsername) {
      namespace.to(`account:${doctorUsername}`).emit('appointment-updated', {
        action: 'patient-unblocked-doctor',
        doctorUsername,
        patientUsername: patient.username,
      });
    }

    return res.status(200).json({
      message: 'Account unblocked successfully.',
      blockedDoctors: next,
    });
  } catch (error) {
    console.error('Failed to unblock doctor:', error);
    return res.status(500).json({ error: 'Could not unblock this account.' });
  }
});

router.post('/reports', requireMedicalRecordsAuth, async (req, res) => {
  try {
    const doctorUsername = String(req.body?.doctorUsername || '').trim();
    const reason = String(req.body?.reason || '').trim();

    if (!doctorUsername) {
      return res.status(400).json({ error: 'Select a doctor to report.' });
    }
    if (reason.length < 5) {
      return res.status(400).json({ error: 'Please provide a reason for reporting (at least 5 characters).' });
    }
    if (reason.length > 1000) {
      return res.status(400).json({ error: 'Report reason must be 1,000 characters or fewer.' });
    }

    const doctor = await Doctor.findOne(
      { username: doctorUsername, deletionScheduledFor: null },
      'username displayName'
    ).lean();
    if (!doctor) {
      return res.status(404).json({ error: 'Doctor account not found.' });
    }

    const report = await DoctorReport.create({
      patientUsername: req.medicalRecordsUser.username,
      doctorUsername: doctor.username,
      doctorName: `Dr. ${doctor.displayName || doctor.username}`,
      reason,
      status: 'Open',
    });

    return res.status(201).json({
      message: 'Your report has been sent directly to the administrator for review.',
      report,
    });
  } catch (error) {
    console.error('Failed to submit doctor report:', error);
    return res.status(500).json({ error: 'Could not submit your report. Please try again.' });
  }
});

router.get('/feedback/my', requireMedicalRecordsAuth, async (req, res) => {
  try {
    const feedbacks = await DoctorFeedback.find({
      patientUsername: req.medicalRecordsUser.username,
    })
      .sort({ updatedAt: -1 })
      .lean();
    return res.status(200).json({ feedbacks });
  } catch (error) {
    console.error('Failed to load patient feedbacks:', error);
    return res.status(500).json({ error: 'Could not load your ratings and feedback.' });
  }
});

router.post('/feedback', requireMedicalRecordsAuth, async (req, res) => {
  try {
    const doctorUsername = String(req.body?.doctorUsername || '').trim();
    const rating = Number(req.body?.rating);
    const feedback = typeof req.body?.feedback === 'string' ? req.body.feedback.trim() : '';

    if (!doctorUsername) {
      return res.status(400).json({ error: 'Doctor username is required.' });
    }
    if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
      return res.status(400).json({ error: 'Select a star rating from 1 to 5.' });
    }
    if (feedback.length > 1200) {
      return res.status(400).json({ error: 'Feedback must be 1,200 characters or fewer.' });
    }

    const patient = req.medicalRecordsUser;
    const isBlocked = (patient.blockedDoctors || []).some(
      (entry) => entry.doctorUsername === doctorUsername
    );
    if (isBlocked) {
      return res.status(403).json({ error: 'Unblock this doctor in Settings before submitting feedback.' });
    }

    const doctor = await Doctor.findOne(
      { username: doctorUsername, deletionScheduledFor: null },
      'username displayName'
    ).lean();
    if (!doctor) {
      return res.status(404).json({ error: 'Doctor account not found.' });
    }

    const saved = await DoctorFeedback.findOneAndUpdate(
      {
        patientUsername: patient.username,
        doctorUsername: doctor.username,
      },
      {
        $set: {
          patientDisplayName: patient.displayName || patient.username,
          doctorName: `Dr. ${doctor.displayName || doctor.username}`,
          rating,
          feedback,
        },
        $setOnInsert: {
          patientUsername: patient.username,
          doctorUsername: doctor.username,
        },
      },
      { upsert: true, new: true, runValidators: true }
    );

    const ratingSummary = await getDoctorRatingSummary(doctor.username);

    return res.status(200).json({
      message: 'Your rating and feedback have been saved.',
      feedback: saved,
      ratingSummary,
    });
  } catch (error) {
    console.error('Failed to submit doctor feedback:', error);
    return res.status(500).json({ error: 'Could not save your rating and feedback.' });
  }
});

router.get('/feedback/doctor/:doctorUsername', requireDoctorAuth, async (req, res) => {
  try {
    const doctorUsername = String(req.params.doctorUsername || '').trim();
    if (req.accountUser.username !== doctorUsername) {
      return res.status(403).json({ error: 'You can only view your own feedback and ratings.' });
    }

    const [feedbacks, ratingSummary] = await Promise.all([
      DoctorFeedback.find({ doctorUsername }).sort({ updatedAt: -1 }).lean(),
      getDoctorRatingSummary(doctorUsername),
    ]);

    return res.status(200).json({
      averageRating: ratingSummary.averageRating,
      ratingCount: ratingSummary.ratingCount,
      feedbacks,
    });
  } catch (error) {
    console.error('Failed to load doctor feedback:', error);
    return res.status(500).json({ error: 'Could not load patient ratings and feedback.' });
  }
});

router.get('/messages/my', requireAccountAuth, async (req, res) => {
  try {
    const participantRole = normalizeParticipantRole(req.accountUser.role);
    if (!participantRole) {
      return res.status(403).json({ error: 'Use the Admin Portal to view administrator messages.' });
    }

    const rawMessages = await AdminMessage.find({
      participantRole,
      participantUsername: req.accountUser.username,
      deletedByParticipant: { $ne: true },
    })
      .sort({ createdAt: 1 })
      .limit(200)
      .lean();

    const messages = rawMessages.map((msg) => ({
      ...msg,
      archived: Boolean(msg.archivedByParticipant),
    }));

    return res.status(200).json({ messages });
  } catch (error) {
    console.error('Failed to load admin messages:', error);
    return res.status(500).json({ error: 'Could not load messages.' });
  }
});

router.patch('/messages/my/archive', requireAccountAuth, async (req, res) => {
  try {
    const participantRole = normalizeParticipantRole(req.accountUser.role);
    if (!participantRole) {
      return res.status(403).json({ error: 'Use the Admin Portal to manage administrator conversations.' });
    }
    const archived = Boolean(req.body?.archived);
    await AdminMessage.updateMany(
      {
        participantRole,
        participantUsername: req.accountUser.username,
        deletedByParticipant: { $ne: true },
      },
      { $set: { archivedByParticipant: archived } }
    );
    return res.status(200).json({
      message: archived ? 'Conversation archived.' : 'Conversation restored to inbox.',
      archived,
    });
  } catch (error) {
    console.error('Failed to archive conversation:', error);
    return res.status(500).json({ error: 'Could not update conversation archive status.' });
  }
});

router.patch('/messages/my/:messageId/archive', requireAccountAuth, async (req, res) => {
  try {
    const participantRole = normalizeParticipantRole(req.accountUser.role);
    if (!participantRole) {
      return res.status(403).json({ error: 'Use the Admin Portal to manage administrator messages.' });
    }
    const { messageId } = req.params;
    if (!mongoose.isValidObjectId(messageId)) {
      return res.status(400).json({ error: 'Invalid message identifier.' });
    }
    const archived = Boolean(req.body?.archived);
    const updated = await AdminMessage.findOneAndUpdate(
      {
        _id: messageId,
        participantRole,
        participantUsername: req.accountUser.username,
        deletedByParticipant: { $ne: true },
      },
      { $set: { archivedByParticipant: archived } },
      { new: true }
    ).lean();
    if (!updated) {
      return res.status(404).json({ error: 'Message not found.' });
    }
    return res.status(200).json({
      message: archived ? 'Message archived.' : 'Message restored to inbox.',
      updatedMessage: { ...updated, archived: Boolean(updated.archivedByParticipant) },
    });
  } catch (error) {
    console.error('Failed to archive message:', error);
    return res.status(500).json({ error: 'Could not update message archive status.' });
  }
});

router.delete('/messages/my/:messageId', requireAccountAuth, async (req, res) => {
  try {
    const participantRole = normalizeParticipantRole(req.accountUser.role);
    if (!participantRole) {
      return res.status(403).json({ error: 'Use the Admin Portal to manage administrator messages.' });
    }
    const { messageId } = req.params;
    if (!mongoose.isValidObjectId(messageId)) {
      return res.status(400).json({ error: 'Invalid message identifier.' });
    }
    const updated = await AdminMessage.findOneAndUpdate(
      {
        _id: messageId,
        participantRole,
        participantUsername: req.accountUser.username,
      },
      { $set: { deletedByParticipant: true } },
      { new: true }
    ).lean();
    if (!updated) {
      return res.status(404).json({ error: 'Message not found.' });
    }
    if (updated.deletedByParticipant && updated.deletedByAdmin) {
      await AdminMessage.deleteOne({ _id: updated._id });
    }
    return res.status(200).json({ message: 'Message deleted.' });
  } catch (error) {
    console.error('Failed to delete message:', error);
    return res.status(500).json({ error: 'Could not delete this message.' });
  }
});

router.delete('/messages/my', requireAccountAuth, async (req, res) => {
  try {
    const participantRole = normalizeParticipantRole(req.accountUser.role);
    if (!participantRole) {
      return res.status(403).json({ error: 'Use the Admin Portal to manage administrator conversations.' });
    }

    const filter = {
      participantRole,
      participantUsername: req.accountUser.username,
    };
    if (req.query.scope === 'archived') {
      filter.archivedByParticipant = true;
    } else if (req.query.scope === 'active') {
      filter.archivedByParticipant = { $ne: true };
    }

    await AdminMessage.updateMany(filter, { $set: { deletedByParticipant: true } });
    await AdminMessage.deleteMany({
      participantRole,
      participantUsername: req.accountUser.username,
      deletedByParticipant: true,
      deletedByAdmin: true,
    });

    return res.status(200).json({ message: 'Conversation deleted.' });
  } catch (error) {
    console.error('Failed to delete conversation:', error);
    return res.status(500).json({ error: 'Could not delete this conversation.' });
  }
});

router.post('/messages/my', requireAccountAuth, async (req, res) => {
  try {
    const participantRole = normalizeParticipantRole(req.accountUser.role);
    if (!participantRole) {
      return res.status(403).json({ error: 'Use the Admin Portal to reply to accounts.' });
    }

    const subject = typeof req.body?.subject === 'string' ? req.body.subject.trim().slice(0, 140) : '';
    const body = typeof req.body?.body === 'string' ? req.body.body.trim() : '';
    if (!body) {
      return res.status(400).json({ error: 'Please enter a message before sending.' });
    }
    if (body.length > 2000) {
      return res.status(400).json({ error: 'Message must be 2,000 characters or fewer.' });
    }

    const displayName =
      participantRole === 'doctor'
        ? `Dr. ${req.accountUser.displayName || req.accountUser.username}`
        : req.accountUser.displayName || req.accountUser.username;

    const created = await AdminMessage.create({
      participantRole,
      participantUsername: req.accountUser.username,
      participantDisplayName: displayName,
      senderRole: participantRole,
      senderUsername: req.accountUser.username,
      senderDisplayName: displayName,
      subject,
      body,
    });

    return res.status(201).json({
      message: { ...created.toObject(), archived: false },
    });
  } catch (error) {
    console.error('Failed to send message to admin:', error);
    return res.status(500).json({ error: 'Could not send your message to the administrator.' });
  }
});

router.get('/admin/messages', requireAdminAuth, async (req, res) => {
  try {
    const [activePatients, activeDoctors] = await Promise.all([
      Patient.find({ deletionScheduledFor: null }, 'username').lean(),
      Doctor.find({ deletionScheduledFor: null }, 'username').lean(),
    ]);
    const activePatientUsernames = activePatients.map((p) => p.username);
    const activeDoctorUsernames = activeDoctors.map((d) => d.username);

    await AdminMessage.deleteMany({
      $or: [
        { participantRole: 'user', participantUsername: { $nin: activePatientUsernames } },
        { participantRole: 'doctor', participantUsername: { $nin: activeDoctorUsernames } },
      ],
    });

    const rawMessages = await AdminMessage.find({ deletedByAdmin: { $ne: true } })
      .sort({ createdAt: 1 })
      .limit(500)
      .lean();

    const messages = rawMessages.map((msg) => ({
      ...msg,
      archived: Boolean(msg.archivedByAdmin),
    }));

    return res.status(200).json({ messages });
  } catch (error) {
    console.error('Failed to fetch administrator inbox:', error);
    return res.status(500).json({ error: 'Could not load administrator messages.' });
  }
});

router.patch('/admin/messages/:messageId/archive', requireAdminAuth, async (req, res) => {
  try {
    const { messageId } = req.params;
    if (!mongoose.isValidObjectId(messageId)) {
      return res.status(400).json({ error: 'Invalid message identifier.' });
    }
    const archived = Boolean(req.body?.archived);
    const updated = await AdminMessage.findOneAndUpdate(
      { _id: messageId, deletedByAdmin: { $ne: true } },
      { $set: { archivedByAdmin: archived } },
      { new: true }
    ).lean();
    if (!updated) {
      return res.status(404).json({ error: 'Message not found.' });
    }
    return res.status(200).json({
      message: archived ? 'Message archived.' : 'Message restored to inbox.',
      updatedMessage: { ...updated, archived: Boolean(updated.archivedByAdmin) },
    });
  } catch (error) {
    console.error('Failed to archive administrator message:', error);
    return res.status(500).json({ error: 'Could not update message archive status.' });
  }
});

router.delete('/admin/messages/:messageId', requireAdminAuth, async (req, res) => {
  try {
    const { messageId } = req.params;
    if (!mongoose.isValidObjectId(messageId)) {
      return res.status(400).json({ error: 'Invalid message identifier.' });
    }
    const updated = await AdminMessage.findOneAndUpdate(
      { _id: messageId },
      { $set: { deletedByAdmin: true } },
      { new: true }
    ).lean();
    if (!updated) {
      return res.status(404).json({ error: 'Message not found.' });
    }
    if (updated.deletedByParticipant && updated.deletedByAdmin) {
      await AdminMessage.deleteOne({ _id: updated._id });
    }
    return res.status(200).json({ message: 'Message deleted.' });
  } catch (error) {
    console.error('Failed to delete administrator message:', error);
    return res.status(500).json({ error: 'Could not delete this message.' });
  }
});

router.patch('/admin/messages/:participantRole/:participantUsername/archive', requireAdminAuth, async (req, res) => {
  try {
    const participantRole = normalizeParticipantRole(req.params.participantRole);
    const participantUsername = String(req.params.participantUsername || '').trim();
    if (!participantRole || !participantUsername) {
      return res.status(400).json({ error: 'Choose a valid conversation to update.' });
    }
    const archived = Boolean(req.body?.archived);
    await AdminMessage.updateMany(
      {
        participantRole,
        participantUsername,
        deletedByAdmin: { $ne: true },
      },
      { $set: { archivedByAdmin: archived } }
    );
    return res.status(200).json({
      message: archived ? 'Conversation archived.' : 'Conversation restored to inbox.',
      archived,
    });
  } catch (error) {
    console.error('Failed to archive administrator conversation:', error);
    return res.status(500).json({ error: 'Could not update conversation archive status.' });
  }
});

router.delete('/admin/messages/:participantRole/:participantUsername', requireAdminAuth, async (req, res) => {
  try {
    const participantRole = normalizeParticipantRole(req.params.participantRole);
    const participantUsername = String(req.params.participantUsername || '').trim();
    if (!participantRole || !participantUsername) {
      return res.status(400).json({ error: 'Choose a valid conversation to delete.' });
    }

    const filter = {
      participantRole,
      participantUsername,
    };
    if (req.query.scope === 'archived') {
      filter.archivedByAdmin = true;
    } else if (req.query.scope === 'active') {
      filter.archivedByAdmin = { $ne: true };
    }

    await AdminMessage.updateMany(filter, { $set: { deletedByAdmin: true } });
    await AdminMessage.deleteMany({
      participantRole,
      participantUsername,
      deletedByParticipant: true,
      deletedByAdmin: true,
    });

    return res.status(200).json({ message: 'Conversation deleted.' });
  } catch (error) {
    console.error('Failed to delete administrator conversation:', error);
    return res.status(500).json({ error: 'Could not delete this conversation.' });
  }
});

router.post('/admin/messages', requireAdminAuth, async (req, res) => {
  try {
    const participantRole = normalizeParticipantRole(req.body?.participantRole);
    const participantUsername = String(req.body?.participantUsername || '').trim();
    const subject = typeof req.body?.subject === 'string' ? req.body.subject.trim().slice(0, 140) : '';
    const body = typeof req.body?.body === 'string' ? req.body.body.trim() : '';

    if (!participantRole || !participantUsername) {
      return res.status(400).json({ error: 'Select a patient or doctor recipient.' });
    }
    if (!body) {
      return res.status(400).json({ error: 'Please enter a message before sending.' });
    }
    if (body.length > 2000) {
      return res.status(400).json({ error: 'Message must be 2,000 characters or fewer.' });
    }

    const targetAccount =
      participantRole === 'doctor'
        ? await Doctor.findOne({ username: participantUsername, deletionScheduledFor: null }, 'username displayName').lean()
        : await Patient.findOne({ username: participantUsername, deletionScheduledFor: null }, 'username displayName').lean();

    if (!targetAccount) {
      return res.status(404).json({ error: 'Recipient account was not found.' });
    }

    const participantDisplayName =
      participantRole === 'doctor'
        ? `Dr. ${targetAccount.displayName || targetAccount.username}`
        : targetAccount.displayName || targetAccount.username;

    const created = await AdminMessage.create({
      participantRole,
      participantUsername: targetAccount.username,
      participantDisplayName,
      senderRole: 'admin',
      senderUsername: req.accountUser.username,
      senderDisplayName: req.accountUser.displayName || 'Administrator',
      subject,
      body,
    });

    return res.status(201).json({
      message: { ...created.toObject(), archived: false },
    });
  } catch (error) {
    console.error('Failed to send administrator message:', error);
    return res.status(500).json({ error: 'Could not send message.' });
  }
});

module.exports = router;
