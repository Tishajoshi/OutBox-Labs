import { ChangeEvent, FormEvent, useEffect, useMemo, useState } from 'react';
import Papa from 'papaparse';
import {
  AlertCircle, ArrowDownToLine, ArrowUpRight, Check, ChevronDown, Clock3,
  FileUp, Inbox, LoaderCircle, LogOut, Mail, Plus, Search, Send, Settings2,
  ShieldCheck, Slack, Sparkles, X,
} from 'lucide-react';
import { api, EmailItem, googleLoginUrl, slackConnectUrl, User } from './api';

type Tab = 'scheduled' | 'sent';
const emailPattern = /[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)+/g;

function parseEmails(text: string) {
  const matches = text.match(emailPattern) ?? [];
  return [...new Set(matches.map((email) => email.toLowerCase()))];
}

function App() {
  const [user, setUser] = useState<User | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [tab, setTab] = useState<Tab>('scheduled');
  const [emails, setEmails] = useState<EmailItem[]>([]);
  const [senders, setSenders] = useState<{ id: string; email: string; name: string | null; active: boolean }[]>([]);
  const [slackConnected, setSlackConnected] = useState(false);
  const [loading, setLoading] = useState(false);
  const [addingSender, setAddingSender] = useState(false);
  const [query, setQuery] = useState('');
  const [composeOpen, setComposeOpen] = useState(false);
  const [toast, setToast] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    api.me().then(({ user: currentUser }) => setUser(currentUser)).catch((caughtError) => {
      console.error('Scheduler API /auth/me failed', caughtError);
      setError('Could not connect to the scheduler API. Check that the backend is running.');
    }).finally(() => setAuthLoading(false));
  }, []);

  async function loadDashboard() {
    setLoading(true);
    setError('');
    try {
      const [emailResult, senderResult, slackResult] = await Promise.all([
        query.trim() ? api.search(query, tab) : api.emails(tab), api.senders(), api.slackStatus(),
      ]);
      setEmails('emails' in emailResult ? emailResult.emails : emailResult.results);
      setSenders(senderResult.senders);
      setSlackConnected(slackResult.connected);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not load dashboard');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (!user) return;
    void loadDashboard();
    const timer = window.setInterval(() => void loadDashboard(), 10000);
    return () => window.clearInterval(timer);
  }, [user, tab, query]);

  const visibleEmails = useMemo(() => {
    if (!query.trim()) return emails;
    const normalized = query.toLowerCase();
    return emails.filter((item) => item.recipient.toLowerCase().includes(normalized) || item.subject.toLowerCase().includes(normalized));
  }, [emails, query]);

  async function createSender() {
    if (addingSender) return;
    setError('');
    setAddingSender(true);
    try {
      const { sender } = await api.createSender();
      await loadDashboard();
      setToast(sender.alreadyConnected ? 'Sender already connected' : 'Sender connected');
      window.setTimeout(() => setToast(''), 3500);
    } catch (reason) {
      if (reason instanceof Error && /P2002|Unique constraint failed/i.test(reason.message)) {
        setToast('Sender already connected');
        window.setTimeout(() => setToast(''), 3500);
        await loadDashboard();
      } else {
        setError(reason instanceof Error ? reason.message : 'Unable to add sender');
      }
    } finally {
      setAddingSender(false);
    }
  }

  async function logout() {
    await api.logout().catch(() => undefined);
    setUser(null);
  }

  async function toggleSlack() {
    if (slackConnected) {
      await api.disconnectSlack();
      setSlackConnected(false);
    } else {
      window.location.assign(slackConnectUrl);
    }
  }

  if (authLoading) return <div className="screen-loader"><LoaderCircle className="spin" size={22} /> Checking session</div>;
  if (!user) return <Login error={error} />;

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand"><div className="brand-mark"><Send size={17} /></div><span>reachinbox<span className="brand-dot">.</span></span></div>
        <div className="workspace-label">WORKSPACE</div>
        <button className="workspace-switch"><span className="workspace-avatar">{user.name.slice(0, 1).toUpperCase()}</span><span className="workspace-name">{user.name.split(' ')[0]}'s workspace</span><ChevronDown size={15} /></button>
        <div className="nav-caption">MAILBOX</div>
        <button className={`side-link ${tab === 'scheduled' ? 'active' : ''}`} onClick={() => setTab('scheduled')}><Clock3 size={17} /><span>Scheduled</span><span className="nav-count">{tab === 'scheduled' ? emails.length : ''}</span></button>
        <button className={`side-link ${tab === 'sent' ? 'active' : ''}`} onClick={() => setTab('sent')}><Inbox size={17} /><span>Sent emails</span></button>
        <div className="sidebar-bottom">
          <div className="queue-note"><div className="queue-note-icon"><ShieldCheck size={16} /></div><div><strong>Queue is healthy</strong><span>All systems operational</span></div><i /></div>
          <button className="side-link settings-link"><Settings2 size={17} /><span>Settings</span></button>
          <button className="profile-row" onClick={logout} title="Log out">{user.avatar ? <img src={user.avatar} alt="" /> : <span className="profile-fallback">{user.name.slice(0, 1).toUpperCase()}</span>}<span className="profile-copy"><strong>{user.name}</strong><small>{user.email}</small></span><LogOut size={16} /></button>
        </div>
      </aside>

      <main className="main-area">
        <header className="topbar"><div className="breadcrumb"><span>Mailbox</span><span className="crumb-slash">/</span><strong>{tab === 'scheduled' ? 'Scheduled emails' : 'Sent emails'}</strong></div><div className="top-actions"><button className={`slack-button ${slackConnected ? 'is-connected' : ''}`} onClick={() => void toggleSlack()}><Slack size={16} />{slackConnected ? 'Slack connected' : 'Connect Slack'}{slackConnected && <Check size={14} />}</button><button className="avatar-button" title={`${user.name} · Log out`} onClick={logout}>{user.avatar ? <img src={user.avatar} alt="" /> : user.name.slice(0, 1)}</button></div></header>

        <section className="content-wrap">
          <div className="page-heading"><div><div className="eyebrow"><span className="eyebrow-line" />OUTBOUND</div><h1>{tab === 'scheduled' ? 'Scheduled emails' : 'Sent emails'}<span className="heading-count">{emails.length.toString().padStart(2, '0')}</span></h1><p>{tab === 'scheduled' ? 'A clear view of what’s queued and when it goes out.' : 'Every email delivered or attempted by your workspace.'}</p></div><button className="primary-button" onClick={() => setComposeOpen(true)}><Plus size={17} />Compose new email</button></div>

          <section className="metrics-row" aria-label="Email summary"><div className="metric"><span className="metric-icon olive"><Clock3 size={16} /></span><span className="metric-label">IN THIS VIEW</span><strong>{emails.length}</strong><small>{tab === 'scheduled' ? 'queued emails' : 'delivery records'}</small></div><div className="metric"><span className="metric-icon coral"><Mail size={16} /></span><span className="metric-label">SENDERS</span><strong>{senders.length}</strong><small>{senders.length === 1 ? 'active sender' : 'active senders'}</small></div><div className="metric"><span className="metric-icon green"><Sparkles size={16} /></span><span className="metric-label">RATE CONTROL</span><strong>On</strong><small>hourly cap enabled</small></div><div className="sender-action"><div className="sender-copy"><strong>Sending accounts</strong><span>{senders.length ? senders.map((sender) => sender.email).join(', ') : 'Connect a sender to start sending.'}</span></div><button className="icon-button" onClick={() => void createSender()} title={addingSender ? 'Connecting sender' : 'Add sender'} disabled={addingSender}>{addingSender ? <LoaderCircle className="spin" size={17} /> : <Plus size={17} />}</button></div></section>

          <div className="list-toolbar"><div className="view-tabs"><button className={tab === 'scheduled' ? 'selected' : ''} onClick={() => setTab('scheduled')}>Scheduled</button><button className={tab === 'sent' ? 'selected' : ''} onClick={() => setTab('sent')}>Sent</button></div><div className="table-actions"><label className="search-box"><Search size={16} /><input placeholder="Search recipients or subject" value={query} onChange={(event) => setQuery(event.target.value)} /><kbd>⌘ K</kbd></label><button className="filter-button" title="Refresh" onClick={() => void loadDashboard()}><ArrowDownToLine size={16} /></button></div></div>

          {error && <div className="alert"><AlertCircle size={16} />{error}<button onClick={() => setError('')} aria-label="Dismiss"><X size={15} /></button></div>}
          <EmailTable emails={visibleEmails} tab={tab} loading={loading} />
          <footer className="table-footer"><span>Showing <strong>{visibleEmails.length}</strong> of <strong>{emails.length}</strong> records</span><span className="live-indicator"><i />Live queue updates every 10 seconds</span></footer>
          <section className="integrations-row"><div><span className="integration-glyph"><Slack size={17} /></span><div><strong>Slack alerts</strong><span>Get a note when a sender hits its hourly limit.</span></div></div><button className="text-action" onClick={() => void toggleSlack()}>{slackConnected ? 'Disconnect' : 'Connect workspace'}<ArrowUpRight size={14} /></button></section>
        </section>
      </main>
      {composeOpen && <ComposeModal onClose={() => setComposeOpen(false)} onScheduled={async (count) => { setComposeOpen(false); setTab('scheduled'); await loadDashboard(); setToast(`${count} email${count === 1 ? '' : 's'} scheduled`); window.setTimeout(() => setToast(''), 4000); }} />}
      {toast && <div className="toast"><span><Check size={15} /></span>{toast}</div>}
    </div>
  );
}

function Login({ error }: { error: string }) {
  return <main className="login-screen"><div className="login-art"><div className="login-brand"><div className="brand-mark"><Send size={17} /></div><span>reachinbox<span className="brand-dot">.</span></span></div><div className="login-art-content"><div className="art-kicker"><span />OUTBOX LABS / SCHEDULER</div><h1>Make every<br />send <em>count.</em></h1><p>Thoughtful outreach, delivered on your schedule. A calmer way to keep every conversation moving.</p><div className="orbit orbit-one"><span /><span /><span /></div><div className="orbit orbit-two"><span /></div><div className="art-note"><div className="note-icon"><Check size={15} /></div><div><strong>Sequence ready</strong><span>Timing, handled.</span></div><div className="note-line" /></div></div><div className="login-art-footer"><span>BUILT FOR BETTER OUTREACH</span><span>01 — 03</span></div></div><section className="login-panel"><div className="login-form-wrap"><span className="form-eyebrow">WELCOME TO YOUR WORKSPACE</span><h2>Sign in to ReachInbox</h2><p>Use your Google account to access your email scheduler.</p>{error && <div className="alert"><AlertCircle size={16} />{error}</div>}<a className="google-button" href={googleLoginUrl}><GoogleGlyph />Continue with Google<ArrowUpRight size={16} /></a><div className="login-divider"><span />SECURE WORKSPACE ACCESS<span /></div><div className="secure-note"><ShieldCheck size={16} /><span>Your account is protected with secure Google authentication.</span></div></div><span className="login-copyright">© 2026 OUTBOX LABS</span></section></main>;
}

function GoogleGlyph() {
  return <svg viewBox="0 0 24 24" aria-hidden="true"><path fill="#4285F4" d="M21.35 12.21c0-.72-.06-1.42-.18-2.09H12v3.96h5.23a4.47 4.47 0 0 1-1.94 2.94v2.45h3.15c1.84-1.69 2.91-4.18 2.91-7.26Z"/><path fill="#34A853" d="M12 21.75c2.63 0 4.83-.87 6.44-2.36l-3.15-2.45c-.87.58-1.98.93-3.29.93-2.53 0-4.67-1.71-5.44-4.01H3.3v2.53A9.72 9.72 0 0 0 12 21.75Z"/><path fill="#FBBC05" d="M6.56 13.86a5.83 5.83 0 0 1 0-3.72V7.61H3.3a9.75 9.75 0 0 0 0 8.78l3.26-2.53Z"/><path fill="#EA4335" d="M12 6.13c1.43 0 2.72.49 3.73 1.47l2.8-2.8C16.82 3.2 14.63 2.25 12 2.25a9.72 9.72 0 0 0-8.7 5.36l3.26 2.53c.77-2.3 2.91-4.01 5.44-4.01Z"/></svg>;
}

function EmailTable({ emails, tab, loading }: { emails: EmailItem[]; tab: Tab; loading: boolean }) {
  if (loading && !emails.length) return <div className="table-state"><LoaderCircle className="spin" size={21} /><span>Loading emails</span></div>;
  if (!emails.length) return <div className="table-state empty-state"><div className="empty-icon">{tab === 'scheduled' ? <Clock3 size={21} /> : <Inbox size={21} />}</div><strong>{tab === 'scheduled' ? 'Nothing in the queue yet' : 'No sent emails yet'}</strong><span>{tab === 'scheduled' ? 'Compose a message and choose when your first email should go out.' : 'Completed and failed sends will appear here.'}</span></div>;
  return <div className="table-scroll"><table><thead><tr><th><span className="check-cell"><input type="checkbox" aria-label="Select all rows" /></span></th><th>RECIPIENT</th><th>SUBJECT</th><th>{tab === 'scheduled' ? 'SCHEDULED FOR' : 'SENT AT'}</th><th>STATUS</th><th></th></tr></thead><tbody>{emails.map((email) => <tr key={email.id}><td><span className="check-cell"><input type="checkbox" aria-label={`Select ${email.recipient}`} /></span></td><td><div className="recipient-cell"><span className="recipient-avatar">{email.recipient.slice(0, 1).toUpperCase()}</span><span>{email.recipient}</span></div></td><td><span className="subject-cell">{email.subject}</span></td><td><span className="date-cell">{formatDate(tab === 'scheduled' ? email.scheduledAt : email.sentAt ?? email.scheduledAt)}</span></td><td><Status status={email.status} /></td><td><button className="row-more" title={email.error ?? 'Email details'}><ChevronDown size={15} /></button></td></tr>)}</tbody></table></div>;
}

function Status({ status }: { status: EmailItem['status'] }) {
  const label = status === 'SCHEDULED' ? 'Scheduled' : status === 'SENDING' ? 'Sending' : status === 'SENT' ? 'Sent' : 'Failed';
  return <span className={`status-pill status-${status.toLowerCase()}`}><i />{label}</span>;
}

function formatDate(value: string) {
  return new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' }).format(new Date(value));
}

function ComposeModal({ onClose, onScheduled }: { onClose: () => void; onScheduled: (count: number) => void }) {
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [recipients, setRecipients] = useState<string[]>([]);
  const [fileName, setFileName] = useState('');
  const [startAt, setStartAt] = useState(() => new Date(Date.now() + 5 * 60_000).toISOString().slice(0, 16));
  const [delaySeconds, setDelaySeconds] = useState(2);
  const [hourlyLimit, setHourlyLimit] = useState(200);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  async function readFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    setFileName(file.name);
    const text = await file.text();
    if (file.name.toLowerCase().endsWith('.csv')) {
      const parsed = Papa.parse<string[]>(text, { skipEmptyLines: true });
      setRecipients(parseEmails(parsed.data.flat().join(' ')));
    } else {
      setRecipients(parseEmails(text));
    }
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      const result = await api.schedule({
        subject, body, recipients,
        startAt: new Date(startAt).toISOString(),
        delayBetweenMs: delaySeconds * 1000,
        hourlyLimit,
      });
      onScheduled(result.scheduled);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not schedule email');
    } finally {
      setSubmitting(false);
    }
  }

  return <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}><section className="compose-modal" role="dialog" aria-modal="true" aria-labelledby="compose-title"><header className="modal-header"><div><span className="form-eyebrow">NEW CAMPAIGN</span><h2 id="compose-title">Compose email</h2></div><button className="close-button" onClick={onClose} aria-label="Close"><X size={19} /></button></header><form onSubmit={(event) => void submit(event)}><label className="field-label">Subject<input required maxLength={500} placeholder="A subject your leads will open" value={subject} onChange={(event) => setSubject(event.target.value)} /></label><label className="field-label">Message<textarea required maxLength={100000} rows={5} placeholder="Write your email here..." value={body} onChange={(event) => setBody(event.target.value)} /></label><div className="upload-box"><label className="upload-control"><span className="upload-icon"><FileUp size={18} /></span><span><strong>{fileName || 'Choose a leads file'}</strong><small>CSV or text · email addresses are detected automatically</small></span><input type="file" accept=".csv,.txt,text/csv,text/plain" onChange={(event) => void readFile(event)} /></label><span className="recipient-count"><strong>{recipients.length}</strong> leads</span></div><div className="schedule-fields"><label className="field-label">Start time<input required type="datetime-local" value={startAt} onChange={(event) => setStartAt(event.target.value)} /></label><label className="field-label">Delay between sends<span className="input-with-unit"><input required type="number" min="2" max="86400" value={delaySeconds} onChange={(event) => setDelaySeconds(Number(event.target.value))} /><span>seconds</span></span></label><label className="field-label">Emails per hour<input required type="number" min="1" max="200" value={hourlyLimit} onChange={(event) => setHourlyLimit(Number(event.target.value))} /></label></div>{error && <div className="alert"><AlertCircle size={16} />{error}</div>}<div className="modal-footer"><span><ShieldCheck size={15} />Rate limited per sender</span><div><button className="cancel-button" type="button" onClick={onClose}>Cancel</button><button className="primary-button" type="submit" disabled={submitting || !recipients.length}>{submitting ? <LoaderCircle className="spin" size={16} /> : <Send size={15} />}{submitting ? 'Scheduling' : `Schedule ${recipients.length || ''} email${recipients.length === 1 ? '' : 's'}`}</button></div></div></form></section></div>;
}

export default App;