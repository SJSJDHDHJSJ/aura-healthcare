import { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import axios from 'axios';
import { API_BASE } from '../config/api';
import './Auth.css';

const API_BASE_URL = `${API_BASE}/patients`;

function getSavedPendingUser() {
  try {
    const raw = sessionStorage.getItem('pending_verify_user');
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function getSavedUsernameRecovery() {
  try {
    const raw = sessionStorage.getItem('pending_username_recovery');
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function Verification() {
  const navigate = useNavigate();
  const location = useLocation();
  const savedUser = getSavedPendingUser();
  const savedRecovery = getSavedUsernameRecovery();

  const initialUsername = location.state?.username || savedUser?.username || '';
  const mailid = location.state?.mailid || savedRecovery?.mailid || savedUser?.mailid || '';
  const purpose = location.state?.purpose || savedRecovery?.purpose || savedUser?.purpose || 'verification';
  const recoverySource = location.state?.source || savedRecovery?.source || 'login';
  const isPasswordReset = purpose === 'password-reset';
  const isUsernameRecovery = purpose === 'username-recovery';

  const [username, setUsername] = useState(initialUsername);
  const [otp, setOtp] = useState('');
  const [newUsername, setNewUsername] = useState('');
  const [recoveryToken, setRecoveryToken] = useState(savedRecovery?.recoveryToken || '');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState(location.state?.error || '');
  const [successMessage, setSuccessMessage] = useState(
    location.state?.message || ''
  );
  const [verifying, setVerifying] = useState(false);
  const [resending, setResending] = useState(false);

  const handleVerify = async (e) => {
    e.preventDefault();
    setError('');
    setSuccessMessage('');

    const trimmedUsername = username.trim();
    const trimmedOtp = otp.trim();

    if (isUsernameRecovery && recoveryToken) {
      if (!/^[A-Za-z0-9_.-]{3,30}$/.test(newUsername.trim())) {
        setError('Username must be 3–30 characters using letters, numbers, dots, underscores, or hyphens.');
        return;
      }

      setVerifying(true);
      try {
        const response = await axios.post(`${API_BASE_URL}/reset-username`, {
          recoveryToken,
          newUsername: newUsername.trim(),
        });
        const updatedUser = response.data?.user;
        const updatedUsername = updatedUser?.username || newUsername.trim();
        sessionStorage.removeItem('pending_username_recovery');

        if (recoverySource === 'settings') {
          localStorage.setItem('healthcare_user', updatedUsername);
          localStorage.setItem('aura_role', updatedUser?.role || 'user');
          localStorage.setItem(
            'healthcare_displayName',
            updatedUser?.displayName || updatedUsername
          );
          if (response.data?.medicalRecordsToken) {
            localStorage.setItem('aura_medical_records_token', response.data.medicalRecordsToken);
          }
          if (response.data?.doctorAccessToken) {
            localStorage.setItem('aura_doctor_access_token', response.data.doctorAccessToken);
          } else {
            localStorage.removeItem('aura_doctor_access_token');
          }
          window.dispatchEvent(new Event('aura-profile-updated'));
          window.dispatchEvent(new CustomEvent('aura-username-updated', {
            detail: { username: updatedUsername },
          }));
          navigate('/settings', { replace: true });
        } else {
          navigate('/login', {
            replace: true,
            state: {
              username: updatedUsername,
              message: 'Username updated successfully. Sign in with your new username.',
            },
          });
        }
      } catch (err) {
        const message = err.response?.data?.error || 'Failed to update username.';
        if (message.toLowerCase().includes('expired username recovery session')) {
          setRecoveryToken('');
          setNewUsername('');
          sessionStorage.removeItem('pending_username_recovery');
          setError('Your verification session expired. Request a new OTP to continue.');
        } else {
          setError(message);
        }
      } finally {
        setVerifying(false);
      }
      return;
    }

    if (isUsernameRecovery) {
      if (!mailid || trimmedOtp.length !== 6) {
        setError('Enter the 6-digit OTP sent to your email.');
        return;
      }
      setVerifying(true);
      try {
        const response = await axios.post(`${API_BASE_URL}/verify-username-otp`, {
          mailid,
          otp: trimmedOtp,
        });
        const ticket = response.data?.recoveryToken;
        if (!ticket) {
          throw new Error('The server did not issue a username recovery session.');
        }
        setRecoveryToken(ticket);
        setOtp('');
        sessionStorage.setItem(
          'pending_username_recovery',
          JSON.stringify({
            mailid,
            source: recoverySource,
            purpose: 'username-recovery',
            recoveryToken: ticket,
          })
        );
        setSuccessMessage('Email verified. You can now choose a new username.');
      } catch (err) {
        setOtp('');
        setError(err.response?.data?.error || err.message || 'Invalid OTP. Verification failed.');
      } finally {
        setVerifying(false);
      }
      return;
    }

    if (!trimmedUsername || !trimmedOtp) {
      setError('Username and OTP are required.');
      return;
    }
    if (isPasswordReset) {
      if (newPassword.length < 8) {
        setError('Password must be at least 8 characters.');
        return;
      }
      if (new TextEncoder().encode(newPassword).length > 72) {
        setError('Password is too long. Please choose a shorter password.');
        return;
      }
      if (newPassword !== confirmPassword) {
        setError('New passwords do not match.');
        return;
      }
    }

    setVerifying(true);
    try {
      if (isPasswordReset) {
        await axios.post(`${API_BASE_URL}/reset-password`, {
          username: trimmedUsername,
          otp: trimmedOtp,
          newPassword,
        });
        sessionStorage.removeItem('pending_verify_user');
        navigate('/login', {
          replace: true,
          state: { message: 'Password reset successfully. Sign in with your new password.' },
        });
        return;
      }

      const response = await axios.post(`${API_BASE_URL}/verify-otp`, {
        username: trimmedUsername,
        otp: trimmedOtp,
        purpose,
      });

      const verifiedUser = response.data?.user;
      const userRole =
        verifiedUser?.role ||
        location.state?.role ||
        savedUser?.role ||
        localStorage.getItem('aura_role') ||
        'user';

      sessionStorage.removeItem('pending_verify_user');
      localStorage.setItem('healthcare_user', trimmedUsername);
      localStorage.setItem('aura_role', userRole);
      localStorage.setItem(
        'healthcare_displayName',
        verifiedUser?.displayName || verifiedUser?.username || trimmedUsername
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

      if (verifiedUser?.questionnaire) {
        localStorage.setItem(
          'aura_master_questionnaire',
          JSON.stringify({
            ...verifiedUser.questionnaire,
            gender:
              verifiedUser.gender ||
              verifiedUser.questionnaire.gender ||
              savedUser?.gender ||
              '',
          })
        );
      }
      window.dispatchEvent(new Event('aura-profile-updated'));

      if (userRole === 'doctor') {
        navigate('/doctor-portal', {
          replace: true,
          state: { username: trimmedUsername },
        });
      } else {
        navigate('/dashboard', {
          replace: true,
          state: { username: trimmedUsername },
        });
      }
    } catch (err) {
      setOtp('');
      setError(
        err.response?.data?.error || 'Invalid OTP. Verification failed.'
      );
    } finally {
      setVerifying(false);
    }
  };

  const handleResendOtp = async () => {
    setError('');
    setSuccessMessage('');

    const trimmedUsername = username.trim();
    if (isUsernameRecovery) {
      if (!mailid) {
        setError('Enter the email address used for your account.');
        return;
      }
      setResending(true);
      try {
        const response = await axios.post(`${API_BASE_URL}/forgot-username`, { mailid });
        setSuccessMessage(
          response.data?.message || 'If an eligible account exists, an OTP has been sent to its registered email.'
        );
      } catch (err) {
        setError(err.response?.data?.error || 'Failed to resend OTP.');
      } finally {
        setResending(false);
      }
      return;
    }
    if (!trimmedUsername) {
      setError('Please enter your username first to resend the OTP.');
      return;
    }

    setResending(true);
    try {
      const response = await axios.post(`${API_BASE_URL}/forgotpassword`, {
        username: trimmedUsername,
        purpose,
      });
      setSuccessMessage(
        response.data?.message || 'A new OTP has been sent to your email.'
      );
    } catch (err) {
      setError(err.response?.data?.error || 'Failed to resend OTP.');
    } finally {
      setResending(false);
    }
  };

  return (
    <div className="auth-page">
      <div className="auth-card narrow">
        <div className="auth-brand">
          <span className="auth-brand-badge">A</span>
          <span className="auth-brand-name">AURA • Security</span>
        </div>

        <div className="auth-header">
          <h1 className="auth-title">
            {isPasswordReset
              ? 'Reset your password'
              : isUsernameRecovery
                ? recoveryToken ? 'Choose a new username' : 'Recover your username'
                : 'Verify your email'}
          </h1>
          <p className="auth-subtitle">
            {isUsernameRecovery ? (
              recoveryToken
                ? 'Your email is verified. Choose and save a new username for your account.'
                : <>Enter the 6-digit OTP sent to <strong>{mailid}</strong> to continue.</>
            ) : isPasswordReset ? (
              'Enter the OTP sent to your registered email and choose a new password.'
            ) : mailid ? (
              <>
                Enter the 6-digit OTP sent to <strong>{mailid}</strong> to
                complete verification and continue.
              </>
            ) : (
              'Enter the 6-digit OTP sent to your registered email address.'
            )}
          </p>
        </div>

        {error && (
          <div className="auth-alert auth-alert-error" role="alert">
            {error}
          </div>
        )}

        {successMessage && (
          <div className="auth-alert auth-alert-success" role="status">
            {successMessage}
          </div>
        )}

        <form className="auth-form" onSubmit={handleVerify}>
          {!initialUsername && !isUsernameRecovery && (
            <div className="auth-field">
              <label className="auth-label" htmlFor="verify-username">
                Username
              </label>
              <input
                id="verify-username"
                type="text"
                className="auth-input"
                placeholder="Enter your username"
                value={username}
                onChange={(e) => {
                  setUsername(e.target.value);
                  if (error) setError('');
                }}
                autoComplete="username"
                required
              />
            </div>
          )}

          {isPasswordReset && (
            <>
              <div className="auth-field">
                <label className="auth-label" htmlFor="reset-new-password">New password</label>
                <input
                  id="reset-new-password"
                  type="password"
                  className="auth-input"
                  placeholder="Minimum 8 characters"
                  minLength={8}
                  autoComplete="new-password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  required
                />
              </div>
              <div className="auth-field">
                <label className="auth-label" htmlFor="reset-confirm-password">Confirm new password</label>
                <input
                  id="reset-confirm-password"
                  type="password"
                  className="auth-input"
                  placeholder="Confirm your password"
                  minLength={8}
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  required
                />
              </div>
            </>
          )}

          {isUsernameRecovery && recoveryToken ? (
            <div className="auth-field">
              <label className="auth-label" htmlFor="recovery-new-username">New username</label>
              <input
                id="recovery-new-username"
                type="text"
                className="auth-input"
                placeholder="3–30 characters"
                minLength={3}
                maxLength={30}
                autoComplete="username"
                value={newUsername}
                onChange={(e) => {
                  setNewUsername(e.target.value);
                  if (error) setError('');
                }}
                required
              />
            </div>
          ) : (
            <>
              <div className="auth-field">
                <label className="auth-label" htmlFor="verify-otp">6-Digit OTP</label>
                <input
                  id="verify-otp"
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  className="auth-input auth-otp-input"
                  placeholder="000000"
                  value={otp}
                  onChange={(e) => {
                    const digitsOnly = e.target.value.replace(/\D/g, '');
                    setOtp(digitsOnly);
                    if (error) setError('');
                  }}
                  autoComplete="one-time-code"
                  autoFocus
                  required
                />
              </div>

              <div className="auth-resend-row">
                <span>Code expires in 5 minutes</span>
                <button
                  type="button"
                  className="auth-link-btn"
                  onClick={handleResendOtp}
                  disabled={resending}
                >
                  {resending ? 'Sending...' : 'Resend OTP'}
                </button>
              </div>
            </>
          )}

          <button
            type="submit"
            className="auth-submit-btn"
            disabled={
              verifying ||
              (isUsernameRecovery && recoveryToken
                ? !/^[A-Za-z0-9_.-]{3,30}$/.test(newUsername.trim())
                : otp.length !== 6)
            }
          >
            {verifying
              ? recoveryToken ? 'Saving username...' : 'Verifying OTP...'
              : isUsernameRecovery && recoveryToken
                ? 'Save New Username'
                : isUsernameRecovery
                  ? 'Verify OTP'
                  : 'Verify & Continue'}
          </button>
        </form>

        <div className="auth-footer">
          {purpose === 'verification' ? (
            <span style={{ color: 'var(--auth-muted, #888)', fontSize: '0.85rem' }}>
              You must complete email verification to access your account.
            </span>
          ) : (
            <>
              Want to use a different account?{' '}
              <Link to="/login" className="auth-link">
                Sign in
              </Link>{' '}
              or{' '}
              <Link to="/register" className="auth-link">
                Register
              </Link>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

export default Verification;
