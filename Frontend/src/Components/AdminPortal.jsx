import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import axios from 'axios';
import {
  FiAlertTriangle,
  FiArchive,
  FiMail,
  FiRefreshCw,
  FiRotateCcw,
  FiSend,
  FiStar,
  FiTrash2,
} from 'react-icons/fi';
import { API_BASE } from '../config/api';
import './AdminPortal.css';

function getAdminSection(pathname) {
  if (pathname.startsWith('/admin-portal/doctors')) return 'doctors';
  if (pathname.startsWith('/admin-portal/consultations')) return 'consultations';
  if (pathname.startsWith('/admin-portal/feedback')) return 'feedback';
  if (pathname.startsWith('/admin-portal/messages')) return 'messages';
  return 'overview';
}

const SECTION_META = {
  overview: {
    title: 'Administrator Overview',
    subtitle: 'Monitor platform accounts, review open doctor reports, and jump into management sections.',
  },
  doctors: {
    title: 'Doctor Verification & Management',
    subtitle: 'Verify clinician credentials, inspect patient-submitted doctor reports, and permanently remove accounts when needed.',
  },
  consultations: {
    title: 'Consultations Overview',
    subtitle: 'Track scheduled, ongoing, completed, cancelled, and missed consultations across AURA.',
  },
  feedback: {
    title: 'Doctor Ratings & Patient Feedback',
    subtitle: 'Review verified patient ratings and written feedback submitted for clinicians.',
  },
  messages: {
    title: 'Messages',
    subtitle: 'Communicate directly with patients and doctors or remove completed conversation threads.',
  },
};

function getAdminAuthConfig() {
  const token =
    localStorage.getItem('aura_admin_access_token') ||
    localStorage.getItem('aura_medical_records_token');
  return { headers: token ? { Authorization: `Bearer ${token}` } : {} };
}

function formatConsultationDate(value) {
  if (!value) return 'Time not set';
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return 'Time not set';
  return parsed.toLocaleString(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  });
}

function AdminPortal() {
  const location = useLocation();
  const navigate = useNavigate();
  const activeSection = getAdminSection(location.pathname);

  const [overview, setOverview] = useState({
    users: [],
    doctors: [],
    removedDoctors: [],
    appointments: [],
    reports: [],
    feedbacks: [],
    counts: {},
  });
  const [messages, setMessages] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [actionNotice, setActionNotice] = useState({ type: '', text: '' });
  const [savingDoctor, setSavingDoctor] = useState('');
  const [removingDoctor, setRemovingDoctor] = useState('');
  const [restoringDoctor, setRestoringDoctor] = useState('');
  const [purgingDoctor, setPurgingDoctor] = useState('');
  const [updatingReportId, setUpdatingReportId] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('All');
  const [reportFilter, setReportFilter] = useState('All');
  const [reportFolder, setReportFolder] = useState('active');
  const [doctorViewTab, setDoctorViewTab] = useState('all');

  const [msgRole, setMsgRole] = useState('user');
  const [msgFolder, setMsgFolder] = useState('active');
  const [msgRecipient, setMsgRecipient] = useState('');
  const [msgSubject, setMsgSubject] = useState('');
  const [msgBody, setMsgBody] = useState('');
  const [msgSending, setMsgSending] = useState(false);
  const [msgDeleting, setMsgDeleting] = useState(false);
  const [msgArchivingThread, setMsgArchivingThread] = useState(false);
  const [busyMessageId, setBusyMessageId] = useState('');

  const fetchAdminData = useCallback(async ({ showSpinner = false } = {}) => {
    if (showSpinner) setLoading(true);
    setError('');
    try {
      const auth = getAdminAuthConfig();
      const [overviewRes, messagesRes] = await Promise.all([
        axios.get(`${API_BASE}/admin/overview`, auth),
        axios.get(`${API_BASE}/engagement/admin/messages`, auth),
      ]);
      const nextUsers = overviewRes.data?.users || [];
      const nextDoctors = overviewRes.data?.doctors || [];
      setOverview({
        users: nextUsers,
        doctors: nextDoctors,
        removedDoctors: overviewRes.data?.removedDoctors || [],
        appointments: overviewRes.data?.appointments || [],
        reports: overviewRes.data?.reports || [],
        feedbacks: overviewRes.data?.feedbacks || [],
        counts: overviewRes.data?.counts || {},
      });
      setMessages(messagesRes.data?.messages || []);
    } catch (requestError) {
      setError(
        requestError.response?.data?.error ||
          'Could not load the admin portal. Sign out and sign in again if your session has changed.'
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void fetchAdminData();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [fetchAdminData]);

  useEffect(() => {
    const handleTopSearch = (event) => {
      setSearchQuery(String(event.detail?.query || ''));
    };
    window.addEventListener('aura-admin-search', handleTopSearch);
    return () => {
      window.removeEventListener('aura-admin-search', handleTopSearch);
    };
  }, []);

  const updateDoctorVerification = async (doctor) => {
    setSavingDoctor(doctor.username);
    setError('');
    setActionNotice({ type: '', text: '' });
    try {
      const response = await axios.patch(
        `${API_BASE}/admin/doctors/${encodeURIComponent(doctor.username)}/verification`,
        { verifiedDoctor: !doctor.verifiedDoctor },
        getAdminAuthConfig()
      );
      const savedDoctor = response.data.doctor;
      setOverview((current) => ({
        ...current,
        doctors: current.doctors.map((item) =>
          item.username === savedDoctor.username
            ? { ...item, ...savedDoctor }
            : item
        ),
        counts: {
          ...current.counts,
          verifiedDoctors: current.doctors.reduce(
            (total, item) =>
              total +
              (item.username === savedDoctor.username
                ? Number(savedDoctor.verifiedDoctor)
                : Number(item.verifiedDoctor)),
            0
          ),
        },
      }));
    } catch (requestError) {
      setError(requestError.response?.data?.error || 'Could not update doctor verification.');
    } finally {
      setSavingDoctor('');
    }
  };

  const handleRemoveDoctorPermanently = async (doctorUsername, doctorDisplayName) => {
    const label = doctorDisplayName || `Dr. ${doctorUsername}`;
    const confirmed = window.confirm(
      `Remove ${label} (@${doctorUsername}) from AURA? Their active consultations will be cancelled, their admin chat will be cleared, and they cannot sign in unless you restore the account.`
    );
    if (!confirmed) return;

    setRemovingDoctor(doctorUsername);
    setError('');
    setActionNotice({ type: '', text: '' });
    try {
      const response = await axios.delete(
        `${API_BASE}/admin/doctors/${encodeURIComponent(doctorUsername)}`,
        getAdminAuthConfig()
      );
      setActionNotice({
        type: 'success',
        text: response.data?.message || `${label} has been removed.`,
      });
      await fetchAdminData();
      window.dispatchEvent(new Event('aura-admin-messages-updated'));
    } catch (requestError) {
      setActionNotice({
        type: 'error',
        text:
          requestError.response?.data?.error ||
          'Could not remove this doctor.',
      });
    } finally {
      setRemovingDoctor('');
    }
  };

  const handleRestoreDoctor = async (doctorUsername, doctorDisplayName) => {
    const label = doctorDisplayName || `Dr. ${doctorUsername}`;
    setRestoringDoctor(doctorUsername);
    setError('');
    setActionNotice({ type: '', text: '' });
    try {
      const response = await axios.post(
        `${API_BASE}/admin/doctors/${encodeURIComponent(doctorUsername)}/restore`,
        {},
        getAdminAuthConfig()
      );
      setActionNotice({
        type: 'success',
        text: response.data?.message || `${label} has been restored.`,
      });
      await fetchAdminData();
      window.dispatchEvent(new Event('aura-admin-messages-updated'));
    } catch (requestError) {
      setActionNotice({
        type: 'error',
        text: requestError.response?.data?.error || 'Could not restore this doctor account.',
      });
    } finally {
      setRestoringDoctor('');
    }
  };

  const handlePurgeDoctorPermanently = async (doctorUsername, doctorDisplayName) => {
    const label = doctorDisplayName || `Dr. ${doctorUsername}`;
    const confirmed = window.confirm(
      `Permanently purge ${label} (@${doctorUsername}) from the database? This cannot be undone and the account can no longer be restored.`
    );
    if (!confirmed) return;

    setPurgingDoctor(doctorUsername);
    setError('');
    setActionNotice({ type: '', text: '' });
    try {
      const response = await axios.delete(
        `${API_BASE}/admin/doctors/${encodeURIComponent(doctorUsername)}/permanent`,
        getAdminAuthConfig()
      );
      setActionNotice({
        type: 'success',
        text: response.data?.message || `${label} has been permanently deleted.`,
      });
      await fetchAdminData();
      window.dispatchEvent(new Event('aura-admin-messages-updated'));
    } catch (requestError) {
      setActionNotice({
        type: 'error',
        text: requestError.response?.data?.error || 'Could not permanently delete this doctor.',
      });
    } finally {
      setPurgingDoctor('');
    }
  };

  const handleArchiveReport = async (rep) => {
    const nextArchived = !rep.archived;
    setUpdatingReportId(rep._id);
    setActionNotice({ type: '', text: '' });
    try {
      const response = await axios.patch(
        `${API_BASE}/admin/reports/${encodeURIComponent(rep._id)}/archive`,
        { archived: nextArchived },
        getAdminAuthConfig()
      );
      const updated = response.data?.report;
      if (updated) {
        setOverview((current) => {
          const nextReports = current.reports.map((item) =>
            item._id === updated._id ? updated : item
          );
          return {
            ...current,
            reports: nextReports,
            counts: {
              ...current.counts,
              openReports: nextReports.filter((r) => r.status === 'Open' && !r.archived).length,
            },
          };
        });
      }
      setActionNotice({
        type: 'success',
        text: nextArchived ? 'Report moved to Archived.' : 'Report restored to Active.',
      });
      window.dispatchEvent(new Event('aura-admin-messages-updated'));
    } catch (requestError) {
      setActionNotice({
        type: 'error',
        text: requestError.response?.data?.error || 'Could not update report archive status.',
      });
    } finally {
      setUpdatingReportId('');
    }
  };

  const handleDeleteReport = async (rep) => {
    const confirmed = window.confirm(
      `Permanently delete this report for ${rep.doctorName || `Dr. ${rep.doctorUsername}`}?`
    );
    if (!confirmed) return;

    setUpdatingReportId(rep._id);
    setActionNotice({ type: '', text: '' });
    try {
      await axios.delete(
        `${API_BASE}/admin/reports/${encodeURIComponent(rep._id)}`,
        getAdminAuthConfig()
      );
      setOverview((current) => {
        const nextReports = current.reports.filter((item) => item._id !== rep._id);
        return {
          ...current,
          reports: nextReports,
          counts: {
            ...current.counts,
            openReports: nextReports.filter((r) => r.status === 'Open' && !r.archived).length,
          },
        };
      });
      setActionNotice({ type: 'success', text: 'Report deleted.' });
      window.dispatchEvent(new Event('aura-admin-messages-updated'));
    } catch (requestError) {
      setActionNotice({
        type: 'error',
        text: requestError.response?.data?.error || 'Could not delete this report.',
      });
    } finally {
      setUpdatingReportId('');
    }
  };

  const handleDismissReport = async (reportId) => {
    setUpdatingReportId(reportId);
    setActionNotice({ type: '', text: '' });
    try {
      const response = await axios.patch(
        `${API_BASE}/admin/reports/${encodeURIComponent(reportId)}`,
        { status: 'Dismissed' },
        getAdminAuthConfig()
      );
      const updated = response.data?.report;
      if (updated) {
        setOverview((current) => {
          const nextReports = current.reports.map((item) =>
            item._id === updated._id ? updated : item
          );
          return {
            ...current,
            reports: nextReports,
            counts: {
              ...current.counts,
              openReports: nextReports.filter((r) => r.status === 'Open').length,
            },
          };
        });
      }
      setActionNotice({ type: 'success', text: 'Report marked as dismissed.' });
      window.dispatchEvent(new Event('aura-admin-messages-updated'));
    } catch (requestError) {
      setActionNotice({
        type: 'error',
        text: requestError.response?.data?.error || 'Could not dismiss this report.',
      });
    } finally {
      setUpdatingReportId('');
    }
  };

  const handleJumpToMessage = (targetRole, username) => {
    setMsgRole(targetRole);
    setMsgRecipient(username);
    navigate('/admin-portal/messages');
  };

  const recipientOptions = useMemo(() => {
    if (msgRole === 'doctor') {
      return overview.doctors.map((doc) => ({
        username: doc.username,
        label: `Dr. ${doc.displayName || doc.username} (@${doc.username})`,
      }));
    }
    return overview.users
      .filter((u) => u.role === 'user')
      .map((user) => ({
        username: user.username,
        label: `${user.displayName || user.username} (@${user.username})`,
      }));
  }, [msgRole, overview.doctors, overview.users]);

  const effectiveRecipient =
    recipientOptions.some((opt) => opt.username === msgRecipient)
      ? msgRecipient
      : recipientOptions[0]?.username || '';

  const activeFolderMessages = useMemo(
    () => messages.filter((msg) => !(msg.archived ?? msg.archivedByAdmin)),
    [messages]
  );
  const archivedFolderMessages = useMemo(
    () => messages.filter((msg) => Boolean(msg.archived ?? msg.archivedByAdmin)),
    [messages]
  );
  const scopedMessages =
    msgFolder === 'archived' ? archivedFolderMessages : activeFolderMessages;

  const threadSummaries = useMemo(() => {
    const map = new Map();
    for (const msg of scopedMessages) {
      const key = `${msg.participantRole}:${msg.participantUsername}`;
      const existing = map.get(key);
      map.set(key, {
        key,
        participantRole: msg.participantRole,
        participantUsername: msg.participantUsername,
        participantDisplayName:
          msg.participantDisplayName ||
          (msg.participantRole === 'doctor'
            ? `Dr. ${msg.participantUsername}`
            : msg.participantUsername),
        lastBody: msg.body,
        lastSenderRole: msg.senderRole,
        lastAt: msg.createdAt,
        count: (existing?.count || 0) + 1,
      });
    }
    return [...map.values()].sort(
      (a, b) => new Date(b.lastAt || 0) - new Date(a.lastAt || 0)
    );
  }, [scopedMessages]);

  const activeThreadMessages = useMemo(() => {
    if (!effectiveRecipient) return [];
    return scopedMessages.filter(
      (msg) =>
        msg.participantRole === msgRole &&
        msg.participantUsername === effectiveRecipient
    );
  }, [scopedMessages, msgRole, effectiveRecipient]);

  const handleSendAdminMessage = async (event) => {
    event.preventDefault();
    if (!effectiveRecipient) {
      setActionNotice({ type: 'error', text: 'Select a patient or doctor recipient.' });
      return;
    }
    if (!msgBody.trim()) {
      setActionNotice({ type: 'error', text: 'Write a message before sending.' });
      return;
    }

    setMsgSending(true);
    setActionNotice({ type: '', text: '' });
    try {
      const response = await axios.post(
        `${API_BASE}/engagement/admin/messages`,
        {
          participantRole: msgRole,
          participantUsername: effectiveRecipient,
          subject: msgSubject.trim(),
          body: msgBody.trim(),
        },
        getAdminAuthConfig()
      );
      if (response.data?.message) {
        setMessages((prev) => [...prev, response.data.message]);
        window.dispatchEvent(new Event('aura-admin-messages-updated'));
      }
      setMsgFolder('active');
      setMsgSubject('');
      setMsgBody('');
      setActionNotice({
        type: 'success',
        text: `Message sent to ${msgRole === 'doctor' ? 'Dr. ' : ''}${effectiveRecipient}.`,
      });
    } catch (requestError) {
      setActionNotice({
        type: 'error',
        text: requestError.response?.data?.error || 'Could not send message.',
      });
    } finally {
      setMsgSending(false);
    }
  };

  const handleToggleArchiveAdminMessage = async (msg) => {
    const nextArchived = !(msg.archived ?? msg.archivedByAdmin);
    setBusyMessageId(msg._id);
    setActionNotice({ type: '', text: '' });
    try {
      await axios.patch(
        `${API_BASE}/engagement/admin/messages/${encodeURIComponent(msg._id)}/archive`,
        { archived: nextArchived },
        getAdminAuthConfig()
      );
      setMessages((prev) =>
        prev.map((item) =>
          item._id === msg._id
            ? { ...item, archived: nextArchived, archivedByAdmin: nextArchived }
            : item
        )
      );
      setActionNotice({
        type: 'success',
        text: nextArchived ? 'Message moved to Archive.' : 'Message restored to Inbox.',
      });
      window.dispatchEvent(new Event('aura-admin-messages-updated'));
    } catch (requestError) {
      setActionNotice({
        type: 'error',
        text: requestError.response?.data?.error || 'Could not update message archive status.',
      });
    } finally {
      setBusyMessageId('');
    }
  };

  const handleDeleteAdminSingleMessage = async (msg) => {
    const confirmed = window.confirm('Delete this message from the Admin Portal?');
    if (!confirmed) return;

    setBusyMessageId(msg._id);
    setActionNotice({ type: '', text: '' });
    try {
      await axios.delete(
        `${API_BASE}/engagement/admin/messages/${encodeURIComponent(msg._id)}`,
        getAdminAuthConfig()
      );
      setMessages((prev) => prev.filter((item) => item._id !== msg._id));
      setActionNotice({ type: 'success', text: 'Message deleted.' });
      window.dispatchEvent(new Event('aura-admin-messages-updated'));
    } catch (requestError) {
      setActionNotice({
        type: 'error',
        text: requestError.response?.data?.error || 'Could not delete this message.',
      });
    } finally {
      setBusyMessageId('');
    }
  };

  const handleToggleArchiveAdminConversation = async () => {
    if (!effectiveRecipient || activeThreadMessages.length === 0) return;
    const nextArchived = msgFolder === 'active';
    const label = msgRole === 'doctor' ? `Dr. ${effectiveRecipient}` : effectiveRecipient;

    setMsgArchivingThread(true);
    setActionNotice({ type: '', text: '' });
    try {
      const response = await axios.patch(
        `${API_BASE}/engagement/admin/messages/${encodeURIComponent(msgRole)}/${encodeURIComponent(effectiveRecipient)}/archive`,
        { archived: nextArchived },
        getAdminAuthConfig()
      );
      setMessages((prev) =>
        prev.map((msg) =>
          msg.participantRole === msgRole &&
          msg.participantUsername === effectiveRecipient
            ? { ...msg, archived: nextArchived, archivedByAdmin: nextArchived }
            : msg
        )
      );
      setActionNotice({
        type: 'success',
        text:
          response.data?.message ||
          (nextArchived
            ? `Conversation with ${label} archived.`
            : `Conversation with ${label} restored to inbox.`),
      });
      window.dispatchEvent(new Event('aura-admin-messages-updated'));
    } catch (requestError) {
      setActionNotice({
        type: 'error',
        text:
          requestError.response?.data?.error ||
          'Could not update conversation archive status.',
      });
    } finally {
      setMsgArchivingThread(false);
    }
  };

  const handleDeleteAdminConversation = async () => {
    if (!effectiveRecipient || activeThreadMessages.length === 0) return;
    const label = msgRole === 'doctor' ? `Dr. ${effectiveRecipient}` : effectiveRecipient;
    const scopeLabel = msgFolder === 'archived' ? 'archived messages' : 'active conversation';
    const confirmed = window.confirm(
      `Delete the ${scopeLabel} with ${label} from the Admin Portal?`
    );
    if (!confirmed) return;

    setMsgDeleting(true);
    setActionNotice({ type: '', text: '' });
    try {
      const response = await axios.delete(
        `${API_BASE}/engagement/admin/messages/${encodeURIComponent(msgRole)}/${encodeURIComponent(effectiveRecipient)}?scope=${encodeURIComponent(msgFolder)}`,
        getAdminAuthConfig()
      );
      setMessages((prev) =>
        prev.filter((msg) => {
          const sameThread =
            msg.participantRole === msgRole &&
            msg.participantUsername === effectiveRecipient;
          if (!sameThread) return true;
          const isArchived = Boolean(msg.archived ?? msg.archivedByAdmin);
          return msgFolder === 'archived' ? !isArchived : isArchived;
        })
      );
      setActionNotice({
        type: 'success',
        text: response.data?.message || `Conversation with ${label} deleted.`,
      });
      window.dispatchEvent(new Event('aura-admin-messages-updated'));
    } catch (requestError) {
      setActionNotice({
        type: 'error',
        text:
          requestError.response?.data?.error ||
          'Could not delete this conversation.',
      });
    } finally {
      setMsgDeleting(false);
    }
  };

  const normalizedQuery = searchQuery.trim().toLowerCase();

  const filteredDoctors = useMemo(() => {
    if (!normalizedQuery) return overview.doctors;
    return overview.doctors.filter((doctor) =>
      [doctor.displayName, doctor.username, doctor.mailid, doctor.specialty, doctor.qualifications]
        .filter(Boolean)
        .some((value) => String(value).toLowerCase().includes(normalizedQuery))
    );
  }, [overview.doctors, normalizedQuery]);

  const filteredPatients = useMemo(() => {
    const patients = overview.users.filter((user) => user.role === 'user');
    if (!normalizedQuery) return patients;
    return patients.filter((user) =>
      [user.displayName, user.username, user.mailid, user.gender]
        .filter(Boolean)
        .some((value) => String(value).toLowerCase().includes(normalizedQuery))
    );
  }, [overview.users, normalizedQuery]);

  const filteredAppointments = useMemo(() => {
    return (overview.appointments || []).filter((appt) => {
      if (statusFilter !== 'All' && appt.status !== statusFilter) return false;
      if (!normalizedQuery) return true;
      return [appt.patientUsername, appt.doctorUsername, appt.reason, appt.mode, appt.status]
        .filter(Boolean)
        .some((value) => String(value).toLowerCase().includes(normalizedQuery));
    });
  }, [overview.appointments, normalizedQuery, statusFilter]);

  const activeReportsCount = useMemo(
    () => (overview.reports || []).filter((rep) => !rep.archived).length,
    [overview.reports]
  );

  const archivedReportsCount = useMemo(
    () => (overview.reports || []).filter((rep) => Boolean(rep.archived)).length,
    [overview.reports]
  );

  const filteredReports = useMemo(() => {
    return (overview.reports || []).filter((rep) => {
      const isArchived = Boolean(rep.archived);
      if (reportFolder === 'archived' ? !isArchived : isArchived) return false;
      if (reportFilter !== 'All' && rep.status !== reportFilter) return false;
      if (!normalizedQuery) return true;
      return [rep.doctorUsername, rep.doctorName, rep.patientUsername, rep.reason, rep.status]
        .filter(Boolean)
        .some((value) => String(value).toLowerCase().includes(normalizedQuery));
    });
  }, [overview.reports, normalizedQuery, reportFilter, reportFolder]);

  const filteredRemovedDoctors = useMemo(() => {
    const list = overview.removedDoctors || [];
    if (!normalizedQuery) return list;
    return list.filter((doctor) =>
      [doctor.displayName, doctor.username, doctor.mailid, doctor.specialty]
        .filter(Boolean)
        .some((value) => String(value).toLowerCase().includes(normalizedQuery))
    );
  }, [overview.removedDoctors, normalizedQuery]);

  const filteredFeedbacks = useMemo(() => {
    if (!normalizedQuery) return overview.feedbacks || [];
    return (overview.feedbacks || []).filter((fb) =>
      [fb.doctorUsername, fb.doctorName, fb.patientUsername, fb.patientDisplayName, fb.feedback]
        .filter(Boolean)
        .some((value) => String(value).toLowerCase().includes(normalizedQuery))
    );
  }, [overview.feedbacks, normalizedQuery]);

  const activeDoctorSet = useMemo(
    () => new Set(overview.doctors.map((d) => d.username)),
    [overview.doctors]
  );

  const restorableDoctorSet = useMemo(
    () => new Set((overview.removedDoctors || []).map((d) => d.username)),
    [overview.removedDoctors]
  );

  const sectionMeta = SECTION_META[activeSection] || SECTION_META.overview;

  const renderDoctorReportsCard = () => (
    <section className="admin-card" aria-label="Doctor reports">
      <div className="admin-card-head">
        <h2 className="admin-icon-heading">
          <FiAlertTriangle aria-hidden="true" />
          <span>Doctor Reports ({filteredReports.length})</span>
        </h2>
        <div className="admin-msg-header-controls">
          <div className="admin-msg-role-tabs" role="tablist" aria-label="Report folder">
            <button
              type="button"
              role="tab"
              aria-selected={reportFolder === 'active'}
              className={`admin-role-tab ${reportFolder === 'active' ? 'active' : ''}`}
              onClick={() => setReportFolder('active')}
            >
              Active ({activeReportsCount})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={reportFolder === 'archived'}
              className={`admin-role-tab ${reportFolder === 'archived' ? 'active' : ''}`}
              onClick={() => setReportFolder('archived')}
            >
              Archived ({archivedReportsCount})
            </button>
          </div>
          <select
            className="admin-filter-select"
            value={reportFilter}
            onChange={(event) => setReportFilter(event.target.value)}
            aria-label="Filter reports by status"
          >
            <option value="All">All statuses</option>
            <option value="Open">Open</option>
            <option value="Doctor Removed">Doctor Removed</option>
            <option value="Dismissed">Dismissed</option>
          </select>
        </div>
      </div>

      {filteredReports.length === 0 ? (
        <p className="admin-empty-text">
          {reportFolder === 'archived'
            ? 'No archived reports.'
            : normalizedQuery || reportFilter !== 'All'
              ? 'No reports match the current filter.'
              : 'No doctor reports have been submitted.'}
        </p>
      ) : (
        <div className="admin-reports-list">
          {filteredReports.map((rep) => {
            const doctorStillExists = activeDoctorSet.has(rep.doctorUsername);
            const canRestoreDoctor = !doctorStillExists && restorableDoctorSet.has(rep.doctorUsername);
            const canArchiveOrDelete = !doctorStillExists || rep.status !== 'Open';
            const busyReport = updatingReportId === rep._id;
            return (
              <div key={rep._id} className="admin-report-row">
                <div className="admin-report-info">
                  <div className="admin-report-top">
                    <strong>{rep.doctorName || `Dr. ${rep.doctorUsername}`}</strong>
                    <span className="admin-row-meta">(@{rep.doctorUsername})</span>
                    <span className={`admin-report-badge status-${rep.status.toLowerCase().replace(/\s+/g, '-')}`}>
                      {rep.status}
                    </span>
                    {!doctorStillExists && (
                      <span className="admin-doc-unavailable">Doctor unavailable</span>
                    )}
                  </div>
                  <div className="admin-report-reason">{rep.reason}</div>
                  <div className="admin-row-meta">
                    Reported by <strong>@{rep.patientUsername}</strong> · {formatConsultationDate(rep.createdAt)}
                  </div>
                </div>
                <div className="admin-row-actions">
                  {doctorStillExists && (
                    <button
                      type="button"
                      className="admin-danger-btn"
                      disabled={removingDoctor === rep.doctorUsername}
                      onClick={() =>
                        handleRemoveDoctorPermanently(
                          rep.doctorUsername,
                          rep.doctorName
                        )
                      }
                    >
                      <FiTrash2 aria-hidden="true" />
                      <span>
                        {removingDoctor === rep.doctorUsername
                          ? 'Removing...'
                          : 'Remove Doctor'}
                      </span>
                    </button>
                  )}
                  {canRestoreDoctor ? (
                    <button
                      type="button"
                      className="admin-restore-btn"
                      disabled={restoringDoctor === rep.doctorUsername}
                      onClick={() =>
                        handleRestoreDoctor(rep.doctorUsername, rep.doctorName)
                      }
                    >
                      <FiRotateCcw aria-hidden="true" />
                      <span>
                        {restoringDoctor === rep.doctorUsername
                          ? 'Restoring...'
                          : 'Restore Account'}
                      </span>
                    </button>
                  ) : !doctorStillExists ? (
                    <span className="admin-purged-pill">Permanently purged</span>
                  ) : null}
                  {rep.status === 'Open' && (
                    <button
                      type="button"
                      className="admin-clear-btn"
                      disabled={busyReport}
                      onClick={() => handleDismissReport(rep._id)}
                    >
                      {busyReport ? 'Saving...' : 'Dismiss'}
                    </button>
                  )}
                  {canArchiveOrDelete && (
                    <>
                      <button
                        type="button"
                        className="admin-archive-btn"
                        disabled={busyReport}
                        onClick={() => handleArchiveReport(rep)}
                      >
                        {rep.archived ? <FiRotateCcw aria-hidden="true" /> : <FiArchive aria-hidden="true" />}
                        <span>{rep.archived ? 'Unarchive' : 'Archive'}</span>
                      </button>
                      <button
                        type="button"
                        className="admin-danger-btn"
                        disabled={busyReport}
                        onClick={() => handleDeleteReport(rep)}
                      >
                        <FiTrash2 aria-hidden="true" />
                        <span>Delete</span>
                      </button>
                    </>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );

  const renderActiveDoctorsCard = (heading = 'Doctor accounts') => (
    <section className="admin-card">
      <h2>
        {heading} ({filteredDoctors.length})
      </h2>
      {filteredDoctors.map((doctor) => (
        <div key={doctor.username} className="admin-row">
          <div>
            <strong>Dr. {doctor.displayName || doctor.username}</strong>
            <div className="admin-row-meta">
              {doctor.specialty || 'No specialty'} · {doctor.mailid}
            </div>
            <div className="admin-row-rating">
              <FiStar aria-hidden="true" />
              <span>
                {doctor.ratingCount > 0
                  ? `${Number(doctor.averageRating).toFixed(1)} / 5 (${doctor.ratingCount} rating${doctor.ratingCount === 1 ? '' : 's'})`
                  : 'No ratings yet'}
              </span>
            </div>
          </div>
          <div className="admin-row-actions">
            <button
              type="button"
              className={`admin-approve-btn ${doctor.verifiedDoctor ? 'verified' : ''}`}
              disabled={savingDoctor === doctor.username}
              onClick={() => updateDoctorVerification(doctor)}
            >
              {savingDoctor === doctor.username
                ? 'Saving...'
                : doctor.verifiedDoctor
                  ? 'Verified'
                  : 'Approve'}
            </button>
            <button
              type="button"
              className="admin-clear-btn"
              onClick={() => handleJumpToMessage('doctor', doctor.username)}
            >
              Message
            </button>
            <button
              type="button"
              className="admin-danger-btn"
              disabled={removingDoctor === doctor.username}
              onClick={() =>
                handleRemoveDoctorPermanently(
                  doctor.username,
                  `Dr. ${doctor.displayName || doctor.username}`
                )
              }
            >
              {removingDoctor === doctor.username ? 'Removing...' : 'Remove / Ban'}
            </button>
          </div>
        </div>
      ))}
      {!loading && filteredDoctors.length === 0 && (
        <p className="admin-empty-text">
          {normalizedQuery ? 'No doctors match your search.' : 'No active doctor accounts yet.'}
        </p>
      )}
    </section>
  );

  const renderRemovedDoctorsCard = () => (
    <section className="admin-card" aria-label="Removed and banned doctors">
      <div className="admin-card-head">
        <h2>Removed / Banned Doctors ({filteredRemovedDoctors.length})</h2>
      </div>
      {filteredRemovedDoctors.map((doctor) => (
        <div key={doctor.username} className="admin-row">
          <div>
            <div className="admin-report-top">
              <strong>Dr. {doctor.displayName || doctor.username}</strong>
              <span className="admin-doc-unavailable">
                {doctor.removedByAdmin ? 'Banned / Removed by Admin' : 'Deleted by Doctor'}
              </span>
            </div>
            <div className="admin-row-meta">
              @{doctor.username} · {doctor.specialty || 'No specialty'} · {doctor.mailid}
            </div>
            <div className="admin-row-meta">
              {doctor.removedAt
                ? `Removed on ${formatConsultationDate(doctor.removedAt)}`
                : `Scheduled purge: ${formatConsultationDate(doctor.deletionScheduledFor)}`}
            </div>
          </div>
          <div className="admin-row-actions">
            <button
              type="button"
              className="admin-restore-btn"
              disabled={restoringDoctor === doctor.username}
              onClick={() =>
                handleRestoreDoctor(
                  doctor.username,
                  `Dr. ${doctor.displayName || doctor.username}`
                )
              }
            >
              <FiRotateCcw aria-hidden="true" />
              <span>
                {restoringDoctor === doctor.username ? 'Restoring...' : 'Restore Account'}
              </span>
            </button>
            <button
              type="button"
              className="admin-danger-btn"
              disabled={purgingDoctor === doctor.username}
              onClick={() =>
                handlePurgeDoctorPermanently(
                  doctor.username,
                  `Dr. ${doctor.displayName || doctor.username}`
                )
              }
            >
              <FiTrash2 aria-hidden="true" />
              <span>
                {purgingDoctor === doctor.username ? 'Deleting...' : 'Delete Permanently'}
              </span>
            </button>
          </div>
        </div>
      ))}
      {!loading && filteredRemovedDoctors.length === 0 && (
        <p className="admin-empty-text">
          {normalizedQuery
            ? 'No removed or banned doctor accounts match your search.'
            : 'No removed or banned doctor accounts pending restoration.'}
        </p>
      )}
    </section>
  );

  return (
    <div className="admin-container">
      <div className="admin-header">
        <div>
          <h1>{sectionMeta.title}</h1>
          <p>{sectionMeta.subtitle}</p>
        </div>
        <button
          type="button"
          onClick={() => fetchAdminData({ showSpinner: true })}
          className="admin-approve-btn admin-refresh-btn"
        >
          <FiRefreshCw size={13} aria-hidden="true" />
          <span>Refresh</span>
        </button>
      </div>

      {error && <div className="auth-alert auth-alert-error" role="alert">{error}</div>}
      {actionNotice.text && (
        <div
          className={`admin-notice ${actionNotice.type}`}
          role={actionNotice.type === 'error' ? 'alert' : 'status'}
        >
          {actionNotice.text}
        </div>
      )}

      {activeSection !== 'messages' && (
        <div className="admin-toolbar">
          <input
            type="search"
            className="admin-search-input"
            placeholder="Search patients, doctors, reports, feedbacks, specialties, or consultations..."
            value={searchQuery}
            onChange={(event) => setSearchQuery(event.target.value)}
            aria-label="Search accounts, reports, feedback, and consultations"
          />
          {searchQuery && (
            <button
              type="button"
              className="admin-clear-btn"
              onClick={() => setSearchQuery('')}
            >
              Clear
            </button>
          )}
        </div>
      )}

      {activeSection === 'overview' && (
        <>
          <div className="admin-stats-grid">
            <Link to="/admin-portal/messages" className="admin-stat-box admin-stat-link">
              <span>Patient accounts</span>
              <strong>{loading ? '...' : overview.counts.users || 0}</strong>
            </Link>
            <Link to="/admin-portal/doctors" className="admin-stat-box admin-stat-link">
              <span>Doctor accounts</span>
              <strong>{loading ? '...' : overview.counts.doctors || 0}</strong>
            </Link>
            <Link to="/admin-portal/doctors" className="admin-stat-box admin-stat-link">
              <span>Verified doctors</span>
              <strong>{loading ? '...' : overview.counts.verifiedDoctors || 0}</strong>
            </Link>
            <Link
              to="/admin-portal/doctors"
              className={`admin-stat-box admin-stat-link ${(overview.counts.openReports || 0) > 0 ? 'alert' : ''}`}
            >
              <span>Open doctor reports</span>
              <strong>{loading ? '...' : overview.counts.openReports || 0}</strong>
            </Link>
            <Link
              to="/admin-portal/doctors"
              onClick={() => setDoctorViewTab('removed')}
              className={`admin-stat-box admin-stat-link ${(overview.counts.removedDoctors || 0) > 0 ? 'alert' : ''}`}
            >
              <span>Removed / Banned</span>
              <strong>{loading ? '...' : overview.counts.removedDoctors || 0}</strong>
            </Link>
            <Link to="/admin-portal/feedback" className="admin-stat-box admin-stat-link">
              <span>Ratings &amp; feedback</span>
              <strong>{loading ? '...' : overview.counts.feedbackCount || 0}</strong>
            </Link>
            <Link to="/admin-portal/consultations" className="admin-stat-box admin-stat-link">
              <span>Consultations</span>
              <strong>{loading ? '...' : overview.counts.appointments || 0}</strong>
            </Link>
          </div>

          {filteredRemovedDoctors.length > 0 && renderRemovedDoctorsCard()}

          {renderDoctorReportsCard()}

          <div className="admin-grid">
            {renderActiveDoctorsCard('Doctor accounts')}

            <section className="admin-card">
              <h2>Patient accounts ({filteredPatients.length})</h2>
              {filteredPatients.map((user) => (
                <div key={user.username} className="admin-row">
                  <div>
                    <strong>{user.displayName || user.username}</strong>
                    <div className="admin-row-meta">{user.username} · {user.mailid}</div>
                  </div>
                  <div className="admin-row-actions">
                    <span className="admin-pill">{user.gender || 'Not specified'}</span>
                    <button
                      type="button"
                      className="admin-clear-btn"
                      onClick={() => handleJumpToMessage('user', user.username)}
                    >
                      Message
                    </button>
                  </div>
                </div>
              ))}
              {!loading && filteredPatients.length === 0 && (
                <p className="admin-empty-text">
                  {normalizedQuery ? 'No patients match your search.' : 'No patient accounts yet.'}
                </p>
              )}
            </section>
          </div>
        </>
      )}

      {activeSection === 'doctors' && (
        <>
          <div className="admin-msg-role-tabs" role="tablist" aria-label="Doctor account filter">
            <button
              type="button"
              role="tab"
              aria-selected={doctorViewTab === 'all'}
              className={`admin-role-tab ${doctorViewTab === 'all' ? 'active' : ''}`}
              onClick={() => setDoctorViewTab('all')}
            >
              All ({filteredDoctors.length + filteredRemovedDoctors.length})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={doctorViewTab === 'active'}
              className={`admin-role-tab ${doctorViewTab === 'active' ? 'active' : ''}`}
              onClick={() => setDoctorViewTab('active')}
            >
              Active Doctors ({filteredDoctors.length})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={doctorViewTab === 'removed'}
              className={`admin-role-tab ${doctorViewTab === 'removed' ? 'active' : ''}`}
              onClick={() => setDoctorViewTab('removed')}
            >
              Removed / Banned ({filteredRemovedDoctors.length})
            </button>
          </div>

          {doctorViewTab !== 'removed' && renderActiveDoctorsCard('Active Doctors')}

          {doctorViewTab !== 'active' && renderRemovedDoctorsCard()}

          {renderDoctorReportsCard()}
        </>
      )}

      {activeSection === 'feedback' && (
        <section className="admin-card" aria-label="Doctor ratings and patient feedbacks">
          <h2 className="admin-icon-heading">
            <FiStar aria-hidden="true" />
            <span>Doctor Ratings &amp; Patient Feedback ({filteredFeedbacks.length})</span>
          </h2>
          {filteredFeedbacks.length === 0 ? (
            <p className="admin-empty-text">
              {normalizedQuery
                ? 'No feedbacks match your search.'
                : 'No patient ratings or feedbacks submitted yet.'}
            </p>
          ) : (
            <div className="admin-feedback-grid">
              {filteredFeedbacks.map((fb) => (
                <article key={fb._id} className="admin-feedback-card">
                  <div className="admin-feedback-head">
                    <div>
                      <strong>{fb.doctorName || `Dr. ${fb.doctorUsername}`}</strong>
                      <div className="admin-row-meta">
                        By {fb.patientDisplayName || fb.patientUsername} (@{fb.patientUsername})
                      </div>
                    </div>
                    <span className="admin-feedback-stars">
                      {'★'.repeat(fb.rating)}{'☆'.repeat(Math.max(0, 5 - fb.rating))} ({fb.rating}/5)
                    </span>
                  </div>
                  <p className="admin-feedback-body">
                    {fb.feedback || 'Rated without written comment.'}
                  </p>
                  <div className="admin-row-meta">{formatConsultationDate(fb.updatedAt)}</div>
                </article>
              ))}
            </div>
          )}
        </section>
      )}

      {activeSection === 'messages' && (
        <section className="admin-card" aria-label="Admin messaging center">
          <div className="admin-card-head">
            <h2 className="admin-icon-heading">
              <FiMail aria-hidden="true" />
              <span>Contact Patients &amp; Doctors</span>
            </h2>
            <div className="admin-msg-header-controls">
              <div className="admin-msg-role-tabs" role="tablist" aria-label="Message folder">
                <button
                  type="button"
                  role="tab"
                  aria-selected={msgFolder === 'active'}
                  className={`admin-role-tab ${msgFolder === 'active' ? 'active' : ''}`}
                  onClick={() => setMsgFolder('active')}
                >
                  Inbox ({activeFolderMessages.length})
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={msgFolder === 'archived'}
                  className={`admin-role-tab ${msgFolder === 'archived' ? 'active' : ''}`}
                  onClick={() => setMsgFolder('archived')}
                >
                  Archived ({archivedFolderMessages.length})
                </button>
              </div>
              <div className="admin-msg-role-tabs">
                <button
                  type="button"
                  className={`admin-role-tab ${msgRole === 'user' ? 'active' : ''}`}
                  onClick={() => {
                    setMsgRole('user');
                    setMsgRecipient('');
                  }}
                >
                  Patients
                </button>
                <button
                  type="button"
                  className={`admin-role-tab ${msgRole === 'doctor' ? 'active' : ''}`}
                  onClick={() => {
                    setMsgRole('doctor');
                    setMsgRecipient('');
                  }}
                >
                  Doctors
                </button>
              </div>
            </div>
          </div>

          <div className="admin-msg-layout">
            <aside className="admin-msg-sidebar">
              <div className="admin-msg-sidebar-label">
                {msgFolder === 'archived' ? 'Archived conversations' : 'Recent conversations'} ({threadSummaries.length})
              </div>
              {threadSummaries.length === 0 ? (
                <p className="admin-empty-text">
                  {msgFolder === 'archived'
                    ? 'No archived conversations yet.'
                    : 'No conversations yet. Pick a recipient on the right to start one.'}
                </p>
              ) : (
                threadSummaries.map((thread) => {
                  const isSelected =
                    thread.participantRole === msgRole &&
                    thread.participantUsername === effectiveRecipient;
                  return (
                    <button
                      key={thread.key}
                      type="button"
                      className={`admin-thread-btn ${isSelected ? 'active' : ''}`}
                      onClick={() => {
                        setMsgRole(thread.participantRole);
                        setMsgRecipient(thread.participantUsername);
                      }}
                    >
                      <div className="admin-thread-top">
                        <strong>{thread.participantDisplayName}</strong>
                        <span className="admin-pill">
                          {thread.participantRole === 'doctor' ? 'Doctor' : 'Patient'}
                        </span>
                      </div>
                      <div className="admin-thread-preview">
                        {thread.lastSenderRole === 'admin' ? 'You: ' : ''}
                        {thread.lastBody}
                      </div>
                    </button>
                  );
                })
              )}
            </aside>

            <div className="admin-msg-main">
              <div className="admin-msg-recipient-bar">
                <label htmlFor="admin-msg-recipient">
                  {msgRole === 'doctor' ? 'Select Doctor' : 'Select Patient'}
                </label>
                <select
                  id="admin-msg-recipient"
                  className="admin-filter-select"
                  value={effectiveRecipient}
                  onChange={(event) => setMsgRecipient(event.target.value)}
                  disabled={recipientOptions.length === 0}
                >
                  {recipientOptions.length === 0 ? (
                    <option value="">No active accounts available</option>
                  ) : (
                    recipientOptions.map((opt) => (
                      <option key={opt.username} value={opt.username}>
                        {opt.label}
                      </option>
                    ))
                  )}
                </select>
                {activeThreadMessages.length > 0 && (
                  <div className="admin-msg-thread-actions">
                    <button
                      type="button"
                      className="admin-archive-btn"
                      disabled={msgArchivingThread}
                      onClick={handleToggleArchiveAdminConversation}
                    >
                      {msgFolder === 'archived' ? (
                        <FiRotateCcw aria-hidden="true" />
                      ) : (
                        <FiArchive aria-hidden="true" />
                      )}
                      <span>
                        {msgArchivingThread
                          ? 'Saving...'
                          : msgFolder === 'archived'
                            ? 'Unarchive'
                            : 'Archive'}
                      </span>
                    </button>
                    <button
                      type="button"
                      className="admin-danger-btn"
                      disabled={msgDeleting}
                      onClick={handleDeleteAdminConversation}
                    >
                      <FiTrash2 aria-hidden="true" />
                      <span>
                        {msgDeleting
                          ? 'Deleting...'
                          : msgFolder === 'archived'
                            ? 'Delete archived'
                            : 'Delete conversation'}
                      </span>
                    </button>
                  </div>
                )}
              </div>

              <div className="admin-msg-thread">
                {activeThreadMessages.length === 0 ? (
                  <p className="admin-empty-text">
                    {msgFolder === 'archived'
                      ? `No archived messages with this ${msgRole === 'doctor' ? 'doctor' : 'patient'}.`
                      : `No messages with this ${msgRole === 'doctor' ? 'doctor' : 'patient'} yet. Send the first message below.`}
                  </p>
                ) : (
                  activeThreadMessages.map((msg) => {
                    const isMine = msg.senderRole === 'admin';
                    const archived = Boolean(msg.archived ?? msg.archivedByAdmin);
                    const busy = busyMessageId === msg._id;
                    return (
                      <div
                        key={msg._id}
                        className={`admin-msg-bubble ${isMine ? 'mine' : 'other'}`}
                      >
                        <div className="admin-msg-bubble-meta">
                          <strong>{isMine ? 'Administrator (You)' : msg.senderDisplayName || msg.senderUsername}</strong>
                          <div className="admin-msg-bubble-meta-right">
                            <span>{formatConsultationDate(msg.createdAt)}</span>
                            <button
                              type="button"
                              className="admin-msg-icon-btn"
                              disabled={busy}
                              onClick={() => handleToggleArchiveAdminMessage(msg)}
                              title={archived ? 'Restore to inbox' : 'Archive message'}
                              aria-label={archived ? 'Restore message to inbox' : 'Archive message'}
                            >
                              {archived ? <FiRotateCcw size={12} /> : <FiArchive size={12} />}
                            </button>
                            <button
                              type="button"
                              className="admin-msg-icon-btn danger"
                              disabled={busy}
                              onClick={() => handleDeleteAdminSingleMessage(msg)}
                              title="Delete message"
                              aria-label="Delete message"
                            >
                              <FiTrash2 size={12} />
                            </button>
                          </div>
                        </div>
                        {msg.subject && <div className="admin-msg-subject">{msg.subject}</div>}
                        <div className="admin-msg-body">{msg.body}</div>
                      </div>
                    );
                  })
                )}
              </div>

              <form className="admin-msg-form" onSubmit={handleSendAdminMessage}>
                <input
                  type="text"
                  className="admin-search-input"
                  placeholder="Subject (optional)"
                  maxLength={140}
                  value={msgSubject}
                  onChange={(event) => setMsgSubject(event.target.value)}
                />
                <textarea
                  className="admin-msg-textarea"
                  rows={3}
                  maxLength={2000}
                  placeholder={`Write a message to ${effectiveRecipient ? (msgRole === 'doctor' ? `Dr. ${effectiveRecipient}` : effectiveRecipient) : 'the selected account'}...`}
                  value={msgBody}
                  onChange={(event) => setMsgBody(event.target.value)}
                />
                <div className="admin-msg-actions">
                  <button
                    type="submit"
                    className="admin-approve-btn"
                    disabled={msgSending || !effectiveRecipient || !msgBody.trim()}
                  >
                    <FiSend size={13} aria-hidden="true" style={{ marginRight: '6px', verticalAlign: 'middle' }} />
                    {msgSending ? 'Sending...' : 'Send Message'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        </section>
      )}

      {activeSection === 'consultations' && (
        <section className="admin-card">
          <div className="admin-card-head">
            <h2>Consultations overview ({filteredAppointments.length})</h2>
            <select
              className="admin-filter-select"
              value={statusFilter}
              onChange={(event) => setStatusFilter(event.target.value)}
              aria-label="Filter consultations by status"
            >
              <option value="All">All statuses</option>
              <option value="Requested">Requested</option>
              <option value="Scheduled">Scheduled</option>
              <option value="Pending">Pending</option>
              <option value="Ongoing">Ongoing</option>
              <option value="Completed">Completed</option>
              <option value="Cancelled">Cancelled</option>
              <option value="Missed">Missed</option>
            </select>
          </div>

          {filteredAppointments.length > 0 ? (
            <div className="admin-table-wrap">
              <table className="admin-table">
                <thead>
                  <tr>
                    <th>Patient</th>
                    <th>Doctor</th>
                    <th>Scheduled Time</th>
                    <th>Mode &amp; Reason</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredAppointments.map((appt) => {
                    const doctorAvailable = activeDoctorSet.has(appt.doctorUsername);
                    const doctorRestorable =
                      !doctorAvailable && restorableDoctorSet.has(appt.doctorUsername);
                    return (
                      <tr key={appt._id}>
                        <td><strong>{appt.patientUsername}</strong></td>
                        <td>
                          <div className="admin-consult-doctor">
                            <span>Dr. {appt.doctorUsername}</span>
                            {!doctorAvailable && (
                              <span className="admin-doc-unavailable">Doctor unavailable</span>
                            )}
                            {doctorRestorable && (
                              <button
                                type="button"
                                className="admin-restore-inline-btn"
                                disabled={restoringDoctor === appt.doctorUsername}
                                onClick={() =>
                                  handleRestoreDoctor(
                                    appt.doctorUsername,
                                    `Dr. ${appt.doctorUsername}`
                                  )
                                }
                              >
                                <FiRotateCcw size={10} aria-hidden="true" />
                                <span>
                                  {restoringDoctor === appt.doctorUsername
                                    ? 'Restoring...'
                                    : 'Restore'}
                                </span>
                              </button>
                            )}
                          </div>
                        </td>
                        <td>{formatConsultationDate(appt.scheduledStart)}</td>
                        <td>
                          <div>{appt.mode || 'HD Video Consultation'}</div>
                          {appt.reason && <div className="admin-row-meta">{appt.reason}</div>}
                        </td>
                        <td>
                          <span className={`admin-status-badge status-${String(appt.status || '').toLowerCase()}`}>
                            {appt.status || 'Unknown'}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            !loading && (
              <p className="admin-empty-text">
                {normalizedQuery || statusFilter !== 'All'
                  ? 'No consultations match the current filter.'
                  : 'No consultations recorded yet.'}
              </p>
            )
          )}
        </section>
      )}
    </div>
  );
}

export default AdminPortal;
