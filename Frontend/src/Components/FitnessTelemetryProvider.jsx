import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import axios from 'axios';
import { API_BASE } from '../config/api';
import { parseTreadmillData } from '../utils/ftms.js';
import { getLocalDateKey } from '../utils/localDate.js';
import { FitnessTelemetryContext } from './FitnessTelemetryContext.js';

const DEVICE_ID = 'aerofit-451';
const DEVICE_NAME = 'Aerofit 451 Treadmill';
const STRIDE_LENGTH_METERS = 0.75;
const SAMPLE_INTERVAL_MS = 5000;
const GATT_RETRY_DELAY_MS = 400;

const TREADMILL_FILTERS = [
  { services: ['fitness_machine'] },
  { namePrefix: 'Aerofit' },
  { namePrefix: 'AEROFIT' },
  { namePrefix: 'FS-' },
  { namePrefix: 'FitShow' },
  { namePrefix: 'Treadmill' },
  { namePrefix: 'TREADMILL' },
];

function delay(ms) {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

function getSessionDurationSeconds(session, now) {
  if (session.deviceElapsedKnown) {
    const runningSeconds = session.deviceElapsedRunning
      ? (now - session.deviceElapsedAt) / 1000
      : 0;
    return Math.max(0, Math.floor(session.deviceElapsedSeconds + runningSeconds));
  }

  const activeSeconds = session.activeStartedAt === null
    ? 0
    : (now - session.activeStartedAt) / 1000;
  return Math.max(0, Math.floor(session.accumulatedActiveSeconds + activeSeconds));
}

function freezeSessionDuration(session, now) {
  const elapsedSeconds = getSessionDurationSeconds(session, now);
  if (session.deviceElapsedKnown) {
    session.deviceElapsedSeconds = elapsedSeconds;
    session.deviceElapsedAt = now;
    session.deviceElapsedRunning = false;
  } else {
    session.accumulatedActiveSeconds = elapsedSeconds;
    session.activeStartedAt = null;
  }
  return elapsedSeconds;
}

function getAccountCredentials() {
  const role = localStorage.getItem('aura_role') || 'user';
  const token = role === 'doctor'
    ? localStorage.getItem('aura_doctor_access_token')
    : localStorage.getItem('aura_medical_records_token') ||
      localStorage.getItem('aura_doctor_access_token');
  const username = localStorage.getItem('healthcare_user') || '';
  return { token, username, key: `${username}:${token || ''}` };
}

function getAuthConfig(token) {
  const authToken = token || getAccountCredentials().token;
  return { headers: authToken ? { Authorization: `Bearer ${authToken}` } : {} };
}

function createSessionId() {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    return crypto.randomUUID();
  }
  return `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

async function openFtmsCharacteristic(selectedDevice) {
  let lastError = null;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      if (attempt > 0) {
        if (selectedDevice.gatt?.connected) {
          selectedDevice.gatt.disconnect();
        }
        await delay(GATT_RETRY_DELAY_MS);
      }
      const server = selectedDevice.gatt.connected
        ? selectedDevice.gatt
        : await selectedDevice.gatt.connect();
      const service = await server.getPrimaryService('fitness_machine');
      const characteristic = await service.getCharacteristic('treadmill_data');
      return characteristic;
    } catch (error) {
      lastError = error;
      if (error?.name === 'NotFoundError' || error?.name === 'SecurityError') {
        throw error;
      }
    }
  }
  throw lastError;
}

export function FitnessTelemetryProvider({ children }) {
  const [isConnected, setIsConnected] = useState(false);
  const [isConnecting, setIsConnecting] = useState(false);
  const [deviceStatus, setDeviceStatus] = useState('');
  const [latestTelemetry, setLatestTelemetry] = useState(null);
  const [dailySteps, setDailySteps] = useState(null);
  const [dailyDistanceMeters, setDailyDistanceMeters] = useState(null);
  const [telemetryDateKey, setTelemetryDateKey] = useState(() => getLocalDateKey());
  const [sessionDurationSeconds, setSessionDurationSeconds] = useState(0);
  const [telemetryUsername, setTelemetryUsername] = useState('');
  const deviceRef = useRef(null);
  const characteristicRef = useRef(null);
  const dataHandlerRef = useRef(null);
  const disconnectHandlerRef = useRef(null);
  const syncQueueRef = useRef(Promise.resolve());
  const sessionRef = useRef(null);
  const isConnectingRef = useRef(false);

  const enqueueSync = useCallback((payload, token, onSuccess, fallbackError) => {
    const task = syncQueueRef.current
      .catch(() => {})
      .then(() => axios.put(`${API_BASE}/fitness/sync`, payload, getAuthConfig(token)))
      .then((response) => {
        if (onSuccess) onSuccess(response);
      })
      .catch((error) => {
        setDeviceStatus(error.response?.data?.error || fallbackError);
      });
    syncQueueRef.current = task;
    return task;
  }, []);

  const syncDevice = useCallback(
    (connected, name = DEVICE_NAME, token) =>
      enqueueSync(
        {
          device: {
            id: DEVICE_ID,
            name,
            connected,
            protocol: 'Bluetooth FTMS',
          },
        },
        token,
        null,
        'Could not save the treadmill connection state.'
      ),
    [enqueueSync]
  );

  const syncSample = useCallback(
    (sample, token) =>
      enqueueSync(
        { sample, clientDate: getLocalDateKey() },
        token,
        (response) => {
          const metrics = response.data?.wellnessMetrics;
          setTelemetryDateKey(getLocalDateKey());
          if (Number.isFinite(metrics?.steps)) setDailySteps(metrics.steps);
          if (Number.isFinite(metrics?.treadmillDistanceMeters)) {
            setDailyDistanceMeters(metrics.treadmillDistanceMeters);
          }
        },
        'Could not save treadmill telemetry.'
      ),
    [enqueueSync]
  );

  const buildSamplePayload = (session, telemetry, now) => ({
    type: 'treadmill',
    source: 'Aerofit 451 Bluetooth FTMS',
    sessionId: session.id,
    sequence: session.sequence,
    timestamp: now,
    steps: telemetry.steps,
    speedKmh: telemetry.speedKmh ?? 0,
    distanceMeters: telemetry.distanceMeters ?? 0,
    calories: telemetry.calories ?? 0,
    heartRate: telemetry.heartRate ?? 0,
    elapsedTimeSeconds: telemetry.elapsedTimeSeconds,
  });

  const handleTreadmillData = useCallback((event) => {
    let packet;
    try {
      packet = parseTreadmillData(event.target.value);
    } catch (error) {
      setDeviceStatus(error.message || 'Received invalid treadmill telemetry.');
      return;
    }

    const now = Date.now();
    const monotonicNow = performance.now();
    const session = sessionRef.current;
    if (!session) return;
    if (session.accountKey !== getAccountCredentials().key) {
      setLatestTelemetry(null);
      setDailySteps(null);
      setDailyDistanceMeters(null);
      setTelemetryUsername('');
      if (deviceRef.current?.gatt?.connected) deviceRef.current.gatt.disconnect();
      return;
    }

    const elapsedSeconds = session.lastPacketAt
      ? Math.min((monotonicNow - session.lastPacketAt) / 1000, 10)
      : 0;
    const speedKmh = packet.speedKmh ?? session.latest.speedKmh ?? 0;

    if (packet.elapsedTimeSeconds !== null) {
      session.deviceElapsedKnown = true;
      session.deviceElapsedSeconds = packet.elapsedTimeSeconds;
      session.deviceElapsedAt = monotonicNow;
      session.deviceElapsedRunning = speedKmh > 0;
    } else if (session.deviceElapsedKnown) {
      if (speedKmh > 0) {
        if (!session.deviceElapsedRunning) session.deviceElapsedAt = monotonicNow;
        session.deviceElapsedRunning = true;
      } else {
        session.deviceElapsedSeconds = getSessionDurationSeconds(session, monotonicNow);
        session.deviceElapsedAt = monotonicNow;
        session.deviceElapsedRunning = false;
      }
    } else if (speedKmh > 0) {
      if (session.activeStartedAt === null) session.activeStartedAt = monotonicNow;
    } else if (session.activeStartedAt !== null) {
      session.accumulatedActiveSeconds = getSessionDurationSeconds(session, monotonicNow);
      session.activeStartedAt = null;
    }

    if (packet.distanceMeters !== null) {
      if (session.distanceSource === 'speed') {
        session.distanceSource = 'distance';
        session.lastDistanceMeters = packet.distanceMeters;
      } else {
        session.estimatedDistanceMeters += session.lastDistanceMeters === null
          ? packet.distanceMeters
          : packet.distanceMeters >= session.lastDistanceMeters
            ? packet.distanceMeters - session.lastDistanceMeters
            : packet.distanceMeters;
        session.distanceSource = 'distance';
        session.lastDistanceMeters = packet.distanceMeters;
      }
    } else if (session.distanceSource !== 'distance' && speedKmh > 0) {
      session.estimatedDistanceMeters += (speedKmh / 3.6) * elapsedSeconds;
      session.distanceSource = 'speed';
    }

    session.lastPacketAt = monotonicNow;
    const elapsedTimeSeconds = getSessionDurationSeconds(session, monotonicNow);
    setSessionDurationSeconds(elapsedTimeSeconds);
    const telemetry = {
      speedKmh: packet.speedKmh ?? session.latest.speedKmh,
      distanceMeters: Number(session.estimatedDistanceMeters.toFixed(2)),
      calories: packet.calories ?? session.latest.calories,
      heartRate: packet.heartRate ?? session.latest.heartRate,
      steps: Math.floor(session.estimatedDistanceMeters / STRIDE_LENGTH_METERS),
      elapsedTimeSeconds,
      timestamp: now,
    };
    session.latest = telemetry;
    setLatestTelemetry(telemetry);

    if (now - session.lastSampleAt >= SAMPLE_INTERVAL_MS) {
      session.lastSampleAt = now;
      session.sequence += 1;
      session.lastSyncedSteps = telemetry.steps;
      session.lastSyncedDistance = telemetry.distanceMeters;
      void syncSample(buildSamplePayload(session, telemetry, now), session.token);
    }
  }, [syncSample]);

  const disconnectTreadmill = useCallback(async () => {
    const characteristic = characteristicRef.current;
    const device = deviceRef.current;
    const session = sessionRef.current;

    if (characteristic && dataHandlerRef.current) {
      characteristic.removeEventListener(
        'characteristicvaluechanged',
        dataHandlerRef.current
      );
      try {
        await characteristic.stopNotifications();
      } catch {
      }
    }
    if (device && disconnectHandlerRef.current) {
      device.removeEventListener(
        'gattserverdisconnected',
        disconnectHandlerRef.current
      );
    }
    if (device?.gatt?.connected) device.gatt.disconnect();

    characteristicRef.current = null;
    deviceRef.current = null;
    dataHandlerRef.current = null;
    disconnectHandlerRef.current = null;
    sessionRef.current = null;

    if (session) {
      const frozenDuration = freezeSessionDuration(session, performance.now());
      setSessionDurationSeconds(frozenDuration);
      if (
        session.latest &&
        (session.latest.steps > (session.lastSyncedSteps || 0) ||
          (session.latest.distanceMeters || 0) > (session.lastSyncedDistance || 0))
      ) {
        session.sequence += 1;
        void syncSample(
          buildSamplePayload(
            session,
            { ...session.latest, elapsedTimeSeconds: frozenDuration },
            Date.now()
          ),
          session.token
        );
      }
    }

    setIsConnected(false);
    setDeviceStatus('Aerofit treadmill disconnected.');
    await syncDevice(false, device?.name || DEVICE_NAME, session?.token);
  }, [syncDevice, syncSample]);

  const connectTreadmill = useCallback(async ({ showAllDevices = false } = {}) => {
    if (isConnectingRef.current) return;

    if (!window.isSecureContext) {
      setDeviceStatus(
        'Web Bluetooth requires HTTPS or http://localhost:5173. Open the app on localhost or HTTPS in Chrome or Edge.'
      );
      return;
    }
    if (!navigator.bluetooth) {
      setDeviceStatus(
        'Bluetooth is unavailable in this browser. Open AURA in Google Chrome or Microsoft Edge with Bluetooth enabled.'
      );
      return;
    }
    const account = getAccountCredentials();
    if (!account.username || !account.token) {
      setDeviceStatus('Sign in again before connecting your treadmill.');
      return;
    }
    if (sessionRef.current && sessionRef.current.accountKey !== account.key) {
      await disconnectTreadmill();
    }
    if (deviceRef.current?.gatt?.connected) {
      setDeviceStatus(`Connected to ${deviceRef.current.name || DEVICE_NAME}.`);
      return;
    }

    isConnectingRef.current = true;
    setIsConnecting(true);

    let selectedDevice;
    try {
      setDeviceStatus(
        showAllDevices
          ? 'Scanning all nearby Bluetooth devices…'
          : 'Opening Bluetooth device picker…'
      );
      selectedDevice = await navigator.bluetooth.requestDevice(
        showAllDevices
          ? {
              acceptAllDevices: true,
              optionalServices: ['fitness_machine', 'heart_rate'],
            }
          : {
              filters: TREADMILL_FILTERS,
              optionalServices: ['fitness_machine', 'heart_rate'],
            }
      );

      setDeviceStatus(`Connecting to ${selectedDevice.name || DEVICE_NAME}…`);
      const characteristic = await openFtmsCharacteristic(selectedDevice);

      deviceRef.current = selectedDevice;
      characteristicRef.current = characteristic;
      sessionRef.current = {
        id: createSessionId(),
        username: account.username,
        token: account.token,
        accountKey: account.key,
        sequence: 0,
        lastSampleAt: 0,
        lastSyncedSteps: 0,
        lastSyncedDistance: 0,
        lastPacketAt: 0,
        lastDistanceMeters: null,
        estimatedDistanceMeters: 0,
        distanceSource: null,
        deviceElapsedKnown: false,
        deviceElapsedSeconds: 0,
        deviceElapsedAt: 0,
        deviceElapsedRunning: false,
        accumulatedActiveSeconds: 0,
        activeStartedAt: null,
        latest: {
          speedKmh: null,
          distanceMeters: null,
          calories: null,
          heartRate: null,
          steps: 0,
          elapsedTimeSeconds: 0,
        },
      };
      if (telemetryUsername !== account.username) {
        setLatestTelemetry(null);
        setDailySteps(null);
        setDailyDistanceMeters(null);
      }
      setTelemetryUsername(account.username);
      dataHandlerRef.current = handleTreadmillData;
      disconnectHandlerRef.current = () => {
        const activeSession = sessionRef.current;
        if (activeSession) {
          setSessionDurationSeconds(
            freezeSessionDuration(activeSession, performance.now())
          );
        }
        selectedDevice.removeEventListener(
          'gattserverdisconnected',
          disconnectHandlerRef.current
        );
        if (characteristicRef.current && dataHandlerRef.current) {
          characteristicRef.current.removeEventListener(
            'characteristicvaluechanged',
            dataHandlerRef.current
          );
        }
        characteristicRef.current = null;
        deviceRef.current = null;
        dataHandlerRef.current = null;
        disconnectHandlerRef.current = null;
        sessionRef.current = null;
        setIsConnected(false);
        setDeviceStatus('Aerofit treadmill disconnected.');
        void syncDevice(
          false,
          selectedDevice.name || DEVICE_NAME,
          activeSession?.token
        );
      };
      selectedDevice.addEventListener(
        'gattserverdisconnected',
        disconnectHandlerRef.current
      );
      setSessionDurationSeconds(0);
      setLatestTelemetry(null);

      await characteristic.startNotifications();
      setIsConnected(true);
      setDeviceStatus(`Connected to ${selectedDevice.name || DEVICE_NAME} via Bluetooth FTMS.`);
      void syncDevice(true, selectedDevice.name || DEVICE_NAME, account.token);
      characteristic.addEventListener(
        'characteristicvaluechanged',
        handleTreadmillData
      );
    } catch (error) {
      if (selectedDevice && disconnectHandlerRef.current) {
        selectedDevice.removeEventListener(
          'gattserverdisconnected',
          disconnectHandlerRef.current
        );
      }
      if (characteristicRef.current && dataHandlerRef.current) {
        characteristicRef.current.removeEventListener(
          'characteristicvaluechanged',
          dataHandlerRef.current
        );
      }
      if (selectedDevice?.gatt?.connected) selectedDevice.gatt.disconnect();
      deviceRef.current = null;
      characteristicRef.current = null;
      dataHandlerRef.current = null;
      disconnectHandlerRef.current = null;
      sessionRef.current = null;
      setSessionDurationSeconds(0);
      setIsConnected(false);

      if (!selectedDevice && error?.name === 'NotFoundError') {
        setDeviceStatus(
          'No treadmill was selected. Confirm Bluetooth is on, the treadmill is powered on (not paired in Windows Settings), or try "Scan all Bluetooth devices".'
        );
      } else if (selectedDevice && error?.name === 'NotFoundError') {
        setDeviceStatus(
          `Connected to ${selectedDevice.name || 'the device'}, but it does not expose the FTMS Treadmill Data service (0x1826 / 0x2ACD).`
        );
      } else if (error?.name === 'NetworkError') {
        setDeviceStatus(
          'Bluetooth GATT connection dropped before streaming started. Power-cycle the treadmill or unpair it from Windows Bluetooth Settings, then retry.'
        );
      } else {
        setDeviceStatus(error?.message || 'Could not connect to the treadmill.');
      }
    } finally {
      isConnectingRef.current = false;
      setIsConnecting(false);
    }
  }, [disconnectTreadmill, handleTreadmillData, syncDevice, telemetryUsername]);

  useEffect(() => {
    const syncAccountState = () => {
      const activeSession = sessionRef.current;
      if (!activeSession) return;
      if (activeSession.accountKey !== getAccountCredentials().key) {
        setLatestTelemetry(null);
        setDailySteps(null);
        setDailyDistanceMeters(null);
        setTelemetryUsername('');
        void disconnectTreadmill();
      }
    };
    window.addEventListener('aura-profile-updated', syncAccountState);
    window.addEventListener('storage', syncAccountState);
    return () => {
      window.removeEventListener('aura-profile-updated', syncAccountState);
      window.removeEventListener('storage', syncAccountState);
    };
  }, [disconnectTreadmill]);

  useEffect(() => {
    if (!isConnected) return undefined;
    const updateDuration = () => {
      const session = sessionRef.current;
      if (session) {
        setSessionDurationSeconds(
          getSessionDurationSeconds(session, performance.now())
        );
      }
    };
    updateDuration();
    const timer = window.setInterval(updateDuration, 1000);
    return () => window.clearInterval(timer);
  }, [isConnected]);

  useEffect(() => () => {
    const characteristic = characteristicRef.current;
    const device = deviceRef.current;
    if (characteristic && dataHandlerRef.current) {
      characteristic.removeEventListener(
        'characteristicvaluechanged',
        dataHandlerRef.current
      );
    }
    if (device && disconnectHandlerRef.current) {
      device.removeEventListener(
        'gattserverdisconnected',
        disconnectHandlerRef.current
      );
    }
    if (device?.gatt?.connected) device.gatt.disconnect();
  }, []);

  useEffect(() => {
    const checkDayRollover = () => {
      const currentDayKey = getLocalDateKey();
      if (currentDayKey !== telemetryDateKey) {
        setTelemetryDateKey(currentDayKey);
        setDailySteps(null);
        setDailyDistanceMeters(null);
        if (!deviceRef.current?.gatt?.connected) {
          setLatestTelemetry(null);
          setSessionDurationSeconds(0);
        }
      }
    };
    const timer = window.setInterval(checkDayRollover, 30 * 1000);
    window.addEventListener('focus', checkDayRollover);
    document.addEventListener('visibilitychange', checkDayRollover);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', checkDayRollover);
      document.removeEventListener('visibilitychange', checkDayRollover);
    };
  }, [telemetryDateKey]);

  const value = useMemo(() => ({
    isConnected,
    isConnecting,
    deviceStatus,
    latestTelemetry,
    dailySteps,
    dailyDistanceMeters,
    telemetryDateKey,
    sessionDurationSeconds,
    telemetryUsername,
    setDailySteps,
    setDailyDistanceMeters,
    connectTreadmill,
    disconnectTreadmill,
  }), [
    isConnected,
    isConnecting,
    deviceStatus,
    latestTelemetry,
    dailySteps,
    dailyDistanceMeters,
    telemetryDateKey,
    sessionDurationSeconds,
    telemetryUsername,
    setDailySteps,
    setDailyDistanceMeters,
    connectTreadmill,
    disconnectTreadmill,
  ]);

  return (
    <FitnessTelemetryContext.Provider value={value}>
      {children}
    </FitnessTelemetryContext.Provider>
  );
}
