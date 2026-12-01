const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');
const Patient = require('../model/patient');
const Doctor = require('../model/doctor');
const Admin = require('../model/admin');

function createMedicalRecordsToken(user) {
  return jwt.sign({ sub: user._id.toString(), role: user.role || 'user' }, user.password, {
    expiresIn: '8h',
  });
}

function createDoctorAccessToken(user) {
  if (user.role !== 'doctor') return undefined;
  return jwt.sign({ sub: user._id.toString(), role: 'doctor' }, user.password, {
    expiresIn: '8h',
  });
}

function createAdminAccessToken(user) {
  if (user.role !== 'admin') return undefined;
  return jwt.sign({ sub: user._id.toString(), role: 'admin' }, user.password, {
    expiresIn: '8h',
  });
}

async function findAccountById(id, requiredRole) {
  if (requiredRole === 'doctor') {
    return Doctor.findById(id);
  }
  if (requiredRole === 'admin') {
    return Admin.findById(id);
  }
  if (requiredRole === 'user' || requiredRole === 'patient') {
    return Patient.findById(id);
  }
  const [patient, doctor, admin] = await Promise.all([
    Patient.findById(id),
    Doctor.findById(id),
    Admin.findById(id),
  ]);
  return patient || doctor || admin || null;
}

async function authenticateAccountToken(req, res, next, requiredRole) {
  const token = req.get('authorization')?.replace(/^Bearer\s+/i, '');
  if (!token) {
    return res.status(401).json({ error: 'Sign in to access this account.' });
  }

  try {
    const unverified = jwt.decode(token);
    if (!unverified?.sub || !mongoose.isValidObjectId(unverified.sub)) {
      return res.status(401).json({ error: 'Invalid or expired session.' });
    }

    const user = await findAccountById(unverified.sub, requiredRole);
    if (!user || user.deletionScheduledFor || user.removedByAdmin) {
      return res.status(401).json({ error: 'Invalid or expired session.' });
    }

    if (requiredRole === 'doctor' && user.role !== 'doctor') {
      return res.status(401).json({ error: 'Invalid or expired session.' });
    }
    if (requiredRole === 'admin' && user.role !== 'admin') {
      return res.status(401).json({ error: 'Invalid or expired session.' });
    }

    const verified = jwt.verify(token, user.password);
    if (
      verified.sub !== user._id.toString() ||
      (requiredRole === 'doctor' && verified.role !== 'doctor') ||
      (requiredRole === 'admin' && verified.role !== 'admin')
    ) {
      return res.status(401).json({ error: 'Invalid or expired session.' });
    }

    req.accountUser = user;
    return next();
  } catch {
    return res.status(401).json({ error: 'Invalid or expired session.' });
  }
}

function requireAccountAuth(req, res, next) {
  return authenticateAccountToken(req, res, next);
}

function requireDoctorAuth(req, res, next) {
  return authenticateAccountToken(req, res, next, 'doctor');
}

function requireAdminAuth(req, res, next) {
  return authenticateAccountToken(req, res, next, 'admin');
}

async function requireMedicalRecordsAuth(req, res, next) {
  const token = req.get('authorization')?.replace(/^Bearer\s+/i, '');
  if (!token) {
    return res.status(401).json({ error: 'Secure vault authentication is required.' });
  }

  try {
    const unverified = jwt.decode(token);
    if (!unverified?.sub || !mongoose.isValidObjectId(unverified.sub)) {
      return res.status(401).json({ error: 'Invalid or expired session.' });
    }

    const user = await Patient.findById(unverified.sub);
    if (!user || user.deletionScheduledFor || !['user', 'patient'].includes(user.role)) {
      return res.status(401).json({ error: 'Invalid or expired session.' });
    }

    const verified = jwt.verify(token, user.password);
    if (verified.sub !== user._id.toString()) {
      return res.status(401).json({ error: 'Invalid or expired session.' });
    }

    req.medicalRecordsUser = user;
    return next();
  } catch {
    return res.status(401).json({ error: 'Invalid or expired session.' });
  }
}

module.exports = {
  createMedicalRecordsToken,
  createDoctorAccessToken,
  createAdminAccessToken,
  requireAccountAuth,
  requireDoctorAuth,
  requireAdminAuth,
  requireMedicalRecordsAuth,
};
