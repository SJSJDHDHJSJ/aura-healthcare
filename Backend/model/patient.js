const mongoose = require("mongoose");

const patientSchema = new mongoose.Schema(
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
      enum: ["user", "patient"],
      default: "user",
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
    questionnaire: {
      type: Object,
      default: { completedSections: {} },
    },
    wellnessMetrics: {
      type: Object,
      default: {
        calories: 0,
        hydrationCups: 0,
        sleepHours: 0,
        steps: 0,
        treadmillDistanceMeters: 0,
        mood: "Not logged yet",
        lastActiveDate: "",
      },
    },
    dailyHistory: {
      type: Array,
      default: [],
    },
    womensHealthData: {
      type: Object,
      default: {
        cycleData: {},
        logs: [],
        concerns: {},
      },
    },
    mealLogs: {
      type: Array,
      default: [],
    },
    cycleLogs: {
      type: Array,
      default: [],
    },
    fitnessDevices: {
      type: Array,
      default: [],
    },
    fitnessSamples: {
      type: Array,
      default: [],
    },
    blockedDoctors: {
      type: [
        {
          doctorUsername: { type: String, required: true, trim: true },
          doctorName: { type: String, default: "" },
          specialty: { type: String, default: "" },
          blockedAt: { type: Date, default: Date.now },
        },
      ],
      default: [],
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
  },
  { timestamps: true, minimize: false }
);

module.exports = mongoose.model("PATIENT", patientSchema);
