import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import axios from 'axios';
import {
  FiActivity,
  FiArrowRight,
  FiAward,
  FiCheckCircle,
  FiCompass,
  FiLock,
  FiMail,
  FiShield,
  FiUser,
} from 'react-icons/fi';
import { API_BASE } from '../config/api';
import './Auth.css';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const USERNAME_PATTERN = /^[A-Za-z0-9_.-]{3,30}$/;

function validateRegistration(data) {
  const errors = {};
  const username = data.username.trim();
  const mailid = data.mailid.trim();

  if (!username) errors.username = 'Username is required.';
  else if (!USERNAME_PATTERN.test(username)) {
    errors.username = 'Use 3–30 letters, numbers, dots, underscores, or hyphens.';
  }

  if (!mailid) errors.mailid = 'Email address is required.';
  else if (!EMAIL_PATTERN.test(mailid)) errors.mailid = 'Enter a valid email address.';

  if (data.role === 'user' && !data.gender) errors.gender = 'Please select your gender.';
  if (data.role === 'doctor') {
    if (!data.specialty.trim()) errors.specialty = 'Medical specialty is required.';
    if (!data.qualifications.trim()) errors.qualifications = 'Qualifications & experience are required.';
  }

  if (!data.password) errors.password = 'Password is required.';
  else if (data.password.length < 8) errors.password = 'Password must be at least 8 characters.';
  else if (new TextEncoder().encode(data.password).length > 72) {
    errors.password = 'Password is too long. Please choose a shorter password.';
  }

  if (!data.confirmPassword) errors.confirmPassword = 'Please confirm your password.';
  else if (data.password !== data.confirmPassword) {
    errors.confirmPassword = 'Passwords do not match.';
  }

  return errors;
}

function Registration() {
  const navigate = useNavigate();

  const [formData, setFormData] = useState({
    role: 'user',
    username: '',
    mailid: '',
    gender: '',
    specialty: '',
    qualifications: '',
    licenseNumber: '',
    consultationFee: '$45 / session',
    password: '',
    confirmPassword: '',
  });
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [touched, setTouched] = useState({});
  const [submitted, setSubmitted] = useState(false);
  const validationErrors = validateRegistration(formData);
  const getFieldError = (name) =>
    submitted || touched[name] ? validationErrors[name] : '';

  const handleChange = (e) => {
    const { name, value } = e.target;
    setFormData((prev) => ({ ...prev, [name]: value }));
    if (error) setError('');
  };

  const handleBlur = (e) => {
    setTouched((prev) => ({ ...prev, [e.target.name]: true }));
  };

  const handleRoleSelect = (selectedRole) => {
    setFormData((prev) => ({ ...prev, role: selectedRole }));
    if (error) setError('');
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setSubmitted(true);

    const username = formData.username.trim();
    const mailid = formData.mailid.trim();
    const {
      role,
      gender,
      specialty,
      qualifications,
      licenseNumber,
      consultationFee,
      password,
    } = formData;

    if (Object.keys(validateRegistration(formData)).length > 0) return;

    setLoading(true);
    try {
      const registerEndpoint =
        role === 'doctor'
          ? `${API_BASE}/doctors/register`
          : `${API_BASE}/patients/register`;

      const registerRes = await axios.post(registerEndpoint, {
        username,
        mailid,
        password,
        role,
        gender: role === 'user' ? gender : '',
        specialty: role === 'doctor' ? specialty.trim() : '',
        qualifications: role === 'doctor' ? qualifications.trim() : '',
        licenseNumber: role === 'doctor' ? licenseNumber.trim() : '',
        consultationFee: role === 'doctor' ? consultationFee.trim() : '',
      });

      try {
        localStorage.setItem('aura_role', role);
        if (role === 'user') {
          const existingRaw = localStorage.getItem('aura_master_questionnaire');
          const existingProfile = existingRaw ? JSON.parse(existingRaw) : {};
          const updatedProfile = {
            ...existingProfile,
            gender,
          };
          localStorage.setItem(
            'aura_master_questionnaire',
            JSON.stringify(updatedProfile)
          );
        }
        window.dispatchEvent(new Event('aura-profile-updated'));
      } catch {
      }

      sessionStorage.setItem(
        'pending_verify_user',
        JSON.stringify({ username, mailid, role, gender, purpose: 'verification' })
      );

      navigate('/verify', {
        state: {
          username,
          mailid,
          role,
          purpose: 'verification',
          message:
            registerRes.data?.message ||
            'Registration successful! An OTP has been sent to your email.',
        },
      });
    } catch (err) {
      if (!err.response) {
        setError(
          `Cannot connect to the backend at ${API_BASE}. Please verify that the API is running.`
        );
      } else {
        setError(
          err.response?.data?.error || 'Registration failed. Please try again.'
        );
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="auth-page">
      <div className="auth-card-wrapper">
        <div className="auth-image-side auth-image-reg">
          <div className="auth-image-content">
            <h3>Your health, all in one place</h3>
            <p>Track. Improve. Thrive.</p>
            <div className="auth-image-divider">
              <span className="auth-divider-line" />
              <span className="auth-divider-heart">♡</span>
              <span className="auth-divider-line" />
            </div>
          </div>
        </div>

        <div className="auth-card">
          <div className="auth-brand">
            <span className="auth-brand-badge">A</span>
            <span className="auth-brand-name">AURA · AI Wellness</span>
          </div>

          <div className="auth-header">
            <h1 className="auth-title">Create your account</h1>
            <p className="auth-subtitle">
              Join as a patient or a doctor.
            </p>
          </div>

        {error && (
          <div className="auth-alert auth-alert-error" role="alert">
            {error}{' '}
            {error.includes('already exists') && (
              <Link to="/login" className="auth-link">Sign in</Link>
            )}
          </div>
        )}

        <form className="auth-form" onSubmit={handleSubmit} noValidate>
          <div className="auth-field">
            <label className="auth-label auth-label-with-icon">
              <FiUser size={14} className="auth-label-icon" />
              <span>I am registering as a:</span>
            </label>
            <div className="auth-role-segmented">
              <button
                type="button"
                className={`auth-role-seg-btn ${formData.role === 'user' ? 'active' : ''}`}
                onClick={() => handleRoleSelect('user')}
              >
                User / Patient
              </button>
              <button
                type="button"
                className={`auth-role-seg-btn ${formData.role === 'doctor' ? 'active' : ''}`}
                onClick={() => handleRoleSelect('doctor')}
              >
                Doctor
              </button>
            </div>
          </div>

          <div className="auth-field">
            <label className="auth-label auth-label-with-icon" htmlFor="reg-username">
              <FiUser size={14} className="auth-label-icon" />
              <span>{formData.role === 'doctor' ? 'Doctor Username' : 'Username'}</span>
            </label>
            <input
              id="reg-username"
              name="username"
              type="text"
              className="auth-input"
              placeholder={
                formData.role === 'doctor'
                  ? 'e.g., dr_sharma'
                  : 'Choose a unique username'
              }
              value={formData.username}
              onChange={handleChange}
              onBlur={handleBlur}
              autoComplete="username"
              aria-invalid={Boolean(getFieldError('username'))}
              aria-describedby={getFieldError('username') ? 'reg-username-error' : undefined}
            />
            {getFieldError('username') && <span className="auth-field-error" id="reg-username-error">{getFieldError('username')}</span>}
          </div>

          <div className="auth-field">
            <label className="auth-label auth-label-with-icon" htmlFor="reg-mailid">
              <FiMail size={14} className="auth-label-icon" />
              <span>Email Address</span>
            </label>
            <input
              id="reg-mailid"
              name="mailid"
              type="email"
              className="auth-input"
              placeholder="you@example.com"
              value={formData.mailid}
              onChange={handleChange}
              onBlur={handleBlur}
              autoComplete="email"
              aria-invalid={Boolean(getFieldError('mailid'))}
              aria-describedby={getFieldError('mailid') ? 'reg-mailid-error' : undefined}
            />
            {getFieldError('mailid') && <span className="auth-field-error" id="reg-mailid-error">{getFieldError('mailid')}</span>}
          </div>

          {formData.role === 'user' ? (
            <div className="auth-field">
              <label className="auth-label auth-label-with-icon" htmlFor="reg-gender">
                <FiCompass size={14} className="auth-label-icon" />
                <span>Gender</span>
              </label>
              <select
                id="reg-gender"
                name="gender"
                className="auth-input"
                value={formData.gender}
                onChange={handleChange}
                onBlur={handleBlur}
                aria-invalid={Boolean(getFieldError('gender'))}
                aria-describedby={getFieldError('gender') ? 'reg-gender-error' : undefined}
              >
                <option value="">Select your gender</option>
                <option value="Female">Female</option>
                <option value="Male">Male</option>
                <option value="Non-binary">Non-binary</option>
                <option value="Prefer not to say">Prefer not to say</option>
              </select>
              {getFieldError('gender') && <span className="auth-field-error" id="reg-gender-error">{getFieldError('gender')}</span>}
            </div>
          ) : (
            <>
              <div className="auth-field">
                <label className="auth-label auth-label-with-icon" htmlFor="reg-specialty">
                  <FiActivity size={14} className="auth-label-icon" />
                  <span>Medical Specialty</span>
                </label>
                <input
                  id="reg-specialty"
                  name="specialty"
                  type="text"
                  className="auth-input"
                  value={formData.specialty}
                  onChange={handleChange}
                  placeholder="Type your medical specialty"
                  maxLength={120}
                  onBlur={handleBlur}
                  aria-invalid={Boolean(getFieldError('specialty'))}
                  aria-describedby={getFieldError('specialty') ? 'reg-specialty-error' : undefined}
                />
                {getFieldError('specialty') && <span className="auth-field-error" id="reg-specialty-error">{getFieldError('specialty')}</span>}
              </div>

              <div className="auth-field">
                <label className="auth-label auth-label-with-icon" htmlFor="reg-qualifications">
                  <FiAward size={14} className="auth-label-icon" />
                  <span>Qualifications &amp; Experience</span>
                </label>
                <input
                  id="reg-qualifications"
                  name="qualifications"
                  type="text"
                  className="auth-input"
                  placeholder="e.g., MBBS, MD • 8 yrs exp"
                  value={formData.qualifications}
                  onChange={handleChange}
                  onBlur={handleBlur}
                  aria-invalid={Boolean(getFieldError('qualifications'))}
                  aria-describedby={getFieldError('qualifications') ? 'reg-qualifications-error' : undefined}
                />
                {getFieldError('qualifications') && <span className="auth-field-error" id="reg-qualifications-error">{getFieldError('qualifications')}</span>}
              </div>

              <div className="auth-field">
                <label className="auth-label auth-label-with-icon" htmlFor="reg-license">
                  <FiShield size={14} className="auth-label-icon" />
                  <span>Medical License Number</span>
                </label>
                <input
                  id="reg-license"
                  name="licenseNumber"
                  type="text"
                  className="auth-input"
                  placeholder="e.g., MCI-REG-88412"
                  value={formData.licenseNumber}
                  onChange={handleChange}
                />
              </div>
            </>
          )}

          <div className="auth-field">
            <label className="auth-label auth-label-with-icon" htmlFor="reg-password">
              <FiLock size={14} className="auth-label-icon" />
              <span>Password</span>
            </label>
            <div className="auth-input-wrap">
              <input
                id="reg-password"
                name="password"
                type={showPassword ? 'text' : 'password'}
                className="auth-input auth-input-with-toggle"
                placeholder="Minimum 8 characters"
                minLength={8}
                value={formData.password}
                onChange={handleChange}
                onBlur={handleBlur}
                autoComplete="new-password"
                aria-invalid={Boolean(getFieldError('password'))}
                aria-describedby={getFieldError('password') ? 'reg-password-error' : undefined}
              />
              <button
                type="button"
                className="auth-toggle-btn"
                onClick={() => setShowPassword((prev) => !prev)}
              >
                {showPassword ? 'Hide' : 'Show'}
              </button>
            </div>
            {getFieldError('password') && <span className="auth-field-error" id="reg-password-error">{getFieldError('password')}</span>}
          </div>

          <div className="auth-field">
            <label className="auth-label auth-label-with-icon" htmlFor="reg-confirm-password">
              <FiCheckCircle size={14} className="auth-label-icon" />
              <span>Confirm Password</span>
            </label>
            <input
              id="reg-confirm-password"
              name="confirmPassword"
              type={showPassword ? 'text' : 'password'}
              className="auth-input"
              placeholder="Confirm your password"
              minLength={8}
              value={formData.confirmPassword}
              onChange={handleChange}
              onBlur={handleBlur}
              autoComplete="new-password"
              aria-invalid={Boolean(getFieldError('confirmPassword'))}
              aria-describedby={getFieldError('confirmPassword') ? 'reg-confirm-password-error' : undefined}
            />
            {getFieldError('confirmPassword') && <span className="auth-field-error" id="reg-confirm-password-error">{getFieldError('confirmPassword')}</span>}
          </div>

          <button
            type="submit"
            className="auth-submit-btn"
            disabled={loading}
          >
            <span>
              {loading
                ? 'Creating account & sending OTP...'
                : formData.role === 'doctor'
                ? 'Register as Doctor'
                : 'Register as User'}
            </span>
            <FiArrowRight size={16} />
          </button>
        </form>

        <div className="auth-footer">
          Already have an account?{' '}
          <Link to="/login" className="auth-link">
            Sign in
          </Link>
        </div>
      </div>
    </div>
  </div>
);
}

export default Registration;
