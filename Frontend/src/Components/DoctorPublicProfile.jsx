import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import axios from 'axios';
import {
  FiActivity,
  FiArrowLeft,
  FiCalendar,
  FiCheckCircle,
  FiClock,
  FiFileText,
  FiFlag,
  FiHeart,
  FiSlash,
  FiStar,
} from 'react-icons/fi';
import { API_BASE } from '../config/api';
import './DoctorPublicProfile.css';

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

function getPatientAuthConfig() {
  const token = localStorage.getItem('aura_medical_records_token');
  return { headers: token ? { Authorization: `Bearer ${token}` } : {} };
}

function DoctorPublicProfile() {
  const { doctorUsername } = useParams();
  const navigate = useNavigate();
  const patientUsername = localStorage.getItem('healthcare_user') || 'User';

  const [doctor, setDoctor] = useState(null);
  const [reviews, setReviews] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [showAllReviews, setShowAllReviews] = useState(false);

  const [reason, setReason] = useState('General Wellness & Preventive Review');
  const [shareWellnessData, setShareWellnessData] = useState(false);
  const [shareMedicalRecords, setShareMedicalRecords] = useState(false);
  const [bookingLoading, setBookingLoading] = useState(false);
  const [bookingNotice, setBookingNotice] = useState({ type: '', text: '' });

  const [myRating, setMyRating] = useState(5);
  const [myFeedback, setMyFeedback] = useState('');
  const [reviewSaving, setReviewSaving] = useState(false);
  const [reviewNotice, setReviewNotice] = useState({ type: '', text: '' });

  const [showReportForm, setShowReportForm] = useState(false);
  const [reportReason, setReportReason] = useState('');
  const [reportSaving, setReportSaving] = useState(false);
  const [blocking, setBlocking] = useState(false);
  const [actionNotice, setActionNotice] = useState({ type: '', text: '' });

  useEffect(() => {
    let active = true;
    const authConfig = getPatientAuthConfig();
    Promise.all([
      axios.get(`${API_BASE}/doctors/public/${encodeURIComponent(doctorUsername)}`, authConfig),
      axios.get(`${API_BASE}/engagement/feedback/my`, authConfig).catch(() => ({ data: { feedbacks: [] } })),
    ])
      .then(([profileRes, myFbRes]) => {
        if (!active) return;
        setDoctor(profileRes.data?.doctor || null);
        setReviews(profileRes.data?.reviews || []);
        const mine = (myFbRes.data?.feedbacks || []).find(
          (item) => item.doctorUsername === doctorUsername
        );
        if (mine) {
          setMyRating(mine.rating || 5);
          setMyFeedback(mine.feedback || '');
        }
      })
      .catch((error) => {
        if (!active) return;
        setLoadError(
          error.response?.data?.error || 'Could not load this doctor profile.'
        );
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [doctorUsername]);

  const handleRequestSchedule = async (event) => {
    event.preventDefault();
    if (!doctor) return;
    setBookingLoading(true);
    setBookingNotice({ type: '', text: '' });
    try {
      const response = await axios.post(
        `${API_BASE}/appointments/book`,
        {
          patientUsername,
          doctorUsername: doctor.username,
          doctorName: `Dr. ${doctor.displayName || doctor.username}`,
          specialty: doctor.specialty || 'Internal Medicine & Preventive Care',
          reason: reason.trim() || 'General Wellness Consultation',
          mode: 'HD Video Consultation',
          shareWellnessData,
          shareMedicalRecords,
        },
        getPatientAuthConfig()
      );
      setShareWellnessData(false);
      setShareMedicalRecords(false);
      setBookingNotice({
        type: 'success',
        text:
          response.data?.message ||
          `Consultation request sent to Dr. ${doctor.displayName || doctor.username}. They will set your appointment time.`,
      });
    } catch (error) {
      setBookingNotice({
        type: 'error',
        text:
          error.response?.data?.error ||
          'Could not send consultation request. Please try again.',
      });
    } finally {
      setBookingLoading(false);
    }
  };

  const handleSaveReview = async (event) => {
    event.preventDefault();
    if (!doctor) return;
    setReviewSaving(true);
    setReviewNotice({ type: '', text: '' });
    try {
      const response = await axios.post(
        `${API_BASE}/engagement/feedback`,
        {
          doctorUsername: doctor.username,
          rating: myRating,
          feedback: myFeedback.trim(),
        },
        getPatientAuthConfig()
      );
      const saved = response.data?.feedback;
      const summary = response.data?.ratingSummary;
      if (saved) {
        setReviews((prev) => {
          const exists = prev.some((item) => item.patientUsername === saved.patientUsername);
          if (exists) {
            return prev.map((item) =>
              item.patientUsername === saved.patientUsername ? saved : item
            );
          }
          return [saved, ...prev];
        });
      }
      if (summary) {
        setDoctor((prev) =>
          prev
            ? {
                ...prev,
                averageRating: summary.averageRating,
                ratingCount: summary.ratingCount,
              }
            : prev
        );
      }
      setReviewNotice({
        type: 'success',
        text: 'Your rating and review have been published.',
      });
    } catch (error) {
      setReviewNotice({
        type: 'error',
        text: error.response?.data?.error || 'Could not submit your review.',
      });
    } finally {
      setReviewSaving(false);
    }
  };

  const handleSubmitReport = async (event) => {
    event.preventDefault();
    if (!doctor) return;
    if (reportReason.trim().length < 5) {
      setActionNotice({
        type: 'error',
        text: 'Please provide a reason for reporting (at least 5 characters).',
      });
      return;
    }
    setReportSaving(true);
    setActionNotice({ type: '', text: '' });
    try {
      const response = await axios.post(
        `${API_BASE}/engagement/reports`,
        {
          doctorUsername: doctor.username,
          reason: reportReason.trim(),
        },
        getPatientAuthConfig()
      );
      setShowReportForm(false);
      setReportReason('');
      setActionNotice({
        type: 'success',
        text:
          response.data?.message ||
          'Report sent directly to the administrator for review.',
      });
    } catch (error) {
      setActionNotice({
        type: 'error',
        text: error.response?.data?.error || 'Could not submit report.',
      });
    } finally {
      setReportSaving(false);
    }
  };

  const handleBlockDoctor = async () => {
    if (!doctor) return;
    const doctorTitle = `Dr. ${doctor.displayName || doctor.username}`;
    const confirmed = window.confirm(
      `Block ${doctorTitle}? They will disappear from your options and you will disappear from theirs. You can unblock them anytime in Settings → Blocked Accounts.`
    );
    if (!confirmed) return;

    setBlocking(true);
    setActionNotice({ type: '', text: '' });
    try {
      await axios.post(
        `${API_BASE}/engagement/blocked-doctors/${encodeURIComponent(doctor.username)}`,
        {},
        getPatientAuthConfig()
      );
      navigate('/meet-doctor');
    } catch (error) {
      setActionNotice({
        type: 'error',
        text: error.response?.data?.error || 'Could not block this doctor.',
      });
      setBlocking(false);
    }
  };

  const weeklyAvailability = Array.isArray(doctor?.appointmentAvailability?.weeklyAvailability)
    ? doctor.appointmentAvailability.weeklyAvailability
    : [];
  const availabilityByDay = WEEKDAYS.map((dayName, day) => ({
    dayName,
    windows: weeklyAvailability
      .filter((entry) => entry.day === day)
      .map((entry) => `${entry.start}–${entry.end}`),
  })).filter((entry) => entry.windows.length > 0);

  if (loading) {
    return (
      <div className="dpf-container">
        <Link to="/meet-doctor" className="dpf-back-link">
          <FiArrowLeft aria-hidden="true" />
          <span>Back to Doctors</span>
        </Link>
        <div className="dpf-state-card">Loading doctor profile...</div>
      </div>
    );
  }

  if (loadError || !doctor) {
    return (
      <div className="dpf-container">
        <Link to="/meet-doctor" className="dpf-back-link">
          <FiArrowLeft aria-hidden="true" />
          <span>Back to Doctors</span>
        </Link>
        <div className="dpf-state-card error" role="alert">
          {loadError || 'Doctor profile could not be found.'}
        </div>
      </div>
    );
  }

  const doctorTitle = `Dr. ${doctor.displayName || doctor.username}`;

  return (
    <div className="dpf-container">
      <Link to="/meet-doctor" className="dpf-back-link">
        <FiArrowLeft aria-hidden="true" />
        <span>Back to Doctor Directory</span>
      </Link>

      <section className="dpf-hero">
        <div className="dpf-hero-main">
          <div className="dpf-avatar">
            {doctor.profilePic && doctor.profilePic.length > 5 ? (
              <img src={doctor.profilePic} alt={doctorTitle} />
            ) : (
              <span>{doctor.profilePic || '👨‍⚕️'}</span>
            )}
          </div>
          <div className="dpf-hero-copy">
            <div className="dpf-badges">
              {doctor.verifiedDoctor && (
                <span className="dpf-verified-pill">
                  <FiCheckCircle aria-hidden="true" />
                  <span>Verified Specialist</span>
                </span>
              )}
              <span className="dpf-rating-pill">
                <FiStar aria-hidden="true" />
                <span>
                  {doctor.ratingCount > 0
                    ? `${Number(doctor.averageRating).toFixed(1)} / 5 (${doctor.ratingCount} review${doctor.ratingCount === 1 ? '' : 's'})`
                    : 'No ratings yet'}
                </span>
              </span>
            </div>
            <h1>{doctorTitle}</h1>
            <p className="dpf-specialty">
              {doctor.specialty || 'Internal Medicine & Preventive Care'}
            </p>
            <div className="dpf-meta-row">
              <span>Qualifications: <strong>{doctor.qualifications || 'MBBS, MD'}</strong></span>
              {doctor.licenseNumber && (
                <span>License: <code>{doctor.licenseNumber}</code></span>
              )}
              <span>Fee: <strong>{doctor.consultationFee || '$45 / session'}</strong></span>
            </div>
          </div>
        </div>

        <div className="dpf-hero-actions">
          <button
            type="button"
            className="dpf-action-btn warn"
            onClick={() => {
              setActionNotice({ type: '', text: '' });
              setShowReportForm((prev) => !prev);
            }}
          >
            <FiFlag aria-hidden="true" />
            <span>Report Doctor</span>
          </button>
          <button
            type="button"
            className="dpf-action-btn danger"
            onClick={handleBlockDoctor}
            disabled={blocking}
          >
            <FiSlash aria-hidden="true" />
            <span>{blocking ? 'Blocking...' : 'Block Doctor'}</span>
          </button>
        </div>
      </section>

      {actionNotice.text && (
        <div
          className={`dpf-notice ${actionNotice.type}`}
          role={actionNotice.type === 'error' ? 'alert' : 'status'}
        >
          {actionNotice.text}
        </div>
      )}

      {showReportForm && (
        <form className="dpf-card dpf-report-card" onSubmit={handleSubmitReport}>
          <h2>Report {doctorTitle} to Administrator</h2>
          <p className="dpf-sub">
            Your report is sent directly to the AURA administrator for moderation and review.
          </p>
          <textarea
            className="dpf-textarea"
            rows={3}
            maxLength={1000}
            placeholder="Describe the reason for reporting this doctor..."
            value={reportReason}
            onChange={(event) => setReportReason(event.target.value)}
            required
          />
          <div className="dpf-form-actions">
            <button type="submit" className="dpf-btn danger" disabled={reportSaving}>
              {reportSaving ? 'Sending Report...' : 'Submit Report'}
            </button>
            <button
              type="button"
              className="dpf-btn-outline"
              onClick={() => setShowReportForm(false)}
            >
              Cancel
            </button>
          </div>
        </form>
      )}

      <div className="dpf-grid">
        <section className="dpf-card">
          <div className="dpf-card-head">
            <span className="dpf-card-icon" aria-hidden="true"><FiCalendar /></span>
            <div>
              <h2>Request a Consultation Schedule</h2>
              <p className="dpf-sub">
                Send your consultation request directly to {doctorTitle}. Once accepted, they will set your appointment time.
              </p>
            </div>
          </div>

          {availabilityByDay.length > 0 && (
            <div className="dpf-availability-box">
              <div className="dpf-availability-title">
                <FiClock aria-hidden="true" />
                <span>
                  Published Weekly Hours ({doctor.appointmentAvailability?.timeZone || 'UTC'} ·{' '}
                  {doctor.appointmentAvailability?.slotDurationMinutes || 30} min sessions)
                </span>
              </div>
              <div className="dpf-availability-chips">
                {availabilityByDay.map((day) => (
                  <span key={day.dayName} className="dpf-avail-chip">
                    <strong>{day.dayName.slice(0, 3)}</strong> {day.windows.join(', ')}
                  </span>
                ))}
              </div>
            </div>
          )}

          <form className="dpf-form" onSubmit={handleRequestSchedule}>
            <label className="dpf-label" htmlFor="dpf-reason">
              <FiHeart aria-hidden="true" />
              <span>Consultation Reason / Symptoms</span>
            </label>
            <input
              id="dpf-reason"
              type="text"
              className="dpf-input"
              maxLength={500}
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              placeholder="e.g., Preventive check-in, fatigue review, follow-up"
            />

            <label className="dpf-consent-row">
              <input
                type="checkbox"
                checked={shareWellnessData}
                onChange={(event) => setShareWellnessData(event.target.checked)}
              />
              <FiActivity aria-hidden="true" />
              <span>Share my health profile and wellness history with {doctorTitle}</span>
            </label>

            <label className="dpf-consent-row">
              <input
                type="checkbox"
                checked={shareMedicalRecords}
                onChange={(event) => setShareMedicalRecords(event.target.checked)}
              />
              <FiFileText aria-hidden="true" />
              <span>Let {doctorTitle} view my uploaded medical-record PDFs</span>
            </label>

            {bookingNotice.text && (
              <div
                className={`dpf-notice ${bookingNotice.type}`}
                role={bookingNotice.type === 'error' ? 'alert' : 'status'}
              >
                {bookingNotice.text}
              </div>
            )}

            <div className="dpf-form-actions">
              <button type="submit" className="dpf-btn" disabled={bookingLoading}>
                {bookingLoading ? 'Sending Request...' : 'Request Schedule'}
              </button>
              <Link to="/meet-doctor" className="dpf-btn-outline">
                View My Consultations
              </Link>
            </div>
          </form>
        </section>

        <section className="dpf-card">
          <div className="dpf-card-head">
            <span className="dpf-card-icon warm" aria-hidden="true"><FiStar /></span>
            <div>
              <h2>Rate &amp; Review {doctorTitle}</h2>
              <p className="dpf-sub">
                Share your experience to help other patients and give feedback to the clinician.
              </p>
            </div>
          </div>

          <form className="dpf-form" onSubmit={handleSaveReview}>
            <div className="dpf-star-picker" role="radiogroup" aria-label="Doctor star rating">
              {[1, 2, 3, 4, 5].map((star) => (
                <button
                  key={star}
                  type="button"
                  className={`dpf-star-btn ${myRating >= star ? 'filled' : ''}`}
                  onClick={() => setMyRating(star)}
                  aria-label={`${star} star${star === 1 ? '' : 's'}`}
                >
                  ★
                </button>
              ))}
              <span className="dpf-star-label">{myRating} / 5</span>
            </div>

            <textarea
              className="dpf-textarea"
              rows={4}
              maxLength={1200}
              placeholder={`Write your review for ${doctorTitle}...`}
              value={myFeedback}
              onChange={(event) => setMyFeedback(event.target.value)}
            />

            {reviewNotice.text && (
              <div
                className={`dpf-notice ${reviewNotice.type}`}
                role={reviewNotice.type === 'error' ? 'alert' : 'status'}
              >
                {reviewNotice.text}
              </div>
            )}

            <div className="dpf-form-actions">
              <button type="submit" className="dpf-btn" disabled={reviewSaving}>
                {reviewSaving ? 'Saving Review...' : 'Save Rating & Review'}
              </button>
            </div>
          </form>
        </section>
      </div>

      <section className="dpf-card dpf-reviews-section" aria-label="Patient reviews">
        <div className="dpf-reviews-head">
          <div>
            <h2>Patient Reviews ({reviews.length})</h2>
            <p className="dpf-sub">
              {doctor.ratingCount > 0
                ? `Average rating: ${Number(doctor.averageRating).toFixed(1)} out of 5 based on ${doctor.ratingCount} patient review${doctor.ratingCount === 1 ? '' : 's'}.`
                : 'No patient reviews have been posted for this doctor yet.'}
            </p>
          </div>
          {reviews.length > 0 && (
            <button
              type="button"
              className="dpf-btn-outline"
              onClick={() => setShowAllReviews((prev) => !prev)}
            >
              {showAllReviews ? 'Hide reviews' : `View all reviews (${reviews.length})`}
            </button>
          )}
        </div>

        {reviews.length > 0 && !showAllReviews && (
          <p className="dpf-reviews-hint">
            Click <strong>View all reviews ({reviews.length})</strong> to read all ratings and feedback shared by patients.
          </p>
        )}

        {reviews.length > 0 && showAllReviews && (
          <div className="dpf-reviews-list">
            {reviews.map((rev) => (
              <article key={rev._id} className="dpf-review-item">
                <div className="dpf-review-top">
                  <div>
                    <strong>{rev.patientDisplayName || rev.patientUsername}</strong>
                    <span className="dpf-review-handle">@{rev.patientUsername}</span>
                  </div>
                  <span className="dpf-review-stars" aria-label={`${rev.rating} out of 5 stars`}>
                    {'★'.repeat(rev.rating)}{'☆'.repeat(Math.max(0, 5 - rev.rating))} ({rev.rating}/5)
                  </span>
                </div>
                <p className="dpf-review-body">
                  {rev.feedback || 'Rated without written comment.'}
                </p>
                <span className="dpf-review-date">
                  {rev.updatedAt ? new Date(rev.updatedAt).toLocaleDateString() : ''}
                </span>
              </article>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

export default DoctorPublicProfile;
