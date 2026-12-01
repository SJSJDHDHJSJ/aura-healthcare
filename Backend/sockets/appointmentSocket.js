const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');
const Patient = require('../model/patient');
const Doctor = require('../model/doctor');
const Admin = require('../model/admin');

async function findAccountById(id) {
  let doc = await Patient.findById(id);
  if (doc) return doc;
  doc = await Doctor.findById(id);
  if (doc) return doc;
  return Admin.findById(id);
}

function initAppointmentSocket(io) {
  const namespace = io.of('/appointment-updates');

  namespace.use(async (socket, next) => {
    const token = socket.handshake.auth?.token;
    if (!token) return next(new Error('Sign in to receive appointment updates.'));

    try {
      const decoded = jwt.decode(token);
      if (!decoded?.sub || !mongoose.isValidObjectId(decoded.sub)) {
        return next(new Error('Invalid or expired session.'));
      }

      const user = await findAccountById(decoded.sub);
      if (!user || user.deletionScheduledFor || !['user', 'patient', 'doctor', 'admin'].includes(user.role)) {
        return next(new Error('Invalid or expired session.'));
      }

      const verified = jwt.verify(token, user.password);
      if (
        verified.sub !== user._id.toString() ||
        (user.role === 'doctor' && verified.role !== 'doctor') ||
        (user.role === 'admin' && verified.role !== 'admin')
      ) {
        return next(new Error('Invalid or expired session.'));
      }

      socket.data.username = user.username;
      return next();
    } catch (error) {
      return next(new Error('Invalid or expired session.'));
    }
  });

  namespace.on('connection', (socket) => {
    socket.join(`account:${socket.data.username}`);
  });

  return namespace;
}

module.exports = initAppointmentSocket;
