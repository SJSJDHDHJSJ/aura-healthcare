const mongoose = require("mongoose");

const adminSchema = new mongoose.Schema(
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
      default: "Administrator",
    },
    role: {
      type: String,
      enum: ["admin"],
      default: "admin",
    },
    permissions: {
      type: [String],
      default: ["verify_doctors", "manage_users", "view_analytics", "system_config"],
    },
    lastLoginAt: {
      type: Date,
      default: null,
    },
    deletionScheduledFor: {
      type: Date,
      default: null,
      index: true,
    },
  },
  { timestamps: true, minimize: false }
);

module.exports = mongoose.model("ADMIN", adminSchema);
