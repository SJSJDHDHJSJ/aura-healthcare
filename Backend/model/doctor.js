const mongoose = require("mongoose");

const doctorSchema = new mongoose.Schema(
  {
    username: {
      type: String,
      required: true,
      unique: true,
      trim: true,
    },
    password: {
      type: String,
      required: true,
    },
    mailid: {
      type: String,
      required: true,
      trim: true,
      lowercase: true,
      unique: true,
    },
    displayName: {
      type: String,
      trim: true,
      maxlength: 60,
      default: "",
    },
    role: {
      type: String,
      enum: ["doctor"],
      default: "doctor",
    },
    isVerified: {
      type: Boolean,
      default: false,
    },
    gender: {
      type: String,
      default: "",
    },
    profilePic: {
      type: String,
      default: "",
    },
    specialty: {
      type: String,
      default: "Internal Medicine & Preventive Care",
    },
    qualifications: {
      type: String,
      default: "MBBS, MD",
    },
    licenseNumber: {
      type: String,
      default: "",
    },
    consultationFee: {
      type: String,
      default: "$45 / session",
    },
    appointmentAvailability: {
      type: Object,
      default: {
        timeZone: "UTC",
        slotDurationMinutes: 30,
        weeklyAvailability: [],
      },
    },
    verifiedDoctor: {
      type: Boolean,
      default: true,
    },
    otp: {
      type: Number,
    },
    otpHash: {
      type: String,
      select: false,
    },
    otpPurpose: {
      type: String,
      enum: ["verification", "password-reset", "username-recovery", null],
      default: null,
    },
    otpExpiry: {
      type: Date,
    },
    otpRequestedAt: {
      type: Date,
    },
    otpAttempts: {
      type: Number,
      default: 0,
    },
    usernameRecoveryTokenHash: {
      type: String,
      select: false,
    },
    usernameRecoveryTokenExpiry: {
      type: Date,
      select: false,
    },
    deletionScheduledFor: {
      type: Date,
      default: null,
      index: true,
    },
    removedByAdmin: {
      type: Boolean,
      default: false,
    },
    removedAt: {
      type: Date,
      default: null,
    },
    removedBy: {
      type: String,
      default: "",
    },
  },
  { timestamps: true, minimize: false }
);

module.exports = mongoose.model("DOCTOR", doctorSchema);
