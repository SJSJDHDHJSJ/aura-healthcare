const path = require("path");
require("dotenv").config({ path: path.join(__dirname, ".env") });
const express = require("express");
const http = require("http");
const { Server } = require("socket.io");
const cors = require("cors");
const bcrypt = require("bcrypt");
const mongoose = require("mongoose");
const Patient = require("./model/patient");
const Doctor = require("./model/doctor");
const Admin = require("./model/admin");
const Appointment = require("./model/appointment");
const MedicalRecord = require("./model/medicalRecord");
const DoctorFeedback = require("./model/doctorFeedback");
const DoctorReport = require("./model/doctorReport");
const AdminMessage = require("./model/adminMessage");
const cloudinary = require("./config/cloudinary");
const { MODEL_NAME, verifyGeminiConnection } = require("./config/gemini");
const initVideoSocket = require("./sockets/videoSocket");
const initAppointmentSocket = require("./sockets/appointmentSocket");

const app = express();
const allowedOrigins = (process.env.FRONTEND_ORIGIN || "http://localhost:5173,http://127.0.0.1:5173")
  .split(",")
  .map((origin) => origin.trim())
  .filter(Boolean);
const corsOptions = {
  origin(origin, callback) {
    if (!origin || allowedOrigins.includes(origin)) return callback(null, true);
    return callback(new Error("This origin is not allowed to access the AURA API."));
  },
  methods: ["GET", "POST", "PUT", "PATCH", "DELETE"],
  credentials: true,
};
app.use(cors(corsOptions));
app.use(express.json());
const server = http.createServer(app);
const io = new Server(server, {
  cors: corsOptions,
});

server.on("error", (error) => {
  if (error.code === "EADDRINUSE") {
    console.error(
      `Port ${port || 3000} is already in use. Stop the other backend process, then run npm.cmd run dev once.`
    );
    process.exit(1);
    return;
  }
  console.error("HTTP/Socket.IO server error:", error);
  process.exit(1);
});

initVideoSocket(io);
app.set("appointmentUpdates", initAppointmentSocket(io));
app.use("/patients", require("./Routes/patientRoute"));
app.use("/admin", require("./Routes/adminRoute"));
app.use("/doctors", require("./Routes/doctorRoute"));
app.use("/appointments", require("./Routes/appointmentRoute"));
app.use("/video", require("./Routes/videoRoute"));
app.use("/medical-records", require("./Routes/medicalRecordRoute"));
app.use("/sharing", require("./Routes/medicalRecordRoute"));
app.use("/images", require("./Routes/imageRoutes"));
app.use("/ai", require("./Routes/aiRoutes"));
app.use("/fitness", require("./Routes/fitnessRoute"));
app.use("/engagement", require("./Routes/engagementRoute"));

const mongoUri =
  (process.env.CONNECTION && process.env.CONNECTION.trim()) ||
  "mongodb://127.0.0.1:27017/healthcare";
const port = process.env.PORT === undefined ? 3000 : Number(process.env.PORT);
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error("PORT must be an integer between 1 and 65535.");
}

async function ensureAppointmentIndexes() {
  let indexes = [];
  try {
    indexes = await Appointment.collection.indexes();
  } catch (error) {
    if (error.code !== 26 && error.codeName !== "NamespaceNotFound") {
      throw error;
    }
  }

  const slotIndexes = indexes.filter(
    (index) =>
      index.key?.doctorUsername === 1 &&
      index.key?.scheduledStart === 1
  );
  for (const index of slotIndexes) {
    const activeStatuses = (index.partialFilterExpression?.$or || [])
      .map((condition) => condition.status)
      .filter(Boolean);
    const isCurrentIndex =
      index.name === "doctor_active_appointment_slot_unique" &&
      index.unique === true &&
      index.partialFilterExpression?.scheduledStart?.$type === "date" &&
      ["Scheduled", "Pending", "Ongoing"].every((status) =>
        activeStatuses.includes(status)
      );
    if (!isCurrentIndex) {
      await Appointment.collection.dropIndex(index.name);
    }
  }

  await Appointment.createIndexes();
}

async function purgeExpiredAccounts() {
  const now = new Date();
  const [expiredPatients, expiredDoctors, expiredAdmins] = await Promise.all([
    Patient.find({ deletionScheduledFor: { $lte: now } }, "username _id").lean(),
    Doctor.find({ deletionScheduledFor: { $lte: now }, removedByAdmin: { $ne: true } }, "username _id").lean(),
    Admin.find({ deletionScheduledFor: { $lte: now } }, "username _id").lean(),
  ]);

  const expiredAll = [...expiredPatients, ...expiredDoctors, ...expiredAdmins];
  if (!expiredAll.length) return;

  const usernames = expiredAll.map((u) => u.username);
  const ids = expiredAll.map((u) => u._id);

  const medicalRecords = await MedicalRecord.find({
    owner: { $in: ids },
  }).select("publicId");
  await Promise.all(
    medicalRecords
      .filter((record) => record.publicId)
      .map((record) =>
        cloudinary.uploader.destroy(record.publicId, {
          resource_type: "raw",
          type: "authenticated",
        })
      )
  );
  await MedicalRecord.deleteMany({ owner: { $in: ids } });
  await Appointment.deleteMany({
    $or: [
      { patientUsername: { $in: usernames } },
      { doctorUsername: { $in: usernames } },
    ],
  });
  await AdminMessage.deleteMany({
    participantUsername: { $in: usernames },
  });
  const [pr, dr, ar] = await Promise.all([
    Patient.deleteMany({ username: { $in: usernames } }),
    Doctor.deleteMany({ username: { $in: usernames } }),
    Admin.deleteMany({ username: { $in: usernames } }),
  ]);
  const total = pr.deletedCount + dr.deletedCount + ar.deletedCount;
  console.log(`Permanently deleted ${total} expired account(s).`);
}

async function cleanStrayIndexes() {
  for (const model of [Patient, Doctor]) {
    try {
      const indexes = await model.collection.indexes();
      const stray = indexes.find((i) => i.name === "user_1");
      if (stray) {
        await model.collection.dropIndex("user_1");
        console.log(`Dropped stray user_1 index from ${model.collection.name}`);
      }
    } catch {
      
    }
  }
}

async function ensureSeedAdmin() {
  const adminEmail = (process.env.ADMIN_EMAIL || "").trim().toLowerCase();
  const adminPassword = (process.env.ADMIN_PASSWORD || "").trim();
  const adminUsername = (process.env.ADMIN_USERNAME || "admin").trim();

  if (!adminEmail || !adminPassword) {
    console.warn(
      "Admin seed skipped: set ADMIN_EMAIL and ADMIN_PASSWORD in Backend/.env to enable admin login."
    );
    return;
  }

  const existing = await Admin.findOne({
    $or: [{ mailid: adminEmail }, { username: adminUsername }],
  });

  if (!existing) {
    const hashedPassword = await bcrypt.hash(adminPassword, 10);
    await Admin.create({
      username: adminUsername,
      mailid: adminEmail,
      displayName: "Administrator",
      password: hashedPassword,
      role: "admin",
    });
    console.log(`Seeded administrator account (${adminEmail}).`);
    return;
  }

  let changed = false;
  if (existing.mailid !== adminEmail) {
    existing.mailid = adminEmail;
    changed = true;
  }
  if (existing.deletionScheduledFor) {
    existing.deletionScheduledFor = null;
    changed = true;
  }
  const passwordMatches = await bcrypt.compare(adminPassword, existing.password);
  if (!passwordMatches) {
    existing.password = await bcrypt.hash(adminPassword, 10);
    changed = true;
  }
  if (changed) {
    await existing.save();
    console.log(`Synced administrator credentials (${adminEmail}).`);
  }
}

async function startServer() {
  try {
    await mongoose.connect(mongoUri);
    console.log("Connected to DB:", mongoUri);
    await cleanStrayIndexes();
    await Promise.all([
      Patient.createIndexes(),
      Doctor.createIndexes(),
      Admin.createIndexes(),
      DoctorFeedback.createIndexes(),
      DoctorReport.createIndexes(),
      AdminMessage.createIndexes(),
    ]);
    await ensureSeedAdmin();
    await ensureAppointmentIndexes();
    purgeExpiredAccounts().catch((error) =>
      console.error("Failed to purge expired accounts:", error)
    );
    const cleanupTimer = setInterval(() => {
      purgeExpiredAccounts().catch((error) =>
        console.error("Failed to purge expired accounts:", error)
      );
    }, 60 * 60 * 1000);
    cleanupTimer.unref();

    server.listen(port, () => {
      console.log(`Server & Socket.IO running on port ${port}`);
      console.log(`Checking Gemini API connection with model ${MODEL_NAME}...`);
      verifyGeminiConnection().then((result) => {
        if (result.ok) {
          console.log(`Gemini API connected (${MODEL_NAME}).`);
        } else {
          console.warn(`Gemini API is not ready: ${result.error}`);
        }
      });
    });
  } catch (error) {
    console.error("Failed to initialize the server and database indexes:", error);
  }
}

startServer();
