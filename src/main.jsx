import React, { useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import './styles.css';

function Icon({ name, size = 20 }) {
  const shared = { width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.7, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true };
  const paths = {
    spark: <><path d="m12 3-1.1 5.9L5 11l5.9 2.1L12 19l2.1-5.9L20 11l-5.9-2.1L12 3Z" /><path d="m19 14-.8 2.2L16 17l2.2.8L19 20l.8-2.2L22 17l-2.2-.8L19 14Z" /></>,
    upload: <><path d="M12 16V4m0 0L8 8m4-4 4 4" /><path d="M20 16.5v2A1.5 1.5 0 0 1 18.5 20h-13A1.5 1.5 0 0 1 4 18.5v-2" /></>,
    file: <><path d="M13 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V10z" /><path d="M13 3v7h7M8 14h8M8 17.5h6" /></>,
    check: <path d="m5 12 4 4L19 6" />,
    arrow: <><path d="M5 12h14" /><path d="m13 6 6 6-6 6" /></>,
    lock: <><rect x="5" y="10" width="14" height="11" rx="2" /><path d="M8 10V7a4 4 0 0 1 8 0v3" /><path d="M12 14.5v2" /></>,
    refresh: <><path d="M20 7v5h-5" /><path d="M4 17v-5h5" /><path d="M5.6 9A7 7 0 0 1 18 6l2 6M4 12l2 6a7 7 0 0 0 12.4-3" /></>,
    send: <><path d="m22 2-7 20-4-9-9-4 20-7ZM22 2 11 13" /></>,
    close: <><path d="m18 6-12 12M6 6l12 12" /></>,
    filecheck: <><path d="M13 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V10z" /><path d="M13 3v7h7m-11 5 2 2 4-4" /></>,
  };
  return <svg {...shared}>{paths[name]}</svg>;
}

const initialMessages = [
  { role: 'assistant', kind: 'welcome', text: 'Hey there! I’m ready to help you get to know your resume a little better.' },
  { role: 'assistant', text: 'Upload your resume and I’ll turn its details into a few quick, low pressure questions. You can answer in your own words, and I’ll help you fill in what you miss.' },
];

function App() {
  const inputRef = useRef(null);
  const [file, setFile] = useState(null);
  const [sessionId, setSessionId] = useState(null);
  const [aiEnabled, setAiEnabled] = useState(false);
  const [messages, setMessages] = useState(initialMessages);
  const [question, setQuestion] = useState(null);
  const [answer, setAnswer] = useState('');
  const [mode, setMode] = useState('quiz');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [count, setCount] = useState(0);
  const progress = question ? `Topic ${question.id} of ${count} · turn ${question.turn} of 2` : null;

  const addMessage = (message) => setMessages((previous) => [...previous, message]);

  async function uploadResume(selected) {
    if (!selected) return;
    setLoading(true);
    setError('');
    setFile(selected);
    const body = new FormData();
    body.append('resume', selected);
    try {
      const response = await fetch('/api/resume', { method: 'POST', body });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Upload failed. Please try again.');
      setSessionId(data.sessionId);
      setAiEnabled(data.aiEnabled);
      setCount(data.questionCount);
      setQuestion(data.question);
      setMode('quiz');
      setMessages([
        { role: 'assistant', text: `Got it! I’ve read ${data.filename}. We’ll take one experience at a time, and I’ll stay with each topic for a couple of turns.` },
        { role: 'assistant', text: data.question.prompt, question: true },
      ]);
    } catch (err) {
      setError(err.message);
      setFile(null);
    } finally {
      setLoading(false);
    }
  }

  async function submitAnswer(event) {
    event.preventDefault();
    if (!answer.trim() || (mode === 'quiz' && !question) || loading) return;
    const submitted = answer.trim();
    setAnswer('');
    setLoading(true);
    addMessage({ role: 'user', text: submitted });
    try {
      if (mode === 'ask') {
        const response = await fetch('/api/chat', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ sessionId, message: submitted }),
        });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || 'I couldn’t find an answer. Please try again.');
        addMessage({ role: 'assistant', kind: 'resume-answer', text: data.text, sources: data.sources });
        return;
      }
      const response = await fetch('/api/answer', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sessionId, questionId: question.id, turn: question.turn, answer: submitted }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'I couldn’t check that answer.');
      addMessage({ role: 'assistant', kind: data.rating, text: data.note, knowledge: data.knowledge });
      setQuestion(data.nextQuestion);
      if (data.nextQuestion) addMessage({ role: 'assistant', text: data.nextQuestion.prompt, question: true });
      else { setMode('ask'); addMessage({ role: 'assistant', kind: 'complete', text: 'That’s the last one. You can keep asking me about your resume below.' }); }
    } catch (err) {
      setError(err.message);
      setAnswer(submitted);
    } finally {
      setLoading(false);
    }
  }

  function reset() {
    setFile(null); setSessionId(null); setAiEnabled(false); setQuestion(null); setAnswer(''); setError(''); setCount(0); setMode('quiz'); setMessages(initialMessages);
  }

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <a className="brand" href="#" onClick={(e) => { e.preventDefault(); reset(); }} aria-label="Recall home">
          <span className="brand-mark"><Icon name="spark" size={22} /></span><span>recall<span className="brand-period">.</span></span>
        </a>
        <div className="side-divider" />
        <div className="side-label">YOUR SPACE</div>
        <button className="nav-item selected" onClick={reset}><span className="nav-icon"><Icon name="spark" size={18} /></span>Practice session</button>
        <div className="side-card">
      <div className="side-card-icon"><Icon name="lock" size={16} /></div>
          <div className="side-card-title">Just for you</div>
          <p>{aiEnabled ? 'AI coaching sends relevant resume details and your answers to OpenAI. Session details clear here after 30 minutes.' : 'Your resume is processed in memory and session details clear after 30 minutes.'}</p>
        </div>
        <div className="sidebar-bottom"><span className="status-dot" /> Your personal study buddy</div>
      </aside>

      <main className="main-panel">
        <header className="topbar"><div className="breadcrumb">Your space <span>/</span> <strong>Practice session</strong></div><div className="topbar-right"><span className="topbar-dot" /> A little practice goes a long way</div></header>
        <section className="workspace">
          <div className="page-heading">
            <div><div className="eyebrow"><span className="eyebrow-star">✳</span> YOUR PERSONAL PRACTICE SPACE</div><h1>A little more <em>you.</em></h1><p>Get comfortable talking about the things you’ve already done.</p></div>
            {progress && <div className="progress-pill"><span className="progress-dot" /> Question {progress}</div>}
          </div>

          <div className="chat-card">
            <div className="chat-header"><div className="chat-avatar"><Icon name="spark" size={19} /></div><div className="chat-header-copy"><div className="chat-name">Your practice buddy <span className="online-dot" /></div><div className="chat-subtitle">Here to help you find the right words</div></div><div className="chat-header-right"><span className="soft-badge">● &nbsp;{aiEnabled ? 'AI COACH ON' : 'LOCAL SESSION'}</span><button className="icon-button" aria-label="Start over" title="Start over" onClick={reset}><Icon name="refresh" size={17} /></button></div></div>
            <div className="chat-scroll">
              <div className="today-divider"><span /> TODAY <span /></div>
              {messages.map((message, index) => (
                <div key={`${index}-${message.kind || message.role}`} className={`message-row ${message.role === 'user' ? 'user-row' : ''}`}>
                  {message.role === 'assistant' && <div className="mini-avatar"><Icon name="spark" size={15} /></div>}
                  <div className="message-content">
                    {message.kind === 'correct' || message.kind === 'partial' || message.kind === 'incorrect' ? (
                      <div className={`feedback-card ${message.kind}`}>
                        <div className="feedback-title"><span className="feedback-icon"><Icon name={message.kind === 'correct' ? 'check' : 'spark'} size={16} /></span><strong>{message.kind === 'correct' ? 'That’s right!' : message.kind === 'partial' ? 'You’re on the right track.' : 'Let’s look at it together.'}</strong><span className="feedback-label">{message.kind === 'correct' ? 'NICE RECALL' : message.kind === 'partial' ? 'PARTLY THERE' : 'A FRESH LOOK'}</span></div>
                        <p className="feedback-note">{message.text}</p>
                        <div className="knowledge-box"><div className="knowledge-label"><Icon name="filecheck" size={14} /> FROM YOUR RESUME</div><p>{message.knowledge}</p></div>
                      </div>
                    ) : message.kind === 'resume-answer' ? (
                      <div className="resume-answer-card">
                        <div className="bubble answer-summary">{message.text}</div>
                        {message.sources?.map((source, sourceIndex) => <div className="knowledge-box answer-source" key={sourceIndex}><div className="knowledge-label"><Icon name="filecheck" size={14} /> {source.section.toUpperCase()}</div><p>{source.text}</p></div>)}
                      </div>
                    ) : (
                      <div className={`bubble ${message.kind === 'welcome' ? 'welcome-bubble' : ''} ${message.question ? 'question-bubble' : ''} ${message.kind === 'complete' ? 'complete-bubble' : ''}`}>
                        {message.kind === 'welcome' && <div className="bubble-kicker"><span>✳</span> A FRESH START</div>}{message.text}
                        {message.question && <button className="ask-quick" onClick={() => { setMode('ask'); setAnswer(''); }}>Ask something about your resume <Icon name="arrow" size={13} /></button>}
                      </div>
                    )}
                    {message.role === 'assistant' && <div className="message-time">{message.question ? 'YOUR TURN' : 'YOUR STUDY BUDDY'}</div>}
                  </div>
                  {message.role === 'user' && <div className="user-avatar">Y</div>}
                </div>
              ))}
              {loading && <div className="typing-row"><div className="mini-avatar"><Icon name="spark" size={15} /></div><span /><span /><span /></div>}
            </div>
            {!sessionId ? (
              <div className="composer-area upload-area">
                {file && <div className="attached-file"><Icon name="file" size={15} /> {file.name} <button onClick={() => setFile(null)} aria-label="Remove file"><Icon name="close" size={14} /></button></div>}
                <input ref={inputRef} type="file" accept=".pdf,.docx,.txt,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain" hidden onChange={(e) => { uploadResume(e.target.files?.[0]); e.target.value = ''; }} />
                <div className="upload-prompt" onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); uploadResume(e.dataTransfer.files?.[0]); }}><div className="upload-icon"><Icon name="upload" size={21} /></div><div><strong>Drop your resume in, or <button type="button" onClick={() => inputRef.current?.click()}>browse files</button></strong><span>PDF, DOCX, or TXT · up to 8 MB</span></div></div>
                {error && <div className="error-message">{error}</div>}
                <div className="privacy-note"><Icon name="lock" size={13} /> Processed in memory; session details clear after 30 minutes.</div>
              </div>
            ) : (
              <div className="composer-area">
                <div className="composer-modes">
                  <button className={mode === 'quiz' ? 'active' : ''} disabled={!question} onClick={() => { setMode('quiz'); setAnswer(''); }}>Answer quiz</button>
                  <button className={mode === 'ask' ? 'active' : ''} onClick={() => { setMode('ask'); setAnswer(''); }}>Ask about resume</button>
                  {!question && <span className="quiz-finished">Quiz complete</span>}
                </div>
                <form className="answer-form" onSubmit={submitAnswer}>
                  <label className="sr-only" htmlFor="answer">{mode === 'ask' ? 'Ask about your resume' : 'Your answer'}</label><textarea id="answer" value={answer} onChange={(e) => setAnswer(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); submitAnswer(e); } }} placeholder={mode === 'ask' ? 'Ask about a role, project, skill, or result…' : 'Type your answer here…'} rows={2} disabled={loading} />
                  <div className="composer-bottom"><span>↵ &nbsp;to send <span className="composer-hint-sep">·</span> shift + ↵ for a new line</span><button className="send-button" type="submit" disabled={!answer.trim() || loading}>{mode === 'ask' ? 'Ask question' : 'Send answer'} <Icon name="send" size={15} /></button></div>
                </form>
                {error && <div className="error-message">{error}</div>}
              </div>
            )}
          </div>
          <div className="below-note"><Icon name="lock" size={13} /> {aiEnabled ? 'AI coaching sends relevant resume details and your answers to OpenAI. Your app session clears after 30 minutes.' : 'Resume facts stay in session memory and clear after 30 minutes.'}</div>
          <footer className="footer">Made for the moments before <span>“Tell me about yourself.”</span></footer>
        </section>
      </main>
    </div>
  );
}

createRoot(document.getElementById('root')).render(<App />);
