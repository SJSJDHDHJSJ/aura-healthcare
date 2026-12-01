import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import axios from 'axios';
import { io } from 'socket.io-client';
import { API_BASE } from '../config/api';
import {
  FiActivity,
  FiAlertCircle,
  FiArrowLeft,
  FiArrowRight,
  FiBarChart2,
  FiCalendar,
  FiCheck,
  FiCheckCircle,
  FiChevronRight,
  FiChevronUp,
  FiClock,
  FiCoffee,
  FiDownload,
  FiDroplet,
  FiEdit3,
  FiFileText,
  FiFolder,
  FiHeart,
  FiInfo,
  FiMail,
  FiMessageSquare,
  FiMoon,
  FiPlus,
  FiRefreshCw,
  FiRotateCw,
  FiSave,
  FiSend,
  FiShield,
  FiStar,
  FiSun,
  FiTag,
  FiTarget,
  FiTrendingUp,
  FiUser,
  FiUsers,
  FiVideo,
  FiX,
} from 'react-icons/fi';
import { RiLeafLine } from 'react-icons/ri';
import VideoConsultation from './VideoConsultation';
import ContactAdminPanel from './ContactAdminPanel';
import { formatDateKeyLabel, getLocalDateKey } from '../utils/localDate.js';
import { downloadPatientSummaryPdf } from '../utils/patientSummaryPdf.js';
import './DoctorPortal.css';

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const ACTIVE_APPOINTMENT_STATUSES = ['Scheduled', 'Pending', 'Ongoing'];

function getAppointmentStatusLabel(status) {
  return status === 'Completed' ? 'Done' : status;
}

function getDetectedTimeZone() {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
}

function formatLocalDateTime(value) {
  if (!value) return 'Time not set';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Time not set';
  const timeZone = getDetectedTimeZone();
  try {
    return `${new Intl.DateTimeFormat([], {
      weekday: 'long',
      year: 'numeric',
      month: 'long',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
      timeZoneName: 'short',
    }).format(date)} (${timeZone})`;
  } catch {
    return date.toLocaleString();
  }
}

function formatShortDateTime(value) {
  if (!value) return 'Time pending';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Time pending';
  try {
    const dayStr = new Intl.DateTimeFormat(undefined, {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    }).format(date);
    const timeStr = new Intl.DateTimeFormat(undefined, {
      hour: 'numeric',
      minute: '2-digit',
    }).format(date);
    return `${dayStr} • ${timeStr}`;
  } catch {
    return date.toLocaleString();
  }
}

function formatShortDate(value) {
  if (!value) return 'Date pending';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Date pending';
  try {
    return new Intl.DateTimeFormat(undefined, {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    }).format(date);
  } catch {
    return date.toLocaleDateString();
  }
}

function parsePatientMedications(patientConsultations) {
  const seen = new Set();
  const items = [];
  for (const consult of patientConsultations) {
    const raw = String(consult?.prescription || '').trim();
    if (!raw) continue;
    const parts = raw
      .split(/\r?\n|\s*\+\s*|;|•/)
      .map((part) => part.trim())
      .filter(Boolean);
    for (const part of parts) {
      const key = part.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      const splitMatch = part.match(/^(.+?)\s(?:—|–|-|:)\s(.+)$/);
      items.push({
        id: `${consult._id}-${items.length}`,
        name: splitMatch ? splitMatch[1].trim() : part,
        subtitle: splitMatch
          ? splitMatch[2].trim()
          : `Prescribed ${formatShortDate(consult.completedAt || consult.scheduledStart || consult.createdAt)}`,
      });
    }
  }
  return items;
}

function buildTrendSparkline(dailyHistory) {
  const ordered = [...dailyHistory].reverse();
  if (ordered.length === 0) {
    return {
      points: [],
      linePath: 'M 14 48 C 90 46, 190 48, 266 44',
      areaPath: 'M 14 48 C 90 46, 190 48, 266 44 L 266 72 L 14 72 Z',
      metricLabel: 'No daily trend logged yet',
    };
  }
  const hasCalories = ordered.some((day) => Number(day.calories || 0) > 0);
  const hasSteps = ordered.some((day) => Number(day.steps || 0) > 0);
  const hasSleep = ordered.some((day) => Number(day.sleepHours || 0) > 0);
  const metricKey = hasCalories
    ? 'calories'
    : hasSteps
      ? 'steps'
      : hasSleep
        ? 'sleepHours'
        : 'hydrationCups';
  const metricLabel = hasCalories
    ? 'Daily calorie trend'
    : hasSteps
      ? 'Daily steps trend'
      : hasSleep
        ? 'Daily sleep trend'
        : 'Daily hydration trend';
  const values = ordered.map((day) => Number(day[metricKey] || 0));
  const minVal = Math.min(...values);
  const maxVal = Math.max(...values);
  const span = Math.max(1, maxVal - minVal);
  const points = values.map((val, idx) => {
    const x = values.length === 1 ? 140 : 16 + (idx / (values.length - 1)) * 248;
    const y = values.length === 1 ? 38 : 54 - ((val - minVal) / span) * 34;
    return {
      x: Number(x.toFixed(1)),
      y: Number(y.toFixed(1)),
      date: ordered[idx].date || '',
      value: val,
    };
  });
  if (points.length === 1) {
    const p = points[0];
    return {
      points,
      linePath: `M 16 ${p.y} L 264 ${p.y}`,
      areaPath: `M 16 ${p.y} L 264 ${p.y} L 264 72 L 16 72 Z`,
      metricLabel,
    };
  }
  let linePath = `M ${points[0].x} ${points[0].y}`;
  for (let i = 1; i < points.length; i += 1) {
    const prev = points[i - 1];
    const curr = points[i];
    const cpX = Number(((prev.x + curr.x) / 2).toFixed(1));
    linePath += ` C ${cpX} ${prev.y}, ${cpX} ${curr.y}, ${curr.x} ${curr.y}`;
  }
  const first = points[0];
  const last = points[points.length - 1];
  const areaPath = `${linePath} L ${last.x} 72 L ${first.x} 72 Z`;
  return { points, linePath, areaPath, metricLabel };
}

function formatRelativeTime(value, nowMs) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const diffMin = Math.max(0, Math.floor((nowMs - date.getTime()) / 60000));
  if (diffMin < 1) return 'Just now';
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHours = Math.floor(diffMin / 60);
  if (diffHours < 24) return `${diffHours}h ago`;
  const diffDays = Math.floor(diffHours / 24);
  if (diffDays < 7) return `${diffDays}d ago`;
  return date.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
}

function formatAppointmentTime(appointment) {
  if (!appointment) return 'Time not set';
  if (appointment.status === 'Completed') {
    return appointment.completedAt
      ? formatLocalDateTime(appointment.completedAt)
      : 'Time not recorded';
  }
  if (appointment.status === 'Cancelled') {
    return appointment.cancelledAt
      ? `Cancelled on ${formatLocalDateTime(appointment.cancelledAt)}`
      : 'Cancellation time not recorded';
  }
  if (!appointment.scheduledStart) return 'Time not set — choose an available time';
  return formatLocalDateTime(appointment.scheduledStart);
}

function getAppointmentReminder(appointment, now = Date.now()) {
  if (!['Scheduled', 'Pending'].includes(appointment?.status) || !appointment?.scheduledStart) return '';
  const startTime = new Date(appointment.scheduledStart).getTime();
  if (Number.isNaN(startTime)) return '';
  const minutesUntil = Math.floor((startTime - now) / 60000);
  if (minutesUntil < 0 || minutesUntil > 24 * 60) return '';
  if (minutesUntil === 0) return '🔴 Starting now!';
  if (minutesUntil <= 5) return `🔴 Starts in ${minutesUntil} minute${minutesUntil === 1 ? '' : 's'}!`;
  if (minutesUntil <= 60) return `🟡 Starts in ${minutesUntil} minutes`;
  const hoursUntil = Math.floor(minutesUntil / 60);
  const minsLeft = minutesUntil % 60;
  return `🕐 Starts in ${hoursUntil}h ${minsLeft > 0 ? `${minsLeft}m` : ''}`.trim();
}

function getDoctorAuthConfig() {
  const token = localStorage.getItem('aura_doctor_access_token');
  return { headers: token ? { Authorization: `Bearer ${token}` } : {} };
}

function useLiveNow(intervalMs = 30000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), intervalMs);
    return () => window.clearInterval(timer);
  }, [intervalMs]);
  return now;
}

function getActiveSection(pathname) {
  if (pathname.startsWith('/doctor-portal/patients')) return 'patients';
  if (pathname.startsWith('/doctor-portal/appointments')) return 'appointments';
  if (pathname.startsWith('/doctor-portal/messages')) return 'messages';
  if (pathname.startsWith('/doctor-portal/reports')) return 'reports';
  return 'dashboard';
}

function DoctorPortal() {
  const location = useLocation();
  const navigate = useNavigate();
  const activeSection = getActiveSection(location.pathname);

  const doctorUsername = localStorage.getItem('healthcare_user') || '';
  const now = useLiveNow();
  const minDateTimeLocal = useMemo(() => {
    const d = new Date(now);
    return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
  }, [now]);

  const [doctorProfile, setDoctorProfile] = useState(null);
  const [doctorFeedbacks, setDoctorFeedbacks] = useState([]);
  const [ratingSummary, setRatingSummary] = useState({ averageRating: 0, ratingCount: 0 });
  const [adminMessages, setAdminMessages] = useState([]);
  const [quickMessage, setQuickMessage] = useState('');
  const [quickSending, setQuickSending] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');

  const [consultations, setConsultations] = useState([]);
  const [selectedId, setSelectedId] = useState(null);
  const selectedIdRef = useRef(null);
  const [prescription, setPrescription] = useState('');
  const [clinicalNote, setClinicalNote] = useState('');
  const [patientAlias, setPatientAlias] = useState('');
  const [womensHealthPlan, setWomensHealthPlan] = useState({
    assessment: '', carePlan: '', followUpDate: '', screeningNotes: '', checklist: [],
  });
  const [womensHealthPlanSaving, setWomensHealthPlanSaving] = useState(false);
  const [saving, setSaving] = useState(false);
  const [issuedNotice, setIssuedNotice] = useState('');
  const [loadError, setLoadError] = useState('');
  const [requiresLogin, setRequiresLogin] = useState(false);
  const [loading, setLoading] = useState(true);
  const [activeVideoCall, setActiveVideoCall] = useState(null);
  const [availability, setAvailability] = useState({
    timeZone: getDetectedTimeZone(),
    slotDurationMinutes: 30,
    weeklyAvailability: [],
  });
  const [availabilityNotice, setAvailabilityNotice] = useState('');
  const [availabilitySaving, setAvailabilitySaving] = useState(false);
  const [showFullAvailabilityDetails, setShowFullAvailabilityDetails] = useState(false);
  const [editingAppointmentTime, setEditingAppointmentTime] = useState(false);
  const [rescheduleStart, setRescheduleStart] = useState('');
  const [rescheduleNotice, setRescheduleNotice] = useState('');
  const [archiveSaving, setArchiveSaving] = useState(false);
  const [deleteSaving, setDeleteSaving] = useState(false);
  const [showNewAppointmentForm, setShowNewAppointmentForm] = useState(false);
  const [newAppointmentPatient, setNewAppointmentPatient] = useState('');
  const [newAppointmentStart, setNewAppointmentStart] = useState('');
  const [newAppointmentReason, setNewAppointmentReason] = useState('');
  const [newAppointmentSaving, setNewAppointmentSaving] = useState(false);
  const [newAppointmentNotice, setNewAppointmentNotice] = useState('');
  const [liveUpdateNotice, setLiveUpdateNotice] = useState('');
  const [nextStatus, setNextStatus] = useState('');
  const [statusSaving, setStatusSaving] = useState(false);
  const [statusNotice, setStatusNotice] = useState('');
  const [isPatientDetailOpen, setIsPatientDetailOpen] = useState(true);
  const [patientDetailTab, setPatientDetailTab] = useState('health');
  const [showNicknameEditor, setShowNicknameEditor] = useState(false);
  const [selectedWellnessDate, setSelectedWellnessDate] = useState('');
  const todayKey = useMemo(() => getLocalDateKey(new Date(now)), [now]);

  const fetchConsultations = useCallback(async ({ quiet = false } = {}) => {
    if (!doctorUsername) {
      if (!quiet) setLoading(false);
      return;
    }
    if (!quiet) setLoading(true);
    setLoadError('');
    setRequiresLogin(false);
    try {
      const auth = getDoctorAuthConfig();
      const [res, msgRes] = await Promise.all([
        axios.get(
          `${API_BASE}/doctors/${encodeURIComponent(doctorUsername)}/consultations?date=${encodeURIComponent(todayKey)}`,
          auth
        ),
        axios.get(`${API_BASE}/engagement/messages/my`, auth).catch(() => ({ data: { messages: [] } })),
      ]);
      setDoctorProfile(res.data?.doctor || null);
      setDoctorFeedbacks(res.data?.feedbacks || []);
      setRatingSummary(
        res.data?.ratingSummary || {
          averageRating: Number(res.data?.doctor?.averageRating || 0),
          ratingCount: Number(res.data?.doctor?.ratingCount || 0),
        }
      );
      setAdminMessages(msgRes.data?.messages || []);
      const list = res.data?.consultations || [];
      setConsultations(list);
      if (!list.some((item) => item._id === selectedIdRef.current)) {
        const nextConsultation = list.find((item) => item.status !== 'Cancelled') || list[0];
        selectedIdRef.current = nextConsultation?._id || null;
        setSelectedId(nextConsultation?._id || null);
        setPrescription(nextConsultation?.prescription || '');
        setClinicalNote(nextConsultation?.clinicalNote || '');
        setPatientAlias(nextConsultation?.patientAlias || '');
        setWomensHealthPlan(nextConsultation?.womensHealthPlan || {
          assessment: '', carePlan: '', followUpDate: '', screeningNotes: '', checklist: [],
        });
      }
    } catch (error) {
      setRequiresLogin(error.response?.status === 401);
      setLoadError(
        error.response?.data?.error || 'Could not load consultations. Please sign in again.'
      );
    } finally {
      if (!quiet) setLoading(false);
    }
  }, [doctorUsername, todayKey]);

  const fetchAvailability = useCallback(async () => {
    if (!doctorUsername) return;
    try {
      const response = await axios.get(
        `${API_BASE}/doctors/${encodeURIComponent(doctorUsername)}/availability`,
        getDoctorAuthConfig()
      );
      const currentAvailability = response.data?.availability || {};
      const detectedAvailability = {
        ...currentAvailability,
        timeZone: getDetectedTimeZone(),
        slotDurationMinutes: currentAvailability.slotDurationMinutes || 30,
        weeklyAvailability: currentAvailability.weeklyAvailability || [],
      };
      setAvailability(detectedAvailability);

      if (currentAvailability.timeZone !== detectedAvailability.timeZone) {
        const syncResponse = await axios.put(
          `${API_BASE}/doctors/${encodeURIComponent(doctorUsername)}/availability`,
          detectedAvailability,
          getDoctorAuthConfig()
        );
        setAvailability(syncResponse.data?.availability || detectedAvailability);
      }
    } catch (error) {
      setAvailabilityNotice(
        error.response?.data?.error || 'Could not load your appointment availability.'
      );
    }
  }, [doctorUsername]);

  useEffect(() => {
    let active = true;
    const timer = window.setTimeout(() => {
      if (!active) return;
      void fetchConsultations();
      void fetchAvailability();
    }, 0);
    const refreshTimer = window.setInterval(
      () => void fetchConsultations({ quiet: true }),
      60 * 1000
    );
    return () => {
      active = false;
      window.clearTimeout(timer);
      window.clearInterval(refreshTimer);
    };
  }, [fetchConsultations, fetchAvailability]);

  useEffect(() => {
    const handleSearch = (event) => {
      setSearchQuery(String(event.detail?.query || ''));
    };
    const handleMessagesSync = () => {
      axios
        .get(`${API_BASE}/engagement/messages/my`, getDoctorAuthConfig())
        .then((res) => setAdminMessages(res.data?.messages || []))
        .catch(() => {});
    };
    window.addEventListener('aura-doctor-search', handleSearch);
    window.addEventListener('aura-doctor-messages-updated', handleMessagesSync);
    return () => {
      window.removeEventListener('aura-doctor-search', handleSearch);
      window.removeEventListener('aura-doctor-messages-updated', handleMessagesSync);
    };
  }, []);

  useEffect(() => {
    const token = localStorage.getItem('aura_doctor_access_token');
    if (!doctorUsername || !token) return undefined;

    const socket = io(`${API_BASE}/appointment-updates`, { auth: { token } });
    socket.on('connect', () => setLiveUpdateNotice(''));
    socket.on('connect_error', () =>
      setLiveUpdateNotice('Live updates are unavailable; appointments will refresh automatically.')
    );
    socket.on('appointment-updated', () => void fetchConsultations({ quiet: true }));
    return () => socket.disconnect();
  }, [doctorUsername, fetchConsultations]);

  const handleQuickSendMessage = async (event) => {
    event.preventDefault();
    const trimmed = quickMessage.trim();
    if (!trimmed || quickSending) return;
    setQuickSending(true);
    try {
      const response = await axios.post(
        `${API_BASE}/engagement/messages/my`,
        { subject: '', body: trimmed },
        getDoctorAuthConfig()
      );
      if (response.data?.message) {
        setAdminMessages((prev) => [...prev, response.data.message]);
        window.dispatchEvent(new Event('aura-doctor-messages-updated'));
      }
      setQuickMessage('');
    } catch {
      setIssuedNotice('Could not send message to administrator.');
    } finally {
      setQuickSending(false);
    }
  };

  const saveAvailability = async (event) => {
    event.preventDefault();
    setAvailabilitySaving(true);
    setAvailabilityNotice('');
    try {
      const detectedAvailability = {
        ...availability,
        timeZone: getDetectedTimeZone(),
      };
      const response = await axios.put(
        `${API_BASE}/doctors/${encodeURIComponent(doctorUsername)}/availability`,
        detectedAvailability,
        getDoctorAuthConfig()
      );
      setAvailability(response.data.availability);
      setAvailabilityNotice(
        `Your availability is saved using ${detectedAvailability.timeZone} (detected automatically).`
      );
    } catch (error) {
      setAvailabilityNotice(
        error.response?.data?.error || 'Could not save your availability.'
      );
    } finally {
      setAvailabilitySaving(false);
    }
  };

  const toggleAvailabilityDay = (day) => {
    setAvailability((current) => {
      const exists = current.weeklyAvailability.some((window) => window.day === day);
      return {
        ...current,
        weeklyAvailability: exists
          ? current.weeklyAvailability.filter((window) => window.day !== day)
          : [...current.weeklyAvailability, { day, start: '09:00', end: '17:00' }]
              .sort((first, second) => first.day - second.day),
      };
    });
  };

  const updateAvailabilityWindow = (day, index, key, value) => {
    setAvailability((current) => ({
      ...current,
      weeklyAvailability: current.weeklyAvailability.map((window) => {
        if (window.day !== day) return window;
        const dayWindows = current.weeklyAvailability.filter((item) => item.day === day);
        const target = dayWindows[index];
        return window === target ? { ...window, [key]: value } : window;
      }),
    }));
  };

  const addAvailabilityWindow = (day) => {
    setAvailability((current) => {
      const dayWindows = current.weeklyAvailability.filter((window) => window.day === day);
      if (dayWindows.length >= 3) return current;
      const lastEnd = dayWindows
        .map((window) => window.end)
        .sort()
        .pop() || '09:00';
      const startMinutes = Number(lastEnd.slice(0, 2)) * 60 + Number(lastEnd.slice(3, 5));
      const start = `${String(Math.floor(startMinutes / 60)).padStart(2, '0')}:${String(startMinutes % 60).padStart(2, '0')}`;
      const endMinutes = Math.min(startMinutes + 4 * 60, 23 * 60 + 59);
      const end = `${String(Math.floor(endMinutes / 60)).padStart(2, '0')}:${String(endMinutes % 60).padStart(2, '0')}`;
      if (start >= end) return current;
      return {
        ...current,
        weeklyAvailability: [
          ...current.weeklyAvailability,
          { day, start, end },
        ].sort((first, second) =>
          first.day - second.day || first.start.localeCompare(second.start)
        ),
      };
    });
  };

  const removeAvailabilityWindow = (day, index) => {
    setAvailability((current) => {
      const dayWindows = current.weeklyAvailability.filter((window) => window.day === day);
      const target = dayWindows[index];
      return {
        ...current,
        weeklyAvailability: current.weeklyAvailability.filter((window) => window !== target),
      };
    });
  };

  const selectedConsultation =
    consultations.find((c) => c._id === selectedId) || consultations[0] || null;

  const knownPatients = useMemo(() => {
    const map = new Map();
    for (const item of consultations) {
      const existing = map.get(item.patientUsername);
      if (!existing) {
        map.set(item.patientUsername, {
          username: item.patientUsername,
          displayName: item.patientAlias || item.patientDetails?.displayName || item.patientUsername,
          label: item.patientAlias
            ? `${item.patientAlias} (@${item.patientUsername})`
            : item.patientUsername,
          latestConsultation: item,
          count: 1,
          shareWellnessData: Boolean(item.shareWellnessData),
          gender: item.patientDetails?.gender || item.patientDetails?.questionnaire?.gender || '',
          ageGroup: item.patientDetails?.questionnaire?.ageGroup || '',
        });
      } else {
        existing.count += 1;
      }
    }
    return [...map.values()];
  }, [consultations]);

  const handleSelectConsultation = (item) => {
    selectedIdRef.current = item._id;
    setSelectedId(item._id);
    setPrescription(item.prescription || '');
    setClinicalNote(item.clinicalNote || '');
    setPatientAlias(item.patientAlias || '');
    setWomensHealthPlan(item.womensHealthPlan || {
      assessment: '', carePlan: '', followUpDate: '', screeningNotes: '', checklist: [],
    });
    setIssuedNotice('');
    setNextStatus('');
    setStatusNotice('');
    setEditingAppointmentTime(false);
    setRescheduleNotice('');
    setSelectedWellnessDate('');
  };

  const openConsultationInSection = (item, targetPath, options = {}) => {
    if (item) handleSelectConsultation(item);
    if (targetPath === '/doctor-portal/patients') {
      setIsPatientDetailOpen(options.openDetail !== false);
      setPatientDetailTab(options.tab || 'health');
      setShowNicknameEditor(false);
    }
    navigate(targetPath);
  };

  const handleOpenPatientDetails = (consultation, tab = 'health') => {
    if (consultation) handleSelectConsultation(consultation);
    setPatientDetailTab(tab);
    setShowNicknameEditor(false);
    setIsPatientDetailOpen(true);
  };

  const handleClosePatientDetails = () => {
    setIsPatientDetailOpen(false);
    setShowNicknameEditor(false);
  };

  const handleUpdateAppointmentStatus = async (event) => {
    event.preventDefault();
    if (!selectedConsultation || !nextStatus) return;

    setStatusSaving(true);
    setStatusNotice('');
    try {
      const response = await axios.patch(
        `${API_BASE}/doctors/appointments/${selectedConsultation._id}/status`,
        { status: nextStatus },
        getDoctorAuthConfig()
      );
      const updatedAppointment = response.data?.appointment;
      setConsultations((previous) =>
        previous.map((item) =>
          item._id === selectedConsultation._id
            ? {
                ...item,
                ...updatedAppointment,
                ...(updatedAppointment?.status === 'Cancelled'
                  ? {
                      patientDetails: null,
                      patientRecords: [],
                      shareWellnessData: false,
                      shareMedicalRecords: false,
                    }
                  : {}),
              }
            : item
        )
      );
      void fetchConsultations({ quiet: true });
      setNextStatus('');
      setEditingAppointmentTime(false);
      setStatusNotice(response.data?.message || 'Appointment status updated.');
    } catch (error) {
      setStatusNotice(error.response?.data?.error || 'Could not update appointment status.');
    } finally {
      setStatusSaving(false);
    }
  };

  const handleSaveClinicalNote = async (e) => {
    e.preventDefault();
    if (!selectedConsultation) return;
    setSaving(true);
    setIssuedNotice('');

    try {
      const res = await axios.put(
        `${API_BASE}/doctors/appointments/${selectedConsultation._id}/clinical-note`,
        {
          prescription: prescription.trim(),
          clinicalNote: clinicalNote.trim(),
        },
        getDoctorAuthConfig()
      );

      const updated = res.data?.appointment;
      setConsultations((prev) =>
        prev.map((c) =>
          c._id === selectedConsultation._id
            ? {
                ...c,
                ...updated,
                prescription: updated?.prescription ?? prescription.trim(),
                clinicalNote: updated?.clinicalNote ?? clinicalNote.trim(),
                status: updated?.status || 'Completed',
              }
            : c
        )
      );
      setIssuedNotice(
        `Saved prescription & clinical note for ${selectedConsultation.patientUsername}!`
      );
    } catch {
      setIssuedNotice('Failed to save clinical note. Check backend connection.');
    } finally {
      setSaving(false);
    }
  };

  const handleSavePatientAlias = async () => {
    if (!selectedConsultation) return;
    setIssuedNotice('');
    try {
      const response = await axios.put(
        `${API_BASE}/doctors/${doctorUsername}/appointments/${selectedConsultation._id}/patient-alias`,
        { patientAlias: patientAlias.trim() },
        getDoctorAuthConfig()
      );
      const savedAlias = response.data?.patientAlias || '';
      setConsultations((previous) =>
        previous.map((consultation) =>
          consultation.patientUsername === selectedConsultation.patientUsername
            ? { ...consultation, patientAlias: savedAlias }
            : consultation
        )
      );
      setPatientAlias(savedAlias);
      setIssuedNotice('Private patient nickname saved.');
    } catch (error) {
      setIssuedNotice(error.response?.data?.error || 'Could not save this patient nickname.');
    }
  };

  const handleSaveWomensHealthPlan = async (event) => {
    event.preventDefault();
    if (!selectedConsultation) return;
    setWomensHealthPlanSaving(true);
    setIssuedNotice('');
    try {
      const response = await axios.put(
        `${API_BASE}/doctors/appointments/${selectedConsultation._id}/womens-health-plan`,
        womensHealthPlan,
        getDoctorAuthConfig()
      );
      const savedPlan = response.data?.womensHealthPlan || womensHealthPlan;
      setWomensHealthPlan(savedPlan);
      setConsultations((previous) => previous.map((consultation) =>
        consultation._id === selectedConsultation._id
          ? { ...consultation, womensHealthPlan: savedPlan }
          : consultation
      ));
      setIssuedNotice('Women’s Health care plan saved for the patient.');
    } catch (error) {
      setIssuedNotice(error.response?.data?.error || 'Could not save the Women’s Health care plan.');
    } finally {
      setWomensHealthPlanSaving(false);
    }
  };

  const handleDownloadSharedRecord = async (record) => {
    try {
      const response = await axios.get(
        `${API_BASE}/medical-records/shared/${selectedConsultation._id}/${record._id}/download`,
        getDoctorAuthConfig()
      );
      window.location.assign(response.data.url);
    } catch (error) {
      setIssuedNotice(error.response?.data?.error || 'Could not open this shared record.');
    }
  };

  const openReschedule = () => {
    if (!selectedConsultation) return;
    setRescheduleNotice('');
    setRescheduleStart('');
    setEditingAppointmentTime(true);
  };

  const saveReschedule = async () => {
    if (!selectedConsultation || !rescheduleStart) return;
    setRescheduleNotice('');
    try {
      const response = await axios.put(
        `${API_BASE}/doctors/appointments/${selectedConsultation._id}/reschedule`,
        { scheduledStart: new Date(rescheduleStart).toISOString() },
        getDoctorAuthConfig()
      );
      const updated = response.data.appointment;
      setConsultations((current) =>
        current.map((item) => item._id === updated._id ? { ...item, ...updated } : item)
      );
      void fetchConsultations({ quiet: true });
      setEditingAppointmentTime(false);
      setRescheduleNotice('Appointment rescheduled. The patient will see the new time.');
    } catch (error) {
      setRescheduleNotice(error.response?.data?.error || 'Could not reschedule this appointment.');
    }
  };

  const handleArchiveAppointment = async () => {
    if (!selectedConsultation) return;
    const archived = !selectedConsultation.doctorArchivedAt;
    setArchiveSaving(true);
    setStatusNotice('');
    try {
      const response = await axios.patch(
        `${API_BASE}/doctors/appointments/${selectedConsultation._id}/archive`,
        { archived },
        getDoctorAuthConfig()
      );
      const updated = response.data.appointment;
      setConsultations((current) =>
        current.map((item) => item._id === updated._id ? { ...item, ...updated } : item)
      );
      setStatusNotice(response.data.message);
    } catch (error) {
      setStatusNotice(error.response?.data?.error || 'Could not update the appointment archive.');
    } finally {
      setArchiveSaving(false);
    }
  };

  const openNewAppointmentForm = () => {
    setNewAppointmentNotice('');
    setNewAppointmentPatient('');
    setNewAppointmentReason('');
    const tomorrow = new Date(Date.now() + 24 * 60 * 60 * 1000);
    tomorrow.setHours(10, 0, 0, 0);
    const localIso = new Date(tomorrow.getTime() - tomorrow.getTimezoneOffset() * 60000)
      .toISOString()
      .slice(0, 16);
    setNewAppointmentStart(localIso);
    setShowNewAppointmentForm(true);
  };

  const saveNewAppointment = async () => {
    if (!newAppointmentPatient || !newAppointmentStart) {
      setNewAppointmentNotice('Choose a patient and enter an appointment time.');
      return;
    }
    const dateObj = new Date(newAppointmentStart);
    if (Number.isNaN(dateObj.getTime())) {
      setNewAppointmentNotice('Please enter a valid appointment date and time.');
      return;
    }
    if (dateObj.getTime() <= Date.now()) {
      setNewAppointmentNotice('Appointment time must be in the future.');
      return;
    }
    setNewAppointmentSaving(true);
    setNewAppointmentNotice('');
    try {
      const response = await axios.post(
        `${API_BASE}/doctors/appointments`,
        {
          patientUsername: newAppointmentPatient.trim(),
          scheduledStart: dateObj.toISOString(),
          reason: newAppointmentReason.trim(),
        },
        getDoctorAuthConfig()
      );
      const appointment = response.data.appointment;
      setConsultations((current) => [appointment, ...current]);
      selectedIdRef.current = appointment._id;
      setSelectedId(appointment._id);
      setPrescription('');
      setClinicalNote('');
      setPatientAlias('');
      setShowNewAppointmentForm(false);
      setNewAppointmentReason('');
      setStatusNotice(response.data.message);
      void fetchConsultations({ quiet: true });
    } catch (error) {
      setNewAppointmentNotice(
        error.response?.data?.error || 'Could not schedule this appointment.'
      );
    } finally {
      setNewAppointmentSaving(false);
    }
  };

  const handleDeleteAppointment = async () => {
    if (!selectedConsultation) return;
    const confirmed = window.confirm(
      'Permanently delete this appointment from both dashboards? Any e-prescription and lifestyle entries will remain in the patient medical record. This cannot be undone.'
    );
    if (!confirmed) return;

    setDeleteSaving(true);
    setStatusNotice('');
    try {
      const response = await axios.delete(
        `${API_BASE}/doctors/appointments/${selectedConsultation._id}`,
        getDoctorAuthConfig()
      );
      const remaining = consultations.filter(
        (item) => item._id !== selectedConsultation._id
      );
      const nextConsultation =
        remaining.find((item) => item.status !== 'Cancelled' && !item.doctorArchivedAt) ||
        remaining[0] ||
        null;
      setConsultations(remaining);
      selectedIdRef.current = nextConsultation?._id || null;
      setSelectedId(nextConsultation?._id || null);
      setPrescription(nextConsultation?.prescription || '');
      setClinicalNote(nextConsultation?.clinicalNote || '');
      setPatientAlias(nextConsultation?.patientAlias || '');
      setStatusNotice(response.data.message);
    } catch (error) {
      setStatusNotice(error.response?.data?.error || 'Could not delete this appointment.');
    } finally {
      setDeleteSaving(false);
    }
  };

  const joinAppointment = async (targetConsultation = selectedConsultation) => {
    if (!targetConsultation) return;
    try {
      await axios.post(
        `${API_BASE}/doctors/appointments/${targetConsultation._id}/join`,
        {},
        getDoctorAuthConfig()
      );
      setActiveVideoCall(targetConsultation);
    } catch (error) {
      setIssuedNotice(error.response?.data?.error || 'Could not join this appointment.');
    }
  };

  const normalizedSearch = searchQuery.trim().toLowerCase();

  const filteredConsultations = useMemo(() => {
    if (!normalizedSearch) return consultations;
    return consultations.filter((item) =>
      [
        item.patientUsername,
        item.patientAlias,
        item.patientDetails?.displayName,
        item.reason,
        item.status,
      ]
        .filter(Boolean)
        .some((val) => String(val).toLowerCase().includes(normalizedSearch))
    );
  }, [consultations, normalizedSearch]);

  const filteredPatients = useMemo(() => {
    if (!normalizedSearch) return knownPatients;
    return knownPatients.filter((p) =>
      [p.username, p.displayName, p.label, p.gender]
        .filter(Boolean)
        .some((val) => String(val).toLowerCase().includes(normalizedSearch))
    );
  }, [knownPatients, normalizedSearch]);

  const pt = selectedConsultation?.patientDetails;
  const q = pt?.questionnaire || {};
  const m = useMemo(() => {
    const raw = pt?.wellnessMetrics || {};
    if (raw.lastActiveDate && raw.lastActiveDate !== todayKey) {
      return {
        calories: 0,
        hydrationCups: 0,
        sleepHours: 0,
        steps: 0,
        treadmillDistanceMeters: 0,
        mood: 'Not logged yet',
        lastActiveDate: todayKey,
      };
    }
    return raw;
  }, [pt, todayKey]);

  const allDailyHistory = useMemo(() => {
    if (!Array.isArray(pt?.dailyHistory)) return [];
    return [...pt.dailyHistory]
      .filter((entry) => entry && typeof entry.date === 'string')
      .sort((a, b) => b.date.localeCompare(a.date));
  }, [pt]);

  const availableWellnessDates = useMemo(() => {
    const set = new Set([todayKey]);
    for (const entry of allDailyHistory) {
      if (entry.date) set.add(entry.date);
    }
    if (Array.isArray(pt?.mealLogs)) {
      for (const meal of pt.mealLogs) {
        if (meal?.date && !meal.archived) set.add(meal.date);
      }
    }
    return [...set].sort((a, b) => b.localeCompare(a));
  }, [allDailyHistory, pt, todayKey]);

  const effectiveWellnessDate = availableWellnessDates.includes(selectedWellnessDate)
    ? selectedWellnessDate
    : todayKey;

  const selectedDayMetrics = useMemo(() => {
    if (effectiveWellnessDate === todayKey) {
      return {
        calories: Number(m.calories ?? 0),
        hydrationCups: Number(m.hydrationCups ?? 0),
        sleepHours: Number(m.sleepHours ?? 0),
        steps: Number(m.steps ?? 0),
        treadmillDistanceMeters: Number(m.treadmillDistanceMeters ?? 0),
        mood: m.mood && m.mood !== 'Not logged yet' ? m.mood : 'Not logged',
      };
    }
    const found = allDailyHistory.find((entry) => entry.date === effectiveWellnessDate);
    return {
      calories: Number(found?.calories ?? 0),
      hydrationCups: Number(found?.hydrationCups ?? 0),
      sleepHours: Number(found?.sleepHours ?? 0),
      steps: Number(found?.steps ?? 0),
      treadmillDistanceMeters: Number(found?.treadmillDistanceMeters ?? 0),
      mood: found?.mood && found.mood !== 'Not logged yet' ? found.mood : 'Not logged',
    };
  }, [effectiveWellnessDate, todayKey, m, allDailyHistory]);

  const selectedDayMeals = useMemo(() => {
    if (!Array.isArray(pt?.mealLogs)) return [];
    return pt.mealLogs
      .filter((meal) => !meal?.archived && meal?.date === effectiveWellnessDate)
      .slice(0, 8);
  }, [pt, effectiveWellnessDate]);

  const recentDailyHistory = useMemo(
    () => allDailyHistory.slice(0, 7),
    [allDailyHistory]
  );
  const completedConsultations = consultations.filter(
    (item) => item.status === 'Completed'
  ).length;
  const activeConsultations = consultations.filter((item) =>
    ACTIVE_APPOINTMENT_STATUSES.includes(item.status)
  ).length;
  const missedConsultations = consultations.filter((item) => item.status === 'Missed').length;
  const patientCount = knownPatients.length;

  const visibleConsultations = filteredConsultations.filter(
    (item) => item.status !== 'Cancelled' && !item.doctorArchivedAt
  );
  const archivedConsultations = filteredConsultations.filter(
    (item) => item.status !== 'Cancelled' && item.doctorArchivedAt
  );
  const cancelledConsultations = filteredConsultations.filter(
    (item) => item.status === 'Cancelled'
  );
  const upcomingPreview = visibleConsultations.slice(0, 3);
  const weeklyAvailability = Array.isArray(availability.weeklyAvailability)
    ? availability.weeklyAvailability
    : [];
  const availabilitySummary = WEEKDAYS.map((dayName, day) => ({
    dayName,
    windows: weeklyAvailability
      .filter((window) => window.day === day)
      .map((window) => `${window.start}–${window.end}`),
  })).filter((day) => day.windows.length > 0);

  const ratingBreakdown = [5, 4, 3, 2, 1].map((star) => {
    const count = doctorFeedbacks.filter((f) => Number(f.rating) === star).length;
    const pct = doctorFeedbacks.length
      ? Math.round((count / doctorFeedbacks.length) * 100)
      : 0;
    return { star, count, pct };
  });

  const latestReview = doctorFeedbacks[0] || null;
  const activeAdminMessages = adminMessages.filter(
    (msg) => !(msg.archived ?? msg.archivedByParticipant)
  );
  const recentAdminMessages = activeAdminMessages.slice(-3);
  const doctorNameText = doctorProfile?.displayName || doctorProfile?.username || doctorUsername;
  const welcomeName = doctorNameText.startsWith('Dr.') ? doctorNameText : `Dr. ${doctorNameText}`;

  const patientConsultations = useMemo(() => {
    if (!selectedConsultation?.patientUsername) return [];
    return consultations.filter(
      (item) => item.patientUsername === selectedConsultation.patientUsername
    );
  }, [consultations, selectedConsultation]);

  const patientMedications = useMemo(
    () => parsePatientMedications(patientConsultations),
    [patientConsultations]
  );

  const patientReview = useMemo(() => {
    if (!selectedConsultation?.patientUsername) return null;
    return (
      doctorFeedbacks.find(
        (fb) => fb.patientUsername === selectedConsultation.patientUsername
      ) || null
    );
  }, [doctorFeedbacks, selectedConsultation]);

  const patientSparkline = useMemo(
    () => buildTrendSparkline(recentDailyHistory),
    [recentDailyHistory]
  );

  const carePlanChecklist = Array.isArray(womensHealthPlan?.checklist)
    ? womensHealthPlan.checklist.filter((item) => String(item?.label || '').trim())
    : [];
  const hasActiveCarePlan = Boolean(
    carePlanChecklist.length > 0 ||
      String(womensHealthPlan?.assessment || '').trim() ||
      String(womensHealthPlan?.carePlan || '').trim() ||
      String(womensHealthPlan?.followUpDate || '').trim()
  );
  const carePlanPreviewItems = carePlanChecklist.length > 0
    ? carePlanChecklist.slice(0, 3).map((item) => item.label)
    : String(womensHealthPlan?.carePlan || '')
        .split(/\r?\n|\.\s+/)
        .map((line) => line.trim())
        .filter(Boolean)
        .slice(0, 3);

  const patientDisplayName = selectedConsultation
    ? selectedConsultation.patientAlias || pt?.displayName || selectedConsultation.patientUsername
    : '';
  const patientRatingDisplay = patientReview
    ? Number(patientReview.rating).toFixed(1)
    : ratingSummary.ratingCount > 0
      ? ratingSummary.averageRating.toFixed(1)
      : '—';
  const patientHealthStatus = selectedConsultation?.shareWellnessData && pt
    ? (selectedDayMetrics.mood && selectedDayMetrics.mood !== 'Not logged'
        ? selectedDayMetrics.mood
        : Number(selectedDayMetrics.steps || 0) >= 6000 ||
            Number(selectedDayMetrics.sleepHours || 0) >= 7
          ? 'Good'
          : 'Tracked')
    : 'Private';

  const handleDownloadPatientSummary = () => {
    if (!selectedConsultation) return;
    const safeName = String(selectedConsultation.patientUsername || 'patient').replace(
      /[^a-z0-9_-]/gi,
      '_'
    );
    const genderAge = [
      pt?.gender || q.gender || null,
      q.ageGroup ? `${q.ageGroup} years` : null,
    ]
      .filter(Boolean)
      .join(' | ');
    const cycleInfo = pt?.womensHealthData?.cycleLength
      ? `${pt.womensHealthData.cycleLength} days${
          pt.womensHealthData.periodStart
            ? ` (Last start: ${pt.womensHealthData.periodStart})`
            : ''
        }`
      : '';

    downloadPatientSummaryPdf(
      {
        clinicianName: welcomeName,
        generatedAt: formatShortDateTime(now),
        patientName: patientDisplayName,
        patientUsername: selectedConsultation.patientUsername,
        email: pt?.mailid || 'Not shared',
        genderAge: genderAge || 'Not shared',
        cycleInfo,
        consultationCount: patientConsultations.length,
        latestStatus: selectedConsultation.status,
        latestReason: selectedConsultation.reason || 'Consultation',
        selectedDateLabel: formatDateKeyLabel(effectiveWellnessDate, todayKey),
        shareWellnessData: Boolean(selectedConsultation.shareWellnessData && pt),
        dayMetrics: selectedDayMetrics,
        recentDailyHistory,
        carePlan: {
          hasActivePlan: hasActiveCarePlan,
          assessment: womensHealthPlan.assessment || '',
          carePlan: womensHealthPlan.carePlan || '',
          followUpDate: womensHealthPlan.followUpDate || '',
          screeningNotes: womensHealthPlan.screeningNotes || '',
          checklist: carePlanChecklist,
        },
        medications: patientMedications,
        consultations: patientConsultations.map((item) => ({
          dateLabel: formatShortDate(item.completedAt || item.scheduledStart || item.createdAt),
          reason: item.reason || 'General Consultation',
          status: item.status,
          prescription: item.prescription || '',
          clinicalNote: item.clinicalNote || '',
        })),
      },
      `aura-patient-summary-${safeName}.pdf`
    );
    setIssuedNotice(`Downloaded PDF clinical summary for ${patientDisplayName}.`);
  };

  return (
    <div className="dport-container dport-botanical">
      {loadError && (
        <p className="dport-empty" role="alert">
          {loadError}{' '}
          {requiresLogin && <Link to="/login">Sign in again</Link>}
        </p>
      )}
      {statusNotice && <p className="dport-banner-notice" role="status">{statusNotice}</p>}
      {issuedNotice && <p className="dport-banner-notice" role="status">{issuedNotice}</p>}

      {activeSection === 'dashboard' && (
        <>
          <div className="dp-welcome-row">
            <div className="dp-welcome-copy">
              <div className="dp-welcome-title-line">
                <h1>Welcome back, {welcomeName}!</h1>
                <svg
                  className="dp-flourish"
                  viewBox="0 0 110 34"
                  fill="none"
                  aria-hidden="true"
                >
                  <path
                    d="M4 26 C26 24, 38 14, 48 16 C56 18, 52 28, 44 24 C36 20, 44 8, 56 11 C68 14, 78 24, 106 14"
                    stroke="#8fa690"
                    strokeWidth="1.4"
                    strokeLinecap="round"
                  />
                  <path
                    d="M84 19 C88 10, 98 8, 104 10 C100 17, 92 21, 84 19 Z"
                    fill="#cad7c7"
                  />
                </svg>
              </div>
              <p>Here&apos;s an overview of your clinical activity.</p>
            </div>
            <div className="dp-online-pill">
              <span className="dp-online-dot" />
              <span>Online</span>
            </div>
          </div>

          <section className="dp-kpi-grid" aria-label="Clinical summary metrics">
            <Link
              to="/doctor-portal/patients"
              className="dp-kpi-card"
              onClick={() => handleClosePatientDetails()}
            >
              <span className="dp-kpi-icon"><FiUsers /></span>
              <div className="dp-kpi-body">
                <strong>{loading ? '…' : patientCount}</strong>
                <span className="dp-kpi-label">Total Patients</span>
                <small className="dp-kpi-trend">↑ Active consulting roster</small>
              </div>
            </Link>

            <Link to="/doctor-portal/appointments" className="dp-kpi-card">
              <span className="dp-kpi-icon"><FiCalendar /></span>
              <div className="dp-kpi-body">
                <strong>{loading ? '…' : consultations.length}</strong>
                <span className="dp-kpi-label">Consultations</span>
                <small className="dp-kpi-trend">
                  {activeConsultations} active · {completedConsultations} done
                </small>
              </div>
            </Link>

            <Link to="/doctor-portal/reports" className="dp-kpi-card">
              <span className="dp-kpi-icon"><FiStar /></span>
              <div className="dp-kpi-body">
                <strong>
                  {ratingSummary.ratingCount > 0
                    ? ratingSummary.averageRating.toFixed(1)
                    : '—'}
                </strong>
                <span className="dp-kpi-label">Average Rating</span>
                <small className="dp-kpi-sub">
                  Based on {ratingSummary.ratingCount} review{ratingSummary.ratingCount === 1 ? '' : 's'}
                </small>
              </div>
            </Link>

            <Link to="/doctor-portal/messages" className="dp-kpi-card">
              <span className="dp-kpi-icon"><FiMail /></span>
              <div className="dp-kpi-body">
                <strong>{activeAdminMessages.length}</strong>
                <span className="dp-kpi-label">Admin Messages</span>
                <small className="dp-kpi-trend">Direct administrator thread</small>
              </div>
            </Link>
          </section>

          <div className="dp-dash-grid">
            <section className="dp-surface-card">
              <div className="dp-card-head">
                <div className="dp-card-title-group">
                  <span className="dp-head-icon"><FiCalendar /></span>
                  <h2>Patient Consultations</h2>
                  <span className="dp-soft-pill">{activeConsultations} Upcoming</span>
                </div>
                <Link to="/doctor-portal/appointments" className="dp-view-all-link">
                  View All <FiArrowRight aria-hidden="true" />
                </Link>
              </div>

              {loading ? (
                <div className="dport-empty">Loading consultations...</div>
              ) : upcomingPreview.length === 0 ? (
                <div className="dport-empty">
                  No upcoming consultations yet. Visit Appointments to schedule one or publish weekly hours.
                </div>
              ) : (
                <div className="dp-consult-list">
                  {upcomingPreview.map((item) => (
                    <div key={item._id} className="dp-consult-row">
                      <div className="dp-consult-left">
                        <div className="dp-avatar-circle">
                          <FiUser aria-hidden="true" />
                        </div>
                        <div className="dp-consult-copy">
                          <strong>
                            {item.patientAlias || item.patientDetails?.displayName || item.patientUsername}
                          </strong>
                          <span>
                            {item.scheduledStart
                              ? formatShortDateTime(item.scheduledStart)
                              : item.reason || 'Requested consultation'}
                          </span>
                        </div>
                      </div>
                      <div className="dp-consult-right">
                        <span className={`dp-status-chip status-${item.status.toLowerCase()}`}>
                          {item.status === 'Scheduled' ? 'Upcoming' : getAppointmentStatusLabel(item.status)}
                        </span>
                        <button
                          type="button"
                          className="dp-outline-btn"
                          onClick={() => openConsultationInSection(item, '/doctor-portal/appointments')}
                        >
                          View Details <FiArrowRight aria-hidden="true" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>

            <section className="dp-surface-card">
              <div className="dp-card-head">
                <div className="dp-card-title-group">
                  <span className="dp-head-icon"><FiUser /></span>
                  <h2>Patient Profile</h2>
                </div>
                <button
                  type="button"
                  className="dp-view-all-link dp-link-btn"
                  onClick={() =>
                    openConsultationInSection(selectedConsultation, '/doctor-portal/patients', {
                      openDetail: true,
                      tab: 'health',
                    })
                  }
                >
                  View Full Profile <FiArrowRight aria-hidden="true" />
                </button>
              </div>

              {!selectedConsultation ? (
                <div className="dport-empty">
                  Once a patient books a consultation, their consented profile summary appears here.
                </div>
              ) : (
                <>
                  <div className="dp-profile-spotlight">
                    <div className="dp-profile-avatar-lg">
                      <FiUser aria-hidden="true" />
                      <span className="dp-avatar-check" aria-hidden="true">
                        <FiCheck size={11} />
                      </span>
                    </div>
                    <div className="dp-profile-meta">
                      <div className="dp-profile-name-row">
                        <h3>
                          {selectedConsultation.patientAlias ||
                            pt?.displayName ||
                            selectedConsultation.patientUsername}
                        </h3>
                        <span className="dp-soft-pill">Active Patient</span>
                      </div>
                      <div className="dp-profile-facts">
                        <span>
                          Age: {q.ageGroup || 'Not shared'}
                        </span>
                        <span>|</span>
                        <span>{pt?.gender || q.gender || 'Not specified'}</span>
                        {pt?.womensHealthData?.cycleLength && (
                          <>
                            <span>|</span>
                            <span>
                              <FiHeart size={12} style={{ verticalAlign: 'middle', marginRight: '4px' }} />
                              Cycle: {pt.womensHealthData.cycleLength} days
                            </span>
                          </>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="dp-quick-action-strip">
                    <button
                      type="button"
                      className="dp-strip-action"
                      onClick={() =>
                        openConsultationInSection(selectedConsultation, '/doctor-portal/patients', {
                          openDetail: true,
                          tab: 'health',
                        })
                      }
                    >
                      <FiFolder />
                      <span>Medical History</span>
                    </button>
                    <button
                      type="button"
                      className="dp-strip-action"
                      onClick={() => openConsultationInSection(selectedConsultation, '/doctor-portal/appointments')}
                    >
                      <FiCalendar />
                      <span>Appointments</span>
                    </button>
                    <button
                      type="button"
                      className="dp-strip-action"
                      onClick={() =>
                        openConsultationInSection(selectedConsultation, '/doctor-portal/patients', {
                          openDetail: true,
                          tab: 'wellness',
                        })
                      }
                    >
                      <FiTrendingUp />
                      <span>Wellness Trends</span>
                    </button>
                    <button
                      type="button"
                      className="dp-strip-action"
                      onClick={() => navigate('/doctor-portal/reports')}
                    >
                      <FiFileText />
                      <span>Reports</span>
                    </button>
                    <button
                      type="button"
                      className="dp-strip-action"
                      onClick={() => handleDownloadPatientSummary()}
                    >
                      <FiDownload />
                      <span>Download Summary</span>
                    </button>
                  </div>
                </>
              )}
            </section>
          </div>

          <div className="dp-dash-grid">
            <section className="dp-surface-card">
              <div className="dp-card-head">
                <div className="dp-card-title-group">
                  <span className="dp-head-icon gold"><FiStar /></span>
                  <h2>Patient Ratings &amp; Feedback</h2>
                </div>
                <Link to="/doctor-portal/reports" className="dp-view-all-link">
                  View All <FiArrowRight aria-hidden="true" />
                </Link>
              </div>

              <div className="dp-rating-overview">
                <div className="dp-rating-big">
                  <strong>
                    {ratingSummary.ratingCount > 0
                      ? ratingSummary.averageRating.toFixed(1)
                      : '0.0'}
                  </strong>
                  <div className="dp-gold-stars" aria-hidden="true">
                    {'★'.repeat(Math.round(ratingSummary.averageRating || 0))}
                    {'☆'.repeat(Math.max(0, 5 - Math.round(ratingSummary.averageRating || 0)))}
                  </div>
                  <span>
                    {ratingSummary.ratingCount} review{ratingSummary.ratingCount === 1 ? '' : 's'}
                  </span>
                </div>

                <div className="dp-rating-bars">
                  {ratingBreakdown.map((row) => (
                    <div key={row.star} className="dp-bar-row">
                      <span className="dp-bar-label">{row.star} ★</span>
                      <div className="dp-bar-track">
                        <div className="dp-bar-fill" style={{ width: `${row.pct}%` }} />
                      </div>
                      <span className="dp-bar-pct">{row.pct}%</span>
                    </div>
                  ))}
                </div>
              </div>

              {latestReview ? (
                <div className="dp-recent-review">
                  <div className="dp-recent-review-label">Recent Review</div>
                  <div className="dp-recent-review-box">
                    <div className="dp-avatar-circle sm">
                      <FiUser aria-hidden="true" />
                    </div>
                    <div className="dp-recent-review-copy">
                      <strong>{latestReview.patientDisplayName || latestReview.patientUsername}</strong>
                      <p>&ldquo;{latestReview.feedback || 'Rated without written comment.'}&rdquo;</p>
                    </div>
                    <div className="dp-recent-review-right">
                      <span className="dp-gold-stars sm">
                        {'★'.repeat(latestReview.rating)}
                        {'☆'.repeat(Math.max(0, 5 - latestReview.rating))}
                      </span>
                      <small>
                        {latestReview.updatedAt
                          ? new Date(latestReview.updatedAt).toLocaleDateString(undefined, {
                              day: 'numeric',
                              month: 'short',
                              year: 'numeric',
                            })
                          : ''}
                      </small>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="dport-empty">No patient reviews submitted yet.</div>
              )}
            </section>

            <section className="dp-surface-card">
              <div className="dp-card-head">
                <div className="dp-card-title-group">
                  <span className="dp-head-icon"><FiMessageSquare /></span>
                  <h2>Contact Administrator</h2>
                </div>
                <Link to="/doctor-portal/messages" className="dp-view-all-link">
                  View All Messages <FiArrowRight aria-hidden="true" />
                </Link>
              </div>

              <div className="dp-mini-messages">
                {recentAdminMessages.length === 0 ? (
                  <div className="dport-empty">
                    No messages yet. Type below to reach the AURA administrator.
                  </div>
                ) : (
                  recentAdminMessages.map((msg) => {
                    const fromAdmin = msg.senderRole === 'admin';
                    return (
                      <div key={msg._id} className="dp-mini-msg-row">
                        <div className={`dp-avatar-circle sm ${fromAdmin ? 'admin' : ''}`}>
                          {fromAdmin ? <RiLeafLine aria-hidden="true" /> : <FiUser aria-hidden="true" />}
                        </div>
                        <div className="dp-mini-msg-copy">
                          <strong>{fromAdmin ? 'AURA Support' : 'You'}</strong>
                          <span>{msg.body}</span>
                        </div>
                        <div className="dp-mini-msg-time">
                          <span>{formatRelativeTime(msg.createdAt, now)}</span>
                          {fromAdmin && <i className="dp-msg-dot" />}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>

              <form className="dp-quick-msg-form" onSubmit={handleQuickSendMessage}>
                <input
                  type="text"
                  className="dp-quick-msg-input"
                  placeholder="Type a message..."
                  maxLength={2000}
                  value={quickMessage}
                  onChange={(event) => setQuickMessage(event.target.value)}
                />
                <button
                  type="submit"
                  className="dp-quick-send-btn"
                  disabled={quickSending || !quickMessage.trim()}
                  aria-label="Send message to administrator"
                >
                  <FiSend size={15} aria-hidden="true" />
                </button>
              </form>
            </section>
          </div>
        </>
      )}

      {activeSection === 'patients' && (
        <>
          {!isPatientDetailOpen || !selectedConsultation ? (
            <>
              <div className="dp-section-header">
                <div>
                  <h1>Patients ({filteredPatients.length})</h1>
                  <p>
                    Select a patient to view their health profile, care plan, wellness telemetry, and clinical notes.
                  </p>
                </div>
                <button
                  type="button"
                  className="dp-outline-btn"
                  onClick={() => void fetchConsultations()}
                >
                  <FiRefreshCw size={13} aria-hidden="true" />
                  <span>Refresh</span>
                </button>
              </div>

              {loading ? (
                <section className="dp-surface-card">
                  <div className="dport-empty">Loading patients...</div>
                </section>
              ) : filteredPatients.length === 0 ? (
                <section className="dp-surface-card">
                  <div className="dport-empty">
                    {normalizedSearch
                      ? 'No patients match your search.'
                      : 'No patients have booked a consultation with you yet.'}
                  </div>
                </section>
              ) : (
                <div className="dpd-roster-grid">
                  {filteredPatients.map((patient) => {
                    const latest = patient.latestConsultation;
                    const isSelected = selectedConsultation?.patientUsername === patient.username;
                    return (
                      <article
                        key={patient.username}
                        className={`dpd-roster-card ${isSelected ? 'selected' : ''}`}
                      >
                        <div className="dpd-roster-card-top">
                          <div className="dpd-avatar-md">
                            <FiUser aria-hidden="true" />
                          </div>
                          <div className="dpd-roster-card-title">
                            <h3>{patient.displayName}</h3>
                            <span>@{patient.username}</span>
                          </div>
                          <span className={`dpd-badge ${patient.shareWellnessData ? 'active' : 'muted'}`}>
                            {patient.shareWellnessData ? 'Shared' : 'Private'}
                          </span>
                        </div>
                        <div className="dpd-roster-card-meta">
                          <span>
                            {patient.count} consultation{patient.count === 1 ? '' : 's'}
                          </span>
                          {patient.gender && <span>• {patient.gender}</span>}
                          {patient.ageGroup && <span>• {patient.ageGroup}</span>}
                        </div>
                        <p className="dpd-roster-card-latest">
                          Latest: <strong>{latest?.reason || 'Consultation'}</strong> ({formatShortDate(latest?.scheduledStart || latest?.createdAt)})
                        </p>
                        <div className="dpd-roster-card-actions">
                          <button
                            type="button"
                            className="dpd-primary-btn"
                            onClick={() => handleOpenPatientDetails(latest, 'health')}
                          >
                            <span>View Patient Details</span>
                            <FiArrowRight size={14} aria-hidden="true" />
                          </button>
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </>
          ) : (
            <div className="dpd-shell">
              <div className="dpd-header">
                <div className="dpd-header-left">
                  <button
                    type="button"
                    className="dpd-back-circle"
                    onClick={handleClosePatientDetails}
                    aria-label="Close patient details and view all patients"
                    title="Close patient details"
                  >
                    <FiArrowLeft size={17} aria-hidden="true" />
                  </button>
                  <div className="dpd-header-copy">
                    <h1>Patient Details</h1>
                    <p>View and manage patient information, health records and care plans.</p>
                  </div>
                </div>
                <div className="dpd-header-actions">
                  <button
                    type="button"
                    className="dpd-close-btn"
                    onClick={handleClosePatientDetails}
                  >
                    <FiX size={14} aria-hidden="true" />
                    <span>Close Details</span>
                  </button>
                  <button
                    type="button"
                    className="dpd-all-patients-btn"
                    onClick={handleClosePatientDetails}
                  >
                    <span>View All Patients</span>
                    <FiArrowRight size={14} aria-hidden="true" />
                  </button>
                </div>
              </div>

              <div className="dpd-layout">
                <aside className="dpd-profile-card">
                  <div className="dpd-profile-hero">
                    <div className="dpd-avatar-xl" aria-hidden="true">
                      <FiUser />
                    </div>
                    <div className="dpd-profile-identity">
                      <span className="dpd-active-badge">
                        <i className="dpd-active-dot" />
                        Active Patient
                      </span>
                      <h2>{patientDisplayName}</h2>
                      <p className="dpd-profile-sub">
                        {[
                          pt?.gender || q.gender || null,
                          q.ageGroup ? `${q.ageGroup} years` : null,
                        ]
                          .filter(Boolean)
                          .join(' • ') || `@${selectedConsultation.patientUsername}`}
                      </p>
                    </div>
                  </div>

                  <div className="dpd-profile-info-rows">
                    <div className="dpd-info-row">
                      <FiMail aria-hidden="true" />
                      <span>{pt?.mailid || `@${selectedConsultation.patientUsername}`}</span>
                    </div>
                    <div className="dpd-info-row">
                      <FiCalendar aria-hidden="true" />
                      <span>
                        Age: {q.ageGroup || 'Not shared'}
                        {pt?.womensHealthData?.cycleLength
                          ? ` | Cycle: ${pt.womensHealthData.cycleLength} days`
                          : ''}
                      </span>
                    </div>
                  </div>

                  <div className="dpd-nickname-block">
                    {!showNicknameEditor ? (
                      <button
                        type="button"
                        className="dpd-nickname-toggle"
                        onClick={() => setShowNicknameEditor(true)}
                      >
                        <FiEdit3 size={13} aria-hidden="true" />
                        <span>
                          {selectedConsultation.patientAlias
                            ? `Private nickname: ${selectedConsultation.patientAlias}`
                            : 'Add private nickname'}
                        </span>
                      </button>
                    ) : (
                      <div className="dpd-nickname-editor">
                        <input
                          id="patient-alias"
                          type="text"
                          className="dpd-nickname-input"
                          value={patientAlias}
                          maxLength={80}
                          onChange={(event) => setPatientAlias(event.target.value)}
                          placeholder="Private nickname (only you see this)"
                        />
                        <div className="dpd-nickname-actions">
                          <button
                            type="button"
                            className="dpd-primary-btn sm"
                            onClick={async () => {
                              await handleSavePatientAlias();
                              setShowNicknameEditor(false);
                            }}
                          >
                            Save
                          </button>
                          <button
                            type="button"
                            className="dp-outline-btn"
                            onClick={() => {
                              setPatientAlias(selectedConsultation.patientAlias || '');
                              setShowNicknameEditor(false);
                            }}
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    )}
                  </div>

                  <div className="dpd-stat-strip">
                    <div className="dpd-stat-box">
                      <FiCalendar className="dpd-stat-icon" aria-hidden="true" />
                      <strong>{patientConsultations.length}</strong>
                      <span>Appointments</span>
                    </div>
                    <div className="dpd-stat-box">
                      <FiStar className="dpd-stat-icon" aria-hidden="true" />
                      <strong>{patientRatingDisplay}</strong>
                      <span>Rating</span>
                    </div>
                    <div className="dpd-stat-box">
                      <FiHeart className="dpd-stat-icon" aria-hidden="true" />
                      <strong>{patientHealthStatus}</strong>
                      <span>Health Status</span>
                    </div>
                  </div>

                  <nav className="dpd-action-list" aria-label="Patient quick actions">
                    <button
                      type="button"
                      className={`dpd-action-row ${patientDetailTab === 'health' ? 'active' : ''}`}
                      onClick={() => setPatientDetailTab('health')}
                    >
                      <span className="dpd-action-left">
                        <FiFileText aria-hidden="true" />
                        <span>View Medical History</span>
                      </span>
                      <FiChevronRight aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      className="dpd-action-row"
                      onClick={() =>
                        openConsultationInSection(selectedConsultation, '/doctor-portal/appointments')
                      }
                    >
                      <span className="dpd-action-left">
                        <FiCalendar aria-hidden="true" />
                        <span>View Appointments</span>
                      </span>
                      <FiChevronRight aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      className={`dpd-action-row ${patientDetailTab === 'wellness' ? 'active' : ''}`}
                      onClick={() => setPatientDetailTab('wellness')}
                    >
                      <span className="dpd-action-left">
                        <FiBarChart2 aria-hidden="true" />
                        <span>View Wellness Trends</span>
                      </span>
                      <FiChevronRight aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      className="dpd-action-row"
                      onClick={() => navigate('/doctor-portal/reports')}
                    >
                      <span className="dpd-action-left">
                        <FiFileText aria-hidden="true" />
                        <span>View Reports</span>
                      </span>
                      <FiChevronRight aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      className="dpd-action-row"
                      onClick={handleDownloadPatientSummary}
                    >
                      <span className="dpd-action-left">
                        <FiDownload aria-hidden="true" />
                        <span>Download Patient Summary</span>
                      </span>
                      <FiChevronRight aria-hidden="true" />
                    </button>
                  </nav>

                  {ACTIVE_APPOINTMENT_STATUSES.includes(selectedConsultation.status) && (
                    <button
                      type="button"
                      className="dpd-primary-btn dpd-video-btn"
                      onClick={() => void joinAppointment(selectedConsultation)}
                    >
                      <FiVideo size={15} aria-hidden="true" />
                      <span>Launch Video Call</span>
                    </button>
                  )}
                </aside>

                <section className="dpd-main-card">
                  <div className="dpd-tabs" role="tablist" aria-label="Patient chart tabs">
                    <button
                      type="button"
                      role="tab"
                      aria-selected={patientDetailTab === 'health'}
                      className={`dpd-tab ${patientDetailTab === 'health' ? 'active' : ''}`}
                      onClick={() => setPatientDetailTab('health')}
                    >
                      <FiFileText size={14} aria-hidden="true" />
                      <span>Health Information</span>
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={patientDetailTab === 'care-plan'}
                      className={`dpd-tab ${patientDetailTab === 'care-plan' ? 'active' : ''}`}
                      onClick={() => setPatientDetailTab('care-plan')}
                    >
                      <FiEdit3 size={14} aria-hidden="true" />
                      <span>Care Plan</span>
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={patientDetailTab === 'wellness'}
                      className={`dpd-tab ${patientDetailTab === 'wellness' ? 'active' : ''}`}
                      onClick={() => setPatientDetailTab('wellness')}
                    >
                      <FiActivity size={14} aria-hidden="true" />
                      <span>Wellness Telemetry</span>
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={patientDetailTab === 'notes'}
                      className={`dpd-tab ${patientDetailTab === 'notes' ? 'active' : ''}`}
                      onClick={() => setPatientDetailTab('notes')}
                    >
                      <FiFileText size={14} aria-hidden="true" />
                      <span>Notes</span>
                    </button>
                  </div>

                  {patientDetailTab === 'health' && (
                    <div className="dpd-health-overview">
                      <div className="dpd-bento-grid">
                        <div className="dpd-inner-card">
                          <div className="dpd-inner-head">
                            <div className="dpd-inner-title">
                              <span className="dpd-card-icon">
                                <FiHeart aria-hidden="true" />
                              </span>
                              <h3>Women&apos;s Health Care Plan</h3>
                            </div>
                            <span className={`dpd-badge ${hasActiveCarePlan ? 'active' : 'muted'}`}>
                              {hasActiveCarePlan ? (
                                <>
                                  <FiCheck size={12} aria-hidden="true" /> Active
                                </>
                              ) : (
                                'Not set'
                              )}
                            </span>
                          </div>
                          <p className="dpd-inner-sub">
                            {womensHealthPlan.assessment ||
                              'Personalized care plan tailored to patient needs.'}
                          </p>
                          <div className="dpd-care-preview">
                            {carePlanPreviewItems.length > 0 ? (
                              <ul className="dpd-care-checklist">
                                {carePlanPreviewItems.map((label, idx) => (
                                  <li key={`${label}-${idx}`}>
                                    <FiCheckCircle className="dpd-check-icon" aria-hidden="true" />
                                    <span>{label}</span>
                                  </li>
                                ))}
                              </ul>
                            ) : (
                              <p className="dpd-empty-inline">
                                No care plan checklist items saved yet. Open Care Plan to configure recommendations.
                              </p>
                            )}
                            <div className="dpd-care-preview-foot">
                              <button
                                type="button"
                                className="dpd-pill-btn"
                                onClick={() => setPatientDetailTab('care-plan')}
                              >
                                <span>View Plan</span>
                                <FiArrowRight size={13} aria-hidden="true" />
                              </button>
                            </div>
                          </div>
                        </div>

                        <div className="dpd-inner-card">
                          <div className="dpd-inner-head">
                            <div className="dpd-inner-title">
                              <span className="dpd-card-icon">
                                <FiDroplet aria-hidden="true" />
                              </span>
                              <h3>Recent Health Metrics</h3>
                            </div>
                            <button
                              type="button"
                              className="dp-view-all-link dp-link-btn"
                              onClick={() => setPatientDetailTab('wellness')}
                            >
                              View Trends <FiArrowRight aria-hidden="true" />
                            </button>
                          </div>

                          {selectedConsultation.shareWellnessData && pt ? (
                            <>
                              <div className="dpd-day-filter-row">
                                <label htmlFor="dpd-day-select-overview">Day</label>
                                <select
                                  id="dpd-day-select-overview"
                                  className="dpd-day-select"
                                  value={effectiveWellnessDate}
                                  onChange={(event) => setSelectedWellnessDate(event.target.value)}
                                >
                                  {availableWellnessDates.map((dateKey) => (
                                    <option key={dateKey} value={dateKey}>
                                      {formatDateKeyLabel(dateKey, todayKey)}
                                    </option>
                                  ))}
                                </select>
                              </div>
                              <div className="dpd-metrics-trio dpd-metrics-quad">
                                <div className="dpd-metric-col">
                                  <FiTrendingUp className="dpd-metric-icon" aria-hidden="true" />
                                  <strong>{selectedDayMetrics.steps.toLocaleString()}</strong>
                                  <span>Steps</span>
                                </div>
                                <div className="dpd-metric-col">
                                  <FiDroplet className="dpd-metric-icon" aria-hidden="true" />
                                  <strong>{selectedDayMetrics.hydrationCups}/8</strong>
                                  <span>Hydration</span>
                                </div>
                                <div className="dpd-metric-col">
                                  <FiMoon className="dpd-metric-icon" aria-hidden="true" />
                                  <strong>{selectedDayMetrics.sleepHours} hrs</strong>
                                  <span>Sleep</span>
                                </div>
                                <div className="dpd-metric-col">
                                  <FiActivity className="dpd-metric-icon" aria-hidden="true" />
                                  <strong>{selectedDayMetrics.calories.toLocaleString()}</strong>
                                  <span>kcal</span>
                                </div>
                              </div>
                              <div className="dpd-sparkline-wrap">
                                <svg
                                  viewBox="0 0 280 76"
                                  className="dpd-sparkline-svg"
                                  role="img"
                                  aria-label={patientSparkline.metricLabel}
                                >
                                  <defs>
                                    <linearGradient id="dpdSparkFill" x1="0" y1="0" x2="0" y2="1">
                                      <stop offset="0%" stopColor="#6c9a70" stopOpacity="0.28" />
                                      <stop offset="100%" stopColor="#6c9a70" stopOpacity="0.02" />
                                    </linearGradient>
                                  </defs>
                                  <path d={patientSparkline.areaPath} fill="url(#dpdSparkFill)" />
                                  <path
                                    d={patientSparkline.linePath}
                                    fill="none"
                                    stroke="#4f7755"
                                    strokeWidth="2.2"
                                    strokeLinecap="round"
                                  />
                                  {patientSparkline.points.map((ptPoint, idx) => (
                                    <circle
                                      key={`${ptPoint.date}-${idx}`}
                                      cx={ptPoint.x}
                                      cy={ptPoint.y}
                                      r="3.6"
                                      fill="#4f7755"
                                      stroke="#fcfbf7"
                                      strokeWidth="1.5"
                                    />
                                  ))}
                                </svg>
                                <span className="dpd-sparkline-caption">
                                  {patientSparkline.metricLabel}
                                </span>
                              </div>
                            </>
                          ) : (
                            <div className="dpd-empty-inline dpd-empty-pad">
                              This patient chose not to share extended daily wellness metrics for this consultation.
                            </div>
                          )}
                        </div>

                        <div className="dpd-inner-card">
                          <div className="dpd-inner-head">
                            <div className="dpd-inner-title">
                              <span className="dpd-card-icon">
                                <FiFileText aria-hidden="true" />
                              </span>
                              <h3>Medical History</h3>
                            </div>
                            <button
                              type="button"
                              className="dp-view-all-link dp-link-btn"
                              onClick={() => setPatientDetailTab('notes')}
                            >
                              View All <FiArrowRight aria-hidden="true" />
                            </button>
                          </div>

                          <div className="dpd-history-list">
                            {patientConsultations.slice(0, 3).map((item) => (
                              <button
                                key={item._id}
                                type="button"
                                className={`dpd-history-row ${item._id === selectedConsultation._id ? 'selected' : ''}`}
                                onClick={() => handleSelectConsultation(item)}
                              >
                                <span className="dpd-row-icon">
                                  <FiFileText aria-hidden="true" />
                                </span>
                                <span className="dpd-row-copy">
                                  <strong>{item.reason || 'General Consultation'}</strong>
                                  <small>
                                    {formatShortDate(item.completedAt || item.scheduledStart || item.createdAt)}
                                  </small>
                                </span>
                                <span className={`dp-status-chip status-${item.status.toLowerCase()}`}>
                                  {item.status === 'Scheduled' ? 'Upcoming' : item.status}
                                </span>
                              </button>
                            ))}
                          </div>

                          {selectedConsultation.shareMedicalRecords &&
                            selectedConsultation.patientRecords?.length > 0 && (
                              <div className="dpd-shared-pdfs-mini">
                                <span className="dpd-mini-label">Shared PDF Records</span>
                                <div className="dpd-pdf-chip-row">
                                  {selectedConsultation.patientRecords.slice(0, 3).map((record) => (
                                    <button
                                      key={record._id}
                                      type="button"
                                      className="dpd-pdf-chip"
                                      onClick={() => handleDownloadSharedRecord(record)}
                                    >
                                      <FiFileText size={12} aria-hidden="true" />
                                      <span>{record.originalName}</span>
                                    </button>
                                  ))}
                                </div>
                              </div>
                            )}
                        </div>

                        <div className="dpd-inner-card">
                          <div className="dpd-inner-head">
                            <div className="dpd-inner-title">
                              <span className="dpd-card-icon">
                                <FiShield aria-hidden="true" />
                              </span>
                              <h3>Current Medications</h3>
                            </div>
                            <button
                              type="button"
                              className="dp-view-all-link dp-link-btn"
                              onClick={() => setPatientDetailTab('notes')}
                            >
                              View Details <FiArrowRight aria-hidden="true" />
                            </button>
                          </div>

                          {patientMedications.length > 0 ? (
                            <div className="dpd-meds-list">
                              {patientMedications.slice(0, 3).map((med, idx) => (
                                <div key={med.id} className="dpd-med-row">
                                  <span className={`dpd-med-icon ${idx % 2 === 0 ? 'warm' : 'sage'}`}>
                                    {idx % 2 === 0 ? (
                                      <FiSun aria-hidden="true" />
                                    ) : (
                                      <FiTag aria-hidden="true" />
                                    )}
                                  </span>
                                  <div className="dpd-row-copy">
                                    <strong>{med.name}</strong>
                                    <small>{med.subtitle}</small>
                                  </div>
                                </div>
                              ))}
                            </div>
                          ) : (
                            <div className="dpd-empty-inline dpd-empty-pad">
                              No medications or supplements prescribed yet. Add a prescription in Notes.
                            </div>
                          )}
                        </div>
                      </div>

                      <div className="dpd-add-note-bar">
                        <div className="dpd-add-note-left">
                          <span className="dpd-plus-circle" aria-hidden="true">
                            <FiPlus size={18} />
                          </span>
                          <div>
                            <strong>Add Clinical Note</strong>
                            <p>Document new observations, e-prescriptions, or consultation notes.</p>
                          </div>
                        </div>
                        <button
                          type="button"
                          className="dpd-primary-btn"
                          onClick={() => setPatientDetailTab('notes')}
                        >
                          <span>Add Note</span>
                          <FiArrowRight size={14} aria-hidden="true" />
                        </button>
                      </div>
                    </div>
                  )}

                  {patientDetailTab === 'care-plan' && (
                    <div className="dpd-tab-panel">
                      {selectedConsultation.shareWellnessData && pt ? (
                        <>
                          {pt.womensHealthData?.periodStart && (
                            <div className="dpd-cycle-banner">
                              <FiHeart aria-hidden="true" />
                              <div>
                                <strong>Cycle &amp; Reproductive Health</strong>
                                <span>
                                  Last Start: {pt.womensHealthData.periodStart}
                                  {pt.womensHealthData.periodEnd
                                    ? ` – ${pt.womensHealthData.periodEnd}`
                                    : ''}
                                  {' · Cycle: '}
                                  {pt.womensHealthData.cycleLength || 28} days
                                </span>
                              </div>
                            </div>
                          )}

                          <form
                            onSubmit={handleSaveWomensHealthPlan}
                            className="dport-expanded-section dport-prescription-form dport-care-plan-form"
                          >
                            <h3>Women&apos;s Health clinician care plan</h3>
                            <p className="dport-sub">
                              Visible to the patient with your name and update date.
                            </p>
                            <label htmlFor="womens-assessment">Assessment / concern</label>
                            <textarea
                              id="womens-assessment"
                              rows={2}
                              className="dport-textarea"
                              value={womensHealthPlan.assessment || ''}
                              onChange={(event) =>
                                setWomensHealthPlan((plan) => ({
                                  ...plan,
                                  assessment: event.target.value,
                                }))
                              }
                            />
                            <label htmlFor="womens-care-plan">Care plan</label>
                            <textarea
                              id="womens-care-plan"
                              rows={3}
                              className="dport-textarea"
                              value={womensHealthPlan.carePlan || ''}
                              onChange={(event) =>
                                setWomensHealthPlan((plan) => ({
                                  ...plan,
                                  carePlan: event.target.value,
                                }))
                              }
                            />
                            <label htmlFor="womens-follow-up">Follow-up date</label>
                            <input
                              id="womens-follow-up"
                              type="date"
                              className="dport-input"
                              value={womensHealthPlan.followUpDate || ''}
                              onChange={(event) =>
                                setWomensHealthPlan((plan) => ({
                                  ...plan,
                                  followUpDate: event.target.value,
                                }))
                              }
                            />
                            <label htmlFor="womens-screening-notes">Tests, screenings, or notes</label>
                            <textarea
                              id="womens-screening-notes"
                              rows={2}
                              className="dport-textarea"
                              value={womensHealthPlan.screeningNotes || ''}
                              onChange={(event) =>
                                setWomensHealthPlan((plan) => ({
                                  ...plan,
                                  screeningNotes: event.target.value,
                                }))
                              }
                            />
                            <label>Clinician checklist</label>
                            {(womensHealthPlan.checklist || []).map((item, index) => (
                              <div className="dport-details-grid" key={item.id || index}>
                                <input
                                  type="text"
                                  className="dport-input"
                                  placeholder="Care task, test, or follow-up action"
                                  value={item.label || ''}
                                  onChange={(event) =>
                                    setWomensHealthPlan((plan) => ({
                                      ...plan,
                                      checklist: (plan.checklist || []).map((entry, entryIndex) =>
                                        entryIndex === index
                                          ? { ...entry, label: event.target.value }
                                          : entry
                                      ),
                                    }))
                                  }
                                />
                                <button
                                  type="button"
                                  className="dport-btn"
                                  onClick={() =>
                                    setWomensHealthPlan((plan) => ({
                                      ...plan,
                                      checklist: (plan.checklist || []).filter(
                                        (_, entryIndex) => entryIndex !== index
                                      ),
                                    }))
                                  }
                                >
                                  Remove
                                </button>
                              </div>
                            ))}
                            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                              <button
                                type="button"
                                className="dport-btn"
                                onClick={() =>
                                  setWomensHealthPlan((plan) => ({
                                    ...plan,
                                    checklist: [
                                      ...(plan.checklist || []),
                                      {
                                        id: `${Date.now()}-${(plan.checklist || []).length}`,
                                        label: '',
                                        status: 'pending',
                                      },
                                    ],
                                  }))
                                }
                              >
                                Add checklist item
                              </button>
                              <button
                                type="submit"
                                className="dport-btn"
                                disabled={
                                  womensHealthPlanSaving ||
                                  ['Cancelled', 'Missed'].includes(selectedConsultation.status)
                                }
                              >
                                {womensHealthPlanSaving
                                  ? 'Saving care plan...'
                                  : 'Save Women’s Health care plan'}
                              </button>
                            </div>
                          </form>
                        </>
                      ) : (
                        <div className="dport-empty">
                          This patient has not shared their wellness profile for this consultation, so the Women&apos;s Health care plan editor is unavailable.
                        </div>
                      )}
                    </div>
                  )}

                  {patientDetailTab === 'wellness' && (
                    <div className="dpd-tab-panel">
                      {selectedConsultation.shareWellnessData && pt ? (
                        <section className="dport-patient-profile" style={{ marginTop: 0 }}>
                          <h3>
                            <FiHeart aria-hidden="true" />
                            Consented Progressive Profile &amp; Daily Wellness Telemetry
                          </h3>
                          <div className="dport-patient-summary-grid">
                            <div className="dport-patient-summary-item">
                              <FiUser aria-hidden="true" />
                              <div>
                                <span>Patient</span>
                                <strong>{pt.displayName || pt.username} (@{pt.username})</strong>
                              </div>
                            </div>
                            <div className="dport-patient-summary-item">
                              <FiMail aria-hidden="true" />
                              <div>
                                <span>Contact</span>
                                <strong>{pt.mailid || 'Not provided'}</strong>
                              </div>
                            </div>
                            <div className="dport-patient-summary-item">
                              <FiCalendar aria-hidden="true" />
                              <div>
                                <span>Gender &amp; Age Range</span>
                                <strong>{pt.gender || q.gender || 'Not set'} • {q.ageGroup || 'Age not set'}</strong>
                              </div>
                            </div>
                            <div className="dport-patient-summary-item">
                              <FiTarget aria-hidden="true" />
                              <div>
                                <span>Life Stage &amp; Goal</span>
                                <strong>{q.lifeStage || 'General'} ({q.primaryGoal || 'Wellness'})</strong>
                              </div>
                            </div>
                            <div className="dport-patient-summary-item">
                              <FiCoffee aria-hidden="true" />
                              <div>
                                <span>Diet &amp; Allergies</span>
                                <strong>{q.dietaryPreference || 'Balanced'} • Allergies: {q.allergies || 'None'}</strong>
                              </div>
                            </div>
                            <div className="dport-patient-summary-item">
                              <FiActivity aria-hidden="true" />
                              <div>
                                <span>Fitness &amp; Mobility</span>
                                <strong>{q.fitnessLevel || 'Standard'} ({q.accessibilityNeeds || 'None'})</strong>
                              </div>
                            </div>
                            {pt.womensHealthData?.periodStart && (
                              <div className="dport-patient-summary-item">
                                <FiHeart aria-hidden="true" style={{ color: '#e11d48' }} />
                                <div>
                                  <span>Cycle &amp; Reproductive Health</span>
                                  <strong>
                                    Last Start: {pt.womensHealthData.periodStart}
                                    {pt.womensHealthData.periodEnd ? ` – ${pt.womensHealthData.periodEnd}` : ''}
                                    {' · Cycle: '}{pt.womensHealthData.cycleLength || 28}d
                                  </strong>
                                </div>
                              </div>
                            )}
                          </div>

                          <div className="dpd-day-banner">
                            <div>
                              <strong>Daily Wellness View</strong>
                              <span>Showing patient telemetry strictly for {formatDateKeyLabel(effectiveWellnessDate, todayKey)}</span>
                            </div>
                            <select
                              aria-label="Select wellness date"
                              className="dpd-day-select"
                              value={effectiveWellnessDate}
                              onChange={(event) => setSelectedWellnessDate(event.target.value)}
                            >
                              {availableWellnessDates.map((dateKey) => (
                                <option key={dateKey} value={dateKey}>
                                  {formatDateKeyLabel(dateKey, todayKey)}
                                </option>
                              ))}
                            </select>
                          </div>

                          <div className="dport-details-grid" style={{ marginTop: '14px' }}>
                            <div className="dport-detail-box">
                              <span>Calories &amp; Hydration ({formatDateKeyLabel(effectiveWellnessDate, todayKey)})</span>
                              <strong>{selectedDayMetrics.calories.toLocaleString()} kcal • {selectedDayMetrics.hydrationCups}/8 cups</strong>
                            </div>
                            <div className="dport-detail-box">
                              <span>Sleep, Steps &amp; Mood ({formatDateKeyLabel(effectiveWellnessDate, todayKey)})</span>
                              <strong>
                                {selectedDayMetrics.sleepHours}h • {selectedDayMetrics.steps.toLocaleString()} steps
                                {selectedDayMetrics.treadmillDistanceMeters > 0
                                  ? ` (${(selectedDayMetrics.treadmillDistanceMeters / 1000).toFixed(2)} km)`
                                  : ''}
                                {' • '}{selectedDayMetrics.mood}
                              </strong>
                            </div>
                          </div>

                          <div className="dport-details-grid dport-wellness-history">
                            <div className="dport-detail-box">
                              <span>Logged meals on {formatDateKeyLabel(effectiveWellnessDate, todayKey)}</span>
                              {selectedDayMeals.length > 0 ? (
                                selectedDayMeals.map((meal, index) => (
                                  <strong key={meal.id || `${meal.title}-${index}`}>
                                    {meal.title || 'Meal'} · {meal.kcal ?? '—'} kcal
                                    {meal.time ? ` · ${meal.time}` : ''}
                                  </strong>
                                ))
                              ) : (
                                <span className="dpd-empty-inline">No meals logged on this day.</span>
                              )}
                            </div>
                            <div className="dport-detail-box">
                              <span>Recent daily wellness history</span>
                              {recentDailyHistory.length > 0 ? (
                                recentDailyHistory.map((day) => (
                                  <strong key={day.date}>
                                    {day.date}: {Number(day.steps ?? 0).toLocaleString()} steps · {Number(day.calories ?? 0).toLocaleString()} kcal ·
                                    {' '}{day.hydrationCups ?? 0} cups · {day.sleepHours ?? 0}h sleep
                                  </strong>
                                ))
                              ) : (
                                <span className="dpd-empty-inline">No archived daily snapshots yet.</span>
                              )}
                            </div>
                          </div>
                        </section>
                      ) : (
                        <div className="dport-empty dport-patient-consent-note">
                          This patient chose not to share their extended wellness logs for this consultation.
                        </div>
                      )}

                      <section className="dport-expanded-section dport-records-section">
                        <h3>Patient-shared medical records</h3>
                        {!selectedConsultation.shareMedicalRecords ? (
                          <p className="dport-sub">
                            The patient has not enabled medical-record sharing for this appointment.
                          </p>
                        ) : selectedConsultation.patientRecords?.length ? (
                          <div className="dport-details-grid">
                            {selectedConsultation.patientRecords.map((record) => (
                              <div className="dport-detail-box" key={record._id}>
                                <span>{record.category} · {new Date(record.createdAt).toLocaleDateString()}</span>
                                <strong>{record.originalName}</strong>
                                {record.notes && <span>{record.notes}</span>}
                                <button
                                  type="button"
                                  className="dport-btn"
                                  onClick={() => handleDownloadSharedRecord(record)}
                                >
                                  Open PDF
                                </button>
                              </div>
                            ))}
                          </div>
                        ) : (
                          <p className="dport-sub">The patient has not uploaded any records yet.</p>
                        )}
                      </section>
                    </div>
                  )}

                  {patientDetailTab === 'notes' && (
                    <div className="dpd-tab-panel">
                      {patientConsultations.length > 1 && (
                        <div className="dpd-consult-picker">
                          <label htmlFor="dpd-consult-select">Active consultation</label>
                          <select
                            id="dpd-consult-select"
                            className="dport-input"
                            value={selectedConsultation._id}
                            onChange={(event) => {
                              const picked = patientConsultations.find(
                                (item) => item._id === event.target.value
                              );
                              if (picked) handleSelectConsultation(picked);
                            }}
                          >
                            {patientConsultations.map((item) => (
                              <option key={item._id} value={item._id}>
                                {item.reason || 'Consultation'} — {formatShortDate(item.scheduledStart || item.createdAt)} ({item.status})
                              </option>
                            ))}
                          </select>
                        </div>
                      )}

                      <form
                        onSubmit={handleSaveClinicalNote}
                        className="dport-expanded-section dport-prescription-form dport-clinical-note-form"
                      >
                        <h3>Prescription &amp; clinical notes</h3>
                        <p className="dport-sub">
                          Consultation: <strong>{selectedConsultation.reason || 'General Consultation'}</strong> · {formatAppointmentTime(selectedConsultation)}
                        </p>
                        <label htmlFor="patient-prescription">
                          E-Prescription / Supplements for {patientDisplayName}
                        </label>
                        <input
                          id="patient-prescription"
                          type="text"
                          className="dport-input"
                          placeholder="e.g., Vitamin D3 2000 IU daily + Iron Bisglycinate 25mg"
                          value={prescription}
                          onChange={(event) => setPrescription(event.target.value)}
                        />
                        <label htmlFor="patient-clinical-note">
                          Lifestyle Suggestions &amp; Follow-up Instructions
                        </label>
                        <textarea
                          id="patient-clinical-note"
                          rows={4}
                          className="dport-textarea"
                          placeholder="Write consultation summary, lifestyle guidance, and follow-up plan..."
                          value={clinicalNote}
                          onChange={(event) => setClinicalNote(event.target.value)}
                        />
                        <button
                          type="submit"
                          className="dport-btn"
                          disabled={saving || ['Cancelled', 'Missed'].includes(selectedConsultation.status)}
                        >
                          {saving ? 'Saving to Patient Record...' : 'Save Prescription & Mark Done'}
                        </button>
                      </form>

                      <section className="dport-expanded-section dport-records-section">
                        <h3>Consultation history &amp; saved notes</h3>
                        <div className="dpd-notes-history">
                          {patientConsultations.map((item) => (
                            <div
                              key={item._id}
                              className={`dpd-note-history-card ${item._id === selectedConsultation._id ? 'selected' : ''}`}
                            >
                              <div className="dpd-note-history-head">
                                <strong>{item.reason || 'General Consultation'}</strong>
                                <span className={`dp-status-chip status-${item.status.toLowerCase()}`}>
                                  {item.status}
                                </span>
                              </div>
                              <small>
                                {formatShortDate(item.completedAt || item.scheduledStart || item.createdAt)}
                              </small>
                              {item.prescription && (
                                <p>
                                  <strong>Rx:</strong> {item.prescription}
                                </p>
                              )}
                              {item.clinicalNote ? (
                                <p>{item.clinicalNote}</p>
                              ) : (
                                <p className="dpd-empty-inline">No clinical note saved for this consultation.</p>
                              )}
                            </div>
                          ))}
                        </div>
                      </section>

                      <section className="dport-expanded-section dport-records-section">
                        <h3>Patient-shared medical records</h3>
                        {!selectedConsultation.shareMedicalRecords ? (
                          <p className="dport-sub">
                            The patient has not enabled medical-record sharing for this appointment.
                          </p>
                        ) : selectedConsultation.patientRecords?.length ? (
                          <div className="dport-details-grid">
                            {selectedConsultation.patientRecords.map((record) => (
                              <div className="dport-detail-box" key={record._id}>
                                <span>{record.category} · {new Date(record.createdAt).toLocaleDateString()}</span>
                                <strong>{record.originalName}</strong>
                                {record.notes && <span>{record.notes}</span>}
                                <button
                                  type="button"
                                  className="dport-btn"
                                  onClick={() => handleDownloadSharedRecord(record)}
                                >
                                  Open PDF
                                </button>
                              </div>
                            ))}
                          </div>
                        ) : (
                          <p className="dport-sub">The patient has not uploaded any records yet.</p>
                        )}
                      </section>
                    </div>
                  )}
                </section>
              </div>
            </div>
          )}
        </>
      )}

      {activeSection === 'appointments' && (
        <>
          <div className="dp-section-header">
            <div>
              <h1>Appointments</h1>
              <p>Manage weekly availability, schedule appointments, launch live calls, and update consultation times.</p>
            </div>
            <div className="dport-appointment-actions">
              <button
                type="button"
                className="dport-btn dport-schedule-pill-btn"
                onClick={openNewAppointmentForm}
              >
                <FiCalendar size={15} />
                <span>Schedule for patient</span>
              </button>
              <button
                type="button"
                className="dp-outline-btn"
                onClick={() => void fetchConsultations()}
              >
                <FiRefreshCw size={13} />
                <span>Refresh</span>
              </button>
            </div>
          </div>

          <section id="appointment-availability" className="dp-surface-card dport-availability-card">
            <div className="dport-availability-overview">
              <div className="dport-availability-summary">
                <span className="dport-availability-icon" aria-hidden="true">
                  <FiCalendar />
                </span>
                <div className="dport-availability-summary-copy">
                  <h2>Appointment availability</h2>
                  <p>Manage when patients can book a consultation with you.</p>
                </div>
              </div>
              <div className="dport-availability-facts">
                <span>{availability.slotDurationMinutes}-minute appointments</span>
                <span>{availabilitySummary.length ? `${availabilitySummary.length} days available` : 'No hours set'}</span>
                <span>{availability.timeZone}</span>
              </div>
              {availabilitySummary.length > 0 ? (
                <div className="dport-availability-preview" aria-label="Weekly availability preview">
                  {availabilitySummary.slice(0, 3).map((day) => (
                    <span className="dport-availability-preview-day" key={day.dayName}>
                      <strong>{day.dayName.slice(0, 3)}</strong>
                      {day.windows.join(' · ')}
                    </span>
                  ))}
                  {availabilitySummary.length > 3 && (
                    <span className="dport-availability-more">
                      +{availabilitySummary.length - 3} more
                    </span>
                  )}
                </div>
              ) : (
                <p className="dport-availability-empty">
                  No weekly hours are published yet. Add your available days and times to let patients book.
                </p>
              )}
              <button
                type="button"
                className="dport-full-details-toggle dport-availability-toggle"
                aria-expanded={showFullAvailabilityDetails}
                onClick={() => setShowFullAvailabilityDetails((current) => !current)}
              >
                <span>
                  {showFullAvailabilityDetails
                    ? 'Hide availability details'
                    : availabilitySummary.length
                      ? 'View full availability'
                      : 'Set availability'}
                </span>
                {showFullAvailabilityDetails ? <FiChevronUp aria-hidden="true" /> : <FiArrowRight aria-hidden="true" />}
              </button>
            </div>

            {availabilityNotice && (
              <p className="dport-availability-notice" role="status">{availabilityNotice}</p>
            )}

            {showFullAvailabilityDetails && (
              <form
                className="dport-expanded-details dport-availability-form"
                onSubmit={saveAvailability}
              >
                <div className="dport-details-grid">
                  <label className="dport-detail-box">
                    <span>Appointment length</span>
                    <select
                      className="dport-input"
                      value={availability.slotDurationMinutes}
                      onChange={(event) =>
                        setAvailability((current) => ({
                          ...current,
                          slotDurationMinutes: Number(event.target.value),
                        }))
                      }
                    >
                      {[15, 30, 45, 60].map((minutes) => (
                        <option key={minutes} value={minutes}>{minutes} minutes</option>
                      ))}
                    </select>
                  </label>
                </div>
                <p className="dport-sub">
                  Detected timezone: <strong>{availability.timeZone}</strong>. Appointment times are shown in each viewer&apos;s local timezone.
                </p>
                <div className="dport-weekly-availability">
                  {WEEKDAYS.map((dayName, day) => {
                    const windows = weeklyAvailability.filter((item) => item.day === day);
                    return (
                      <div key={dayName} className="dport-availability-day">
                        <label>
                          <input
                            type="checkbox"
                            checked={windows.length > 0}
                            onChange={() => toggleAvailabilityDay(day)}
                          />{' '}
                          {dayName}
                        </label>
                        <div className="dport-availability-windows">
                          {windows.map((window, index) => (
                            <div key={`${day}-${index}`} className="dport-availability-window">
                              <input
                                type="time"
                                className="dport-input"
                                value={window.start}
                                onChange={(event) => updateAvailabilityWindow(day, index, 'start', event.target.value)}
                                aria-label={`${dayName} availability start`}
                              />
                              <span>to</span>
                              <input
                                type="time"
                                className="dport-input"
                                value={window.end}
                                onChange={(event) => updateAvailabilityWindow(day, index, 'end', event.target.value)}
                                aria-label={`${dayName} availability end`}
                              />
                              <button
                                type="button"
                                className="dport-btn"
                                onClick={() => removeAvailabilityWindow(day, index)}
                              >
                                Remove
                              </button>
                            </div>
                          ))}
                          {windows.length > 0 && windows.length < 3 && (
                            <button
                              type="button"
                              className="dport-btn"
                              onClick={() => addAvailabilityWindow(day)}
                            >
                              Add hours window / break
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
                <button type="submit" className="dport-btn dport-btn-save-avail" disabled={availabilitySaving}>
                  <FiCheckCircle size={16} aria-hidden="true" />
                  {availabilitySaving ? 'Saving…' : 'Save Availability'}
                </button>
              </form>
            )}
          </section>

          {showNewAppointmentForm && (
            <div className="dport-new-appointment-card">
              <div className="dport-new-appointment-card-header">
                <div className="dport-form-header-badge">
                  <FiCalendar size={18} />
                </div>
                <h3>Schedule a new appointment</h3>
              </div>

              <div className="dport-form-field">
                <div className="dport-field-label-row">
                  <div className="dport-field-icon-badge"><FiUser size={15} /></div>
                  <label htmlFor="new-appointment-patient">Patient</label>
                </div>
                <input
                  id="new-appointment-patient"
                  className="dport-styled-input"
                  list="known-appointment-patients"
                  value={newAppointmentPatient}
                  onChange={(event) => setNewAppointmentPatient(event.target.value)}
                  placeholder="Enter the patient’s username"
                />
                <datalist id="known-appointment-patients">
                  {knownPatients.map((patient) => (
                    <option key={patient.username} value={patient.username} label={patient.label} />
                  ))}
                </datalist>
              </div>

              <div className="dport-form-field">
                <div className="dport-field-label-row">
                  <div className="dport-field-icon-badge"><FiClock size={15} /></div>
                  <label htmlFor="new-appointment-time">
                    Appointment date &amp; time ({getDetectedTimeZone()})
                  </label>
                </div>
                <input
                  id="new-appointment-time"
                  type="datetime-local"
                  className="dport-styled-input"
                  value={newAppointmentStart}
                  min={minDateTimeLocal}
                  onChange={(event) => setNewAppointmentStart(event.target.value)}
                />
              </div>

              <div className="dport-form-field">
                <div className="dport-field-label-row">
                  <div className="dport-field-icon-badge"><FiMessageSquare size={15} /></div>
                  <label htmlFor="new-appointment-reason">Reason (optional)</label>
                </div>
                <input
                  id="new-appointment-reason"
                  className="dport-styled-input"
                  maxLength={500}
                  value={newAppointmentReason}
                  onChange={(event) => setNewAppointmentReason(event.target.value)}
                  placeholder="Consultation reason"
                />
              </div>

              <div className="dport-schedule-info-banner">
                <div className="dport-info-badge-circle"><FiInfo size={14} /></div>
                <span>
                  The patient will see this appointment. Sharing health details remains off until the patient consents.
                </span>
              </div>

              {newAppointmentNotice && (
                <p className="dport-sub" role="status">{newAppointmentNotice}</p>
              )}

              <div className="dport-schedule-form-actions">
                <button
                  type="button"
                  className="dport-btn dport-btn-save-appointment"
                  onClick={saveNewAppointment}
                  disabled={newAppointmentSaving || !newAppointmentPatient || !newAppointmentStart}
                >
                  <FiSave size={16} />
                  <span>{newAppointmentSaving ? 'Saving…' : 'Save appointment'}</span>
                </button>
                <button
                  type="button"
                  className="dport-btn-cancel-appointment"
                  onClick={() => setShowNewAppointmentForm(false)}
                  disabled={newAppointmentSaving}
                >
                  Cancel
                </button>
              </div>
            </div>
          )}

          <div className="dport-grid">
            <section className="dp-surface-card">
              <div className="dp-card-head">
                <h2>Patient Consultations ({visibleConsultations.length})</h2>
              </div>
              {liveUpdateNotice && (
                <p className="dport-sub" role="status">{liveUpdateNotice}</p>
              )}

              {loading ? (
                <div className="dport-empty">Loading consultations...</div>
              ) : filteredConsultations.length === 0 ? (
                <div className="dport-empty">
                  {normalizedSearch
                    ? 'No appointments match your search.'
                    : 'No consultations booked yet.'}
                </div>
              ) : (
                <>
                  {visibleConsultations.length === 0 && (
                    <p className="dport-sub">No active consultations.</p>
                  )}
                  {visibleConsultations.map((item) => (
                    <button
                      key={item._id}
                      type="button"
                      className={`dport-patient-row ${
                        selectedConsultation?._id === item._id ? 'active' : ''
                      }`}
                      onClick={() => handleSelectConsultation(item)}
                    >
                      <div className="dport-patient-card-header">
                        <div className="dport-patient-avatar-circle">
                          <span>🧑</span>
                        </div>
                        <strong className="dport-patient-card-name">
                          {item.patientAlias || item.patientDetails?.displayName || item.patientUsername}
                        </strong>
                      </div>
                      <div className="dport-patient-card-row">
                        <FiCalendar size={15} color="#35553D" style={{ flexShrink: 0 }} />
                        <span className="dport-patient-card-rowtext">
                          {formatAppointmentTime(item)} • {item.mode}
                        </span>
                        <span className={`dport-status-pill ${item.status.toLowerCase()}`} style={{ marginLeft: 'auto' }}>
                          {item.status === 'Scheduled' && <FiCheck size={13} />}
                          {getAppointmentStatusLabel(item.status)}
                        </span>
                      </div>
                      <div className="dport-patient-card-row">
                        <FiTag size={14} color="#35553D" style={{ flexShrink: 0 }} />
                        <span style={{ fontWeight: 600, color: '#17241A', fontSize: '13px' }}>
                          {item.reason || 'General consultation'}
                        </span>
                      </div>
                      {item.rescheduleHistory?.length > 0 && (
                        <div className="dport-patient-card-row">
                          <FiRotateCw size={14} color="#35553D" style={{ flexShrink: 0 }} />
                          <span style={{ color: '#4A564A', fontSize: '12px' }}>
                            Rescheduled from {formatShortDateTime(item.rescheduleHistory[item.rescheduleHistory.length - 1].previousStart)}
                          </span>
                        </div>
                      )}
                      {getAppointmentReminder(item, now) && (
                        <div className="dport-patient-card-reminder">
                          <FiClock size={13} style={{ color: 'var(--accent-warm)', flexShrink: 0 }} />
                          <span>{getAppointmentReminder(item, now)}</span>
                        </div>
                      )}
                    </button>
                  ))}

                  {archivedConsultations.length > 0 && (
                    <details className="dport-appointment-archive">
                      <summary>Archived appointments ({archivedConsultations.length})</summary>
                      {archivedConsultations.map((item) => (
                        <button
                          key={item._id}
                          type="button"
                          className={`dport-patient-row ${
                            selectedConsultation?._id === item._id ? 'active' : ''
                          }`}
                          onClick={() => handleSelectConsultation(item)}
                        >
                          <span>
                            <strong>{item.patientAlias || item.patientUsername}</strong>
                            <span className="dport-archive-time">
                              {formatAppointmentTime(item)} · {getAppointmentStatusLabel(item.status)}
                            </span>
                          </span>
                          <span className={`dport-status-pill ${item.status.toLowerCase()}`}>
                            {getAppointmentStatusLabel(item.status)}
                          </span>
                        </button>
                      ))}
                    </details>
                  )}

                  {cancelledConsultations.length > 0 && (
                    <details className="dport-appointment-archive">
                      <summary>Cancelled appointments ({cancelledConsultations.length})</summary>
                      {cancelledConsultations.map((item) => (
                        <button
                          key={item._id}
                          type="button"
                          className={`dport-patient-row ${
                            selectedConsultation?._id === item._id ? 'active' : ''
                          }`}
                          onClick={() => handleSelectConsultation(item)}
                        >
                          <span>
                            <strong>{item.patientAlias || item.patientUsername}</strong>
                            <span className="dport-archive-time">
                              {formatAppointmentTime(item)}
                            </span>
                          </span>
                          <span className="dport-status-pill cancelled">Cancelled</span>
                        </button>
                      ))}
                    </details>
                  )}
                </>
              )}
            </section>

            <section className="dp-surface-card">
              {!selectedConsultation ? (
                <div className="dport-empty">
                  Select an appointment from the left to manage its schedule or start a video consultation.
                </div>
              ) : (
                <>
                  <div className="dport-patient-heading">
                    <div className="dport-patient-heading-main">
                      <span className="dport-patient-avatar" aria-hidden="true">
                        <FiUser />
                      </span>
                      <div className="dport-patient-heading-copy">
                        <h2>
                          {selectedConsultation.patientAlias || pt?.displayName || selectedConsultation.patientUsername}
                        </h2>
                        <p className="dport-patient-meta">
                          <span>
                            Slot: <strong>{formatAppointmentTime(selectedConsultation)}</strong>
                          </span>
                          <span>Reason: <strong>{selectedConsultation.reason}</strong></span>
                        </p>
                      </div>
                    </div>
                    <div className="dport-patient-heading-actions">
                      <span className={`dport-status-pill ${selectedConsultation.status.toLowerCase()}`}>
                        {selectedConsultation.status === 'Scheduled'
                          ? 'Upcoming'
                          : getAppointmentStatusLabel(selectedConsultation.status)}
                      </span>
                      {ACTIVE_APPOINTMENT_STATUSES.includes(selectedConsultation.status) && (
                        <button
                          type="button"
                          className="dport-btn dport-call-btn"
                          onClick={() => void joinAppointment(selectedConsultation)}
                        >
                          <FiVideo aria-hidden="true" />
                          Launch Video &amp; Voice Call
                        </button>
                      )}
                      <button
                        type="button"
                        className="dp-outline-btn"
                        onClick={() => navigate('/doctor-portal/patients')}
                      >
                        View Patient Chart
                      </button>
                    </div>
                  </div>

                  <section className="dport-expanded-section dport-appointment-management" style={{ marginTop: '14px' }}>
                    <div className="dport-mgmt-header">
                      <div className="dport-mgmt-icon-badge"><FiCalendar size={20} /></div>
                      <span className="dport-mgmt-label">Appointment Management</span>
                    </div>

                    {selectedConsultation.status !== 'Ongoing' && (
                      <div className="dport-reschedule-section">
                        {!editingAppointmentTime ? (
                          <button type="button" className="dport-btn" onClick={openReschedule}>
                            {selectedConsultation.status === 'Requested'
                              ? 'Set requested appointment time'
                              : ['Completed', 'Cancelled'].includes(selectedConsultation.status)
                                ? 'Edit / reopen appointment time'
                                : 'Change consultation time'}
                          </button>
                        ) : (
                          <div className="dport-time-editor">
                            <label className="dport-mgmt-editor-label" htmlFor="reschedule-start">
                              {selectedConsultation.status === 'Requested'
                                ? 'Choose a time for this patient request'
                                : 'Choose an available time'} ({getDetectedTimeZone()})
                            </label>
                            <input
                              id="reschedule-start"
                              type="datetime-local"
                              className="dport-mgmt-input"
                              value={rescheduleStart}
                              onChange={(event) => setRescheduleStart(event.target.value)}
                            />
                            <button
                              type="button"
                              className="dport-mgmt-btn-confirm"
                              onClick={saveReschedule}
                              disabled={!rescheduleStart}
                            >
                              <FiCalendar size={17} />
                              {selectedConsultation.status === 'Requested'
                                ? 'Confirm appointment time'
                                : 'Save new time'}
                            </button>
                            <button
                              type="button"
                              className="dport-mgmt-btn-cancel"
                              onClick={() => setEditingAppointmentTime(false)}
                            >
                              Cancel
                            </button>
                            <div className="dport-mgmt-info-box">
                              <FiInfo size={18} color="#2D4C3B" className="dport-mgmt-info-icon" />
                              <p className="dport-mgmt-info-text">
                                Set the date and time directly. The system prevents past times and overlapping active appointments.
                              </p>
                            </div>
                          </div>
                        )}
                        {rescheduleNotice && <p className="dport-sub" role="status">{rescheduleNotice}</p>}
                      </div>
                    )}

                    {selectedConsultation.status !== 'Missed' && (
                      <form
                        onSubmit={handleUpdateAppointmentStatus}
                        className="dport-appointment-status-form"
                      >
                        <label htmlFor="consultation-status">Appointment status</label>
                        <select
                          id="consultation-status"
                          className="dport-input"
                          value={nextStatus}
                          onChange={(event) => setNextStatus(event.target.value)}
                        >
                          <option value="">Choose a status</option>
                          <option value="Scheduled" disabled={selectedConsultation.status === 'Scheduled'}>Scheduled</option>
                          <option value="Pending" disabled={selectedConsultation.status === 'Pending'}>Pending</option>
                          <option value="Ongoing" disabled={selectedConsultation.status === 'Ongoing'}>Ongoing</option>
                          <option value="Completed" disabled={selectedConsultation.status === 'Completed'}>Done</option>
                          <option value="Cancelled" disabled={selectedConsultation.status === 'Cancelled'}>Cancelled</option>
                        </select>
                        <button
                          type="submit"
                          className={nextStatus === 'Cancelled' ? 'dport-btn-danger' : 'dport-btn'}
                          disabled={statusSaving || !nextStatus}
                        >
                          {statusSaving
                            ? 'Updating status…'
                            : nextStatus === 'Cancelled'
                              ? 'Cancel appointment'
                              : 'Update status'}
                        </button>
                      </form>
                    )}

                    <div className="dport-appointment-actions" style={{ marginTop: '12px' }}>
                      {['Completed', 'Missed'].includes(selectedConsultation.status) && (
                        <button
                          type="button"
                          className="dport-btn"
                          onClick={handleArchiveAppointment}
                          disabled={archiveSaving}
                        >
                          {archiveSaving
                            ? 'Saving…'
                            : selectedConsultation.doctorArchivedAt
                              ? 'Restore from archive'
                              : 'Archive appointment'}
                        </button>
                      )}
                      {['Completed', 'Missed', 'Cancelled'].includes(selectedConsultation.status) && (
                        <button
                          type="button"
                          className="dport-btn-danger"
                          onClick={handleDeleteAppointment}
                          disabled={deleteSaving}
                        >
                          {deleteSaving ? 'Deleting…' : 'Delete appointment'}
                        </button>
                      )}
                    </div>

                    {selectedConsultation.statusHistory?.length > 0 && (
                      <details className="dport-status-history">
                        <summary>Appointment changes ({selectedConsultation.statusHistory.length})</summary>
                        {selectedConsultation.statusHistory.slice(-5).reverse().map((change, index) => (
                          <div key={`${change.changedAt}-${index}`}>
                            {getAppointmentStatusLabel(change.previousStatus)} → {getAppointmentStatusLabel(change.nextStatus)}
                            {' · '}
                            {formatLocalDateTime(change.changedAt)}
                          </div>
                        ))}
                      </details>
                    )}
                  </section>
                </>
              )}
            </section>
          </div>
        </>
      )}

      {activeSection === 'messages' && (
        <>
          <div className="dp-section-header">
            <div>
              <h1>Messages</h1>
              <p>Direct two-way messaging with the AURA platform administrator.</p>
            </div>
          </div>
          <ContactAdminPanel role="doctor" title="Contact Administrator" />
        </>
      )}

      {activeSection === 'reports' && (
        <>
          <div className="dp-section-header">
            <div>
              <h1>Reports &amp; Patient Reviews</h1>
              <p>Clinical activity breakdown, credentials overview, and all patient ratings &amp; feedback.</p>
            </div>
            <Link className="dp-outline-btn" to="/settings">
              Manage profile &amp; credentials
            </Link>
          </div>

          <div className="dp-credentials-strip">
            <span className="dp-soft-pill"><FiShield aria-hidden="true" /> {doctorProfile?.specialty || 'Verified Medical Specialist'}</span>
            <span className="dp-soft-pill">🎓 {doctorProfile?.qualifications || 'MBBS, MD'}</span>
            {doctorProfile?.licenseNumber && (
              <span className="dp-soft-pill">🪪 License: {doctorProfile.licenseNumber}</span>
            )}
          </div>

          <section className="dport-overview" aria-label="Practice metrics">
            <div className="dport-overview-card">
              <span className="dport-overview-icon" aria-hidden="true"><FiCalendar /></span>
              <div>
                <span className="dport-overview-label">Consultations</span>
                <strong>{consultations.length}</strong>
              </div>
            </div>
            <div className="dport-overview-card">
              <span className="dport-overview-icon" aria-hidden="true"><FiUsers /></span>
              <div>
                <span className="dport-overview-label">Patients</span>
                <strong>{patientCount}</strong>
              </div>
            </div>
            <div className="dport-overview-card">
              <span className="dport-overview-icon" aria-hidden="true"><FiClock /></span>
              <div>
                <span className="dport-overview-label">In progress</span>
                <strong>{activeConsultations}</strong>
              </div>
            </div>
            <div className="dport-overview-card">
              <span className="dport-overview-icon" aria-hidden="true"><FiCheckCircle /></span>
              <div>
                <span className="dport-overview-label">Completed</span>
                <strong>{completedConsultations}</strong>
              </div>
            </div>
            <div className="dport-overview-card">
              <span className="dport-overview-icon" aria-hidden="true"><FiAlertCircle /></span>
              <div>
                <span className="dport-overview-label">Missed</span>
                <strong>{missedConsultations}</strong>
              </div>
            </div>
          </section>

          <section className="dp-surface-card" aria-label="All patient ratings and feedback">
            <div className="dp-card-head">
              <div className="dp-card-title-group">
                <span className="dp-head-icon gold"><FiBarChart2 /></span>
                <h2>All Patient Ratings &amp; Feedback ({doctorFeedbacks.length})</h2>
              </div>
            </div>

            <div className="dp-rating-overview" style={{ marginBottom: '18px' }}>
              <div className="dp-rating-big">
                <strong>
                  {ratingSummary.ratingCount > 0
                    ? ratingSummary.averageRating.toFixed(1)
                    : '0.0'}
                </strong>
                <div className="dp-gold-stars" aria-hidden="true">
                  {'★'.repeat(Math.round(ratingSummary.averageRating || 0))}
                  {'☆'.repeat(Math.max(0, 5 - Math.round(ratingSummary.averageRating || 0)))}
                </div>
                <span>
                  {ratingSummary.ratingCount} review{ratingSummary.ratingCount === 1 ? '' : 's'}
                </span>
              </div>

              <div className="dp-rating-bars">
                {ratingBreakdown.map((row) => (
                  <div key={row.star} className="dp-bar-row">
                    <span className="dp-bar-label">{row.star} ★</span>
                    <div className="dp-bar-track">
                      <div className="dp-bar-fill" style={{ width: `${row.pct}%` }} />
                    </div>
                    <span className="dp-bar-pct">{row.pct}%</span>
                  </div>
                ))}
              </div>
            </div>

            {doctorFeedbacks.length === 0 ? (
              <div className="dport-empty">
                No patient ratings or feedback have been submitted yet.
              </div>
            ) : (
              <div className="dport-feedback-list" style={{ maxHeight: 'none' }}>
                {doctorFeedbacks.map((item) => (
                  <article key={item._id} className="dport-feedback-item">
                    <div className="dport-feedback-item-top">
                      <div>
                        <strong>{item.patientDisplayName || item.patientUsername}</strong>
                        <span className="dport-feedback-user">@{item.patientUsername}</span>
                      </div>
                      <span className="dport-feedback-stars" aria-label={`${item.rating} out of 5 stars`}>
                        {'★'.repeat(item.rating)}{'☆'.repeat(Math.max(0, 5 - item.rating))} ({item.rating}/5)
                      </span>
                    </div>
                    <p className="dport-feedback-body">
                      {item.feedback || 'Rated without written comment.'}
                    </p>
                    <span className="dport-feedback-date">
                      {item.updatedAt ? new Date(item.updatedAt).toLocaleDateString() : ''}
                    </span>
                  </article>
                ))}
              </div>
            )}
          </section>
        </>
      )}

      {activeVideoCall && (
        <VideoConsultation
          roomId={activeVideoCall._id}
          role="doctor"
          username={doctorUsername}
          displayName={doctorProfile?.displayName || doctorProfile?.name || `Dr. ${doctorUsername}`}
          consultationDetails={activeVideoCall}
          onClose={() => setActiveVideoCall(null)}
        />
      )}
    </div>
  );
}

export default DoctorPortal;
