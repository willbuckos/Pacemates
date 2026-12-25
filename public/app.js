/* PaceMates front end — plain JS, no build step. */
'use strict';

// ---------- small utilities ----------
const $ = (s, r = document) => r.querySelector(s);
const app = $('#app');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private mode */ } },
};
const KM_PER_MI = 1.609344;
const EARLY_START_MS = 10 * 60e3, LIVE_WINDOW_MS = 4 * 3600e3; // keep in sync with server.js
let unit = store.get('pm:unit', 'km');
let onUnitChange = null;

const unitLabel = () => (unit === 'mi' ? 'mi' : 'km');
const toUnit = km => (unit === 'mi' ? km / KM_PER_MI : km);
const fromUnit = v => (unit === 'mi' ? v * KM_PER_MI : v);
const fmtDist = (km, dp = 2) => `${toUnit(km).toFixed(dp)} ${unitLabel()}`;
function fmtDur(ms) {
  const s = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), sec = s % 60;
  return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(sec).padStart(2, '0');
}
function fmtPace(ms, km) {
  if (km < 0.02 || ms <= 0) return '–';
  const secPerUnit = (ms / 1000) / toUnit(km);
  if (secPerUnit > 3600) return '–';
  return `${Math.floor(secPerUnit / 60)}:${String(Math.round(secPerUnit % 60)).padStart(2, '0')} /${unitLabel()}`;
}
function fmtWhen(iso) {
  return new Date(iso).toLocaleString(undefined, { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZoneName: 'short' });
}
function fmtCountdown(ms) {
  if (ms <= 0) return 'now';
  const d = Math.floor(ms / 86400e3);
  if (d >= 1) return `${d}d ${Math.floor(ms % 86400e3 / 3600e3)}h`;
  return fmtDur(ms);
}
function statusOf(ev, now = Date.now()) {
  if (ev.endedAt) return "ended";  // the last person still moving finished or ended their walk
  const start = Date.parse(ev.startsAt);
  if (now < start - EARLY_START_MS) return "upcoming";
  if (now < start) return "soon";          // last 10 min: can still join, can start early
  if (now < start + LIVE_WINDOW_MS) return "live"; // joining is closed once live
  return 'ended';
}
const actIcon = () => ''; // activities are shown as text tags now, not emoji
// small "Sample" label for demo members and events (removable sample data)
const sampleTag = x => (x && x.sample ? '<span class="sampletag" title="Sample member (demo data)">Sample</span>' : '');
const ordinal = n => n + (n % 100 >= 11 && n % 100 <= 13 ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' }[n % 10] || 'th'));

// simple line icons (24×24, drawn with the current text colour), used instead of emoji
const ICONS = {
  route: '<circle cx="6" cy="18" r="2.2"/><circle cx="18" cy="6" r="2.2"/><path d="M8.2 18H15a3 3 0 0 0 0-6H9a3 3 0 0 1 0-6h6.8"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.2 2"/>',
  users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0"/><path d="M16 4.6a3.5 3.5 0 0 1 0 6.8M21.5 20a6.5 6.5 0 0 0-4-6"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
  pin: '<path d="M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/>',
  locate: '<circle cx="12" cy="12" r="7"/><circle cx="12" cy="12" r="2.5"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/>',
  calendar: '<rect x="3" y="4.5" width="18" height="16" rx="2.5"/><path d="M3 9.5h18M8 2.5v4M16 2.5v4"/>',
  compass: '<circle cx="12" cy="12" r="9"/><path d="M15.5 8.5l-2 5-5 2 2-5z"/>',
  map: '<path d="M9 4L3 6.5V20l6-2.5 6 2.5 6-2.5V4l-6 2.5z"/><path d="M9 4v13.5M15 6.5V20"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  play: '<path d="M7 4.5v15l12-7.5z" fill="currentColor"/>',
  pause: '<path d="M8 5v14M16 5v14"/>',
  stop: '<rect x="6" y="6" width="12" height="12" rx="2" fill="currentColor"/>',
  mic: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/>',
  volume: '<path d="M4 9v6h4l5 4V5L8 9z"/><path d="M16.5 9a4 4 0 0 1 0 6M19.5 6a8 8 0 0 1 0 12"/>',
  mute: '<path d="M4 9v6h4l5 4V5L8 9z"/><path d="M17 9.5l5 5M22 9.5l-5 5"/>',
  lock: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/>',
  mail: '<rect x="3" y="5" width="18" height="14" rx="2.5"/><path d="M4 7l8 6 8-6"/>',
  flame: '<path d="M12 3c1 3.5 5 5.5 5 10a5 5 0 0 1-10 0c0-2.2 1-3.6 2-4.6.2 1.6 1 2.6 2 3.1C11 9 11 6 12 3z"/>',
  bolt: '<path d="M13 2L4 14h7l-1 8 9-12h-7z"/>',
  flag: '<path d="M5 21V4M5 4h11l-2 4 2 4H5"/>',
  heart: '<path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z"/>',
  target: '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="4"/><circle cx="12" cy="12" r=".6" fill="currentColor"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7"/>',
  leave: '<path d="M14 4h4a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-4"/><path d="M10 8l-4 4 4 4M6 12h10"/>',
  whatsapp: '<path d="M4 20l1.3-4A8 8 0 1 1 8.4 19z"/><path d="M9 9.5c.3 2.4 2.1 4.3 4.6 4.8l1-1.2 1.9.8-.3 1.6c-3.7.2-7.4-3.3-7.3-7.1l1.6-.3.8 1.9z" fill="currentColor" stroke="none"/>',
  chat: '<path d="M4 5h16v11H9l-5 4z"/>',
  link: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>',
  share: '<path d="M12 3v12M7 8l5-5 5 5"/><path d="M5 13v6h14v-6"/>',
  send: '<path d="M21 3L10 14"/><path d="M21 3l-7 18-4-7-7-4z"/>',
  landmark: '<path d="M3 21h18M5 21V10M19 21V10M9.5 21V10M14.5 21V10"/><path d="M2 10l10-6 10 6z"/>',
  mountain: '<path d="M2 20l7-12 4 6 3-4 6 10z"/><circle cx="17" cy="6" r="2"/>',
  bag: '<path d="M5 8h14l-1 13H6z"/><path d="M9 8V6a3 3 0 0 1 6 0v2"/>',
  leaf: '<path d="M5 19c0-8 6-14 15-14 0 9-6 15-14 15"/><path d="M5 19l8-8"/>',
  tree: '<path d="M12 22v-6"/><path d="M12 2l6 9h-3l4 5H5l4-5H6z"/>',
  waves: '<path d="M2 9c2-2 4-2 6 0s4 2 6 0 4-2 6 0"/><path d="M2 15c2-2 4-2 6 0s4 2 6 0 4-2 6 0"/>',
  phone: '<path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2"/>',
  phoneoff: '<path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2"/><path d="M3 3l18 18"/>',
  micoff: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3M3 3l18 18"/>',
  gift: '<rect x="3.5" y="8" width="17" height="4" rx="1"/><path d="M5 12v8h14v-8M12 8v12M12 8c-1.5-3.5-6-4-6-1.5S9 8 12 8zM12 8c1.5-3.5 6-4 6-1.5S15 8 12 8z"/>',
  coffee: '<path d="M4 9h12v5a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5z"/><path d="M16 10h1.5a2.5 2.5 0 0 1 0 5H16M8 3v2.5M12 3v2.5"/>',
  trash: '<path d="M4 7h16M10 11v6M14 11v6M5.5 7l1 12a2 2 0 0 0 2 1.8h7a2 2 0 0 0 2-1.8l1-12M9 7V4.5h6V7"/>',
  globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/>',
  meet: '<circle cx="8" cy="7.5" r="3"/><circle cx="16.5" cy="8.5" r="2.5"/><path d="M2.5 20c.5-3.6 2.8-5.5 5.5-5.5s5 1.9 5.5 5.5M14 14.6c.8-.4 1.6-.6 2.5-.6 2.4 0 4.3 1.7 4.8 5"/>',
  trophy: '<path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0z"/><path d="M7 6H4a3 3 0 0 0 3 4M17 6h3a3 3 0 0 1-3 4"/>',
};
// Online vs In person: the same little label everywhere, so it's always obvious which one you're looking at
const modePill = (mode, extra = '') => mode === 'irl'
  ? `<span class="modepill irl"><svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS.meet}</svg>In person${extra}</span>`
  : `<span class="modepill online"><svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS.globe}</svg>Online${extra}</span>`;
// the top of Events: pick Online or In person (remembered for next time)
const modeSwitch = mode => `<div class="modeswitch" role="tablist" aria-label="Online or in person">
  <a class="ms-opt irl ${mode === 'irl' ? 'on' : ''}" href="#/nearby" data-mode="irl" role="tab" aria-selected="${mode === 'irl'}">
    <svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS.meet}</svg>
    <b>In person</b><span>Meet up near you</span></a>
  <a class="ms-opt online ${mode === 'online' ? 'on' : ''}" href="#/" data-mode="online" role="tab" aria-selected="${mode === 'online'}">
    <svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS.globe}</svg>
    <b>Online</b><span>Together from anywhere</span></a></div>`;
document.addEventListener('click', e => {
  const o = e.target.closest('.ms-opt'); if (!o) return;
  store.set('pm:evMode', o.dataset.mode);
  // same address as now (e.g. "#/" showing In person): the browser won't navigate, so redraw ourselves
  if ((location.hash || '#/') === o.getAttribute('href')) { e.preventDefault(); route(); }
});
const ic = name => `<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name] || ''}</svg>`;
const LEVELS = {  // keep keys in sync with server.js
  walk: {
    gentle: { icon: '🌿', label: 'Gentle', hint: 'Easy stroll, chatting pace' },
    normal: { icon: '👟', label: 'Normal pace', hint: 'Steady, comfortable walk' },
    fast: { icon: '⚡', label: 'Fast', hint: 'Brisk power walk' },
  },
  run: {
    beginner: { icon: '🌱', label: 'Beginner', hint: 'New to running, walk breaks welcome' },
    intermediate: { icon: '🏃', label: 'Intermediate', hint: 'Comfortable running the distance' },
    competitive: { icon: '🏆', label: 'Competitive runner', hint: 'Pushing for a fast time' },
  },
};
const levelTag = e => { const l = LEVELS[e.activity]?.[e.level]; return `<span class="lvl">${e.activity === 'run' ? 'Run' : 'Walk'}${l ? ' · ' + l.label : e.official ? ' · All levels' : ''}</span>`; };
// how full an event is: "2 of 4 · 2 spots left", or a plain count for big official events
const spotsLeft = (e, count) => (e.maxPeople || 4) - count;
const isSolo = e => !e.official && e.maxPeople === 1;
// one tap: start an open-ended solo walk/run right now (friends can still watch, cheer and join the call)
async function trackNow(btn) {
  if (!currentUser) { location.hash = '#/signin?next=/'; return; }
  const was = btn?.innerHTML;
  const label = btn?.querySelector('b');
  if (btn) { btn.disabled = true; if (label) label.textContent = 'Starting…'; else btn.innerHTML = 'Starting…'; }
  try {
    const r = await api('/events', { quick: true, hour: new Date().getHours() });
    location.hash = '#/e/' + r.event.id;
    if (r.resumed) toast('Picking up where you left off', 'info');
  } catch (e) { toast(e.message, 'info'); if (btn) { btn.disabled = false; btn.innerHTML = was; } }
}
document.addEventListener('click', e => { const b = e.target.closest('#trackNow'); if (b) trackNow(b); });
const peopleText = (e, count) => e.official ? `${count.toLocaleString()} joined` : isSolo(e) ? 'Solo' : `${count} of ${e.maxPeople || 4}`;
const spotsTag = (e, count) => { if (e.official) return ''; if (isSolo(e)) return '<span class="spots solo">Solo · watch &amp; cheer</span>'; const n = spotsLeft(e, count); return n <= 0 ? '<span class="spots full">Full</span>' : `<span class="spots ${n === 1 ? 'few' : ''}">${n} spot${n === 1 ? '' : 's'} left</span>`; };

// Network hiccups (server restarting, tunnel reconnecting, patchy mobile signal) are normal,
// so reads are retried quietly before giving up.
const OFFLINE_MSG = "Can't reach PaceMates right now. Check your connection, we'll keep trying.";
async function api(path, body, { retries = body ? 0 : 3 } = {}) {
  const opts = body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : { cache: 'no-store' };
  for (let attempt = 0; ; attempt++) {
    let r;
    try { r = await fetch('/api' + path, opts); }
    catch {
      if (attempt < retries) { await new Promise(res => setTimeout(res, 700 * (attempt + 1))); continue; }
      const err = new Error(OFFLINE_MSG); err.offline = true; throw err;
    }
    // 502/503/504 come from the tunnel while the server is restarting: retry those reads too
    if (r.status >= 502 && r.status <= 504 && attempt < retries) { await new Promise(res => setTimeout(res, 700 * (attempt + 1))); continue; }
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { const err = new Error(j.error || (r.status >= 500 ? OFFLINE_MSG : 'Something went wrong')); err.offline = r.status >= 500; throw err; }
    return j;
  }
}

function toast(msg, kind = '') {
  const el = document.createElement('div');
  el.className = 'toast ' + kind;
  el.textContent = msg;
  $('#toasts').appendChild(el);
  setTimeout(() => el.remove(), kind === 'info' ? 3500 : 5000);
}
function speak(text) {
  if (!store.get('pm:voice', true) || !('speechSynthesis' in window)) return;
  try { const u = new SpeechSynthesisUtterance(text); u.rate = 1.05; speechSynthesis.speak(u); } catch { /* ignore */ }
}
const buzz = p => { try { navigator.vibrate?.(p); } catch { /* ignore */ } };

// ---------- unit toggle ----------
const unitBtn = $('#unitToggle');
unitBtn.textContent = unitLabel();
unitBtn.onclick = () => {
  unit = unit === 'km' ? 'mi' : 'km';
  store.set('pm:unit', unit);
  unitBtn.textContent = unitLabel();
  onUnitChange?.();
};

// ---------- account ----------
let currentUser = null;   // { id, name, location, email } when signed in
let devTools = false;     // simulator, only when the server runs in dev mode
function renderTopbar() {
  const a = $('#acctLink');
  a.querySelector("b").textContent = currentUser ? "Profile" : "Sign in";
  pmPicker.sync();
}
function needSignIn(what, next) {
  app.innerHTML = `
    <div class="card" style="margin-top:20px;text-align:center">
      <h2 style="margin-top:0">Sign in to ${esc(what)}</h2>
      <p class="muted">Your name and location come from your account, so you never have to type them again.</p>
      <div class="seg" style="justify-content:center">
        <a class="btn" href="#/signin?next=${encodeURIComponent(next)}">Sign in</a>
        <a class="btn secondary" href="#/signup?next=${encodeURIComponent(next)}">Create account</a>
      </div>
    </div>`;
}
// best guess at a city from the device timezone, e.g. "Europe/London" → "London"
function guessCity() {
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || '';
    const city = tz.split('/').pop().replace(/_/g, ' ');
    return /^[A-Za-z .'-]+$/.test(city) && tz.includes('/') ? city : '';
  } catch { return ''; }
}

// ---------- router ----------
let cleanup = null;
function route() {
  cleanup?.(); cleanup = null; onUnitChange = null;
  window.scrollTo(0, 0);
  const [h, query] = (location.hash.slice(1) || "/").split("?");
  const tab = h.startsWith("/explore") || h === "/partner" ? "explore" : h.startsWith("/nearby") || h.startsWith("/m/") ? "events" : h.startsWith("/social") || h.startsWith("/squads") || h.startsWith("/s/") || h.startsWith("/j/") || h.startsWith("/p/") ? "social" : h.startsWith("/journeys") ? "profile" : /^\/(leaderboard|compete|people|u\/|c\/)/.test(h) ? "compete" : h.startsWith("/messages") ? "profile" : ["/account", "/account/stats", "/account/people", "/account/about", "/account/edit", "/account/help", "/account/safety", "/account/settings", "/account/admin", "/signin", "/signup", "/forgot", "/reset", "/problems", "/inbox", "/support", "/privacy", "/terms", "/guidelines", "/account/delete", "/blocked", "/reports"].includes(h) ? "profile" : "events";
  document.querySelectorAll(".tabbar [data-tab]").forEach(a => a.classList.toggle("on", a.dataset.tab === tab));
  const next = new URLSearchParams(query || '').get('next') || '/';
  const m = h.match(/^\/e\/([\w-]+)/);
  if (m) return viewEvent(m[1]);
  if (h === '/new') return viewNew(new URLSearchParams(query || '').get('squad'));
  if (h === '/signin') return viewAuth('signin', next);
  if (h === '/forgot') return viewForgot();
  if (h === '/problems') return viewProblems();
  if (h === '/reset') return viewReset(new URLSearchParams(query || '').get('t') || '');
  if (h === '/signup') return viewAuth('signup', next);
  if (h === "/account") return viewAccount();
  { const ap = h.match(/^\/account\/(stats|people|about|edit|help|safety|settings|admin)$/); if (ap) return viewAccount(ap[1]); }
  if (h === "/inbox") return viewInbox();
  if (h === "/compete") return viewCompete();
  if (h === "/people") return viewPeople();
  if (h === "/messages") return viewMessages();
  { const m2 = h.match(/^\/(u|c|messages)\/([\w-]+)$/); if (m2) return m2[1] === "u" ? viewUser(m2[2]) : m2[1] === "c" ? viewChallenge(m2[2]) : viewThread(m2[2]); }
  if (h === "/explore") return viewExplore();
  if (h === "/nearby") return viewNearby();
  if (h === "/partners") return viewPartnerAdmin();
  if (h === "/partner") return viewBecomePartner();
  if (h === "/nearby/new") return viewNewMeetup(new URLSearchParams(query || '').get('squad'));
  { const mm = h.match(/^\/m\/([\w-]+)$/); if (mm) return viewMeetup(mm[1]); }
  if (h === "/privacy") return viewPrivacy();
  if (h === "/terms") return viewTerms();
  if (h === "/guidelines") return viewGuidelines();
  if (h === "/support") return viewSupport();
  if (h === "/account/delete") return viewDeleteAccount();
  if (h === "/blocked") return viewBlocked();
  if (h === "/reports") return viewReports();
  if (h === "/welcome") { const n = next.startsWith("/") && !next.startsWith("//") ? next : "/"; return viewWelcome(n); }
  if (h === "/social") return viewSocial();
  if (h === "/squads") return viewSquads();
  if (h === "/squads/new") return viewSquadForm();
  { const sm = h.match(/^\/s\/([\w-]+)(\/edit)?$/); if (sm) return sm[2] ? viewSquadForm(sm[1]) : viewSquad(sm[1]); }
  { const pp = h.match(/^\/p\/([\w-]+)$/); if (pp) return viewPost(pp[1], new URLSearchParams(query || "").has("c")); }
  { const jp = h.match(/^\/j\/([\w-]+)\/([\w-]+)$/); if (jp) return viewJourneyPage(jp[1], jp[2]); }
  const jm = h.match(/^\/journeys(?:\/([\w-]+))?$/);
  if (jm) return jm[1] ? viewJourneyPage("me", jm[1]) : viewJourneys();
  if (h === '/leaderboard') return viewLeaderboard();
  if (h === '/' && store.get('pm:evMode', 'irl') === 'irl') return viewNearby(); // In person is the default; Online if that's what they picked last
  return viewList();
}
window.addEventListener('hashchange', route);
(async () => {
  try { currentUser = (await api('/auth/me')).user; }
  catch {
    // offline at startup: show the page now, and quietly pick up the sign-in once we're back
    const retry = async () => {
      try { currentUser = (await api('/auth/me')).user; renderTopbar(); if (currentUser) route(); }
      catch { setTimeout(retry, 4000); }
    };
    setTimeout(retry, 4000);
  }
  try { const cfg = await api('/config'); devTools = !!cfg.devTools; window.pmIce = cfg.iceServers; pmPicker.setSite(cfg.theme); loadedBuild = cfg.build; window.pmGoogleId = cfg.googleClientId || null; } catch { /* ignore */ }
  // wait until every script on the page has loaded (Social, Explore…) before drawing the first page
  if (document.readyState === "loading") await new Promise(r => document.addEventListener("DOMContentLoaded", r, { once: true }));
  renderTopbar();
  route();
  // get Explore ready in the background, so its routes and photos show instantly when opened
  setTimeout(() => { if (typeof prefetchExplore === "function" && !location.hash.startsWith("#/e/")) prefetchExplore(); }, 2500);
})();

// installable app: a small service worker (offline page only; pages always load fresh)
if ('serviceWorker' in navigator && location.protocol === 'https:') window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}));

// =====================================================================
// SIGN IN / SIGN UP / ACCOUNT
// =====================================================================
// "Continue with Google" (Google's own button). Only shown once a Google client ID is set on the server.
let gsiLoading = null;
function loadGsi() {
  if (window.google?.accounts?.id) return Promise.resolve();
  return gsiLoading ||= new Promise((ok, fail) => {
    const sc = document.createElement('script');
    sc.src = 'https://accounts.google.com/gsi/client'; sc.async = true;
    sc.onload = ok; sc.onerror = () => { gsiLoading = null; fail(); };
    document.head.appendChild(sc);
  });
}
async function mountGoogle(safeNext, isUp) {
  if (!window.pmGoogleId) return;
  try { await loadGsi(); } catch { return; }
  const wrap = $('#gWrap'), slot = $('#gBtn');
  if (!wrap || !slot) return; // left the page meanwhile
  google.accounts.id.initialize({
    client_id: window.pmGoogleId,
    callback: async ({ credential }) => {
      $('#gErr').textContent = '';
      try {
        const r = await api('/auth/google', { credential, agree: true, location: guessCity() });
        currentUser = r.user;
        renderTopbar();
        toast(r.created ? `Welcome to PaceMates, ${currentUser.name}!` : `Welcome back, ${currentUser.name}!`, 'info');
        location.hash = r.created ? '#/welcome?next=' + encodeURIComponent(safeNext) : '#' + safeNext;
      } catch (err) { $('#gErr').textContent = err.message; }
    },
  });
  const t = document.documentElement.dataset.theme, dark = !t || t === 'midnight';
  wrap.hidden = false; // show first, so the button can size itself to the card
  google.accounts.id.renderButton(slot, { type: 'standard', theme: dark ? 'filled_black' : 'outline', size: 'large', shape: 'pill',
    text: isUp ? 'signup_with' : 'continue_with', logo_alignment: 'center', width: Math.min(360, slot.clientWidth || 320) });
}

// site owner: problems people hit (errors on phones and on the server)
function viewProblems() {
  if (!currentUser?.isAdmin) { app.innerHTML = '<div class="empty">Only the site owner can see this.</div>'; return; }
  const load = async () => {
    let d; try { d = await api('/admin/problems'); } catch (e) { app.innerHTML = `<p class="error">${esc(e.message)}</p>`; return; }
    app.innerHTML = `<div class="authwrap profile">
      <p class="backrow"><a class="backbtn" href="#/account"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg><span>Profile</span></a></p>
      <h1 style="margin:0 0 6px">Problems</h1>
      <p class="muted" style="margin:0 0 14px">Errors people's phones reported and anything that failed on the server, newest first.</p>
      ${d.problems.length ? `<button class="btn secondary sm" id="pbClear" style="margin-bottom:12px">Clear the list</button>` + d.problems.map(p => `
        <div class="card pbcard"><div class="pb-top"><span class="pc-tag ${p.where === 'server' ? 'hl' : ''}">${p.where === 'server' ? 'Server' : 'Phone'}</span><span class="muted small">${esc(new Date(p.at).toLocaleString())}</span></div>
          <b>${esc(p.msg || '')}</b>
          ${p.page ? `<span class="muted small">Page: ${esc(p.page)}</span>` : ''}${p.user ? `<span class="muted small">Who: ${esc(p.user)}</span>` : ''}
          ${p.device ? `<span class="muted small pb-dev">${esc(p.device)}</span>` : ''}${p.detail ? `<code class="pb-detail">${esc(p.detail)}</code>` : ''}</div>`).join('')
        : `<div class="card xbusy">${ic('check')}<b>No problems reported</b><span class="muted small">When something goes wrong for someone, it shows up here.</span></div>`}
    </div>`;
    $('#pbClear')?.addEventListener('click', async () => { await api('/admin/problems', {}); load(); });
  };
  load();
}

// forgot password: ask for a reset link by email
function viewForgot() {
  app.innerHTML = `
    <div class="authwrap">
      <p class="backrow"><a class="backbtn" href="#/signin"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg><span>Sign in</span></a></p>
      <h1>Forgot your password?</h1>
      <p class="muted">Enter the email you signed up with and we'll send you a link to choose a new one.</p>
      <form class="card" id="fgForm" novalidate>
        <div class="row"><label for="fgEmail">Email</label><input id="fgEmail" type="email" maxlength="120" autocomplete="email" required></div>
        <p class="error" id="fgErr"></p>
        <button class="btn big" type="submit">Send reset link</button>
      </form>
    </div>`;
  $('#fgForm').onsubmit = async e => {
    e.preventDefault();
    const email = $('#fgEmail').value.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return ($('#fgErr').textContent = 'Enter a valid email address.');
    const btn = e.target.querySelector('[type=submit]'); btn.disabled = true;
    try {
      await api('/auth/forgot', { email });
      $('#fgForm').outerHTML = `<div class="card xbusy">${ic('mail')}<b>Check your email</b><span class="muted small">If there's a PaceMates account for ${esc(email)}, we've sent a link to reset your password. It works for 1 hour. Don't forget to check your spam folder.</span><a class="btn secondary" href="#/signin">Back to sign in</a></div>`;
    } catch (err) { $('#fgErr').textContent = err.message; btn.disabled = false; }
  };
}
// reset password: choose a new one from the emailed link
function viewReset(token) {
  app.innerHTML = `
    <div class="authwrap">
      <h1>Choose a new password</h1>
      <form class="card" id="rsForm" novalidate>
        <div class="row"><label for="rsPw">New password</label><input id="rsPw" type="password" minlength="8" autocomplete="new-password" required>
          <div class="muted small" style="margin-top:4px">At least 8 characters.</div></div>
        <div class="row"><label for="rsPw2">Type it again</label><input id="rsPw2" type="password" minlength="8" autocomplete="new-password" required></div>
        <p class="error" id="rsErr"></p>
        <button class="btn big" type="submit">Save new password</button>
      </form>
    </div>`;
  $('#rsForm').onsubmit = async e => {
    e.preventDefault();
    const pw = $('#rsPw').value, pw2 = $('#rsPw2').value;
    if (pw.length < 8) return ($('#rsErr').textContent = 'Password must be at least 8 characters.');
    if (pw !== pw2) return ($('#rsErr').textContent = "Those passwords don't match.");
    const btn = e.target.querySelector('[type=submit]'); btn.disabled = true;
    try {
      currentUser = (await api('/auth/reset', { token, password: pw })).user;
      renderTopbar(); toast('Password changed. You\'re signed in.', 'info');
      location.hash = '#/';
    } catch (err) { $('#rsErr').textContent = err.message; btn.disabled = false; }
  };
}

function viewAuth(mode, next) {
  const safeNext = next.startsWith('/') && !next.startsWith('//') ? next : '/';
  if (currentUser) { location.hash = '#' + safeNext; return; }
  const isUp = mode === 'signup';
  const q = `?next=${encodeURIComponent(safeNext)}`;
  app.innerHTML = `
    <div class="authwrap">
      <h1>${isUp ? 'Create your account' : 'Welcome back'}</h1>
      <p class="muted">${isUp ? 'Set your name and location once. They\'re filled in for you every time you host or join.' : 'Sign in to host, join and cheer.'}</p>
      <div class="gcard" id="gWrap" hidden>
        <div id="gBtn" class="gbtn"></div>
        <p class="muted small" style="margin:10px 0 0;text-align:center">${isUp ? 'By continuing with Google you confirm you\'re 18 or older and agree to the' : 'New here? Continuing with Google creates your account, and you confirm you\'re 18 or older and agree to the'} <a href="#/terms" target="_blank">Terms</a>, <a href="#/guidelines" target="_blank">Guidelines</a> and <a href="#/privacy" target="_blank">Privacy Policy</a>.</p>
        <p class="error" id="gErr"></p>
        <div class="ordivider"><span>or use your email</span></div>
      </div>
      <form class="card" id="authForm" novalidate>
        ${isUp ? `
        <div class="row"><label for="aName">Your name</label><input id="aName" maxlength="40" autocomplete="name" required></div>
        <div class="row"><label for="aLoc">City / country</label><input id="aLoc" maxlength="60" placeholder="e.g. Lisbon, Portugal" value="${esc(guessCity())}" required>
          <div class="muted small" style="margin-top:4px">Shown next to your name so people know where you're moving from.</div></div>` : ''}
        <div class="row"><label for="aEmail">Email</label><input id="aEmail" type="email" maxlength="120" autocomplete="email" required></div>
        <div class="row"><label for="aPw">Password</label><input id="aPw" type="password" minlength="8" autocomplete="${isUp ? 'new-password' : 'current-password'}" required>
          ${isUp ? '<div class="muted small" style="margin-top:4px">At least 8 characters.</div>' : '<a class="forgotlink" href="#/forgot">Forgot your password?</a>'}</div>
        <p class="error" id="aErr"></p>
        ${isUp ? `<label class="agree"><input type="checkbox" id="aAgree"><span>I'm 18 or older and agree to the <a href="#/terms" target="_blank">Terms of Use</a>, <a href="#/guidelines" target="_blank">Community Guidelines</a> and <a href="#/privacy" target="_blank">Privacy Policy</a>.</span></label>` : ''}
        <button class="btn big" type="submit">${isUp ? 'Create account' : 'Sign in'}</button>
      </form>
      <p class="legal-mini"><a href="#/privacy">Privacy</a> · <a href="#/terms">Terms</a> · <a href="#/support">Help</a></p>
      <p class="muted" style="text-align:center">${isUp
        ? `Already have an account? <a href="#/signin${q}">Sign in</a>`
        : `New to PaceMates? <a href="#/signup${q}">Create an account</a>`}</p>
    </div>`;
  mountGoogle(safeNext, isUp);
  $('#authForm').onsubmit = async e => {
    e.preventDefault();
    const btn = e.target.querySelector('[type=submit]');
    const body = { email: $('#aEmail').value.trim(), password: $('#aPw').value };
    if (isUp) { body.name = $('#aName').value.trim(); body.location = $('#aLoc').value.trim(); body.agree = !!$('#aAgree')?.checked; }
    btn.disabled = true;
    try {
      currentUser = (await api(isUp ? '/auth/signup' : '/auth/login', body)).user;
      renderTopbar();
      toast(isUp ? `Welcome to PaceMates, ${currentUser.name}!` : `Welcome back, ${currentUser.name}!`, 'info');
      location.hash = isUp ? '#/welcome?next=' + encodeURIComponent(safeNext) : '#' + safeNext; // new accounts answer a few questions first
    } catch (err) { $('#aErr').textContent = err.message; btn.disabled = false; }
  };
}

// =====================================================================
// LEADERBOARDS
// =====================================================================
function viewLeaderboard() {
  let activity = store.get('pm:lbAct', 'run');
  let period = store.get('pm:lbPeriod', 'month');
  let data = null, err = '';
  const monthName = (off = 0) => { const d = new Date(); return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + off, 1)).toLocaleString(undefined, { month: 'long', timeZone: 'UTC' }); };
  const paceStr = sec => { const s = unit === 'mi' ? sec * KM_PER_MI : sec; return `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')} /${unitLabel()}`; };
  const medal = i => `<span class="rank${i < 3 ? ' r' + (i + 1) : ''}">${i + 1}</span>`;
  const rows = (list, value, sub, empty) => list.length ? `<ol class="lb">${list.map((r, i) => `
      <li class="${currentUser && r.userId === currentUser.id ? 'me' : ''}">
        <span class="lb-pos">${medal(i)}</span>
        <span class="lb-who"><b>${esc(r.name)}${currentUser && r.userId === currentUser.id ? ' (you)' : ''}${sampleTag(r)}</b><span class="muted small">${esc(r.location)}</span></span>
        <span class="lb-val"><b>${value(r)}</b><span class="muted small">${sub(r)}</span></span>
      </li>`).join('')}</ol>` : `<p class="muted small" style="margin:0">${empty}</p>`;

  const render = () => {
    const noun = activity === 'run' ? 'runs' : 'walks';
    app.innerHTML = `
      ${competeNav("leaderboard")}
      <h1 style="margin-top:18px">Leaderboards</h1>
      <p class="muted">Top 10 PaceMates in each category. Only finished ${noun} count.</p>
      <div class="tabs" role="tablist">
        <button role="tab" class="tab ${activity === 'run' ? 'on' : ''}" data-act="run" aria-selected="${activity === 'run'}">Runs</button>
        <button role="tab" class="tab ${activity === 'walk' ? 'on' : ''}" data-act="walk" aria-selected="${activity === 'walk'}">Walks</button>
      </div>
      ${err ? `<p class="error">${esc(err)}</p>` : ''}
      ${!data ? '<p class="muted">Loading…</p>' : `
      <div class="card">
        <h3 class="lb-title">Most improved</h3>
        <p class="muted small lb-rule">Biggest drop in average pace, ${monthName()} vs ${monthName(-1)}. Any distance counts, so everyone can get on this one.</p>
        ${rows(data.improved, r => `${r.improvementPct.toFixed(1)}% faster`, r => `${paceStr(r.paceBefore)} → ${paceStr(r.paceNow)}`,
          `No one yet. Finish ${noun} in both ${monthName(-1)} and ${monthName()} and get quicker to appear here.`)}
      </div>
      <div class="lb-period">
        <span class="muted small">Distance &amp; speed:</span>
        <span class="segctl small">
        <button class="chip ${period === 'month' ? 'on' : ''}" data-period="month">This month</button>
        <button class="chip ${period === 'all' ? 'on' : ''}" data-period="all">All time</button></span>
      </div>
      <div class="card">
        <h3 class="lb-title">Most distance</h3>
        <p class="muted small lb-rule">Total distance from ${noun} of ${fmtDist(data.minKm, 0)} or more${period === 'month' ? ` in ${monthName()}` : ''}.</p>
        ${rows(data.distance, r => fmtDist(r.totalKm, 1), r => `${r.count} ${r.count === 1 ? noun.slice(0, -1) : noun}`,
          `No ${noun} of ${fmtDist(data.minKm, 0)}+ finished yet${period === 'month' ? ' this month' : ''}.`)}
      </div>
      <div class="card">
        <h3 class="lb-title">Fastest</h3>
        <p class="muted small lb-rule">Best average pace in a single ${noun.slice(0, -1)} of ${fmtDist(data.minKm, 0)} or more${period === 'month' ? ` in ${monthName()}` : ''}.</p>
        ${rows(data.fastest, r => paceStr(r.paceSecPerKm), r => `${fmtDur(r.timeMs)} for ${fmtDist(r.distanceKm, 1)}`,
          `No ${noun} of ${fmtDist(data.minKm, 0)}+ finished yet${period === 'month' ? ' this month' : ''}.`)}
      </div>`}`;
    app.querySelectorAll('[data-act]').forEach(b => b.onclick = () => { activity = b.dataset.act; store.set('pm:lbAct', activity); load(); });
    app.querySelectorAll('[data-period]').forEach(b => b.onclick = () => { period = b.dataset.period; store.set('pm:lbPeriod', period); load(); });
  };
  const load = async () => {
    data = null; render();
    try { data = await api(`/leaderboard?activity=${activity}&period=${period}`); err = ''; }
    catch (e) { err = e.message; if (e.offline) setTimeout(() => { if (location.hash.startsWith('#/leaderboard')) load(); }, 4000); }
    render();
  };
  load();
  onUnitChange = render;
}

// Profile: a short hub with a menu; each part opens its own page (#/account/<part>)
function viewAccount(part = '') {
  if (!currentUser) return needSignIn('see your profile', '/account');
  const initials = n => n.split(/\s+/).map(w => w[0] || '').join('').slice(0, 2).toUpperCase();
  const pace = sec => { if (!sec) return '–'; const v = unit === 'mi' ? sec * KM_PER_MI : sec; return `${Math.floor(v / 60)}:${String(Math.round(v % 60)).padStart(2, '0')} /${unitLabel()}`; };
  const day = iso => new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
  const FAQ = [
    ['How do events work?', 'Someone hosts a walk or run with a distance and a start time. Everyone joins, then sets off from wherever they are at the same moment. The leaderboard on the event shows everyone\'s progress live, and you can cheer each other on with quick messages or voice cheers.'],
    ['Why isn\'t my distance going up?', 'Distance only comes from your phone\'s GPS, so it only counts when you\'re actually moving. Allow location for PaceMates in your browser, keep the page open on screen, and give GPS a few seconds outdoors to lock on. Treadmills and indoor tracks can\'t be measured.'],
    ['What happens if I close the app mid-run?', 'Phones stop websites using GPS in the background. When you come back, we add the straight-line distance you covered while it was closed, as long as your speed was believable on foot. For the most accurate distance, keep PaceMates open.'],
    ['How do I stop early or leave?', 'While you\'re moving, tap "End my run here": your distance and time are kept and everyone else carries on. "Leave" removes you from the event altogether. When the last person still moving finishes or ends, the event is over.'],
    ['Who can see where I am?', 'People in the same event can see your route on the event map, except for the 200 m around where you started, so your home stays private. Explore routes you do on your own are only visible to you.'],
    ['How does Explore pick routes?', 'Tell it what you fancy (landmarks, nature, shopping streets, quiet roads) and how far. It finds notable places near you from Wikipedia, plans walking routes through them with OpenStreetMap, and talks you round with directions and a bit about each place.'],
    ['Can I host a route I found in Explore?', 'Yes. On any suggested route, tap "Host this as a group run/walk". People near the start get spoken directions; everyone else does the same distance wherever they are.'],
  ];
  const TITLES = { stats: 'Stats & personal bests', people: 'People you move with', about: 'Your answers & goal', edit: 'Edit profile', help: 'Help & contact us', safety: 'Safety & privacy', settings: 'Account', admin: 'Site owner tools' };
  const back = `<p class="backrow"><a class="backbtn" href="#/account"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg><span>Profile</span></a></p>`;
  const TINT = { send: '#2f6fd6', route: '#e8692e', trophy: '#c98a00', users: '#1f9d63', target: '#7c5cd6', chat: '#0f8f8a', lock: '#5b6b82', user: '#6b6b6b', flag: '#d64545', mail: '#2f6fd6', gift: '#d9762b', bolt: '#a259d9' };
  const row = (href, icon, title, sub, extra = '', id = '') => `<a class="prow" href="${href}" ${id ? `id="${id}"` : ''} style="--tint:${TINT[icon] || '#6b6b6b'}"><span class="prow-ic">${ic(icon)}</span><span class="prow-t"><b>${title}</b>${sub ? `<small>${sub}</small>` : ''}</span>${extra}<i>›</i></a>`;

  // ---- sub-pages ----
  if (part && TITLES[part]) {
    app.innerHTML = `<div class="authwrap profile">${back}<h1 style="margin:0 0 14px">${TITLES[part]}</h1><div id="psub"><p class="muted">Loading…</p></div></div>`;
    const box = $('#psub');
    const bestTile = (label, j, value, sub) => j
      ? `<a class="best" href="#/journeys/${encodeURIComponent(j.id)}"><span class="muted small">${label}</span><b>${value}</b><span class="muted small">${esc(sub)}</span></a>`
      : `<div class="best empty-best"><span class="muted small">${label}</span><b>–</b><span class="muted small">Not yet</span></div>`;
    if (part === 'edit') {
      box.innerHTML = `<form class="card" id="accForm" novalidate>
        <div class="row"><label for="pName">Your name</label><input id="pName" maxlength="40" value="${esc(currentUser.name)}" required></div>
        <div class="row"><label for="pLoc">City / country</label><input id="pLoc" maxlength="60" value="${esc(currentUser.location)}" required></div>
        <p class="error" id="pErr"></p>
        <button class="btn big" type="submit">Save changes</button></form>`;
      $('#accForm').onsubmit = async e => {
        e.preventDefault();
        try { currentUser = (await api('/auth/me', { name: $('#pName').value.trim(), location: $('#pLoc').value.trim() })).user; renderTopbar(); toast('Saved', 'info'); location.hash = '#/account'; }
        catch (err) { $('#pErr').textContent = err.message; }
      };
      return;
    }
    if (part === 'help') {
      box.innerHTML = `<div class="card faq">${FAQ.map(([q, a]) => `<details><summary>${esc(q)}</summary><p>${esc(a)}</p></details>`).join('')}</div>
        <h2>Contact us</h2>
        <form class="card" id="contactForm" novalidate>
          <p class="muted small" style="margin-top:0">Questions, problems or ideas: we read every message. We'll reply to ${esc(currentUser.email)}.</p>
          <div class="row"><label id="cTopicL">What's it about?</label>${topicPicker('cTopic', ['question', 'problem', 'idea', 'other'])}</div>
          <div class="row"><label for="cMsg">Message</label><textarea id="cMsg" rows="4" maxlength="2000" placeholder="Tell us what's on your mind…"></textarea></div>
          <p class="error" id="cErr"></p>
          <button class="btn big" type="submit">Send message</button>
        </form>`;
      wireTopicPicker('cTopic');
      $('#contactForm').onsubmit = async e => {
        e.preventDefault();
        const btn = e.target.querySelector('[type=submit]'); $('#cErr').textContent = ''; btn.disabled = true;
        try { await api('/contact', { topic: $('#cTopic').dataset.value, message: $('#cMsg').value.trim() });
          $('#contactForm').innerHTML = `<p style="margin:0"><b>Thanks, message sent.</b></p><p class="muted small" style="margin:4px 0 0">We'll get back to you at ${esc(currentUser.email)}.</p>`; }
        catch (err) { $('#cErr').textContent = err.message; btn.disabled = false; }
      };
      return;
    }
    if (part === 'safety') {
      box.innerHTML = `<div class="card plist">
        ${row('#/blocked', 'lock', 'Blocked people', "People who can't see or contact you")}
        ${row('#/guidelines', 'users', 'Community Guidelines', 'How we keep PaceMates friendly and safe')}
        ${row('#/privacy', 'lock', 'Privacy Policy', 'What we collect and why')}
        ${row('#/terms', 'flag', 'Terms of Use')}
        ${row('#/support', 'mail', 'Help & support', 'Report a problem or a safety concern')}</div>`;
      return;
    }
    if (part === 'settings') {
      box.innerHTML = `<div class="card acctcard">
        <div class="acct-who"><span class="acct-av">${esc(initials(currentUser.name))}</span><div><b>${esc(currentUser.name)}</b><span class="muted small">Signed in${currentUser.google ? ' with Google' : ''} as ${esc(currentUser.email)}</span></div></div>
        <button class="acct-row" id="signOut">${ic('leave')}<span><b>Sign out</b><small>You can sign back in any time</small></span><i>›</i></button>
        <a class="acct-row danger" href="#/account/delete">${ic('trash')}<span><b>Delete account</b><small>Permanently removes your account and everything in it</small></span><i>›</i></a></div>`;
      $('#signOut').onclick = async () => { try { await api('/auth/logout', {}); } catch { /* ignore */ } currentUser = null; renderTopbar(); location.hash = '#/'; };
      return;
    }
    if (part === 'admin') {
      if (!currentUser.isAdmin) { box.innerHTML = '<div class="empty">Only the site owner can see this.</div>'; return; }
      box.innerHTML = '<div class="card" id="backupCard"><b>Backups</b><p class="muted small" style="margin:4px 0 10px">Everything is copied automatically every 6 hours (the last 40 copies are kept). You can also download a copy to keep somewhere safe.</p><span class="muted small" id="bkInfo"></span><a class="btn secondary big" href="/api/admin/backup" download style="margin-top:10px">Download a backup</a></div><div id="themeCtl"></div><div id="sampleCtl"></div>';
      api('/admin/backup?info=1').then(r => { const el = $('#bkInfo'); if (el) el.textContent = `${r.kept} automatic copies kept · about ${r.sizeKb} KB${r.latest ? ' · latest ' + r.latest.slice(5, 21).replace('T', ' ').replace(/-(\d\d)-(\d\d)$/, ':$1') : ''}`; }).catch(() => {});
      sampleControls(); pmPicker.card();
      return;
    }
    api('/profile').then(p => {
      const b = p.bests;
      if (part === 'about') box.innerHTML = aboutBlock(p.about, { mine: true, weekKm: p.weekKm }) || `<a class="card inboxcard" href="#/welcome?next=/account">${ic('user')}<b>Answer a few quick questions</b><span class="muted small">2 min</span></a>`;
      if (part === 'people') box.innerHTML = `<div class="card">${p.buddies.length ? p.buddies.map(x => `
        <a class="person" href="#/u/${encodeURIComponent(x.userId)}"><div class="avatar">${esc(initials(x.name))}</div>
          <div class="pbody"><b>${esc(x.name)}${sampleTag(x)}</b><span class="muted small">${esc(x.location)}</span></div>
          <span class="pcount"><b>${x.count}</b><span class="muted small">${x.count === 1 ? 'journey' : 'journeys'}</span></span></a>`).join('')
        : '<p class="muted small" style="margin:0">Join an event with other people and the ones you go out with most will show up here.</p>'}</div>
        <a class="crosslink" href="#/people">${ic('users')}<span>Find more people to walk and run with</span><span aria-hidden="true">→</span></a>`;
      if (part === 'stats') box.innerHTML = relCard(p.reliability, { mine: true }) + `
        <div class="card"><div class="statgrid" style="margin-top:0">
          <div><b>${p.journeyCount}</b><span>Journeys</span></div><div><b>${fmtDist(b.run.totalKm, 1)}</b><span>Run</span></div><div><b>${fmtDist(b.walk.totalKm, 1)}</b><span>Walked</span></div></div></div>
        <h2>Personal bests</h2>
        <div class="bests">
          ${bestTile('Longest run', b.run.longest, b.run.longest ? fmtDist(b.run.longest.distanceKm) : '', b.run.longest ? day(b.run.longest.at) : '')}
          ${bestTile('Longest walk', b.walk.longest, b.walk.longest ? fmtDist(b.walk.longest.distanceKm) : '', b.walk.longest ? day(b.walk.longest.at) : '')}
          ${bestTile('Fastest run', b.run.fastest, b.run.fastest ? pace(b.run.fastest.paceSecPerKm) : '', b.run.fastest ? `${fmtDist(b.run.fastest.distanceKm, 1)} in ${fmtDur(b.run.fastest.timeMs)}` : '')}
          ${bestTile('Fastest walk', b.walk.fastest, b.walk.fastest ? pace(b.walk.fastest.paceSecPerKm) : '', b.walk.fastest ? `${fmtDist(b.walk.fastest.distanceKm, 1)} in ${fmtDur(b.walk.fastest.timeMs)}` : '')}
        </div>
        <p class="muted small" style="margin:6px 2px 0">Fastest is your best average pace over at least ${fmtDist(1, 0)}.</p>
        ${p.trophies?.length ? `<h2>Trophies</h2><div class="card">${p.trophies.map(t => `
          <a class="person" href="#/e/${encodeURIComponent(t.eventId)}" style="text-decoration:none;color:inherit"><span class="rank r${t.place}">${t.place}</span>
            <div class="pbody"><b>${esc(t.title)}</b><span class="muted small">${modePill('online')} ${ordinal(t.place)} place · ${fmtDur(t.timeMs)} · ${esc(day(t.at))}</span></div>
            <span class="trophy-sm">${ic('trophy')}</span></a>`).join('')}</div>` : ''}`;
    }).catch(e => { box.innerHTML = `<p class="notice">${esc(e.message)}</p>`; });
    return;
  }

  // ---- the hub ----
  app.innerHTML = `
    <div class="authwrap profile">
      <div class="phub-head">
        <div class="avatar big phub-av">${esc(initials(currentUser.name))}</div>
        <div class="phub-who"><h1>${esc(currentUser.name)}</h1><span class="muted">${ic('pin')}${esc(currentUser.location)}</span></div>
        <a class="btn secondary sm" href="#/account/edit">Edit</a>
      </div>
      <a class="phub-stats" href="#/account/stats" id="hubStats">
        <div style="--tint:#e8692e"><b>–</b><span>Journeys</span></div><div style="--tint:#2f6fd6"><b>–</b><span>Run</span></div><div style="--tint:#1f9d63"><b>–</b><span>Walked</span></div><div style="--tint:#c98a00"><b>–</b><span>Reliable</span></div>
      </a>
      <div id="hubGoal"></div>
      <h2 class="phub-h">You</h2>
      <div class="card plist">
        ${row('#/messages', 'send', 'Messages', '', '<span class="prow-badge" id="hubMsgs"></span>')}
        ${row('#/journeys', 'route', 'Your journeys', 'Every walk and run, with routes and photos')}
        ${row('#/account/stats', 'trophy', 'Stats & personal bests', 'Totals, bests, trophies and reliability')}
        ${row('#/account/people', 'users', 'People you move with', 'Who you go out with most')}
        ${row('#/account/about', 'target', 'Your answers & weekly goal', 'Private: only used to tailor the app to you')}
      </div>
      <h2 class="phub-h">Help &amp; settings</h2>
      <div class="card plist">
        ${row('#/account/help', 'chat', 'Help & contact us', 'Common questions, or send us a message')}
        ${row('#/account/safety', 'lock', 'Safety & privacy', 'Blocked people, guidelines and policies')}
        ${row('#/account/settings', 'user', 'Account', 'Sign out or delete your account')}
      </div>
      <div id="hubAdmin"></div>
    </div>`;
  api('/dm').then(d => { const el = $('#hubMsgs'); if (el && d.unread) el.outerHTML = `<span class="badge soft">${d.unread} new</span>`; }).catch(() => {});
  api('/profile').then(p => {
    const b = p.bests, st = $('#hubStats'); if (!st) return;
    st.innerHTML = `<div style="--tint:#e8692e"><b>${p.journeyCount}</b><span>Journeys</span></div><div style="--tint:#2f6fd6"><b>${fmtDist(b.run.totalKm, 0)}</b><span>Run</span></div><div style="--tint:#1f9d63"><b>${fmtDist(b.walk.totalKm, 0)}</b><span>Walked</span></div><div style="--tint:#c98a00"><b>${p.reliability?.score ?? 50}%</b><span>Reliable</span></div>`;
    const ab = p.about;
    if (ab?.weeklyKm) {
      const wk = p.weekKm || 0;
      $('#hubGoal').innerHTML = `<a class="card phub-goal" href="#/account/about"><div class="racer-head"><b>This week</b><span><b>${fmtDist(wk, 1)}</b> <span class="muted small">of ${fmtDist(ab.weeklyKm, 0)}</span></span></div>
        <div class="track"><div class="fill" style="width:${Math.min(100, (wk / ab.weeklyKm) * 100)}%"></div></div></a>`;
    } else if (!ab) $('#hubGoal').innerHTML = `<a class="card inboxcard" href="#/welcome?next=/account">${ic('user')}<b>Help us tailor PaceMates to you</b><span class="muted small">Private · 2 min</span></a>`;
    if (p.inbox) $('#hubAdmin').innerHTML = `<h2 class="phub-h">Site owner <span class="ownernote">${ic('lock')} Only you</span></h2><div class="card plist">
      ${row('#/reports', 'flag', 'Reports', '', p.inbox.reports ? `<span class="badge live">${p.inbox.reports} to review</span>` : '')}
      ${row('#/inbox', 'mail', 'Contact inbox', '', p.inbox.unread ? `<span class="badge soft">${p.inbox.unread} new</span>` : '')}
      ${row('#/partners', 'gift', 'Partners', 'Offers and their numbers')}
      ${row('#/problems', 'bolt', 'Problems', 'Errors people hit, so you can fix them')}
      ${row('#/account/admin', 'lock', 'Backups, sample data & site look', 'Download a backup, demo members, colours')}</div>`;
  }).catch(() => {});
}

// owner-only: add or remove the demo (sample) members and events
function sampleControls() {
  const box = $('#sampleCtl'); if (!box) return;
  const draw = c => {
    box.innerHTML = `<div class="card samplecard">
      <div class="card-top"><div><b>Sample data</b><div class="muted small">${c.members ? `${c.members} sample members · ${c.events} sample events · ${c.results} results` : 'Demo members and events to make the site look lived-in'}</div></div>
        <span class="ownernote">${ic('lock')} Only you</span></div>
      ${c.members
        ? '<button class="btn secondary big" id="sampleRemove" style="margin-top:12px;color:var(--danger);border-color:var(--danger)">Remove all sample data</button>'
        : '<button class="btn secondary big" id="sampleAdd" style="margin-top:12px">Add 100 sample members &amp; events</button>'}
      <p class="muted small" style="margin:8px 0 0">Sample members are labelled "Sample", can't sign in and can't win prizes. Removing them keeps real members' own walks and runs.</p></div>`;
    $('#sampleAdd')?.addEventListener('click', async e => {
      e.target.disabled = true; e.target.textContent = 'Adding…';
      try { const r = await api('/admin/sample', { action: 'add' }); toast(`Added ${r.added} sample members and ${r.eventsAdded} events`, "info"); draw(r); }
      catch (err) { toast(err.message, 'info'); e.target.disabled = false; }
    });
    $('#sampleRemove')?.addEventListener('click', async e => {
      if (!await pmSheet({ icon: 'leave', tone: 'danger', title: 'Remove all sample data?', text: 'Sample members, events, results and journeys are removed. Real members keep their own walks and runs.', ok: 'Remove', cancel: 'Cancel' })) return;
      e.target.disabled = true; e.target.textContent = 'Removing…';
      try { const r = await api('/admin/sample', { action: 'remove' }); toast(`Removed ${r.removed} sample members and ${r.eventsRemoved} events`, "info"); draw(r); }
      catch (err) { toast(err.message, 'info'); e.target.disabled = false; }
    });
  };
  api('/admin/sample').then(draw).catch(() => { box.innerHTML = ''; });
}

// Contact inbox: only shown to admin accounts
function viewInbox() {
  if (!currentUser?.isAdmin) { location.hash = '#/account'; return; }
  const topic = { question: 'Question', problem: 'Problem', idea: 'Idea', safety: 'Safety concern', delete: 'Delete my account', partner: 'Partner enquiry', other: 'Other' };
  const load = async () => {
    let msgs;
    try { msgs = (await api('/contact/inbox')).messages; } catch (e) { app.innerHTML = `<p class="notice">${esc(e.message)}</p>`; return; }
    app.innerHTML = `
      <p class="backrow"><a class="backbtn" href="#/account"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg><span>Profile</span></a></p>
      <h1>Contact inbox</h1>
      <p class="muted">${msgs.length} message${msgs.length === 1 ? '' : 's'} · ${msgs.filter(m => !m.read).length} new</p>
      ${msgs.length ? msgs.map(m => `
        <div class="card msg ${m.read ? 'read' : ''}">
          <div class="card-top"><div><b>${esc(m.name)}</b> <span class="muted small">· ${esc(m.email)}</span></div><span class="badge ${m.read ? '' : 'soft'}">${topic[m.topic] || 'Other'}</span></div>
          <p style="white-space:pre-wrap;margin:8px 0">${esc(m.message)}</p>
          <div class="racer-foot"><span>${esc(new Date(m.at).toLocaleString())}</span>
            <span><a href="mailto:${encodeURIComponent(m.email)}?subject=${encodeURIComponent('Re: your PaceMates message')}">Reply by email</a> · <a href="#" data-read="${m.id}" data-to="${m.read ? '0' : '1'}">${m.read ? 'Mark unread' : 'Mark read'}</a></span></div>
        </div>`).join('') : '<div class="empty">No messages yet.</div>'}`;
    app.querySelectorAll('[data-read]').forEach(a => a.onclick = async e => { e.preventDefault(); await api('/contact/read', { id: a.dataset.read, read: a.dataset.to === '1' }); load(); });
  };
  load();
}

// =====================================================================
// LIST VIEW
// =====================================================================
// ---- event filters (remembered per device) ----
const FILTER_DEFAULTS = { act: 'all', dist: 'any', vibe: 'any', when: 'any', joinable: false };
const VIBES = {
  relaxed: { label: 'Relaxed & beginner-friendly', levels: ['gentle', 'beginner'] },
  steady: { label: 'Steady', levels: ['normal', 'intermediate'] },
  fast: { label: 'Fast & competitive', levels: ['fast', 'competitive'] },
};
const DISTS = { under5: [0, 5], '5to10': [5, 10], over10: [10, Infinity] };
function badgeText(e, now = Date.now()) {
  const st = statusOf(e, now);
  return st === "live" ? "LIVE" : st === "soon" ? "Starting soon" : st === "upcoming" ? "in " + fmtCountdown(Date.parse(e.startsAt) - now) : "Finished";
}
function matchesFilters(e, F, now) {
  if (F.act !== 'all' && e.activity !== F.act) return false;
  if (F.dist !== 'any') { const [lo, hi] = DISTS[F.dist]; if (e.distanceKm < lo || e.distanceKm >= hi) return false; }
  if (F.vibe !== 'any' && !VIBES[F.vibe].levels.includes(e.level)) return false;
  const start = new Date(e.startsAt);
  if (F.when === 'today' && start.toDateString() !== new Date(now).toDateString() && statusOf(e, now) !== 'live') return false;
  if (F.when === 'week' && start - now > 7 * 864e5) return false;
  if (F.joinable && (!['upcoming', 'soon'].includes(statusOf(e, now)) || (!e.official && spotsLeft(e, e.participantCount) <= 0))) return false;
  return true;
}

// Events now opens on In person by default: reset the remembered choice once on every device
if (!store.get('pm:evModeV2', false)) { store.set('pm:evMode', 'irl'); store.set('pm:evModeV2', true); }
// Explore's Scenic, Parks and Waterside became one Nature category: move anyone who'd picked one of those
if (['scenic', 'parks', 'waterside'].includes(store.get('pm:jCat', ''))) store.set('pm:jCat', 'nature');
// sign-up answers used to narrow the Events filters; reset those once so everyone starts by seeing every event
if (!store.get('pm:filtersReset1', false)) { store.set('pm:filters', {}); store.set('pm:filtersReset1', true); }

// the top of Events (Online): a warm photo card with a greeting, what's happening now, and the main things to do
const HERO_PHOTO = 'https://thumb.wikimedia.org/wikipedia/commons/thumb/e/ec/Sunrise_over_the_Prospect_Park_lake.jpg/960px-Sunrise_over_the_Prospect_Park_lake.jpg';
function homeHero(events, now) {
  const hr = new Date().getHours();
  const hello = currentUser ? `${hr < 12 ? 'Good morning' : hr < 18 ? 'Good afternoon' : 'Good evening'}, ${esc(currentUser.name.split(' ')[0])}` : 'Welcome to PaceMates';
  let liveLine = '';
  if (events) {
    const live = events.filter(e => statusOf(e, now) === 'live');
    const people = live.reduce((n, e) => n + (e.participantCount || 0), 0);
    const today = events.filter(e => { const t = Date.parse(e.startsAt); return t > now && new Date(t).toDateString() === new Date(now).toDateString(); }).length;
    const bits = [people ? `<b>${people}</b> ${people === 1 ? 'person' : 'people'} out now` : '', today ? `<b>${today}</b> ${today === 1 ? 'event' : 'events'} starting today` : ''].filter(Boolean);
    liveLine = bits.length ? `<span class="hh-live">${people ? '<span class="livedot"></span>' : ''}${bits.join(' · ')}</span>` : '';
  }
  const next = (events || []).filter(e => e.official && statusOf(e, now) !== 'ended').sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt))[0];
  return `<section class="homehero">
    <div class="hh-card">
      <img src="${esc(viaUs(HERO_PHOTO))}" alt="" decoding="async" fetchpriority="high">
      <span class="hh-shade"></span>
      <div class="hh-text">
        <span class="hh-hi">${hello}</span>
        <h1>Walk or run together, wherever you are.</h1>
        <p>Set off at the same moment as people anywhere, and cheer each other on live.</p>
        ${liveLine}
      </div>
    </div>
    <div class="hh-actions">
      <button class="hh-tile primary" id="trackNow"><span class="hh-ic">${ic('play')}</span><span><b>Track a walk or run</b><small>Just go. We work out the rest</small></span></button>
      <a class="hh-tile" href="#/new"><span class="hh-ic">${ic('plus')}</span><span><b>Host an event</b><small>Pick a time and distance</small></span></a>
      ${next ? `<a class="hh-tile" href="#/e/${next.id}"><span class="hh-ic gold">${ic('trophy')}</span><span><b>${esc(next.title)}</b><small>${statusOf(next, now) === 'live' ? 'Live now · join in' : esc(badgeText(next, now)) + ' · everyone welcome'}</small></span></a>` : ''}
    </div>
  </section>`;
}

function viewList() {
  let events = null, err = '';
  let F = { ...FILTER_DEFAULTS, ...store.get('pm:filters', {}) };
  const active = () => Object.keys(FILTER_DEFAULTS).filter(k => F[k] !== FILTER_DEFAULTS[k]).length;
  const filterBar = () => {
    // dropdown buttons, like the filter bars on big events and travel sites
    const u = n => `${toUnit(n).toFixed(unit === "mi" ? 1 : 0)} ${unitLabel()}`;
    const vibeHint = F.act === "walk" ? ["Gentle", "Normal pace", "Fast"] : F.act === "run" ? ["Beginner", "Intermediate", "Competitive"] : null;
    const sel = (key, label, opts) => `<label class="fsel ${F[key] !== FILTER_DEFAULTS[key] ? "active" : ""}"><select data-fk="${key}" aria-label="${label}">${
      opts.map(([v, l]) => `<option value="${v}" ${F[key] === v ? "selected" : ""}>${esc(l)}</option>`).join("")}</select></label>`;
    return `
      <div class="filterbar">
        <div class="fsels">
          ${sel("act", "Type", [["all", "All types"], ["walk", "Walks"], ["run", "Runs"]])}
          ${sel("dist", "Distance", [["any", "Any distance"], ["under5", `Under ${u(5)}`], ["5to10", `${u(5)}–${u(10)}`], ["over10", `${u(10)}+`]])}
          ${sel("vibe", "Pace", [["any", "Any pace"], ...Object.entries(VIBES).map(([k, v], i) => [k, vibeHint ? vibeHint[i] : v.label])])}
          ${sel("when", "When", [["any", "Any time"], ["today", "Today"], ["week", "Next 7 days"]])}
        </div>
        <div class="frow2">
          <label class="switchrow"><input type="checkbox" class="switch" id="fJoinable" ${F.joinable ? "checked" : ""}><span>Only events I can still join</span></label>
          ${active() ? "<button class=\"textbtn\" id=\"fClear\">Clear filters</button>" : ""}
        </div>
      </div>`;
  };
  const render = () => {
    const now = Date.now();
    const live = [], upcoming = [], ended = [];
    const all = events || [];
    const shownList = all.filter(e => matchesFilters(e, F, now));
    const officialList = shownList.filter(e => e.official && statusOf(e, now) !== "ended");
    for (const e of shownList) { if (officialList.includes(e)) continue; const s = statusOf(e, now); ({ live, upcoming, ended })[s === "soon" ? "upcoming" : s].push(e); }
    const card = e => {
      const st = statusOf(e, now);
      const startMs = Date.parse(e.startsAt) - now;
      // same layout as in-person meetups: a date block, then when, what and who
      const d = new Date(e.startsAt);
      const lvl = LEVELS[e.activity]?.[e.level]?.label;
      return `<a class="card mcard evcard ${e.official ? 'officialcard' : ''} ${st === 'live' ? 'islive' : ''}" href="#/e/${e.id}">
        <div class="mc-date ${st === 'live' ? 'live' : ''}"><span>${esc(d.toLocaleDateString(undefined, { month: 'short' }))}</span><b>${d.getDate()}</b><span>${esc(d.toLocaleDateString(undefined, { weekday: 'short' }))}</span></div>
        <div class="mc-body">
          <div class="mc-top">${modePill('online')}${e.squadId ? `<span class="squadpill">${ic('users')} ${esc(e.squadName || 'Squad')}</span>` : ''}${e.official ? '<span class="badge official">Official</span>' : ''}<span class="mc-when">${st === 'live' ? '<span class="livedot"></span>Live now' : `${esc(nbDay(e.startsAt))} · ${esc(nbTime(e.startsAt))}`}</span>${sampleTag(e)}</div>
          <b class="mc-title">${esc(e.title)}</b>
          <span class="mc-meta">${e.activity === 'run' ? 'Run' : 'Walk'} · ${e.open ? 'Any distance' : fmtDist(e.distanceKm, 1)}${lvl ? ` · ${esc(lvl)}` : e.official ? ' · All levels' : ''} · Hosted by ${esc(e.hostName)}</span>
          ${e.locations.length ? `<span class="mc-place">${ic('pin')}${esc(e.locations.join(' · '))}</span>` : ''}
          ${e.official && e.prize ? `<span class="mc-prize">${ic('trophy')}${esc(e.prize)}</span>` : ''}
          <span class="mc-foot"><span class="mc-going">${ic('users')} ${peopleText(e, e.participantCount)}${spotsTag(e, e.participantCount)}</span><span class="badge ${st === 'live' ? 'live' : ''}" data-badge="${e.id}">${badgeText(e, now)}</span></span>
        </div></a>`;
    };
    const section = (title, list, emptyMsg) => `<h2>${title}</h2>` +
      (list.length ? list.map(card).join('') : `<div class="empty">${emptyMsg}</div>`);
    app.innerHTML = `
      ${modeSwitch('online')}
      ${homeHero(events, now)}
      ${err ? `<p class="notice">${esc(err)}</p>` : ''}
      ${filterBar()}
      ${events === null ? (err ? '' : '<p class="muted">Loading events…</p>') : `
        ${active() ? `<p class="muted small">Showing ${shownList.length} of ${all.length} event${all.length === 1 ? '' : 's'}.</p>` : ''}
        ${officialList.length ? `<h2>Official PaceMates events</h2>${officialList.map(card).join("")}` : ""}
        ${F.joinable ? '' : section('<span class="livedot"></span>Live now', live, active() ? 'No live events match your filters.' : 'Nobody is out right now. Why not start something?')}
        ${section('Upcoming', upcoming, active() ? 'No upcoming events match your filters. Try clearing some, or <a href="#/new">host one</a> just how you like it.' : 'No upcoming events yet. Be the first to host one!')}
        ${ended.length ? section('Recently finished', ended.slice(-5).reverse(), '') : ''}`}`;
    wireFilters();
  };
  function wireFilters() {
    const save = () => { store.set('pm:filters', F); render(); };
    app.querySelectorAll('select[data-fk]').forEach(sl => sl.onchange = () => { F[sl.dataset.fk] = sl.value; save(); });
    $('#fJoinable')?.addEventListener('change', e => { F.joinable = e.target.checked; save(); });
    $('#fClear')?.addEventListener('click', () => { F = { ...FILTER_DEFAULTS }; save(); });
  }
  // keeps whatever was last loaded on screen; while offline, retries every 4 s instead of every 15 s
  let timer = null, stopped = false;
  const load = async () => {
    try { events = await api('/events'); err = ''; }
    catch (e) { err = e.offline ? OFFLINE_MSG : 'Could not load events: ' + e.message; }
    if (stopped) return;
    render();
    timer = setTimeout(load, err ? 4000 : 15000);
  };
  const onOnline = () => { clearTimeout(timer); load(); };
  window.addEventListener('online', onOnline);
  render(); load();
  // every second: just refresh countdowns; redraw only when an event moves stage (e.g. upcoming → live)
  let stages = "";
  const tick = setInterval(() => {
    if (!events) return;
    const now = Date.now(), s = events.map(e => statusOf(e, now)).join();
    if (s !== stages) { stages = s; return render(); }
    for (const e of events) { const b = app.querySelector(`[data-badge="${e.id}"]`); if (b) b.textContent = badgeText(e, now); }
  }, 1000);
  onUnitChange = render;
  cleanup = () => { stopped = true; clearTimeout(timer); clearInterval(tick); window.removeEventListener('online', onOnline); };
}

// =====================================================================
// CREATE VIEW
// =====================================================================
function viewNew(squadId = null) {
  if (!currentUser) return needSignIn('host a walk or run', '/new');
  const squad = squadId ? (window.pmSquads || {})[squadId] || { id: squadId, name: 'your squad' } : null; // planning a squad-only walk or run
  const pad = n => String(n).padStart(2, '0');
  const toLocalInput = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  const defaultStart = new Date(Date.now() + 60 * 60e3); defaultStart.setMinutes(0, 0, 0);
  let activity = null, level = null, size = squad ? 10 : 4, official = false;
  const SIZES = squad ? [4, 6, 8, 10, 15, 20, 30] : [1, 2, 3, 4];
  // a route handed over from Explore ("Host this as a group run")
  let pending = window.pmHostRoute || null;
  if (!pending) { try { pending = JSON.parse(sessionStorage.getItem("pm:hostRoute") || "null"); } catch { pending = null; } }
  if (pending) activity = pending.activity;
  const dropPending = () => { pending = null; window.pmHostRoute = null; try { sessionStorage.removeItem("pm:hostRoute"); } catch { /* ignore */ } };

  const levelRow = () => !activity ? '' : `
        <div class="row" id="levelRow"><label>${activity === 'walk' ? 'Walking pace' : 'Runner level'}</label>
          <div class="levels">${Object.entries(LEVELS[activity]).map(([k, l]) => `
            <button type="button" class="level ${level === k ? 'on' : ''}" data-level="${k}" aria-pressed="${level === k}">
              <b>${l.icon} ${l.label}</b><span>${l.hint}</span></button>`).join('')}
          </div></div>`;

  const render = () => {
    const presets = unit === 'mi' ? [1, 2, 3.1, 5, 13.1] : [2, 5, 10, 21.1];
    app.innerHTML = `
      ${squad ? `<p class="backrow"><a class="backbtn" href="#/s/${encodeURIComponent(squad.id)}"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg><span>${esc(squad.name)}</span></a></p>` : ''}
      ${modePill('online')}${squad ? ` <span class="squadpill">${ic('users')} ${esc(squad.name)} only</span>` : ''}
      <h1>${squad ? 'Plan an online squad walk or run' : 'Host an online walk or run'}</h1>
      ${squad ? `<p class="muted">Only members of <b>${esc(squad.name)}</b> can see and join it. Everyone sets off at the same moment from wherever they are.</p>` : ''}
      ${squad ? '' : '<p class="muted">People everywhere can join from wherever they are. Everyone starts at the same moment. Want to meet in real life instead? <a href="#/nearby/new">Host an in-person meetup</a>.</p>'}
      <form id="f" class="card" novalidate>
        <div class="row"><label>Activity</label>
          <div class="segctl">
            <button type="button" class="chip ${activity === "walk" ? "on" : ""}" data-act="walk">Walk</button>
            <button type="button" class="chip ${activity === 'run' ? 'on' : ''}" data-act="run">Run</button>
          </div></div>
        <div id="levelSlot">${levelRow()}</div>
        <div class="row"><label for="title">Event name</label>
          <input id="title" maxlength="80" required placeholder="e.g. Sunday sunrise 5K" value="${esc(pending?.title?.slice(0, 80) || "")}"></div>
        ${pending ? `<div class="routecard card">
          <b>Route attached</b> <span class="muted small">${esc(pending.route.themeLabel || "")}</span>
          <p class="small" style="margin:4px 0">${esc(pending.route.title)} · ${fmtDist(pending.route.distanceM / 1000, 1)} from ${esc(pending.route.startLabel)}</p>
          <p class="muted small" style="margin:0">People nearby can follow it with spoken directions; everyone else does the same distance wherever they are.</p>
          <button type="button" class="btn linkish" id="dropRoute" style="padding-top:6px">Remove route</button></div>` : ""}
        <div class="row"><label for="dist">Target distance (${unitLabel()})</label>
          <input id="dist" type="number" inputmode="decimal" min="0.3" max="62" step="0.1" value="${pending ? toUnit(pending.distanceKm).toFixed(1) : (unit === "mi" ? 3.1 : 5)}" required>
          <div class="quick">${presets.map(p => `<button type="button" class="chip" data-dist="${p}">${p} ${unitLabel()}</button>`).join('')}</div></div>
        <div class="row"><label for="start">Start time (your local time)</label>
          <input id="start" type="datetime-local" required value="${toLocalInput(defaultStart)}">
          <div class="quick">
            <button type="button" class="chip" data-in="1">Now</button>
            <button type="button" class="chip" data-in="3">In 3 min</button>
            <button type="button" class="chip" data-in="30">In 30 min</button>
            <button type="button" class="chip" data-tomorrow="7">Tomorrow 7am</button>
          </div>
          <div class="muted small" style="margin-top:6px">Your timezone: ${esc(Intl.DateTimeFormat().resolvedOptions().timeZone)}. Everyone else sees the start time in their own timezone.</div></div>
        <div class="row" id="sizeRow"><label>Group size</label>
          <div class="segctl ${squad ? 'wrapchips' : ''}">${SIZES.map(n => `<button type="button" class="chip ${size === n ? "on" : ""}" data-size="${n}">${n === 1 ? "Solo" : squad ? n : n + " people"}</button>`).join("")}</div>
          <p class="muted small" id="sizeHint" style="margin:6px 0 0"></p></div>
        ${currentUser.isAdmin ? `<div class="row officialrow"><label class="switchrow"><input type="checkbox" class="switch" id="official"><span><b>Official PaceMates event</b><br><span class="muted small">Open to everyone worldwide (up to 10,000), top 3 win</span><br><span class="ownernote">${ic("lock")} Only you can see this (site owner)</span></span></label>
          <input id="prize" maxlength="200" placeholder="Prize, e.g. Top 3 win a PaceMates champion trophy" style="margin-top:10px" hidden></div>` : ""}
        <div class="row"><label for="desc">Description <span class="muted">(optional, any extra info)</span></label>
          <textarea id="desc" rows="3" maxlength="500" placeholder="Route ideas, target pace, who it's for, the vibe…">${esc(pending?.description || "")}</textarea></div>
        <p class="muted small">Hosting as <b>${esc(currentUser.name)}</b> · ${esc(currentUser.location)} <a href="#/account">Edit</a></p>
        <p class="error" id="err"></p>
        <button class="btn big" type="submit">Create event</button>
      </form>`;

    const f = $('#f');
    const sizeHint = () => { const h = $("#sizeHint"); if (h) h.textContent = size === 1 ? "Just you. Nobody else can join, but friends can watch, cheer you on and ask to join your call." : `Including you, so ${size - 1} ${size - 1 === 1 ? "other person" : "other people"} can join.`; };
    sizeHint();
    f.querySelectorAll("[data-size]").forEach(b => b.onclick = () => { size = Number(b.dataset.size); f.querySelectorAll("[data-size]").forEach(x => x.classList.toggle("on", x === b)); sizeHint(); });
    $("#official")?.addEventListener("change", e => { official = e.target.checked; $("#sizeRow").hidden = official; $("#prize").hidden = !official; });
    $("#dropRoute")?.addEventListener("click", () => { dropPending(); render(); });
    const wireLevels = () => f.querySelectorAll('[data-level]').forEach(b => b.onclick = () => {
      level = b.dataset.level;
      f.querySelectorAll('[data-level]').forEach(x => { x.classList.toggle('on', x === b); x.setAttribute('aria-pressed', x === b); });
      $('#err').textContent = '';
    });
    f.querySelectorAll('[data-act]').forEach(b => b.onclick = () => {
      if (activity !== b.dataset.act) level = null; // walk and run have different levels
      activity = b.dataset.act;
      f.querySelectorAll('[data-act]').forEach(x => x.classList.toggle('on', x === b));
      $('#levelSlot').innerHTML = levelRow();
      wireLevels();
    });
    wireLevels();
    f.querySelectorAll('[data-dist]').forEach(b => b.onclick = () => { $('#dist').value = b.dataset.dist; });
    f.querySelectorAll('[data-in]').forEach(b => b.onclick = () => { $('#start').value = toLocalInput(new Date(Date.now() + b.dataset.in * 60e3)); });
    f.querySelector('[data-tomorrow]').onclick = () => { const d = new Date(); d.setDate(d.getDate() + 1); d.setHours(7, 0, 0, 0); $('#start').value = toLocalInput(d); };
    f.onsubmit = async ev => {
      ev.preventDefault();
      const btn = f.querySelector('[type=submit]');
      const body = {
        activity, level, title: $('#title').value, distanceKm: fromUnit(parseFloat($('#dist').value)),
        startsAt: new Date($("#start").value).toISOString(), description: $("#desc").value,
        route: pending?.route || null,
        maxPeople: size, official, prize: $('#prize')?.value || '', squadId: squad?.id || null,
      };
      if (!activity) return ($('#err').textContent = 'Choose walk or run.');
      if (!level && !official) { $('#levelRow')?.scrollIntoView({ behavior: 'smooth', block: 'center' }); return ($('#err').textContent = activity === 'walk' ? 'Choose a walking pace.' : 'Choose a runner level.'); }
      if (!body.title.trim()) return ($('#err').textContent = 'Give your event a name.');
      if (isNaN(Date.parse($('#start').value))) return ($('#err').textContent = 'Pick a start time.');
      btn.disabled = true;
      try {
        const res = await api("/events", body);
        dropPending();
        location.hash = '#/e/' + res.event.id;
      } catch (e) { $('#err').textContent = e.message; btn.disabled = false; }
    };
  };
  render();
  onUnitChange = render;
}

// =====================================================================
// EVENT VIEW (join → wait → move together → finish)
// =====================================================================
function viewEvent(eventId) {
  let ev = null;
  let lastPhase = null;
  let connected = false;
  let cheerTarget = 'all';
  const distKey = 'pm:dist:' + eventId;
  const fixKey = 'pm:fix:' + eventId; // last accepted GPS point, for catch-up after the page was closed

  // tracking session
  const S = { tracking: false, total: 0, paused: false, watchId: null,
    last: null, simTimer: null, simSpeed: 0, gps: { cls: "", text: "" }, sentTotal: -1, sending: false, wakeLock: null,
    route: store.get("pm:route:" + eventId, []),   // my full route (only shown to me)
    start: store.get("pm:start:" + eventId, null), // where I started: the 200 m around it is never shared
    pending: [] };                                // shareable points not yet sent

  const myP = () => (currentUser && ev ? ev.participants.find(p => p.userId === currentUser.id) || null : null);
  const myId = () => myP()?.id;
  const mySpec = () => (currentUser && ev ? (ev.spectators || []).find(s => s.userId === currentUser.id) || null : null);
  const meCheer = () => myP()?.id || mySpec()?.id; // who I am when cheering (taking part or watching)
  const isHost = () => !!myP()?.isHost && !ev.official;
  function phase() {
    const p = myP();
    if (!p && mySpec()) return statusOf(ev) === 'ended' ? 'ended' : 'watching';
    if (!p) { const st = statusOf(ev); return st === 'ended' ? 'ended' : st === 'live' ? 'closed' : (!ev.official && ev.participants.length >= (ev.maxPeople || 4)) ? 'full' : 'join'; }
    if (p.finishedAt) return "finished";
    if (p.endedAt) return "stopped";
    if (p.startedAt) return "active";
    if (statusOf(ev) === "ended") return "ended";
    return 'waiting';
  }

  app.innerHTML = '<p class="muted">Loading event…</p>';

  // ---- live connection ----
  // Server-Sent Events first. Some proxies/tunnels (e.g. Cloudflare quick tunnels) buffer
  // event streams, so if nothing arrives within a few seconds we fall back to polling.
  let es = new EventSource(`/api/events/${eventId}/stream`);
  let pollTimer = null, gotStreamMsg = false;
  const notFound = () => { app.innerHTML = '<div class="empty">This event doesn\'t exist. <a href="#/">See all events</a></div>'; };
  es.onopen = () => { connected = true; renderConn(); };
  es.onerror = () => {
    connected = false; renderConn();
    if (!ev) { fetch(`/api/events/${eventId}`).then(r => { if (r.status === 404) { es?.close(); notFound(); } }); }
  };
  es.onmessage = m => { gotStreamMsg = true; handleMsg(JSON.parse(m.data)); };
  const fallbackTimer = setTimeout(() => { if (!gotStreamMsg) startPolling(); }, 5000);

  function startPolling() {
    es?.close(); es = null;
    const poll = async () => {
      try {
        const r = await fetch(`/api/events/${eventId}`, { cache: 'no-store' });
        if (r.status === 404) { clearInterval(pollTimer); return ev ? handleMsg({ type: 'deleted' }) : notFound(); }
        const fresh = await r.json();
        if (!connected) { connected = true; renderConn(); }
        if (!ev) return handleMsg({ type: 'snapshot', event: fresh });
        if (fresh.hostName !== ev.hostName) handleMsg({ type: 'host', hostName: fresh.hostName });
        if (fresh.endedAt && !ev.endedAt) handleMsg({ type: "ended", endedAt: fresh.endedAt });
        for (const old of ev.participants) {
          if (!fresh.participants.some(p => p.id === old.id) && old.id !== myId()) handleMsg({ type: 'left', participantId: old.id, name: old.name });
        }
        for (const p of fresh.participants) {
          const old = ev.participants.find(x => x.id === p.id);
          if (!old || old.lastUpdate !== p.lastUpdate || old.status !== p.status || old.distanceKm !== p.distanceKm) handleMsg({ type: 'participant', participant: p });
        }
        const seen = new Set(ev.cheers.map(c => c.id));
        for (const c of fresh.cheers) if (!seen.has(c.id)) handleMsg({ type: 'cheer', cheer: c });
        for (const [pid, pts] of Object.entries(fresh.routes || {})) {
          const have = ev.routes?.[pid]?.length || 0;
          if (pts.length > have) handleMsg({ type: 'route', participantId: pid, points: pts.slice(have) });
        }
      } catch { if (connected) { connected = false; renderConn(); } }
    };
    poll();
    pollTimer = setInterval(poll, 2500);
  }

  function handleMsg(msg) {
    if (msg.type === 'snapshot') {
      ev = msg.event;
      fullRender();
      resumeIfNeeded();
    } else if (msg.type === 'participant' && ev) {
      const i = ev.participants.findIndex(p => p.id === msg.participant.id);
      const prev = i >= 0 ? ev.participants[i] : null;
      if (i >= 0) ev.participants[i] = msg.participant; else ev.participants.push(msg.participant);
      announce(prev, msg.participant);
      update();
      if (!prev) renderMap();
      if (!prev || (!(prev.finishedAt || prev.endedAt) && (msg.participant.finishedAt || msg.participant.endedAt))) renderCheerBox(); // keep the cheer list to people still going
    } else if (msg.type === 'cheer' && ev) {
      ev.cheers.push(msg.cheer);
      receiveCheer(msg.cheer);
      renderFeed();
    } else if (msg.type === 'route' && ev) {
      if (msg.participantId !== myId()) onRoutePoints(msg.participantId, msg.points);
      else (ev.routes ||= {})[msg.participantId] = [...(ev.routes[msg.participantId] || []), ...msg.points];
    } else if (msg.type === 'eventInfo' && ev) {
      const was = ev.activity;
      Object.assign(ev, { activity: msg.activity, level: msg.level, title: msg.title });
      const h1 = app.querySelector('h1'); if (h1) h1.textContent = ev.title;
      if (was !== ev.activity && myP()) toast(ev.activity === 'run' ? "You're running! Switched to a run 🏃" : "Slowed to a walk. Switched to a walk 🚶", 'info');
      lastPhase = null; update();
    } else if (msg.type === 'spectator' && ev) {
      ev.spectators = (ev.spectators || []).filter(s => s.id !== msg.spectator.id).concat(msg.spectator);
      if (isHost() && msg.spectator.userId !== currentUser?.id) toast(`${msg.spectator.name.split(' ')[0]} is watching`, 'info');
      renderSpectators();
    } else if (msg.type === 'spectatorLeft' && ev) {
      ev.spectators = (ev.spectators || []).filter(s => s.id !== msg.id);
      ev.callRequests = (ev.callRequests || []).filter(u => u !== msg.userId);
      if (msg.removed && msg.userId === currentUser?.id) { call?.leave(); toast(`The host removed you from ${ev.title}`, 'info'); (ev.removed ||= []).push(currentUser.id); lastPhase = null; update(); }
      renderSpectators(); renderCall();
    } else if (msg.type === 'callRequest' && ev) {
      if (!(ev.callRequests ||= []).includes(msg.userId)) ev.callRequests.push(msg.userId);
      if (isHost()) { toast(`${msg.name.split(' ')[0]} wants to join the call`, 'info'); buzz([60, 40, 60]); }
      renderCall();
    } else if (msg.type === 'callApproval' && ev) {
      ev.callRequests = (ev.callRequests || []).filter(u => u !== msg.userId);
      const sp = (ev.spectators || []).find(s => s.id === msg.spectatorId); if (sp) sp.callOk = msg.ok;
      if (msg.userId === currentUser?.id) toast(msg.ok ? 'The host let you into the call' : 'The host said not this time', 'info');
      renderSpectators(); renderCall();
    } else if (msg.type === 'left' && ev) {
      const was = ev.participants.find(p => p.id === msg.participantId);
      if (!was) return;
      if (msg.removed && msg.participantId === myId()) { stopTracking?.(); toast(`The host removed you from ${ev.title}`, 'info'); }
      ev.participants = ev.participants.filter(p => p.id !== msg.participantId);
      toast(`${msg.name || was.name} left`, 'info');
      if (cheerTarget === msg.participantId) cheerTarget = 'all';
      lastPhase = null; // refresh cheer recipients
      update();
      renderMap();
    } else if (msg.type === 'host' && ev) {
      ev.hostName = msg.hostName;
      fullRender();
    } else if (msg.type === "photo" && ev) {
      if (!album.some(x => x.id === msg.photo.id)) { album.push(msg.photo); renderAlbum(); if (msg.photo.userId !== currentUser?.id) toast(`${msg.photo.name.split(" ")[0]} added a photo`, "info"); }
    } else if (msg.type === "photoRemoved" && ev) {
      album = album.filter(x => x.id !== msg.id); renderAlbum();
    } else if (msg.type === "cheerRemoved" && ev) {
      ev.cheers = ev.cheers.filter(c => c.id !== msg.id); renderFeed();
    } else if (msg.type === "call" && ev) {
      callMembers = msg.members; if (!call?.active) renderCall();
    } else if (msg.type === "winners" && ev) {
      ev.winners = msg.winners; fullRender();
    } else if (msg.type === "ended" && ev) {
      if (ev.endedAt) return;
      ev.endedAt = msg.endedAt;
      toast(`Everyone's done. This ${ev.activity} is over.`, "info");
      fullRender();
    } else if (msg.type === 'deleted') {
      es?.close(); clearInterval(pollTimer); stopTracking();
      app.innerHTML = '<div class="empty">This event was cancelled by its host. <a href="#/">See all events</a></div>';
    }
  }

  // ---- announcements ----
  function announce(prev, p) {
    const isMe = !!myId() && p.id === myId();
    if (!prev) { if (!isMe) toast(`${p.name}${p.location ? ' from ' + p.location : ''} joined!`, 'info'); return; }
    if (isMe) return;
    if (!prev.startedAt && p.startedAt) toast(`${p.name} has started moving`, 'info');
    const half = ev.distanceKm / 2;
    if (prev.distanceKm < half && p.distanceKm >= half && !p.finishedAt) { toast(`${p.name} is halfway there`, 'info'); }
    if (!prev.finishedAt && p.finishedAt) { toast(`${p.name} finished · ${ordinal(p.finishRank)} place`); speak(`${p.name} has finished!`); buzz([80, 60, 80]); }
  }
  const cheerUser = c => (ev.participants.find(p => p.id === c.from) || (ev.spectators || []).find(s => s.id === c.from))?.userId;
  function receiveCheer(c) {
    if (!meCheer() || c.from === meCheer() || isBlocked(cheerUser(c))) return;
    if (c.to !== 'all' && c.to !== meCheer()) return;
    buzz([150, 80, 150]);
    if (c.audio) {
      toast(`${c.fromName} sent you a voice cheer`);
      if (store.get('pm:voice', true)) playVoice(c.audio, true);
      return;
    }
    toast(`${c.fromName}: ${c.message}`);
    speak(`${c.fromName} says: ${c.message.replace(/\p{Extended_Pictographic}/gu, '')}`);
  }

  // ---- voice cheer playback (queued so cheers never talk over each other) ----
  const voiceQueue = [];
  let voicePlaying = null;
  function playVoice(url, auto = false) {
    if (!auto) { voiceQueue.length = 0; voicePlaying?.pause(); voicePlaying = null; }
    voiceQueue.push({ url, auto });
    if (!voicePlaying) nextVoice();
  }
  function nextVoice() {
    const item = voiceQueue.shift();
    if (!item) { voicePlaying = null; return; }
    try { speechSynthesis?.cancel(); } catch { /* ignore */ }
    const a = new Audio(item.url);
    voicePlaying = a;
    a.onended = a.onerror = () => nextVoice();
    a.play().catch(() => {
      if (item.auto) toast('Tap Play on the voice cheer below to hear it', 'info');
      nextVoice();
    });
  }

  // ---- voice cheer recording (hold to talk, release to send) ----
  const REC_TYPES = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus'];
  const recSupported = () => window.isSecureContext && !!navigator.mediaDevices?.getUserMedia && 'MediaRecorder' in window;
  const MAX_REC_MS = 20000, MIN_REC_MS = 700;
  const R = { state: 'idle', recorder: null, stream: null, chunks: [], startedAt: 0, timer: null, cancelled: false };

  async function startRecording() {
    if (R.state !== 'idle') return;
    R.state = 'starting'; R.cancelled = false; R.chunks = [];
    setRecUi();
    try {
      R.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
    } catch (e) {
      R.state = 'idle'; setRecUi();
      toast(e.name === 'NotAllowedError' ? 'Microphone permission denied. Allow it in your browser to send voice cheers.' : 'Could not use the microphone.', 'info');
      return;
    }
    if (R.cancelled) return releaseMic();   // let go before the mic was ready
    const type = REC_TYPES.find(t => MediaRecorder.isTypeSupported(t));
    R.recorder = new MediaRecorder(R.stream, type ? { mimeType: type, audioBitsPerSecond: 32000 } : undefined);
    R.recorder.ondataavailable = e => { if (e.data.size) R.chunks.push(e.data); };
    R.recorder.onstop = finishRecording;
    R.recorder.start(250);
    R.startedAt = Date.now();
    R.state = 'recording';
    buzz(40);
    R.timer = setInterval(() => {
      if (Date.now() - R.startedAt >= MAX_REC_MS) stopRecording(false); else setRecUi();
    }, 200);
    setRecUi();
  }
  function stopRecording(cancel) {
    if (R.state === 'starting') { R.cancelled = true; R.state = 'idle'; setRecUi(); return; }
    if (R.state !== 'recording') return;
    R.cancelled = cancel || Date.now() - R.startedAt < MIN_REC_MS;
    if (R.cancelled && !cancel) toast('Keep holding the button while you talk', 'info');
    R.state = 'sending';
    clearInterval(R.timer);
    try { R.recorder.stop(); } catch { finishRecording(); }
    setRecUi();
  }
  function releaseMic() {
    R.stream?.getTracks().forEach(t => t.stop());
    R.stream = null; R.recorder = null; R.state = 'idle'; setRecUi();
  }
  async function finishRecording() {
    const duration = (Date.now() - R.startedAt) / 1000;
    const mime = (R.recorder?.mimeType || R.chunks[0]?.type || 'audio/webm').split(';')[0];
    const blob = new Blob(R.chunks, { type: mime });
    const cancelled = R.cancelled;
    R.stream?.getTracks().forEach(t => t.stop());
    R.stream = null; R.recorder = null;
    if (cancelled || !blob.size || !myId()) { R.state = 'idle'; setRecUi(); return; }
    try {
      const r = await fetch(`/api/events/${eventId}/voice`, {
        method: 'POST', body: blob,
        headers: { 'Content-Type': mime, 'X-To': cheerTarget, 'X-Duration': duration.toFixed(1) },
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || 'Could not send');
      buzz(30);
      toast('Voice cheer sent', 'info');
    } catch (e) { toast(e.message, 'info'); }
    R.state = 'idle'; setRecUi();
  }
  function setRecUi() {
    const b = $('#recBtn'), comp = $('#cpCompose'); if (!b || !comp) return;
    const rec = R.state === 'recording' || R.state === 'starting';
    comp.classList.toggle('rec', rec);
    comp.classList.toggle('sending', R.state === 'sending');
    b.disabled = R.state === 'sending';
    const secs = Math.max(0, Math.floor((Date.now() - R.startedAt) / 1000));
    const info = $('#cpRec');
    if (info) info.innerHTML = R.state === 'recording' ? `<span class="recdot"></span><b>0:${String(secs).padStart(2, '0')}</b><span>Release to send</span>`
      : R.state === 'starting' ? '<span class="recdot"></span><span>Getting microphone…</span>'
      : R.state === 'sending' ? '<span>Sending voice cheer…</span>' : '';
  }
  function wireRecorder() {
    const b = $('#recBtn'); if (!b) return;
    b.addEventListener('pointerdown', e => { e.preventDefault(); try { b.setPointerCapture(e.pointerId); } catch { /* ignore */ } startRecording(); });
    b.addEventListener('pointerup', () => stopRecording(false));
    b.addEventListener('pointercancel', () => stopRecording(true));
    b.addEventListener('contextmenu', e => e.preventDefault());
    b.addEventListener('keydown', e => { if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) { e.preventDefault(); startRecording(); } });
    b.addEventListener('keyup', e => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); stopRecording(false); } });
    setRecUi();
  }

  // ---- rendering ----
  function fullRender() {
    lastPhase = null;
    const st = statusOf(ev);
    app.innerHTML = `
      <section>
        <div class="card-top" style="margin-top:6px">
          <span class="muted small" id="conn"></span>
          <span class="badge ${st === 'live' ? 'live' : ''}" id="stBadge"></span>
        </div>
        ${ev.official ? '<div class="offhead" style="margin-top:4px"><span class="badge official">Official</span><span class="muted small">Open to everyone, worldwide</span></div>' : ''}
        <div style="margin-top:6px">${modePill('online', ' · everyone joins from where they are')}${ev.squadId ? ` <a class="squadpill" href="#/s/${encodeURIComponent(ev.squadId)}">${ic('users')} ${esc(ev.squadName || 'Squad')} only</a>` : ''}</div>
        <h1>${esc(ev.title)}</h1>
        <div class="meta" style="margin-top:0">
          <span>${levelTag(ev)}${LEVELS[ev.activity]?.[ev.level] ? ` <span class="muted small">${esc(LEVELS[ev.activity][ev.level].hint)}</span>` : ''}</span>
          <span>${ic('route')}<b id="targetDist"></b></span>
          <span>${ic('clock')}${esc(fmtWhen(ev.startsAt))}</span>
          <span>${ic('user')}Hosted by ${esc(ev.hostName)}${sampleTag(ev)}</span>
          <span id="peopleCount">${ic('users')}${peopleText(ev, ev.participants.length)}</span>${spotsTag(ev, ev.participants.length)}
        </div>
        ${ev.description ? `<p>${esc(ev.description)}</p>` : ''}
        ${ev.official && ev.prize ? `<div class="prize big">${ic('trophy')}<div><b>Prizes</b><span>${esc(ev.prize)}</span></div></div>` : ''}
        ${ev.winners?.length ? `<div class="card winners"><h3 style="margin:0 0 6px">Winners</h3>${ev.winners.map(w => `
          <div class="person"><span class="rank r${w.place}">${w.place}</span><div class="pbody"><b>${esc(w.name)}</b><span class="muted small">${esc(w.location || '')}</span></div>
            <span class="pcount"><b>${fmtDur(w.timeMs)}</b></span></div>`).join('')}</div>` : ''}
      </section>
      <div id="phase" style="margin-top:14px"></div>
      ${ev.plannedRoute ? plannedRouteCard() : ""}
      <h2 class="h2row">Progress <span class="muted small" id="progSub"></span></h2>
      <div id="racers" class="pcards"></div>
      <div id="specBox"></div>
      <div id="albumBox"></div>
      <div id="callBox"></div>
      <div id="cheerBox"></div>
      <h2>Invite people</h2>
      <div class="card invitecard">
        <p class="muted small" style="margin:0 0 12px">${isSolo(ev) ? "It's a solo " + ev.activity + ", so share it and friends can watch and cheer you on." : "Anyone, anywhere, can join and set off at the same time as you."}</p>
        <div class="sharegrid">
          ${currentUser ? `<button class="shr pm" id="shPm"><span class="shr-logo"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M3 17l5-10 4 7 3-4 6 9"/></svg></span><span>PaceMates</span></button>` : ''}
          <a class="shr wa" id="shWa" target="_blank" rel="noopener">${ic('whatsapp')}<span>WhatsApp</span></a>
          <a class="shr sms" id="shSms">${ic('chat')}<span>Messages</span></a>
          <a class="shr mail" id="shMail">${ic('mail')}<span>Email</span></a>
          <button class="shr copy" id="shCopy">${ic('link')}<span>Copy link</span></button>
          <button class="shr more" id="shMore" hidden>${ic('share')}<span>More…</span></button>
        </div>
        ${currentUser && (myP() || ev.official) && ["upcoming", "soon"].includes(statusOf(ev)) ? `
        <div class="invapp">
          <b class="invapp-h">Invite on PaceMates</b>
          <div class="invsugg" id="invSugg"><p class="muted small" style="margin:0">Loading your friends…</p></div>
          <div class="invsearch">${ic('search')}<input id="evInvite" placeholder="Search for anyone by name" autocomplete="off"></div>
          <div id="evInviteRes" class="invres"></div>
        </div>` : currentUser && !myP() && ["upcoming", "soon"].includes(statusOf(ev)) ? '<p class="muted small" style="margin:14px 0 0">Join to invite your PaceMates friends directly.</p>' : ''}
      </div>
      <p class="evfoot"><a class="backbtn" href="#/"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg><span>All events</span></a>${currentUser && ev.hostUserId !== currentUser.id && !ev.official ? '<button class="textbtn small" id="repEv">Report event</button>' : ''}</p>`;
    $('#repEv')?.addEventListener('click', () => pmReport({ kind: 'event', targetId: eventId, what: 'this event' }));
    wireInvite();
    renderConn();
    update();
    renderFeed();
    resetMap(M.open);
    renderMap();
    renderCall();
    loadAlbum();
    if ((myP() || mySpec()) && !ev.official && !callPeek) { callPeek = true; api(`/events/${eventId}/call`).then(r => { callMembers = r.members; renderCall(); }).catch(() => {}); }
  }

  // ---- group voice call ----
  let call = null, callMembers = [], callPeek = false;
  function renderCall() {
    const box = $('#callBox'); if (!box || !ev) return;
    const sp = mySpec();
    if ((!myP() && !sp) || ev.official || statusOf(ev) === 'ended') { box.innerHTML = ''; return; }
    const requests = isHost() ? (ev.spectators || []).filter(s => (ev.callRequests || []).includes(s.userId)) : [];
    const reqHtml = requests.length ? `<div class="callreqs">${requests.map(s => `<div class="callreq"><span class="avatar sm">${esc(initialsOf(s.name))}</span><span><b>${esc(s.name)}</b><span class="muted small">is watching and wants to join the call</span></span>
      <button class="btn sm" data-approve="${s.id}">Let in</button><button class="btn secondary sm" data-decline="${s.id}">No</button></div>`).join('')}</div>` : '';
    if (sp && !sp.callOk) {
      const asked = (ev.callRequests || []).includes(currentUser.id);
      box.innerHTML = `<div class="card callcard"><div class="card-top"><div><b>${ic('phone')} Group call</b><div class="muted small">${callMembers.length ? `${callMembers.length} in the call` : 'Talk to them while they move'}</div></div></div>
        ${asked ? '<div class="callwait"><span class="spin"></span>Waiting for the host to let you in…</div>' : `<button class="btn big callbtn" id="callAsk">${ic('phone')} Ask to join the call</button><p class="muted small" style="margin:6px 0 0">Spectators need the host's OK to join.</p>`}</div>`;
      $('#callAsk')?.addEventListener('click', async e => { e.target.disabled = true; try { await api(`/events/${eventId}/call`, { action: 'request' }); (ev.callRequests ||= []).push(currentUser.id); renderCall(); } catch (err) { toast(err.message, 'info'); e.target.disabled = false; } });
      return;
    }
    setTimeout(() => {
      box.querySelectorAll('[data-approve], [data-decline]').forEach(b => b.onclick = async () => {
        b.disabled = true;
        try { await api(`/events/${eventId}/call`, { action: 'approve', spectatorId: b.dataset.approve || b.dataset.decline, ok: !!b.dataset.approve }); }
        catch (err) { toast(err.message, 'info'); b.disabled = false; }
      });
    }, 0);
    const inCall = call?.active;
    const people = inCall ? call.members : callMembers;
    const others = people.filter(m => !inCall || m.pid !== call.me);
    const stateText = { connected: '', connecting: 'connecting…', new: 'connecting…', disconnected: 'reconnecting…', failed: "couldn't connect" };
    box.innerHTML = reqHtml + `<div class="card callcard ${inCall ? 'live' : ''}">
      <div class="card-top"><div><b>${ic('phone')} Group call</b>
        <div class="muted small">${inCall ? (others.length ? `Talking with ${others.length} ${others.length === 1 ? 'person' : 'people'}` : 'Waiting for others to join…') : people.length ? `${people.length} in the call` : 'Talk to each other while you move'}</div></div>
        ${inCall ? '<span class="badge live">LIVE</span>' : ''}</div>
      ${people.length ? `<div class="callpeople">${people.map(m => {
        const me = inCall && m.pid === call.me, st = inCall ? call.stateOf(m.pid) : '';
        return `<span class="callperson ${me && call.muted ? 'muted' : ''}"><span class="avatar">${esc(initialsOf(m.name))}</span><span>${esc(me ? 'You' : m.name.split(' ')[0])}<small>${me ? (call.muted ? 'muted' : '') : (stateText[st] ?? '')}</small></span></span>`;
      }).join('')}</div>` : ''}
      ${inCall
        ? `<div class="callbtns"><button class="btn secondary" id="callMute">${ic(call.muted ? 'micoff' : 'mic')} ${call.muted ? 'Unmute' : 'Mute'}</button><button class="btn danger" id="callLeave">${ic('phoneoff')} Leave</button></div>`
        : `<button class="btn big callbtn" id="callJoin">${ic('phone')} Join call</button><p class="muted small" style="margin:6px 0 0">Use headphones so others don't hear an echo.</p>`}
    </div>`;
    $('#callJoin')?.addEventListener('click', async e => {
      e.target.disabled = true;
      call = call || new GroupCall(eventId, renderCall);
      try { await call.join(); keepAwake(); }
      catch (err) { toast(err.name === 'NotAllowedError' ? 'Microphone permission denied. Allow it to join the call.' : err.message, 'info'); e.target.disabled = false; }
    });
    $('#callMute')?.addEventListener('click', () => call.toggleMute());
    $('#callLeave')?.addEventListener('click', () => call.leave());
  }

  // ---- planned route (hosted from Explore) ----
  let EG = null;            // RouteGuide while following the planned route
  let guideChecked = false; // decided whether I'm near enough to follow it
  function plannedRouteCard() {
    const r = ev.plannedRoute;
    return `
      <h2>Planned route</h2>
      <div class="card">
        <b>${esc(r.title)}</b> <span class="muted small">${esc(r.themeLabel || '')}</span>
        <p class="muted small" style="margin:4px 0 0">${fmtDist(r.distanceM / 1000, 1)} from ${esc(r.startLabel)} · shown as a dashed line on each route map</p>
        ${r.stops.length ? `<ol class="stops">${r.stops.map(s => `<li><b>${esc(s.name)}</b>${s.kind ? ` <span class="muted small">· ${esc(s.kind)}</span>` : ''}${s.about ? `<p>${esc(RouteGuide.firstSentence(s.about))}</p>` : ''}</li>`).join('')}</ol>` : ''}
        <p class="muted small" style="margin:0">Near the start? You'll get spoken directions and hear about each place as you pass. Somewhere else? Just do the same distance wherever you are.</p>
      </div>`;
  }
  function guideUpdate(lat, lon) {
    const r = ev?.plannedRoute;
    if (!r || !S.tracking) return;
    if (!guideChecked) {
      guideChecked = true;
      // follow along only if I'm close to the planned route's start
      const g = new RouteGuide(r, { activity: ev.activity, progressUpdates: false });
      if (g.distanceTo([lat, lon], { lat: r.line[0][0], lon: r.line[0][1] }) > 1500) {
        toast(`You're not near the planned route, so do ${fmtDist(ev.distanceKm, 1)} your own way.`, 'info');
        return;
      }
      EG = g;
      EG.intro();
    }
    if (!EG) return;
    const s = EG.update(lat, lon);
    const b = $('#evBanner');
    if (b) {
      b.hidden = false;
      $('#evNext').textContent = s.finished ? 'End of the planned route' : s.next ? s.next.text : 'Follow the route line';
      $('#evIn').textContent = s.next && !s.finished ? RouteGuide.inText(s.next.inM) : '';
    }
  }

  // ---- invite: share to other apps, or invite friends inside PaceMates ----
  const invitedNow = new Set();
  function wireInvite() {
    const url = `${location.origin}/#/e/${eventId}`;
    const what = `${fmtDist(ev.distanceKm, 1)} ${ev.activity}`;
    const text = `Join me online for "${ev.title}" on PaceMates: a ${what}, ${fmtWhen(ev.startsAt)}. It's an online ${ev.activity}: wherever you are, we set off at the same time and cheer each other on.`;
    const wa = $('#shWa'), sms = $('#shSms'), mail = $('#shMail');
    if (wa) wa.href = 'https://wa.me/?text=' + encodeURIComponent(text + ' ' + url);
    if (sms) sms.href = 'sms:' + (/iPhone|iPad|Mac/.test(navigator.userAgent) ? '&' : '?') + 'body=' + encodeURIComponent(text + ' ' + url);
    if (mail) mail.href = 'mailto:?subject=' + encodeURIComponent(`Join me online: ${ev.title}`) + '&body=' + encodeURIComponent(text + '\n\n' + url);
    $('#shCopy')?.addEventListener('click', async e => {
      const b = e.currentTarget;
      try { await navigator.clipboard.writeText(url); } catch { const t = document.createElement('textarea'); t.value = url; document.body.appendChild(t); t.select(); try { document.execCommand('copy'); } catch { /* ignore */ } t.remove(); }
      b.classList.add('done'); b.querySelector('span').textContent = 'Copied!'; setTimeout(() => { b.classList.remove('done'); b.querySelector('span').textContent = 'Copy link'; }, 1800);
    });
    $('#shPm')?.addEventListener('click', () => shareInApp());
    if (navigator.share && $('#shMore')) { $('#shMore').hidden = false; $('#shMore').onclick = () => navigator.share({ title: ev.title, text, url }).catch(() => {}); }
    const invite = async (uid, name, btn) => {
      btn.disabled = true;
      try { await api('/dm', { to: uid, eventId }); invitedNow.add(uid); btn.innerHTML = `${ic('check')} Invited`; btn.classList.add('done'); toast(`Invite sent to ${name}`, 'info'); }
      catch (err) { toast(err.message, 'info'); btn.disabled = false; }
    };
    peoplePicker('#evInvite', '#evInviteRes', 'Invite', async u => { await api('/dm', { to: u.id, eventId }); invitedNow.add(u.id); toast(`Invite sent to ${u.name}`, 'info'); });
    // suggestions: people you go out with most, then people you've messaged
    const box = $('#invSugg'); if (!box) return;
    Promise.all([api('/profile').catch(() => ({})), api('/dm').catch(() => ({}))]).then(([p, d]) => {
      const inEvent = new Set(ev.participants.map(x => x.userId));
      const seen = new Set(), people = [];
      for (const b of p.buddies || []) if (!seen.has(b.userId)) { seen.add(b.userId); people.push({ id: b.userId, name: b.name, why: `${b.count} together` }); }
      for (const c of d.conversations || []) if (!seen.has(c.userId)) { seen.add(c.userId); people.push({ id: c.userId, name: c.name, why: 'Messaged' }); }
      const list = people.filter(x => x.id !== currentUser.id).slice(0, 10);
      if (!list.length) { box.innerHTML = '<p class="muted small" style="margin:0">People you walk or run with, or message, will show up here. Search below to find anyone.</p>'; return; }
      box.innerHTML = list.map(x => { const inIt = inEvent.has(x.id), done = invitedNow.has(x.id);
        return `<div class="invp"><span class="avatar">${esc(initialsOf(x.name))}</span><b>${esc(x.name.split(' ')[0])}</b><span class="muted small">${esc(x.why)}</span>
          ${inIt ? '<span class="invp-in">Already in</span>' : `<button class="invp-btn ${done ? 'done' : ''}" data-inv="${x.id}" data-name="${esc(x.name)}" ${done ? 'disabled' : ''}>${done ? `${ic('check')} Invited` : 'Invite'}</button>`}</div>`; }).join('');
      box.querySelectorAll('[data-inv]').forEach(b => b.onclick = () => invite(b.dataset.inv, b.dataset.name, b));
    });
  }

  // ---- send this event to friends inside PaceMates (works whether or not you've joined) ----
  async function shareInApp() {
    const wrap = document.createElement('div');
    wrap.className = 'sheetwrap';
    wrap.innerHTML = `<div class="sheet-bg"></div><div class="sheetx sharesheet" role="dialog" aria-modal="true" aria-labelledby="shTitle2"><span class="sh-grab" aria-hidden="true"></span>
      <h3 id="shTitle2">Send to a friend</h3><p>${esc(ev.title)} · ${esc(fmtWhen(ev.startsAt))}</p>
      <div class="invsearch">${ic('search')}<input id="shQ" placeholder="Search for anyone by name" autocomplete="off"></div>
      <div class="shlist" id="shList"><p class="muted small">Loading your friends…</p></div>
      <div class="sh-btns"><button class="sh-cancel">Done</button></div></div>`;
    document.body.appendChild(wrap);
    requestAnimationFrame(() => wrap.classList.add('in'));
    const close = () => { wrap.classList.remove('in'); setTimeout(() => wrap.remove(), 220); };
    wrap.querySelector('.sheet-bg').onclick = close; wrap.querySelector('.sh-cancel').onclick = close;
    const inEvent = new Set(ev.participants.map(x => x.userId));
    const row = x => `<div class="person"><div class="avatar">${esc(initialsOf(x.name))}</div><div class="pbody"><b>${esc(x.name)}</b><span class="muted small">${esc(x.why || x.location || '')}</span></div>
      ${invitedNow.has(x.id) ? `<button class="invp-btn done" disabled>${ic('check')} Sent</button>` : `<button class="invp-btn" data-send="${x.id}" data-name="${esc(x.name)}">${inEvent.has(x.id) ? 'Send' : 'Send'}</button>`}</div>`;
    const wireRows = box => box.querySelectorAll('[data-send]').forEach(b => b.onclick = async () => {
      b.disabled = true;
      try {
        const r = await api('/dm', { to: b.dataset.send, eventId });
        invitedNow.add(b.dataset.send);
        b.innerHTML = `${ic('check')} Sent`; b.classList.add('done');
        toast(`${r.kind === 'invite' ? 'Invite' : 'Shared'} sent to ${b.dataset.name}`, 'info');
      } catch (err) { toast(err.message, 'info'); b.disabled = false; }
    });
    // friends first: people you go out with, then people you've messaged
    const [p, d] = await Promise.all([api('/profile').catch(() => ({})), api('/dm').catch(() => ({}))]);
    const seen = new Set([currentUser.id]), friends = [];
    for (const b of p.buddies || []) if (!seen.has(b.userId)) { seen.add(b.userId); friends.push({ id: b.userId, name: b.name, why: `${b.count} together${inEvent.has(b.userId) ? ' · already in' : ''}` }); }
    for (const c of d.conversations || []) if (!seen.has(c.userId)) { seen.add(c.userId); friends.push({ id: c.userId, name: c.name, why: 'Messaged' + (inEvent.has(c.userId) ? ' · already in' : '') }); }
    const list = wrap.querySelector('#shList');
    const showFriends = () => { list.innerHTML = friends.length ? '<p class="shlabel">Your PaceMates</p>' + friends.slice(0, 12).map(row).join('') : '<p class="muted small">Search above to find someone. People you walk or run with, or message, will appear here.</p>'; wireRows(list); };
    showFriends();
    let t = null;
    wrap.querySelector('#shQ').oninput = e => {
      clearTimeout(t);
      const q = e.target.value.trim();
      if (q.length < 2) return showFriends();
      t = setTimeout(async () => {
        const { users } = await api('/users/search?q=' + encodeURIComponent(q)).catch(() => ({ users: [] }));
        list.innerHTML = users.length ? users.map(u => row({ ...u, why: u.location + (inEvent.has(u.id) ? ' · already in' : '') })).join('') : '<p class="muted small">No one found.</p>';
        wireRows(list);
      }, 250);
    };
  }

  // ---- route map: one person's route at a time, shown inside their progress card ----
  let M = { map: null, wrap: null, open: undefined, picked: false, line: null, casing: null, head: null, tail: null, plan: null, fitted: false };
  const colorFor = pid => pid === myId() ? PMap.color('--me') : PALETTE[Math.max(0, ev.participants.findIndex(p => p.id === pid)) % PALETTE.length];
  const routeOf = pid => (pid === myId() && S.route.length ? S.route : (ev.routes?.[pid] || []));
  function resetMap(open) {
    M.map?.remove();
    M.wrap?.remove();
    document.querySelectorAll('#racers .pc-map').forEach(w => w.remove()); // never leave an empty map frame behind
    M = { map: null, wrap: null, open, picked: M.picked, line: null, casing: null, head: null, tail: null, plan: null, kms: [], fitted: false };
  }
  function mapWrap() {
    if (!M.wrap) {
      M.wrap = document.createElement('div');
      M.wrap.className = 'pc-map';
      M.wrap.innerHTML = `<div class="pc-mapbox"><div class="map clean"></div><button class="map-recenter" hidden>${ic('locate')} Re-centre</button></div><div class="pc-mapnote"><span class="mk"><i class="mk-now"></i>Now</span><span class="mk"><i class="mk-km">1</i>${unit === 'mi' ? 'Miles' : 'Km'}</span><span class="mk">${ic('lock')} Start area hidden</span></div><p class="pc-mapwho"></p>`;
    }
    return M.wrap;
  }
  // who to show when the page opens: you, else whoever has gone furthest with a route
  function defaultOpen() {
    if (myId() && routeOf(myId()).length) return myId();
    return sortedRacers().find(p => routeOf(p.id).length)?.id || null;
  }
  function renderMap() {
    if (!ev) return;
    if (!M.picked && (M.open === undefined || (M.open === null && defaultOpen()))) { M.open = defaultOpen(); if (M.open) renderRacers(); }
    const el = M.wrap?.isConnected ? M.wrap.querySelector('.map') : null; if (!el || !M.open) return;
    if (!M.map) {
      M.map = PMap.create(el, { minimal: true }); if (!M.map) return;
      M.follow = true;
      const stopFollow = () => { if (!M.follow) return; M.follow = false; const b = M.wrap.querySelector('.map-recenter'); if (b) b.hidden = false; };
      ['pointerdown', 'wheel', 'touchstart'].forEach(t => el.addEventListener(t, stopFollow, { passive: true }));
      const rb = M.wrap.querySelector('.map-recenter');
      if (rb) rb.onclick = () => { M.follow = true; rb.hidden = true; M.fitted = false; focusMap(); };
    }
    if (ev.plannedRoute && !M.plan) M.plan = PMap.line(M.map, ev.plannedRoute.line, PMap.color('--muted'), { weight: 3, opacity: .7, dash: '2 8' });
    drawRoute(M.open);
    const note = M.wrap.querySelector('.pc-mapwho'), p = ev.participants.find(x => x.id === M.open);
    if (note && p) note.textContent = routeOf(p.id).length ? `${M.open === myId() ? 'Your' : p.name.split(' ')[0] + "'s"} route${p.location ? ' in ' + p.location : ''}` : 'No route yet: it appears once they start moving';
    if (!M.fitted) focusMap();
  }
  function drawRoute(pid) {
    if (!M.map || pid !== M.open) return;
    const pts = routeOf(pid);
    if (!pts.length) return;
    const c = colorFor(pid), live = (() => { const p = ev.participants.find(x => x.id === pid); return p && p.startedAt && !p.finishedAt && !p.endedAt; })();
    if (!M.line) {
      M.casing = PMap.line(M.map, pts, PMap.color('--tiles') === 'dark' ? '#0b0d10' : '#ffffff', { weight: 12, opacity: .85 });
      M.line = PMap.line(M.map, pts, c, { weight: 6, opacity: 1 });
      M.tail = L.circleMarker(pts[0], { radius: 5, color: c, weight: 3, fillColor: PMap.color('--surface'), fillOpacity: 1 }).addTo(M.map);
      M.head = L.marker(pts[pts.length - 1], { icon: L.divIcon({ className: 'map-me', html: `<span class="mm ${live ? 'live' : ''}" style="--c:${c}"></span>`, iconSize: [22, 22], iconAnchor: [11, 11] }) }).addTo(M.map);
    } else {
      M.casing.setLatLngs(pts); M.line.setLatLngs(pts); M.head.setLatLng(pts[pts.length - 1]);
    }
    drawKms(pid, pts, c);
  }
  // a numbered marker at every km (or mile) along the route, counted from where they really started
  function drawKms(pid, pts, c) {
    (M.kms || []).forEach(m => m.remove()); M.kms = [];
    const step = unit === 'mi' ? KM_PER_MI * 1000 : 1000;
    let shown = 0; for (let i = 1; i < pts.length; i++) shown += haversine(pts[i - 1][0], pts[i - 1][1], pts[i][0], pts[i][1]);
    const p = ev.participants.find(x => x.id === pid);
    const total = Math.max(shown, ((pid === myId() ? displayKm(p) : p?.distanceKm) || 0) * 1000);
    let along = total - shown; // the hidden start area comes before the first point we can show
    let next = Math.ceil((along + 1) / step) * step;
    for (let i = 1; i < pts.length && M.kms.length < 60; i++) {
      const d = haversine(pts[i - 1][0], pts[i - 1][1], pts[i][0], pts[i][1]);
      while (along + d >= next) {
        const t = (next - along) / d, lat = pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * t, lon = pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * t;
        M.kms.push(L.marker([lat, lon], { interactive: false, icon: L.divIcon({ className: 'map-km', html: `<span style="--c:${c}">${Math.round(next / step)}</span>`, iconSize: [20, 20], iconAnchor: [10, 10] }) }).addTo(M.map));
        next += step;
      }
      along += d;
    }
  }
  // follow without jumping: only move when they're about to leave the view, and then show the whole route
  function keepInView(latlng) {
    if (!M.follow || !M.map || !M.line) return;
    if (!M.map.getBounds().pad(-0.18).contains(latlng)) M.map.fitBounds(M.line.getBounds(), { padding: [36, 36], maxZoom: 17, animate: true });
  }
  function focusMap() {
    if (!M.map) return;
    const layers = M.line ? [M.line] : M.plan ? [M.plan] : [];
    if (!layers.length) return;
    PMap.fit(M.map, layers, 17);
    M.fitted = true;
  }
  function openRoute(pid) {
    M.picked = true;
    const next = M.open === pid ? null : pid;
    resetMap(next);
    renderRacers();
    renderMap();
  }
  function onRoutePoints(pid, pts) {
    if (!ev) return;
    ev.routes ||= {};
    (ev.routes[pid] ||= []).push(...pts);
    if (pid !== M.open) { if (!M.open && !M.picked) renderMap(); return; }
    if (!M.line) { M.fitted = false; renderMap(); } else { drawRoute(pid); keepInView(pts[pts.length - 1]); }
  }
  function renderConn() {
    const el = $('#conn'); if (!el) return;
    el.innerHTML = connected ? '<span class="dot ok" style="display:inline-block"></span> Live connection' : '<span class="dot err" style="display:inline-block"></span> Reconnecting…';
  }

  function renderSpectators() {
    const box = $('#specBox'); if (!box || !ev) return;
    const list = ev.spectators || [];
    if (!list.length) { box.innerHTML = ''; return; }
    box.innerHTML = `<div class="card specrow"><div class="spec-h"><b>${ic('users')} Watching</b><span class="muted small">${list.length} cheering from the sidelines</span></div>
      <div class="spec-list">${list.map(s => `<span class="spec ${s.userId === currentUser?.id ? 'me' : ''}"><span class="avatar sm">${esc(initialsOf(s.name))}</span><span class="spec-n">${s.userId === currentUser?.id ? 'You' : esc(s.name.split(' ')[0])}${s.callOk ? ` ${ic('phone')}` : ''}</span>
        ${isHost() && s.userId !== currentUser?.id ? `<button class="spec-x" data-rmspec="${s.id}" aria-label="Remove ${esc(s.name)}">✕</button>` : ''}</span>`).join('')}</div></div>`;
    box.querySelectorAll('[data-rmspec]').forEach(b => b.onclick = async () => {
      const s = list.find(x => x.id === b.dataset.rmspec); if (!s) return;
      if (!await pmSheet({ icon: 'leave', tone: 'danger', title: `Remove ${s.name}?`, text: `They'll stop watching and can't come back to this ${ev.activity}, as a spectator or to take part.`, ok: 'Remove', cancel: 'Keep them' })) return;
      try { await api(`/events/${eventId}/remove`, { participantId: s.id }); toast(`${s.name} was removed`, 'info'); } catch (err) { toast(err.message, 'info'); }
    });
  }
  async function watch() {
    try { await api(`/events/${eventId}/watch`, {}); ev = await api(`/events/${eventId}`); lastPhase = null; update(); renderSpectators(); renderCall(); toast("You're watching. Cheer them on!", 'info'); }
    catch (err) { toast(err.message, 'info'); }
  }
  function update() {
    if (!ev || !$('#phase')) return;
    const ph = phase();
    if (ph !== lastPhase) {
      lastPhase = ph; renderPhase(ph); renderCheerBox();
      const inv = document.querySelector('.invitecard'); // nothing to invite people to once it's over
      if (inv) { const over = statusOf(ev) === 'ended'; inv.hidden = over; if (inv.previousElementSibling?.tagName === 'H2') inv.previousElementSibling.hidden = over; }
    }
    tick();
    renderRacers();
    renderSpectators();
  }

  function renderPhase(ph) {
    const box = $('#phase');
    const p = myP();
    if (ph === 'ended') {
      box.innerHTML = '<div class="empty">This event has finished. <a href="#/new">Host your own</a></div>';
    } else if (ph === 'full') {
      box.innerHTML = `<div class="card watchcard"><b>${isSolo(ev) ? `${esc(ev.hostName.split(' ')[0])} is going solo` : `This ${ev.activity} is full`}</b><span class="muted small">${isSolo(ev) ? `It's a solo ${ev.activity}, but you can follow along and cheer them on.` : `${ev.maxPeople || 4} people max. You can still follow along and cheer them on.`}</span>${currentUser ? `<button class="btn big" data-watch>${ic('users')} Watch &amp; cheer</button>` : `<a class="btn big" href="#/signin?next=${encodeURIComponent('/e/' + eventId)}">Sign in to watch</a>`}</div>`;
    } else if (ph === 'closed') {
      box.innerHTML = `<div class="card watchcard"><span class="badge live">LIVE</span><b>This ${ev.activity} is under way</b><span class="muted small">Joining has closed, but you can watch, cheer everyone on, and ask to join their group call.</span>${currentUser ? `<button class="btn big" data-watch>${ic('users')} Watch &amp; cheer</button>` : `<a class="btn big" href="#/signin?next=${encodeURIComponent('/e/' + eventId)}">Sign in to watch</a>`}</div>`;
    } else if (ph === 'join') {
      if (!currentUser) {
        box.innerHTML = `
          <div class="card">
            <h3 style="margin-top:0">Join this ${ev.activity}</h3>
            <p class="muted">Sign in or create a free account to join. Your name and location come from your account.</p>
            <div class="seg">
              <a class="btn" href="#/signin?next=${encodeURIComponent('/e/' + eventId)}">Sign in</a>
              <a class="btn secondary" href="#/signup?next=${encodeURIComponent('/e/' + eventId)}">Create account</a>
            </div>
          </div>`;
        return;
      }
      box.innerHTML = `
        <div class="card">
          <h3 style="margin-top:0">Join this ${ev.activity}</h3>
          <p class="muted small">Joining as <b>${esc(currentUser.name)}</b> · ${esc(currentUser.location)}</p>
          <p class="error" id="jerr"></p>
          <button class="btn big" id="joinBtn">Join, starts ${esc(fmtWhen(ev.startsAt))}</button>
          ${currentUser ? `<button class="btn secondary watchbtn" data-watch>${ic('users')} Watch &amp; cheer instead</button>` : ''}
        </div>`;
      $('#joinBtn').onclick = async () => {
        $('#joinBtn').disabled = true;
        try {
          upsertMe(await api(`/events/${eventId}/join`, {}));
          update();
          toast("You're in", 'info');
        } catch (err) { $('#jerr').textContent = err.message; $('#joinBtn').disabled = false; }
      };
    } else if (ph === 'watching') {
      const canJoinNow = ['upcoming', 'soon'].includes(statusOf(ev)) && (ev.official || ev.participants.length < (ev.maxPeople || 4));
      box.innerHTML = `<div class="card watchcard on"><span class="watch-ic">${ic('users')}</span><b>You're watching</b>
        <span class="muted small">Cheer everyone on below${ev.official ? '' : ', and ask the host if you can join the group call'}.</span>
        <div class="watch-btns">${canJoinNow ? '<button class="btn" id="specJoin">Take part instead</button>' : ''}<button class="btn secondary" id="specLeave">Stop watching</button></div></div>`;
      $('#specJoin')?.addEventListener('click', async () => { try { upsertMe(await api(`/events/${eventId}/join`, {})); ev.spectators = (ev.spectators || []).filter(s => s.userId !== currentUser.id); lastPhase = null; update(); toast("You're in", 'info'); } catch (err) { toast(err.message, 'info'); } });
      $('#specLeave')?.addEventListener('click', async () => { call?.leave(); await api(`/events/${eventId}/unwatch`, {}).catch(() => {}); ev.spectators = (ev.spectators || []).filter(s => s.userId !== currentUser.id); lastPhase = null; update(); renderCall(); });
    } else if (ph === 'waiting') {
      box.innerHTML = `
        <div class="card">
          <div class="muted" style="text-align:center">Starts in</div>
          <div class="countdown" id="cd"></div>
          <button class="btn big" id="startBtn">Start ${ev.activity === 'run' ? 'running' : 'walking'}</button>
          <p class="muted small">Distance only counts when you physically move, measured by your phone's GPS. Your route appears on the event map, but the 200 m around where you start is never shown to others.</p>
          <p class="muted small" style="margin-bottom:0">Keep PaceMates on screen for the most accurate tracking. If you close it, the distance you covered (in a straight line) is added when you come back.</p>
          ${leaveBtnHtml()}
        </div>`;
      wireLeave();
      $('#startBtn').onclick = async () => {
        $('#startBtn').disabled = true; $('#startBtn').dataset.busy = '1';
        try {
          const p2 = await api(`/events/${eventId}/start`, {});
          upsertMe(p2);
          S.total = 0; store.set(distKey, 0); clearRoute();
          startTracking();
          update();
          speak("Let's go! You're moving together now.");
        } catch (e) { toast(e.message, 'info'); $('#startBtn').disabled = false; delete $('#startBtn').dataset.busy; }
      };
    } else if (ph === 'active') {
      box.innerHTML = `
        <div class="navbanner" id="evBanner" hidden><b id="evNext"></b><span id="evIn"></span></div>
        <div class="card mystats">
          <div class="bignum" id="myDist">0.00</div>
          <div class="muted" id="myOf"></div>
          <div class="track" style="margin-top:12px"><div class="fill" id="myFill" style="background:var(--me)"></div></div>
          <div class="statgrid">
            <div><b id="myTime">0:00</b><span>Time</span></div>
            <div><b id="myPace">–</b><span>Avg pace</span></div>
            <div><b id="myLeft">–</b><span>To go</span></div>
          </div>
          <div class="gps" id="gpsState"></div>
        </div>
        <div class="card runctl" id="controls">
          <div class="rc-row">
            <button class="rc" id="voiceBtn" type="button"></button>
            <button class="rc main" id="pauseBtn" type="button"><span class="rc-c">${ic('pause')}</span><span class="rc-l">Pause</span></button>
            <button class="rc end" id="endBtn" type="button"><span class="rc-c">${ic('stop')}</span><span class="rc-l">End</span></button>
          </div>
          ${devTools ? `<details style="margin-top:14px"><summary>Testing tools (dev mode only)</summary>
            <p class="muted small">Simulate movement to try PaceMates without leaving your desk.</p>
            <div class="seg">
              <button class="chip" data-sim="0">Off</button>
              <button class="chip" data-sim="5">Walk 5 km/h</button>
              <button class="chip" data-sim="10">Run 10 km/h</button>
              <button class="chip" data-sim="40">Fast-forward</button>
            </div>
          </details>` : ''}
          ${leaveBtnHtml()}
        </div>`;
      wireLeave();
      $('#pauseBtn').onclick = () => {
        S.paused = !S.paused; S.last = null; clearFix();
        $('#pauseBtn').innerHTML = `<span class="rc-c">${ic(S.paused ? 'play' : 'pause')}</span><span class="rc-l">${S.paused ? 'Resume' : 'Pause'}</span>`;
        $('#pauseBtn').classList.toggle('paused', S.paused);
        toast(S.paused ? 'Tracking paused' : 'Tracking resumed', 'info');
      };
      const vb = $('#voiceBtn');
      const setVoice = () => { const on = store.get('pm:voice', true); vb.innerHTML = `<span class="rc-c">${ic(on ? 'volume' : 'mute')}</span><span class="rc-l">${on ? 'Voice on' : 'Voice off'}</span>`; vb.setAttribute("aria-pressed", on); vb.classList.toggle('on', on); };
      vb.onclick = () => { store.set('pm:voice', !store.get('pm:voice', true)); setVoice(); };
      setVoice();
      box.querySelectorAll('[data-sim]').forEach(b => b.onclick = () => {
        setSim(Number(b.dataset.sim));
        box.querySelectorAll('[data-sim]').forEach(x => x.classList.toggle('on', x === b));
      });
      if (!S.tracking) startTracking();
    } else if (ph === 'finished') {
      stopTracking(); clearFix();
      const time = Date.parse(p.finishedAt) - Date.parse(p.startedAt);
      box.innerHTML = `
        <div class="card celebrate">
          <div class="trophy">${ic('trophy')}</div>
          <h2 style="color:var(--text);margin:.3em 0">You did it, ${esc(p.name)}!</h2>
          <div class="statgrid">
            <div><b>${fmtDist(ev.distanceKm)}</b><span>Distance</span></div>
            <div><b>${fmtDur(time)}</b><span>Time</span></div>
            <div><b>#${p.finishRank}</b><span>To finish</span></div>
          </div>
          <p class="muted" style="margin-bottom:0">Stick around and cheer on everyone still out there.</p>
          <div class="donebtns"><button class="btn" data-sharefeed>${ic("share")} Share to your feed</button><button class="btn secondary" data-addphoto>${ic("plus")} Add photos</button></div>
          ${leaveBtnHtml()}
        </div>`;
      wireLeave();
    } else if (ph === "stopped") {
      stopTracking(); clearFix();
      const time = Date.parse(p.endedAt) - Date.parse(p.startedAt);
      box.innerHTML = `
        <div class="card">
          <h3 style="margin-top:0">${ev.open ? `Nice ${ev.activity}! 🎉` : `You ended your ${ev.activity}`}</h3>
          <div class="statgrid" style="margin-top:6px">
            <div><b>${fmtDist(p.distanceKm)}</b><span>of ${fmtDist(ev.distanceKm, 1)}</span></div>
            <div><b>${fmtDur(time)}</b><span>Time</span></div>
            <div><b>${fmtPace(time, p.distanceKm)}</b><span>Avg pace</span></div>
          </div>
          <p class="muted small">It's saved in your <a href="#/journeys">Journeys</a>. ${statusOf(ev) === "ended" ? "" : "Others are still going: cheer them on below."}</p>
          <div class="donebtns"><button class="btn" data-sharefeed>${ic("share")} Share to your feed</button><button class="btn secondary" data-addphoto>${ic("plus")} Add photos</button></div>
          ${leaveBtnHtml()}
        </div>`;
      wireLeave();
    }
    wireEnd();
    box.querySelectorAll('[data-watch]').forEach(b => b.onclick = () => { b.disabled = true; watch(); });
    box.querySelectorAll('[data-sharefeed]').forEach(b => b.onclick = () => shareToFeed('e-' + eventId, ev.title));
    box.querySelectorAll('[data-addphoto]').forEach(b => b.onclick = () => addPhotos({ eventId }, loadAlbum));
  }
  // ---- the journey album: everyone's photos from this walk/run, live ----
  let album = [];
  async function loadAlbum() {
    try { album = (await api('/journey/me/e-' + eventId).catch(() => null))?.photos || album; } catch { /* ignore */ }
    if (!album.length && !myP()) { try { const h = ev.participants.find(p => p.userId); if (h) album = (await api(`/journey/${h.userId}/e-${eventId}`)).photos; } catch { /* ignore */ } }
    renderAlbum();
  }
  function renderAlbum() {
    const box = $('#albumBox'); if (!box || !ev) return;
    const canAdd = !!myP() && statusOf(ev) !== 'upcoming';
    if (!album.length && !canAdd) { box.innerHTML = ''; return; }
    box.innerHTML = `<h2 class="h2row">Journey photos <span class="muted small">${album.length ? album.length + ' from ' + new Set(album.map(p => p.userId)).size + (new Set(album.map(p => p.userId)).size === 1 ? ' person' : ' people') : ''}</span></h2>
      <div class="card albumcard">
        ${canAdd ? `<button class="albumadd" id="albumAdd">${ic('plus')}<span>Add a photo</span></button>` : ''}
        ${album.length ? photoStrip(album.slice().reverse(), 40) : '<p class="muted small" style="margin:0">Snap the views on your way round. Everyone in this ' + ev.activity + ' sees them, and they all collect on the journey.</p>'}
      </div>`;
    $('#albumAdd')?.addEventListener('click', () => addPhotos({ eventId }, loadAlbum));
    wirePhotoStrip(box, album.slice().reverse());
  }

  // ---- ending my walk (others carry on) ----
  function wireEnd() {
    const b = $("#endBtn"); if (!b) return;
    b.onclick = async () => {
      const p = myP(); if (!p) return;
      const ms = p.startedAt ? Date.now() - Date.parse(p.startedAt) : 0;
      if (!await pmSheet({ icon: 'stop', tone: 'danger', title: `End your ${ev.activity}?`,
        text: ev.open ? "It's saved to your Journeys, ready to share to your feed." : 'Your distance and time are saved. Everyone else keeps going.',
        stats: [[fmtDist(displayKm(p)), 'Distance'], [ms ? fmtDur(ms) : '–', 'Time'], [fmtPace(ms, displayKm(p)), 'Avg pace']],
        ok: `End ${ev.activity}`, cancel: 'Keep going' })) return;
      b.disabled = true;
      try {
        await flush();                      // send the last bit of distance first
        upsertMe(await api(`/events/${eventId}/stop`, {}));
        stopTracking(); clearFix();
        speak(`You've ended your ${ev.activity}. Nice work.`);
        update();
      } catch (e) { toast(e.message, "info"); b.disabled = false; }
    };
  }

  // ---- leaving an event ----
  function leaveBtnHtml() {
    return `<button type="button" class="rc-leave" id="leaveBtn">${ic('leave')} Leave this ${ev.activity}</button>`;
  }
  function wireLeave() {
    const b = $('#leaveBtn'); if (!b) return;
    b.onclick = async () => {
      const p = myP(); if (!p) return;
      const extra = p.isHost ? (ev.participants.length > 1 ? ' Someone else will take over as host.' : ' You\'re the only one here, so the event will be deleted.') : '';
      if (!await pmSheet({ icon: 'leave', tone: 'danger', title: `Leave this ${ev.activity}?`, text: `You'll be removed from "${ev.title}" and its leaderboard.${extra}`, ok: 'Leave', cancel: 'Stay' })) return;
      b.disabled = true;
      try {
        const res = await api(`/events/${eventId}/leave`, {});
        stopTracking(); clearFix(); clearRoute();
        try { localStorage.removeItem(distKey); } catch { /* ignore */ }
        if (res.deleted) { toast('You left. The event has been deleted.', 'info'); location.hash = '#/'; return; }
        ev.participants = ev.participants.filter(x => x.id !== p.id);
        toast(`You left ${ev.title}.`, 'info');
        update();
      } catch (e) { toast(e.message, 'info'); b.disabled = false; }
    };
  }

  function sortedRacers() {
    return [...ev.participants].sort((a, b) => {
      if (a.finishedAt && b.finishedAt) return a.finishRank - b.finishRank;
      if (a.finishedAt) return -1; if (b.finishedAt) return 1;
      if (!!a.endedAt !== !!b.endedAt) return a.endedAt ? 1 : -1; // people still moving above those who stopped
      return b.distanceKm - a.distanceKm || (a.startedAt ? -1 : 1);
    });
  }
  function renderRacers() {
    const box = $('#racers'); if (!box) return;
    const mine = myP();
    const myKm = mine ? displayKm(mine) : 0;
    const now = Date.now();
    const pc = $("#peopleCount"); if (pc) pc.innerHTML = `${ic("users")}${peopleText(ev, ev.participants.length)}`;
    let shown = sortedRacers();
    const total = shown.length;
    if (ev.official && total > 25) shown = shown.filter((p, i) => i < 25 || (mine && p.id === mine.id));
    const moving = ev.participants.filter(p => p.startedAt && !p.finishedAt && !p.endedAt).length;
    const sub = $('#progSub'); if (sub) sub.textContent = ev.official && total > 25 ? `Top 25 of ${total.toLocaleString()}` : moving ? `${moving} moving now` : '';
    // keep the map alive while the cards are redrawn
    const rankOf = new Map(sortedRacers().map((p, i) => [p.id, i + 1]));
    const cardHtml = p => {
      const isMe = !!mine && p.id === mine.id;
      const km = isMe ? myKm : p.distanceKm;
      const pct = Math.min(100, (p.finishedAt ? ev.distanceKm : km) / ev.distanceKm * 100);
      const myPct = Math.min(100, myKm / ev.distanceKm * 100);
      const c = colorFor(p.id);
      const started = !!p.startedAt, live = started && !p.finishedAt && !p.endedAt;
      const stale = live && !isMe && now - Date.parse(p.lastUpdate) > 120e3;
      const elapsed = p.finishedAt ? Date.parse(p.finishedAt) - Date.parse(p.startedAt) : p.endedAt ? Date.parse(p.endedAt) - Date.parse(p.startedAt) : started ? now - Date.parse(p.startedAt) : 0;
      const status = p.finishedAt ? `<span class="pc-pill ok">${ic('check')} ${ordinal(p.finishRank)}</span>`
        : p.endedAt ? '<span class="pc-pill">Stopped</span>'
        : stale ? '<span class="pc-pill warn">No signal</span>'
        : live ? '<span class="pc-pill live"><i></i>Moving</span>'
        : '<span class="pc-pill">Not started</span>';
      let rel = '';
      if (!isMe && mine?.startedAt && !mine.endedAt && !mine.finishedAt && live) {
        const diff = p.distanceKm - myKm;
        rel = Math.abs(diff) < 0.01 ? 'Level with you' : `${fmtDist(Math.abs(diff))} ${diff > 0 ? 'ahead' : 'behind'}`;
      }
      const paceTxt = started && km > 0.05 ? fmtPace(Date.parse(p.finishedAt || p.endedAt || p.lastUpdate) - Date.parse(p.startedAt), km).replace(/^.*?(\d+:\d+\s*\/\s*km).*$/, '$1') : '–';
      const open = M.open === p.id, hasRoute = routeOf(p.id).length > 0;
      return `<div class="pc ${isMe ? 'me' : ''} ${open ? 'open' : ''} ${p.finishedAt ? 'done' : ''}" data-pid="${p.id}" style="--c:${c}">
        <button class="pc-head" data-open="${p.id}" aria-expanded="${open}">
          <span class="pc-rank">${started ? rankOf.get(p.id) : ''}</span>
          <span class="pc-av">${esc(inits(p.name))}</span>
          <span class="pc-id"><b>${isMe ? 'You' : esc(p.name)}${sampleTag(p)}</b><span>${relBadge(p.reliability)}${esc(p.location || '')}${p.isHost ? ' · Host' : ''}</span></span>
          <span class="pc-km"><b>${fmtDist(km, 2).replace(/\s*(km|mi)$/, '')}</b><small>${ev.open ? unitLabel() : '/ ' + fmtDist(ev.distanceKm, 0)}</small></span>
        </button>
        <div class="pc-bar" ${ev.open ? 'hidden' : ''}><i style="width:${pct}%"></i>${!isMe && mine?.startedAt ? `<em style="left:${myPct}%" title="You"></em>` : ''}</div>
        <div class="pc-stats">
          ${status}
          <span><small>Pace</small><b>${esc(paceTxt)}</b></span>
          <span><small>Time</small><b>${elapsed ? fmtDur(elapsed) : '–'}</b></span>
          ${rel ? `<span><small>vs you</small><b>${esc(rel)}</b></span>` : ''}
        </div>
        <div class="pc-actions">
          <button class="pc-link" data-open="${p.id}">${ic('map')} ${open ? 'Hide route' : hasRoute ? 'Show route' : 'Route'}</button>
          ${!isMe && mine && !p.finishedAt && !p.endedAt && statusOf(ev) !== 'ended' ? `<button class="pc-link cheer" data-cheer="${p.id}">${ic('flame')} Cheer</button>` : ''}
          ${!isMe && mine?.isHost && !ev.official && !p.startedAt && statusOf(ev) !== 'ended' ? `<button class="pc-link remove" data-remove="${p.id}">${ic('leave')} Remove</button>` : ''}
        </div>
        <div class="pc-slot"></div>
      </div>`;
    };
    if (!shown.length) { M.wrap?.remove(); box.innerHTML = '<div class="card"><p class="muted" style="margin:0">No one yet.</p></div>'; return; }
    box.querySelector(':scope > .card')?.remove();
    const existing = new Map([...box.querySelectorAll(':scope > .pc')].map(el => [el.dataset.pid, el]));
    const tmp = document.createElement('div');
    shown.forEach((p, i) => {
      tmp.innerHTML = cardHtml(p);
      const fresh = tmp.firstElementChild;
      let el = existing.get(p.id);
      if (el) {
        // swap everything except the map slot, so a map being pinched or dragged is left alone
        el.className = fresh.className; el.style.cssText = fresh.style.cssText;
        const slot = el.querySelector(':scope > .pc-slot');
        [...el.children].forEach(ch => { if (ch !== slot) ch.remove(); });
        [...fresh.children].forEach(ch => { if (!ch.classList.contains('pc-slot')) el.insertBefore(ch, slot); });
      } else el = fresh;
      existing.delete(p.id);
      if (box.children[i] !== el) box.insertBefore(el, box.children[i] || null);
    });
    existing.forEach(el => el.remove());
    const slot = M.open && box.querySelector(`.pc[data-pid="${M.open}"] > .pc-slot`);
    if (slot && M.wrap?.parentNode !== slot) { slot.appendChild(mapWrap()); if (M.map) setTimeout(() => M.map.invalidateSize(), 0); }
    else if (!slot) M.wrap?.remove();
    box.querySelectorAll('.pc-map').forEach(w => { if (w !== M.wrap) w.remove(); });
    box.querySelectorAll('[data-open]').forEach(b => b.onclick = () => openRoute(b.dataset.open));
    box.querySelectorAll('[data-remove]').forEach(b => b.onclick = async () => {
      const who = ev.participants.find(x => x.id === b.dataset.remove); if (!who) return;
      if (!await pmSheet({ icon: 'leave', tone: 'danger', title: `Remove ${who.name}?`, text: `${who.name} (${who.reliability ?? 50}% reliable) will be taken out of this ${ev.activity} and can't rejoin it.`, ok: 'Remove', cancel: 'Keep them' })) return;
      try { await api(`/events/${eventId}/remove`, { participantId: who.id }); toast(`${who.name} was removed`, 'info'); }
      catch (e) { toast(e.message, 'info'); }
    });
    box.querySelectorAll('[data-cheer]').forEach(b => b.onclick = () => {
      cheerTarget = b.dataset.cheer;
      renderCheerBox();
      $('#cheerBox').scrollIntoView({ behavior: 'smooth', block: 'center' });
    });
  }

  // ---- cheer panel: pick who, tap a quick cheer, type one, or hold the mic ----
  const inits = n => String(n || '?').split(/\s+/).map(w => w[0] || '').join('').slice(0, 2).toUpperCase();
  const pctOf = p => Math.max(0, Math.min(100, ((p.finishedAt ? ev.distanceKm : p.distanceKm || 0) / ev.distanceKm) * 100));
  const QUICK = [['flame', 'Keep going!'], ['bolt', "You've got this!"], ['flag', 'Halfway, let\'s go!'], ['target', 'Nearly there!'], ['heart', 'So proud of you!'], ['clock', 'Wait for me!']];
  function updateRings() {
    document.querySelectorAll('#cheerBox [data-ring]').forEach(el => {
      const p = ev.participants.find(x => x.id === el.dataset.ring); if (p) el.style.setProperty('--pct', pctOf(p).toFixed(1));
    });
  }
  function renderCheerBox() {
    const box = $('#cheerBox'); if (!box) return;
    if (R.state === 'recording') stopRecording(false); // re-render would orphan the button: send what we have
    // finished (or just looking): show the cheers that were sent, but no way to add more
    if ((!myP() && !mySpec()) || statusOf(ev) === 'ended') {
      if (statusOf(ev) === 'ended' && !ev.cheers.length) { box.innerHTML = ''; return; }
      box.innerHTML = `<h2>Cheers</h2><div class="card cheerpanel">${statusOf(ev) === 'ended' ? '<p class="cp-hint" style="margin:0 0 6px">This has finished, so cheers are closed.</p>' : ''}<div class="cp-feed" id="feed"></div></div>`;
      renderFeed(); return;
    }
    const others = ev.participants.filter(p => p.id !== meCheer() && !p.finishedAt && !p.endedAt); // no cheering people who've finished
    if (cheerTarget !== 'all' && !others.some(p => p.id === cheerTarget)) cheerTarget = 'all';
    const toName = () => cheerTarget === 'all' ? 'everyone' : (others.find(p => p.id === cheerTarget)?.name.split(' ')[0] || 'everyone');
    box.innerHTML = `
      <h2>Cheer each other on</h2>
      <div class="card cheerpanel">
        <div class="cp-to" role="radiogroup" aria-label="Who to cheer">
          <button class="cp-av ${cheerTarget === 'all' ? 'on' : ''}" data-to="all" role="radio" aria-checked="${cheerTarget === 'all'}">
            <span class="av all">${ic('users')}</span><span class="cp-nm">Everyone</span></button>
          ${others.map(p => `<button class="cp-av ${p.id === cheerTarget ? 'on' : ''}" data-to="${p.id}" role="radio" aria-checked="${p.id === cheerTarget}">
            <span class="av ring" data-ring="${p.id}" style="--pct:${pctOf(p).toFixed(1)}"><span>${esc(inits(p.name))}</span></span>
            <span class="cp-nm">${esc(p.name.split(' ')[0])}</span></button>`).join('')}
        </div>
        <div class="cp-quick">${QUICK.map(([i, t]) => `<button class="cp-q" data-preset="${esc(t)}"><span class="cp-qi">${ic(i)}</span><span>${esc(t)}</span></button>`).join('')}</div>
        <div class="cp-compose" id="cpCompose">
          <input id="cpText" maxlength="100" autocomplete="off" placeholder="Write a cheer to ${esc(toName())}…" enterkeyhint="send">
          <div class="cp-rec" id="cpRec" aria-live="polite"></div>
          <button class="cp-send" id="cpSend" aria-label="Send cheer" hidden>${ic('send')}</button>
          ${recSupported() ? `<button type="button" class="cp-mic" id="recBtn" aria-label="Hold to record a voice cheer">${ic('mic')}</button>` : ''}
        </div>
        <p class="cp-hint">${recSupported() ? 'Hold the mic to record a voice cheer (up to 20s)' : 'Voice cheers need a microphone and a secure (https) link'}</p>
        <div class="cp-feed" id="feed"></div>
      </div>`;
    box.querySelectorAll('[data-to]').forEach(b => b.onclick = () => {
      cheerTarget = b.dataset.to;
      box.querySelectorAll('[data-to]').forEach(x => { x.classList.toggle('on', x === b); x.setAttribute('aria-checked', x === b); });
      $('#cpText').placeholder = `Write a cheer to ${toName()}…`;
    });
    const sendCheer = async (message, btn) => {
      try {
        await api(`/events/${eventId}/cheer`, { to: cheerTarget, message }); buzz(30);
        if (btn) { btn.classList.add('sent'); setTimeout(() => btn.classList.remove('sent'), 1400); }
        return true;
      } catch (e) { toast(e.message, 'info'); return false; }
    };
    box.querySelectorAll('[data-preset]').forEach(b => b.onclick = () => sendCheer(b.dataset.preset, b));
    const txt = $('#cpText'), sendBtn = $('#cpSend'), mic = $('#recBtn');
    const syncCompose = () => { const has = !!txt.value.trim(); sendBtn.hidden = !has && !!mic; if (mic) mic.hidden = has; };
    txt.oninput = syncCompose;
    const sendTyped = async () => { const m = txt.value.trim(); if (!m) return; sendBtn.disabled = true; if (await sendCheer(m)) { txt.value = ''; syncCompose(); } sendBtn.disabled = false; };
    sendBtn.onclick = sendTyped;
    txt.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); sendTyped(); } };
    syncCompose();
    wireRecorder();
    renderFeed();
  }
  function renderFeed() {
    const feed = $('#feed'); if (!feed || !ev) return;
    const name = id => ev.participants.find(p => p.id === id)?.name.split(' ')[0] || 'someone';
    const items = ev.cheers.filter(c => !isBlocked(cheerUser(c))).slice(-40).reverse();
    feed.innerHTML = items.length ? items.map(c => {
      const mine = !!meCheer() && c.from === meCheer();
      const forMe = !!meCheer() && !mine && (c.to === meCheer() || c.to === 'all');
      const t = new Date(c.at).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
      const body = c.audio
        ? `<button class="cb-voice" data-play="${esc(c.audio)}" aria-label="Play voice cheer"><span class="cb-play">${ic('play')}</span><span class="wave" aria-hidden="true">${Array.from({ length: 18 }, (_, i) => `<i style="height:${30 + Math.round(Math.abs(Math.sin((i + 1) * 1.7 + c.id.length)) * 70)}%"></i>`).join('')}</span><span class="cb-dur">${c.duration ? `0:${String(Math.max(1, Math.round(c.duration))).padStart(2, '0')}` : ''}</span></button>`
        : `<div class="cb-msg">${esc(c.message)}</div>`;
      return `<div class="cb ${mine ? 'mine' : ''} ${forMe ? 'forme' : ''}" data-cid="${c.id}">
        ${mine ? '' : `<span class="av sm">${esc(inits(c.fromName))}</span>`}
        <div class="cb-body">
          <div class="cb-meta">${mine ? 'You' : `<b>${esc(c.fromName.split(' ')[0])}</b>`} → ${c.to === 'all' ? 'everyone' : c.to === meCheer() ? 'you' : esc(name(c.to))} · ${esc(t)}${mine || !currentUser ? '' : '<button class="cb-more" aria-label="More options for this cheer">•••</button>'}</div>
          ${body}
        </div></div>`;
    }).join('') : '<div class="cp-empty">No cheers yet. Send the first one!</div>';
    feed.querySelectorAll('[data-play]').forEach(b => b.onclick = e => { e.stopPropagation(); playVoice(b.dataset.play); });
    // the small ••• on someone else's cheer: report it or block them
    feed.querySelectorAll('.cb-more').forEach(btn => btn.onclick = e => {
      e.stopPropagation();
      const el = btn.closest('.cb');
      const c = ev.cheers.find(x => x.id === el.dataset.cid); if (!c || !currentUser) return;
      const uid = cheerUser(c), first = c.fromName.split(' ')[0];
      pmActions(`Cheer from ${first}`, [
        { label: 'Report cheer', icon: 'flag', run: () => pmReport({ kind: 'cheer', targetId: c.id, eventId, what: 'this cheer' }) },
        ...(uid && uid !== currentUser.id ? [{ label: `Block ${first}`, icon: 'lock', danger: true, run: async () => { if (await pmBlock(uid, c.fromName)) renderFeed(); } }] : []),
      ]);
    });
  }

  // ---- per-second tick: countdown, timers, status ----
  function tick() {
    if (!ev) return;
    updateRings();
    const st = statusOf(ev);
    if (lastPhase && lastPhase !== phase()) return update(); // e.g. joining closes the moment it goes live
    const badge = $('#stBadge');
    if (badge) { badge.textContent = st === "live" ? "LIVE" : st === "soon" ? "Starting soon" : st === "upcoming" ? "Upcoming" : "Finished"; badge.classList.toggle('live', st === 'live'); }
    const td = $('#targetDist'); if (td) td.textContent = ev.open ? 'No set distance' : fmtDist(ev.distanceKm, 1);
    const cd = $('#cd');
    if (cd) {
      const ms = Date.parse(ev.startsAt) - Date.now();
      cd.textContent = ms > 0 ? fmtCountdown(ms) : "It's time";
      const sb = $('#startBtn');
      if (sb && !sb.dataset.busy) {
        sb.disabled = !(st === "live" || st === "soon");
        if (st === "upcoming") sb.textContent = "You can start 10 min before the start time";
        else if (st === "live" || st === "soon") sb.textContent = `Start ${ev.activity === 'run' ? 'running' : 'walking'}`;
      }
    }
    const p = myP();
    if (p?.startedAt && !p.finishedAt && $('#myDist')) {
      const km = displayKm(p);
      const elapsed = Date.now() - Date.parse(p.startedAt);
      $('#myDist').textContent = toUnit(km).toFixed(2);
      $('#myOf').textContent = ev.open ? `${unitLabel()} so far · ${ev.activity === 'run' ? 'running' : 'walking'}` : `${unitLabel()} of ${fmtDist(ev.distanceKm, 1)} · ${Math.floor(km / ev.distanceKm * 100)}%`;
      $('#myFill').style.width = ev.open ? '0%' : Math.min(100, km / ev.distanceKm * 100) + '%';
      if (ev.open) $('#myFill').parentElement.style.display = 'none';
      $('#myTime').textContent = fmtDur(elapsed);
      $('#myPace').textContent = fmtPace(elapsed, km);
      $('#myLeft').textContent = ev.open ? `${toUnit(km / Math.max(elapsed / 3600e3, 1 / 3600)).toFixed(1)} ${unitLabel()}/h` : fmtDist(Math.max(0, ev.distanceKm - km));
      const ll = $('#myLeft')?.nextElementSibling; if (ll) ll.textContent = ev.open ? 'Avg speed' : 'To go';
      const g = $('#gpsState');
      if (g) g.innerHTML = `<span class="dot ${S.gps.cls}"></span>${esc(S.paused ? 'Paused' : S.gps.text)}`;
    }
  }
  const ticker = setInterval(tick, 1000);

  // =================== tracking engine ===================
  function displayKm(p) { return p.id === myId() && S.tracking ? Math.max(S.total, p.distanceKm) : p.distanceKm; }
  function upsertMe(p) { const i = ev.participants.findIndex(x => x.id === p.id); if (i >= 0) ev.participants[i] = p; else ev.participants.push(p); }

  function resumeIfNeeded() {
    const p = myP();
    if (p?.startedAt && !p.finishedAt && !S.tracking) {
      S.total = Math.max(store.get(distKey, 0), p.distanceKm);
      startTracking();
      toast('Welcome back. Tracking resumed.', 'info');
    }
  }
  function startTracking() {
    S.tracking = true;
    const p = myP(); if (p) S.total = Math.max(S.total, p.distanceKm, store.get(distKey, 0));
    startGps();
    keepAwake();
  }
  function clearFix() { try { localStorage.removeItem(fixKey); } catch { /* ignore */ } }
  function stopTracking() {
    S.tracking = false; stopGps(); setSim(0); EG = null;
    try { S.wakeLock?.release(); } catch { /* ignore */ }
    S.wakeLock = null;
  }

  function addDistance(km) {
    if (S.paused || !S.tracking || km <= 0) return;
    const before = S.total;
    S.total += km;
    store.set(distKey, S.total);
    // spoken split each whole km / mile
    if (Math.floor(toUnit(S.total)) > Math.floor(toUnit(before)) && S.total < ev.distanceKm) {
      const done = Math.floor(toUnit(S.total));
      const left = toUnit(ev.distanceKm - S.total).toFixed(1);
      speak(`${done} ${unit === 'mi' ? 'mile' : 'kilometre'}${done > 1 ? 's' : ''} done. ${left} to go.`);
    }
    tick(); renderRacers();
  }

  // push my distance to everyone every 3 seconds (if it changed)
  async function flush() {
    if (!S.tracking || S.sending || !myId()) return;
    if (Math.abs(S.total - S.sentTotal) < 0.003 && !S.pending.length) return;
    S.sending = true;
    const sent = S.total;
    const points = S.pending.splice(0, 300);
    try {
      const p = await api(`/events/${eventId}/progress`, { distanceKm: sent, source: S.simTimer ? 'sim' : 'gps', points });
      // the server may cap unrealistic jumps; adopt its number
      if (p.distanceKm < sent - 0.001 && !p.finishedAt) { S.total -= (sent - p.distanceKm); store.set(distKey, S.total); }
      S.sentTotal = p.distanceKm;
      upsertMe(p);
      if (p.finishedAt) {
        speak(`Amazing! You finished ${ev.title}. You came in number ${p.finishRank}.`);
        buzz([200, 100, 200, 100, 400]);
      }
      update();
    } catch { S.pending.unshift(...points); /* offline: retry next flush */ }
    S.sending = false;
  }
  const flusher = setInterval(flush, 3000);

  // ---- GPS ----
  function setGps(cls, text) { S.gps = { cls, text }; }
  function startGps() {
    stopGps();
    if (!window.isSecureContext) { setGps('err', 'GPS needs a secure (https) link.'); return; }
    if (!('geolocation' in navigator)) { setGps('err', 'GPS is not available on this device.'); return; }
    setGps('weak', 'Finding GPS signal…');
    S.watchId = navigator.geolocation.watchPosition(onPos, err => {
      setGps('err', err.code === 1 ? 'Location permission denied. Allow location for this site to track your distance.' : 'GPS trouble: ' + err.message);
    }, { enableHighAccuracy: true, maximumAge: 0, timeout: 30000 });
  }
  function stopGps() { if (S.watchId != null) navigator.geolocation.clearWatch(S.watchId); S.watchId = null; S.last = null; }
  // fastest believable speed on foot: anything quicker (car, bike, GPS glitch) doesn't count
  const maxSpeed = () => (ev.activity === 'run' ? 7 : 3.5); // m/s
  function onPos(pos) {
    const { latitude: lat, longitude: lon, accuracy: acc } = pos.coords;
    const t = pos.timestamp;
    if (acc > 40) { setGps('weak', `Weak GPS (±${Math.round(acc)} m)`); return; }
    setGps('ok', `GPS locked (±${Math.round(acc)} m)`);
    if (S.paused) { S.last = null; clearFix(); return; }
    const here = { lat, lon, t };
    if (!S.last) {
      // Coming back after the page was closed: credit the straight-line distance covered,
      // but only if it's believable on foot.
      const saved = store.get(fixKey, null);
      S.last = here; store.set(fixKey, here);
      if (saved && t - saved.t > 20000) {
        const d = haversine(saved.lat, saved.lon, lat, lon);
        const dt = (t - saved.t) / 1000;
        if (d > 25 && d / dt <= maxSpeed()) {
          addDistance(d / 1000);
          toast(`Added ${fmtDist(d / 1000)} you covered while PaceMates was closed`, 'info');
        }
      }
      recordPoint(lat, lon);
      return;
    }
    const d = haversine(S.last.lat, S.last.lon, lat, lon);
    const dt = (t - S.last.t) / 1000;
    if (d < Math.max(5, acc * 0.6)) return;                           // standing still / GPS jitter
    if (dt > 0 && d / dt > maxSpeed()) { S.last = here; store.set(fixKey, here); return; } // too fast to be on foot
    S.last = here; store.set(fixKey, here);
    addDistance(d / 1000);
    recordPoint(lat, lon);
  }

  // ---- route recording ----
  const PRIVACY_M = 200;
  function recordPoint(lat, lon) {
    if (S.paused || !S.tracking) return;
    const pt = [Math.round(lat * 1e6) / 1e6, Math.round(lon * 1e6) / 1e6];
    if (!S.start) { S.start = pt; store.set('pm:start:' + eventId, pt); }
    S.route.push(pt);
    if (S.route.length > 6000) S.route.splice(0, S.route.length - 6000);
    store.set('pm:route:' + eventId, S.route);
    // never share anything near where I started (usually home)
    if (haversine(S.start[0], S.start[1], pt[0], pt[1]) > PRIVACY_M) S.pending.push(pt);
    if (M.open === myId() && M.map) { if (!M.line) { M.fitted = false; renderMap(); } else { drawRoute(myId()); keepInView(pt); } }
    else if (!M.open && !M.picked) renderMap();
    guideUpdate(pt[0], pt[1]);
  }
  function clearRoute() {
    S.route = []; S.start = null; S.pending = [];
    for (const k of ['pm:route:', 'pm:start:']) try { localStorage.removeItem(k + eventId); } catch { /* ignore */ }
  }
  function haversine(lat1, lon1, lat2, lon2) {
    const R = 6371000, r = Math.PI / 180;
    const a = Math.sin((lat2 - lat1) * r / 2) ** 2 + Math.cos(lat1 * r) * Math.cos(lat2 * r) * Math.sin((lon2 - lon1) * r / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(a));
  }

  // ---- simulator (testing) ----
  // dev-mode only: walks a gently curving path so routes appear on the map
  function setSim(kmh) {
    clearInterval(S.simTimer); S.simTimer = null;
    if (!(kmh > 0)) return;
    if (ev.plannedRoute) {
      // follow the planned route, so directions and place narration can be tried at a desk
      const at = RouteGuide.pointAlong(ev.plannedRoute.line);
      let along = EG ? EG.progress : 0;
      S.simTimer = setInterval(() => {
        const m = kmh / 3.6;
        along = Math.min(at.total + 5000, along + m); // carry on past the end in a straight-ish line if the target is longer
        const p = along <= at.total ? at(along) : (() => { const e = at(at.total); return [e[0] + (along - at.total) / 111320, e[1]]; })();
        addDistance(m / 1000);
        recordPoint(p[0], p[1]);
      }, 1000);
      return;
    }
    let pos = S.route.length ? S.route[S.route.length - 1] : [51.5074 + (Math.random() - .5) * .02, -0.1278 + (Math.random() - .5) * .03];
    let heading = Math.random() * 360;
    S.simTimer = setInterval(() => {
      const m = kmh / 3.6;                       // metres this second
      heading = (heading + (Math.random() - 0.3) * 4) % 360; // wander gently so the path heads somewhere
      const r = Math.PI / 180;
      pos = [pos[0] + (m * Math.cos(heading * r)) / 111320, pos[1] + (m * Math.sin(heading * r)) / (111320 * Math.cos(pos[0] * r))];
      addDistance(m / 1000);
      recordPoint(pos[0], pos[1]);
    }, 1000);
  }

  // ---- keep the screen on while moving ----
  async function keepAwake() {
    try { if ('wakeLock' in navigator && !S.wakeLock) S.wakeLock = await navigator.wakeLock.request('screen'); S.wakeLock?.addEventListener?.('release', () => { S.wakeLock = null; }); } catch { /* not supported */ }
  }
  const onVis = () => { if (document.visibilityState === 'visible' && S.tracking) { keepAwake(); flush(); } };
  document.addEventListener('visibilitychange', onVis);

  onUnitChange = () => { if (ev) fullRender(); };
  cleanup = () => {
    es?.close(); clearInterval(pollTimer); clearTimeout(fallbackTimer); clearInterval(ticker); clearInterval(flusher); stopTracking();
    M.map?.remove();
    call?.leave();
    if (R.state === 'recording' || R.state === 'starting') stopRecording(true);
    voiceQueue.length = 0; voicePlaying?.pause();
    document.removeEventListener('visibilitychange', onVis);
  };
}

// ---- site colour scheme: owner-only paintbrush (bottom left) + card on the owner's profile ----
const pmPicker = (() => {
  const root = document.documentElement;
  const S = [
    ['midnight', 'Midnight', 'Near-black, volt and purple', ['#0b0d10', '#15181d', '#d4ff3a', '#8b5cf6']],
    ['graphite', 'Graphite', 'Charcoal grey, blue buttons', ['#2b2d31', '#35383d', '#5b9bff', '#9b7cf8']],
    ['slate', 'Slate', 'Blue-grey, sky blue, purple', ['#263140', '#2f3b4c', '#4fc3f7', '#9b7cf8']],
    ['storm', 'Storm', 'Charcoal grey, yellow, purple, orange', ['#1c1d20', '#ffc83d', '#9d7bff', '#ff9a3c']],
    ['ash', 'Ash', 'Mid grey page, pale cards', ['#c9cdd3', '#e4e7eb', '#1d5fd1', '#6c3fd6']],
    ['steel', 'Steel', 'Light grey, white cards, blue', ['#eef0f3', '#ffffff', '#1f6feb', '#7c3aed']],
    ['nordic', 'Nordic', 'Blue-tinted light grey, navy', ['#e6eaef', '#f6f8fa', '#2b59c3', '#6d4ad8']],
  ];
  const nameOf = k => (S.find(x => x[0] === k) || S[0])[1];
  const ls = { get: k => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch { /* ignore */ } } };
  let site = ls.get('pm:site') || 'midnight', open = false, box = null;
  const shown = () => root.getAttribute('data-theme') || 'midnight';
  const setMeta = () => { const m = document.querySelector('meta[name=theme-color]'); if (m) m.content = getComputedStyle(root).getPropertyValue('--bg').trim(); };
  function apply(t) {
    const before = getComputedStyle(root).getPropertyValue('--tiles').trim();
    if (t === 'midnight') root.removeAttribute('data-theme'); else root.setAttribute('data-theme', t);
    setMeta();
    // map tiles are chosen when a map is made, so reload if a map is showing and light/dark changed
    if (document.querySelector('.leaflet-container') && getComputedStyle(root).getPropertyValue('--tiles').trim() !== before) location.reload();
  }
  const isOwner = () => !window.pmFrame && !!currentUser?.isAdmin;
  const swatch = c => `<span class="sw">${c.map(x => `<i style="background:${x}"></i>`).join('')}</span>`;
  function draw() {
    if (!box) return;
    const pv = shown();
    box.innerHTML = (open ? `<div class="sheet" role="dialog" aria-label="Site colours"><p><b>Site colours</b><br>Tap to preview (only you see it). Everyone sees <b>${nameOf(site)}</b>.</p>${pv !== site ? `<div class="tpact"><button class="btn" id="tpPublish">Use ${nameOf(pv)} for everyone</button><button class="textbtn small" id="tpCancel">Back to ${nameOf(site)}</button></div>` : ''}${S.map(([k, n, d, c]) =>
      `<button class="opt ${k === pv ? 'on' : ''}" data-t="${k}">${swatch(c)}<span><b>${n}${k === site ? ' <small class="badge soft">Live</small>' : ''}</b><span>${d}</span></span></button>`).join('')}
      </div>` : '') +
      `<button class="brushbtn" aria-label="Site colours" aria-expanded="${open}"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18.4 2.6a2 2 0 0 1 2.9 2.9L12 14.8 9.2 12z"/><path d="M9.2 12c-2.2 0-4 1.8-4 4 0 1.6-1 2.6-2.2 3 1 1.3 2.7 2 4.6 2a4.6 4.6 0 0 0 4.6-4.6c0-.6-.1-1.1-.2-1.6"/></svg></button>`;
  }
  async function publish(btn) {
    const t = shown();
    btn.disabled = true; btn.textContent = 'Saving…';
    try {
      const r = await api('/admin/theme', { theme: t });
      site = r.theme; ls.set('pm:site', site); ls.set('pm:preview', null); apply(base());
      toast(`Everyone now sees ${nameOf(site)}`, 'info');
    } catch (e) { toast(e.message, 'info'); }
    draw(); card();
  }
  function onClick(e) {
    e.stopPropagation();
    const b = e.target.closest('button'); if (!b) return;
    if (b.classList.contains('brushbtn')) { open = !open; return draw(); }
    if (b.id === 'tpPublish') return publish(b);
    if (b.id === 'tpCancel') { ls.set('pm:preview', null); apply(base()); draw(); return card(); }
    const t = b.dataset.t; if (!t) return;
    ls.set('pm:preview', t === site ? null : t); apply(t); draw(); card();
  }
  document.addEventListener('click', e => { if (open && box && !box.contains(e.target)) { open = false; draw(); } });
  const CHOICES = ['nordic', 'midnight'];
  const mine = () => { const m = ls.get('pm:mine'); return CHOICES.includes(m) ? m : null; };
  const base = () => mine() || site;
  // everyone's Profile: pick Storm or Midnight for yourself (saved on this device)
  function setMine(k) {
    ls.set('pm:mine', k);
    ls.set('pm:preview', null); // the header switch always wins over an old paintbrush preview
    apply(base());
    modeToggle(); appearance(); draw(); card();
  }
  function modeToggle() {
    if (window.pmFrame) return;
    let el = document.getElementById('modeToggle');
    if (!el) { // an older cached page without the slot: add it next to the km/miles button
      const unit = document.getElementById('unitToggle'); if (!unit) return;
      let box = unit.closest('.topright');
      if (!box) { box = document.createElement('div'); box.className = 'topright'; unit.replaceWith(box); box.appendChild(unit); }
      el = document.createElement('div'); el.id = 'modeToggle'; el.className = 'modetoggle'; el.setAttribute('role', 'radiogroup'); el.setAttribute('aria-label', 'Colours');
      box.insertBefore(el, unit);
    }
    const cur = mine() || (CHOICES.includes(site) ? site : 'midnight');
    el.innerHTML = [['nordic', 'Nordic'], ['midnight', 'Midnight']].map(([k, n]) =>
      `<button type="button" role="radio" aria-checked="${k === cur}" class="${k === cur ? 'on' : ''}" data-mode="${k}">${n}</button>`).join('');
    el.querySelectorAll('[data-mode]').forEach(b => b.onclick = () => setMine(b.dataset.mode));
  }
  function appearance() {
    const el = $('#appearCtl'); if (!el) return;
    const cur = mine() || (CHOICES.includes(site) ? site : 'midnight');
    el.innerHTML = `<div class="card appearcard"><div class="card-top"><div><b>Appearance</b><div class="muted small">Choose how PaceMates looks for you</div></div></div>
      <div class="appear-opts">${CHOICES.map(k => { const c = S.find(x => x[0] === k); return `<button class="appear-opt ${k === cur ? 'on' : ''}" data-mine="${k}" aria-pressed="${k === cur}">
        <span class="appear-prev" style="${k === 'nordic' ? '--a:#e6eaef;--b:#ffffff;--c:#2b59c3;--d:#6d4ad8' : '--a:#0b0d10;--b:#15181d;--c:#d4ff3a;--d:#8b5cf6'}"><i></i><i></i><i></i></span>
        <span><b>${c[1]}</b><span class="muted small">${k === 'nordic' ? 'Light blue-grey, navy and purple' : 'Near-black, volt and purple'}</span></span>
        <span class="appear-tick">${ic('check')}</span></button>`; }).join('')}</div></div>`;
    el.querySelectorAll('[data-mine]').forEach(b => b.onclick = () => setMine(b.dataset.mine));
  }
  function sync() {
    if (isOwner()) {
      if (!box) { box = document.createElement('div'); box.className = 'themepick'; box.onclick = onClick; document.body.appendChild(box); }
      draw();
    } else {
      box?.remove(); box = null; open = false;
      if (!window.pmFrame && ls.get('pm:preview')) { ls.set('pm:preview', null); apply(base()); } // previews are the owner's only
    }
  }
  function setSite(t) {
    if (!t || window.pmFrame) return;
    site = t; ls.set('pm:site', t);
    if (!(isOwner() && ls.get('pm:preview')) && shown() !== base()) apply(base());
    draw(); card(); modeToggle();
  }
  // the owner's profile card
  function card() {
    const el = $('#themeCtl'); if (!el || !isOwner()) return;
    const pv = shown(), c = (S.find(x => x[0] === site) || S[0])[3];
    el.innerHTML = `<div class="card samplecard"><div class="card-top"><div><b>Site colours</b><div class="muted small">Everyone sees <b>${nameOf(site)}</b>${pv !== site ? ` · you're previewing ${nameOf(pv)}` : ''}</div></div>
      <span class="ownernote">${ic('lock')} Only you</span></div>
      <div style="display:flex;align-items:center;gap:12px;margin-top:12px"><span class="themepick-sw">${swatch(c)}</span>
      <button class="btn secondary" id="tpOpen" style="flex:1">Change colours</button></div></div>`;
    $('#tpOpen').onclick = e => { e.stopPropagation(); open = true; draw(); };
  }
  setMeta();
  modeToggle();
  return { sync, setSite, card, appearance, modeToggle };
})();

// ---- slide-up confirmation sheet (replaces the browser's confirm box) ----
function pmSheet({ icon = '', tone = '', title = '', text = '', stats = null, ok = 'OK', cancel = 'Cancel' } = {}) {
  return new Promise(resolve => {
    const prev = document.activeElement;
    const wrap = document.createElement('div');
    wrap.className = 'sheetwrap';
    wrap.innerHTML = `<div class="sheet-bg"></div>
      <div class="sheetx ${tone}" role="dialog" aria-modal="true" aria-labelledby="shTitle">
        <span class="sh-grab" aria-hidden="true"></span>
        ${icon ? `<span class="sh-ic">${ic(icon)}</span>` : ''}
        <h3 id="shTitle">${esc(title)}</h3>
        ${text ? `<p>${esc(text)}</p>` : ''}
        ${stats ? `<div class="sh-stats">${stats.map(([v, l]) => `<div><b>${esc(v)}</b><span>${esc(l)}</span></div>`).join('')}</div>` : ''}
        <div class="sh-btns"><button class="sh-ok">${esc(ok)}</button><button class="sh-cancel">${esc(cancel)}</button></div>
      </div>`;
    document.body.appendChild(wrap);
    requestAnimationFrame(() => wrap.classList.add('in'));
    const done = v => {
      wrap.classList.remove('in');
      document.removeEventListener('keydown', onKey);
      setTimeout(() => wrap.remove(), 220);
      try { prev?.focus?.(); } catch { /* ignore */ }
      resolve(v);
    };
    const onKey = e => { if (e.key === 'Escape') done(false); };
    document.addEventListener('keydown', onKey);
    wrap.querySelector('.sheet-bg').onclick = () => done(false);
    wrap.querySelector('.sh-cancel').onclick = () => done(false);
    wrap.querySelector('.sh-ok').onclick = () => done(true);
    setTimeout(() => wrap.querySelector('.sh-cancel').focus(), 50);
  });
}

// ---- stay up to date: when you come back to the tab, reload if a newer version of the site is out ----
let loadedBuild = null, lastBuildCheck = 0;
async function checkForUpdate() {
  if (!loadedBuild || Date.now() - lastBuildCheck < 30e3) return;
  lastBuildCheck = Date.now();
  try {
    const cfg = await api('/config');
    // never interrupt someone who is out on a walk or run (tracking or recording); they'll get it next time
    const busy = document.querySelector('#controls') || document.querySelector('.cp-compose.rec') || document.querySelector('.callcard.live') || document.querySelector('#navEnd');
    if (cfg.build && cfg.build !== loadedBuild && !busy) location.reload();
  } catch { /* offline: try again later */ }
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') checkForUpdate(); });
window.addEventListener('hashchange', () => { lastBuildCheck = Math.min(lastBuildCheck, Date.now() - 25e3); checkForUpdate(); });
window.addEventListener('pageshow', e => { if (e.persisted) { lastBuildCheck = 0; checkForUpdate(); } }); // restored from the back/forward cache
// (no timed reloads: a page never refreshes while you are looking at it)

// ---- problem reports: errors on people's phones, and tabs the phone closed, go to the server log ----
(function problemReports() {
  let sent = 0;
  const send = (kind, msg, extra = '') => {
    if (sent++ > 8) return;
    const body = JSON.stringify({ kind, msg: String(msg).slice(0, 300), extra: String(extra).slice(0, 800), page: location.hash.slice(0, 60), ua: navigator.userAgent.slice(0, 200),
      mem: navigator.deviceMemory || null, w: innerWidth, build: typeof loadedBuild !== 'undefined' ? loadedBuild : null });
    try { if (!navigator.sendBeacon?.('/api/clientlog', new Blob([body], { type: 'application/json' }))) fetch('/api/clientlog', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body, keepalive: true }); } catch { /* ignore */ }
  };
  window.addEventListener('error', e => send('error', e.message, (e.error?.stack || '') + ' @' + e.filename + ':' + e.lineno));
  window.addEventListener('unhandledrejection', e => { const r = e.reason; if (r && /network|fetch|load failed|aborted/i.test(String(r.message || r))) return; send('promise', r?.message || String(r), r?.stack || ''); });
  window.pmDiag = send; // lets pages send a one-off diagnostic (NOT pmReport: that's the Report panel)
  window.addEventListener('unhandledrejection', e => send('promise', e.reason?.message || e.reason, e.reason?.stack || ''));
  // if the page disappears without saying goodbye (the phone closed the tab), report it on the next visit
  try {
    const was = JSON.parse(sessionStorage.getItem('pm:alive') || 'null');
    if (was && Date.now() - was.at < 10 * 60e3) send('tab-closed', 'page ended unexpectedly on ' + was.page, 'after ' + Math.round((was.at - was.start) / 1000) + 's');
    const beat = () => { try { sessionStorage.setItem('pm:alive', JSON.stringify({ page: location.hash.slice(0, 40), at: Date.now(), start: window.__pmStart || (window.__pmStart = Date.now()) })); } catch { /* ignore */ } };
    beat(); setInterval(beat, 5000); window.addEventListener('hashchange', beat);
    window.addEventListener('pagehide', () => { try { sessionStorage.removeItem('pm:alive'); } catch { /* ignore */ } });
    document.addEventListener('visibilitychange', () => { try { if (document.visibilityState === 'hidden') sessionStorage.removeItem('pm:alive'); else beat(); } catch { /* ignore */ } });
  } catch { /* ignore */ }
})();

// ---- reliability: a ring from 0–100%, how often someone turns up on time ----
const relLabel = s => s >= 85 ? 'Very reliable' : s >= 65 ? 'Reliable' : s >= 45 ? 'Building trust' : s >= 25 ? 'Often misses' : 'Unreliable';
const relColor = s => s >= 65 ? 'var(--ok)' : s >= 45 ? 'var(--warn)' : 'var(--danger)';
const relBadge = s => s == null ? '' : `<span class="relbadge" style="--rc:${relColor(s)}" title="Turns up on time ${s}% reliability">${s}%</span>`;
function relCard(r, { mine = false, name = '' } = {}) {
  if (!r) return '';
  const s = r.score, deg = Math.round(s * 3.6);
  const first = name.split(' ')[0] || 'They';
  const story = r.journeys + r.noShow === 0
    ? (mine ? "Everyone starts at 50%. Turn up on time to your walks and runs and it goes up." : `${esc(first)} hasn't done a group walk or run yet.`)
    : `${r.onTime} on time · ${r.late} late · ${r.noShow} missed${r.lateCancel ? ` · ${r.lateCancel} late cancel${r.lateCancel === 1 ? '' : 's'}` : ''}`;
  return `<div class="card relcard">
    <div class="relring" style="--rc:${relColor(s)};--deg:${deg}deg"><span><b>${s}%</b></span></div>
    <div class="relbody"><b>Reliability · ${relLabel(s)}</b>
      <span class="muted small">${r.journeys} ${r.journeys === 1 ? 'journey' : 'journeys'} turned up to</span>
      <span class="muted small">${story}</span>
      ${mine ? '<details class="relhow"><summary>How it works</summary><p>Start within 10 minutes of the start time and your reliability goes up. Starting late lowers it a little. Not turning up at all lowers it more, and more again each time in a row. Dropping out in the last 30 minutes counts as a late cancel. Hosts can see it and may remove people who might not turn up.</p></details>' : ''}
    </div></div>`;
}

// ---- topic tiles (instead of a plain dropdown) for the contact forms ----
const TOPICS = { question: ['search', 'A question'], problem: ['bolt', "Something isn't working"], idea: ['flame', 'An idea'], safety: ['lock', 'A safety concern'],
  delete: ['leave', 'Delete my account'], other: ['mail', 'Something else'] };
function topicPicker(id, keys) {
  return `<div class="topicpick" id="${id}" role="radiogroup" aria-labelledby="${id}L" data-value="${keys[0]}">${keys.map((k, i) =>
    `<button type="button" role="radio" aria-checked="${i === 0}" class="tp ${i === 0 ? 'on' : ''}" data-topic="${k}"><span class="tp-ic">${ic(TOPICS[k][0])}</span><span>${TOPICS[k][1]}</span></button>`).join('')}</div>`;
}
function wireTopicPicker(id) {
  const box = document.getElementById(id); if (!box) return;
  box.querySelectorAll('[data-topic]').forEach(b => b.onclick = () => {
    box.dataset.value = b.dataset.topic;
    box.querySelectorAll('[data-topic]').forEach(x => { x.classList.toggle('on', x === b); x.setAttribute('aria-checked', x === b); });
  });
}

// ---- modern dropdowns: every plain <select> becomes a button that opens a clean menu
// (a bottom panel on phones, a small floating menu on bigger screens); the real <select> stays for its value ----
const CHEV_DOWN = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>';
function enhanceSelect(sel) {
  if (sel.dataset.pm || sel.multiple) return;
  sel.dataset.pm = '1';
  sel.classList.add('pmsel-native');
  sel.tabIndex = -1;
  const btn = document.createElement('button');
  btn.type = 'button'; btn.className = 'pmsel'; btn.setAttribute('aria-haspopup', 'listbox');
  if (sel.getAttribute('aria-label')) btn.setAttribute('aria-label', sel.getAttribute('aria-label') + ': ' + (sel.options[sel.selectedIndex]?.text || ''));
  const relabel = () => { btn.innerHTML = `<span>${esc(sel.options[sel.selectedIndex]?.text || '')}</span>${CHEV_DOWN}`; };
  relabel();
  sel.after(btn);
  sel.addEventListener('change', relabel);
  btn.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); openSelectMenu(sel, btn, relabel); });
}
function openSelectMenu(sel, btn, relabel) {
  const title = sel.getAttribute('aria-label') || '';
  const opts = [...sel.options].map((o, i) => ({ v: o.value, t: o.text, on: i === sel.selectedIndex, off: o.disabled }));
  const list = `<div class="selopts" role="listbox" aria-label="${esc(title)}">${opts.map(o => `<button type="button" role="option" aria-selected="${o.on}" class="selopt ${o.on ? 'on' : ''}" data-v="${esc(o.v)}" ${o.off ? 'disabled' : ''}><span>${esc(o.t)}</span>${o.on ? ic('check') : ''}</button>`).join('')}</div>`;
  const wrap = document.createElement('div');
  const phone = innerWidth < 600;
  let close;
  if (phone) {
    wrap.className = 'sheetwrap';
    wrap.innerHTML = `<div class="sheet-bg"></div><div class="sheetx selsheet" role="dialog" aria-modal="true"><span class="sh-grab" aria-hidden="true"></span>${title ? `<h3>${esc(title)}</h3>` : ''}${list}</div>`;
    document.body.appendChild(wrap);
    requestAnimationFrame(() => wrap.classList.add('in'));
    close = () => { wrap.classList.remove('in'); setTimeout(() => wrap.remove(), 220); document.removeEventListener('keydown', onKey); };
    wrap.querySelector('.sheet-bg').onclick = close;
  } else {
    wrap.className = 'selpop';
    wrap.innerHTML = list;
    document.body.appendChild(wrap);
    const r = btn.getBoundingClientRect();
    wrap.style.minWidth = Math.max(r.width, 180) + 'px';
    const left = Math.min(r.left, innerWidth - wrap.offsetWidth - 12), below = innerHeight - r.bottom > wrap.offsetHeight + 16;
    wrap.style.left = Math.max(12, left) + 'px';
    wrap.style.top = (below ? r.bottom + 6 : Math.max(12, r.top - wrap.offsetHeight - 6)) + 'px';
    requestAnimationFrame(() => wrap.classList.add('in'));
    const outside = e => { if (!wrap.contains(e.target) && e.target !== btn) close(); };
    close = () => { wrap.remove(); document.removeEventListener('keydown', onKey); document.removeEventListener('pointerdown', outside, true); window.removeEventListener('scroll', close, true); btn.focus(); };
    setTimeout(() => { document.addEventListener('pointerdown', outside, true); window.addEventListener('scroll', close, true); }, 0);
  }
  const onKey = e => {
    if (e.key === 'Escape') close();
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); const items = [...wrap.querySelectorAll('.selopt:not([disabled])')]; const i = items.indexOf(document.activeElement); items[(i + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length]?.focus(); }
  };
  document.addEventListener('keydown', onKey);
  wrap.querySelectorAll('.selopt').forEach(b => b.onclick = () => {
    if (sel.value !== b.dataset.v) { sel.value = b.dataset.v; sel.dispatchEvent(new Event('change', { bubbles: true })); }
    relabel(); close();
  });
  (wrap.querySelector('.selopt.on') || wrap.querySelector('.selopt'))?.focus({ preventScroll: true });
}
// pick up dropdowns whenever a page draws them
document.querySelectorAll('select').forEach(enhanceSelect);
new MutationObserver(() => document.querySelectorAll('select:not([data-pm])').forEach(enhanceSelect)).observe(document.body, { childList: true, subtree: true });
