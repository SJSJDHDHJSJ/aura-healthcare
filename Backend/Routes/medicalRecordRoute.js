const crypto = require('crypto');
const { Readable } = require('stream');
const express = require('express');
const multer = require('multer');
const cloudinary = require('../config/cloudinary');
const MedicalRecord = require('../model/medicalRecord');
const Appointment = require('../model/appointment');
const Patient = require('../model/patient');
const {
  requireDoctorAuth,
  requireMedicalRecordsAuth,
} = require('../middleware/medicalRecordsAuth');
const { emitAppointmentUpdate } = require('../sockets/appointmentSocket');

const router = express.Router();
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 15 * 1024 * 1024, files: 1 },
  fileFilter: (_req, file, callback) => {
    if (file.mimetype !== 'application/pdf') {
      return callback(new Error('Only PDF medical records are supported.'));
    }
    return callback(null, true);
  },
});

function uploadPrivatePdf(file, userId) {
  return new Promise((resolve, reject) => {
    const stream = cloudinary.uploader.upload_stream(
      {
        folder: `aura_medical_records/${userId}`,
        public_id: crypto.randomUUID(),
        resource_type: 'raw',
        type: 'authenticated',
        format: 'pdf',
        overwrite: false,
      },
      (error, result) => {
        if (error) return reject(error);
        return resolve(result);
      }
    );
    Readable.from(file.buffer).pipe(stream);
  });
}

async function getSharingHandler(req, res) {
  try {
    const appointments = await Appointment.find({
      patientUsername: req.medicalRecordsUser.username,
    })
      .select('doctorUsername doctorName slot status shareWellnessData shareMedicalRecords consentVersion')
      .sort({ createdAt: -1 })
      .lean();
    return res.status(200).json({
      appointments: appointments.map((appointment) => ({
        ...appointment,
        shareWellnessData:
          appointment.status !== 'Cancelled' &&
          Boolean(appointment.shareWellnessData),
        shareMedicalRecords:
          appointment.status !== 'Cancelled' &&
          Boolean(appointment.shareMedicalRecords),
      })),
    });
  } catch (error) {
    console.error('Failed to fetch patient sharing settings:', error);
    return res.status(500).json({ error: 'Failed to load sharing settings.' });
  }
}

async function patchSharingHandler(req, res) {
  try {
    const { shareWellnessData, shareMedicalRecords } = req.body;
    if (
      typeof shareWellnessData !== 'boolean' ||
      typeof shareMedicalRecords !== 'boolean'
    ) {
      return res.status(400).json({ error: 'Choose valid sharing preferences.' });
    }

    const appointment = await Appointment.findOne({
      _id: req.params.appointmentId,
      patientUsername: req.medicalRecordsUser.username,
    });
    if (!appointment) {
      return res.status(404).json({ error: 'Appointment not found.' });
    }
    if (
      appointment.status === 'Cancelled' &&
      (shareWellnessData || shareMedicalRecords)
    ) {
      return res.status(400).json({ error: 'Sharing cannot be enabled for a cancelled appointment.' });
    }

    appointment.shareWellnessData = shareWellnessData;
    appointment.shareMedicalRecords = shareMedicalRecords;
    appointment.consentVersion = 1;
    await appointment.save();
    emitAppointmentUpdate(req, appointment, 'sharing-updated');
    return res.status(200).json({
      message: 'Sharing preferences updated.',
      appointment: {
        _id: appointment._id,
        shareWellnessData: appointment.shareWellnessData,
        shareMedicalRecords: appointment.shareMedicalRecords,
      },
    });
  } catch (error) {
    console.error('Failed to update patient sharing settings:', error);
    return res.status(500).json({ error: 'Failed to update sharing preferences.' });
  }
}

router.get('/sharing', requireMedicalRecordsAuth, getSharingHandler);
router.get('/', (req, res, next) => {
  if (req.baseUrl === '/sharing') {
    return requireMedicalRecordsAuth(req, res, () => getSharingHandler(req, res));
  }
  return next();
});

router.patch('/sharing/:appointmentId', requireMedicalRecordsAuth, patchSharingHandler);
router.patch('/:appointmentId', (req, res, next) => {
  if (req.baseUrl === '/sharing') {
    return requireMedicalRecordsAuth(req, res, () => patchSharingHandler(req, res));
  }
  return next();
});

router.get('/', requireMedicalRecordsAuth, async (req, res) => {
  try {
    const records = await MedicalRecord.find({ owner: req.medicalRecordsUser._id })
      .select('-publicId -owner')
      .sort({ createdAt: -1 })
      .lean();
    return res.status(200).json({ records });
  } catch (error) {
    console.error('Failed to fetch medical records:', error);
    return res.status(500).json({ error: 'Failed to load medical records.' });
  }
});

function handlePdfUpload(req, res, next) {
  upload.single('record')(req, res, (error) => {
    if (!error) return next();
    const status = error instanceof multer.MulterError && error.code === 'LIMIT_FILE_SIZE'
      ? 413
      : 400;
    return res.status(status).json({ error: error.message || 'Invalid PDF upload.' });
  });
}

router.post('/', requireMedicalRecordsAuth, handlePdfUpload, async (req, res) => {
  try {
    if (!req.file || req.file.buffer.subarray(0, 5).toString() !== '%PDF-') {
      return res.status(400).json({ error: 'Choose a valid PDF file.' });
    }

    if (
      !process.env.CLOUDINARY_CLOUD_NAME ||
      !process.env.CLOUDINARY_API_KEY ||
      !process.env.CLOUDINARY_API_SECRET
    ) {
      return res.status(503).json({ error: 'Private document storage is not configured.' });
    }

    const allowedCategories = ['Blood test', 'Imaging / scan', 'Prescription', 'Other'];
    const category = allowedCategories.includes(req.body.category)
      ? req.body.category
      : 'Other';
    const originalName = String(req.file.originalname || 'medical-record.pdf')
      .replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_')
      .slice(0, 180);
    const notes = String(req.body.notes || '').trim().slice(0, 500);
    const uploaded = await uploadPrivatePdf(req.file, req.medicalRecordsUser._id);
    try {
      const record = await MedicalRecord.create({
        owner: req.medicalRecordsUser._id,
        originalName,
        category,
        notes,
        bytes: req.file.size,
        publicId: uploaded.public_id,
      });
      return res.status(201).json({
        message: 'Medical record uploaded securely.',
        record: {
          _id: record._id,
          originalName: record.originalName,
          category: record.category,
          notes: record.notes,
          bytes: record.bytes,
          createdAt: record.createdAt,
        },
      });
    } catch (error) {
      await cloudinary.uploader.destroy(uploaded.public_id, {
        resource_type: 'raw',
        type: 'authenticated',
      });
      throw error;
    }
  } catch (error) {
    console.error('Failed to upload medical record:', error);
    return res.status(500).json({ error: 'Failed to upload medical record.' });
  }
});

router.get(
  '/shared/:appointmentId/:recordId/download',
  requireDoctorAuth,
  async (req, res) => {
    try {
      const appointment = await Appointment.findOne({
        _id: req.params.appointmentId,
        doctorUsername: req.accountUser.username,
        status: { $ne: 'Cancelled' },
        consentVersion: 1,
        shareMedicalRecords: true,
      });
      if (!appointment) {
        return res.status(404).json({ error: 'Shared record not found.' });
      }

      const patient = await Patient.findOne({
        username: appointment.patientUsername,
        deletionScheduledFor: null,
      }).select('_id');
      if (!patient) {
        return res.status(404).json({ error: 'Shared record not found.' });
      }

      const record = await MedicalRecord.findOne({
        _id: req.params.recordId,
        owner: patient._id,
      });
      if (!record) {
        return res.status(404).json({ error: 'Shared record not found.' });
      }
      if (!record.publicId) {
        return res.status(404).json({ error: 'This text record is available in the records view.' });
      }

      const url = cloudinary.utils.private_download_url(record.publicId, 'pdf', {
        resource_type: 'raw',
        type: 'authenticated',
        expires_at: Math.floor(Date.now() / 1000) + 60,
        attachment: true,
      });
      return res.status(200).json({ url });
    } catch (error) {
      console.error('Failed to create shared medical record download link:', error);
      return res.status(500).json({ error: 'Failed to open shared medical record.' });
    }
  }
);

router.get('/:recordId/download', requireMedicalRecordsAuth, async (req, res) => {
  try {
    const record = await MedicalRecord.findOne({
      _id: req.params.recordId,
      owner: req.medicalRecordsUser._id,
    });
    if (!record) return res.status(404).json({ error: 'Medical record not found.' });

    if (!record.publicId) {
      return res.status(404).json({ error: 'Text-based clinical records are not downloadable as PDFs.' });
    }

    const url = cloudinary.utils.private_download_url(record.publicId, 'pdf', {
      resource_type: 'raw',
      type: 'authenticated',
      expires_at: Math.floor(Date.now() / 1000) + 5 * 60,
      attachment: true,
    });
    return res.status(200).json({ url });
  } catch (error) {
    console.error('Failed to create medical record download link:', error);
    return res.status(500).json({ error: 'Failed to open medical record.' });
  }
});

router.delete('/:recordId', requireMedicalRecordsAuth, async (req, res) => {
  try {
    const record = await MedicalRecord.findOne({
      _id: req.params.recordId,
      owner: req.medicalRecordsUser._id,
    });
    if (!record) return res.status(404).json({ error: 'Medical record not found.' });

    if (record.publicId) {
      await cloudinary.uploader.destroy(record.publicId, {
        resource_type: 'raw',
        type: 'authenticated',
      });
    }
    await record.deleteOne();
    return res.status(200).json({ message: 'Medical record deleted.' });
  } catch (error) {
    console.error('Failed to delete medical record:', error);
    return res.status(500).json({ error: 'Failed to delete medical record.' });
  }
});

module.exports = router;
