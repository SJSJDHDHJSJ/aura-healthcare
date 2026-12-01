const express = require('express');
const { requireAccountAuth } = require('../middleware/medicalRecordsAuth');
const {
  applyTreadmillSample,
  resolveDateKey,
  startCurrentWellnessDay,
} = require('../utils/fitnessTelemetry');

const router = express.Router();

function applySyncPayload(accountUser, device, normalizedSample, hasSessionTracking, clientDate) {
  if (device !== undefined) {
    const nextDevices = (accountUser.fitnessDevices || [])
      .filter((item) => item.id !== device.id)
      .slice(0, 19);
    nextDevices.push({
      id: String(device.id || 'unknown').slice(0, 80),
      name: device.name,
      connected: device.connected,
      protocol: String(device.protocol || '').slice(0, 80),
      updatedAt: new Date(),
    });
    accountUser.fitnessDevices = nextDevices;
    accountUser.markModified('fitnessDevices');
  }

  if (normalizedSample !== null) {
    const appliedSample = applyTreadmillSample(
      accountUser,
      normalizedSample,
      new Date(),
      clientDate
    );
    if (appliedSample.appended) {
      if (hasSessionTracking) {
        accountUser.markModified('wellnessMetrics');
        accountUser.markModified('dailyHistory');
      }
      accountUser.markModified('fitnessSamples');
    }
  }
}

router.get('/data', requireAccountAuth, async (req, res) => {
  try {
    const todayStr = resolveDateKey(req.query.date || req.headers['x-client-date']);
    const rolledOver = startCurrentWellnessDay(req.accountUser, todayStr);
    if (rolledOver) {
      req.accountUser.markModified('wellnessMetrics');
      req.accountUser.markModified('dailyHistory');
      await req.accountUser.save();
    }
    return res.status(200).json({
      devices: req.accountUser.fitnessDevices || [],
      samples: (req.accountUser.fitnessSamples || []).slice(-500),
      wellnessMetrics: req.accountUser.wellnessMetrics || {},
      currentDateKey: todayStr,
    });
  } catch (error) {
    console.error('Failed to fetch fitness telemetry:', error);
    return res.status(500).json({ error: 'Could not load fitness data.' });
  }
});

router.put('/sync', requireAccountAuth, async (req, res) => {
  const { device, sample, clientDate } = req.body || {};
  const effectiveDate = clientDate || req.headers['x-client-date'];

  if (device !== undefined) {
    if (!device || typeof device !== 'object') {
      return res.status(400).json({ error: 'Invalid device data.' });
    }
    if (
      typeof device.name !== 'string' ||
      device.name.length > 120 ||
      typeof device.connected !== 'boolean'
    ) {
      return res.status(400).json({ error: 'Invalid device connection state.' });
    }
  }

  let normalizedSample = null;
  let hasSessionTracking = false;

  if (sample !== undefined) {
    if (
      !sample ||
      typeof sample !== 'object' ||
      sample.type !== 'treadmill'
    ) {
      return res.status(400).json({ error: 'Invalid fitness sample.' });
    }

    const values = [
      'timestamp',
      'steps',
      'speedKmh',
      'distanceMeters',
      'calories',
      'heartRate',
      'elapsedTimeSeconds',
    ];
    for (const key of values) {
      if (sample[key] !== undefined &&
        (typeof sample[key] !== 'number' || !Number.isFinite(sample[key]) || sample[key] < 0)) {
        return res.status(400).json({ error: `Invalid ${key} fitness value.` });
      }
    }
    if (sample.elapsedTimeSeconds !== undefined &&
      !Number.isInteger(sample.elapsedTimeSeconds)) {
      return res.status(400).json({ error: 'Invalid elapsedTimeSeconds fitness value.' });
    }

    hasSessionTracking = sample.sessionId !== undefined || sample.sequence !== undefined;
    if (hasSessionTracking &&
      (typeof sample.sessionId !== 'string' ||
        !sample.sessionId.trim() ||
        sample.sessionId.length > 100 ||
        !Number.isInteger(sample.sequence) ||
        sample.sequence < 1 ||
        !Number.isInteger(sample.steps))) {
      return res.status(400).json({ error: 'Invalid treadmill session tracking data.' });
    }

    normalizedSample = {
      type: sample.type,
      source: String(sample.source || 'manual').slice(0, 80),
      timestamp: new Date(sample.timestamp || Date.now()),
      steps: Number(sample.steps || 0),
      speedKmh: Number(sample.speedKmh || 0),
      distanceMeters: Number(sample.distanceMeters || 0),
      calories: Number(sample.calories || 0),
      heartRate: Number(sample.heartRate || 0),
      ...(sample.elapsedTimeSeconds !== undefined
        ? { elapsedTimeSeconds: sample.elapsedTimeSeconds }
        : {}),
      ...(hasSessionTracking
        ? { sessionId: sample.sessionId, sequence: sample.sequence }
        : {}),
    };
  }

  try {
    let targetUser = req.accountUser;
    applySyncPayload(targetUser, device, normalizedSample, hasSessionTracking, effectiveDate);
    try {
      await targetUser.save();
    } catch (saveError) {
      if (saveError?.name !== 'VersionError') throw saveError;
      const freshUser = await targetUser.constructor.findById(targetUser._id);
      if (!freshUser) {
        return res.status(404).json({ error: 'Account not found.' });
      }
      targetUser = freshUser;
      applySyncPayload(targetUser, device, normalizedSample, hasSessionTracking, effectiveDate);
      await targetUser.save();
    }

    return res.status(200).json({
      devices: targetUser.fitnessDevices || [],
      samples: (targetUser.fitnessSamples || []).slice(-500),
      wellnessMetrics: targetUser.wellnessMetrics || {},
    });
  } catch (error) {
    console.error('Failed to sync fitness telemetry:', error);
    return res.status(500).json({ error: 'Could not save treadmill telemetry.' });
  }
});

router.delete('/devices/:deviceId', requireAccountAuth, async (req, res) => {
  try {
    req.accountUser.fitnessDevices = (req.accountUser.fitnessDevices || [])
      .filter((item) => item.id !== req.params.deviceId);
    req.accountUser.markModified('fitnessDevices');
    await req.accountUser.save();
    return res.status(200).json({ devices: req.accountUser.fitnessDevices });
  } catch (error) {
    console.error('Failed to remove fitness device:', error);
    return res.status(500).json({ error: 'Could not remove fitness device.' });
  }
});

module.exports = router;
