import { useEffect, useState } from 'react';
import { NavLink, useNavigate, useLocation } from 'react-router-dom';
import axios from 'axios';
import {
  FiHome,
  FiSearch,
  FiBell,
  FiSettings,
  FiLogOut,
  FiFileText,
  FiMenu,
  FiX,
  FiUsers,
  FiCalendar,
  FiMail,
  FiBarChart2,
  FiHeart,
  FiMessageSquare,
  FiShield,
  FiStar,
} from 'react-icons/fi';
import { LuDumbbell, LuStethoscope } from 'react-icons/lu';
import { MdOutlineRestaurant, MdOutlineSpa } from 'react-icons/md';
import { RiRobot2Line, RiLeafLine } from 'react-icons/ri';
import { IoAnalyticsOutline } from 'react-icons/io5';
import { API_BASE } from '../config/api';
import './Navbar.css';

function checkWomensHealthEnabled() {
  try {
    const raw = localStorage.getItem('aura_master_questionnaire');
    const parsed = raw ? JSON.parse(raw) : {};
    const val = parsed.enableWomensHealth || parsed.trackCycle || '';
    return typeof val === 'string' && val.toLowerCase().startsWith('yes');
  } catch {
    return false;
  }
}

function getStoredAvatar() {
  return localStorage.getItem('aura_user_avatar') || '';
}

const ROUTE_TITLES = {
  '/dashboard': 'Home',
  '/nutrition': 'Nutrition & Diet',
  '/fitness': 'Fitness & Lifestyle',
  '/womens-health': "Women's Health",
  '/menstrual-health': "Women's Health",
  '/ai-assistant': 'AI Health Assistant',
  '/questionnaire': 'Health Analytics & Profile',
  '/meet-doctor': 'Doctor Consultations',
  '/medical-records': 'Medical Records',
  '/contact-support': 'Contact Support',
  '/doctor-portal': 'Doctor Dashboard',
  '/doctor-portal/patients': 'Patients',
  '/doctor-portal/appointments': 'Appointments',
  '/doctor-portal/messages': 'Messages',
  '/doctor-portal/reports': 'Reports & Reviews',
  '/admin-portal': 'Admin Overview',
  '/admin-portal/doctors': 'Doctor Verification & Management',
  '/admin-portal/consultations': 'Consultations Overview',
  '/admin-portal/feedback': 'Doctor Ratings & Patient Feedback',
  '/admin-portal/messages': 'Messages',
  '/settings': 'Account & Settings',
};

function Navbar({ children }) {
  const navigate = useNavigate();
  const location = useLocation();
  const [displayName, setDisplayName] = useState(
    () =>
      localStorage.getItem('healthcare_displayName') ||
      localStorage.getItem('healthcare_user') ||
      'Arya'
  );
  const role = localStorage.getItem('aura_role') || 'user';
  const isDoctor = role === 'doctor';
  const isAdmin = role === 'admin';
  const isBotanicalPortal = isDoctor || isAdmin;

  const [womensHealthEnabled, setWomensHealthEnabled] = useState(checkWomensHealthEnabled);
  const [avatar, setAvatar] = useState(getStoredAvatar);
  const [searchQuery, setSearchQuery] = useState('');
  const [showNotification, setShowNotification] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [doctorMessageCount, setDoctorMessageCount] = useState(0);
  const [adminMessageCount, setAdminMessageCount] = useState(0);
  const [adminOpenReportsCount, setAdminOpenReportsCount] = useState(0);

  useEffect(() => {
    const syncProfile = () => {
      setDisplayName(
        localStorage.getItem('healthcare_displayName') ||
          localStorage.getItem('healthcare_user') ||
          'Arya'
      );
      setWomensHealthEnabled(checkWomensHealthEnabled());
      setAvatar(getStoredAvatar());
    };

    window.addEventListener('aura-profile-updated', syncProfile);
    window.addEventListener('storage', syncProfile);
    return () => {
      window.removeEventListener('aura-profile-updated', syncProfile);
      window.removeEventListener('storage', syncProfile);
    };
  }, []);

  useEffect(() => {
    if (!isDoctor) return undefined;
    const token = localStorage.getItem('aura_doctor_access_token');
    if (!token) return undefined;

    let active = true;
    const fetchCount = () => {
      axios
        .get(`${API_BASE}/engagement/messages/my`, {
          headers: { Authorization: `Bearer ${token}` },
        })
        .then((res) => {
          if (active) {
            const list = (res.data?.messages || []).filter(
              (m) => !(m.archived ?? m.archivedByParticipant)
            );
            setDoctorMessageCount(list.length);
          }
        })
        .catch(() => {});
    };

    fetchCount();
    const handleMsgSync = () => fetchCount();
    window.addEventListener('aura-doctor-messages-updated', handleMsgSync);
    return () => {
      active = false;
      window.removeEventListener('aura-doctor-messages-updated', handleMsgSync);
    };
  }, [isDoctor]);

  useEffect(() => {
    if (!isAdmin) return undefined;
    const token =
      localStorage.getItem('aura_admin_access_token') ||
      localStorage.getItem('aura_medical_records_token');
    if (!token) return undefined;

    let active = true;
    const auth = { headers: { Authorization: `Bearer ${token}` } };
    const fetchAdminBadges = () => {
      Promise.all([
        axios.get(`${API_BASE}/engagement/admin/messages`, auth).catch(() => ({ data: { messages: [] } })),
        axios.get(`${API_BASE}/admin/overview`, auth).catch(() => ({ data: { counts: {} } })),
      ]).then(([msgRes, overviewRes]) => {
        if (!active) return;
        const activeAdminMsgs = (msgRes.data?.messages || []).filter(
          (m) => !(m.archived ?? m.archivedByAdmin)
        );
        setAdminMessageCount(activeAdminMsgs.length);
        setAdminOpenReportsCount(Number(overviewRes.data?.counts?.openReports || 0));
      });
    };

    fetchAdminBadges();
    window.addEventListener('aura-admin-messages-updated', fetchAdminBadges);
    return () => {
      active = false;
      window.removeEventListener('aura-admin-messages-updated', fetchAdminBadges);
    };
  }, [isAdmin]);

  const handleSearchChange = (value) => {
    setSearchQuery(value);
    if (isDoctor) {
      window.dispatchEvent(
        new CustomEvent('aura-doctor-search', { detail: { query: value } })
      );
    } else if (isAdmin) {
      window.dispatchEvent(
        new CustomEvent('aura-admin-search', { detail: { query: value } })
      );
    }
  };

  const handleLogout = () => {
    localStorage.removeItem('healthcare_user');
    localStorage.removeItem('aura_role');
    localStorage.removeItem('aura_medical_records_token');
    localStorage.removeItem('aura_doctor_access_token');
    localStorage.removeItem('aura_admin_access_token');
    localStorage.removeItem('healthcare_displayName');
    localStorage.removeItem('aura_master_questionnaire');
    localStorage.removeItem('aura_womens_health_data');
    window.dispatchEvent(new Event('aura-profile-updated'));
    navigate('/login');
  };

  const currentTitle = location.pathname.startsWith('/doctor/')
    ? 'Doctor Profile'
    : ROUTE_TITLES[location.pathname] || 'Dashboard';

  const closeMobileMenu = () => setMobileMenuOpen(false);
  const doctorLabel = displayName.startsWith('Dr.') ? displayName : `Dr. ${displayName}`;

  return (
    <div className="aura-shell aura-doctor-theme">
      {mobileMenuOpen && (
        <div
          className="aura-sidebar-backdrop"
          aria-hidden="true"
          onClick={closeMobileMenu}
        />
      )}
      <aside
        className={`aura-sidebar ${mobileMenuOpen ? 'open' : ''} doctor-sidebar ${isAdmin ? 'admin-sidebar' : ''} ${!isBotanicalPortal ? 'patient-sidebar' : ''}`}
        aria-label="AURA Navigation"
        onClick={(event) => {
          if (event.target.closest('a')) closeMobileMenu();
        }}
      >
        <div>
          <div className="aura-doctor-brand">
            <div className="aura-doctor-brand-mark" aria-hidden="true">
              <RiLeafLine />
            </div>
            <span className="aura-doctor-brand-name">AURA</span>
            {isAdmin && <span className="aura-admin-brand-sub">Administrator</span>}
            {!isBotanicalPortal && <span className="aura-admin-brand-sub">Health</span>}
            <button
              type="button"
              className="aura-mobile-close-btn"
              onClick={closeMobileMenu}
              aria-label="Close navigation menu"
            >
              <FiX />
            </button>
          </div>

          {isAdmin ? (
            <ul className="aura-nav-list aura-doctor-nav-list">
              <li>
                <NavLink
                  to="/admin-portal"
                  end
                  className={({ isActive }) => `aura-nav-link ${isActive ? 'active' : ''}`}
                >
                  <span className="aura-nav-icon"><FiHome /></span>
                  <span>Overview</span>
                </NavLink>
              </li>
              <li>
                <NavLink
                  to="/admin-portal/doctors"
                  className={({ isActive }) => `aura-nav-link ${isActive ? 'active' : ''}`}
                >
                  <span className="aura-nav-icon"><FiShield /></span>
                  <span>Doctor Verification &amp; Management</span>
                  {adminOpenReportsCount > 0 && (
                    <span className="aura-doctor-count-pill alert">{adminOpenReportsCount}</span>
                  )}
                </NavLink>
              </li>
              <li>
                <NavLink
                  to="/admin-portal/consultations"
                  className={({ isActive }) => `aura-nav-link ${isActive ? 'active' : ''}`}
                >
                  <span className="aura-nav-icon"><FiCalendar /></span>
                  <span>Consultations Overview</span>
                </NavLink>
              </li>
              <li>
                <NavLink
                  to="/admin-portal/feedback"
                  className={({ isActive }) => `aura-nav-link ${isActive ? 'active' : ''}`}
                >
                  <span className="aura-nav-icon"><FiStar /></span>
                  <span>Doctor Ratings &amp; Patient Feedback</span>
                </NavLink>
              </li>
              <li>
                <NavLink
                  to="/admin-portal/messages"
                  className={({ isActive }) => `aura-nav-link ${isActive ? 'active' : ''}`}
                >
                  <span className="aura-nav-icon"><FiMail /></span>
                  <span>Messages</span>
                  {adminMessageCount > 0 && (
                    <span className="aura-doctor-count-pill">{adminMessageCount}</span>
                  )}
                </NavLink>
              </li>
            </ul>
          ) : isDoctor ? (
            <ul className="aura-nav-list aura-doctor-nav-list">
              <li>
                <NavLink
                  to="/doctor-portal"
                  end
                  className={({ isActive }) => `aura-nav-link ${isActive ? 'active' : ''}`}
                >
                  <span className="aura-nav-icon"><FiHome /></span>
                  <span>Dashboard</span>
                </NavLink>
              </li>
              <li>
                <NavLink
                  to="/doctor-portal/patients"
                  className={({ isActive }) => `aura-nav-link ${isActive ? 'active' : ''}`}
                >
                  <span className="aura-nav-icon"><FiUsers /></span>
                  <span>Patients</span>
                </NavLink>
              </li>
              <li>
                <NavLink
                  to="/doctor-portal/appointments"
                  className={({ isActive }) => `aura-nav-link ${isActive ? 'active' : ''}`}
                >
                  <span className="aura-nav-icon"><FiCalendar /></span>
                  <span>Appointments</span>
                </NavLink>
              </li>
              <li>
                <NavLink
                  to="/doctor-portal/messages"
                  className={({ isActive }) => `aura-nav-link ${isActive ? 'active' : ''}`}
                >
                  <span className="aura-nav-icon"><FiMail /></span>
                  <span>Messages</span>
                  {doctorMessageCount > 0 && (
                    <span className="aura-doctor-count-pill">{doctorMessageCount}</span>
                  )}
                </NavLink>
              </li>
              <li>
                <NavLink
                  to="/doctor-portal/reports"
                  className={({ isActive }) => `aura-nav-link ${isActive ? 'active' : ''}`}
                >
                  <span className="aura-nav-icon"><FiBarChart2 /></span>
                  <span>Reports</span>
                </NavLink>
              </li>
              <li>
                <NavLink
                  to="/settings"
                  className={({ isActive }) => `aura-nav-link ${isActive ? 'active' : ''}`}
                >
                  <span className="aura-nav-icon"><FiSettings /></span>
                  <span>Settings</span>
                </NavLink>
              </li>
            </ul>
          ) : (
            <ul className="aura-nav-list aura-doctor-nav-list">
              <li>
                <NavLink
                  to="/dashboard"
                  className={({ isActive }) =>
                    `aura-nav-link ${isActive ? 'active' : ''}`
                  }
                >
                  <span className="aura-nav-icon"><FiHome /></span>
                  <span>Home</span>
                </NavLink>
              </li>

              <li>
                <NavLink
                  to="/nutrition"
                  className={({ isActive }) =>
                    `aura-nav-link ${isActive ? 'active' : ''}`
                  }
                >
                  <span className="aura-nav-icon"><MdOutlineRestaurant /></span>
                  <span>Nutrition &amp; Diet</span>
                </NavLink>
              </li>

              <li>
                <NavLink
                  to="/fitness"
                  className={() =>
                    `aura-nav-link ${location.pathname === '/fitness' && location.hash !== '#habits' ? 'active' : ''}`
                  }
                >
                  <span className="aura-nav-icon"><LuDumbbell /></span>
                  <span>Fitness &amp; Lifestyle</span>
                </NavLink>
              </li>

              {womensHealthEnabled && (
                <li>
                  <NavLink
                    to="/womens-health"
                    className={({ isActive }) =>
                      `aura-nav-link ${isActive ? 'active' : ''}`
                    }
                  >
                    <span className="aura-nav-icon"><MdOutlineSpa /></span>
                    <span>Women&apos;s Health</span>
                  </NavLink>
                </li>
              )}

              <li>
                <NavLink
                  to="/ai-assistant"
                  className={({ isActive }) =>
                    `aura-nav-link ${isActive ? 'active' : ''}`
                  }
                >
                  <span className="aura-nav-icon"><RiRobot2Line /></span>
                  <span>AI Assistant</span>
                </NavLink>
              </li>

              <li>
                <NavLink
                  to="/questionnaire"
                  className={({ isActive }) =>
                    `aura-nav-link ${isActive ? 'active' : ''}`
                  }
                >
                  <span className="aura-nav-icon"><IoAnalyticsOutline /></span>
                  <span>Health Analytics</span>
                </NavLink>
              </li>

              <li>
                <NavLink
                  to="/meet-doctor"
                  className={({ isActive }) =>
                    `aura-nav-link ${isActive ? 'active' : ''}`
                  }
                >
                  <span className="aura-nav-icon"><LuStethoscope /></span>
                  <span>Doctor Consultations</span>
                </NavLink>
              </li>

              <li>
                <NavLink
                  to="/fitness#habits"
                  className={() =>
                    `aura-nav-link ${location.pathname === '/fitness' && location.hash === '#habits' ? 'active' : ''}`
                  }
                >
                  <span className="aura-nav-icon"><FiBell /></span>
                  <span>Reminders &amp; Habits</span>
                </NavLink>
              </li>

              <li>
                <NavLink
                  to="/medical-records"
                  className={() =>
                    `aura-nav-link ${location.pathname === '/medical-records' ? 'active' : ''}`
                  }
                >
                  <span className="aura-nav-icon"><FiFileText /></span>
                  <span>Medical Records</span>
                </NavLink>
              </li>

              <li>
                <NavLink
                  to="/contact-support"
                  className={({ isActive }) =>
                    `aura-nav-link ${isActive ? 'active' : ''}`
                  }
                >
                  <span className="aura-nav-icon"><FiMessageSquare /></span>
                  <span>Contact Support</span>
                </NavLink>
              </li>

              <li>
                <NavLink
                  to="/settings"
                  className={({ isActive }) =>
                    `aura-nav-link ${isActive ? 'active' : ''}`
                  }
                >
                  <span className="aura-nav-icon"><FiSettings /></span>
                  <span>Settings</span>
                </NavLink>
              </li>
            </ul>
          )}
        </div>

        <div className="aura-doctor-sidebar-bottom">
          <div className="aura-doctor-motto">
            <FiHeart className="aura-doctor-motto-icon" aria-hidden="true" />
            <p>Better Health.<br />Brighter Tomorrow.</p>
          </div>
          <button
            type="button"
            className="aura-doctor-logout-btn"
            onClick={handleLogout}
          >
            <FiLogOut aria-hidden="true" />
            <span>Log Out</span>
          </button>
        </div>
      </aside>

      <div className="aura-main-wrapper">
        <header className={`aura-top-bar ${isBotanicalPortal ? 'doctor-top-bar' : ''}`}>
          <div className="aura-top-left">
            <button
              type="button"
              className="aura-mobile-menu-btn"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
              aria-expanded={mobileMenuOpen}
            >
              <FiMenu />
            </button>
            {isBotanicalPortal ? (
              <div className="aura-search-box doctor-search-box">
                <FiSearch className="aura-search-icon" />
                <input
                  type="search"
                  placeholder={
                    isAdmin
                      ? 'Search doctors, patients, reports, consultations...'
                      : 'Search patients, appointments...'
                  }
                  value={searchQuery}
                  onChange={(e) => handleSearchChange(e.target.value)}
                  aria-label={
                    isAdmin
                      ? 'Search doctors, patients, reports, and consultations'
                      : 'Search patients and appointments'
                  }
                />
              </div>
            ) : (
              <div className="aura-breadcrumb">
                <span className="aura-bread-root">Home</span>
                {location.pathname !== '/dashboard' && (
                  <>
                    <span className="aura-bread-sep">&gt;</span>
                    <span className="aura-bread-current">{currentTitle}</span>
                  </>
                )}
              </div>
            )}
          </div>

          <div className="aura-top-right">
            {!isBotanicalPortal && (
              <div className="aura-search-box">
                <FiSearch className="aura-search-icon" />
                <input
                  type="text"
                  placeholder="Search anything..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                />
              </div>
            )}

            <button
              type="button"
              className="aura-icon-btn"
              onClick={() => setShowNotification((prev) => !prev)}
              title="Notifications"
            >
              <FiBell />
              <span className="aura-notif-dot" />
            </button>

            <button
              type="button"
              className="aura-doctor-profile-chip"
              onClick={() => navigate(isAdmin ? '/admin-portal' : '/settings')}
              title={
                isAdmin
                  ? 'Admin Portal Overview'
                  : isDoctor
                    ? 'Doctor Profile & Settings'
                    : 'Your Profile & Settings'
              }
            >
              <span className="aura-doctor-avatar-dot">
                {avatar && avatar.length > 5 ? (
                  <img src={avatar} alt={isDoctor ? doctorLabel : displayName} />
                ) : (
                  <span>{avatar || displayName.charAt(0).toUpperCase()}</span>
                )}
              </span>
              <span className="aura-doctor-chip-text">
                <strong>{isDoctor ? doctorLabel : displayName}</strong>
                <small>{isAdmin ? 'Administrator' : isDoctor ? 'Doctor' : 'Patient'}</small>
              </span>
            </button>
          </div>
        </header>

        {showNotification && (
          <div className="aura-notif-dropdown">
            <h4>Recent Alerts</h4>
            {isAdmin ? (
              <>
                <div className="aura-notif-item">
                  <span>🛡️ Doctor Reports</span>
                  <p>
                    {adminOpenReportsCount > 0
                      ? `${adminOpenReportsCount} open doctor report${adminOpenReportsCount === 1 ? '' : 's'} pending review.`
                      : 'No open doctor reports pending right now.'}
                  </p>
                </div>
                <div className="aura-notif-item">
                  <span>✉️ Direct Messages</span>
                  <p>
                    {adminMessageCount > 0
                      ? `${adminMessageCount} message${adminMessageCount === 1 ? '' : 's'} across patient & doctor threads.`
                      : 'No direct messages yet.'}
                  </p>
                </div>
              </>
            ) : isDoctor ? (
              <>
                <div className="aura-notif-item">
                  <span>🩺 Clinical Workspace</span>
                  <p>Review upcoming consultations and consented patient records in Appointments &amp; Patients.</p>
                </div>
                <div className="aura-notif-item">
                  <span>✉️ Administrator Messages</span>
                  <p>
                    {doctorMessageCount > 0
                      ? `${doctorMessageCount} message${doctorMessageCount === 1 ? '' : 's'} in your administrator thread.`
                      : 'No administrator messages yet.'}
                  </p>
                </div>
              </>
            ) : (
              <>
                <div className="aura-notif-item">
                  <span>💧 Hydration Goal</span>
                  <p>Remember to log your water intake today!</p>
                </div>
                <div className="aura-notif-item">
                  <span>🩺 Verified Consultations</span>
                  <p>Doctors are online for video/voice telehealth sessions.</p>
                </div>
              </>
            )}
          </div>
        )}

        <main className="aura-main-content">{children}</main>
      </div>
    </div>
  );
}

export default Navbar;
