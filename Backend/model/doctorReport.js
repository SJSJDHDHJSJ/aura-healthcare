const mongoose = require("mongoose");

const doctorReportSchema = new mongoose.Schema(
  {
    patientUsername: {
      type: String,
      required: true,
      index: true,
    },
    doctorUsername: {
      type: String,
      required: true,
      index: true,
    },
    doctorName: {
      type: String,
      default: "",
    },
    reason: {
      type: String,
      required: true,
      trim: true,
      maxlength: 1000,
    },
    status: {
      type: String,
      enum: ["Open", "Dismissed", "Doctor Removed"],
      default: "Open",
    },
    resolvedAt: {
      type: Date,
      default: null,
    },
    resolvedBy: {
      type: String,
      default: "",
    },
    archived: {
      type: Boolean,
      default: false,
      index: true,
    },
    archivedAt: {
      type: Date,
      default: null,
    },
  },
  { timestamps: true }
);

module.exports = mongoose.model("DOCTOR_REPORT", doctorReportSchema);
