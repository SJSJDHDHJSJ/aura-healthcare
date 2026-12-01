import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import axios from 'axios';
import { API_BASE } from '../config/api';
import { FiUser, FiLock, FiTrash2, FiCamera, FiCheck, FiGlobe, FiBell, FiBriefcase, FiSettings, FiMail, FiSlash, FiStar } from 'react-icons/fi';
import './Settings.css';


function getAccountAuthConfig() {
  const token =
    localStorage.getItem('aura_role') === 'doctor'
      ? localStorage.getItem('aura_doctor_access_token')
      : localStorage.getItem('aura_medical_records_token');
  return { headers: token ? { Authorization: `Bearer ${token}` } : {} };
}

function getProfileApiBase(currentRole) {
  return currentRole === 'doctor' ? `${API_BASE}/doctors` : `${API_BASE}/patients`;
}

const AVATAR_PRESETS = [
  '👩🏻', '👩🏽', '👩🏼', '👩🏾', '👨🏻', '👨🏽', '🧑🏻', '🌿'
];

function Settings() {
  const navigate = useNavigate();
  const storedUsername = localStorage.getItem('healthcare_user') || '';
  const [username, setUsername] = useState(storedUsername);
  const [savedUsername, setSavedUsername] = useState(storedUsername);
  const [displayName, setDisplayName] = useState(
    localStorage.getItem('healthcare_displayName') || storedUsername
  );
  const [profileCurrentPassword, setProfileCurrentPassword] = useState('');

  const [mailid, setMailid] = useState('');
  const [savedMailid, setSavedMailid] = useState('');
  const [profilePic, setProfilePic] = useState('');
  const [profileLoading, setProfileLoading] = useState(true);
  const [profileNotice, setProfileNotice] = useState('');
  const [profileNoticeType, setProfileNoticeType] = useState('success');
  const [usernameRecoveryLoading, setUsernameRecoveryLoading] = useState(false);
  const [deleteNotice, setDeleteNotice] = useState('');
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [passNotice, setPassNotice] = useState({ type: '', text: '' });
  const [passLoading, setPassLoading] = useState(false);
  const [passwordRecoveryLoading, setPasswordRecoveryLoading] = useState(false);
  const [timezone] = useState(() => {
    try {
      return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
    } catch {
      return 'UTC';
    }
  });
  const [timeFormat, setTimeFormat] = useState('12h');
  const [womensHealthEnabled, setWomensHealthEnabled] = useState(() => {
    try {
      const raw = localStorage.getItem('aura_master_questionnaire');
      const parsed = raw ? JSON.parse(raw) : {};
      const val = parsed.enableWomensHealth || '';
      return typeof val === 'string' && val.toLowerCase().startsWith('yes');
    } catch {
      return false;
    }
  });

  const [remindersEnabled, setRemindersEnabled] = useState(true);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleteLoading, setDeleteLoading] = useState(false);
  const [deletePassword, setDeletePassword] = useState('');
  const [role, setRole] = useState(() => localStorage.getItem('aura_role') || 'user');
  const [specialty, setSpecialty] = useState('');
  const [qualifications, setQualifications] = useState('');
  const [licenseNumber, setLicenseNumber] = useState('');
  const [consultationFee, setConsultationFee] = useState('');
  const [verifiedDoctor, setVerifiedDoctor] = useState(false);
  const [doctorRating, setDoctorRating] = useState({ averageRating: 0, ratingCount: 0 });
  const [blockedDoctors, setBlockedDoctors] = useState([]);
  const [blockedLoading, setBlockedLoading] = useState(
    () => (localStorage.getItem('aura_role') || 'user') !== 'doctor'
  );
  const [showAllBlocked, setShowAllBlocked] = useState(false);
  const [unblockingDoctor, setUnblockingDoctor] = useState('');
  const [blockedNotice, setBlockedNotice] = useState({ type: '', text: '' });
  useEffect(() => {
    if (!savedUsername) return;
    const currentRole = localStorage.getItem('aura_role') || 'user';

    axios
      .get(`${getProfileApiBase(currentRole)}/profile/${savedUsername}`, getAccountAuthConfig())
      .then((res) => {
        const u = res.data?.user;
        if (u) {
          setMailid(u.mailid || '');
          setSavedMailid(u.mailid || '');
          setDisplayName(u.displayName || u.username || savedUsername);
          if (u.profilePic) setProfilePic(u.profilePic);
          setRole(u.role || 'user');
          setSpecialty(u.specialty || '');
          setQualifications(u.qualifications || '');
          setLicenseNumber(u.licenseNumber || '');
          setConsultationFee(u.consultationFee || '');
          setVerifiedDoctor(!!u.verifiedDoctor);
          setDoctorRating({
            averageRating: Number(u.averageRating || 0),
            ratingCount: Number(u.ratingCount || 0),
          });
        }
      })
      .catch((err) => {
        setProfileNoticeType('error');
        setProfileNotice(err.response?.data?.error || 'Could not load your profile.');
      })
      .finally(() => setProfileLoading(false));

    if (currentRole !== 'doctor') {
      axios
        .get(`${API_BASE}/engagement/blocked-doctors`, getAccountAuthConfig())
        .then((res) => {
          setBlockedDoctors(res.data?.blockedDoctors || []);
        })
        .catch(() => {})
        .finally(() => setBlockedLoading(false));
    }
  }, [savedUsername]);

  const handleUnblockDoctor = async (doctorUsername) => {
    setUnblockingDoctor(doctorUsername);
    setBlockedNotice({ type: '', text: '' });
    try {
      const response = await axios.delete(
        `${API_BASE}/engagement/blocked-doctors/${encodeURIComponent(doctorUsername)}`,
        getAccountAuthConfig()
      );
      setBlockedDoctors((prev) =>
        prev.filter((item) => item.doctorUsername !== doctorUsername)
      );
      setBlockedNotice({
        type: 'success',
        text: response.data?.message || 'Doctor unblocked successfully.',
      });
    } catch (error) {
      setBlockedNotice({
        type: 'error',
        text: error.response?.data?.error || 'Could not unblock this account.',
      });
    } finally {
      setUnblockingDoctor('');
    }
  };
  const handlePhotoUpload = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
      setProfileNoticeType('error');
      setProfileNotice('Choose a profile image smaller than 5 MB.');
      return;
    }

    const reader = new FileReader();
    reader.onloadend = () => {
      const base64 = reader.result;
      setProfilePic(base64);
      localStorage.setItem('aura_user_avatar', base64);
      window.dispatchEvent(new Event('aura-profile-updated'));
    };
    reader.readAsDataURL(file);
  };

  const handleSelectPreset = (emoji) => {
    setProfilePic(emoji);
    localStorage.setItem('aura_user_avatar', emoji);
    window.dispatchEvent(new Event('aura-profile-updated'));
  };
  const handleSaveProfile = async (e) => {
    e.preventDefault();
    setProfileNotice('');
    setProfileNoticeType('success');
    try {
      const nextUsername = username.trim();
      const res = await axios.put(`${getProfileApiBase(role)}/profile/${savedUsername}`, {
        newUsername: nextUsername,
        displayName,
        currentPassword: profileCurrentPassword,
        mailid,
        profilePic,
        specialty,
        qualifications,
        licenseNumber,
        consultationFee,
      }, getAccountAuthConfig());
      const updatedUser = res.data?.user;
      const updatedUsername = updatedUser?.username || nextUsername;
      setMailid(updatedUser?.mailid || mailid);
      setSavedMailid(updatedUser?.mailid || mailid);
      setUsername(updatedUsername);
      setSavedUsername(updatedUsername);
      setProfileCurrentPassword('');
      localStorage.setItem('healthcare_user', updatedUsername);
      localStorage.setItem(
        'healthcare_displayName',
        updatedUser?.displayName || displayName.trim() || updatedUsername
      );
      localStorage.setItem('aura_role', updatedUser?.role || role);
      localStorage.setItem('aura_user_avatar', profilePic);
      window.dispatchEvent(new Event('aura-profile-updated'));
      setProfileNotice('Profile details saved successfully!');
      setTimeout(() => setProfileNotice(''), 3000);
    } catch (err) {
      setProfileNoticeType('error');
      setProfileNotice(err.response?.data?.error || 'Failed to update profile details.');
    }
  };

  const handleUsernameRecovery = async () => {
    setProfileNotice('');
    setProfileNoticeType('success');
    const recoveryEmail = savedMailid.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recoveryEmail)) {
      setProfileNoticeType('error');
      setProfileNotice('Add a valid email address to your profile before recovering your username.');
      return;
    }

    setUsernameRecoveryLoading(true);
    try {
      const response = await axios.post(`${API_BASE}/patients/forgot-username`, {
        mailid: recoveryEmail,
      });
      sessionStorage.setItem(
        'pending_username_recovery',
        JSON.stringify({
          mailid: recoveryEmail,
          source: 'settings',
          purpose: 'username-recovery',
        })
      );
      navigate('/verify', {
        state: {
          mailid: recoveryEmail,
          source: 'settings',
          purpose: 'username-recovery',
          message:
            response.data?.message || 'If an eligible account exists, an OTP has been sent to its registered email.',
        },
      });
    } catch (err) {
      setProfileNoticeType('error');
      setProfileNotice(err.response?.data?.error || 'Could not send a username recovery OTP.');
    } finally {
      setUsernameRecoveryLoading(false);
    }
  };
  const handleChangePassword = async (e) => {
    e.preventDefault();
    setPassNotice({ type: '', text: '' });

    if (!currentPassword || !newPassword || !confirmPassword) {
      setPassNotice({ type: 'error', text: 'All password fields are required.' });
      return;
    }

    if (newPassword !== confirmPassword) {
      setPassNotice({ type: 'error', text: 'New passwords do not match.' });
      return;
    }

    if (newPassword.length < 8) {
      setPassNotice({ type: 'error', text: 'Password must be at least 8 characters.' });
      return;
    }
    if (new TextEncoder().encode(newPassword).length > 72) {
      setPassNotice({ type: 'error', text: 'Password is too long. Please choose a shorter password.' });
      return;
    }

    setPassLoading(true);
    try {
      const response = await axios.post(`${getProfileApiBase(role)}/change-password`, {
        username: savedUsername,
        currentPassword,
        newPassword,
      });
      if (response.data?.medicalRecordsToken) {
        localStorage.setItem(
          'aura_medical_records_token',
          response.data.medicalRecordsToken
        );
      }
      if (response.data?.doctorAccessToken) {
        localStorage.setItem('aura_doctor_access_token', response.data.doctorAccessToken);
      }
      setPassNotice({ type: 'success', text: 'Password changed successfully!' });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
    } catch (err) {
      setPassNotice({
        type: 'error',
        text: err.response?.data?.error || 'Failed to change password. Check your current password.',
      });
    } finally {
      setPassLoading(false);
    }
  };

  const handlePasswordRecovery = async () => {
    setPassNotice({ type: '', text: '' });
    const recoveryUsername = savedUsername.trim();
    if (!recoveryUsername) {
      setPassNotice({ type: 'error', text: 'Your account username could not be found.' });
      return;
    }

    setPasswordRecoveryLoading(true);
    try {
      const response = await axios.post(`${getProfileApiBase(role)}/forgotpassword`, {
        username: recoveryUsername,
        purpose: 'password-reset',
      });
      sessionStorage.setItem(
        'pending_verify_user',
        JSON.stringify({ username: recoveryUsername, purpose: 'password-reset' })
      );
      navigate('/verify', {
        state: {
          username: recoveryUsername,
          purpose: 'password-reset',
          message:
            response.data?.message ||
            'If an eligible account exists, an OTP has been sent to its registered email.',
        },
      });
    } catch (err) {
      setPassNotice({
        type: 'error',
        text: err.response?.data?.error || 'Could not send a password reset OTP.',
      });
    } finally {
      setPasswordRecoveryLoading(false);
    }
  };
  const handleToggleWomensHealth = (e) => {
    const checked = e.target.checked;
    setWomensHealthEnabled(checked);

    try {
      const raw = localStorage.getItem('aura_master_questionnaire');
      const parsed = raw ? JSON.parse(raw) : {};
      parsed.enableWomensHealth = checked ? "Yes, personalize Women's Health for me" : 'No, skip this module';
      localStorage.setItem('aura_master_questionnaire', JSON.stringify(parsed));
      window.dispatchEvent(new Event('aura-profile-updated'));

      axios.put(`${API_BASE}/patients/profile/${savedUsername}`, {
        questionnaire: parsed,
      }, getAccountAuthConfig()).catch(() => {});
    } catch {}
  };
  const handleDeleteAccount = async () => {
    if (!deletePassword) {
      setDeleteNotice('Enter your current password to confirm account deletion.');
      return;
    }
    setDeleteLoading(true);
    try {
      const res = await axios.delete(`${getProfileApiBase(role)}/profile/${savedUsername}`, {
        data: { password: deletePassword },
        ...getAccountAuthConfig(),
      });
      localStorage.removeItem('healthcare_user');
      localStorage.removeItem('aura_role');
      localStorage.removeItem('aura_medical_records_token');
      localStorage.removeItem('aura_doctor_access_token');
      localStorage.removeItem('healthcare_displayName');
      localStorage.removeItem('aura_user_avatar');
      localStorage.removeItem('aura_master_questionnaire');
      window.dispatchEvent(new Event('aura-profile-updated'));
      navigate('/login', {
        replace: true,
        state: {
          username: savedUsername,
          message: `${res.data?.message || 'Account scheduled for deletion.'} Sign in with your password to restore it before ${new Date(res.data?.deletionScheduledFor).toLocaleDateString()}.`,
        },
      });
    } catch (err) {
      setDeleteNotice(err.response?.data?.error || 'Failed to schedule account deletion.');
      setDeleteLoading(false);
    }
  };

  return (
    <div className="st-container">
      <header className="st-header">
        <div className="st-header-icon" aria-hidden="true">
          <FiSettings />
        </div>
        <div className="st-header-copy">
          <h1>Account &amp; System Settings</h1>
          <p>Manage your identity, account security, and workspace preferences.</p>
        </div>
      </header>

      <div className="st-grid">
        <section className="st-card st-card-profile">
          <h2><FiUser /> Profile &amp; Picture</h2>
          <p className="st-sub">Customize your profile photo, display initials, and email address.</p>

          <form className="st-profile-form" onSubmit={handleSaveProfile}>
            <div className="st-avatar-row">
              {profilePic && profilePic.length > 5 ? (
                <img src={profilePic} alt={username} className="st-avatar-preview" />
              ) : (
                <div className="st-avatar-preview">
                  {profilePic || username.charAt(0).toUpperCase()}
                </div>
              )}

              <div>
                <label className="st-avatar-btn">
                  <FiCamera /> Change Photo
                  <input type="file" accept="image/*" style={{ display: 'none' }} onChange={handlePhotoUpload} />
                </label>

                <div className="st-avatar-presets">
                  {AVATAR_PRESETS.map((p) => (
                    <button key={p} type="button" className="st-preset-pill" onClick={() => handleSelectPreset(p)}>
                      {p}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="st-form-group">
              <label htmlFor="settings-username">Username</label>
              <input
                id="settings-username"
                type="text"
                className="st-input"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                minLength={3}
                maxLength={30}
                pattern="[A-Za-z0-9_.-]+"
                required
              />
              <button
                type="button"
                className="st-btn-outline st-recovery-btn"
                onClick={handleUsernameRecovery}
                disabled={usernameRecoveryLoading || profileLoading}
              >
                {usernameRecoveryLoading ? 'Sending verification code...' : 'Reset username with email OTP'}
              </button>
              <span className="st-field-hint">
                We’ll send a one-time code to your account email before you choose a new username.
              </span>
            </div>

            <div className="st-form-group">
              <label htmlFor="settings-display-name">Display name</label>
              <input
                id="settings-display-name"
                type="text"
                className="st-input"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                maxLength={60}
                placeholder="How your name appears to others"
              />
              <span className="st-field-hint">This name does not need to be unique.</span>
            </div>

            {username.trim() !== savedUsername && (
              <div className="st-form-group">
                <label htmlFor="profile-current-password">Current password to change username</label>
                <input
                  id="profile-current-password"
                  type="password"
                  className="st-input"
                  value={profileCurrentPassword}
                  onChange={(e) => setProfileCurrentPassword(e.target.value)}
                  autoComplete="current-password"
                  required
                />
              </div>
            )}

            <div className="st-form-group">
              <label htmlFor="settings-email">Email Address</label>
              <input id="settings-email" type="email" className="st-input" value={mailid} onChange={(e) => setMailid(e.target.value)} placeholder="your.email@example.com" required />
            </div>

            {role === 'doctor' && (
              <>
                <h3><FiBriefcase /> Doctor Details</h3>
                <div className="st-form-group">
                  <label>Specialty</label>
                  <input type="text" className="st-input" value={specialty} onChange={(e) => setSpecialty(e.target.value)} placeholder="e.g. Internal Medicine &amp; Preventive Care" />
                </div>
                <div className="st-form-group">
                  <label>Qualifications</label>
                  <input type="text" className="st-input" value={qualifications} onChange={(e) => setQualifications(e.target.value)} placeholder="MBBS, MD" />
                </div>
                <div className="st-form-group">
                  <label>License Number</label>
                  <input type="text" className="st-input" value={licenseNumber} onChange={(e) => setLicenseNumber(e.target.value)} placeholder="License #" />
                </div>
                <div className="st-form-group">
                  <label>Consultation Fee</label>
                  <input type="text" className="st-input" value={consultationFee} onChange={(e) => setConsultationFee(e.target.value)} placeholder="$45 / session" />
                </div>
                <p className="st-sub">{verifiedDoctor ? 'Your clinician profile is verified.' : 'Your clinician profile is awaiting verification.'}</p>
                <div className="st-rating-summary">
                  <FiStar aria-hidden="true" />
                  <span>
                    Patient Rating:{' '}
                    <strong>
                      {doctorRating.ratingCount > 0
                        ? `${doctorRating.averageRating.toFixed(1)} / 5 (${doctorRating.ratingCount} rating${doctorRating.ratingCount === 1 ? '' : 's'})`
                        : 'No ratings yet'}
                    </strong>
                  </span>
                </div>
              </>
            )}

            <button type="submit" className="st-btn" disabled={profileLoading}>
              <FiCheck /> {profileLoading ? 'Loading profile...' : 'Save Profile'}
            </button>

            {profileNotice && (
              <div className={`st-notice ${profileNoticeType}`} style={{ marginTop: '12px' }} role={profileNoticeType === 'error' ? 'alert' : 'status'}>{profileNotice}</div>
            )}
          </form>
        </section>

        <section className="st-card st-card-password">
          <h2><FiLock /> Change Password</h2>
          <p className="st-sub">Ensure your account uses a strong, secure passphrase.</p>

          <form onSubmit={handleChangePassword}>
            <div className="st-form-group">
              <label>Current Password</label>
              <input type="password" className="st-input" placeholder="••••••••" value={currentPassword} onChange={(e) => setCurrentPassword(e.target.value)} />
            </div>

            <div className="st-form-group">
              <label>New Password</label>
              <input type="password" className="st-input" placeholder="Minimum 8 characters" minLength={8} value={newPassword} onChange={(e) => setNewPassword(e.target.value)} autoComplete="new-password" />
            </div>

            <div className="st-form-group">
              <label>Confirm New Password</label>
              <input type="password" className="st-input" placeholder="Repeat new password" minLength={8} value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} autoComplete="new-password" />
            </div>

            <button type="submit" className="st-btn" disabled={passLoading}>
              {!passLoading && <FiLock aria-hidden="true" />}
              {passLoading ? 'Updating Password...' : 'Update Password'}
            </button>

            {passNotice.text && (
              <div className={`st-notice ${passNotice.type}`}>{passNotice.text}</div>
            )}
          </form>
          <button
            type="button"
            className="st-password-recovery"
            onClick={handlePasswordRecovery}
            disabled={passwordRecoveryLoading || passLoading}
          >
            <FiMail aria-hidden="true" />
            {passwordRecoveryLoading ? 'Sending reset code...' : 'Forgot password?'}
          </button>
          <p className="st-password-recovery-hint">
            We&apos;ll email a verification code to your registered account address.
          </p>
        </section>

        <section className="st-card st-card-preferences">
          <h2><FiGlobe /> Timezone &amp; Regional Formatting</h2>
          <p className="st-sub">Detected automatically from this device; appointment times use your local timezone.</p>

          <div className="st-form-group">
            <label>Detected Timezone</label>
            <input type="text" className="st-input" value={timezone} disabled style={{ opacity: 0.8 }} />
          </div>

          <div className="st-form-group">
            <label>Time Format</label>
            <select className="st-input" value={timeFormat} onChange={(e) => setTimeFormat(e.target.value)}>
              <option value="12h">12-Hour Clock (e.g. 09:30 AM)</option>
              <option value="24h">24-Hour Clock (e.g. 09:30)</option>
            </select>
          </div>

          {role !== 'doctor' && (
            <>
              <div className="st-toggle-row">
                <div className="st-toggle-label">
                  <strong><FiBell style={{ verticalAlign: 'middle', marginRight: '4px' }} /> Daily Health Reminders</strong>
                  <span>Receive timely nudges for hydration, movement, and sleep</span>
                </div>
                <label className="st-switch">
                  <input type="checkbox" checked={remindersEnabled} onChange={(e) => setRemindersEnabled(e.target.checked)} />
                  <span className="st-slider" />
                </label>
              </div>

              <div className="st-toggle-row">
                <div className="st-toggle-label">
                  <strong>🌸 Women&apos;s Health Module</strong>
                  <span>Display reproductive, hormonal, and life‑stage care in sidebar</span>
                </div>
                <label className="st-switch">
                  <input type="checkbox" checked={womensHealthEnabled} onChange={handleToggleWomensHealth} />
                  <span className="st-slider" />
                </label>
              </div>
            </>
          )}
        </section>

        {role !== 'doctor' && (
          <section className="st-card st-card-blocked">
            <div className="st-blocked-header">
              <div>
                <h2><FiSlash /> Blocked Accounts ({blockedDoctors.length})</h2>
                <p className="st-sub">
                  Doctors you block disappear from your options, and you disappear from theirs.
                </p>
              </div>
              {blockedDoctors.length > 0 && (
                <button
                  type="button"
                  className="st-btn-outline"
                  onClick={() => setShowAllBlocked((prev) => !prev)}
                >
                  {showAllBlocked ? 'Show less' : 'See more'}
                </button>
              )}
            </div>

            {blockedNotice.text && (
              <div
                className={`st-notice ${blockedNotice.type}`}
                role={blockedNotice.type === 'error' ? 'alert' : 'status'}
              >
                {blockedNotice.text}
              </div>
            )}

            {blockedLoading ? (
              <p className="st-sub">Loading blocked accounts...</p>
            ) : blockedDoctors.length === 0 ? (
              <p className="st-sub">You have not blocked any accounts.</p>
            ) : !showAllBlocked ? (
              <p className="st-sub">
                {blockedDoctors.length} blocked doctor account{blockedDoctors.length === 1 ? '' : 's'}. Click <strong>See more</strong> to view or unblock them.
              </p>
            ) : (
              <div className="st-blocked-list">
                {blockedDoctors.map((item) => (
                  <div key={item.doctorUsername} className="st-blocked-row">
                    <div>
                      <strong>{item.doctorName}</strong>
                      <div className="st-blocked-meta">
                        @{item.doctorUsername} · {item.specialty}
                        {item.blockedAt && ` · Blocked ${new Date(item.blockedAt).toLocaleDateString()}`}
                      </div>
                    </div>
                    <button
                      type="button"
                      className="st-btn-outline"
                      disabled={unblockingDoctor === item.doctorUsername}
                      onClick={() => handleUnblockDoctor(item.doctorUsername)}
                    >
                      {unblockingDoctor === item.doctorUsername ? 'Unblocking...' : 'Unblock'}
                    </button>
                  </div>
                ))}
              </div>
            )}
          </section>
        )}

        <section className="st-card danger">
          <div className="st-danger-copy">
            <h2><FiTrash2 /> Danger Zone</h2>
            <p className="st-sub">
              Your account will be scheduled for permanent deletion in 30 days. Until then, sign in with your password to restore it.
            </p>
          </div>

          {!confirmDelete ? (
            <button type="button" className="st-btn-danger" onClick={() => setConfirmDelete(true)}>
              Delete My Account
            </button>
          ) : (
            <div className="st-danger-confirm">
              <p>
                Confirm your password to begin the 30-day deletion period. Your account will be hidden while pending and can be restored by signing in during that period.
              </p>
              <div className="st-form-group">
                <label htmlFor="delete-current-password">Current password</label>
                <input
                  id="delete-current-password"
                  type="password"
                  className="st-input"
                  value={deletePassword}
                  onChange={(e) => setDeletePassword(e.target.value)}
                  autoComplete="current-password"
                  required
                />
              </div>
              {deleteNotice && <div className="st-notice error" role="alert">{deleteNotice}</div>}
              <div className="st-danger-actions">
                <button type="button" className="st-btn-danger" disabled={deleteLoading} onClick={handleDeleteAccount}>
                  {deleteLoading ? 'Scheduling deletion...' : 'Schedule account deletion'}
                </button>
                <button type="button" className="st-btn-outline" onClick={() => {
                  setConfirmDelete(false);
                  setDeletePassword('');
                  setDeleteNotice('');
                }}>
                  Cancel
                </button>
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}

export default Settings;
