const mongoose = require("mongoose");

const adminMessageSchema = new mongoose.Schema(
  {
    participantRole: {
      type: String,
      enum: ["user", "doctor"],
      required: true,
      index: true,
    },
    participantUsername: {
      type: String,
      required: true,
      index: true,
    },
    participantDisplayName: {
      type: String,
      default: "",
    },
    senderRole: {
      type: String,
      enum: ["user", "doctor", "admin"],
      required: true,
    },
    senderUsername: {
      type: String,
      required: true,
    },
    senderDisplayName: {
      type: String,
      default: "",
    },
    subject: {
      type: String,
      default: "",
      trim: true,
      maxlength: 140,
    },
    body: {
      type: String,
      required: true,
      trim: true,
      maxlength: 2000,
    },
    deletedByParticipant: {
      type: Boolean,
      default: false,
    },
    deletedByAdmin: {
      type: Boolean,
      default: false,
    },
    archivedByParticipant: {
      type: Boolean,
      default: false,
    },
    archivedByAdmin: {
      type: Boolean,
      default: false,
    },
  },
  { timestamps: true }
);

adminMessageSchema.index({
  participantRole: 1,
  participantUsername: 1,
  createdAt: 1,
});

module.exports = mongoose.model("ADMIN_MESSAGE", adminMessageSchema);
