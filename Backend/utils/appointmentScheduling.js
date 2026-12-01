function getZonedParts(date, timeZone) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(date);
  return Object.fromEntries(parts.map((part) => [part.type, part.value]));
}

function getDateKeyInZone(date, timeZone) {
  const parts = getZonedParts(date, timeZone);
  return `${parts.year}-${parts.month}-${parts.day}`;
}

function addCalendarDays(dateKey, days) {
  const date = new Date(`${dateKey}T12:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function getWeekday(dateKey) {
  return new Date(`${dateKey}T12:00:00.000Z`).getUTCDay();
}

function zonedDateTimeToUtc(dateKey, time, timeZone) {
  const [year, month, day] = dateKey.split('-').map(Number);
  const [hour, minute] = time.split(':').map(Number);
  const target = Date.UTC(year, month - 1, day, hour, minute);
  let candidate = target;

  for (let attempt = 0; attempt < 4; attempt += 1) {
    const parts = getZonedParts(new Date(candidate), timeZone);
    const represented = Date.UTC(
      Number(parts.year),
      Number(parts.month) - 1,
      Number(parts.day),
      Number(parts.hour),
      Number(parts.minute)
    );
    const difference = target - represented;
    if (!difference) break;
    candidate += difference;
  }

  const result = new Date(candidate);
  const local = getZonedParts(result, timeZone);
  if (
    Number(local.year) !== year ||
    Number(local.month) !== month ||
    Number(local.day) !== day ||
    Number(local.hour) !== hour ||
    Number(local.minute) !== minute
  ) {
    return null;
  }
  return result;
}

function isValidTimeZone(timeZone) {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone }).format();
    return true;
  } catch {
    return false;
  }
}

const ACTIVE_APPOINTMENT_STATUSES = ['Scheduled', 'Pending', 'Ongoing'];

function canPatientCancelAppointment(appointment, now = new Date()) {
  if (!['Scheduled', 'Pending'].includes(appointment?.status)) return false;
  if (appointment.patientJoinedAt || appointment.doctorJoinedAt) return false;
  if (!appointment.scheduledStart) return true;
  return new Date(appointment.scheduledStart).getTime() > now.getTime();
}

function generateAvailableSlots(availability, bookedAppointments, now = new Date(), days = 30) {
  const timeZone = availability.timeZone;
  if (!isValidTimeZone(timeZone)) return [];

  const slotDurationMinutes = Number(availability.slotDurationMinutes) || 30;
  const today = getDateKeyInZone(now, timeZone);
  const booked = bookedAppointments
    .filter((appointment) => ACTIVE_APPOINTMENT_STATUSES.includes(appointment.status))
    .map((appointment) => ({
      start: new Date(appointment.scheduledStart).getTime(),
      end: new Date(appointment.scheduledEnd).getTime(),
    }));
  const slots = [];

  for (let dayOffset = 0; dayOffset < days; dayOffset += 1) {
    const dateKey = addCalendarDays(today, dayOffset);
    const weekday = getWeekday(dateKey);
    for (const window of availability.weeklyAvailability || []) {
      if (Number(window.day) !== weekday) continue;
      const [startHour, startMinute] = window.start.split(':').map(Number);
      const [endHour, endMinute] = window.end.split(':').map(Number);
      const startAt = startHour * 60 + startMinute;
      const endAt = endHour * 60 + endMinute;

      for (
        let minute = startAt;
        minute + slotDurationMinutes <= endAt;
        minute += slotDurationMinutes
      ) {
        const startTime = `${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}`;
        const endMinuteOfDay = minute + slotDurationMinutes;
        const endTime = `${String(Math.floor(endMinuteOfDay / 60)).padStart(2, '0')}:${String(endMinuteOfDay % 60).padStart(2, '0')}`;
        const start = zonedDateTimeToUtc(dateKey, startTime, timeZone);
        const end = zonedDateTimeToUtc(dateKey, endTime, timeZone);
        if (!start || !end || start.getTime() <= now.getTime() + 30 * 60 * 1000) continue;

        const startMs = start.getTime();
        const endMs = end.getTime();
        if (booked.some((appointment) => startMs < appointment.end && endMs > appointment.start)) {
          continue;
        }

        slots.push({
          scheduledStart: start.toISOString(),
          scheduledEnd: end.toISOString(),
          timeZone,
          slot: `${dateKey} ${startTime} (${timeZone})`,
        });
      }
    }
  }

  return slots.sort(
    (first, second) => new Date(first.scheduledStart) - new Date(second.scheduledStart)
  );
}

async function markExpiredAppointments(filter = {}) {
  const cutoff = new Date(Date.now() - 10 * 60 * 1000);
  await require('../model/appointment').updateMany(
    {
      ...filter,
      status: { $in: ['Scheduled', 'Pending'] },
      patientJoinedAt: null,
      scheduledEnd: { $lte: cutoff },
    },
    { $set: { status: 'Missed', missedAt: new Date() } }
  );
}

module.exports = {
  ACTIVE_APPOINTMENT_STATUSES,
  canPatientCancelAppointment,
  generateAvailableSlots,
  isValidTimeZone,
  markExpiredAppointments,
};
