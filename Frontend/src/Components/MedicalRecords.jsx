import { useCallback, useEffect, useRef, useState } from 'react';
import axios from 'axios';
import { API_BASE as SERVER_API_BASE } from '../config/api';
import { FiFileText, FiUploadCloud, FiDownload, FiTrash2, FiShield } from 'react-icons/fi';
import './MedicalRecords.css';

const API_BASE = `${SERVER_API_BASE}/medical-records`;
const LOGIN_API = `${SERVER_API_BASE}/patients/login`;
const MAX_FILE_BYTES = 15 * 1024 * 1024;
const CATEGORIES = ['Blood test', 'Imaging / scan', 'Prescription', 'Other'];

function formatFileSize(bytes) {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatAppointmentTime(appointment) {
  if (appointment.status === 'Completed') {
    if (!appointment.completedAt) return 'Completed (time not recorded)';
    const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
    const completionTime = new Intl.DateTimeFormat([], {
      weekday: 'long',
      year: 'numeric',
      month: 'long',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
      timeZoneName: 'short',
    }).format(new Date(appointment.completedAt));
    return `Completed on ${completionTime} (${timeZone})`;
  }
  if (appointment.status === 'Cancelled') {
    if (!appointment.cancelledAt) return 'Cancellation time not recorded';
    const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
    const cancelledTime = new Intl.DateTimeFormat([], {
      weekday: 'long',
      year: 'numeric',
      month: 'long',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
      timeZoneName: 'short',
    }).format(new Date(appointment.cancelledAt));
    return `Cancelled on ${cancelledTime} (${timeZone})`;
  }
  if (!appointment.scheduledStart) return 'Time not set';
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  return `${new Intl.DateTimeFormat([], {
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZoneName: 'short',
  }).format(new Date(appointment.scheduledStart))} (${timeZone})`;
}

function MedicalRecords() {
  const [records, setRecords] = useState([]);
  const [sharingAppointments, setSharingAppointments] = useState([]);
  const [selectedFile, setSelectedFile] = useState(null);
  const [category, setCategory] = useState('Other');
  const [notes, setNotes] = useState('');
  const [loading, setLoading] = useState(
    () => Boolean(localStorage.getItem('aura_medical_records_token'))
  );
  const [uploading, setUploading] = useState(false);
  const [notice, setNotice] = useState({ type: '', text: '' });
  const [unlockRequired, setUnlockRequired] = useState(
    () => !localStorage.getItem('aura_medical_records_token')
  );
  const [unlockPassword, setUnlockPassword] = useState('');
  const [unlocking, setUnlocking] = useState(false);
  const [unlockError, setUnlockError] = useState('');
  const fileInputRef = useRef(null);
  const username = localStorage.getItem('healthcare_user') || '';

  const getAuthConfig = useCallback(() => {
    const token = localStorage.getItem('aura_medical_records_token');
    return {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    };
  }, []);

  const loadRecords = useCallback(async () => {
    try {
      const [response, sharingResponse] = await Promise.all([
        axios.get(API_BASE, getAuthConfig()),
        axios.get(`${API_BASE}/sharing`, getAuthConfig()),
      ]);
      setRecords(response.data?.records || []);
      setSharingAppointments(sharingResponse.data?.appointments || []);
      setNotice({ type: '', text: '' });
    } catch (error) {
      if (error.response?.status === 401) {
        localStorage.removeItem('aura_medical_records_token');
        setUnlockRequired(true);
        setUnlockError('');
        return;
      }
      setNotice({
        type: 'error',
        text: error.response?.data?.error || error.message || 'Could not load medical records.',
      });
    } finally {
      setLoading(false);
    }
  }, [getAuthConfig]);

  useEffect(() => {
    if (!localStorage.getItem('aura_medical_records_token')) {
      return undefined;
    }

    let active = true;
    Promise.all([
      axios.get(API_BASE, getAuthConfig()),
      axios.get(`${API_BASE}/sharing`, getAuthConfig()),
    ])
      .then(([response, sharingResponse]) => {
        if (!active) return;
        setRecords(response.data?.records || []);
        setSharingAppointments(sharingResponse.data?.appointments || []);
        setNotice({ type: '', text: '' });
      })
      .catch((error) => {
        if (!active) return;
        if (error.response?.status === 401) {
          localStorage.removeItem('aura_medical_records_token');
          setUnlockRequired(true);
          setUnlockError('');
          return;
        }
        setNotice({
          type: 'error',
          text: error.response?.data?.error || error.message || 'Could not load medical records.',
        });
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [getAuthConfig]);

  const handleSharingChange = async (appointment, key, value) => {
    const updatedAppointment = { ...appointment, [key]: value };
    setSharingAppointments((current) =>
      current.map((item) =>
        item._id === appointment._id ? updatedAppointment : item
      )
    );
    try {
      await axios.patch(
        `${API_BASE}/sharing/${appointment._id}`,
        {
          shareWellnessData: updatedAppointment.shareWellnessData,
          shareMedicalRecords: updatedAppointment.shareMedicalRecords,
        },
        getAuthConfig()
      );
      setNotice({ type: 'success', text: 'Sharing preferences updated.' });
    } catch (error) {
      setSharingAppointments((current) =>
        current.map((item) => item._id === appointment._id ? appointment : item)
      );
      setNotice({
        type: 'error',
        text: error.response?.data?.error || 'Could not update sharing preferences.',
      });
    }
  };

  const handleUnlockVault = async (event) => {
    event.preventDefault();
    setUnlockError('');
    setUnlocking(true);
    try {
      const response = await axios.post(LOGIN_API, {
        username,
        password: unlockPassword,
      });
      if (response.data?.user?.role !== 'user' || !response.data?.medicalRecordsToken) {
        throw new Error('This private vault is available to user accounts only.');
      }
      localStorage.setItem(
        'aura_medical_records_token',
        response.data.medicalRecordsToken
      );
      setUnlockPassword('');
      setUnlockRequired(false);
      setLoading(true);
      await loadRecords();
    } catch (error) {
      setUnlockError(
        error.response?.data?.error ||
        error.message ||
        'Could not verify this account. Check the password and try again.'
      );
    } finally {
      setUnlocking(false);
    }
  };

  const handleFileChange = (event) => {
    const file = event.target.files?.[0] || null;
    setNotice({ type: '', text: '' });
    if (file && (file.type !== 'application/pdf' || !file.name.toLowerCase().endsWith('.pdf'))) {
      setSelectedFile(null);
      setNotice({ type: 'error', text: 'Select a PDF document.' });
      event.target.value = '';
      return;
    }
    if (file && file.size > MAX_FILE_BYTES) {
      setSelectedFile(null);
      setNotice({ type: 'error', text: 'PDFs must be 15 MB or smaller.' });
      event.target.value = '';
      return;
    }
    setSelectedFile(file);
  };

  const handleUpload = async (event) => {
    event.preventDefault();
    if (!selectedFile) {
      setNotice({ type: 'error', text: 'Choose a PDF to upload first.' });
      return;
    }

    const formData = new FormData();
    formData.append('record', selectedFile);
    formData.append('category', category);
    formData.append('notes', notes);
    setUploading(true);
    setNotice({ type: '', text: '' });
    try {
      await axios.post(API_BASE, formData, getAuthConfig());
      setSelectedFile(null);
      if (fileInputRef.current) fileInputRef.current.value = '';
      setNotes('');
      setNotice({ type: 'success', text: 'Your medical record was uploaded securely.' });
      setLoading(true);
      await loadRecords();
    } catch (error) {
      setNotice({
        type: 'error',
        text: error.response?.data?.error || error.message || 'Could not upload this PDF.',
      });
    } finally {
      setUploading(false);
    }
  };

  const handleDownload = async (record) => {
    try {
      const response = await axios.get(
        `${API_BASE}/${record._id}/download`,
        getAuthConfig()
      );
      window.location.assign(response.data.url);
    } catch (error) {
      setNotice({
        type: 'error',
        text: error.response?.data?.error || error.message || 'Could not open this record.',
      });
    }
  };

  const handleDelete = async (record) => {
    if (!window.confirm(`Delete "${record.originalName}" from your records?`)) return;
    try {
      await axios.delete(`${API_BASE}/${record._id}`, getAuthConfig());
      setRecords((current) => current.filter((item) => item._id !== record._id));
      setNotice({ type: 'success', text: 'Medical record deleted.' });
    } catch (error) {
      setNotice({
        type: 'error',
        text: error.response?.data?.error || error.message || 'Could not delete this record.',
      });
    }
  };

  return (
    <div className="mr-page">
      <header className="mr-header">
        <div>
          <span className="mr-eyebrow">YOUR PRIVATE HEALTH LIBRARY</span>
          <h1>Medical records</h1>
          <p>Keep your lab results, scans, and prescriptions organized in one secure place.</p>
        </div>
        <span className="mr-privacy"><FiShield /> Shared only with doctors you choose</span>
      </header>

      <div className="mr-layout">
        <section className="mr-card" style={{ gridColumn: '1 / -1' }}>
          <div className="mr-list-heading">
            <div>
              <h2>Doctor sharing permissions</h2>
              <p>Choose what each doctor you booked may view. You can turn sharing off at any time.</p>
            </div>
          </div>
          {sharingAppointments.length === 0 ? (
            <div className="mr-empty">No booked consultations to manage yet.</div>
          ) : (
            <div className="mr-record-list">
              {sharingAppointments.map((appointment) => (
                <div className="mr-record" key={appointment._id}>
                  <div className="mr-record-info">
                    <strong>{appointment.doctorName || `Dr. ${appointment.doctorUsername}`}</strong>
                    <span>{formatAppointmentTime(appointment)} · {appointment.status}</span>
                  </div>
                  <div className="mr-record-actions" style={{ display: 'grid', gap: '8px', textAlign: 'left' }}>
                    <label>
                      <input
                        type="checkbox"
                        checked={Boolean(appointment.shareWellnessData)}
                        disabled={appointment.status === 'Cancelled'}
                        onChange={(event) =>
                          handleSharingChange(appointment, 'shareWellnessData', event.target.checked)
                        }
                      />{' '}
                      Share profile &amp; wellness history
                    </label>
                    <label>
                      <input
                        type="checkbox"
                        checked={Boolean(appointment.shareMedicalRecords)}
                        disabled={appointment.status === 'Cancelled'}
                        onChange={(event) =>
                          handleSharingChange(appointment, 'shareMedicalRecords', event.target.checked)
                        }
                      />{' '}
                      Share uploaded PDF records
                    </label>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="mr-card mr-upload-card">
          <div className="mr-card-heading">
            <span className="mr-icon"><FiUploadCloud /></span>
            <div>
              <h2>Upload a record</h2>
              <p>PDF only · Up to 15 MB</p>
            </div>
          </div>
          <form onSubmit={handleUpload}>
            <label className="mr-label" htmlFor="medical-record-file">Choose PDF</label>
            <input
              id="medical-record-file"
              ref={fileInputRef}
              className="mr-file-input"
              type="file"
              accept="application/pdf,.pdf"
              onChange={handleFileChange}
            />
            {selectedFile && (
              <p className="mr-selected-file">
                <FiFileText /> {selectedFile.name} <span>{formatFileSize(selectedFile.size)}</span>
              </p>
            )}

            <label className="mr-label" htmlFor="medical-record-category">Record type</label>
            <select
              id="medical-record-category"
              className="mr-input"
              value={category}
              onChange={(event) => setCategory(event.target.value)}
            >
              {CATEGORIES.map((item) => <option key={item}>{item}</option>)}
            </select>

            <label className="mr-label" htmlFor="medical-record-notes">Notes <span>Optional</span></label>
            <textarea
              id="medical-record-notes"
              className="mr-input mr-notes"
              value={notes}
              maxLength={500}
              onChange={(event) => setNotes(event.target.value)}
              placeholder="For example: annual blood panel, October 2026"
              rows={3}
            />
            <button type="submit" className="mr-primary-button" disabled={uploading || !selectedFile}>
              <FiUploadCloud /> {uploading ? 'Uploading securely...' : 'Upload PDF'}
            </button>
          </form>
          <p className="mr-security-note">
            Files are stored privately. A doctor can open them only when you enable PDF sharing for that doctor's appointment.
          </p>
        </section>

        <section className="mr-card mr-list-card">
          <div className="mr-list-heading">
            <div>
              <h2>Your records</h2>
              <p>{records.length} {records.length === 1 ? 'document' : 'documents'}</p>
            </div>
            <button
              type="button"
              className="mr-refresh"
              onClick={() => {
                setLoading(true);
                loadRecords();
              }}
              disabled={loading}
            >
              Refresh
            </button>
          </div>

          {notice.text && (
            <div className={`mr-notice ${notice.type}`} role={notice.type === 'error' ? 'alert' : 'status'}>
              {notice.text}
            </div>
          )}

          {loading ? (
            <div className="mr-empty">Loading your private records…</div>
          ) : records.length === 0 ? (
            <div className="mr-empty">
              <FiFileText />
              <strong>No records yet</strong>
              <span>Upload a PDF blood test, scan report, or prescription to get started.</span>
            </div>
          ) : (
            <ul className="mr-record-list">
              {records.map((record) => (
                <li className="mr-record" key={record._id}>
                  <span className="mr-record-icon"><FiFileText /></span>
                  <div className="mr-record-info">
                    <strong title={record.originalName}>{record.originalName}</strong>
                    <span>
                      {record.recordType === 'e-prescription'
                        ? 'E-Prescription'
                        : record.recordType === 'lifestyle-suggestion'
                          ? 'Lifestyle & Follow-up'
                          : record.category}
                      {' · '}
                      {record.recordType === 'uploaded-pdf'
                        ? `${formatFileSize(record.bytes)} · `
                        : ''}
                      {new Date(record.createdAt).toLocaleDateString()}
                    </span>
                    {record.notes && <p>{record.notes}</p>}
                    {record.content && <p>{record.content}</p>}
                  </div>
                  <div className="mr-record-actions">
                    {record.recordType !== 'e-prescription' &&
                      record.recordType !== 'lifestyle-suggestion' && (
                        <button type="button" onClick={() => handleDownload(record)} aria-label={`Download ${record.originalName}`} title="Download PDF">
                          <FiDownload />
                        </button>
                      )}
                    <button type="button" onClick={() => handleDelete(record)} aria-label={`Delete ${record.originalName}`} title="Delete record">
                      <FiTrash2 />
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      {unlockRequired && (
        <div className="mr-unlock-backdrop">
          <section
            className="mr-unlock-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="mr-unlock-title"
          >
            <span className="mr-icon"><FiShield /></span>
            <h2 id="mr-unlock-title">Unlock your records vault</h2>
            <p>
              Your app session is active. Confirm your password once to securely
              open your private medical records.
            </p>
            {unlockError && <div className="mr-notice error" role="alert">{unlockError}</div>}
            <form onSubmit={handleUnlockVault}>
              <label className="mr-label" htmlFor="mr-unlock-password">Account password</label>
              <input
                id="mr-unlock-password"
                className="mr-input"
                type="password"
                autoComplete="current-password"
                value={unlockPassword}
                onChange={(event) => setUnlockPassword(event.target.value)}
                required
              />
              <button
                type="submit"
                className="mr-primary-button"
                disabled={unlocking || !username}
              >
                {unlocking ? 'Verifying securely...' : 'Unlock records'}
              </button>
            </form>
          </section>
        </div>
      )}
    </div>
  );
}

export default MedicalRecords;
