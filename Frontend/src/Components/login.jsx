import { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import axios from 'axios';
import { FiArrowRight, FiLock, FiMail, FiUser } from 'react-icons/fi';
import { API_BASE } from '../config/api';
import './Auth.css';

const API_BASE_URL = `${API_BASE}/patients`;

function Login() {
  const navigate = useNavigate();
  const location = useLocation();

  const [formData, setFormData] = useState({
    username: location.state?.username || '',
    password: '',
  });
  const [recoveryEmail, setRecoveryEmail] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [role, setRole] = useState(location.state?.role || 'user');
  const [mode, setMode] = useState('login');

  const [error, setError] = useState('');
  const [successMessage, setSuccessMessage] = useState(
    location.state?.message || ''
  );
  const [loading, setLoading] = useState(false);
  const [pendingDeletion, setPendingDeletion] = useState(false);
  const [pendingDeletionRole, setPendingDeletionRole] = useState('user');
  const [unverifiedUser, setUnverifiedUser] = useState(null);
  const [touched, setTouched] = useState({});
  const [submitted, setSubmitted] = useState(false);

  
  const isEmail = (val) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(val.trim());
  const isValidUsername = (val) => /^[A-Za-z0-9_.-]{3,30}$/.test(val.trim());

  const usernameError = (() => {
    if (!((mode === 'login' || mode === 'forgot') && (submitted || touched.username))) return '';
    const v = formData.username.trim();
    if (mode === 'login' && role === 'admin') {
      if (!v) return 'Admin email is required.';
      if (!isEmail(v)) return 'Enter a valid admin email address.';
      return '';
    }
    if (!v) return 'Username or email is required.';
    if (v.includes('@') && !isEmail(v)) return 'Enter a valid email address (e.g. name@example.com).';
    if (!v.includes('@') && !isValidUsername(v)) return 'Username must be 3–30 characters: letters, numbers, dots, underscores, or hyphens.';
    return '';
  })();

  const recoveryEmailError =
    mode === 'forgot-username' && submitted
      ? /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recoveryEmail.trim())
        ? ''
        : 'Enter a valid email address.'
      : '';
  const passwordError =
    mode === 'login' && (submitted || touched.password)
      ? formData.password ? '' : 'Password is required.'
      : '';

  const handleChange = (e) => {
    const { name, value } = e.target;
    if (name === 'recoveryEmail') {
      setRecoveryEmail(value);
    } else {
      setFormData((prev) => ({ ...prev, [name]: value }));
    }
    if (name === 'username') { setPendingDeletion(false); setPendingDeletionRole('user'); }
    if (error) setError('');
  };

  const handleBlur = (e) => {
    setTouched((prev) => ({ ...prev, [e.target.name]: true }));
  };

  const handleRestoreAccount = async () => {
    setError('');
    setLoading(true);
    try {
      const username = formData.username.trim();
      const restoreUrl = pendingDeletionRole === 'doctor'
        ? `${API_BASE}/doctors/restore-account`
        : `${API_BASE_URL}/restore-account`;

      const response = await axios.post(restoreUrl, {
        username,
        password: formData.password,
      });
      const restoredUser = response.data?.user;
      const userRole = restoredUser?.role || pendingDeletionRole || 'user';
      localStorage.setItem('healthcare_user', restoredUser?.username || username);
      localStorage.setItem('aura_role', userRole);
      localStorage.setItem(
        'healthcare_displayName',
        restoredUser?.displayName || restoredUser?.username || username
      );
      if (response.data?.medicalRecordsToken) {
        localStorage.setItem('aura_medical_records_token', response.data.medicalRecordsToken);
      }
      if (response.data?.doctorAccessToken) {
        localStorage.setItem('aura_doctor_access_token', response.data.doctorAccessToken);
      } else {
        localStorage.removeItem('aura_doctor_access_token');
      }
      localStorage.setItem('aura_user_avatar', restoredUser?.profilePic || '');
      if (restoredUser?.questionnaire) {
        localStorage.setItem(
          'aura_master_questionnaire',
          JSON.stringify({
            ...restoredUser.questionnaire,
            gender: restoredUser.gender || restoredUser.questionnaire.gender || '',
          })
        );
      }
      window.dispatchEvent(new Event('aura-profile-updated'));
      navigate(userRole === 'doctor' ? '/doctor-portal' : '/dashboard', {
        replace: true,
        state: { username: restoredUser?.username || username },
      });
    } catch (err) {
      setError(err.response?.data?.error || 'Could not restore this account.');
    } finally {
      setLoading(false);
    }
  };

  const switchMode = (nextMode) => {
    setMode(nextMode);
    setError('');
    setSuccessMessage('');
    setPendingDeletion(false);
    setPendingDeletionRole('user');
    setSubmitted(false);
    setTouched({});
  };

  const handleLogin = async (e) => {
    e.preventDefault();
    setError('');
    setSuccessMessage('');
    setSubmitted(true);

    const username = formData.username.trim();
    const { password } = formData;

    if (!username || !password) return;
    if (role === 'admin') {
      if (!isEmail(username)) return;
    } else {
      if (username.includes('@') && !isEmail(username)) return;
      if (!username.includes('@') && !isValidUsername(username)) return;
    }

    setLoading(true);
    try {
      let response;
      if (role === 'admin') {
        response = await axios.post(`${API_BASE}/admin/login`, { username, password });
      } else {
        const loginUrl =
          role === 'doctor'
            ? `${API_BASE}/doctors/login`
            : `${API_BASE}/patients/login`;

        try {
          response = await axios.post(loginUrl, { username, password });
        } catch (err) {
          if (err.response?.status === 403 && err.response?.data?.unverified) {
            throw err;
          }
          if (role !== 'doctor') {
            try {
              response = await axios.post(`${API_BASE}/admin/login`, { username, password });
            } catch {
              throw err;
            }
          } else {
            throw err;
          }
        }
      }

      const loggedInUser = response.data?.user;
      const userRole = loggedInUser?.role || 'user';
      const canonicalUsername = loggedInUser?.username || username;

      localStorage.setItem('healthcare_user', canonicalUsername);
      localStorage.setItem('aura_role', userRole);
      localStorage.setItem(
        'healthcare_displayName',
        loggedInUser?.displayName || loggedInUser?.username || canonicalUsername
      );
      if (response.data?.medicalRecordsToken) {
        localStorage.setItem(
          'aura_medical_records_token',
          response.data.medicalRecordsToken
        );
      }
      if (response.data?.doctorAccessToken) {
        localStorage.setItem('aura_doctor_access_token', response.data.doctorAccessToken);
      } else {
        localStorage.removeItem('aura_doctor_access_token');
      }
      if (response.data?.adminAccessToken) {
        localStorage.setItem('aura_admin_access_token', response.data.adminAccessToken);
      } else {
        localStorage.removeItem('aura_admin_access_token');
      }

      if (loggedInUser?.questionnaire) {
        localStorage.setItem(
          'aura_master_questionnaire',
          JSON.stringify({
            ...loggedInUser.questionnaire,
            gender:
              loggedInUser.gender || loggedInUser.questionnaire.gender || '',
          })
        );
      }
      window.dispatchEvent(new Event('aura-profile-updated'));

      setSuccessMessage(response.data?.message || 'Login successful');

      if (userRole === 'admin') {
        navigate('/admin-portal', { state: { username: canonicalUsername } });
      } else if (userRole === 'doctor') {
        navigate('/doctor-portal', { state: { username: canonicalUsername } });
      } else {
        navigate('/dashboard', { state: { username: canonicalUsername } });
      }
    } catch (err) {
      if (err.response?.data?.code === 'ACCOUNT_PENDING_DELETION' || err.response?.data?.pendingDeletion) {
        setPendingDeletion(true);
        setPendingDeletionRole(err.response?.data?.role || role);
        setError(err.response?.data?.error || 'This account is scheduled for deletion. Would you like to restore it?');
        return;
      }
      if (err.response?.data?.unverified) {
        setError(err.response?.data?.error || 'Please verify your email before signing in.');
        setUnverifiedUser({
          username: err.response?.data?.username || username,
          mailid: err.response?.data?.mailid || '',
          role: err.response?.data?.role || role,
        });
        return;
      }
      setError(
        err.response?.data?.error || 'Username or password is incorrect.'
      );
    } finally {
      setLoading(false);
    }
  };

  const handleSendOtp = async (e) => {
    e.preventDefault();
    setError('');
    setSuccessMessage('');
    setSubmitted(true);

    const username = formData.username.trim();
    if (!username) return;

    setLoading(true);
    try {
      const response = await axios.post(`${API_BASE_URL}/forgotpassword`, {
        username,
        purpose: 'password-reset',
      });
      sessionStorage.setItem(
        'pending_verify_user',
        JSON.stringify({ username, purpose: 'password-reset' })
      );
      navigate('/verify', {
        state: {
          username,
          purpose: 'password-reset',
          message:
            response.data?.message || "If that account exists, we've sent a 6-digit code to your email.",
        },
      });
    } catch (err) {
      setError(err.response?.data?.error || 'Failed to send OTP.');
    } finally {
      setLoading(false);
    }
  };

  const handleSendUsernameOtp = async (e) => {
    e.preventDefault();
    setError('');
    setSuccessMessage('');
    setSubmitted(true);

    const mailid = recoveryEmail.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(mailid)) return;

    setLoading(true);
    try {
      const response = await axios.post(`${API_BASE_URL}/forgot-username`, { mailid });
      sessionStorage.setItem(
        'pending_username_recovery',
        JSON.stringify({ mailid, source: 'login', purpose: 'username-recovery' })
      );
      navigate('/verify', {
        state: {
          mailid,
          purpose: 'username-recovery',
          source: 'login',
          message:
            response.data?.message || "If that account exists, we've sent a 6-digit code to your email.",
        },
      });
    } catch (err) {
      setError(err.response?.data?.error || 'Failed to send OTP.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="auth-page">
      <div className="auth-card-wrapper">
        <div className="auth-image-side auth-image-login">
          <div className="auth-image-content">
            <h3>Take charge of<br />your wellness journey</h3>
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
            <h1 className="auth-title">
              {mode === 'login' ? 'Welcome back' : 'Account recovery'}
            </h1>
            <p className="auth-subtitle">
              {mode === 'login'
                ? 'Sign in to continue your wellness journey.'
                : mode === 'forgot-username'
                  ? 'Enter the email address linked to your account to recover your username.'
                  : 'Enter your username and we will email you a 6-digit OTP.'}
            </p>
          </div>

          {error && (
            <div className="auth-alert auth-alert-error" role="alert">
              <div>{error}</div>
              {error.includes("User doesn't exist") && (
                <div style={{ marginTop: '6px' }}>
                  <Link to="/register" style={{ color: 'inherit', fontWeight: 'bold', textDecoration: 'underline' }}>
                    Click here to register
                  </Link>
                </div>
              )}
              {unverifiedUser && (
                <div style={{ marginTop: '8px' }}>
                  <button
                    type="button"
                    className="auth-link-btn"
                    style={{ textDecoration: 'underline', fontWeight: 'bold', color: 'inherit' }}
                    onClick={() => {
                      sessionStorage.setItem('pending_verify_user', JSON.stringify({
                        username: unverifiedUser.username,
                        mailid: unverifiedUser.mailid,
                        role: unverifiedUser.role,
                        purpose: 'verification',
                      }));
                      navigate('/verify', {
                        state: {
                          username: unverifiedUser.username,
                          mailid: unverifiedUser.mailid,
                          role: unverifiedUser.role,
                          purpose: 'verification',
                        },
                      });
                    }}
                  >
                    Enter your OTP to verify now →
                  </button>
                </div>
              )}
            </div>
          )}

        {successMessage && (
          <div className="auth-alert auth-alert-success" role="status">
            {successMessage}
          </div>
        )}

        {mode === 'login' ? (
          <form className="auth-form" onSubmit={handleLogin} noValidate>
            <div className="auth-field">
              <label className="auth-label auth-label-with-icon">
                <FiUser size={12} className="auth-label-icon" />
                <span>Sign in as:</span>
              </label>
              <div className="auth-role-segmented">
                <button
                  type="button"
                  className={`auth-role-seg-btn ${role === 'user' ? 'active' : ''}`}
                  onClick={() => { setRole('user'); setError(''); setPendingDeletion(false); setUnverifiedUser(null); }}
                >
                  Patient
                </button>
                <button
                  type="button"
                  className={`auth-role-seg-btn ${role === 'doctor' ? 'active' : ''}`}
                  onClick={() => { setRole('doctor'); setError(''); setPendingDeletion(false); setUnverifiedUser(null); }}
                >
                  Doctor
                </button>
                <button
                  type="button"
                  className={`auth-role-seg-btn ${role === 'admin' ? 'active' : ''}`}
                  onClick={() => { setRole('admin'); setError(''); setPendingDeletion(false); setUnverifiedUser(null); }}
                >
                  Admin
                </button>
              </div>
            </div>

            <div className="auth-field">
              <label className="auth-label auth-label-with-icon" htmlFor="login-username">
                {role === 'admin' ? (
                  <FiMail size={14} className="auth-label-icon" />
                ) : (
                  <FiUser size={14} className="auth-label-icon" />
                )}
                <span>{role === 'admin' ? 'Admin Email' : 'Username or Email'}</span>
              </label>
              <input
                id="login-username"
                name="username"
                type={role === 'admin' ? 'email' : 'text'}
                className="auth-input"
                placeholder={role === 'admin' ? 'Enter admin email' : 'Enter your username or email'}
                value={formData.username}
                onChange={handleChange}
                onBlur={handleBlur}
                autoComplete={role === 'admin' ? 'email' : 'username'}
                aria-invalid={Boolean(usernameError)}
                aria-describedby={usernameError ? 'login-username-error' : undefined}
              />
              {usernameError && <span className="auth-field-error" id="login-username-error">{usernameError}</span>}
            </div>

            <div className="auth-field">
              <div className="auth-label-row">
                <label className="auth-label auth-label-with-icon" htmlFor="login-password">
                  <FiLock size={14} className="auth-label-icon" />
                  <span>Password</span>
                </label>
                {role !== 'admin' && (
                  <div style={{ display: 'flex', gap: '10px' }}>
                    <button
                      type="button"
                      className="auth-link-btn"
                      onClick={() => switchMode('forgot')}
                    >
                      Forgot password?
                    </button>
                    <button
                      type="button"
                      className="auth-link-btn"
                      onClick={() => switchMode('forgot-username')}
                    >
                      Forgot username?
                    </button>
                  </div>
                )}
              </div>
              <div className="auth-input-wrap">
                <input
                  id="login-password"
                  name="password"
                  type={showPassword ? 'text' : 'password'}
                  className="auth-input auth-input-with-toggle"
                  placeholder="Minimum 8 characters"
                  value={formData.password}
                  onChange={handleChange}
                  onBlur={handleBlur}
                  autoComplete="current-password"
                  aria-invalid={Boolean(passwordError)}
                  aria-describedby={passwordError ? 'login-password-error' : undefined}
                />
                <button
                  type="button"
                  className="auth-toggle-btn"
                  onClick={() => setShowPassword((prev) => !prev)}
                >
                  {showPassword ? 'Hide' : 'Show'}
                </button>
              </div>
              {passwordError && <span className="auth-field-error" id="login-password-error">{passwordError}</span>}
            </div>

            <button
              type="submit"
              className="auth-submit-btn"
              disabled={loading}
            >
              <span>{loading ? 'Signing in...' : 'Sign In'}</span>
              <FiArrowRight size={16} />
            </button>
            {pendingDeletion && (
              <button
                type="button"
                className="auth-secondary-btn"
                onClick={handleRestoreAccount}
                disabled={loading || !formData.password}
              >
                {loading ? 'Restoring account...' : 'Restore account & sign in'}
              </button>
            )}
          </form>
        ) : mode === 'forgot' ? (
          <form className="auth-form" onSubmit={handleSendOtp} noValidate>
            <div className="auth-field">
              <label className="auth-label auth-label-with-icon" htmlFor="forgot-username">
                <FiUser size={14} className="auth-label-icon" />
                <span>Username</span>
              </label>
              <input
                id="forgot-username"
                name="username"
                type="text"
                className="auth-input"
                placeholder="Enter your username"
                value={formData.username}
                onChange={handleChange}
                onBlur={handleBlur}
                autoComplete="username"
                aria-invalid={Boolean(usernameError)}
                aria-describedby={usernameError ? 'forgot-username-error' : undefined}
              />
              {usernameError && <span className="auth-field-error" id="forgot-username-error">{usernameError}</span>}
            </div>

            <button
              type="submit"
              className="auth-submit-btn"
              disabled={loading}
            >
              <span>{loading ? 'Sending OTP...' : 'Send OTP'}</span>
              <FiArrowRight size={16} />
            </button>

            <button
              type="button"
              className="auth-secondary-btn"
              onClick={() => switchMode('login')}
            >
              Back to Sign In
            </button>
          </form>
        ) : (
          <form className="auth-form" onSubmit={handleSendUsernameOtp} noValidate>
            <div className="auth-field">
              <label className="auth-label auth-label-with-icon" htmlFor="recovery-email">
                <FiMail size={14} className="auth-label-icon" />
                <span>Account email</span>
              </label>
              <input
                id="recovery-email"
                name="recoveryEmail"
                type="email"
                className="auth-input"
                placeholder="Enter your registered email"
                value={recoveryEmail}
                onChange={handleChange}
                autoComplete="email"
                aria-invalid={Boolean(recoveryEmailError)}
                aria-describedby={recoveryEmailError ? 'recovery-email-error' : undefined}
              />
              {recoveryEmailError && (
                <span className="auth-field-error" id="recovery-email-error">
                  {recoveryEmailError}
                </span>
              )}
            </div>

            <button type="submit" className="auth-submit-btn" disabled={loading}>
              <span>{loading ? 'Sending OTP...' : 'Send username recovery OTP'}</span>
              <FiArrowRight size={16} />
            </button>
            <button
              type="button"
              className="auth-secondary-btn"
              onClick={() => switchMode('login')}
            >
              Back to Sign In
            </button>
          </form>
        )}

        {role !== 'admin' && (
          <div className="auth-footer">
            Don&apos;t have an account?{' '}
            <Link to="/register" className="auth-link">
              Create an account
            </Link>
          </div>
        )}
      </div>
    </div>
  </div>
);
}

export default Login;
