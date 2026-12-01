import { useState } from 'react';
import { useFitnessTelemetry } from './useFitnessTelemetry';
import { formatElapsedTime } from '../utils/callTimer.js';
import { formatDistanceKm } from '../utils/ftms.js';
import './FitnessMonitor.css';

function SmartwatchIcon() {
  return (
    <svg
      width="44"
      height="48"
      viewBox="0 0 44 48"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className="fit-watch-svg"
      aria-hidden="true"
    >
      <rect x="14" y="2" width="16" height="6" rx="3" fill="#1b3922" />
      <rect x="5.5" y="7" width="33" height="34" rx="9" fill="#1b3922" />
      <rect x="38.5" y="19" width="2.5" height="9" rx="1.2" fill="#1b3922" />
      <rect x="14" y="40" width="16" height="6" rx="3" fill="#1b3922" />
      <path
        d="M22 30.5L20.8 29.4C16.2 25.2 13.2 22.4 13.2 19C13.2 16.2 15.3 14 18.2 14C19.8 14 21.3 14.7 22 15.9C22.7 14.7 24.2 14 25.8 14C28.7 14 30.8 16.2 30.8 19C30.8 22.4 27.8 25.2 23.2 29.4L22 30.5Z"
        fill="#FFFFFF"
      />
      <path
        d="M13 22H17.5L19 18.5L21 24.5L23 17.5L25 23.5L26 22H31"
        stroke="#1b3922"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function RunningShoeIcon() {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="fit-shoe-svg"
      aria-hidden="true"
    >
      <path d="M21 16.5C19.5 16.5 18 15 16.5 12.5L14 9.5C13.2 8.5 12 8 10.8 8H7V12.5L9.5 15H18" />
      <path d="M4 17.5H21C21.6 17.5 22 17 21.8 16.4C21.2 14.8 19.8 14.5 18 14.5H5.5C4.1 14.5 3 15.6 3 17V17.5Z" />
      <path d="M1 12H3.5" />
      <path d="M2 15H4.5" />
    </svg>
  );
}

function BluetoothIcon() {
  return (
    <svg
      width="14"
      height="18"
      viewBox="0 0 14 20"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="fit-bt-svg"
      aria-hidden="true"
    >
      <path d="M7 1V19L12 14.5L2 5.5L12 14.5L7 10L2 14.5L12 5.5L7 1" />
    </svg>
  );
}

function ConnectLinkIcon() {
  return (
    <svg
      width="15"
      height="15"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" />
      <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
    </svg>
  );
}

function FitnessMonitor() {
  const {
    isConnected,
    isConnecting,
    telemetryUsername,
    deviceStatus,
    latestTelemetry,
    sessionDurationSeconds,
    connectTreadmill,
    disconnectTreadmill,
  } = useFitnessTelemetry();
  const currentUser = localStorage.getItem('healthcare_user');
  const isConnectedForUser = isConnected &&
    telemetryUsername === currentUser;
  const currentTelemetry = telemetryUsername === currentUser ? latestTelemetry : null;
  const [habits, setHabits] = useState([]);
  const [newHabitTitle, setNewHabitTitle] = useState('');
  const [newHabitReminder, setNewHabitReminder] = useState('');

  const [workouts, setWorkouts] = useState([]);
  const [newWorkoutName, setNewWorkoutName] = useState('');
  const [newWorkoutKcal, setNewWorkoutKcal] = useState('');

  const handleAddHabit = (e) => {
    e.preventDefault();
    if (!newHabitTitle.trim()) return;
    setHabits((prev) => [
      ...prev,
      {
        id: Date.now(),
        title: newHabitTitle.trim(),
        streak: 0,
        completedToday: false,
        reminder: newHabitReminder.trim() || 'Daily Reminder',
      },
    ]);
    setNewHabitTitle('');
    setNewHabitReminder('');
  };

  const toggleHabit = (id) => {
    setHabits((prev) =>
      prev.map((h) =>
        h.id === id
          ? {
              ...h,
              completedToday: !h.completedToday,
              streak: !h.completedToday ? h.streak + 1 : Math.max(0, h.streak - 1),
            }
          : h
      )
    );
  };

  const handleAddWorkout = (e) => {
    e.preventDefault();
    if (!newWorkoutName.trim()) return;
    setWorkouts((prev) => [
      ...prev,
      {
        id: Date.now(),
        name: newWorkoutName.trim(),
        tag: 'Custom Routine',
        kcal: Number(newWorkoutKcal) || 150,
        done: false,
      },
    ]);
    setNewWorkoutName('');
    setNewWorkoutKcal('');
  };

  const toggleWorkout = (id) => {
    setWorkouts((prev) =>
      prev.map((w) => (w.id === id ? { ...w, done: !w.done } : w))
    );
  };

  return (
    <div className="fit-container">
      <div className="fit-header">
        <h1>Fitness Monitoring, Habits, Reminders &amp; Device Integration</h1>
        <p>
          Track adaptive workouts tailored to your accessibility and equipment
          preferences, maintain daily wellness habits, and sync wearable devices.
        </p>
      </div>

      <div className="fit-grid">
        <section className="fit-card">
          <h2>Personalized Workouts</h2>
          <p className="fit-sub">
            Log and track daily workout routines adapted to your wellness profile.
          </p>

          {workouts.length === 0 ? (
            <div className="fit-empty-state">
              No workouts scheduled for today. Add a custom activity or stretch routine below to begin tracking.
            </div>
          ) : (
            workouts.map((w) => (
              <div key={w.id} className="fit-workout-item">
                <div>
                  <strong style={{ fontSize: '14px', color: 'var(--text-primary)' }}>{w.name}</strong>
                  <div style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>
                    {w.tag} • ~{w.kcal} kcal
                  </div>
                </div>
                <button
                  type="button"
                  className={`fit-sync-btn ${w.done ? 'connected' : ''}`}
                  onClick={() => toggleWorkout(w.id)}
                >
                  {w.done ? 'Completed ✓' : 'Mark Done'}
                </button>
              </div>
            ))
          )}

          <form className="fit-add-form" onSubmit={handleAddWorkout}>
            <input
              type="text"
              className="fit-input"
              placeholder="e.g. Mobility & Yoga"
              value={newWorkoutName}
              onChange={(e) => setNewWorkoutName(e.target.value)}
            />
            <input
              type="number"
              className="fit-input fit-input-sm"
              placeholder="kcal"
              value={newWorkoutKcal}
              onChange={(e) => setNewWorkoutKcal(e.target.value)}
            />
            <button type="submit" className="fit-add-btn">
              + Add
            </button>
          </form>
        </section>

        <section className="fit-card">
          <h2>Habit Tracker &amp; Reminders</h2>
          <p className="fit-sub">
            Build sustainable daily habits with scheduled reminders and streak tracking.
          </p>

          {habits.length === 0 ? (
            <div className="fit-empty-state">
              No daily habits added yet. Create your first wellness habit below to build streaks.
            </div>
          ) : (
            habits.map((h) => (
              <div key={h.id} className="fit-habit-item">
                <label style={{ display: 'flex', alignItems: 'center', gap: '10px', cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={h.completedToday}
                    onChange={() => toggleHabit(h.id)}
                  />
                  <div>
                    <strong style={{ fontSize: '13.5px', color: 'var(--text-primary)' }}>
                      {h.title}
                    </strong>
                    <div style={{ fontSize: '11.5px', color: 'var(--text-secondary)' }}>
                      🔔 Reminder: {h.reminder}
                    </div>
                  </div>
                </label>
                <span className="fit-streak-badge">🔥 {h.streak}d streak</span>
              </div>
            ))
          )}

          <form className="fit-add-form" onSubmit={handleAddHabit}>
            <input
              type="text"
              className="fit-input"
              placeholder="e.g. Drink 2L water"
              value={newHabitTitle}
              onChange={(e) => setNewHabitTitle(e.target.value)}
            />
            <input
              type="text"
              className="fit-input fit-input-time"
              placeholder="09:00 AM"
              value={newHabitReminder}
              onChange={(e) => setNewHabitReminder(e.target.value)}
            />
            <button type="submit" className="fit-add-btn">
              + Add
            </button>
          </form>
        </section>

        <section className="fit-card fit-card-devices">
          <div className="fit-devices-header-row">
            <SmartwatchIcon />
            <div className="fit-devices-title-wrap">
              <h2 className="fit-devices-heading">
                Connected Devices &amp; <br />Wearables
              </h2>
            </div>
          </div>
          <p className="fit-devices-subtitle">
            Sync activity, heart rate, and sleep data from your personal devices.
          </p>
          <hr className="fit-devices-divider" />
          {deviceStatus && <p className="fit-sub" role="status">{deviceStatus}</p>}
          <div className="fit-device-card">
            <div className="fit-device-left">
              <div className="fit-device-brand">Aerofit</div>
              <div className={`fit-device-badge ${isConnectedForUser ? 'connected' : ''}`}>
                <span className="fit-badge-dot" />
                {isConnectedForUser ? 'Connected' : 'Not connected'}
              </div>
              <div className="fit-device-model-num">451</div>
              <div className="fit-device-category">Treadmill</div>
            </div>
            <div className="fit-device-v-divider" />
            <div className="fit-device-right">
              <div className="fit-device-row">
                <BluetoothIcon />
                <span>Bluetooth</span>
              </div>
              <div className="fit-device-row">
                <RunningShoeIcon />
                <span>
                  {currentTelemetry
                    ? [
                        currentTelemetry.speedKmh !== null && `${currentTelemetry.speedKmh.toFixed(1)} km/h`,
                        currentTelemetry.distanceMeters !== null &&
                          `Distance ${formatDistanceKm(currentTelemetry.distanceMeters)}`,
                        currentTelemetry.calories !== null && `${currentTelemetry.calories} kcal`,
                        currentTelemetry.heartRate !== null && currentTelemetry.heartRate > 0 &&
                          `${currentTelemetry.heartRate} bpm`,
                        `${currentTelemetry.steps.toLocaleString()} steps`,
                        `${formatElapsedTime(sessionDurationSeconds)} elapsed`,
                      ].filter(Boolean).join(' • ')
                    : isConnectedForUser
                      ? `${formatElapsedTime(sessionDurationSeconds)} elapsed • Waiting for data`
                      : 'FTMS • Speed, distance, calories & heart rate'}
                </span>
              </div>
              <div className="fit-device-actions">
                <button
                  type="button"
                  className={`fit-device-action-btn ${isConnectedForUser ? 'connected' : ''}`}
                  onClick={
                    isConnectedForUser
                      ? disconnectTreadmill
                      : () => connectTreadmill()
                  }
                  disabled={isConnecting}
                >
                  <ConnectLinkIcon />
                  <span>
                    {isConnecting
                      ? 'Connecting…'
                      : isConnectedForUser
                        ? 'Disconnect'
                        : 'Connect'}
                  </span>
                </button>
                {!isConnectedForUser && (
                  <button
                    type="button"
                    className="fit-device-scan-all-btn"
                    onClick={() => connectTreadmill({ showAllDevices: true })}
                    disabled={isConnecting}
                  >
                    Scan all Bluetooth devices
                  </button>
                )}
              </div>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}

export default FitnessMonitor;
