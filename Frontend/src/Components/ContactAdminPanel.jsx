import { useCallback, useEffect, useMemo, useState } from 'react';
import axios from 'axios';
import {
  FiArchive,
  FiMail,
  FiRefreshCw,
  FiRotateCcw,
  FiSend,
  FiTrash2,
} from 'react-icons/fi';
import { API_BASE } from '../config/api';
import './ContactAdminPanel.css';

function getAuthConfig(role) {
  const token =
    role === 'doctor'
      ? localStorage.getItem('aura_doctor_access_token')
      : localStorage.getItem('aura_medical_records_token');
  return { headers: token ? { Authorization: `Bearer ${token}` } : {} };
}

function formatMessageTime(value) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

function isMessageArchived(msg) {
  return Boolean(msg?.archived ?? msg?.archivedByParticipant);
}

function ContactAdminPanel({ role = 'user', title = 'Contact Administrator' }) {
  const [messages, setMessages] = useState([]);
  const [loading, setLoading] = useState(true);
  const [folder, setFolder] = useState('active');
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [sending, setSending] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [archivingAll, setArchivingAll] = useState(false);
  const [busyMessageId, setBusyMessageId] = useState('');
  const [notice, setNotice] = useState({ type: '', text: '' });

  const notifySidebarSync = useCallback(() => {
    if (role === 'doctor') {
      window.dispatchEvent(new Event('aura-doctor-messages-updated'));
    }
  }, [role]);

  const loadMessages = useCallback(async ({ quiet = false } = {}) => {
    if (!quiet) setLoading(true);
    try {
      const response = await axios.get(
        `${API_BASE}/engagement/messages/my`,
        getAuthConfig(role)
      );
      setMessages(response.data?.messages || []);
    } catch (error) {
      if (!quiet) {
        setNotice({
          type: 'error',
          text: error.response?.data?.error || 'Could not load administrator messages.',
        });
      }
    } finally {
      if (!quiet) setLoading(false);
    }
  }, [role]);

  useEffect(() => {
    let active = true;
    axios
      .get(`${API_BASE}/engagement/messages/my`, getAuthConfig(role))
      .then((response) => {
        if (active) setMessages(response.data?.messages || []);
      })
      .catch((error) => {
        if (active) {
          setNotice({
            type: 'error',
            text: error.response?.data?.error || 'Could not load administrator messages.',
          });
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    const interval = window.setInterval(() => {
      void loadMessages({ quiet: true });
    }, 30 * 1000);

    return () => {
      active = false;
      window.clearInterval(interval);
    };
  }, [role, loadMessages]);

  const activeMessages = useMemo(
    () => messages.filter((msg) => !isMessageArchived(msg)),
    [messages]
  );
  const archivedMessages = useMemo(
    () => messages.filter((msg) => isMessageArchived(msg)),
    [messages]
  );
  const visibleMessages = folder === 'archived' ? archivedMessages : activeMessages;

  const handleSend = async (event) => {
    event.preventDefault();
    const trimmedBody = body.trim();
    if (!trimmedBody) {
      setNotice({ type: 'error', text: 'Enter a message before sending.' });
      return;
    }

    setSending(true);
    setNotice({ type: '', text: '' });
    try {
      const response = await axios.post(
        `${API_BASE}/engagement/messages/my`,
        {
          subject: subject.trim(),
          body: trimmedBody,
        },
        getAuthConfig(role)
      );
      if (response.data?.message) {
        setMessages((prev) => [...prev, response.data.message]);
      }
      setFolder('active');
      notifySidebarSync();
      setSubject('');
      setBody('');
      setNotice({ type: 'success', text: 'Message sent to the administrator.' });
    } catch (error) {
      setNotice({
        type: 'error',
        text: error.response?.data?.error || 'Could not send your message.',
      });
    } finally {
      setSending(false);
    }
  };

  const handleToggleArchiveMessage = async (msg) => {
    const nextArchived = !isMessageArchived(msg);
    setBusyMessageId(msg._id);
    setNotice({ type: '', text: '' });
    try {
      await axios.patch(
        `${API_BASE}/engagement/messages/my/${encodeURIComponent(msg._id)}/archive`,
        { archived: nextArchived },
        getAuthConfig(role)
      );
      setMessages((prev) =>
        prev.map((item) =>
          item._id === msg._id
            ? { ...item, archived: nextArchived, archivedByParticipant: nextArchived }
            : item
        )
      );
      notifySidebarSync();
      setNotice({
        type: 'success',
        text: nextArchived ? 'Message moved to Archive.' : 'Message restored to Inbox.',
      });
    } catch (error) {
      setNotice({
        type: 'error',
        text: error.response?.data?.error || 'Could not update this message.',
      });
    } finally {
      setBusyMessageId('');
    }
  };

  const handleDeleteSingleMessage = async (msg) => {
    const confirmed = window.confirm('Delete this message from your portal?');
    if (!confirmed) return;

    setBusyMessageId(msg._id);
    setNotice({ type: '', text: '' });
    try {
      await axios.delete(
        `${API_BASE}/engagement/messages/my/${encodeURIComponent(msg._id)}`,
        getAuthConfig(role)
      );
      setMessages((prev) => prev.filter((item) => item._id !== msg._id));
      notifySidebarSync();
      setNotice({ type: 'success', text: 'Message deleted.' });
    } catch (error) {
      setNotice({
        type: 'error',
        text: error.response?.data?.error || 'Could not delete this message.',
      });
    } finally {
      setBusyMessageId('');
    }
  };

  const handleToggleArchiveConversation = async () => {
    if (visibleMessages.length === 0) return;
    const nextArchived = folder === 'active';
    setArchivingAll(true);
    setNotice({ type: '', text: '' });
    try {
      const response = await axios.patch(
        `${API_BASE}/engagement/messages/my/archive`,
        { archived: nextArchived },
        getAuthConfig(role)
      );
      setMessages((prev) =>
        prev.map((item) => ({
          ...item,
          archived: nextArchived,
          archivedByParticipant: nextArchived,
        }))
      );
      notifySidebarSync();
      setNotice({
        type: 'success',
        text:
          response.data?.message ||
          (nextArchived ? 'Conversation archived.' : 'Conversation restored to inbox.'),
      });
    } catch (error) {
      setNotice({
        type: 'error',
        text: error.response?.data?.error || 'Could not update conversation archive status.',
      });
    } finally {
      setArchivingAll(false);
    }
  };

  const handleDeleteConversation = async () => {
    if (visibleMessages.length === 0) return;
    const scopeLabel = folder === 'archived' ? 'archived messages' : 'active conversation';
    const confirmed = window.confirm(
      `Delete your ${scopeLabel} with the administrator from your portal?`
    );
    if (!confirmed) return;

    setDeleting(true);
    setNotice({ type: '', text: '' });
    try {
      const response = await axios.delete(
        `${API_BASE}/engagement/messages/my?scope=${encodeURIComponent(folder)}`,
        getAuthConfig(role)
      );
      setMessages((prev) =>
        prev.filter((item) =>
          folder === 'archived' ? !isMessageArchived(item) : isMessageArchived(item)
        )
      );
      notifySidebarSync();
      setNotice({
        type: 'success',
        text: response.data?.message || 'Conversation deleted.',
      });
    } catch (error) {
      setNotice({
        type: 'error',
        text: error.response?.data?.error || 'Could not delete this conversation.',
      });
    } finally {
      setDeleting(false);
    }
  };

  return (
    <section className="cap-card" aria-label={title}>
      <div className="cap-header">
        <div className="cap-title-wrap">
          <span className="cap-icon-badge" aria-hidden="true">
            <FiMail />
          </span>
          <div>
            <h2>{title}</h2>
            <p>
              Send a direct message to the AURA administrator, archive past threads, or delete messages anytime.
            </p>
          </div>
        </div>
        <div className="cap-header-actions">
          {visibleMessages.length > 0 && (
            <>
              <button
                type="button"
                className="cap-archive-btn"
                onClick={handleToggleArchiveConversation}
                disabled={archivingAll}
              >
                {folder === 'archived' ? (
                  <FiRotateCcw size={13} aria-hidden="true" />
                ) : (
                  <FiArchive size={13} aria-hidden="true" />
                )}
                <span>
                  {archivingAll
                    ? 'Saving...'
                    : folder === 'archived'
                      ? 'Unarchive all'
                      : 'Archive all'}
                </span>
              </button>
              <button
                type="button"
                className="cap-delete-btn"
                onClick={handleDeleteConversation}
                disabled={deleting}
              >
                <FiTrash2 size={13} aria-hidden="true" />
                <span>
                  {deleting
                    ? 'Deleting...'
                    : folder === 'archived'
                      ? 'Delete archived'
                      : 'Delete conversation'}
                </span>
              </button>
            </>
          )}
          <button
            type="button"
            className="cap-refresh-btn"
            onClick={() => loadMessages()}
            disabled={loading}
          >
            <FiRefreshCw size={13} aria-hidden="true" />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      <div className="cap-folder-tabs" role="tablist" aria-label="Message folder">
        <button
          type="button"
          role="tab"
          aria-selected={folder === 'active'}
          className={`cap-folder-tab ${folder === 'active' ? 'active' : ''}`}
          onClick={() => setFolder('active')}
        >
          Inbox ({activeMessages.length})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={folder === 'archived'}
          className={`cap-folder-tab ${folder === 'archived' ? 'active' : ''}`}
          onClick={() => setFolder('archived')}
        >
          Archived ({archivedMessages.length})
        </button>
      </div>

      <div className="cap-thread">
        {loading ? (
          <p className="cap-empty">Loading conversation...</p>
        ) : visibleMessages.length === 0 ? (
          <p className="cap-empty">
            {folder === 'archived'
              ? 'No archived messages yet.'
              : 'No active messages yet. Use the form below to contact the administrator — replies and admin messages will appear here.'}
          </p>
        ) : (
          visibleMessages.map((msg) => {
            const isFromAdmin = msg.senderRole === 'admin';
            const archived = isMessageArchived(msg);
            const busy = busyMessageId === msg._id;
            return (
              <div
                key={msg._id}
                className={`cap-bubble ${isFromAdmin ? 'from-admin' : 'from-me'}`}
              >
                <div className="cap-bubble-meta">
                  <strong>{isFromAdmin ? 'Administrator' : 'You'}</strong>
                  <div className="cap-bubble-meta-right">
                    <span>{formatMessageTime(msg.createdAt)}</span>
                    <button
                      type="button"
                      className="cap-bubble-icon-btn"
                      disabled={busy}
                      onClick={() => handleToggleArchiveMessage(msg)}
                      title={archived ? 'Restore to inbox' : 'Archive message'}
                      aria-label={archived ? 'Restore message to inbox' : 'Archive message'}
                    >
                      {archived ? <FiRotateCcw size={12} /> : <FiArchive size={12} />}
                    </button>
                    <button
                      type="button"
                      className="cap-bubble-icon-btn danger"
                      disabled={busy}
                      onClick={() => handleDeleteSingleMessage(msg)}
                      title="Delete message"
                      aria-label="Delete message"
                    >
                      <FiTrash2 size={12} />
                    </button>
                  </div>
                </div>
                {msg.subject && <div className="cap-bubble-subject">{msg.subject}</div>}
                <div className="cap-bubble-body">{msg.body}</div>
              </div>
            );
          })
        )}
      </div>

      {notice.text && (
        <div
          className={`cap-notice ${notice.type}`}
          role={notice.type === 'error' ? 'alert' : 'status'}
        >
          {notice.text}
        </div>
      )}

      <form className="cap-form" onSubmit={handleSend}>
        <input
          type="text"
          className="cap-input"
          placeholder="Subject (optional)"
          maxLength={140}
          value={subject}
          onChange={(event) => setSubject(event.target.value)}
        />
        <textarea
          className="cap-textarea"
          rows={3}
          placeholder="Write your message to the administrator..."
          maxLength={2000}
          value={body}
          onChange={(event) => setBody(event.target.value)}
        />
        <div className="cap-form-actions">
          <button type="submit" className="cap-send-btn" disabled={sending || !body.trim()}>
            <FiSend size={14} aria-hidden="true" />
            <span>{sending ? 'Sending...' : 'Send to Admin'}</span>
          </button>
        </div>
      </form>
    </section>
  );
}

export default ContactAdminPanel;
