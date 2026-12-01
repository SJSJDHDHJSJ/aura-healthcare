import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import axios from 'axios';
import { io } from 'socket.io-client';
import { API_BASE } from '../config/api';
import { FiActivity, FiCalendar, FiClock, FiFileText, FiFlag, FiHeart, FiSlash, FiStar, FiUser } from 'react-icons/fi';
import VideoConsultation from './VideoConsultation';
import './MeetADoctor.css';

const JOINABLE_APPOINTMENT_STATUSES = ['Scheduled', 'Pending', 'Ongoing'];

function getAppointmentStatusLabel(status) {
  return status === 'Completed' ? 'Done' : status;
}

function getAppointmentStatusColor(status) {
  if (status === 'Cancelled' || status === 'Missed') return '#be123c';
  if (status === 'Ongoing') return '#15803d';
  if (status === 'Pending') return '#a16207';
  if (status === 'Completed') return '#2f6f44';
  return undefined;
}

function getPatientAuthConfig() {
  const token = localStorage.getItem('aura_medical_records_token');
  return { headers: token ? { Authorization: `Bearer ${token}` } : {} };
}

function formatLocalDateTime(value) {
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  return `${new Intl.DateTimeFormat([], {
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZoneName: 'short',
  }).format(new Date(value))} (${timeZone})`;
}

function formatAppointmentTime(appointment) {
  if (appointment.status === 'Completed') {
    return appointment.completedAt
      ? `Completed on ${formatLocalDateTime(appointment.completedAt)}`
      : 'Completed (completion time not recorded)';
  }
  if (appointment.status === 'Cancelled') {
    return appointment.cancelledAt
      ? `Cancelled on ${formatLocalDateTime(appointment.cancelledAt)}`
      : 'Cancellation time not recorded';
  }
  if (!appointment.scheduledStart) return 'Time not set — contact your doctor';
  return formatLocalDateTime(appointment.scheduledStart);
}

function getAppointmentReminder(appointment) {
  if (!['Scheduled', 'Pending'].includes(appointment.status) || !appointment.scheduledStart) return '';
  const minutesUntil = Math.floor(
    (new Date(appointment.scheduledStart).getTime() - Date.now()) / 60000
  );
  if (minutesUntil < 0 || minutesUntil > 24 * 60) return '';
  if (minutesUntil <= 60) return 'Reminder: your appointment is within the next hour.';
  return 'Reminder: your appointment is within the next 24 hours.';
}

function canCancelPatientAppointment(appointment) {
  return (
    ['Scheduled', 'Pending'].includes(appointment.status) &&
    !appointment.patientJoinedAt &&
    !appointment.doctorJoinedAt &&
    (!appointment.scheduledStart ||
      new Date(appointment.scheduledStart).getTime() > Date.now())
  );
}

function MeetADoctor() {
  const patientUsername = localStorage.getItem('healthcare_user') || 'User';
  const selectedDoctorUsernameRef = useRef('');

  const [doctors, setDoctors] = useState([]);
  const [loadingDoctors, setLoadingDoctors] = useState(true);
  const [selectedSpecialty, setSelectedSpecialty] = useState('All');
  const [activeVideoCall, setActiveVideoCall] = useState(null);
  const [appointments, setAppointments] = useState([]);
  const [cancellingAppointmentId, setCancellingAppointmentId] = useState('');
  const [appointmentActionId, setAppointmentActionId] = useState('');
  const [cancelNotice, setCancelNotice] = useState({ type: '', text: '' });
  const [selectedDoctorUsername, setSelectedDoctorUsername] = useState('');
  const [availableSlots, setAvailableSlots] = useState([]);
  const [loadingSlots, setLoadingSlots] = useState(false);
  const [, setSelectedSlot] = useState('');
  const [bookingReason, setBookingReason] = useState(
    'General Wellness & Preventive Review'
  );
  const [shareWellnessData, setShareWellnessData] = useState(false);
  const [shareMedicalRecords, setShareMedicalRecords] = useState(false);
  const [bookingMessage, setBookingMessage] = useState('');
  const [myFeedbackByDoctor, setMyFeedbackByDoctor] = useState({});
  const [activeFeedbackDoctor, setActiveFeedbackDoctor] = useState('');
  const [feedbackRating, setFeedbackRating] = useState(5);
  const [feedbackText, setFeedbackText] = useState('');
  const [feedbackSaving, setFeedbackSaving] = useState(false);
  const [activeReportDoctor, setActiveReportDoctor] = useState('');
  const [reportReason, setReportReason] = useState('');
  const [reportSaving, setReportSaving] = useState(false);
  const [blockingDoctor, setBlockingDoctor] = useState('');
  const [doctorActionNotice, setDoctorActionNotice] = useState({ type: '', text: '' });

  useEffect(() => {
    selectedDoctorUsernameRef.current = selectedDoctorUsername;
  }, [selectedDoctorUsername]);

  const loadDoctorsAndAppointments = async () => {
    setLoadingDoctors(true);
    try {
      const authConfig = getPatientAuthConfig();
      const [docRes, apptRes, feedbackRes] = await Promise.all([
        axios.get(`${API_BASE}/doctors`, authConfig),
        axios.get(
          `${API_BASE}/appointments/patient/${patientUsername}`,
          authConfig
        ),
        axios.get(`${API_BASE}/engagement/feedback/my`, authConfig).catch(() => ({ data: { feedbacks: [] } })),
      ]);

      const dbDoctors = (docRes.data?.doctors || []).map((d) => ({
        username: d.username,
        name: `Dr. ${d.displayName || d.username}`,
        specialty: d.specialty || 'Internal Medicine & Preventive Care',
        qualifications: d.qualifications || 'MBBS, MD',
        consultationFee: d.consultationFee || '$45 / session',
        licenseNumber: d.licenseNumber || '',
        averageRating: Number(d.averageRating || 0),
        ratingCount: Number(d.ratingCount || 0),
        nextSlot: 'Available for Booking',
      }));

      const feedbackMap = {};
      for (const item of feedbackRes.data?.feedbacks || []) {
        feedbackMap[item.doctorUsername] = item;
      }

      setMyFeedbackByDoctor(feedbackMap);
      setDoctors(dbDoctors);
      setSelectedDoctorUsername((current) =>
        dbDoctors.some((item) => item.username === current)
          ? current
          : dbDoctors[0]?.username || ''
      );
      setAppointments(apptRes.data?.appointments || []);
    } catch {
      setDoctors([]);
      setAppointments([]);
    } finally {
      setLoadingDoctors(false);
    }
  };

  useEffect(() => {
    loadDoctorsAndAppointments();
    const refreshTimer = window.setInterval(loadDoctorsAndAppointments, 60 * 1000);
    return () => window.clearInterval(refreshTimer);
  }, [patientUsername]);

  useEffect(() => {
    const token = localStorage.getItem('aura_medical_records_token');
    if (!patientUsername || !token) return undefined;

    const socket = io(`${API_BASE}/appointment-updates`, { auth: { token } });
    socket.on('appointment-updated', async () => {
      try {
        const response = await axios.get(
          `${API_BASE}/appointments/patient/${encodeURIComponent(patientUsername)}`,
          getPatientAuthConfig()
        );
        setAppointments(response.data?.appointments || []);
      } catch (error) {
        setBookingMessage(
          error.response?.data?.error || 'Could not refresh your appointment updates.'
        );
      }
    });
    socket.on('doctor-availability-updated', async ({ doctorUsername }) => {
      if (doctorUsername !== selectedDoctorUsernameRef.current) return;
      try {
        const response = await axios.get(
          `${API_BASE}/doctors/${encodeURIComponent(doctorUsername)}/availability`
        );
        const slots = response.data?.slots || [];
        setAvailableSlots(slots);
        setSelectedSlot((current) =>
          slots.some((slot) => slot.scheduledStart === current) ? current : ''
        );
      } catch (error) {
        setBookingMessage(
          error.response?.data?.error || 'Could not refresh this doctor’s available times.'
        );
      }
    });
    return () => socket.disconnect();
  }, [patientUsername]);

  useEffect(() => {
    if (!selectedDoctorUsername) {
      setAvailableSlots([]);
      setSelectedSlot('');
      return undefined;
    }

    let active = true;
    setLoadingSlots(true);
    setAvailableSlots([]);
    setSelectedSlot('');
    axios
      .get(`${API_BASE}/doctors/${encodeURIComponent(selectedDoctorUsername)}/availability`)
      .then((response) => {
        if (active) setAvailableSlots(response.data?.slots || []);
      })
      .catch((error) => {
        if (active) {
          setBookingMessage(
            error.response?.data?.error || 'Could not load this doctor’s available times.'
          );
        }
      })
      .finally(() => {
        if (active) setLoadingSlots(false);
      });

    return () => {
      active = false;
    };
  }, [selectedDoctorUsername]);

  const filteredDoctors =
    selectedSpecialty === 'All'
      ? doctors
      : doctors.filter((d) => d.specialty.includes(selectedSpecialty));

  const handleBookAppointment = async (doc) => {
    setBookingMessage('');
    if (doc.username !== selectedDoctorUsername) {
      setSelectedDoctorUsername(doc.username);
      setBookingMessage('Choose this doctor, then send your consultation request.');
      return;
    }
    try {
      const res = await axios.post(`${API_BASE}/appointments/book`, {
        patientUsername,
        doctorUsername: doc.username,
        doctorName: doc.name,
        specialty: doc.specialty,
        reason: bookingReason.trim() || 'General Wellness Consultation',
        mode: 'HD Video Consultation',
        shareWellnessData,
        shareMedicalRecords,
      }, getPatientAuthConfig());

      if (res.data?.appointment) {
        setAppointments((prev) => [res.data.appointment, ...prev]);
        setShareWellnessData(false);
        setShareMedicalRecords(false);
        setBookingMessage(
          `Consultation request sent to ${doc.name}. They will set the time; you will see it here with your token number.`
        );
      }
    } catch {
      setBookingMessage('Failed to book appointment. Please check your backend connection.');
    }
  };

  const handlePatientAppointmentAction = async (appointment, action) => {
    const remove = action === 'delete';
    if (remove && !window.confirm('Remove this appointment from your portal? Your medical records stay available.')) return;
    setAppointmentActionId(appointment._id);
    try {
      if (remove) {
        await axios.delete(`${API_BASE}/appointments/${appointment._id}`, getPatientAuthConfig());
        setAppointments((current) => current.filter((item) => item._id !== appointment._id));
      } else {
        const response = await axios.patch(`${API_BASE}/appointments/${appointment._id}/archive`, { archived: !appointment.patientArchivedAt }, getPatientAuthConfig());
        setAppointments((current) => current.map((item) => item._id === appointment._id ? response.data.appointment : item));
      }
    } catch (error) {
      setCancelNotice({ type: 'error', text: error.response?.data?.error || 'Could not update this appointment.' });
    } finally {
      setAppointmentActionId('');
    }
  };

  const joinAppointment = async (appointment) => {
    setBookingMessage('');
    try {
      await axios.post(
        `${API_BASE}/appointments/${appointment._id}/join`,
        {},
        getPatientAuthConfig()
      );
      setActiveVideoCall(appointment);
    } catch (error) {
      setBookingMessage(
        error.response?.data?.error || 'Could not join this appointment.'
      );
      loadDoctorsAndAppointments();
    }
  };

  const handleOpenFeedbackBox = (doc) => {
    setDoctorActionNotice({ type: '', text: '' });
    if (activeFeedbackDoctor === doc.username) {
      setActiveFeedbackDoctor('');
      return;
    }
    const existing = myFeedbackByDoctor[doc.username];
    setActiveReportDoctor('');
    setActiveFeedbackDoctor(doc.username);
    setFeedbackRating(existing?.rating || 5);
    setFeedbackText(existing?.feedback || '');
  };

  const handleSubmitFeedback = async (event, doc) => {
    event.preventDefault();
    setFeedbackSaving(true);
    setDoctorActionNotice({ type: '', text: '' });
    try {
      const response = await axios.post(
        `${API_BASE}/engagement/feedback`,
        {
          doctorUsername: doc.username,
          rating: feedbackRating,
          feedback: feedbackText.trim(),
        },
        getPatientAuthConfig()
      );
      const saved = response.data?.feedback;
      const summary = response.data?.ratingSummary;
      if (saved) {
        setMyFeedbackByDoctor((prev) => ({
          ...prev,
          [doc.username]: saved,
        }));
      }
      if (summary) {
        setDoctors((prev) =>
          prev.map((item) =>
            item.username === doc.username
              ? {
                  ...item,
                  averageRating: summary.averageRating,
                  ratingCount: summary.ratingCount,
                }
              : item
          )
        );
      }
      setActiveFeedbackDoctor('');
      setDoctorActionNotice({
        type: 'success',
        text: `Rating & feedback saved for ${doc.name}.`,
      });
    } catch (error) {
      setDoctorActionNotice({
        type: 'error',
        text: error.response?.data?.error || 'Could not save your rating and feedback.',
      });
    } finally {
      setFeedbackSaving(false);
    }
  };

  const handleOpenReportBox = (doc) => {
    setDoctorActionNotice({ type: '', text: '' });
    if (activeReportDoctor === doc.username) {
      setActiveReportDoctor('');
      return;
    }
    setActiveFeedbackDoctor('');
    setActiveReportDoctor(doc.username);
    setReportReason('');
  };

  const handleSubmitReport = async (event, doc) => {
    event.preventDefault();
    if (reportReason.trim().length < 5) {
      setDoctorActionNotice({
        type: 'error',
        text: 'Please describe the reason for reporting (at least 5 characters).',
      });
      return;
    }
    setReportSaving(true);
    setDoctorActionNotice({ type: '', text: '' });
    try {
      const response = await axios.post(
        `${API_BASE}/engagement/reports`,
        {
          doctorUsername: doc.username,
          reason: reportReason.trim(),
        },
        getPatientAuthConfig()
      );
      setActiveReportDoctor('');
      setReportReason('');
      setDoctorActionNotice({
        type: 'success',
        text:
          response.data?.message ||
          `Report against ${doc.name} was sent directly to the administrator.`,
      });
    } catch (error) {
      setDoctorActionNotice({
        type: 'error',
        text: error.response?.data?.error || 'Could not submit report.',
      });
    } finally {
      setReportSaving(false);
    }
  };

  const handleBlockDoctor = async (doc) => {
    const confirmed = window.confirm(
      `Block ${doc.name}? They will disappear from your options, and you will disappear from theirs. You can unblock them later in Settings → Blocked Accounts.`
    );
    if (!confirmed) return;

    setBlockingDoctor(doc.username);
    setDoctorActionNotice({ type: '', text: '' });
    try {
      const response = await axios.post(
        `${API_BASE}/engagement/blocked-doctors/${encodeURIComponent(doc.username)}`,
        {},
        getPatientAuthConfig()
      );
      const remaining = doctors.filter((item) => item.username !== doc.username);
      setDoctors(remaining);
      setAppointments((prev) =>
        prev.filter((item) => item.doctorUsername !== doc.username)
      );
      if (selectedDoctorUsername === doc.username) {
        setSelectedDoctorUsername(remaining[0]?.username || '');
      }
      if (activeFeedbackDoctor === doc.username) setActiveFeedbackDoctor('');
      if (activeReportDoctor === doc.username) setActiveReportDoctor('');
      setDoctorActionNotice({
        type: 'success',
        text:
          response.data?.message ||
          `${doc.name} has been blocked. Manage blocked accounts in Settings.`,
      });
    } catch (error) {
      setDoctorActionNotice({
        type: 'error',
        text: error.response?.data?.error || 'Could not block this doctor.',
      });
    } finally {
      setBlockingDoctor('');
    }
  };

  const cancelAppointment = async (appointment) => {
    if (!canCancelPatientAppointment(appointment)) {
      setCancelNotice({
        type: 'error',
        text: 'This appointment can no longer be cancelled.',
      });
      return;
    }

    const confirmed = window.confirm(
      `Cancel your appointment with ${appointment.doctorName}? The doctor will be notified and the time will be released.`
    );
    if (!confirmed) return;

    setCancelNotice({ type: '', text: '' });
    setCancellingAppointmentId(appointment._id);
    try {
      const response = await axios.patch(
        `${API_BASE}/appointments/${appointment._id}/cancel`,
        {},
        getPatientAuthConfig()
      );
      if (response.data?.appointment) {
        setAppointments((current) =>
          current.map((item) =>
            item._id === appointment._id ? response.data.appointment : item
          )
        );
      }
      setCancelNotice({
        type: 'success',
        text: response.data?.message || 'Appointment cancelled.',
      });
    } catch (error) {
      setCancelNotice({
        type: 'error',
        text: error.response?.data?.error || 'Could not cancel this appointment.',
      });
      loadDoctorsAndAppointments();
    } finally {
      setCancellingAppointmentId('');
    }
  };

  return (
    <div className="doc-container">
      <div className="doc-hero">
        <div>
          <h1>Meet a Verified Doctor</h1>
          <p>
            Connect directly with verified medical professionals registered on AURA.
            Schedule online consultations, review qualifications, and receive digital
            prescriptions.
          </p>
        </div>

        {doctors.length > 0 && (
          <div className="doc-filter-bar">
            {['All', 'Internal Medicine', 'Menstrual', 'Nutrition', 'Cardiology'].map(
              (spec) => (
                <button
                  key={spec}
                  type="button"
                  className={`doc-filter-btn ${
                    selectedSpecialty === spec ? 'active' : ''
                  }`}
                  onClick={() => setSelectedSpecialty(spec)}
                >
                  {spec}
                </button>
              )
            )}
          </div>
        )}
      </div>

      {doctors.length > 0 && (
        <section className="doc-booking-panel">
          <div className="doc-booking-heading">
            <span className="doc-booking-heading-icon" aria-hidden="true">
              <FiCalendar />
            </span>
            <div>
              <h2>Consultation Preferences &amp; Data Consent</h2>
              <p>
                Sharing is optional for each appointment. You can change or revoke your choices later in Medical Records.
              </p>
            </div>
          </div>
          <div className="doc-booking-fields">
            <div className="doc-booking-field">
              <label className="doc-booking-label" htmlFor="booking-doctor">
                <FiUser aria-hidden="true" />
                Choose Doctor
              </label>
              <div className="doc-booking-control">
                <FiUser className="doc-booking-control-icon" aria-hidden="true" />
                <select
                  id="booking-doctor"
                  className="doc-booking-input"
                  value={selectedDoctorUsername}
                  onChange={(event) => setSelectedDoctorUsername(event.target.value)}
                >
                  {doctors.map((doctor) => (
                    <option key={doctor.username} value={doctor.username}>
                      {doctor.name} · {doctor.specialty}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="doc-booking-field">
              <label className="doc-booking-label" htmlFor="booking-time">
                <FiClock aria-hidden="true" />
                Appointment time
              </label>
              <div className="doc-booking-control">
                <FiCalendar className="doc-booking-control-icon" aria-hidden="true" />
                <select
                  id="booking-time"
                  className="doc-booking-input"
                  value=""
                  disabled
                >
                  <option value="">
                    {loadingSlots
                      ? 'Loading available times…'
                      : availableSlots.length
                      ? 'Your doctor will set the appointment time'
                        : 'Your doctor will set the appointment time'}
                  </option>
                </select>
              </div>
            </div>

            <div className="doc-booking-field">
              <label className="doc-booking-label" htmlFor="booking-reason">
                <FiHeart aria-hidden="true" />
                Consultation Reason / Symptoms
              </label>
              <div className="doc-booking-control">
                <FiFileText className="doc-booking-control-icon" aria-hidden="true" />
                <input
                  id="booking-reason"
                  type="text"
                  className="doc-booking-input"
                  value={bookingReason}
                  onChange={(event) => setBookingReason(event.target.value)}
                  placeholder="e.g., Fatigue & Iron Deficiency Follow-up"
                />
              </div>
            </div>

            <label className="doc-booking-consent">
              <input
                type="checkbox"
                checked={shareWellnessData}
                onChange={(event) => setShareWellnessData(event.target.checked)}
              />
              <FiActivity className="doc-booking-consent-icon" aria-hidden="true" />
              <span>Share my health profile and wellness history with this doctor</span>
            </label>

            <label className="doc-booking-consent">
              <input
                type="checkbox"
                checked={shareMedicalRecords}
                onChange={(event) => setShareMedicalRecords(event.target.checked)}
              />
              <FiFileText className="doc-booking-consent-icon" aria-hidden="true" />
              <span>Let this doctor view my uploaded medical-record PDFs</span>
            </label>
          </div>

          {bookingMessage && (
            <div className="doc-booking-message" role="status">
              {bookingMessage}
            </div>
          )}
        </section>
      )}

      {activeVideoCall && (
        <VideoConsultation
          roomId={activeVideoCall._id || `consult-${activeVideoCall.doctorUsername}-${patientUsername}`}
          consultationDetails={activeVideoCall}
          onClose={() => setActiveVideoCall(null)}
        />
      )}

      {doctorActionNotice.text && (
        <div
          className={`doc-cancel-notice ${doctorActionNotice.type}`}
          role={doctorActionNotice.type === 'error' ? 'alert' : 'status'}
        >
          {doctorActionNotice.text}
        </div>
      )}

      {loadingDoctors ? (
        <div className="doc-empty-state">
          <div className="doc-empty-icon">⏳</div>
          <h3>Loading Verified Practitioners...</h3>
          <p>Retrieving registered medical professionals from the secure directory.</p>
        </div>
      ) : filteredDoctors.length === 0 ? (
        <div className="doc-empty-state">
          <div className="doc-empty-icon">🩺</div>
          <h3>No Verified Doctors Registered Yet</h3>
          <p>
            Doctors will appear here as soon as medical professionals create a Doctor
            account through registration. If you are a doctor, you can register under
            the Doctor role to publish your availability.
          </p>
          <button
            type="button"
            className="doc-filter-btn active"
            onClick={loadDoctorsAndAppointments}
            style={{ marginTop: '8px' }}
          >
            ↻ Check for New Doctors
          </button>
        </div>
      ) : (
        <div className="doc-cards-grid">
          {filteredDoctors.map((doc) => (
            <div key={doc.username} className="doc-card">
              <div className="doc-card-top">
                <div className="doc-avatar">👨‍⚕️</div>
                <div>
                  <div className="doc-card-pills">
                    <span className="doc-verified-pill">✓ Verified Specialist</span>
                    <span className="doc-rating-pill">
                      <FiStar aria-hidden="true" />
                      {doc.ratingCount > 0
                        ? `${doc.averageRating.toFixed(1)} (${doc.ratingCount})`
                        : 'No ratings yet'}
                    </span>
                  </div>
                  <h3>
                    <Link
                      to={`/doctor/${encodeURIComponent(doc.username)}`}
                      className="doc-name-link"
                    >
                      {doc.name}
                    </Link>
                  </h3>
                  <div className="doc-meta">
                    <strong>{doc.specialty}</strong>
                  </div>
                </div>
              </div>

              <div className="doc-meta">
                Qualifications: <strong>{doc.qualifications}</strong>
              </div>
              {doc.licenseNumber && (
                <div className="doc-meta">
                  License: <code>{doc.licenseNumber}</code>
                </div>
              )}
              <div className="doc-meta">
                Consultation Fee: <strong>{doc.consultationFee}</strong>
              </div>

              <button
                type="button"
                className="doc-book-btn"
                onClick={() => handleBookAppointment(doc)}
                disabled={doc.username !== selectedDoctorUsername}
              >
                Book Consultation with {doc.name}
              </button>

              <div className="doc-card-secondary-actions">
                <button
                  type="button"
                  className={`doc-action-chip ${activeFeedbackDoctor === doc.username ? 'active' : ''}`}
                  onClick={() => handleOpenFeedbackBox(doc)}
                >
                  <FiStar aria-hidden="true" />
                  <span>{myFeedbackByDoctor[doc.username] ? 'Edit Rating' : 'Rate & Feedback'}</span>
                </button>
                <button
                  type="button"
                  className={`doc-action-chip warn ${activeReportDoctor === doc.username ? 'active' : ''}`}
                  onClick={() => handleOpenReportBox(doc)}
                >
                  <FiFlag aria-hidden="true" />
                  <span>Report</span>
                </button>
                <button
                  type="button"
                  className="doc-action-chip danger"
                  onClick={() => handleBlockDoctor(doc)}
                  disabled={blockingDoctor === doc.username}
                >
                  <FiSlash aria-hidden="true" />
                  <span>{blockingDoctor === doc.username ? 'Blocking...' : 'Block'}</span>
                </button>
              </div>

              {activeFeedbackDoctor === doc.username && (
                <form
                  className="doc-inline-panel"
                  onSubmit={(event) => handleSubmitFeedback(event, doc)}
                >
                  <div className="doc-inline-title">Rate {doc.name}</div>
                  <div className="doc-star-picker" role="radiogroup" aria-label="Doctor rating">
                    {[1, 2, 3, 4, 5].map((star) => (
                      <button
                        key={star}
                        type="button"
                        className={`doc-star-btn ${feedbackRating >= star ? 'filled' : ''}`}
                        onClick={() => setFeedbackRating(star)}
                        aria-label={`${star} star${star === 1 ? '' : 's'}`}
                      >
                        ★
                      </button>
                    ))}
                    <span className="doc-star-value">{feedbackRating} / 5</span>
                  </div>
                  <textarea
                    className="doc-inline-textarea"
                    rows={3}
                    maxLength={1200}
                    placeholder="Share your feedback about this doctor..."
                    value={feedbackText}
                    onChange={(event) => setFeedbackText(event.target.value)}
                  />
                  <div className="doc-inline-actions">
                    <button type="submit" className="doc-inline-submit" disabled={feedbackSaving}>
                      {feedbackSaving ? 'Saving...' : 'Submit Rating & Feedback'}
                    </button>
                    <button
                      type="button"
                      className="doc-inline-cancel"
                      onClick={() => setActiveFeedbackDoctor('')}
                    >
                      Cancel
                    </button>
                  </div>
                </form>
              )}

              {activeReportDoctor === doc.username && (
                <form
                  className="doc-inline-panel report"
                  onSubmit={(event) => handleSubmitReport(event, doc)}
                >
                  <div className="doc-inline-title">Report {doc.name} to Administrator</div>
                  <textarea
                    className="doc-inline-textarea"
                    rows={3}
                    maxLength={1000}
                    placeholder="Describe why you are reporting this doctor..."
                    value={reportReason}
                    onChange={(event) => setReportReason(event.target.value)}
                    required
                  />
                  <div className="doc-inline-actions">
                    <button
                      type="submit"
                      className="doc-inline-submit danger"
                      disabled={reportSaving}
                    >
                      {reportSaving ? 'Sending Report...' : 'Send Report to Admin'}
                    </button>
                    <button
                      type="button"
                      className="doc-inline-cancel"
                      onClick={() => setActiveReportDoctor('')}
                    >
                      Cancel
                    </button>
                  </div>
                </form>
              )}
            </div>
          ))}
        </div>
      )}

      <div className="doc-two-col">
        <section className="doc-panel">
          <h2>Your Consultations ({appointments.filter((item) => !item.patientArchivedAt).length})</h2>
          {cancelNotice.text && (
            <div
              className={`doc-cancel-notice ${cancelNotice.type}`}
              role={cancelNotice.type === 'error' ? 'alert' : 'status'}
            >
              {cancelNotice.text}
            </div>
          )}
          {appointments.length === 0 ? (
            <p style={{ fontSize: '13.5px', color: 'var(--text-secondary)' }}>
              No consultations booked yet. Once you schedule a consultation with a
              registered doctor, your session details will appear here.
            </p>
          ) : (
            appointments.filter((item) => !item.patientArchivedAt).map((appt) => (
              <div key={appt._id} className="doc-record-item doc-appointment-item">
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: '10px',
                  }}
                >
                  <div>
                    <strong style={{ color: 'var(--text-primary)' }}>
                      <Link
                        to={`/doctor/${encodeURIComponent(appt.doctorUsername)}`}
                        className="doc-name-link"
                      >
                        {appt.doctorName}
                      </Link>
                    </strong>{' '}
                    (<code>{appt.doctorUsername}</code>)
                    <div style={{ fontSize: '12.5px', color: 'var(--text-secondary)', marginTop: '2px' }}>
                      📅 {formatAppointmentTime(appt)} • {appt.reason} ·{' '}
                      <strong style={{ color: getAppointmentStatusColor(appt.status) }}>
                        {getAppointmentStatusLabel(appt.status)}
                      </strong>
                    </div>
                    {appt.status === 'Requested' && (
                      <div style={{ fontSize: '12px', color: 'var(--accent-warm)', marginTop: '4px' }}>
                        Request received — waiting for your doctor to set a time.
                      </div>
                    )}
                    {appt.tokenNumber && (
                      <div style={{ fontSize: '12px', color: 'var(--text-primary)', marginTop: '4px' }}>
                        Your queue token: <strong>#{appt.tokenNumber}</strong>
                      </div>
                    )}
                    {appt.status === 'Cancelled' && (
                      <div style={{ fontSize: '12px', color: '#be123c', marginTop: '4px' }}>
                        This appointment has been cancelled. You can book another time if needed.
                      </div>
                    )}
                    {getAppointmentReminder(appt) && (
                      <div style={{ fontSize: '12px', color: 'var(--accent-warm)', marginTop: '4px' }}>
                        {getAppointmentReminder(appt)}
                      </div>
                    )}
                    {appt.rescheduleHistory?.length > 0 && (
                      <div style={{ fontSize: '11.5px', color: 'var(--text-secondary)', marginTop: '4px' }}>
                        Rescheduled {appt.rescheduleHistory.length} time{appt.rescheduleHistory.length === 1 ? '' : 's'}.
                        Previous time: {formatLocalDateTime(
                          appt.rescheduleHistory[appt.rescheduleHistory.length - 1].previousStart
                        )}
                      </div>
                    )}
                  </div>
                  {(JOINABLE_APPOINTMENT_STATUSES.includes(appt.status) ||
                    canCancelPatientAppointment(appt) ||
                    ['Completed', 'Cancelled', 'Missed'].includes(appt.status)) && (
                    <div className="doc-appointment-actions">
                      {JOINABLE_APPOINTMENT_STATUSES.includes(appt.status) && (
                        <button
                          type="button"
                          className="doc-filter-btn active"
                          onClick={() => joinAppointment(appt)}
                        >
                          Join Video Call
                        </button>
                      )}
                      {canCancelPatientAppointment(appt) && (
                        <button
                          type="button"
                          className="doc-cancel-appointment-btn"
                          onClick={() => cancelAppointment(appt)}
                          disabled={Boolean(cancellingAppointmentId)}
                        >
                          {cancellingAppointmentId === appt._id
                            ? 'Cancelling...'
                            : 'Cancel appointment'}
                        </button>
                      )}
                      {['Completed', 'Cancelled', 'Missed'].includes(appt.status) && (
                        <>
                          <button type="button" className="doc-filter-btn" onClick={() => handlePatientAppointmentAction(appt, 'archive')} disabled={Boolean(appointmentActionId)}>Archive</button>
                          <button type="button" className="doc-cancel-appointment-btn" onClick={() => handlePatientAppointmentAction(appt, 'delete')} disabled={Boolean(appointmentActionId)}>Remove</button>
                        </>
                      )}
                    </div>
                  )}
                </div>
              </div>
            ))
          )}
        </section>

        <section className="doc-panel">
          <h2>Prescriptions &amp; Clinical Documentation</h2>
          {appointments.filter((a) => a.prescription || a.clinicalNote).length === 0 ? (
            <p style={{ fontSize: '13.5px', color: 'var(--text-secondary)' }}>
              When your consulting physician issues consultation notes or e-prescriptions,
              they will be securely archived here.
            </p>
          ) : (
            appointments
              .filter((a) => a.prescription || a.clinicalNote)
              .map((rec) => (
                <div key={rec._id} className="doc-record-item">
                  <strong style={{ color: 'var(--text-primary)' }}>
                    <Link
                      to={`/doctor/${encodeURIComponent(rec.doctorUsername)}`}
                      className="doc-name-link"
                    >
                      {rec.doctorName}
                    </Link>{' '}
                    — {rec.specialty}
                  </strong>
                  <div
                    style={{
                      fontSize: '12px',
                      color: 'var(--text-secondary)',
                      margin: '4px 0 6px',
                    }}
                  >
                    Slot: {rec.slot} • Status: {rec.status}
                  </div>
                  {rec.prescription && (
                    <div
                      style={{
                        fontSize: '13px',
                        color: 'var(--accent-warm)',
                        fontWeight: 700,
                      }}
                    >
                      Rx: {rec.prescription}
                    </div>
                  )}
                  {rec.clinicalNote && (
                    <div
                      style={{
                        fontSize: '12.5px',
                        color: 'var(--text-primary)',
                        marginTop: '4px',
                      }}
                    >
                      Clinical Note: {rec.clinicalNote}
                    </div>
                  )}
                </div>
              ))
          )}
        </section>
      </div>
    </div>
  );
}

export default MeetADoctor;
