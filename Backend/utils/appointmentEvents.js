function emitAppointmentUpdate(req, appointment, action) {
  const namespace = req.app.get('appointmentUpdates');
  if (!namespace) return;

  const payload = {
    appointmentId: appointment._id.toString(),
    doctorUsername: appointment.doctorUsername,
    patientUsername: appointment.patientUsername,
    action,
    status: appointment.status,
    scheduledStart: appointment.scheduledStart,
    scheduledEnd: appointment.scheduledEnd,
    timeZone: appointment.timeZone,
  };

  for (const username of new Set([
    appointment.doctorUsername,
    appointment.patientUsername,
  ])) {
    namespace.to(`account:${username}`).emit('appointment-updated', payload);
  }
}

function emitDoctorAvailabilityUpdate(req, doctorUsername) {
  req.app.get('appointmentUpdates')?.emit('doctor-availability-updated', {
    doctorUsername,
  });
}

module.exports = {
  emitAppointmentUpdate,
  emitDoctorAvailabilityUpdate,
};
