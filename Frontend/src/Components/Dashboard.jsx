import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import axios from 'axios';
import { API_BASE } from '../config/api';
import {
  FiFileText,
  FiDroplet,
  FiSun,
  FiArrowRight,
  FiActivity,
  FiEdit2,
  FiMoon,
  FiX,
  FiSliders,
  FiCheckCircle,
} from 'react-icons/fi';
import { LuDumbbell, LuStethoscope } from 'react-icons/lu';
import { MdOutlineRestaurant, MdOutlineSpa } from 'react-icons/md';
import { RiRobot2Line, RiLeafLine } from 'react-icons/ri';
import { useFitnessTelemetry } from './useFitnessTelemetry';
import { formatElapsedTime } from '../utils/callTimer.js';
import { formatDistanceKm } from '../utils/ftms.js';
import { getLocalDateKey } from '../utils/localDate.js';
import './Dashboard.css';


function getPatientAuthConfig() {
  const token = localStorage.getItem('aura_medical_records_token');
  return { headers: token ? { Authorization: `Bearer ${token}` } : {} };
}
const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const QUESTIONNAIRE_SECTION_IDS = ['general', 'nutrition', 'fitness', 'lifestyle', 'womensHealth'];

function countCompletedQuestionnaireSections(questionnaire) {
  if (!questionnaire || typeof questionnaire !== 'object') return 0;
  const completed = questionnaire.completedSections || {};
  return QUESTIONNAIRE_SECTION_IDS.filter((id) => Boolean(completed[id])).length;
}

function readCachedQuestionnaireCount() {
  try {
    const raw = localStorage.getItem('aura_master_questionnaire');
    if (!raw) return 0;
    return countCompletedQuestionnaireSections(JSON.parse(raw));
  } catch {
    return 0;
  }
}

function WellnessSparkline() {
  return (
    <svg className="dash-wellness-sparkline" viewBox="0 0 180 44" aria-hidden="true">
      <path d="M1 36 C22 34 27 24 45 26 S70 35 89 22 S116 14 133 20 S160 4 179 8" />
    </svg>
  );
}

function WellnessMetricCard({ icon, title, value, action, onAction, disabled }) {
  return (
    <article className="dash-wellness-card">
      <div className="dash-wellness-card-top">
        <div className="dash-wellness-icon" aria-hidden="true">{icon}</div>
        <span className="dash-wellness-label">{title}</span>
        <button
          type="button"
          className="dash-metric-action"
          onClick={onAction}
          disabled={disabled}
        >
          {action}
        </button>
      </div>
      <strong className="dash-wellness-value">{value}</strong>
      <WellnessSparkline />
    </article>
  );
}

function getHealthScore(metrics) {
  return Math.round(
    (Math.min(metrics.hydrationCups, 8) / 8) * 30 +
      (Math.min(metrics.steps, 10000) / 10000) * 35 +
      (Math.min(metrics.sleepHours, 8) / 8) * 20 +
      (metrics.calories > 0 ? 15 : 0)
  );
}

function Dashboard() {
  const {
    isConnected: isTreadmillConnected,
    latestTelemetry,
    dailySteps: treadmillDailySteps,
    dailyDistanceMeters: treadmillDailyDistanceMeters,
    telemetryDateKey,
    sessionDurationSeconds: treadmillSessionDuration,
    telemetryUsername,
    setDailySteps: setTreadmillDailySteps,
    setDailyDistanceMeters: setTreadmillDailyDistanceMeters,
  } = useFitnessTelemetry();
  const username = localStorage.getItem('healthcare_user') || 'Arya';
  const displayName =
    localStorage.getItem('healthcare_displayName') || username;
  const hasPatientToken = Boolean(localStorage.getItem('aura_medical_records_token'));

  const [hydrationCups, setHydrationCups] = useState(0);
  const [sleepHours, setSleepHours] = useState(0);
  const [steps, setSteps] = useState(0);
  const [dailyDistanceMeters, setDailyDistanceMeters] = useState(0);
  const [calories, setCalories] = useState(0);
  const [mood, setMood] = useState('');
  const [dailyHistory, setDailyHistory] = useState([]);
  const [completedQuestionnaireCount, setCompletedQuestionnaireCount] = useState(
    readCachedQuestionnaireCount
  );
  const [hasLoadedProfile, setHasLoadedProfile] = useState(false);
  const [isEditingMetrics, setIsEditingMetrics] = useState(false);
  const [isSavingMetrics, setIsSavingMetrics] = useState(false);
  const [metricsNotice, setMetricsNotice] = useState('');
  const [metricsError, setMetricsError] = useState('');
  const [aiInsights, setAiInsights] = useState([]);
  const [aiInsightsLoading, setAiInsightsLoading] = useState(hasPatientToken);
  const [aiInsightsError, setAiInsightsError] = useState(
    hasPatientToken ? '' : 'Sign in again to load live AI insights.'
  );
  const [aiInsightsRefresh, setAiInsightsRefresh] = useState(0);
  const [metricsDraft, setMetricsDraft] = useState({
    calories: 0,
    hydrationCups: 0,
    sleepHours: 0,
    steps: 0,
    mood: '',
  });

  const computeCycleSummary = (data) => {
    if (!data?.periodStart) return null;
    try {
      const [sYear, sMonth, sDay] = data.periodStart.split('-').map(Number);
      const start = new Date(sYear, sMonth - 1, sDay);
      const today = new Date();
      const todayNorm = new Date(today.getFullYear(), today.getMonth(), today.getDate());
      const diff = Math.floor((todayNorm.getTime() - start.getTime()) / (1000 * 60 * 60 * 24));
      const currentDay = diff >= 0 ? diff + 1 : 1;
      const cycleLen = Number(data.cycleLength) > 0 ? Number(data.cycleLength) : 28;
      let dur = 5;
      if (data.periodEnd) {
        const [eY, eM, eD] = data.periodEnd.split('-').map(Number);
        const end = new Date(eY, eM - 1, eD);
        const dDiff = Math.floor((end.getTime() - start.getTime()) / (1000 * 60 * 60 * 24)) + 1;
        if (dDiff > 0) dur = dDiff;
      }
      const daysUntilNext = cycleLen - currentDay + 1;
      let phase = 'Follicular';
      if (currentDay <= dur) phase = 'Menstrual';
      else if (currentDay >= cycleLen - 19 && currentDay <= cycleLen - 13) phase = 'Fertile Window';
      else if (currentDay > cycleLen - 13 && currentDay <= cycleLen) phase = 'Luteal';
      else if (currentDay > cycleLen) phase = 'Period Due';

      const nextDate = new Date(start);
      nextDate.setDate(nextDate.getDate() + cycleLen);
      const nextDateStr = nextDate.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });

      return {
        currentDay,
        cycleLen,
        phase,
        daysUntilNext,
        nextDateStr,
      };
    } catch {
      return null;
    }
  };

  const [cycleInfo, setCycleInfo] = useState(() => {
    try {
      const saved = JSON.parse(localStorage.getItem('aura_womens_health_data') || '{}');
      return computeCycleSummary(saved);
    } catch {
      return null;
    }
  });
  const [currentDate, setCurrentDate] = useState(() => new Date());
  const todayKey = getLocalDateKey(currentDate);
  const hour = currentDate.getHours();
  const greeting =
    hour < 12
      ? 'Good morning'
      : hour < 17
      ? 'Good afternoon'
      : hour < 21
      ? 'Good evening'
      : 'Good night';

  const greetingIcon = hour < 12 ? '☀️' : hour < 17 ? '🌤️' : hour < 21 ? '🌙' : '✨';

  useEffect(() => {
    const checkDateRollover = () => {
      const nowDate = new Date();
      const nextKey = getLocalDateKey(nowDate);
      if (nextKey !== todayKey) {
        setCurrentDate(nowDate);
        setHydrationCups(0);
        setSleepHours(0);
        setSteps(0);
        setDailyDistanceMeters(0);
        setCalories(0);
        setMood('');
        setTreadmillDailySteps(null);
        setTreadmillDailyDistanceMeters(null);
      }
    };
    const timer = window.setInterval(checkDateRollover, 30 * 1000);
    window.addEventListener('focus', checkDateRollover);
    document.addEventListener('visibilitychange', checkDateRollover);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', checkDateRollover);
      document.removeEventListener('visibilitychange', checkDateRollover);
    };
  }, [todayKey, setTreadmillDailySteps, setTreadmillDailyDistanceMeters]);

  useEffect(() => {
    if (!username || username === 'Member' || username === 'User') return;

    axios
      .get(
        `${API_BASE}/patients/profile/${encodeURIComponent(username)}?date=${encodeURIComponent(todayKey)}`,
        getPatientAuthConfig()
      )
      .then((res) => {
        const m = res.data?.user?.wellnessMetrics;
        const isCurrentDayMetrics =
          m && (!m.lastActiveDate || m.lastActiveDate === todayKey);
        if (isCurrentDayMetrics) {
          setHydrationCups(m.hydrationCups ?? 0);
          setSleepHours(m.sleepHours ?? 0);
          setSteps(m.steps ?? 0);
          setDailyDistanceMeters(m.treadmillDistanceMeters ?? 0);
          setCalories(m.calories ?? 0);
          setMood(m.mood && m.mood !== 'Not logged yet' ? m.mood : '');
        } else {
          setHydrationCups(0);
          setSleepHours(0);
          setSteps(0);
          setDailyDistanceMeters(0);
          setCalories(0);
          setMood('');
        }
        const hist = res.data?.user?.dailyHistory;
        if (Array.isArray(hist)) {
          setDailyHistory(hist);
        }
        const wData = res.data?.user?.womensHealthData;
        if (wData?.periodStart) {
          setCycleInfo(computeCycleSummary(wData));
          localStorage.setItem('aura_womens_health_data', JSON.stringify(wData));
        }
        const remoteQuestionnaire = res.data?.user?.questionnaire;
        if (remoteQuestionnaire && typeof remoteQuestionnaire === 'object') {
          const normalizedQuestionnaire = {
            ...remoteQuestionnaire,
            completedSections: remoteQuestionnaire.completedSections || {},
          };
          setCompletedQuestionnaireCount(
            countCompletedQuestionnaireSections(normalizedQuestionnaire)
          );
          localStorage.setItem(
            'aura_master_questionnaire',
            JSON.stringify(normalizedQuestionnaire)
          );
          window.dispatchEvent(new Event('aura-profile-updated'));
        } else {
          setCompletedQuestionnaireCount(0);
        }
        setHasLoadedProfile(true);
      })
      .catch(() => {
        setHasLoadedProfile(true);
      });
  }, [username, todayKey]);

  useEffect(() => {
    if (!hasLoadedProfile || username === 'Member' || username === 'User') return undefined;
    const token = localStorage.getItem('aura_medical_records_token');
    if (!token) return undefined;

    let active = true;
    axios
      .get(`${API_BASE}/ai/daily-insights`, {
        headers: { Authorization: `Bearer ${token}` },
      })
      .then((response) => {
        if (active) setAiInsights(response.data?.insights || []);
      })
      .catch((error) => {
        if (!active) return;
        setAiInsights([]);
        setAiInsightsError(
          error.response?.data?.error || 'Live AI insights are unavailable. Please try again.'
        );
      })
      .finally(() => {
        if (active) setAiInsightsLoading(false);
      });

    return () => {
      active = false;
    };
  }, [
    username,
    hasLoadedProfile,
    aiInsightsRefresh,
  ]);

  const hasTreadmillDataForUser =
    telemetryUsername === username && telemetryDateKey === todayKey;
  const currentTreadmillTelemetry = hasTreadmillDataForUser ? latestTelemetry : null;
  const currentSteps = hasTreadmillDataForUser && Number.isFinite(treadmillDailySteps)
    ? treadmillDailySteps
    : steps;
  const currentDailyDistanceMeters =
    hasTreadmillDataForUser && Number.isFinite(treadmillDailyDistanceMeters)
      ? treadmillDailyDistanceMeters
      : dailyDistanceMeters;
  const currentMetrics = { calories, hydrationCups, sleepHours, steps: currentSteps, mood };
  const healthScore = getHealthScore(currentMetrics);

  const saveMetrics = async (updates) => {
    const nextMetrics = { ...currentMetrics, ...updates };
    setMetricsError('');
    setMetricsNotice('');
    setAiInsightsError('');
    setIsSavingMetrics(true);
    if (hasPatientToken) setAiInsightsLoading(true);

    try {
      await axios.put(`${API_BASE}/patients/profile/${username}`, {
        wellnessMetrics: nextMetrics,
        clientDate: todayKey,
      }, getPatientAuthConfig());
      setCalories(nextMetrics.calories);
      setHydrationCups(nextMetrics.hydrationCups);
      setSleepHours(nextMetrics.sleepHours);
      setSteps(nextMetrics.steps);
      setTreadmillDailySteps(nextMetrics.steps);
      setMood(nextMetrics.mood);
      setMetricsNotice('Today’s wellness details are saved.');
      setIsEditingMetrics(false);
      setAiInsightsRefresh((current) => current + 1);
    } catch {
      setMetricsError('Could not save your wellness details. Please try again.');
    } finally {
      setIsSavingMetrics(false);
    }
  };

  const beginEditingMetrics = () => {
    setMetricsDraft(currentMetrics);
    setMetricsError('');
    setMetricsNotice('');
    setIsEditingMetrics(true);
  };

  const handleSaveMetrics = (event) => {
    event.preventDefault();
    const values = [
      metricsDraft.calories,
      metricsDraft.hydrationCups,
      metricsDraft.sleepHours,
      metricsDraft.steps,
    ].map(Number);

    if (
      values.some((value) => !Number.isFinite(value) || value < 0) ||
      !Number.isInteger(values[0]) ||
      !Number.isInteger(values[1]) ||
      !Number.isInteger(values[3]) ||
      values[2] > 24
    ) {
      setMetricsError('Enter valid non-negative values. Sleep must be 24 hours or less.');
      return;
    }

    saveMetrics({
      calories: values[0],
      hydrationCups: values[1],
      sleepHours: values[2],
      steps: values[3],
      mood: metricsDraft.mood,
    });
  };
  const currentDayIndex = currentDate.getDay() === 0 ? 6 : currentDate.getDay() - 1;

  const weekStart = new Date(currentDate);
  weekStart.setDate(currentDate.getDate() - currentDayIndex);
  const chartPoints = DAYS.map((day, idx) => {
    const pointDate = new Date(weekStart);
    pointDate.setDate(weekStart.getDate() + idx);
    const dateKey = getLocalDateKey(pointDate);
    const historyEntry = dailyHistory.find((entry) => entry.date === dateKey);
    const treadmillDistance =
      idx === currentDayIndex
        ? currentDailyDistanceMeters
        : historyEntry?.treadmillDistanceMeters ?? 0;
    const score =
      idx === currentDayIndex
        ? healthScore
        : historyEntry
          ? getHealthScore(historyEntry)
          : 0;
    const y = Math.round(100 - (score / 100) * 80);
    const x = Math.round(30 + (idx * ((420 - 60) / 6)));
    return { x, y, score, day, treadmillDistance };
  });

  const svgPathD = chartPoints.reduce((acc, pt, i) => {
    if (i === 0) return `M ${pt.x} ${pt.y}`;
    const prev = chartPoints[i - 1];
    const midX = (prev.x + pt.x) / 2;
    return `${acc} C ${midX} ${prev.y}, ${midX} ${pt.y}, ${pt.x} ${pt.y}`;
  }, '');

  const isQuestionnaireComplete =
    completedQuestionnaireCount >= QUESTIONNAIRE_SECTION_IDS.length;

  return (
    <div className="dash-container">
      <section className="dash-hero-banner">
        <div className="dash-hero-content">
          <h1>
            {greeting}, {displayName}! {greetingIcon}
          </h1>
          <p>Your health journey, one step at a time.</p>
        </div>

        <div className="dash-weather-card">
          <FiSun style={{ fontSize: '24px' }} />
          <div>
            <div className="dash-weather-temp">Today</div>
            <div className="dash-weather-desc">
              {currentDate.toLocaleDateString(undefined, {
                weekday: 'long',
                month: 'short',
                day: 'numeric',
              })}
            </div>
          </div>
        </div>

        <div className="dash-hero-leaf-bg">
          <svg viewBox="0 0 200 200" fill="none" opacity="0.6" style={{ width: '100%', height: '100%' }}>
            <path
              d="M 120 20 Q 180 50, 160 120 T 60 190 Q 30 130, 80 80 Z"
              fill="#FFFFFF"
            />
            <path
              d="M 160 80 Q 210 120, 170 170"
              stroke="#FFFFFF"
              strokeWidth="2"
            />
          </svg>
        </div>
      </section>

      <section
        className={`dash-personalize-banner ${isQuestionnaireComplete ? 'completed' : ''}`}
        aria-label="Profile personalization"
      >
        <div className="dash-personalize-left">
          <span className="dash-personalize-icon" aria-hidden="true">
            {isQuestionnaireComplete ? <FiCheckCircle /> : <FiSliders />}
          </span>
          <div className="dash-personalize-copy">
            <div className="dash-personalize-title-row">
              <strong>
                {isQuestionnaireComplete
                  ? 'Your AURA wellness profile is personalized'
                  : 'Complete your progressive health questionnaire'}
              </strong>
              <span className={`dash-personalize-pill ${isQuestionnaireComplete ? 'done' : ''}`}>
                {isQuestionnaireComplete
                  ? `${QUESTIONNAIRE_SECTION_IDS.length}/${QUESTIONNAIRE_SECTION_IDS.length} Completed`
                  : `${completedQuestionnaireCount}/${QUESTIONNAIRE_SECTION_IDS.length} Sections Done`}
              </span>
            </div>
            <p>
              {isQuestionnaireComplete
                ? 'Update your nutrition, fitness, sleep, and wellness preferences anytime as your lifestyle evolves.'
                : 'Answer quick, tailored questions in Health Analytics so AURA can adapt nutrition, workouts, AI insights, and consultations to you.'}
            </p>
          </div>
        </div>
        <Link
          to="/questionnaire"
          className={`dash-personalize-btn ${isQuestionnaireComplete ? 'completed' : ''}`}
        >
          <span>
            {isQuestionnaireComplete
              ? 'Edit Your Preferences According to Your Lifestyle Changes'
              : 'Personalize Your Experience'}
          </span>
          <FiArrowRight aria-hidden="true" />
        </Link>
      </section>

      <section className="dash-quick-grid" aria-label="Quick Actions">
        <Link to="/nutrition" className="dash-quick-card">
          <div className="dash-quick-icon">
            <MdOutlineRestaurant />
          </div>
          <strong>Nutrition</strong>
          <span>Track your meals</span>
        </Link>

        <Link to="/fitness" className="dash-quick-card">
          <div className="dash-quick-icon">
            <LuDumbbell />
          </div>
          <strong>Fitness</strong>
          <span>View your workouts</span>
        </Link>

        <Link to="/womens-health" className="dash-quick-card">
          <div className="dash-quick-icon">
            <MdOutlineSpa />
          </div>
          <strong>Women&apos;s Health</strong>
          <span>Cycle &amp; wellness</span>
        </Link>

        <Link to="/ai-assistant" className="dash-quick-card">
          <div className="dash-quick-icon">
            <RiRobot2Line />
          </div>
          <strong>AI Assistant</strong>
          <span>Ask anything</span>
        </Link>

        <Link to="/meet-doctor" className="dash-quick-card">
          <div className="dash-quick-icon">
            <LuStethoscope />
          </div>
          <strong>Book Doctor</strong>
          <span>Consultation</span>
        </Link>

        <Link to="/womens-health" className="dash-quick-card">
          <div className="dash-quick-icon">
            <FiFileText />
          </div>
          <strong>Health Records</strong>
          <span>Your reports</span>
        </Link>
      </section>

      <section className="dash-card" style={{ marginBottom: '24px' }}>
        <div className="dash-card-header">
          <h2>Live AI wellness insights</h2>
          <button
            type="button"
            className="dash-card-dropdown"
            onClick={() => {
              setAiInsightsLoading(true);
              setAiInsightsError('');
              setAiInsightsRefresh((current) => current + 1);
            }}
            disabled={aiInsightsLoading}
          >
            {aiInsightsLoading ? 'Generating…' : 'Refresh'}
          </button>
        </div>
        {aiInsightsLoading && aiInsights.length === 0 ? (
          <p>Generating recommendations from your latest saved metrics…</p>
        ) : aiInsightsError ? (
          <p role="alert">{aiInsightsError}</p>
        ) : (
          <ul>
            {aiInsights.map((insight, index) => <li key={`${index}-${insight}`}>{insight}</li>)}
          </ul>
        )}
        <p className="dash-subtitle">
          Generated live by Gemini from non-identifying wellness context; educational guidance, not medical advice.
        </p>
      </section>

      <div className="dash-main-grid">
        <section className="dash-card">
          <div className="dash-card-header">
            <h2>Your Health Overview</h2>
            <span className="dash-card-dropdown">Last 7 days ▾</span>
          </div>

          <div className="dash-overview-body">
            <div className="dash-ring-wrapper">
              <div className="dash-score-circle">
                <svg viewBox="0 0 100 100">
                  <circle
                    cx="50"
                    cy="50"
                    r="40"
                    fill="none"
                    stroke="#E8EFE9"
                    strokeWidth="10"
                  />
                  <circle
                    cx="50"
                    cy="50"
                    r="40"
                    fill="none"
                    stroke="#2D4C3B"
                    strokeWidth="10"
                    strokeDasharray="251.2"
                    strokeDashoffset={251.2 - (251.2 * healthScore) / 100}
                    strokeLinecap="round"
                  />
                </svg>
                <div className="dash-score-text">
                  <strong>{healthScore}%</strong>
                  <span>Health Score</span>
                </div>
              </div>
              <span className="dash-score-status">
                {healthScore > 0
                  ? 'Your daily progress'
                  : 'Log your first wellness update'}
              </span>
            </div>

            <div className="dash-chart-wrapper">
              <svg className="dash-chart-svg" viewBox="0 0 420 120">
                <path
                  d={svgPathD}
                  fill="none"
                  stroke="#2D4C3B"
                  strokeWidth="2.5"
                />
                {chartPoints.map((pt) => (
                  <circle
                    key={pt.day}
                    cx={pt.x}
                    cy={pt.y}
                    r="4"
                    fill="#FFFFFF"
                    stroke="#2D4C3B"
                    strokeWidth="2"
                  >
                    <title>
                      {`${pt.day}: ${formatDistanceKm(pt.treadmillDistance)} treadmill distance`}
                    </title>
                  </circle>
                ))}
              </svg>

              <div className="dash-chart-labels">
                {DAYS.map((d, index) => (
                  <span
                    key={d}
                    title={`${formatDistanceKm(chartPoints[index].treadmillDistance)} treadmill distance`}
                  >
                    {d}
                  </span>
                ))}
              </div>
            </div>
          </div>
        </section>

        <section className="dash-card">
          <div className="dash-card-header">
            <h2>Upcoming Reminders</h2>
            <Link to="/womens-health" style={{ fontSize: '12px', color: '#2D4C3B', fontWeight: 700, textDecoration: 'none' }}>
              See all <FiArrowRight style={{ verticalAlign: 'middle' }} />
            </Link>
          </div>

          <div className="dash-reminders-list">
            <Link
              to="/womens-health"
              className="dash-reminder-row"
              style={{ textDecoration: 'none', color: 'inherit' }}
            >
              <div className="dash-reminder-icon rose">
                <MdOutlineSpa />
              </div>
              <div className="dash-reminder-info">
                <strong>Cycle &amp; Period</strong>
                <span>
                  {cycleInfo
                    ? `Day ${cycleInfo.currentDay} of ${cycleInfo.cycleLen} (${cycleInfo.phase}) • Next: ${cycleInfo.nextDateStr}`
                    : 'Track your cycle & period dates →'}
                </span>
              </div>
            </Link>
            <div className="dash-reminder-row">
            <div className="dash-reminder-icon green">
                <FiDroplet />
              </div>
              <div className="dash-reminder-info">
              <strong>Hydration</strong>
              <span>{hydrationCups} of 8 cups logged today</span>
              </div>
            </div>
          <div className="dash-reminder-row">
            <div className="dash-reminder-icon blue">
              <MdOutlineRestaurant />
            </div>
            <div className="dash-reminder-info">
              <strong>Nutrition</strong>
              <span>
                {calories > 0 ? `${calories} kcal logged today` : 'No meals logged yet'}
              </span>
            </div>
          </div>
            <div className="dash-reminder-row">
            <div className="dash-reminder-icon rose">
              <FiSun />
              </div>
              <div className="dash-reminder-info">
              <strong>Sleep</strong>
              <span>
                {sleepHours > 0 ? `${sleepHours} hours recorded` : 'Add last night’s sleep'}
              </span>
            </div>
          </div>
          </div>

          <div
            style={{
              position: 'absolute',
              bottom: '-10px',
              right: '-10px',
              pointerEvents: 'none',
              opacity: 0.15,
              fontSize: '110px',
              color: '#2D4C3B',
            }}
          >
            <RiLeafLine />
          </div>
        </section>
      </div>

      <section className="dash-metrics-strip" aria-label="Daily Metrics Summary">
        <div className="dash-metrics-heading">
          <div>
            <h2>Today’s wellness</h2>
            <p>Update your daily numbers whenever you need.</p>
          </div>
          {!isEditingMetrics ? (
            <button
              type="button"
              className="dash-strip-btn dash-edit-metrics-btn"
              onClick={beginEditingMetrics}
              disabled={!hasLoadedProfile}
            >
              <FiEdit2 aria-hidden="true" /> Edit details
            </button>
          ) : (
            <button
              type="button"
              className="dash-strip-btn dash-edit-metrics-btn"
              onClick={() => setIsEditingMetrics(false)}
              disabled={isSavingMetrics}
            >
              <FiX aria-hidden="true" /> Cancel
            </button>
          )}
        </div>
        {isEditingMetrics && (
          <form className="dash-metrics-editor" onSubmit={handleSaveMetrics}>
            <label>
              Calories
              <span className="dash-metric-input-wrap">
                <input
                  type="number"
                  min="0"
                  step="1"
                  value={metricsDraft.calories}
                  onChange={(event) =>
                    setMetricsDraft((draft) => ({
                      ...draft,
                      calories: event.target.value,
                    }))
                  }
                />
                <span>kcal</span>
              </span>
            </label>
            <label>
              Water
              <span className="dash-metric-input-wrap">
                <input
                  type="number"
                  min="0"
                  step="1"
                  value={metricsDraft.hydrationCups}
                  onChange={(event) =>
                    setMetricsDraft((draft) => ({
                      ...draft,
                      hydrationCups: event.target.value,
                    }))
                  }
                />
                <span>cups</span>
              </span>
            </label>
            <label>
              Sleep
              <span className="dash-metric-input-wrap">
                <input
                  type="number"
                  min="0"
                  max="24"
                  step="0.5"
                  value={metricsDraft.sleepHours}
                  onChange={(event) =>
                    setMetricsDraft((draft) => ({
                      ...draft,
                      sleepHours: event.target.value,
                    }))
                  }
                />
                <span>hours</span>
              </span>
            </label>
            <label>
              Steps
              <span className="dash-metric-input-wrap">
                <input
                  type="number"
                  min="0"
                  step="1"
                  value={metricsDraft.steps}
                  onChange={(event) =>
                    setMetricsDraft((draft) => ({
                      ...draft,
                      steps: event.target.value,
                    }))
                  }
                />
                <span>steps</span>
              </span>
            </label>
            <label>
              Mood
              <select
                value={metricsDraft.mood}
                onChange={(event) =>
                  setMetricsDraft((draft) => ({
                    ...draft,
                    mood: event.target.value,
                  }))
                }
              >
                <option value="">Not logged</option>
                <option value="Energized">Energized</option>
                <option value="Calm">Calm</option>
                <option value="Focused">Focused</option>
                <option value="Tired">Tired</option>
                <option value="Stressed">Stressed</option>
              </select>
            </label>
            <button
              type="submit"
              className="dash-strip-btn dash-save-metrics-btn"
              disabled={isSavingMetrics}
            >
              {isSavingMetrics ? 'Saving…' : 'Save updates'}
            </button>
          </form>
        )}
        {metricsError && <p className="dash-metrics-message error" role="alert">{metricsError}</p>}
        {metricsNotice && <p className="dash-metrics-message success" role="status">{metricsNotice}</p>}
        <WellnessMetricCard
          icon={<MdOutlineRestaurant />}
          title="Nutrition & Calories"
          value={`${calories} kcal`}
          action="+250 kcal"
          onAction={() => saveMetrics({ calories: calories + 250 })}
          disabled={isSavingMetrics || !hasLoadedProfile}
        />
        <WellnessMetricCard
          icon={<FiDroplet />}
          title="Hydration Intake"
          value={`${hydrationCups} / 8 cups`}
          action="+1 cup"
          onAction={() => saveMetrics({ hydrationCups: Math.min(16, hydrationCups + 1) })}
          disabled={isSavingMetrics || !hasLoadedProfile}
        />
        <WellnessMetricCard
          icon={<FiMoon />}
          title="Restorative Sleep"
          value={`${sleepHours} hrs`}
          action="+0.5 hr"
          onAction={() => saveMetrics({
            sleepHours: Number(Math.min(14, sleepHours + 0.5).toFixed(1)),
          })}
          disabled={isSavingMetrics || !hasLoadedProfile}
        />
        <WellnessMetricCard
          icon={<FiActivity />}
          title="Steps"
          value={currentSteps.toLocaleString()}
          action="+1,000"
          onAction={() => saveMetrics({ steps: currentSteps + 1000 })}
          disabled={isSavingMetrics || !hasLoadedProfile}
        />

        <section className="dash-treadmill-row" aria-label="Treadmill activity">
          <article className="dash-treadmill-activity">
            <div className="dash-treadmill-art" aria-hidden="true">
              <LuDumbbell />
            </div>
            <div className="dash-treadmill-content">
              <div className="dash-treadmill-heading">
                <div>
                  <span className="dash-treadmill-eyebrow">Today&apos;s treadmill distance</span>
                  <strong className="dash-treadmill-distance">
                    {formatDistanceKm(currentDailyDistanceMeters)}
                  </strong>
                </div>
                <span className={`dash-treadmill-badge ${isTreadmillConnected && hasTreadmillDataForUser ? 'live' : ''}`}>
                  <span />
                  {isTreadmillConnected && hasTreadmillDataForUser ? 'Live' : 'Daily total'}
                </span>
              </div>
              <p className="dash-treadmill-caption">
                {currentTreadmillTelemetry
                  ? `Session ${formatDistanceKm(currentTreadmillTelemetry.distanceMeters)} · saved to daily history`
                  : isTreadmillConnected && hasTreadmillDataForUser
                    ? 'Live connection established · waiting for treadmill data.'
                    : 'Distance accumulated from today’s treadmill sessions.'}
              </p>
              <div className="dash-treadmill-stats">
                <span>
                  <small>Session time</small>
                  <strong>
                    {currentTreadmillTelemetry || (isTreadmillConnected && hasTreadmillDataForUser)
                      ? formatElapsedTime(treadmillSessionDuration)
                      : '—'}
                  </strong>
                </span>
                <span>
                  <small>Speed</small>
                  <strong>
                    {currentTreadmillTelemetry?.speedKmh !== null &&
                    currentTreadmillTelemetry?.speedKmh !== undefined
                      ? `${currentTreadmillTelemetry.speedKmh.toFixed(1)} km/h`
                      : '—'}
                  </strong>
                </span>
                <span>
                  <small>Est. session steps</small>
                  <strong>
                    {currentTreadmillTelemetry
                      ? currentTreadmillTelemetry.steps.toLocaleString()
                      : '—'}
                  </strong>
                </span>
                <span>
                  <small>Calories</small>
                  <strong>
                    {currentTreadmillTelemetry?.calories !== null &&
                    currentTreadmillTelemetry?.calories !== undefined
                      ? `${currentTreadmillTelemetry.calories} kcal`
                      : '—'}
                  </strong>
                </span>
                <span>
                  <small>Heart rate</small>
                  <strong>
                    {currentTreadmillTelemetry?.heartRate > 0
                      ? `${currentTreadmillTelemetry.heartRate} bpm`
                      : '—'}
                  </strong>
                </span>
              </div>
              <WellnessSparkline />
            </div>
          </article>

          <article className="dash-device-card">
            <div className="dash-device-icon" aria-hidden="true">
              <FiActivity />
            </div>
            <div className="dash-device-copy">
              <span>Treadmill connection</span>
              <strong>
                {isTreadmillConnected && hasTreadmillDataForUser
                  ? 'Connected'
                  : 'Not connected'}
              </strong>
              <p>
                {isTreadmillConnected && hasTreadmillDataForUser
                  ? 'Live FTMS readings are syncing to your wellness history.'
                  : 'Connect your treadmill from Fitness to see live readings.'}
              </p>
            </div>
            <Link to="/fitness" className="dash-device-link">
              Manage device <FiArrowRight aria-hidden="true" />
            </Link>
          </article>
        </section>
      </section>
    </div>
  );
}

export default Dashboard;
