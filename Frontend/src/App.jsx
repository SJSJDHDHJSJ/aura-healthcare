import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import Login from './Components/login';
import Registration from './Components/Registration';
import Verification from './Components/verification';
import Navbar from './Components/Navbar';
import Dashboard from './Components/Dashboard';
import ProgressiveQuestionnaire from './Components/ProgressiveQuestionnaire';
import NutritionTracker from './Components/NutritionTracker';
import FitnessMonitor from './Components/FitnessMonitor';
import WomensHealth from './Components/WomensHealth';
import AiWellnessChat from './Components/AiWellnessChat';
import MeetADoctor from './Components/MeetADoctor';
import DoctorPublicProfile from './Components/DoctorPublicProfile';
import DoctorPortal from './Components/DoctorPortal';
import AdminPortal from './Components/AdminPortal';
import ConsultationPage from './Components/ConsultationPage';
import Settings from './Components/Settings';
import MedicalRecords from './Components/MedicalRecords';
import ContactSupportPage from './Components/ContactSupportPage';
import { FitnessTelemetryProvider } from './Components/FitnessTelemetryProvider';

function UserOnlyRoute({ children }) {
  const username = localStorage.getItem('healthcare_user');
  const role = localStorage.getItem('aura_role') || 'user';

  if (!username) {
    return <Navigate to="/login" replace />;
  }
  if (role === 'doctor') {
    return <Navigate to="/doctor-portal" replace />;
  }
  return <Navbar>{children}</Navbar>;
}

function DoctorOnlyRoute({ children }) {
  const username = localStorage.getItem('healthcare_user');
  const role = localStorage.getItem('aura_role') || 'user';

  if (!username) {
    return <Navigate to="/login" replace />;
  }
  if (role !== 'doctor') {
    return <Navigate to="/dashboard" replace />;
  }
  return <Navbar>{children}</Navbar>;
}

function AdminOnlyRoute({ children }) {
  const username = localStorage.getItem('healthcare_user');
  const role = localStorage.getItem('aura_role') || 'user';
  if (!username) return <Navigate to="/login" replace />;
  if (role !== 'admin') return <Navigate to="/dashboard" replace />;
  return <Navbar>{children}</Navbar>;
}

function AccountRoute({ children }) {
  if (!localStorage.getItem('healthcare_user')) {
    return <Navigate to="/login" replace />;
  }
  return <Navbar>{children}</Navbar>;
}

function App() {
  return (
    <FitnessTelemetryProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/" element={<Navigate to="/register" replace />} />
          <Route path="/register" element={<Registration />} />
          <Route path="/verify" element={<Verification />} />
          <Route path="/login" element={<Login />} />

          <Route
            path="/dashboard"
            element={
              <UserOnlyRoute>
                <Dashboard />
              </UserOnlyRoute>
            }
          />
          <Route
            path="/questionnaire"
            element={
              <UserOnlyRoute>
                <ProgressiveQuestionnaire />
              </UserOnlyRoute>
            }
          />
          <Route
            path="/nutrition"
            element={
              <UserOnlyRoute>
                <NutritionTracker />
              </UserOnlyRoute>
            }
          />
          <Route
            path="/fitness"
            element={
              <UserOnlyRoute>
                <FitnessMonitor />
              </UserOnlyRoute>
            }
          />
          <Route
            path="/womens-health"
            element={
              <UserOnlyRoute>
                <WomensHealth />
              </UserOnlyRoute>
            }
          />
          <Route
            path="/menstrual-health"
            element={<Navigate to="/womens-health" replace />}
          />
          <Route
            path="/ai-assistant"
            element={
              <UserOnlyRoute>
                <AiWellnessChat />
              </UserOnlyRoute>
            }
          />
          <Route
            path="/meet-doctor"
            element={
              <UserOnlyRoute>
                <MeetADoctor />
              </UserOnlyRoute>
            }
          />
          <Route
            path="/doctor/:doctorUsername"
            element={
              <UserOnlyRoute>
                <DoctorPublicProfile />
              </UserOnlyRoute>
            }
          />
          <Route
            path="/doctor-portal/*"
            element={
              <DoctorOnlyRoute>
                <DoctorPortal />
              </DoctorOnlyRoute>
            }
          />
          <Route
            path="/admin-portal/*"
            element={
              <AdminOnlyRoute>
                <AdminPortal />
              </AdminOnlyRoute>
            }
          />
          <Route
            path="/contact-support"
            element={
              <UserOnlyRoute>
                <ContactSupportPage />
              </UserOnlyRoute>
            }
          />
          <Route
            path="/settings"
            element={
              <AccountRoute>
                <Settings />
              </AccountRoute>
            }
          />
          <Route
            path="/medical-records"
            element={
              <UserOnlyRoute>
                <MedicalRecords />
              </UserOnlyRoute>
            }
          />
          <Route
            path="/consultation/:roomId"
            element={<ConsultationPage />}
          />

          <Route path="*" element={<Navigate to="/login" replace />} />
        </Routes>
      </BrowserRouter>
    </FitnessTelemetryProvider>
  );
}

export default App;
