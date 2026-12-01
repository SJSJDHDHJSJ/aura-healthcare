function isValidDateKey(value) {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value);
}

function resolveDateKey(clientDate, now = new Date()) {
  const utcFallback = now.toISOString().split('T')[0];
  if (!isValidDateKey(clientDate)) return utcFallback;
  const parsed = new Date(`${clientDate}T12:00:00.000Z`);
  if (Number.isNaN(parsed.getTime())) return utcFallback;
  const diffMs = Math.abs(parsed.getTime() - now.getTime());
  if (diffMs > 36 * 60 * 60 * 1000) return utcFallback;
  return clientDate;
}

function getTreadmillStepUpdate(samples, sample) {
  let previousSample = null;
  for (let index = samples.length - 1; index >= 0; index -= 1) {
    if (samples[index].sessionId === sample.sessionId) {
      previousSample = samples[index];
      break;
    }
  }

  if (previousSample &&
    (sample.sequence <= previousSample.sequence || sample.steps < previousSample.steps)) {
    return { shouldAppend: false, stepDelta: 0, distanceDelta: 0 };
  }

  return {
    shouldAppend: true,
    stepDelta: Math.max(0, sample.steps - (previousSample?.steps || 0)),
    distanceDelta: Math.max(
      0,
      Number(sample.distanceMeters || 0) - Number(previousSample?.distanceMeters || 0)
    ),
  };
}

function inferPriorDateKey(user, today) {
  const history = Array.isArray(user.dailyHistory) ? user.dailyHistory : [];
  const validDates = history
    .map((entry) => entry?.date)
    .filter((d) => isValidDateKey(d) && d !== today)
    .sort();
  if (validDates.length > 0) return validDates[validDates.length - 1];

  const samples = Array.isArray(user.fitnessSamples) ? user.fitnessSamples : [];
  for (let index = samples.length - 1; index >= 0; index -= 1) {
    const ts = samples[index]?.timestamp;
    if (!ts) continue;
    const d = new Date(ts);
    if (!Number.isNaN(d.getTime())) {
      const key = d.toISOString().split('T')[0];
      if (key !== today) return key;
    }
  }
  return '';
}

function startCurrentWellnessDay(user, today) {
  const metrics = user.wellnessMetrics || {};
  const hasActivity =
    Number(metrics.calories || 0) > 0 ||
    Number(metrics.hydrationCups || 0) > 0 ||
    Number(metrics.sleepHours || 0) > 0 ||
    Number(metrics.steps || 0) > 0 ||
    Number(metrics.treadmillDistanceMeters || 0) > 0;

  let lastActiveDate = isValidDateKey(metrics.lastActiveDate) ? metrics.lastActiveDate : '';
  if (!lastActiveDate && hasActivity) {
    lastActiveDate = inferPriorDateKey(user, today);
  }

  if (lastActiveDate && lastActiveDate !== today) {
    const history = Array.isArray(user.dailyHistory) ? [...user.dailyHistory] : [];
    const previousSnapshot = {
      date: lastActiveDate,
      calories: Number(metrics.calories || 0),
      hydrationCups: Number(metrics.hydrationCups || 0),
      sleepHours: Number(metrics.sleepHours || 0),
      steps: Number(metrics.steps || 0),
      treadmillDistanceMeters: Number(metrics.treadmillDistanceMeters || 0),
      mood: metrics.mood || '',
      updatedAt: new Date(),
    };
    const previousIndex = history.findIndex((entry) => entry.date === lastActiveDate);
    if (previousIndex >= 0) {
      history[previousIndex] = previousSnapshot;
    } else if (hasActivity) {
      history.push(previousSnapshot);
    }
    user.dailyHistory = history;
    user.wellnessMetrics = {
      calories: 0,
      hydrationCups: 0,
      sleepHours: 0,
      steps: 0,
      treadmillDistanceMeters: 0,
      mood: 'Not logged yet',
      lastActiveDate: today,
    };
    return true;
  }

  if (!isValidDateKey(metrics.lastActiveDate)) {
    user.wellnessMetrics = {
      calories: Number(metrics.calories || 0),
      hydrationCups: Number(metrics.hydrationCups || 0),
      sleepHours: Number(metrics.sleepHours || 0),
      steps: Number(metrics.steps || 0),
      treadmillDistanceMeters: Number(metrics.treadmillDistanceMeters || 0),
      mood: metrics.mood || 'Not logged yet',
      lastActiveDate: today,
    };
    return true;
  }

  return false;
}

function saveTodaySnapshot(user, today, updatedAt = new Date()) {
  const metrics = user.wellnessMetrics || {};
  const snapshot = {
    date: today,
    calories: Number(metrics.calories || 0),
    hydrationCups: Number(metrics.hydrationCups || 0),
    sleepHours: Number(metrics.sleepHours || 0),
    steps: Number(metrics.steps || 0),
    treadmillDistanceMeters: Number(metrics.treadmillDistanceMeters || 0),
    mood: metrics.mood || '',
    updatedAt,
  };
  const history = Array.isArray(user.dailyHistory) ? [...user.dailyHistory] : [];
  const index = history.findIndex((entry) => entry.date === today);
  if (index >= 0) history[index] = snapshot;
  else history.push(snapshot);
  user.dailyHistory = history;
}

function applyTreadmillSample(user, sample, now = new Date(), clientDate = null) {
  const samples = user.fitnessSamples || [];
  const hasSessionTracking = sample.sessionId !== undefined;
  const stepUpdate = hasSessionTracking
    ? getTreadmillStepUpdate(samples, sample)
    : { shouldAppend: true, stepDelta: 0, distanceDelta: 0 };
  if (!stepUpdate.shouldAppend) return { ...stepUpdate, appended: false };

  user.fitnessSamples = [
    ...samples.slice(-499),
    sample,
  ];

  if (hasSessionTracking) {
    const today = resolveDateKey(clientDate, now);
    startCurrentWellnessDay(user, today);
    user.wellnessMetrics.steps =
      Number(user.wellnessMetrics.steps || 0) + stepUpdate.stepDelta;
    user.wellnessMetrics.treadmillDistanceMeters =
      Number(user.wellnessMetrics.treadmillDistanceMeters || 0) +
      stepUpdate.distanceDelta;
    saveTodaySnapshot(user, today, now);
  }

  return { ...stepUpdate, appended: true };
}

module.exports = {
  applyTreadmillSample,
  getTreadmillStepUpdate,
  isValidDateKey,
  resolveDateKey,
  saveTodaySnapshot,
  startCurrentWellnessDay,
};
