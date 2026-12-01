const mongoose = require("mongoose");

const appointmentSchema = new mongoose.Schema(
  {
    patientUsername: {
      type: String,
      required: true,
      index: true,
    },
    patientMail: {
      type: String,
      default: "",
    },
    doctorUsername: {
      type: String,
      required: true,
      index: true,
    },
    doctorName: {
      type: String,
      required: true,
    },
    specialty: {
      type: String,
      default: "General Consultation",
    },
    slot: {
      type: String,
      default: "",
    },
    scheduledStart: {
      type: Date,
      default: null,
    },
    scheduledEnd: {
      type: Date,
      default: null,
    },
    timeZone: {
      type: String,
      default: "",
    },
    reason: {
      type: String,
      default: "General Wellness & Health Consultation",
    },
    mode: {
      type: String,
      default: "HD Video Consultation",
    },
    status: {
      type: String,
      enum: ["Requested", "Scheduled", "Pending", "Ongoing", "Completed", "Cancelled", "Missed"],
      default: "Scheduled",
    },
    completedAt: {
      type: Date,
      default: null,
    },
    cancelledAt: {
      type: Date,
      default: null,
    },
    doctorArchivedAt: {
      type: Date,
      default: null,
    },
    patientArchivedAt: {
      type: Date,
      default: null,
    },
    patientDeletedAt: {
      type: Date,
      default: null,
    },
    patientJoinedAt: {
      type: Date,
      default: null,
    },
    doctorJoinedAt: {
      type: Date,
      default: null,
    },
    missedAt: {
      type: Date,
      default: null,
    },
    rescheduleHistory: {
      type: Array,
      default: [],
    },
    statusHistory: {
      type: Array,
      default: [],
    },
    shareWellnessData: {
      type: Boolean,
      default: false,
    },
    shareMedicalRecords: {
      type: Boolean,
      default: false,
    },
    consentVersion: {
      type: Number,
      default: 0,
    },
    patientAlias: {
      type: String,
      maxlength: 80,
      default: "",
    },
    prescription: {
      type: String,
      default: "",
    },
    clinicalNote: {
      type: String,
      default: "",
    },
    chatMessages: {
      type: Array,
      default: [],
    },
  },
  { timestamps: true, autoIndex: false }
);

appointmentSchema.index(
  { doctorUsername: 1, scheduledStart: 1 },
  {
    name: "doctor_active_appointment_slot_unique",
    unique: true,
    partialFilterExpression: {
      scheduledStart: { $type: "date" },
      $or: [
        { status: "Scheduled" },
        { status: "Pending" },
        { status: "Ongoing" },
      ],
    },
  }
);

module.exports = mongoose.model("APPOINTMENT", appointmentSchema);
