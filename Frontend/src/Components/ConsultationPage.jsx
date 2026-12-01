import { useParams, useNavigate } from 'react-router-dom';
import VideoConsultation from './VideoConsultation';

function ConsultationPage() {
  const { roomId } = useParams();
  const navigate = useNavigate();
  const username = localStorage.getItem('healthcare_user') || 'Guest';
  const role = localStorage.getItem('aura_role') || 'user';
  const displayName =
    localStorage.getItem('healthcare_displayName') ||
    (role === 'doctor' ? `Dr. ${username}` : username);

  const handleClose = () => {
    if (role === 'doctor') {
      navigate('/doctor-portal');
    } else {
      navigate('/meet-doctor');
    }
  };

  return (
    <VideoConsultation
      roomId={roomId || 'aura-telehealth-session'}
      username={username}
      role={role}
      displayName={displayName}
      onClose={handleClose}
    />
  );
}

export default ConsultationPage;
