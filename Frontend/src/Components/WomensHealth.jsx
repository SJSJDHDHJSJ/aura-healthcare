import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import axios from 'axios';
import { io } from 'socket.io-client';
import { API_BASE } from '../config/api';
import './WomensHealth.css';


function getPatientAuthConfig() {
  const token = localStorage.getItem('aura_medical_records_token');
  return { headers: token ? { Authorization: `Bearer ${token}` } : {} };
}

const CONCERNS = [
  { id: 'overview', num: '✨', title: 'Overview' },
  { id: '01-cycle', num: '01', title: 'Cycle Tracking' },
  { id: '02-hormonal', num: '02', title: 'Hormonal Health' },
  { id: '03-gynecology', num: '03', title: 'Conditions' },
  { id: '04-fertility', num: '04', title: 'Fertility' },
  { id: '05-pregnancy', num: '05', title: 'Pregnancy' },
  { id: '06-postpartum', num: '06', title: 'Postpartum' },
  { id: '07-menopause', num: '07', title: 'Menopause' },
  { id: '08-wellness', num: '08', title: 'Wellness' },
  { id: '09-records', num: '09', title: 'Medical Records' },
];

const CYCLE_SYMPTOMS = [
  'Mild Cramps',
  'Fatigue',
  'Bloating',
  'Headache',
  'High Energy',
  'Calm Mood',
  'Food Cravings',
  'Lower Backache',
  'Tender Breasts',
];

const PREG_MILESTONES = {
  1: { fruit: '🫐', name: 'Blueberry', size: 'Week 7 (~1 cm)', desc: 'Heartbeat detectable on ultrasound. Tiny limb buds developing.' },
  2: { fruit: '🥑', name: 'Avocado', size: 'Week 16 (~12 cm)', desc: 'Baby can hear your voice and make facial expressions. Eyes moving.' },
  3: { fruit: '🥥', name: 'Coconut', size: 'Week 32 (~42 cm)', desc: 'Rapid brain development and sleep cycles. Baby practicing breathing movements.' },
};

function addDaysAndFormat(dateStr, days) {
  if (!dateStr) return '';
  const d = new Date(dateStr);
  d.setDate(d.getDate() + days);
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

function WomensHealth() {
  const readLocalProfile = () => {
    try {
      const raw = localStorage.getItem('aura_master_questionnaire');
      return raw ? JSON.parse(raw) : {};
    } catch {
      return {};
    }
  };

  const [profile, setProfile] = useState(readLocalProfile);

  const isEnabled = typeof profile.enableWomensHealth === 'string' &&
    profile.enableWomensHealth.toLowerCase().startsWith('yes');

  const lifeStage = profile.womensHealthStage || '';
  const isPregnant = lifeStage.includes('Pregnant');
  const isMenopause = lifeStage.includes('Menopause');
  const isPostpartum = lifeStage.includes('Postpartum');
  const isTryingToConceive = lifeStage.includes('Trying to Conceive');
  const isManagingCondition = lifeStage.includes('Managing');
  const defaultTab = isPregnant
    ? '05-pregnancy'
    : isMenopause
    ? '07-menopause'
    : isPostpartum
    ? '06-postpartum'
    : isTryingToConceive
    ? '04-fertility'
    : isManagingCondition
    ? '03-gynecology'
    : 'overview';

  const [activeConcern, setActiveConcern] = useState(defaultTab);
  const [referenceToday] = useState(() => new Date());
  const loadedBackendRef = useRef(false);
  const [clinicianPlans, setClinicianPlans] = useState([]);
  const [periodStart, setPeriodStart] = useState(() => {
    try {
      const saved = JSON.parse(localStorage.getItem('aura_womens_health_data') || '{}');
      return saved.periodStart || '';
    } catch {
      return '';
    }
  });
  const [periodEnd, setPeriodEnd] = useState(() => {
    try {
      const saved = JSON.parse(localStorage.getItem('aura_womens_health_data') || '{}');
      return saved.periodEnd || '';
    } catch {
      return '';
    }
  });
  const [cycleLength, setCycleLength] = useState(() => {
    try {
      const saved = JSON.parse(localStorage.getItem('aura_womens_health_data') || '{}');
      return Number(saved.cycleLength) || 28;
    } catch {
      return 28;
    }
  });
  const [workoutIntensity, setWorkoutIntensity] = useState('');
  const [medicationFactor, setMedicationFactor] = useState('');
  const [stressFactor, setStressFactor] = useState('');
  const [selectedSymptoms, setSelectedSymptoms] = useState([]);
  const [flowLevel, setFlowLevel] = useState('');
  const [logs, setLogs] = useState([]);
  const [pregWeek, setPregWeek] = useState('');
  const [prenatalVitaminsTaken, setPrenatalVitaminsTaken] = useState(null);
  const [hotFlashIntensity, setHotFlashIntensity] = useState('');
  const [nightSweatsLogged, setNightSweatsLogged] = useState(null);

  const updateClinicianChecklistStatus = async (appointmentId, itemId, status) => {
    try {
      const response = await axios.patch(
        `${API_BASE}/appointments/${appointmentId}/clinician-checklist/${itemId}`,
        { status },
        getPatientAuthConfig()
      );
      const savedPlan = response.data?.womensHealthPlan;
      if (!savedPlan) return;
      setClinicianPlans((plans) => plans.map((plan) =>
        plan.appointmentId === appointmentId ? { ...plan, ...savedPlan } : plan
      ));
    } catch {
    }
  };

  useEffect(() => {
    const syncProfile = () => setProfile(readLocalProfile());
    window.addEventListener('aura-profile-updated', syncProfile);
    window.addEventListener('storage', syncProfile);
    return () => {
      window.removeEventListener('aura-profile-updated', syncProfile);
      window.removeEventListener('storage', syncProfile);
    };
  }, []);

  useEffect(() => {
    const username = localStorage.getItem('healthcare_user');
    if (!username) return undefined;
    let active = true;
    const loadClinicianPlans = () => {
      axios
        .get(`${API_BASE}/appointments/patient/${encodeURIComponent(username)}`, getPatientAuthConfig())
        .then((response) => {
          if (!active) return;
          const plans = (response.data?.appointments || [])
            .filter((appointment) => appointment.womensHealthPlan?.updatedAt)
            .map((appointment) => ({
              ...appointment.womensHealthPlan,
              appointmentId: appointment._id,
              doctorName: appointment.womensHealthPlan.authorName || appointment.doctorName,
            }))
            .sort((first, second) => new Date(second.updatedAt) - new Date(first.updatedAt));
          setClinicianPlans(plans);
        })
        .catch(() => {});
    };
    loadClinicianPlans();
    const token = localStorage.getItem('aura_medical_records_token');
    const socket = token ? io(`${API_BASE}/appointment-updates`, { auth: { token } }) : null;
    socket?.on('appointment-updated', loadClinicianPlans);
    return () => {
      active = false;
      socket?.disconnect();
    };
  }, []);

  useEffect(() => {
    const username = localStorage.getItem('healthcare_user');
    if (!username) return undefined;

    let active = true;
    axios
      .get(`${API_BASE}/patients/profile/${encodeURIComponent(username)}`, getPatientAuthConfig())
      .then((response) => {
        if (!active) return;
        const user = response.data?.user;
        if (!user) return;

        if (user.questionnaire) {
          setProfile(user.questionnaire);
          localStorage.setItem('aura_master_questionnaire', JSON.stringify(user.questionnaire));
        }

        const womensData = user.womensHealthData || {};
        if (womensData.periodStart) setPeriodStart(womensData.periodStart);
        if (womensData.periodEnd) setPeriodEnd(womensData.periodEnd);
        if (Number(womensData.cycleLength)) setCycleLength(Number(womensData.cycleLength));
        if (womensData.workoutIntensity) setWorkoutIntensity(womensData.workoutIntensity);
        if (womensData.medicationFactor) setMedicationFactor(womensData.medicationFactor);
        if (womensData.stressFactor) setStressFactor(womensData.stressFactor);
        if (Number(womensData.pregWeek)) setPregWeek(Number(womensData.pregWeek));
        if (typeof womensData.prenatalVitaminsTaken === 'boolean') setPrenatalVitaminsTaken(womensData.prenatalVitaminsTaken);
        if (womensData.hotFlashIntensity) setHotFlashIntensity(womensData.hotFlashIntensity);
        if (typeof womensData.nightSweatsLogged === 'boolean') setNightSweatsLogged(womensData.nightSweatsLogged);
        if (Array.isArray(user.cycleLogs)) setLogs(user.cycleLogs);

        localStorage.setItem('aura_womens_health_data', JSON.stringify(womensData));
        loadedBackendRef.current = true;
      })
      .catch(() => {
        loadedBackendRef.current = true;
      });

    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (isPregnant) setActiveConcern('05-pregnancy');
    else if (isMenopause) setActiveConcern('07-menopause');
    else if (isPostpartum) setActiveConcern('06-postpartum');
    else if (isTryingToConceive) setActiveConcern('04-fertility');
    else if (isManagingCondition) setActiveConcern('03-gynecology');
    else setActiveConcern('overview');
  }, [isPregnant, isMenopause, isPostpartum, isTryingToConceive, isManagingCondition]);

  useEffect(() => {
    const womensData = {
      periodStart,
      periodEnd,
      cycleLength,
      workoutIntensity,
      medicationFactor,
      stressFactor,
      pregWeek,
      prenatalVitaminsTaken,
      hotFlashIntensity,
      nightSweatsLogged,
    };
    localStorage.setItem('aura_womens_health_data', JSON.stringify(womensData));

    if (!loadedBackendRef.current) return;
    const username = localStorage.getItem('healthcare_user');
    if (!username) return;
    axios.put(
      `${API_BASE}/patients/profile/${encodeURIComponent(username)}`,
      { womensHealthData: womensData },
      getPatientAuthConfig()
    ).catch(() => {});
  }, [
    periodStart,
    periodEnd,
    cycleLength,
    workoutIntensity,
    medicationFactor,
    stressFactor,
    pregWeek,
    prenatalVitaminsTaken,
    hotFlashIntensity,
    nightSweatsLogged,
  ]);
  const realityDelayDays = useMemo(() => {
    let delay = 0;
    if (workoutIntensity === 'high') delay += 2;
    if (workoutIntensity === 'extreme') delay += 5;

    if (medicationFactor === 'emergency_contraceptive') delay += 5;
    if (medicationFactor === 'thyroid_ssri') delay += 2;

    if (stressFactor === 'high') delay += 3;
    return delay;
  }, [workoutIntensity, medicationFactor, stressFactor]);
  const cycleCalculations = useMemo(() => {
    if (!periodStart) {
      return {
        currentDay: null,
        nextPeriodDate: '',
        phase: '',
        phaseDescription: '',
        duration: null,
        adjustedCycleLength: null,
        ovulationDay: null,
        ovulationDate: '',
        fertileWindowStart: '',
        fertileWindowEnd: '',
        fertileStartDay: null,
        fertileEndDay: null,
        daysUntilNext: null,
        statusText: '',
      };
    }

    const baselineLength = Number(cycleLength) > 0 ? Number(cycleLength) : 28;
    const adjustedCycleLength = baselineLength + realityDelayDays;

    const [sYear, sMonth, sDay] = periodStart.split('-').map(Number);
    const startDate = new Date(sYear, sMonth - 1, sDay);
    const today = new Date();
    const todayNormalized = new Date(today.getFullYear(), today.getMonth(), today.getDate());

    const diffDays = Math.floor((todayNormalized.getTime() - startDate.getTime()) / (1000 * 60 * 60 * 24));
    const rawCycleDay = diffDays >= 0 ? diffDays + 1 : 1;
    const currentDay = rawCycleDay;

    let duration = 5;
    if (periodEnd) {
      const [eYear, eMonth, eDay] = periodEnd.split('-').map(Number);
      const endDate = new Date(eYear, eMonth - 1, eDay);
      const durDiff = Math.floor((endDate.getTime() - startDate.getTime()) / (1000 * 60 * 60 * 24)) + 1;
      if (durDiff > 0) {
        duration = durDiff;
      }
    }

    
    const ovulationDay = Math.max(duration + 1, adjustedCycleLength - 14);
    const fertileStartDay = Math.max(duration + 1, ovulationDay - 5);
    const fertileEndDay = Math.min(adjustedCycleLength, ovulationDay + 1);

    const formatOffsetDate = (baseDate, offsetDays) => {
      const d = new Date(baseDate);
      d.setDate(d.getDate() + offsetDays);
      return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
    };

    const nextPeriodDate = formatOffsetDate(startDate, adjustedCycleLength);
    const ovulationDate = formatOffsetDate(startDate, ovulationDay - 1);
    const fertileWindowStart = formatOffsetDate(startDate, fertileStartDay - 1);
    const fertileWindowEnd = formatOffsetDate(startDate, fertileEndDay - 1);

    const daysUntilNext = adjustedCycleLength - currentDay + 1;

    let phase = 'Follicular Phase';
    let phaseDescription = 'Estrogen rising, energy building as follicles mature.';

    if (currentDay <= duration) {
      phase = 'Menstrual Phase';
      phaseDescription = `Active period bleeding (Day ${currentDay} of ~${duration} days). Rest, hydrate, and nourish.`;
    } else if (currentDay >= fertileStartDay && currentDay <= fertileEndDay) {
      if (currentDay === ovulationDay) {
        phase = 'Ovulation Day';
        phaseDescription = 'Peak fertility today! LH surge triggers egg release.';
      } else {
        phase = 'Fertile Window';
        phaseDescription = 'High fertility window leading to ovulation.';
      }
    } else if (currentDay < fertileStartDay) {
      phase = 'Follicular Phase';
      phaseDescription = 'Estrogen is steadily rising as your body prepares for ovulation.';
    } else if (currentDay <= adjustedCycleLength) {
      phase = 'Luteal Phase';
      phaseDescription = 'Progesterone dominance. Metabolism rises; support mood, rest, and magnesium.';
    } else {
      const overdue = currentDay - adjustedCycleLength;
      phase = 'Late / Period Due';
      phaseDescription = `Cycle is ~${overdue} day${overdue === 1 ? '' : 's'} past the predicted cycle length.`;
    }

    let statusText = '';
    if (daysUntilNext > 1) {
      statusText = `Next period expected in ~${daysUntilNext} days`;
    } else if (daysUntilNext === 1) {
      statusText = `Next period expected tomorrow`;
    } else if (daysUntilNext === 0) {
      statusText = `Period expected today`;
    } else {
      statusText = `~${Math.abs(daysUntilNext) + 1} days late`;
    }

    return {
      currentDay,
      nextPeriodDate,
      phase,
      phaseDescription,
      duration,
      adjustedCycleLength,
      ovulationDay,
      ovulationDate,
      fertileStartDay,
      fertileEndDay,
      fertileWindowStart,
      fertileWindowEnd,
      daysUntilNext,
      statusText,
    };
  }, [periodStart, periodEnd, cycleLength, realityDelayDays]);

  const toggleSymptom = (sym) => {
    setSelectedSymptoms((prev) =>
      prev.includes(sym) ? prev.filter((s) => s !== sym) : [...prev, sym]
    );
  };

  const handleSaveLog = () => {
    const entry = {
      id: Date.now(),
      date: new Date().toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }),
      summary: `Cycle Day ${cycleCalculations.currentDay} • Flow: ${flowLevel}`,
      details: selectedSymptoms.join(', ') || 'No symptoms reported',
    };
    const nextLogs = [entry, ...logs].slice(0, 200);
    setLogs(nextLogs);

    const username = localStorage.getItem('healthcare_user');
    if (username) {
      axios.put(
        `${API_BASE}/patients/profile/${encodeURIComponent(username)}`,
        { cycleLogs: nextLogs },
        getPatientAuthConfig()
      ).catch(() => {});
    }
  };

  if (!isEnabled) {
    return (
      <div className="wh-container">
        <div className="wh-card" style={{ textAlign: 'center', padding: '48px 24px' }}>
          <h2>Women&apos;s Health Module Is Currently Disabled</h2>
          <p className="wh-sub" style={{ maxWidth: '520px', margin: '12px auto 24px' }}>
            To protect your privacy and provide tailored healthcare, this module only appears
            when enabled in your Progressive Profile questionnaire.
          </p>
          <Link
            to="/questionnaire"
            className="wh-btn"
            style={{ textDecoration: 'none', display: 'inline-block' }}
          >
            Enable &amp; Personalize in Progressive Questionnaire
          </Link>
        </div>
      </div>
    );
  }
  const activeTrimester = pregWeek ? (pregWeek <= 12 ? 1 : pregWeek <= 26 ? 2 : 3) : null;
  const currMilestone = activeTrimester ? PREG_MILESTONES[activeTrimester] : null;

  return (
    <div className="wh-container">
      <header className="wh-banner">
        <div>
          <h1>Women&apos;s Health</h1>
          <p>
            Personalized reproductive, hormonal, and life-stage women&apos;s healthcare tailored to your journey.
          </p>
        </div>

        <div className="wh-stage-badge">
          <span>🌸 Care Focus: {lifeStage}</span>
          <Link to="/questionnaire">Adjust</Link>
        </div>
      </header>

      <nav className="wh-concerns-bar" aria-label="Women's Health Concerns">
        {CONCERNS.map((c) => {
          if (c.id === '01-cycle' && (isPregnant || isMenopause)) return null;

          return (
            <button
              key={c.id}
              type="button"
              className={`wh-concern-pill ${activeConcern === c.id ? 'active' : ''}`}
              onClick={() => setActiveConcern(c.id)}
            >
              <span>{c.num}</span> {c.title}
            </button>
          );
        })}
      </nav>

      {activeConcern === 'overview' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
          <div className="wh-grid">
            <section className="wh-card" style={{ display: 'flex', flexDirection: 'column', justifyContent: 'space-between' }}>
              <div>
                <h2>{isPregnant ? 'Pregnancy Overview' : isMenopause ? 'Menopause Overview' : 'Your Cycle Overview'}</h2>
                <p className="wh-sub">
                  {isPregnant
                    ? <><strong>Pregnancy care focus</strong> — Week {pregWeek}</>
                    : isMenopause
                    ? <><strong>Menopause care focus</strong> — current life-stage tracking</>
                    : <>Next Period in <strong>{(() => {
                        if (!periodStart) return '—';
                        const next = new Date(periodStart);
                        next.setDate(next.getDate() + cycleCalculations.adjustedCycleLength);
                        const days = Math.max(0, Math.ceil((next - referenceToday) / 86400000));
                        return `${days} day${days === 1 ? '' : 's'}`;
                      })()}</strong></>}
                </p>
              </div>

              <div
                style={{
                  background: 'linear-gradient(135deg, #FFF8F5 0%, #FAF0E8 100%)',
                  border: '1px solid #EADBCC',
                  borderRadius: '16px',
                  padding: '20px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  margin: '12px 0',
                }}
              >
                <div>
                  <div style={{ fontSize: '11.5px', textTransform: 'uppercase', color: '#8C6D53', fontWeight: 700 }}>
                    Predicted Cycle Window
                  </div>
                  <strong style={{ fontSize: '16px', color: '#231F1C' }}>
                    {isPregnant
                    ? (pregWeek ? `Week ${pregWeek} milestone` : 'Pregnancy week not logged')
                      : isMenopause
                      ? 'Menopause & symptom check-in'
                      : `${addDaysAndFormat(periodStart, cycleCalculations.adjustedCycleLength)} – ${addDaysAndFormat(periodStart, cycleCalculations.adjustedCycleLength + 3)}`}
                  </strong>
                  <div style={{ fontSize: '12px', color: '#736C65', marginTop: '2px' }}>
                    {isPregnant
                    ? (currMilestone ? `${currMilestone.name} • ${currMilestone.size}` : 'Add your current week to see a milestone.')
                      : isMenopause
                    ? (hotFlashIntensity ? `Hot flashes: ${hotFlashIntensity} • Night sweats: ${nightSweatsLogged === null ? 'Not logged' : nightSweatsLogged ? 'Logged' : 'Not logged'}` : 'No symptom status logged yet.')
                    : cycleCalculations.phase ? `Current Phase: ${cycleCalculations.phase} (Day ${cycleCalculations.currentDay})` : 'No cycle prediction until data is logged.'}
                  </div>
                </div>
                <div style={{ fontSize: '42px', lineHeight: 1 }}>🗓️</div>
              </div>

              <button
                type="button"
                className="wh-btn"
                style={{ alignSelf: 'flex-start' }}
                onClick={() => setActiveConcern('01-cycle')}
              >
                View Calendar →
              </button>
            </section>

            <section className="wh-card">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
                <h2 style={{ margin: 0 }}>
                  {isPregnant ? 'Pregnancy Care Trend' : isMenopause ? 'Menopause Health Trend' : 'Cycle Health Trend'}
                </h2>
                <div style={{ display: 'flex', gap: '12px', fontSize: '11px', fontWeight: 700, color: '#736C65' }}>
                  <span style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                    <span style={{ width: '8px', height: '8px', borderRadius: '50%', background: '#2D4C3B' }} />
                    Flow
                  </span>
                  <span style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                    <span style={{ width: '8px', height: '8px', borderRadius: '50%', background: '#e11d48' }} />
                    Pain
                  </span>
                </div>
              </div>
              <p className="wh-sub">
                {logs.length > 0
                  ? `${logs.length} saved log${logs.length === 1 ? '' : 's'} used for your latest trend.`
                  : 'No health logs saved yet. Use the cycle and symptom controls to add data.'}
              </p>

              {logs.length > 0 ? <svg viewBox="0 0 420 120" style={{ width: '100%', height: '120px', background: '#FAF8F5', borderRadius: '12px', border: '1px solid var(--border-color)' }}>
                <line x1="0" y1="30" x2="420" y2="30" stroke="#E5DCD3" strokeDasharray="3,3" />
                <line x1="0" y1="60" x2="420" y2="60" stroke="#E5DCD3" strokeDasharray="3,3" />
                <line x1="0" y1="90" x2="420" y2="90" stroke="#E5DCD3" strokeDasharray="3,3" />

                <path
                  d="M 20 85 Q 90 40, 160 55 T 280 45 T 390 60"
                  fill="none"
                  stroke="#2D4C3B"
                  strokeWidth="2.5"
                />
                <circle cx="20" cy="85" r="4" fill="#FFFFFF" stroke="#2D4C3B" strokeWidth="2" />
                <circle cx="90" cy="40" r="4" fill="#FFFFFF" stroke="#2D4C3B" strokeWidth="2" />
                <circle cx="160" cy="55" r="4" fill="#FFFFFF" stroke="#2D4C3B" strokeWidth="2" />
                <circle cx="280" cy="45" r="4" fill="#FFFFFF" stroke="#2D4C3B" strokeWidth="2" />
                <circle cx="390" cy="60" r="4" fill="#FFFFFF" stroke="#2D4C3B" strokeWidth="2" />
              </svg> : <div className="wh-empty-state">Your trend will appear after you save cycle or symptom logs.</div>}
              {logs.length > 0 && <div style={{ display: 'flex', justifyContent: 'space-between', padding: '6px 14px 0', fontSize: '11px', color: '#736C65', fontWeight: 600 }}>
                <span>Oct</span>
                <span>Nov</span>
                <span>Dec</span>
              </div>}
            </section>
          </div>

          <section className="wh-card" style={{ padding: '20px 24px' }}>
            <h3 style={{ margin: '0 0 14px', fontSize: '14.5px', color: '#231F1C' }}>Quick Actions</h3>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))', gap: '12px' }}>
              <button
                type="button"
                className="wh-chip"
                style={{ padding: '12px', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '4px' }}
                onClick={() => setActiveConcern('01-cycle')}
              >
                <span style={{ fontSize: '20px' }}>🩸</span>
                <strong>Log Period</strong>
              </button>
              <button
                type="button"
                className="wh-chip"
                style={{ padding: '12px', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '4px' }}
                onClick={() => setActiveConcern('01-cycle')}
              >
                <span style={{ fontSize: '20px' }}>🩺</span>
                <strong>Track Symptoms</strong>
              </button>
              <button
                type="button"
                className="wh-chip"
                style={{ padding: '12px', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '4px' }}
                onClick={() => setActiveConcern('02-hormonal')}
              >
                <span style={{ fontSize: '20px' }}>📊</span>
                <strong>View Insights</strong>
              </button>
              <button
                type="button"
                className="wh-chip"
                style={{ padding: '12px', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '4px' }}
                onClick={() => setActiveConcern('08-wellness')}
              >
                <span style={{ fontSize: '20px' }}>💡</span>
                <strong>Learn More</strong>
              </button>
            </div>
          </section>

          <div
            style={{
              background: '#FFFDF9',
              border: '1px solid #EADBCC',
              borderRadius: '14px',
              padding: '16px 20px',
              display: 'flex',
              alignItems: 'center',
              gap: '14px',
            }}
          >
            <div style={{ fontSize: '24px' }}>💡</div>
            <div>
              <strong style={{ fontSize: '13.5px', color: '#231F1C' }}>Health Insight</strong>
              <p style={{ margin: '2px 0 0', fontSize: '13px', color: '#736C65' }}>
                {isPregnant
                  ? (currMilestone ? `Your pregnancy profile is set to week ${pregWeek}. Use your clinician’s guidance alongside your own logs.` : 'Add your current pregnancy week to personalise this overview.')
                  : isMenopause
                  ? (hotFlashIntensity ? `Your ${hotFlashIntensity.toLowerCase()} hot-flash level and night-sweat status are reflected in your current overview.` : 'Log your symptoms to personalise this overview.')
                  : logs.length > 0
                  ? cycleCalculations.phase ? `Your latest log reports ${logs[0].details}. Cycle Day ${cycleCalculations.currentDay} is in the ${cycleCalculations.phase.toLowerCase()}.` : `Your latest log reports ${logs[0].details}. Add cycle dates to calculate a phase.`
                  : `No symptoms are logged yet. Log a period or symptoms to update this overview from your actual cycle data.`}
              </p>
            </div>
          </div>
        </div>
      )}

      {activeConcern === '01-cycle' && (
        <div className="wh-grid">
          <section className="wh-card">
            <h2>Cycle &amp; Period Intelligence</h2>
            <p className="wh-sub">
              Enter your exact period start and end dates. AURA automatically calculates your cycle phase,
              fertile window, and reality-adjusted next period date.
            </p>

            <div className="wh-date-box">
              <div className="wh-date-group">
                <label htmlFor="wh-start-date">Last Period Start Date</label>
                <input
                  id="wh-start-date"
                  type="date"
                  className="wh-date-input"
                  value={periodStart}
                  onChange={(e) => setPeriodStart(e.target.value)}
                />
              </div>

              <div className="wh-date-group">
                <label htmlFor="wh-end-date">Last Period End Date</label>
                <input
                  id="wh-end-date"
                  type="date"
                  className="wh-date-input"
                  value={periodEnd}
                  onChange={(e) => setPeriodEnd(e.target.value)}
                />
              </div>

              <div className="wh-date-group">
                <label htmlFor="wh-cycle-length-input">Average Cycle Length</label>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <input
                    id="wh-cycle-length-input"
                    type="number"
                    min={21}
                    max={45}
                    className="wh-date-input"
                    style={{ width: '80px', fontWeight: 700 }}
                    value={cycleLength || 28}
                    onChange={(e) => setCycleLength(e.target.value ? Number(e.target.value) : 28)}
                  />
                  <span style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>days</span>
                </div>
              </div>
            </div>

            <div className="wh-pred-grid">
              <div className="wh-pred-item">
                <span>Current Phase</span>
                <strong style={{ color: cycleCalculations.phase?.includes('Menstrual') ? '#e11d48' : cycleCalculations.phase?.includes('Ovulation') ? '#9333ea' : 'inherit' }}>
                  {cycleCalculations.phase || 'Select Start Date'}
                </strong>
                {cycleCalculations.phaseDescription && (
                  <small style={{ fontSize: '11px', color: 'var(--text-secondary)', display: 'block', marginTop: '4px' }}>
                    {cycleCalculations.phaseDescription}
                  </small>
                )}
              </div>
              <div className="wh-pred-item">
                <span>Cycle Day</span>
                <strong>{cycleCalculations.currentDay ? `Day ${cycleCalculations.currentDay} of ${cycleCalculations.adjustedCycleLength}` : '—'}</strong>
                {cycleCalculations.statusText && (
                  <small style={{ fontSize: '11px', color: 'var(--text-secondary)', display: 'block', marginTop: '4px' }}>
                    {cycleCalculations.statusText}
                  </small>
                )}
              </div>
              <div className="wh-pred-item">
                <span>Period Duration</span>
                <strong>{cycleCalculations.duration ? `${cycleCalculations.duration} days` : '5 days (default)'}</strong>
                <small style={{ fontSize: '11px', color: 'var(--text-secondary)', display: 'block', marginTop: '4px' }}>
                  {periodEnd ? 'Calculated from start & end' : 'Estimated default'}
                </small>
              </div>
              <div className="wh-pred-item">
                <span>Predicted Next Period</span>
                <strong>{cycleCalculations.nextPeriodDate || '—'}</strong>
                {cycleCalculations.daysUntilNext !== null && (
                  <small style={{ fontSize: '11px', color: 'var(--text-secondary)', display: 'block', marginTop: '4px' }}>
                    {cycleCalculations.daysUntilNext > 0 ? `In ~${cycleCalculations.daysUntilNext} days` : cycleCalculations.daysUntilNext === 0 ? 'Due today' : 'Overdue'}
                  </small>
                )}
              </div>
              {cycleCalculations.fertileWindowStart && (
                <>
                  <div className="wh-pred-item">
                    <span>Est. Fertile Window</span>
                    <strong>{cycleCalculations.fertileWindowStart} – {cycleCalculations.fertileWindowEnd}</strong>
                    <small style={{ fontSize: '11px', color: 'var(--text-secondary)', display: 'block', marginTop: '4px' }}>
                      Cycle Days {cycleCalculations.fertileStartDay}–{cycleCalculations.fertileEndDay}
                    </small>
                  </div>
                  <div className="wh-pred-item">
                    <span>Est. Ovulation Day</span>
                    <strong>{cycleCalculations.ovulationDate}</strong>
                    <small style={{ fontSize: '11px', color: 'var(--text-secondary)', display: 'block', marginTop: '4px' }}>
                      Cycle Day {cycleCalculations.ovulationDay}
                    </small>
                  </div>
                </>
              )}
            </div>

            <div className="wh-reality-panel">
              <div className="wh-reality-header">
                <h4>Reality-Adjusted Prediction Engine</h4>
                <span className="wh-reality-badge">
                  {realityDelayDays > 0 ? `+${realityDelayDays} Days Factored In` : 'Baseline Prediction'}
                </span>
              </div>
              <p style={{ fontSize: '12px', color: 'var(--text-secondary)', margin: '0 0 10px' }}>
                Medications, sudden intense exercise, and stress influence ovulation timing and period dates in reality.
              </p>

              <div className="wh-factor-row">
                <div>
                  <label style={{ fontSize: '11.5px', fontWeight: 600, display: 'block', marginBottom: '3px' }}>
                    Workout Intensity
                  </label>
                  <select
                    className="wh-factor-select"
                    value={workoutIntensity}
                    onChange={(e) => setWorkoutIntensity(e.target.value)}
                  >
                    <option value="">Not logged</option>
                    <option value="moderate">Moderate / Standard (0d)</option>
                    <option value="high">Heavy Lifting / HIIT (+2d)</option>
                    <option value="extreme">Endurance / Marathon (+5d)</option>
                  </select>
                </div>

                <div>
                  <label style={{ fontSize: '11.5px', fontWeight: 600, display: 'block', marginBottom: '3px' }}>
                    Medication / Contraceptive
                  </label>
                  <select
                    className="wh-factor-select"
                    value={medicationFactor}
                    onChange={(e) => setMedicationFactor(e.target.value)}
                  >
                    <option value="">Not logged</option>
                    <option value="none">None / Standard (0d)</option>
                    <option value="emergency_contraceptive">Emergency Pill / Plan B (+5d)</option>
                    <option value="thyroid_ssri">Thyroid / SSRI Factor (+2d)</option>
                    <option value="birth_control">Hormonal Pill (Withdrawal Bleed)</option>
                  </select>
                </div>

                <div>
                  <label style={{ fontSize: '11.5px', fontWeight: 600, display: 'block', marginBottom: '3px' }}>
                    Stress &amp; Travel
                  </label>
                  <select
                    className="wh-factor-select"
                    value={stressFactor}
                    onChange={(e) => setStressFactor(e.target.value)}
                  >
                    <option value="">Not logged</option>
                    <option value="low">Low / Normal (0d)</option>
                    <option value="high">High Acute Stress / Illness (+3d)</option>
                  </select>
                </div>
              </div>

              <div style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>
                Baseline Cycle Length:{' '}
                <input
                  type="number"
                  min={21}
                  max={45}
                  value={cycleLength}
                  onChange={(e) => setCycleLength(e.target.value ? Number(e.target.value) : '')}
                  style={{ width: '48px', padding: '2px 6px', borderRadius: '6px', border: '1px solid var(--border-color)' }}
                />{' '}
                days
              </div>
            </div>

            <div className="wh-hormone-canvas-card">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
                <strong style={{ fontSize: '13.5px', color: 'var(--text-primary)' }}>
                  Hormonal Fluctuation Curve (Estrogen, Progesterone, LH, FSH)
                </strong>
                <span style={{ fontSize: '12px', color: 'var(--accent-warm)', fontWeight: 700 }}>
                  {cycleCalculations.currentDay ? `Current: Day ${cycleCalculations.currentDay}` : 'Add cycle data to calculate'}
                </span>
              </div>

              <div className="wh-hormone-legend">
                <div className="wh-legend-item">
                  <span className="wh-legend-dot" style={{ background: '#e11d48' }} />
                  <span>Estrogen (Peaks Day 12)</span>
                </div>
                <div className="wh-legend-item">
                  <span className="wh-legend-dot" style={{ background: '#d97706' }} />
                  <span>Progesterone (Surges Luteal)</span>
                </div>
                <div className="wh-legend-item">
                  <span className="wh-legend-dot" style={{ background: '#9333ea' }} />
                  <span>LH (Ovulation Surge)</span>
                </div>
                <div className="wh-legend-item">
                  <span className="wh-legend-dot" style={{ background: '#0d9488' }} />
                  <span>FSH (Follicular Growth)</span>
                </div>
              </div>

              {cycleCalculations.currentDay ? <svg className="wh-chart-svg" viewBox="0 0 560 140">
                <line x1="0" y1="35" x2="560" y2="35" stroke="#E5DCD3" strokeDasharray="3,3" />
                <line x1="0" y1="70" x2="560" y2="70" stroke="#E5DCD3" strokeDasharray="3,3" />
                <line x1="0" y1="105" x2="560" y2="105" stroke="#E5DCD3" strokeDasharray="3,3" />

                <path
                  d="M 10 110 Q 140 100, 240 30 T 320 85 T 440 60 T 550 115"
                  fill="none"
                  stroke="#e11d48"
                  strokeWidth="2.5"
                />

                <path
                  d="M 10 120 L 260 120 Q 380 20, 440 35 T 550 120"
                  fill="none"
                  stroke="#d97706"
                  strokeWidth="2.5"
                />

                <path
                  d="M 10 115 L 240 115 Q 270 15, 290 115 L 550 115"
                  fill="none"
                  stroke="#9333ea"
                  strokeWidth="2"
                  strokeDasharray="4,2"
                />

                <path
                  d="M 10 90 Q 70 80, 140 110 L 250 110 Q 275 60, 300 110 L 550 100"
                  fill="none"
                  stroke="#0d9488"
                  strokeWidth="1.8"
                />

                {(() => {
                  const cycleSpan = cycleCalculations.adjustedCycleLength || 28;
                  const xPos = Math.min(545, Math.max(15, (cycleCalculations.currentDay / cycleSpan) * 540));
                  return (
                    <g>
                      <line x1={xPos} y1="0" x2={xPos} y2="140" stroke="var(--text-primary)" strokeWidth="2" />
                      <circle cx={xPos} cy="70" r="5" fill="var(--accent-warm)" />
                      <text x={xPos + 6} y="20" fill="var(--text-primary)" fontSize="11" fontWeight="700">
                        Day {cycleCalculations.currentDay}
                      </text>
                    </g>
                  );
                })()}
              </svg> : <div className="wh-empty-state">This educational cycle illustration is available after you add a period start date and cycle length.</div>}
            </div>
          </section>

          <section className="wh-card">
            <h2>Symptom &amp; Flow Logger</h2>
            <p className="wh-sub">
              Log daily flow intensity, mood shifts, and physical symptoms to refine your prediction model.
            </p>

            <div style={{ marginBottom: '14px' }}>
              <label style={{ fontSize: '13px', fontWeight: 600, color: 'var(--text-primary)', marginRight: '10px' }}>
                Flow Intensity:
              </label>
              {['None', 'Light', 'Medium', 'Heavy'].map((lvl) => (
                <button
                  key={lvl}
                  type="button"
                  className={`wh-chip ${flowLevel === lvl ? 'active' : ''}`}
                  style={{ marginRight: '6px' }}
                  onClick={() => setFlowLevel(lvl)}
                >
                  {lvl}
                </button>
              ))}
            </div>

            <div className="wh-chip-group">
              {CYCLE_SYMPTOMS.map((sym) => (
                <button
                  key={sym}
                  type="button"
                  className={`wh-chip ${selectedSymptoms.includes(sym) ? 'active' : ''}`}
                  onClick={() => toggleSymptom(sym)}
                >
                  {sym}
                </button>
              ))}
            </div>

            <button type="button" className="wh-btn" onClick={handleSaveLog}>
              Save Today&apos;s Cycle Log
            </button>

            {logs.length === 0 ? (
              <div className="wh-empty-state">
                No cycle logs recorded yet. Choose your flow and symptoms above to log today&apos;s entry.
              </div>
            ) : (
              <div style={{ marginTop: '18px' }}>
                {logs.map((log) => (
                  <div key={log.id} className="wh-log-entry">
                    <div>
                      <strong>{log.date}</strong>
                      <div style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>
                        {log.summary} — {log.details}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}

      {activeConcern === '05-pregnancy' && (
        <div className="wh-grid">
          <section className="wh-card">
            <h2>Pregnancy Care &amp; Fetal Milestone</h2>
            <p className="wh-sub">
              Trimester pacing, fetal developmental anatomy, and prenatal clinical checkpoints.
            </p>

            <div className="wh-preg-milestone">
              <div className="wh-preg-fruit">{currMilestone?.fruit || '—'}</div>
              <div className="wh-preg-info">
                <h3>{pregWeek ? `Week ${pregWeek}` : 'Pregnancy week not logged'}</h3>
                <p>{currMilestone ? `${currMilestone.size} — ${currMilestone.desc}` : 'Add your current pregnancy week when you are ready. No clinical milestone is prefilled.'}</p>
              </div>
            </div>

            <div style={{ marginBottom: '18px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12.5px', fontWeight: 600 }}>
                <span>Trimester 1 (Weeks 1-12)</span>
                <span>Trimester 2 (Weeks 13-26)</span>
                <span>Trimester 3 (Weeks 27-40)</span>
              </div>
              <div className="wh-progress-bar-bg">
                <div
                  className="wh-progress-bar-fill"
                  style={{ width: `${pregWeek ? Math.min(100, Math.round((pregWeek / 40) * 100)) : 0}%` }}
                />
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: '6px', fontSize: '12px', color: 'var(--text-secondary)' }}>
                <span>{activeTrimester ? `Currently in Trimester ${activeTrimester}` : 'Trimester not set'}</span>
                <label>
                  Adjust Week:{' '}
                  <input
                    type="number"
                    min={1}
                    max={42}
                    value={pregWeek}
                    onChange={(e) => setPregWeek(e.target.value ? Number(e.target.value) : '')}
                    style={{ width: '48px', padding: '2px 6px', borderRadius: '6px', border: '1px solid var(--border-color)' }}
                  />
                </label>
              </div>
            </div>

            <div className="wh-pred-grid">
              <div className="wh-pred-item">
                <span>Daily Prenatal Vitamin</span>
                <strong style={{ color: prenatalVitaminsTaken === true ? '#15803d' : '#d97706' }}>
                  {prenatalVitaminsTaken === null ? 'Not logged' : prenatalVitaminsTaken ? 'Taken' : 'Pending'}
                </strong>
              </div>
            </div>

            <button
              type="button"
              className="wh-btn"
              onClick={() => setPrenatalVitaminsTaken((prev) => !prev)}
            >
              {prenatalVitaminsTaken === true ? 'Mark Vitamin as Pending' : 'Log Daily Prenatal Vitamin'}
            </button>
          </section>

          <section className="wh-card">
            <h2>Clinician care checklist</h2>
            <p className="wh-sub">Update each care item your clinician has added.</p>
            {clinicianPlans.some((plan) => plan.checklist?.length) ? clinicianPlans.map((plan) => plan.checklist?.length ? (
              <div className="wh-log-entry" key={plan.appointmentId}>
                <strong>{plan.doctorName || 'Your clinician'}</strong>
                {plan.checklist.map((item, index) => (
                  <div key={item.id || index} className="wh-pred-item" style={{ marginTop: '8px' }}>
                    <span>{item.label}</span>
                    <select className="wh-factor-select" value={item.status || 'pending'} onChange={(event) => updateClinicianChecklistStatus(plan.appointmentId, item.id, event.target.value)}>
                      <option value="pending">Pending</option>
                      <option value="in-progress">In progress</option>
                      <option value="done">Done</option>
                    </select>
                  </div>
                ))}
              </div>
            ) : null) : <p className="wh-sub">Your clinician has not added any care items yet.</p>}
          </section>
        </div>
      )}

      {activeConcern === '07-menopause' && (
        <div className="wh-grid">
          <section className="wh-card">
            <h2>Perimenopause &amp; Menopause Care</h2>
            <p className="wh-sub">
              Vasomotor symptom logging, sleep tracking, hormonal transition monitoring, and bone density support.
            </p>

            <div style={{ marginBottom: '18px' }}>
              <label style={{ fontSize: '13px', fontWeight: 600, display: 'block', marginBottom: '8px' }}>
                Hot Flash &amp; Night Sweat Intensity Today:
              </label>
              {['None', 'Mild', 'Moderate', 'Severe'].map((lvl) => (
                <button
                  key={lvl}
                  type="button"
                  className={`wh-chip ${hotFlashIntensity === lvl ? 'active' : ''}`}
                  style={{ marginRight: '6px' }}
                  onClick={() => setHotFlashIntensity(lvl)}
                >
                  {lvl}
                </button>
              ))}
            </div>

            <div style={{ marginBottom: '18px' }}>
              <label style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer', fontSize: '13px' }}>
                <input
                  type="checkbox"
                  checked={nightSweatsLogged}
                  onChange={(e) => setNightSweatsLogged(e.target.checked)}
                />
                <span>Experienced sleep-disrupting night sweats last night</span>
              </label>
            </div>

            <div className="wh-pred-grid">
              <div className="wh-pred-item">
                <span>Bone Health</span>
                <strong>Not logged</strong>
              </div>
              <div className="wh-pred-item">
                <span>DXA Bone Density Scan</span>
                <strong>Not logged</strong>
              </div>
              <div className="wh-pred-item">
                <span>HRT / Lifestyle Therapy</span>
                <strong>Consult Specialist</strong>
              </div>
            </div>

            <button
              type="button"
              className="wh-btn"
              onClick={() => alert(`Logged hot flash status: ${hotFlashIntensity}`)}
            >
              Save Menopause Daily Entry
            </button>
          </section>

          <section className="wh-card">
            <h2>Preventive Longevity Checkpoints</h2>
            <p className="wh-sub">Key clinical milestones for healthy hormonal transitions.</p>
            <div className="wh-log-entry">
              <div>
                <strong>Bone Mineral Density (DXA) Screening</strong>
                <div style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>Tracks osteopenia &amp; osteoporosis risk</div>
              </div>
              <span style={{ fontSize: '12px', color: 'var(--accent-warm)', fontWeight: 700 }}>Recommended</span>
            </div>
            <div className="wh-log-entry">
              <div>
                <strong>Lipid &amp; Cardiovascular Screening</strong>
                <div style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>Estrogen shifts alter LDL/HDL balance</div>
              </div>
              <span style={{ fontSize: '12px', color: 'var(--text-secondary)', fontWeight: 700 }}>Not logged</span>
            </div>
          </section>
        </div>
      )}

      {activeConcern === '02-hormonal' && (
        <div className="wh-card">
          <h2>Hormonal Health, Thyroid &amp; PCOS Support</h2>
          <p className="wh-sub">
            Track hormonal symptoms, metabolic and insulin sensitivity markers, and thyroid energy regulation.
          </p>
          <div className="wh-pred-grid">
            <div className="wh-pred-item">
              <span>PCOS Indicators</span>
              <strong>Insulin &amp; Androgens</strong>
            </div>
            <div className="wh-pred-item">
              <span>Thyroid Telemetry</span>
              <strong>TSH &amp; Resting Basal Temp</strong>
            </div>
            <div className="wh-pred-item">
              <span>Hormonal Acne / Shifts</span>
              <strong>Luteal Phase Focus</strong>
            </div>
          </div>
          <p style={{ fontSize: '13px', color: 'var(--text-secondary)' }}>
            Discuss personalized inositol and micronutrient therapy with an AURA clinical endocrinologist or OB/GYN in the Meet a Doctor portal.
          </p>
        </div>
      )}

      {activeConcern === '03-gynecology' && (
        <div className="wh-card">
          <h2>Gynecological Conditions &amp; Pain Mapping</h2>
          <p className="wh-sub">
            Specialized tracking for Endometriosis, Uterine Fibroids, Adenomyosis, and PMDD.
          </p>
          <div className="wh-pred-grid">
            <div className="wh-pred-item">
              <span>Pelvic Pain Severity</span>
              <strong>1 – 10 Pain Scale</strong>
            </div>
            <div className="wh-pred-item">
              <span>PMDD Mood Journal</span>
              <strong>Dysphoric Phase Tracker</strong>
            </div>
            <div className="wh-pred-item">
              <span>Clinical Export</span>
              <strong>Ready for Doctor Review</strong>
            </div>
          </div>
        </div>
      )}

      {activeConcern === '04-fertility' && (
        <div className="wh-card">
          <h2>Fertility Awareness &amp; Conception Tracking</h2>
          <p className="wh-sub">
            Track ovulation LH test strips, Basal Body Temperature (BBT) shifts, and fertile windows.
          </p>
          <div className="wh-pred-grid">
            <div className="wh-pred-item">
              <span>LH Surge Test</span>
              <strong>Peak Surge Logging</strong>
            </div>
            <div className="wh-pred-item">
              <span>Basal Body Temp (BBT)</span>
              <strong>Biphasic Thermal Shift</strong>
            </div>
            <div className="wh-pred-item">
              <span>Fertile Days</span>
              <strong>5 Days Pre-Ovulation</strong>
            </div>
          </div>
        </div>
      )}

      {activeConcern === '06-postpartum' && (
        <div className="wh-card">
          <h2>Postpartum Recovery &amp; Maternal Mental Health</h2>
          <p className="wh-sub">
            Physical healing, pelvic floor rehab, lactation tracking, and postpartum depression self-checks.
          </p>
          <div className="wh-pred-grid">
            <div className="wh-pred-item">
              <span>Pelvic Floor Pacing</span>
              <strong>Core Restorative Flow</strong>
            </div>
            <div className="wh-pred-item">
              <span>Lactation &amp; Feeding</span>
              <strong>Hydration &amp; Pumping Diary</strong>
            </div>
            <div className="wh-pred-item">
              <span>Mental Wellbeing (EPDS)</span>
              <strong>Gentle Self-Reflection</strong>
            </div>
          </div>
        </div>
      )}

      {activeConcern === '08-wellness' && (
        <div className="wh-card">
          <h2>General Women&apos;s Preventive Wellness</h2>
          <p className="wh-sub">
            Preventive screenings, breast self-awareness, and iron-rich nutritional planning.
          </p>
          <div className="wh-pred-grid">
            <div className="wh-pred-item">
              <span>Cervical Screening</span>
              <strong>Pap Smear / HPV Test</strong>
            </div>
            <div className="wh-pred-item">
              <span>Mammogram</span>
              <strong>Not logged</strong>
            </div>
            <div className="wh-pred-item">
              <span>Iron Nutrition</span>
              <strong>Ferritin Support</strong>
            </div>
          </div>
        </div>
      )}

      {activeConcern === '09-records' && (
        <div className="wh-card">
          <h2>Women&apos;s Medical Records Vault</h2>
          <p className="wh-sub">
            Store and organize your private lab reports, ultrasound summaries, and prescriptions.
          </p>
          <div className="wh-empty-state">
            Your personal medical-records vault is available for PDF blood tests, scans, prescriptions, and other health documents.
          </div>
          <div style={{ marginTop: '16px' }}>
            <Link to="/medical-records" className="wh-btn" style={{ textDecoration: 'none', display: 'inline-block' }}>
              Open Medical Records
            </Link>
          </div>
        </div>
      )}
    </div>
  );
}

export default WomensHealth;
