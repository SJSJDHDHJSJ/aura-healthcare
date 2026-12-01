const mongoose = require("mongoose");

const doctorFeedbackSchema = new mongoose.Schema(
  {
    patientUsername: {
      type: String,
      required: true,
      index: true,
    },
    patientDisplayName: {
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
      default: "",
    },
    rating: {
      type: Number,
      required: true,
      min: 1,
      max: 5,
    },
    feedback: {
      type: String,
      default: "",
      trim: true,
      maxlength: 1200,
    },
  },
  { timestamps: true }
);

doctorFeedbackSchema.index(
  { patientUsername: 1, doctorUsername: 1 },
  { unique: true }
);

module.exports = mongoose.model("DOCTOR_FEEDBACK", doctorFeedbackSchema);
