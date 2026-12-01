import { useState } from 'react';
import { API_BASE } from '../config/api';
import './AiWellnessChat.css';


const QUICK_PROMPTS = [
  'Suggest a high-iron dinner idea for my profile',
  'How can I improve deep sleep based on my habits?',
  'Give me a 10-min desk mobility routine',
  'Tips for follicular phase energy & nutrition',
];

function AiWellnessChat() {
  const displayName =
    localStorage.getItem('healthcare_displayName') ||
    localStorage.getItem('healthcare_user') ||
    'there';

  const [messages, setMessages] = useState([
    {
      id: 1,
      sender: 'assistant',
      text: `Hello ${displayName}! I’m AURA, your live AI wellness assistant. What can I help you with today?`,
    },
  ]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);

  const sendMessage = async (textToSend) => {
    const trimmed = textToSend.trim();
    if (!trimmed || loading) return;

    const userMsg = { id: Date.now(), sender: 'user', text: trimmed };
    const assistantId = Date.now() + 1;
    setMessages((prev) => [...prev, userMsg]);
    setInput('');
    setLoading(true);
    let assistantStarted = false;

    try {
      const token =
        localStorage.getItem('aura_role') === 'doctor'
          ? localStorage.getItem('aura_doctor_access_token')
          : localStorage.getItem('aura_medical_records_token');
      if (!token) throw new Error('Please sign in again to use live AI.');

      const response = await fetch(`${API_BASE}/ai/chat`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
          Accept: 'text/event-stream',
        },
        body: JSON.stringify({ message: trimmed }),
      });
      if (!response.ok) {
        const body = await response.json().catch(() => ({}));
        throw new Error(body.error || 'Live AI is unavailable. Please try again.');
      }
      if (!response.body) throw new Error('Live response streaming is not supported by this browser.');

      setMessages((previous) => [
        ...previous,
        { id: assistantId, sender: 'assistant', text: '' },
      ]);
      assistantStarted = true;
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      let completed = false;
      while (!completed) {
        const { value, done } = await reader.read();
        buffer += decoder.decode(value || new Uint8Array(), { stream: !done });
        const events = buffer.split('\n\n');
        buffer = events.pop() || '';
        for (const event of events) {
          const eventType = event.split('\n').find((line) => line.startsWith('event:'))?.slice(6).trim();
          const data = event.split('\n').find((line) => line.startsWith('data:'))?.slice(5).trim();
          if (!data) continue;
          if (eventType === 'error') {
            throw new Error(JSON.parse(data).error || 'Live AI response failed.');
          }
          if (data === '[DONE]') {
            completed = true;
            break;
          }
          const chunk = JSON.parse(data);
          if (typeof chunk.text === 'string') {
            setMessages((previous) =>
              previous.map((item) =>
                item.id === assistantId
                  ? { ...item, text: item.text + chunk.text }
                  : item
              )
            );
          }
        }
        if (done) completed = true;
      }
      if (buffer.trim()) {
        const data = buffer.split('\n').find((line) => line.startsWith('data:'))?.slice(5).trim();
        if (data && data !== '[DONE]') {
          const chunk = JSON.parse(data);
          if (typeof chunk.text === 'string') {
            setMessages((previous) =>
              previous.map((item) =>
                item.id === assistantId
                  ? { ...item, text: item.text + chunk.text }
                  : item
              )
            );
          }
        }
      }
    } catch (error) {
      const errorText =
        error instanceof TypeError && /failed to fetch/i.test(error.message)
          ? 'Cannot reach the backend at http://localhost:3000. Make sure the backend server is running.'
          : error.message || 'Live AI is unavailable. Please try again.';
      setMessages((previous) =>
        assistantStarted
          ? previous.map((item) =>
              item.id === assistantId
                ? { ...item, text: item.text ? `${item.text}\n\n${errorText}` : errorText }
                : item
            )
          : [...previous, { id: assistantId, sender: 'assistant', text: errorText }]
      );
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    sendMessage(input);
  };

  return (
    <div className="chat-container">
      <div className="chat-header">
        <h1>AURA AI Wellness Chatbot</h1>
        <p>
          Live Gemini responses stream as they are generated. Relevant, non-identifying
          wellness details may be used for personalization.
        </p>
      </div>

      <div className="chat-window">
        <div className="chat-messages">
          {messages.map((m) => (
            <div key={m.id} className={`chat-bubble ${m.sender}`}>
              {m.text}
            </div>
          ))}
        </div>

        <div className="chat-prompts-bar">
          {QUICK_PROMPTS.map((prompt) => (
            <button
              key={prompt}
              type="button"
              className="chat-prompt-chip"
              onClick={() => sendMessage(prompt)}
            >
              {prompt}
            </button>
          ))}
        </div>

        <form className="chat-input-bar" onSubmit={handleSubmit}>
          <input
            type="text"
            className="chat-input"
            placeholder="Ask AURA about nutrition, sleep, workouts, or cycle care..."
            value={input}
            onChange={(e) => setInput(e.target.value)}
          />
          <button type="submit" className="chat-send-btn" disabled={loading}>
            {loading ? 'Thinking…' : 'Send'}
          </button>
        </form>
      </div>

      <p className="chat-disclaimer">
        Responsible AI Notice: AURA provides general health education and wellness
        guidance, not medical diagnosis. For clinical care, please use the Meet a
        Doctor module.
      </p>
    </div>
  );
}

export default AiWellnessChat;
