import { useEffect, useState } from 'react';
import { BrowserRouter, Routes, Route, useNavigate } from 'react-router-dom';
import axios from 'axios';
import { Html5QrcodeScanner } from 'html5-qrcode';
import {
  Gift, ShieldCheck, LogOut, Bell, MapPin, CheckCircle2, Clock3,
  Snowflake, LayoutDashboard, ClipboardCheck, PackageCheck, ScanLine,
  UserRound, Phone, ChevronRight
} from 'lucide-react';
import './index.css';

const api = axios.create({
  baseURL: import.meta.env.DEV ? '/api' : import.meta.env.VITE_API_URL || '/api',
  withCredentials: true
});

const giftEmoji = {
  'Sweet Box': '🍬', 'Christmas Cake': '🍰', 'Dry Fruits Box': '🥜',
  'Vesti & Shirt': '👔', 'Chocolate Hamper': '🍫', 'Grocery Hamper': '🧺'
};

function AppShell() {
  const [member, setMember] = useState(undefined);
  useEffect(() => {
    api.get('/auth/me').then(({ data }) => setMember(data.member)).catch(() => setMember(null));
  }, []);

  if (member === undefined) return <Loading />;
  return (
    <Routes>
      <Route path="/" element={member ? <MemberPortal member={member} onLogout={() => setMember(null)} /> : <MemberLogin onLogin={() => window.location.reload()} />} />
      <Route path="/admin" element={<AdminPortal />} />
      <Route path="/qr/:token" element={<PublicQr />} />
      <Route path="*" element={<MemberLogin onLogin={() => window.location.reload()} />} />
    </Routes>
  );
}

function Loading() {
  return <div className="loading-screen"><Snowflake className="spin" /><p>Preparing the Christmas portal...</p></div>;
}

function Snowfall({ count = 28 }) {
  return (
    <div className="snow" aria-hidden="true">
      {Array.from({ length: count }).map((_, index) => (
        <i
          key={index}
          style={{
            left: `${(index * 47 + 9) % 100}%`,
            animationDuration: `${8 + (index % 8)}s`,
            animationDelay: `-${(index * 1.37) % 13}s`,
            fontSize: `${10 + (index % 8)}px`,
            opacity: 0.6 + (index % 4) * 0.08
          }}
        >❄</i>
      ))}
    </div>
  );
}

function ConfettiBurst() {
  return (
    <div className="confetti-burst" aria-hidden="true">
      {Array.from({ length: 42 }).map((_, index) => (
        <i
          key={index}
          style={{
            left: `${(index * 47 + 5) % 100}%`,
            '--confetti-delay': `${(index % 8) * 70}ms`,
            '--confetti-duration': `${2.4 + (index % 5) * 0.18}s`,
            '--confetti-drift': `${((index % 5) - 2) * 24}px`
          }}
        />
      ))}
    </div>
  );
}

function TvkLeaderMark({ className = '' }) {
  return (
    <span className={`tvk-leader-mark ${className}`} role="img" aria-label="TVK mark with Vijay portrait">
      <span className="tvk-photo-crop"><img src="/images/brand/vijay-leader.jpg" alt="" /></span>
      <b aria-hidden="true">TVK</b>
    </span>
  );
}

function MemberLogin({ onLogin }) {
  const [mobile, setMobile] = useState('');
  const [fullName, setFullName] = useState('');
  const [votingLocationName, setVotingLocationName] = useState('');
  const [registrationRequired, setRegistrationRequired] = useState(false);
  const [otp, setOtp] = useState('');
  const [step, setStep] = useState('mobile');
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [devOtp, setDevOtp] = useState('');

  async function sendOtp(e) {
    e.preventDefault(); setBusy(true); setError('');
    try {
      const { data } = await api.post('/auth/send-otp', {
        mobile,
        ...(registrationRequired ? { fullName, votingLocationName } : {})
      });
      setDevOtp(data.devOtp || '');
      setMessage(data.message); setStep('otp');
    } catch (err) {
      if (err.response?.data?.code === 'REGISTRATION_REQUIRED') setRegistrationRequired(true);
      setError(err.response?.data?.error || 'Unable to send OTP.');
    }
    finally { setBusy(false); }
  }

  async function verifyOtp(e) {
    e.preventEvent?.();
    e.preventDefault(); setBusy(true); setError('');
    try {
      await api.post('/auth/verify-otp', { mobile, otp });
      onLogin();
    } catch (err) { setError(err.response?.data?.error || 'Unable to verify OTP.'); }
    finally { setBusy(false); }
  }

  return (
    <main className="auth-page">
      <Snowfall count={24} />
      <div className="auth-shell">
        <section className="auth-story" aria-label="Gift portal information">
          <div className="auth-story-brand"><TvkLeaderMark className="story-mark" /><div><strong>TVK FESTIVE DRIVE</strong><small>MEMBER GIFT PORTAL · 2026</small></div></div>
          <p className="auth-story-kicker">A SEASON OF GIVING</p>
          <h2>Joy feels brighter<br />when it's <em>shared.</em></h2>
          <p className="auth-story-copy">Sign in to choose your festive gifts and follow your collection approval, all in one place.</p>
          <div className="auth-steps">
            <div><span>01</span><div><strong>Verify your mobile</strong><small>Secure access with a one-time code</small></div></div>
            <div><span>02</span><div><strong>Choose your gifts</strong><small>Select the two gifts you love</small></div></div>
            <div><span>03</span><div><strong>Track collection</strong><small>See approval and collection details</small></div></div>
          </div>
          <div className="auth-story-note"><ShieldCheck /><span>Secure member access<br /><small>Your account details stay protected.</small></span></div>
        </section>
        <section className="auth-card">
          <TvkLeaderMark className="brand-mark" />
          <p className="eyebrow">{step === 'mobile' ? 'MEMBER ACCESS' : 'SECURE VERIFICATION'}</p>
          <h1>{step === 'mobile' ? 'Member welcome' : 'Verify mobile number'}</h1>
          <p className="auth-copy">{step === 'mobile' ? 'Sign in or create your account with your mobile number.' : 'Enter the six-digit OTP sent to your mobile.'}</p>
          {step === 'mobile' ? (
            <form onSubmit={sendOtp}>
              <label htmlFor="mobile">Mobile number</label>
              <div className="phone-field"><Phone /><input id="mobile" inputMode="numeric" maxLength="10" placeholder="9876543210" value={mobile} onChange={e => setMobile(e.target.value.replace(/\D/g, ''))} required /></div>
              {registrationRequired && <>
                <p className="registration-note">New account: enter your name and voting location name. Your membership ID will be created automatically after OTP verification.</p>
                <label htmlFor="full-name">Full name</label>
                <input id="full-name" maxLength="150" value={fullName} onChange={e => setFullName(e.target.value)} required />
                <label htmlFor="voting-location-name">Voting location name</label>
                <input id="voting-location-name" maxLength="150" placeholder="Enter your voting location name" value={votingLocationName} onChange={e => setVotingLocationName(e.target.value)} required />
              </>}
              {error && <p className="error">{error}</p>}
              <button className="primary" disabled={busy || mobile.length !== 10 || (registrationRequired && (fullName.trim().length < 2 || votingLocationName.trim().length < 2))}>{busy ? 'Sending...' : 'Send OTP'}<ChevronRight /></button>
            </form>
          ) : (
            <form onSubmit={verifyOtp}>
              {message && <p className="success">{message}</p>}
              {devOtp && <p className="dev-otp">Development OTP: <strong>{devOtp}</strong></p>}
              <label htmlFor="otp">One-time password</label>
              <input className="otp-input" id="otp" inputMode="numeric" maxLength="6" placeholder="••••••" value={otp} onChange={e => setOtp(e.target.value.replace(/\D/g, ''))} required />
              {error && <p className="error">{error}</p>}
              <button className="primary" disabled={busy || otp.length !== 6}>{busy ? 'Verifying...' : 'Verify & continue'}<ShieldCheck /></button>
              <button type="button" className="text-button" onClick={() => setStep('mobile')}>Change mobile number</button>
            </form>
          )}
        </section>
      </div>
    </main>
  );
}

function MemberPortal({ member, onLogout }) {
  const [gifts, setGifts] = useState([]);
  const [selected, setSelected] = useState([]);
  const [request, setRequest] = useState(null);
  const [notifications, setNotifications] = useState([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [locationMessage, setLocationMessage] = useState('');
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [notificationError, setNotificationError] = useState('');

  useEffect(() => {
    const elements = document.querySelectorAll('[data-reveal]');
    if (!('IntersectionObserver' in window)) {
      elements.forEach(element => element.classList.add('is-visible'));
      return undefined;
    }

    const observer = new IntersectionObserver(entries => {
      entries.forEach(entry => {
        if (entry.isIntersecting) {
          entry.target.classList.add('is-visible');
          observer.unobserve(entry.target);
        }
      });
    }, { threshold: 0.12 });
    elements.forEach(element => observer.observe(element));
    return () => observer.disconnect();
  }, [gifts.length, request?.request_status, request?.location_status, request?.collected_at]);

  async function refresh() {
    const [giftRes, requestRes, profileRes, notifyRes] = await Promise.all([
      api.get('/gifts'), api.get('/gift-requests/my-request'),
      api.get('/members/profile'), api.get('/notifications')
    ]);
    setGifts(giftRes.data.gifts);
    setRequest(requestRes.data.request);
    setNotifications(notifyRes.data.notifications);
  }

  useEffect(() => { refresh().catch(err => setError(err.response?.data?.error || 'Unable to load portal data.')); }, []);

  useEffect(() => {
    if (request?.request_status !== 'APPROVED' || request?.location_status !== 'APPROVED' || request?.collected_at) return undefined;
    const intervalId = window.setInterval(async () => {
      try {
        const { data } = await api.get('/gift-requests/my-request/collection-status');
        if (data.collected_at) {
          setRequest(current => current ? { ...current, collected_at: data.collected_at, qrCode: null } : current);
        }
      } catch (err) {
        setError(err.response?.data?.error || 'Unable to refresh collection status.');
      }
    }, 5000);
    return () => window.clearInterval(intervalId);
  }, [request?.request_status, request?.location_status, request?.collected_at]);

  useEffect(() => {
    if (!notificationsOpen) return undefined;
    const closeOnEscape = event => {
      if (event.key === 'Escape') setNotificationsOpen(false);
    };
    window.addEventListener('keydown', closeOnEscape);
    return () => window.removeEventListener('keydown', closeOnEscape);
  }, [notificationsOpen]);

  function toggleGift(id) {
    if (request) return;
    setSelected(current => current.includes(id) ? current.filter(giftId => giftId !== id) : current.length < 2 ? [...current, id] : current);
  }

  async function submitRequest() {
    setBusy(true); setError('');
    try { await api.post('/gift-requests', { giftIds: selected }); await refresh(); }
    catch (err) { setError(err.response?.data?.error || 'Unable to submit gift request.'); }
    finally { setBusy(false); }
  }

  async function submitLocation(locationKey) {
    setBusy(true); setLocationMessage('');
    try {
      const { data } = await api.post('/location-requests', { locationKey });
      setLocationMessage(data.message); await refresh();
    } catch (err) { setLocationMessage(err.response?.data?.error || 'Unable to submit location request.'); }
    finally { setBusy(false); }
  }

  async function markNotificationRead(notification) {
    if (notification.is_read) return;
    setNotificationError('');
    try {
      await api.patch(`/notifications/${notification.id}/read`);
      setNotifications(current => current.map(item => item.id === notification.id ? { ...item, is_read: true } : item));
    } catch (err) {
      setNotificationError(err.response?.data?.error || 'Unable to update this notification.');
    }
  }

  async function logout() {
    await api.post('/auth/logout');
    onLogout();
  }

  return (
    <main className="member-page">
      <Snowfall count={42} />
      {request?.request_status === 'APPROVED' && <ConfettiBurst key={request.id} />}
      <header className="member-header">
        <div className="holiday-lights" aria-hidden="true">
          {Array.from({ length: 26 }).map((_, index) => <i key={index} style={{ '--light-delay': `${(index % 7) * 180}ms` }} />)}
        </div>
        <div className="brand"><TvkLeaderMark className="header-mark" /><span>Christmas Gift Portal <b>2026</b></span></div>
        <div className="header-actions">
          <div className="notifications-wrap">
            <button className="icon-button notification-trigger" aria-label="Notifications" aria-expanded={notificationsOpen} aria-controls="member-notifications" onClick={() => { setNotificationError(''); setNotificationsOpen(open => !open); }}>
              <Bell />
              {notifications.some(n => !n.is_read) && <span>{notifications.filter(n => !n.is_read).length}</span>}
            </button>
            {notificationsOpen && <section className="notification-panel" id="member-notifications" aria-label="Notifications">
              <div className="notification-panel-heading"><div><p className="eyebrow">MEMBER UPDATES</p><h2>Notifications</h2></div><button type="button" onClick={() => setNotificationsOpen(false)}>Close</button></div>
              {notificationError && <p className="error">{notificationError}</p>}
              {notifications.length ? <div className="notification-list">{notifications.map(notification => (
                <button type="button" key={notification.id} className={`notification-item ${notification.is_read ? 'read' : 'unread'}`} onClick={() => markNotificationRead(notification)}>
                  <div><strong>{notification.title}</strong><time>{new Date(notification.created_at).toLocaleString()}</time></div>
                  <p>{notification.message}</p>
                  {!notification.is_read && <small>NEW · Click to mark as read</small>}
                </button>
              ))}</div> : <p className="notification-empty">You're all caught up. New updates will appear here.</p>}
            </section>}
          </div>
          <button className="icon-button" onClick={logout} aria-label="Log out"><LogOut /></button>
        </div>
      </header>

      <section className="hero" data-reveal>
        <p className="eyebrow">MERRY CHRISTMAS & HAPPY NEW YEAR</p>
        <h1>Wishing you a season<br />of joy, <em>2026</em></h1>
        <div className="member-welcome">
          <div className="avatar">{member.full_name?.charAt(0)}</div>
          <div><small>WELCOME,</small><strong>{member.full_name}</strong><span>{member.membership_id}</span></div>
          <div className="voting-location"><MapPin />{member.voting_location_name || 'Voting location not added'}</div>
        </div>
      </section>

      <MemberJourney request={request} />
      {error && <p className="page-error">{error}</p>}
      {request ? <RequestStatus request={request} /> : (
        <section className="gifts-section" id="gifts" data-reveal>
          <div className="section-heading" data-reveal><div><p className="eyebrow">YOUR FESTIVE SELECTION</p><h2>Choose two gifts</h2><p className="selection-hint">Pick the two gifts you would love to receive.</p></div><div className="selection-count"><strong key={selected.length}>{selected.length}</strong><span>of 2 selected</span></div></div>
          <div className="gift-grid">
            {gifts.map((gift, index) => (
              <article className={`gift-card ${selected.includes(gift.id) ? 'selected' : ''}`} key={gift.id} data-reveal style={{ '--reveal-delay': `${index * 75}ms` }}>
                <div className={`gift-art ${gift.image_url ? 'photo-art' : ''}`}>
                  {gift.image_url
                    ? <img src={gift.image_url} alt={gift.name} loading="lazy" />
                    : giftEmoji[gift.name] || '🎁'}
                </div>
                <h3>{gift.name}</h3><p>{gift.description}</p>
                <button className={selected.includes(gift.id) ? 'selected-button' : ''} onClick={() => toggleGift(gift.id)}>
                  {selected.includes(gift.id) ? <><CheckCircle2 />Selected</> : 'Select gift'}
                </button>
              </article>
            ))}
          </div>
          <button className="confirm-button" data-reveal disabled={selected.length !== 2 || busy} onClick={submitRequest}>{busy ? 'Submitting...' : 'Confirm my two gifts'}<ChevronRight /></button>
        </section>
      )}

      {request?.request_status === 'APPROVED' && (
        <section className="confirmation" id="confirmation">
          <div className="confirmation-copy" data-reveal>
            <p className="eyebrow">OFFICIALLY CONFIRMED</p><h2>CHRISTMAS GIFTS FOR ALL TVK MEMBERS</h2>
            <div className="success-banner"><CheckCircle2 /><div><strong>Your gift is officially confirmed!</strong><p>Copy your Gift ID and show it to the authorised collection administrator.</p></div></div>
            <div className="gift-id"><small>UNIQUE GIFT ID</small><strong>{request.gift_id}</strong></div>
            <div className="approved-gifts">{request.items?.map(item => <span key={item.id}>{giftEmoji[item.name] || '🎁'} {item.name}</span>)}</div>
          </div>
          {request.collected_at ? (
            <div className="collection-received" data-reveal>
              <PackageCheck />
              <p className="eyebrow">COLLECTION COMPLETE</p>
              <h3>Your gifts have been handed over</h3>
              <p>Your QR was scanned and verified by the collection administrator.</p>
              <small>Collected on {new Date(request.collected_at).toLocaleString()}</small>
            </div>
          ) : request.qrCode && <div className="qr-card" data-reveal><img src={request.qrCode} alt="Approved gift QR code" /><p>Approved gift QR</p></div>}
          <div className="location-section" data-reveal>
            <h3>Where would you like to collect your gifts?</h3>
            <div className="location-options">
              <div className="location-card disabled"><div><MapPin /><span>OPTION 1</span></div><h4>MLA Office, Tiruchengode</h4><p>Near Theppakulam, Tiruchengode.</p><b>LIMIT REACHED</b></div>
              {request.location_status ? (
                <div className="location-card selected-location">
                  <div><MapPin /><span>YOUR SELECTED LOCATION</span></div>
                  <h4>{request.location_name}</h4>
                  <p>Your collection location request is being processed.</p>
                  <b>{request.location_status}</b>
                </div>
              ) : (
                <button className="location-card available" onClick={() => submitLocation('THONDAR_ANI')} disabled={busy}>
                  <div><MapPin /><span>OPTION 2</span></div><h4>Thondar Ani Amaippalar</h4><p>Select for gift collection.</p><b>SELECT LOCATION<ChevronRight /></b>
                </button>
              )}
            </div>
            <p className="location-note">MLA Office collection slots are limited. Select Thondar Ani Amaippalar for gift collection.</p>
            {locationMessage && <p className={request.location_status ? 'success' : 'error'}>{locationMessage}</p>}
            {request.location_status === 'APPROVED' && <div className="contact-details"><h4>Collection contact</h4><p>{request.contact_name}<br />{request.contact_mobile}</p>{request.collected_at ? <small>Collected on {new Date(request.collected_at).toLocaleString()}</small> : <CollectionCountdown expiresAt={request.collection_expires_at} approvedAt={request.approved_at} />}</div>}
          </div>
        </section>
      )}
    </main>
  );
}

function MemberJourney({ request }) {
  const giftApproved = request?.request_status === 'APPROVED';
  const giftRejected = request?.request_status === 'REJECTED';
  const locationApproved = request?.location_status === 'APPROVED';
  const locationPending = request?.location_status === 'PENDING';
  const locationRejected = request?.location_status === 'REJECTED';
  const giftsCollected = Boolean(request?.collected_at);
  const requestSubmitted = Boolean(request);
  const allComplete = giftApproved && locationApproved;
  const actionRequired = giftRejected || locationRejected;
  const activeStep = !requestSubmitted ? 0 : !giftApproved ? 1 : locationApproved ? 3 : 2;
  const journeyState = [
    { title: 'Choose your gifts', detail: requestSubmitted ? 'Your gift request was submitted' : 'Select two gifts from the collection', state: requestSubmitted ? 'complete' : 'active' },
    { title: 'Gift approval', detail: giftRejected ? 'Please contact the administrator' : giftApproved ? 'Your gift request is approved' : requestSubmitted ? 'Waiting for Super Admin review' : 'Starts after you submit your gifts', state: giftRejected ? 'rejected' : giftApproved ? 'complete' : requestSubmitted ? 'active' : 'upcoming' },
    { title: 'Collection details', detail: giftsCollected ? 'Your gifts have been handed over' : locationApproved ? 'Approved - your collection window is active' : locationRejected ? 'Please contact the administrator' : locationPending ? 'Waiting for location approval' : giftApproved ? 'Choose where to collect your gifts' : 'Available after gift approval', state: locationRejected ? 'rejected' : locationApproved ? 'complete' : giftApproved ? 'active' : 'upcoming' }
  ];
  const badgeText = giftsCollected ? 'GIFTS COLLECTED' : allComplete ? 'COLLECTION READY' : actionRequired ? 'ACTION REQUIRED' : activeStep === 0 ? 'CHOOSE YOUR GIFTS' : activeStep === 1 ? 'AWAITING APPROVAL' : locationPending ? 'LOCATION REVIEW' : 'CHOOSE LOCATION';

  return (
    <section className="member-journey" aria-label="Gift request progress" data-reveal>
      <div className="journey-heading"><div><p className="eyebrow">YOUR GIFT JOURNEY</p><h2>Every step, in one place</h2></div><span className={`journey-badge ${actionRequired ? 'needs-action' : allComplete ? 'journey-complete' : ''}`}>{badgeText}</span></div>
      <div className="journey-steps">
        {journeyState.map((step, index) => (
          <div className={`journey-step ${step.state}`} key={step.title} aria-current={index === activeStep && !actionRequired ? 'step' : undefined}>
            <span className="journey-marker">{step.state === 'complete' ? <CheckCircle2 /> : step.state === 'rejected' ? '!' : `0${index + 1}`}</span>
            <div><strong>{step.title}</strong><small>{step.detail}</small></div>
          </div>
        ))}
      </div>
    </section>
  );
}

function CollectionCountdown({ expiresAt, approvedAt }) {
  const expiryTime = expiresAt ? new Date(expiresAt).getTime() : Number.NaN;
  const [remaining, setRemaining] = useState(() => Math.max(0, expiryTime - Date.now()));

  useEffect(() => {
    if (!Number.isFinite(expiryTime)) return undefined;
    const updateRemaining = () => setRemaining(Math.max(0, expiryTime - Date.now()));
    updateRemaining();
    const intervalId = window.setInterval(updateRemaining, 1000);
    return () => window.clearInterval(intervalId);
  }, [expiryTime]);

  if (!Number.isFinite(expiryTime)) return <small>Collection expiry time is unavailable. Please refresh.</small>;
  if (remaining === 0) return <small>Collection time expired.</small>;

  const totalSeconds = Math.floor(remaining / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  return <small>Time remaining: {String(hours).padStart(2, '0')}:{String(minutes).padStart(2, '0')}:{String(seconds).padStart(2, '0')}<br />Valid for three hours from {new Date(approvedAt).toLocaleString()}</small>;
}

function RequestStatus({ request }) {
  const state = request.request_status;
  return (
    <section className={`request-status ${state === 'APPROVED' ? 'approved-status' : ''}`} data-reveal>
      <div className={state === 'APPROVED' ? 'status-icon approved' : 'status-icon'}>{state === 'APPROVED' ? <CheckCircle2 /> : <Clock3 />}</div>
      <p className="eyebrow">GIFT REQUEST</p>
      <h2>{state === 'PENDING' ? 'Your request is being reviewed' : state === 'APPROVED' ? 'Your gift has been approved' : 'Request not approved'}</h2>
      <p>{state === 'PENDING' ? 'Your Christmas gift request has been submitted successfully. Please wait for approval.' : state === 'APPROVED' ? 'Gift approval is complete. Review your confirmation and collection details below.' : 'Please contact the authorised administrator.'}</p>
    </section>
  );
}

function PublicQr() {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const token = window.location.pathname.split('/').pop();
  useEffect(() => {
    api.get(`/qr/${token}`).then(res => setData(res.data)).catch(err => setError(err.response?.data?.error || 'Unable to confirm this QR.'));
  }, [token]);
  if (!data && !error) return <Loading />;
  if (error) return <main className="qr-public"><section className="qr-result error-result"><Clock3 /><h1>Collection status</h1><p>{error}</p></section></main>;
  return (
    <main className="qr-public">
      <Snowfall count={26} />
      <section className="qr-result">
        <TvkLeaderMark className="brand-mark" /><p className="eyebrow">CHRISTMAS GIFTS FOR ALL TVK MEMBERS</p>
        {data.confirmed ? <><h1>YOUR GIFT IS OFFICIALLY CONFIRMED!</h1><p>Your gift has been approved.</p><div className="gift-id"><small>UNIQUE GIFT ID</small><strong>{data.giftId}</strong></div><aside className="qr-collection-instructions" aria-label="Gift collection instructions"><div><ShieldCheck /><strong>How to collect your gifts</strong></div><p>Show this QR code to the collection administrator to collect your gifts. Your gifts will be handed over only after the QR code is scanned and verified.</p></aside><h3>{data.gifts?.join(' & ')}</h3>{data.location && <div className="location-confirmed"><MapPin /><div><strong>{data.location}</strong><p>{data.contactName} · {data.contactMobile}</p></div></div>}<p className="wish">ONCE AGAIN, HAPPY CHRISTMAS AND NEW YEAR, {data.memberName?.toUpperCase()}!</p></> :
          <><h1>Gift approved</h1><p>{data.message}</p></>}
      </section>
    </main>
  );
}

function AdminPortal() {
  const [authed, setAuthed] = useState(false);
  const [tab, setTab] = useState('overview');
  const [stats, setStats] = useState(null);
  const [giftRequests, setGiftRequests] = useState([]);
  const [locationRequests, setLocationRequests] = useState([]);
  const [notifications, setNotifications] = useState([]);
  const [auditLogs, setAuditLogs] = useState([]);
  const [collections, setCollections] = useState([]);
  const [catalogue, setCatalogue] = useState([]);
  const [error, setError] = useState('');

  async function loadData() {
    const [dash, gifts, locations, notificationsRes, auditRes, collectionsRes, catalogueRes] = await Promise.all([
      api.get('/admin/dashboard'), api.get('/admin/gift-requests'), api.get('/admin/location-requests'),
      api.get('/admin/notifications'), api.get('/admin/audit-logs'), api.get('/admin/collections'),
      api.get('/admin/gift-catalogue')
    ]);
    setStats(dash.data.stats); setGiftRequests(gifts.data.requests); setLocationRequests(locations.data.requests); setAuthed(true);
    setNotifications(notificationsRes.data.notifications); setAuditLogs(auditRes.data.logs);
    setCollections(collectionsRes.data.collections); setCatalogue(catalogueRes.data.gifts);
  }
  useEffect(() => { loadData().catch(() => setAuthed(false)); }, []);

  if (!authed) return <AdminLogin onLogin={loadData} />;
  return (
    <main className="admin-layout">
      <Snowfall count={20} />
      <aside className="admin-sidebar">
        <div className="brand"><ShieldCheck /><span>Gift Portal <b>Admin</b></span></div>
        <nav>
          {[
            ['overview','Overview',LayoutDashboard], ['gifts','Gift requests',ClipboardCheck],
            ['locations','Location requests',MapPin], ['scanner','QR collection',ScanLine],
            ['catalogue','Gift catalogue',PackageCheck], ['notifications','Notifications',Bell],
            ['collections','Collections',Gift], ['audit','Audit logs',ShieldCheck]
          ].map(([id, label, Icon]) => <button key={id} className={tab === id ? 'active' : ''} onClick={() => setTab(id)}><Icon />{label}</button>)}
        </nav>
        <button className="admin-logout" onClick={async () => { await api.post('/auth/logout'); setAuthed(false); }}><LogOut />Sign out</button>
      </aside>
      <section className="admin-main">
        <header><div><p className="eyebrow">SUPER ADMIN</p><h1>{tab === 'overview' ? 'Dashboard overview' : tab.charAt(0).toUpperCase() + tab.slice(1)}</h1></div></header>
        {error && <p className="page-error">{error}</p>}
        {tab === 'overview' && <AdminOverview stats={stats} />}
        {tab === 'gifts' && <GiftRequestTable requests={giftRequests} reload={loadData} />}
        {tab === 'locations' && <LocationRequestTable requests={locationRequests} reload={loadData} />}
        {tab === 'scanner' && <QrScanner />}
        {tab === 'catalogue' && <Catalogue gifts={catalogue} />}
        {tab === 'notifications' && <RecordsTable title="Notifications" rows={notifications} columns={[
          ['Title','title'],['Message','message'],['Status','is_read'],['Created','created_at']
        ]} />}
        {tab === 'collections' && <RecordsTable title="Gift collections" rows={collections} columns={[
          ['Member','full_name'],['Membership','membership_id'],['Gift ID','gift_id'],['Location','location_name'],['Collected','collected_at']
        ]} />}
        {tab === 'audit' && <RecordsTable title="Audit logs" rows={auditLogs} columns={[
          ['Action','action'],['Actor','actor_type'],['Entity','entity_type'],['Entity ID','entity_id'],['Time','created_at']
        ]} />}
      </section>
    </main>
  );
}

function AdminLogin({ onLogin }) {
  const [username, setUsername] = useState('superadmin');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  async function submit(e) {
    e.preventDefault(); setError('');
    try { await api.post('/admin/login', { username, password }); await onLogin(); }
    catch (err) { setError(err.response?.data?.error || 'Login failed.'); }
  }
  return <main className="auth-page admin-auth"><section className="auth-card"><div className="brand-mark"><ShieldCheck /></div><p className="eyebrow">PROTECTED ADMINISTRATOR ACCESS</p><h1>Super Admin</h1><form onSubmit={submit}><label>Username</label><input value={username} onChange={e => setUsername(e.target.value)} /><label>Password</label><input type="password" value={password} onChange={e => setPassword(e.target.value)} />{error && <p className="error">{error}</p>}<button className="primary" disabled={password.length < 8}>Sign in securely</button></form></section></main>;
}

function AdminOverview({ stats }) {
  const cards = [
    ['Eligible members', stats?.eligibleMembers, UserRound], ['Total requests', stats?.totalRequests, Gift],
    ['Pending approvals', stats?.pendingApprovals, Clock3], ['Approved requests', stats?.approvedRequests, CheckCircle2],
    ['Pending locations', stats?.pendingLocations, MapPin], ['Approved locations', stats?.approvedLocations, MapPin],
    ['Expired claims', stats?.expiredClaims, Clock3], ['Gifts collected', stats?.collectedGifts, PackageCheck]
  ];
  return <div className="stats-grid">{cards.map(([label, value, Icon]) => <article key={label}><Icon /><div><strong>{value ?? 0}</strong><span>{label}</span></div></article>)}</div>;
}

function GiftRequestTable({ requests, reload }) {
  const [query, setQuery] = useState('');
  const filtered = requests.filter(r =>
    [r.full_name,r.membership_id,r.masked_mobile,r.voting_location_name,r.gift_id,r.request_status]
      .some(value => String(value || '').toLowerCase().includes(query.toLowerCase()))
  );
  async function action(id, approved) {
    await api.patch(`/admin/gift-requests/${id}/${approved ? 'approve' : 'reject'}`, approved ? {} : { reason: 'Not approved by administrator.' });
    await reload();
  }
  return <><div className="manual-verify"><label>Search gift requests</label><input value={query} onChange={e => setQuery(e.target.value)} placeholder="Name, membership, Gift ID or status" /></div><div className="table-wrap"><table><thead><tr><th>Member</th><th>Membership</th><th>Gifts</th><th>Status</th><th>Actions</th></tr></thead><tbody>{filtered.map(r => <tr key={r.id}><td><strong>{r.full_name}</strong><small>{r.masked_mobile} · Voting location: {r.voting_location_name || 'Not added'}</small></td><td>{r.membership_id}<small>{r.gift_id || r.id.slice(0, 8)}</small></td><td>{r.items?.map(i => i.name).join(', ')}</td><td><span className={`status ${r.request_status.toLowerCase()}`}>{r.request_status}</span></td><td>{r.request_status === 'PENDING' && <div className="table-actions"><button onClick={() => action(r.id, true)}>Accept</button><button className="danger" onClick={() => action(r.id, false)}>Reject</button></div>}</td></tr>)}</tbody></table>{!filtered.length && <p className="empty">No gift requests found.</p>}</div></>;
}

function LocationRequestTable({ requests, reload }) {
  const [selected, setSelected] = useState(null);
  const [contactName, setContactName] = useState('');
  const [contactMobile, setContactMobile] = useState('');
  async function approve(e) {
    e.preventDefault();
    await api.patch(`/admin/location-requests/${selected.id}/approve`, { contactName, contactMobile });
    setSelected(null); setContactName(''); setContactMobile(''); await reload();
  }
  async function reject(id) {
    await api.patch(`/admin/location-requests/${id}/reject`, { reason: 'Not approved by administrator.' }); await reload();
  }
  return <>
    <div className="table-wrap"><table><thead><tr><th>Member</th><th>Gift ID</th><th>Location</th><th>Status</th><th>Actions</th></tr></thead><tbody>{requests.map(r => <tr key={r.id}><td><strong>{r.full_name}</strong><small>{r.masked_mobile}</small></td><td>{r.gift_id}</td><td>{r.location_name}<small>{r.items?.map(i => i.name).join(', ')}</small></td><td><span className={`status ${r.status.toLowerCase()}`}>{r.status}</span></td><td>{r.status === 'PENDING' && <div className="table-actions"><button onClick={() => setSelected(r)}>Accept</button><button className="danger" onClick={() => reject(r.id)}>Reject</button></div>}</td></tr>)}</tbody></table>{!requests.length && <p className="empty">No location requests found.</p>}</div>
    {selected && <div className="modal"><form className="modal-card" onSubmit={approve}><h3>Approve collection</h3><label>Collection contact name</label><input value={contactName} onChange={e => setContactName(e.target.value)} required /><label>Collection contact mobile</label><input value={contactMobile} onChange={e => setContactMobile(e.target.value.replace(/\D/g, '').slice(0, 10))} required /><div className="modal-actions"><button type="button" onClick={() => setSelected(null)}>Cancel</button><button className="primary" disabled={contactName.length < 2 || contactMobile.length !== 10}>Save & Approve</button></div></form></div>}
  </>;
}

function QrScanner() {
  const [details, setDetails] = useState(null);
  const [token, setToken] = useState('');
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  useEffect(() => {
    const scanner = new Html5QrcodeScanner('qr-reader', { fps: 8, qrbox: 240 }, false);
    scanner.render(async text => {
      const scannedToken = text.includes('/qr/') ? text.split('/qr/').pop() : text;
      setToken(scannedToken);
      await verify(scannedToken);
      scanner.clear().catch(() => {});
    });
    return () => scanner.clear().catch(() => {});
  }, []);

  async function verify(value = token) {
    setError(''); setSuccess('');
    try { const { data } = await api.post('/admin/qr/verify', { token: value }); setDetails(data); }
    catch (err) { setDetails(null); setError(err.response?.data?.error || 'Unable to verify QR.'); }
  }
  async function confirm() {
    try { await api.post('/admin/collections/confirm', { token }); setDetails(null); setSuccess('Gift collection confirmed.'); }
    catch (err) { setError(err.response?.data?.error || 'Unable to confirm collection.'); }
  }
  return <div className="scanner-layout"><div><div id="qr-reader" /><div className="manual-verify"><label>QR token / URL</label><input value={token} onChange={e => setToken(e.target.value)} /><button onClick={() => verify()}>Verify QR</button></div></div><div className="scan-result">{success && <p className="success">{success}</p>}{error && <p className="error">{error}</p>}{details && <><p className="eyebrow">VERIFIED MEMBER</p><h2>{details.memberName}</h2><div className="gift-id"><small>GIFT ID</small><strong>{details.giftId}</strong></div><p><strong>Gifts:</strong> {details.gifts?.join(', ')}</p><p><strong>Location:</strong> {details.location}</p><p><strong>Contact:</strong> {details.contactName} · {details.contactMobile}</p><p><strong>Expires:</strong> {new Date(details.expiresAt).toLocaleString()}</p><button className="confirm-button" onClick={confirm}>Confirm gift collection</button></>}</div></div>;
}

function Catalogue({ gifts }) {
  const emoji = { 'Sweet Box':'🍬','Christmas Cake':'🍰','Dry Fruits Box':'🥜','Vesti & Shirt':'👔','Chocolate Hamper':'🍫','Grocery Hamper':'🧺' };
  return <div className="catalogue-grid">{gifts.map(gift => <article key={gift.id}><span>{emoji[gift.name] || '🎁'}</span><h3>{gift.name}</h3><p>{gift.description}</p><b>{gift.is_active ? 'ACTIVE' : 'INACTIVE'}</b></article>)}</div>;
}

function RecordsTable({ title, rows, columns }) {
  const [query, setQuery] = useState('');
  const filtered = rows.filter(row => columns.some(([, key]) => String(row[key] ?? '').toLowerCase().includes(query.toLowerCase())));
  return <><div className="manual-verify"><label>Search {title.toLowerCase()}</label><input value={query} onChange={e => setQuery(e.target.value)} /></div><div className="table-wrap"><table><thead><tr>{columns.map(([label]) => <th key={label}>{label}</th>)}</tr></thead><tbody>{filtered.map((row, index) => <tr key={row.id || index}>{columns.map(([label, key]) => <td key={label}>{key === 'created_at' || key === 'collected_at' ? (row[key] ? new Date(row[key]).toLocaleString() : '-') : String(row[key] ?? '-')}</td>)}</tr>)}</tbody></table>{!filtered.length && <p className="empty">No records found.</p>}</div></>;
}

export default function App() {
  return <BrowserRouter><AppShell /></BrowserRouter>;
}
