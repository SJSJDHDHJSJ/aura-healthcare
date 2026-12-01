import { FiHelpCircle } from 'react-icons/fi';
import ContactAdminPanel from './ContactAdminPanel';
import './ContactSupportPage.css';

function ContactSupportPage() {
  return (
    <div className="csp-container">
      <header className="csp-header">
        <span className="csp-header-icon" aria-hidden="true">
          <FiHelpCircle />
        </span>
        <div>
          <h1>Contact Support</h1>
          <p>
            Message the AURA Administration &amp; Support team directly about your account, consultations, or care experience.
          </p>
        </div>
      </header>

      <ContactAdminPanel role="user" title="Contact Support & Administrator" />
    </div>
  );
}

export default ContactSupportPage;
