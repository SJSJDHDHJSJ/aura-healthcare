const mongoose = require('mongoose');

const medicalRecordSchema = new mongoose.Schema(
  {
    owner: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'USER',
      required: true,
      index: true,
    },
    originalName: {
      type: String,
      required: true,
      maxlength: 180,
    },
    category: {
      type: String,
      enum: ['Blood test', 'Imaging / scan', 'Prescription', 'Other'],
      default: 'Other',
    },
    notes: {
      type: String,
      maxlength: 500,
      default: '',
    },
    bytes: {
      type: Number,
      default: 0,
    },
    publicId: {
      type: String,
      default: '',
    },
    recordType: {
      type: String,
      enum: ['uploaded-pdf', 'e-prescription', 'lifestyle-suggestion'],
      default: 'uploaded-pdf',
    },
    appointmentId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'APPOINTMENT',
      default: null,
      index: true,
    },
    content: {
      type: String,
      maxlength: 5000,
      default: '',
    },
  },
  { timestamps: true }
);

module.exports = mongoose.model('MEDICAL_RECORD', medicalRecordSchema);
