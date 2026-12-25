// PaceMates — real-time "move together from anywhere" server.
// Zero dependencies: Node's http module + Server-Sent Events for live updates.
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const explore = require('./explore');
const { createSampleKit } = require('./sample');

const PORT = Number(process.env.PORT) || 3000;
// DATA_DIR is where saved data lives; on a host this is a persistent disk that survives redeploys
const DATA_DIR = process.env.DATA_DIR || __dirname;
if (process.env.DATA_DIR) fs.mkdirSync(DATA_DIR, { recursive: true });
const DATA_FILE = process.env.DATA_FILE || path.join(DATA_DIR, 'data.json');
const PUBLIC_DIR = path.join(__dirname, 'public');
// a fingerprint of the website files: pages compare it to spot that a newer version is out
const BUILD = (() => {
  const h = require('crypto').createHash('sha1');
  for (const f of fs.readdirSync(PUBLIC_DIR).sort()) { try { h.update(f); h.update(fs.readFileSync(path.join(PUBLIC_DIR, f))); } catch { /* ignore */ } }
  return h.digest('hex').slice(0, 12);
})();
const VOICE_DIR = process.env.VOICE_DIR || path.join(DATA_DIR, 'voice');
const MAX_VOICE_BYTES = 1024 * 1024; // ~20 s of compressed speech is far smaller than this
const AUDIO_TYPES = { 'audio/webm': 'webm', 'audio/ogg': 'ogg', 'audio/mp4': 'm4a', 'audio/aac': 'aac', 'audio/mpeg': 'mp3' };
const PHOTO_DIR = process.env.PHOTO_DIR || path.join(DATA_DIR, 'photos');
const AUDIO_MIME = Object.fromEntries(Object.entries(AUDIO_TYPES).map(([m, x]) => [x, m]));

const EARLY_START_MS = 10 * 60 * 1000;       // can start 10 min before the official time
const LIVE_WINDOW_MS = 4 * 60 * 60 * 1000;   // event stays live for 4 hours
const MAX_SPEED_MPS = 13;                    // anything faster than ~sprint pace is rejected
const GOOGLE_CLIENT_ID = (process.env.GOOGLE_CLIENT_ID || '').trim(); // turns on "Continue with Google" when set
const DEV_TOOLS = process.env.PACEMATES_DEV === '1'; // enables the movement simulator for testing
// official PaceMates events: open to everyone worldwide, with prizes for the top 3
const OFFICIAL_CAP = 10000;
const DEFAULT_PRIZE = process.env.OFFICIAL_PRIZE || "Top 3 finishers win a PaceMates champion trophy on their profile";
const OFFICIAL_SERIES = [
  { key: "world-5k-run", title: "PaceMates World 5K", activity: "run", distanceKm: 5, weekday: 6, hourUTC: 9,
    description: "Our weekly worldwide 5K. Everyone, everywhere sets off at the same moment. All paces welcome; the fastest three finishers win." },
  { key: "world-5k-walk", title: "PaceMates World 5K Walk", activity: "walk", distanceKm: 5, weekday: 0, hourUTC: 10,
    description: "Our weekly worldwide 5K walk. Join walkers from every corner of the world at the same moment. The fastest three finishers win." },
];
const LEVELS = { walk: ['gentle', 'normal', 'fast'], run: ['beginner', 'intermediate', 'competitive'] };

// ---------- storage ----------
let db = {};
const BACKUP_DIR = path.join(path.dirname(DATA_FILE), 'backups');
{
  // never start with an empty database by accident: if the file can't be read, use the newest good copy, or stop
  const tryRead = f => { try { const raw = f.endsWith('.gz') ? require('zlib').gunzipSync(fs.readFileSync(f)).toString('utf8') : fs.readFileSync(f, 'utf8'); const j = JSON.parse(raw); return j && typeof j === 'object' ? j : null; } catch { return null; } };
  if (fs.existsSync(DATA_FILE)) {
    db = tryRead(DATA_FILE);
    if (!db) {
      const copies = [DATA_FILE + '.tmp', ...(fs.existsSync(BACKUP_DIR) ? fs.readdirSync(BACKUP_DIR).filter(f => /^data-.*\.json\.gz$/.test(f)).sort().reverse().map(f => path.join(BACKUP_DIR, f)) : [])];
      for (const c of copies) { db = tryRead(c); if (db) { console.error(`DATA FILE UNREADABLE: recovered from ${path.basename(c)}`); fs.copyFileSync(DATA_FILE, DATA_FILE + '.damaged-' + Date.now()); break; } }
      if (!db) { console.error('DATA FILE UNREADABLE and no good backup found. Not starting, so nothing gets overwritten.'); process.exit(1); }
    }
  }
}
// one-time move from another server: drop import.json next to the data file; it's only used
// when this server has no accounts yet, and is renamed afterwards so it never runs twice
{
  const IMPORT = path.join(path.dirname(DATA_FILE), 'import.json');
  if (fs.existsSync(IMPORT)) {
    try {
      const imp = JSON.parse(fs.readFileSync(IMPORT, 'utf8'));
      if (!Object.keys(db.users || {}).length && imp && typeof imp === 'object') {
        db = imp;
        fs.writeFileSync(DATA_FILE, JSON.stringify(db));
        console.log(`Imported data: ${Object.keys(db.users || {}).length} accounts, ${Object.keys(db.events || {}).length} events`);
      } else console.log('import.json ignored: this server already has accounts');
      fs.renameSync(IMPORT, IMPORT + '.done');
    } catch (e) { console.error('import failed', e.message); }
  }
}
db.events ||= {}; db.users ||= {}; db.sessions ||= {}; db.results ||= []; db.history ||= []; db.messages ||= []; db.awards ||= []; db.dms ||= []; db.challenges ||= {};
db.reports ||= [];
db.photos ||= []; db.posts ||= []; db.journeyMeta ||= {}; db.picks ||= []; db.meetups ||= {}; db.meetSpots ||= {}; db.partners ||= {}; db.passes ||= []; db.resets ||= {}; db.problems ||= []; db.squads ||= {};
if (!db.relSince) { db.relSince = new Date().toISOString(); for (const e of Object.values(db.events)) if (eventStatus(e) === 'ended') e.relDone = true; }
let saveTimer = null;
function save() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    saveTimer = null;
    fs.writeFile(DATA_FILE + '.tmp', JSON.stringify(db), err => {
      if (!err) fs.rename(DATA_FILE + '.tmp', DATA_FILE, () => {});
    });
  }, 400);
}
// when the host restarts us (every deploy), write any pending changes first
function saveNow() { try { fs.writeFileSync(DATA_FILE + '.tmp', JSON.stringify(db)); fs.renameSync(DATA_FILE + '.tmp', DATA_FILE); } catch (e) { console.error('final save failed', e.message); } }
for (const sig of ['SIGTERM', 'SIGINT']) process.on(sig, () => { clearTimeout(saveTimer); saveNow(); process.exit(0); });
// problems log: errors on people's phones and on the server, for the site owner to look at (Profile › Problems)
function noteProblem(p) {
  db.problems.push({ at: new Date().toISOString(), ...p });
  if (db.problems.length > 300) db.problems.splice(0, db.problems.length - 300);
  save();
}
process.on('uncaughtException', err => { console.error(err); noteProblem({ where: 'server', msg: String(err.message || err).slice(0, 300), detail: String(err.stack || '').split('\n').slice(1, 3).join(' ').slice(0, 300) }); });
process.on('unhandledRejection', err => { console.error(err); noteProblem({ where: 'server', msg: String(err?.message || err).slice(0, 300), detail: String(err?.stack || '').split('\n').slice(1, 3).join(' ').slice(0, 300) }); });
// automatic backups: a compressed copy every 6 hours, keeping the last 40 (about 10 days)
function backupNow() {
  try {
    fs.mkdirSync(BACKUP_DIR, { recursive: true });
    const name = `data-${new Date().toISOString().replace(/[:.]/g, '-')}.json.gz`;
    fs.writeFileSync(path.join(BACKUP_DIR, name), require('zlib').gzipSync(JSON.stringify(db)));
    const all = fs.readdirSync(BACKUP_DIR).filter(f => /^data-.*\.json\.gz$/.test(f)).sort();
    for (const f of all.slice(0, Math.max(0, all.length - 40))) fs.unlinkSync(path.join(BACKUP_DIR, f));
    return name;
  } catch (e) { console.error('backup failed', e.message); return null; }
}
setTimeout(backupNow, 60e3);
setInterval(backupNow, 6 * 3600e3);

// ---------- helpers ----------
const id = () => crypto.randomBytes(6).toString('base64url');
const str = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

// upcoming → soon (last 10 min: can still join, can start early) → live (joining closed) → ended
function eventStatus(e, now = Date.now()) {
  if (e.endedAt) return "ended";                 // everyone who set off has finished or ended their walk
  const start = Date.parse(e.startsAt);
  if (now < start - EARLY_START_MS) return 'upcoming';
  if (now < start) return 'soon';
  if (now < start + LIVE_WINDOW_MS) return 'live';
  return 'ended';
}
const canJoin = e => ['upcoming', 'soon'].includes(eventStatus(e));
const canStart = e => ['soon', 'live'].includes(eventStatus(e));
function publicParticipant(p) {
  const { lastCheer, route, _route, ...rest } = p; // routes travel separately (they can be large)
  return { ...rest, reliability: p.userId ? relScore(db.users[p.userId]) : null };
}
// ---------- reliability: do people turn up on time? ----------
// everyone starts at 50%. On time pushes it up (less as you near 100%); late nudges it down;
// each no-show in a row hurts more than the last (-8, -16, -24 …). Turning up resets the run.
const ON_TIME_MS = 10 * 60 * 1000; // starting within 10 minutes of the start time counts as on time
const relOf = u => (u.reliability ||= { score: 50, onTime: 0, late: 0, noShow: 0, lateCancel: 0, missStreak: 0 });
const relScore = u => (u ? Math.round(u.reliability?.score ?? 50) : 50);
function relApply(u, outcome) {
  if (!u || u.sample) return;
  const r = relOf(u);
  if (outcome === 'onTime') { r.onTime++; r.missStreak = 0; r.score += Math.max(2, (100 - r.score) * 0.12); }
  else if (outcome === 'late') { r.late++; r.missStreak = 0; r.score -= 4; }
  else if (outcome === 'noShow') { r.noShow++; r.missStreak++; r.score -= 8 * r.missStreak; }
  else if (outcome === 'lateCancel') { r.lateCancel++; r.score -= 5; }
  r.score = Math.max(0, Math.min(100, Math.round(r.score * 10) / 10));
  r.updatedAt = new Date().toISOString();
}
// once an event is over, score everyone who was in it (only events that end after this feature started)
function scoreEvent(e) {
  if (e.relDone || eventStatus(e) !== 'ended') return;
  e.relDone = true;
  const start = Date.parse(e.startsAt);
  for (const p of Object.values(e.participants)) {
    const u = db.users[p.userId]; if (!u) continue;
    if (p.startedAt) relApply(u, Date.parse(p.startedAt) <= start + ON_TIME_MS ? 'onTime' : 'late');
    else if (!e.official) relApply(u, 'noShow'); // missing a huge official event doesn't count against you
  }
  save();
}
const relView = u => { const r = u.reliability || {}; return { score: relScore(u), onTime: r.onTime || 0, late: r.late || 0, noShow: r.noShow || 0, lateCancel: r.lateCancel || 0, journeys: (r.onTime || 0) + (r.late || 0) }; };
function publicEvent(e) {
  const ps = Object.values(e.participants);
  return {
    ...e,
    status: eventStatus(e),
    participants: ps.map(publicParticipant),
    // big official events: only send the leaders' routes (everyone still sees their own, which the page keeps itself)
    routes: Object.fromEntries((e.official ? [...ps].sort((a, b) => b.distanceKm - a.distanceKm).slice(0, 30) : ps).map(p => [p.id, p.route || []])),
    cheers: e.cheers.slice(-60),
    spectators: Object.values(e.spectators || {}).map(x => ({ id: x.id, userId: x.userId, name: x.name, location: x.location, joinedAt: x.joinedAt, callOk: (e.callApproved || []).includes(x.userId) })),
    callRequests: (e.callRequests || []).filter(uid => Object.values(e.spectators || {}).some(x => x.userId === uid)),
  };
}
const mySpectator = (e, user) => (user ? Object.values(e.spectators || {}).find(x => x.userId === user.id) || null : null);
// a route planned in Explore, attached to an event so people nearby can follow it
function cleanPlannedRoute(r) {
  if (!r || typeof r !== 'object' || !Array.isArray(r.line)) return null;
  const pt = q => Array.isArray(q) && Number.isFinite(q[0]) && Number.isFinite(q[1]) && Math.abs(q[0]) <= 90 && Math.abs(q[1]) <= 180;
  const line = r.line.filter(pt).slice(0, 5000).map(q => [Math.round(q[0] * 1e6) / 1e6, Math.round(q[1] * 1e6) / 1e6]);
  if (line.length < 2) return null;
  const num = v => (Number.isFinite(Number(v)) ? Number(v) : 0);
  return {
    title: str(r.title, 160), themeLabel: str(r.themeLabel, 60), startLabel: str(r.startLabel, 120), distanceM: Math.round(num(r.distanceM)),
    line,
    steps: (Array.isArray(r.steps) ? r.steps : []).slice(0, 400).filter(s => pt([s?.lat, s?.lon]))
      .map(s => ({ lat: num(s.lat), lon: num(s.lon), text: str(s.text, 160), distanceM: Math.round(num(s.distanceM)) })),
    stops: (Array.isArray(r.stops) ? r.stops : []).slice(0, 10).filter(s => pt([s?.lat, s?.lon]))
      .map(s => ({ name: str(s.name, 120), lat: num(s.lat), lon: num(s.lon), kind: str(s.kind, 120), about: str(s.about, 400) })),
  };
}
const MAX_ROUTE_POINTS = 6000;
// accepts [[lat, lon], ...]; ignores anything that isn't a valid coordinate
function cleanPoints(pts) {
  if (!Array.isArray(pts)) return [];
  return pts.slice(0, 300).filter(q => Array.isArray(q) && q.length >= 2 && Number.isFinite(q[0]) && Number.isFinite(q[1])
    && Math.abs(q[0]) <= 90 && Math.abs(q[1]) <= 180).map(q => [Math.round(q[0] * 1e6) / 1e6, Math.round(q[1] * 1e6) / 1e6]);
}
function summary(e) {
  const { cheers, participants, routes, plannedRoute, ...rest } = publicEvent(e);
  rest.hasRoute = !!plannedRoute;
  return { ...rest, participantCount: participants.length,
    locations: [...new Set(participants.map(p => p.location).filter(Boolean))].slice(0, 6) };
}

function send(res, code, body) {
  res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(body));
}
function readBody(req, max = 1e5) {
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', c => { data += c; if (data.length > max) req.destroy(); });
    req.on('end', () => { try { resolve(data ? JSON.parse(data) : {}); } catch { reject(new Error('bad json')); } });
    req.on('error', reject);
  });
}
function readRaw(req, max) {
  return new Promise((resolve, reject) => {
    const chunks = []; let size = 0;
    req.on('data', c => { size += c.length; if (size > max) { reject(new Error('too big')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}
function serveVoice(res, name) {
  const m = /^([\w-]+)\.(\w+)$/.exec(name || '');
  if (!m || !AUDIO_MIME[m[2]]) return send(res, 404, { error: 'Not found' });
  fs.readFile(path.join(VOICE_DIR, name), (err, buf) => {
    if (err) return send(res, 404, { error: 'Not found' });
    res.writeHead(200, { 'Content-Type': AUDIO_MIME[m[2]], 'Content-Length': buf.length, 'Cache-Control': 'public, max-age=86400' });
    res.end(buf);
  });
}
// ---------- accounts & sessions ----------
const SESSION_DAYS = 30;
const sha256 = s => crypto.createHash('sha256').update(s).digest('hex');
function hashPassword(password, salt = crypto.randomBytes(16).toString('hex')) {
  return { salt, hash: crypto.scryptSync(password, salt, 64).toString('hex') };
}
function checkPassword(user, password) {
  if (!user.salt || !user.passwordHash) return false; // Google-only accounts have no password
  const { hash } = hashPassword(password, user.salt);
  return crypto.timingSafeEqual(Buffer.from(hash, 'hex'), Buffer.from(user.passwordHash, 'hex'));
}
function parseCookies(req) {
  const out = {};
  for (const part of String(req.headers.cookie || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}
function currentUser(req) {
  const t = parseCookies(req).pm_session;
  const s = t && db.sessions[sha256(t)];
  if (!s) return null;
  if (s.expires < Date.now()) { delete db.sessions[sha256(t)]; save(); return null; }
  const u = db.users[s.userId];
  return u && !u.suspended ? u : null; // suspended accounts are signed out everywhere
}
const isHttps = req => req.headers['x-forwarded-proto'] === 'https' || req.socket.encrypted;
const escHtml = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
// ---------- email (password resets) ----------
// set RESEND_API_KEY and MAIL_FROM (e.g. "PaceMates <hello@yourdomain.com>") to send real emails; until then links go to the server log
async function sendEmail({ to, subject, text, html }) {
  const key = process.env.RESEND_API_KEY, from = process.env.MAIL_FROM;
  if (!key || !from) { console.log(`[email not set up] to ${to}: ${subject}\n${text}`); return false; }
  try {
    const r = await fetch('https://api.resend.com/emails', { method: 'POST', headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from, to: [to], subject, text, html }), signal: AbortSignal.timeout(10000) });
    if (!r.ok) console.error('email failed', r.status, (await r.text()).slice(0, 200));
    return r.ok;
  } catch (e) { console.error('email failed', e.message); return false; }
}
function startSession(req, res, user) {
  const token = crypto.randomBytes(32).toString('hex');
  db.sessions[sha256(token)] = { userId: user.id, expires: Date.now() + SESSION_DAYS * 864e5 };
  save();
  res.setHeader('Set-Cookie', `pm_session=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_DAYS * 86400}${isHttps(req) ? '; Secure' : ''}`);
}
function endSession(req, res) {
  const t = parseCookies(req).pm_session;
  if (t) { delete db.sessions[sha256(t)]; save(); }
  res.setHeader('Set-Cookie', `pm_session=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${isHttps(req) ? '; Secure' : ''}`);
}
// ADMIN_USER_IDS: account ids (comma-separated) that can read the Contact us inbox
const SITE_THEMES = ['midnight', 'graphite', 'slate', 'storm', 'ash', 'steel', 'nordic'];
const isAdmin = u => !!u && String(process.env.ADMIN_USER_IDS || "").split(",").map(s => s.trim()).includes(u.id);
const publicUser = u => ({ id: u.id, name: u.name, location: u.location, email: u.email, isAdmin: isAdmin(u), about: u.about || null,
  google: !!u.googleSub, hasPassword: !!u.passwordHash });
// check a "Sign in with Google" token with Google, and make sure it was issued for PaceMates
async function verifyGoogleToken(credential) {
  if (!GOOGLE_CLIENT_ID || typeof credential !== 'string' || credential.length > 4096) return null;
  let r;
  try { r = await fetch('https://oauth2.googleapis.com/tokeninfo?id_token=' + encodeURIComponent(credential), { signal: AbortSignal.timeout(10000) }); } catch { return null; }
  if (!r.ok) return null;
  const t = await r.json().catch(() => null);
  if (!t || t.aud !== GOOGLE_CLIENT_ID) return null;
  if (t.iss !== 'accounts.google.com' && t.iss !== 'https://accounts.google.com') return null;
  if (!(Number(t.exp) * 1000 > Date.now())) return null;
  if (t.email_verified !== true && t.email_verified !== 'true') return null;
  return { sub: String(t.sub), email: String(t.email || '').toLowerCase(), name: String(t.given_name || t.name || '').trim() };
}
// answers from the sign-up questions (what they want from PaceMates, level, weekly goal…)
const ABOUT_OPTIONS = {
  goals: ["fitter", "people", "race", "explore", "motivation", "wellbeing", "habit", "weight"],
  experience: ["new", "some", "regular", "athlete"],
  fitness: ["walk20", "walk60", "run5", "run10"],
  activity: ["walk", "run", "both"],
  level: ["starting", "returning", "regular", "competitive"],
  frequency: ["1-2", "3-4", "5+"],
  times: ["morning", "lunch", "evening", "weekends"],
};
function cleanAbout(b) {
  const pickMany = (k, v) => (Array.isArray(v) ? v : []).filter(x => ABOUT_OPTIONS[k].includes(x)).slice(0, 8);
  const pickOne = (k, v) => (ABOUT_OPTIONS[k].includes(v) ? v : null);
  const km = Number(b.weeklyKm);
  return { goals: pickMany("goals", b.goals), experience: pickOne("experience", b.experience), fitness: pickOne("fitness", b.fitness), activity: pickOne("activity", b.activity), level: pickOne("level", b.level),
    frequency: pickOne("frequency", b.frequency), weeklyKm: km >= 1 && km <= 300 ? Math.round(km) : null,
    times: pickMany("times", b.times), bio: str(b.bio, 200), at: new Date().toISOString() };
}
const findUserByEmail = email => Object.values(db.users).find(u => u.email === email) || null;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// failed sign-in throttle: 10 failures per IP per 15 minutes
const failures = new Map();
function tooManyFailures(ip) {
  const f = failures.get(ip);
  if (!f || Date.now() - f.first > 15 * 60e3) return false;
  return f.count >= 10;
}
function noteFailure(ip) {
  const f = failures.get(ip);
  if (!f || Date.now() - f.first > 15 * 60e3) failures.set(ip, { first: Date.now(), count: 1 }); else f.count++;
}

async function authApi(req, res, action) {
  const ip = req.headers['cf-connecting-ip'] || req.socket.remoteAddress;
  if (action === 'me' && req.method === 'GET') {
    const u = currentUser(req);
    return send(res, 200, { user: u ? { ...publicUser(u), blocked: blockedBy(u), following: following(u) } : null });
  }
  if (action === 'stats' && req.method === 'GET') {
    const u = currentUser(req);
    if (!u) return send(res, 401, { error: 'Please sign in.' });
    const mine = db.results.filter(r => r.userId === u.id && r.timeMs > 0);
    const summarise = act => {
      const list = mine.filter(r => r.activity === act);
      const long = list.filter(r => r.distanceKm >= 5);
      const best = long.reduce((a, r) => (!a || r.timeMs / r.distanceKm < a.timeMs / a.distanceKm ? r : a), null);
      return { count: list.length, totalKm: Math.round(list.reduce((s, r) => s + r.distanceKm, 0) * 100) / 100,
        bestPaceSecPerKm: best ? best.timeMs / 1000 / best.distanceKm : null };
    };
    const recent = mine.slice(-8).reverse().map(r => ({ activity: r.activity, distanceKm: r.distanceKm, timeMs: r.timeMs,
      finishedAt: r.finishedAt, title: db.events[r.eventId]?.title || 'Walk or run' }));
    return send(res, 200, { walk: summarise('walk'), run: summarise('run'), recent });
  }
  if (req.method !== 'POST') return send(res, 405, { error: 'Method not allowed' });
  const b = await readBody(req);

  if (action === 'signup') {
    const email = str(b.email, 120).toLowerCase();
    const name = str(b.name, 40), location = str(b.location, 60);
    const password = typeof b.password === 'string' ? b.password : '';
    if (!EMAIL_RE.test(email)) return send(res, 400, { error: 'Enter a valid email address.' });
    if (!name) return send(res, 400, { error: 'Enter your name.' });
    if (!location) return send(res, 400, { error: 'Enter your city and country.' });
    if (password.length < 8) return send(res, 400, { error: 'Password must be at least 8 characters.' });
    if (password.length > 200) return send(res, 400, { error: 'Password is too long.' });
    if (b.agree !== true) return send(res, 400, { error: 'Please confirm you are 18 or older and agree to the Terms of Use and Privacy Policy.' });
    if (findUserByEmail(email)) return send(res, 409, { error: 'An account with that email already exists. Try signing in.' });
    const { salt, hash } = hashPassword(password);
    const user = { id: id(), email, name, location, salt, passwordHash: hash, createdAt: new Date().toISOString(), termsAt: new Date().toISOString() };
    db.users[user.id] = user;
    startSession(req, res, user);
    return send(res, 201, { user: publicUser(user) });
  }

  if (action === 'google') {
    if (tooManyFailures(ip)) return send(res, 429, { error: 'Too many attempts. Try again in a few minutes.' });
    if (!GOOGLE_CLIENT_ID) return send(res, 404, { error: 'Google sign-in is not set up yet.' });
    const g = await verifyGoogleToken(b.credential);
    if (!g || !g.sub || !EMAIL_RE.test(g.email)) { noteFailure(ip); return send(res, 401, { error: 'Google sign-in did not work. Please try again.' }); }
    let user = Object.values(db.users).find(u => u.googleSub === g.sub) || findUserByEmail(g.email);
    if (user && user.sample) return send(res, 409, { error: 'That email cannot be used.' });
    if (user && user.suspended) return send(res, 403, { error: 'This account has been suspended for breaking the Community Guidelines. Contact us if you think this is a mistake.' });
    let created = false;
    if (user) {
      if (user.googleSub && user.googleSub !== g.sub) return send(res, 409, { error: 'That email is linked to a different Google account.' });
      if (!user.googleSub) { user.googleSub = g.sub; save(); } // Google has confirmed they own this email, so link it
    } else {
      if (b.agree !== true) return send(res, 400, { error: 'Please confirm you are 18 or older and agree to the Terms of Use and Privacy Policy.' });
      user = { id: id(), email: g.email, name: str(g.name, 40) || g.email.split('@')[0].slice(0, 40), location: str(b.location, 60),
        googleSub: g.sub, createdAt: new Date().toISOString(), termsAt: new Date().toISOString() };
      db.users[user.id] = user;
      save();
      created = true;
    }
    startSession(req, res, user);
    return send(res, created ? 201 : 200, { user: publicUser(user), created });
  }

  if (action === 'login') {
    if (tooManyFailures(ip)) return send(res, 429, { error: 'Too many attempts. Try again in a few minutes.' });
    const email = str(b.email, 120).toLowerCase();
    const user = findUserByEmail(email);
    if (user && !user.sample && user.suspended && typeof b.password === 'string' && checkPassword(user, b.password)) return send(res, 403, { error: 'This account has been suspended for breaking the Community Guidelines. Contact us if you think this is a mistake.' });
    if (!user || user.sample || user.suspended || typeof b.password !== 'string' || !checkPassword(user, b.password)) { // sample members can't sign in
      noteFailure(ip);
      return send(res, 401, { error: 'Email or password is incorrect.' });
    }
    startSession(req, res, user);
    return send(res, 200, { user: publicUser(user) });
  }

  if (action === 'delete') {
    const user = currentUser(req);
    if (!user) return send(res, 401, { error: 'Please sign in.' });
    if (tooManyFailures(ip)) return send(res, 429, { error: 'Too many attempts. Try again in a few minutes.' });
    if (user.passwordHash) {
      if (typeof b.password !== 'string' || !checkPassword(user, b.password)) { noteFailure(ip); return send(res, 401, { error: 'That password is not right.' }); }
    } else if (b.confirm !== 'DELETE') return send(res, 400, { error: 'Type DELETE to confirm.' });
    deleteAccount(user);
    endSession(req, res);
    return send(res, 200, { ok: true });
  }

  if (action === 'forgot') {
    // always the same answer, so nobody can find out whether an email has an account
    if (tooManyFailures(ip)) return send(res, 429, { error: 'Too many attempts. Try again in a few minutes.' });
    noteFailure(ip); // counts towards the limit, so this can't be used to spam someone
    const email = str(b.email, 120).toLowerCase();
    const user = EMAIL_RE.test(email) && findUserByEmail(email);
    if (user && !user.sample && !user.suspended) {
      const base = process.env.PUBLIC_URL || `https://${req.headers.host}`;
      if (!user.passwordHash && user.googleSub) {
        sendEmail({ to: user.email, subject: 'Signing in to PaceMates', text: `Hi ${user.name},\n\nYour PaceMates account uses Google to sign in, so there's no password to reset. Just tap "Continue with Google" on the sign-in page:\n${base}/#/signin\n\nPaceMates` });
      } else {
        const token = crypto.randomBytes(32).toString('base64url');
        for (const [k, r] of Object.entries(db.resets)) if (r.userId === user.id || r.exp < Date.now()) delete db.resets[k];
        db.resets[sha256(token)] = { userId: user.id, exp: Date.now() + 3600e3 };
        save();
        const link = `${base}/#/reset?t=${token}`;
        sendEmail({ to: user.email, subject: 'Reset your PaceMates password',
          text: `Hi ${user.name},\n\nTap this link to choose a new password (it works for 1 hour):\n${link}\n\nIf you didn't ask for this, you can ignore this email. Your password won't change.\n\nPaceMates`,
          html: `<div style="font-family:-apple-system,Segoe UI,sans-serif;max-width:480px;margin:auto;padding:24px;color:#222"><h2 style="margin:0 0 12px">Reset your password</h2><p>Hi ${escHtml(user.name)},</p><p>Tap the button to choose a new password. The link works for 1 hour.</p><p style="margin:24px 0"><a href="${link}" style="background:#e8692e;color:#fff;padding:12px 22px;border-radius:999px;text-decoration:none;font-weight:700">Choose a new password</a></p><p style="color:#666;font-size:14px">If you didn't ask for this, you can ignore this email. Your password won't change.</p></div>` });
      }
    }
    return send(res, 200, { ok: true });
  }
  if (action === 'reset') {
    if (tooManyFailures(ip)) return send(res, 429, { error: 'Too many attempts. Try again in a few minutes.' });
    const r = db.resets[sha256(str(b.token, 100))];
    if (!r || r.exp < Date.now()) { noteFailure(ip); return send(res, 400, { error: 'This reset link has expired or already been used. Ask for a new one.' }); }
    const user = db.users[r.userId];
    const password = typeof b.password === 'string' ? b.password : '';
    if (!user) return send(res, 400, { error: 'This reset link is no longer valid.' });
    if (password.length < 8) return send(res, 400, { error: 'Password must be at least 8 characters.' });
    if (password.length > 200) return send(res, 400, { error: 'Password is too long.' });
    const { salt, hash } = hashPassword(password);
    user.salt = salt; user.passwordHash = hash;
    delete db.resets[sha256(str(b.token, 100))];
    for (const [k, sess] of Object.entries(db.sessions)) if (sess.userId === user.id) delete db.sessions[k]; // sign out everywhere else
    startSession(req, res, user);
    return send(res, 200, { user: publicUser(user) });
  }
  if (action === 'logout') {
    endSession(req, res);
    return send(res, 200, { ok: true });
  }

  if (action === 'about' && req.method === 'POST') {
    const user = currentUser(req);
    if (!user) return send(res, 401, { error: 'Please sign in.' });
    user.about = cleanAbout(b);
    save();
    return send(res, 200, { user: publicUser(user) });
  }
  if (action === 'me') {
    const user = currentUser(req);
    if (!user) return send(res, 401, { error: 'Please sign in.' });
    const name = str(b.name, 40), location = str(b.location, 60);
    if (!name || !location) return send(res, 400, { error: 'Name and location are required.' });
    user.name = name; user.location = location;
    // carry the new details into events that haven't finished yet
    for (const e of Object.values(db.events)) {
      if (eventStatus(e) === 'ended') continue;
      if (e.hostUserId === user.id) e.hostName = name;
      for (const p of Object.values(e.participants)) {
        if (p.userId !== user.id) continue;
        p.name = name; p.location = location;
        broadcast(e.id, { type: 'participant', participant: publicParticipant(p) });
      }
    }
    save();
    return send(res, 200, { user: publicUser(user) });
  }
  return send(res, 404, { error: 'Not found' });
}

// ---------- explore (suggested routes) ----------
// Planning calls public OpenStreetMap services, so keep it to signed-in people and a sensible rate.
const journeyUse = new Map(); // userId -> [timestamps]
function journeyRateOk(userId) {
  const now = Date.now(), list = (journeyUse.get(userId) || []).filter(t => now - t < 10 * 60e3);
  if (list.length >= 25) return false;
  list.push(now); journeyUse.set(userId, list); return true;
}
const coord = (lat, lon) => {
  const a = Number(lat), o = Number(lon);
  return Number.isFinite(a) && Number.isFinite(o) && Math.abs(a) <= 90 && Math.abs(o) <= 180 ? [a, o] : null;
};
const clientLogUse = new Map();
// ---- place photos, served from PaceMates itself (so blockers and network filters can't stop them) ----
const IMG_HOSTS = new Set(['upload.wikimedia.org', 'thumb.wikimedia.org']);
const imgCache = new Map(); let imgBytes = 0; // small in-memory cache of recent photos (about 40 MB at most)
async function imgProxy(req, res, url) {
  let target;
  try { target = new URL(url.searchParams.get('u') || ''); } catch { return send(res, 400, { error: 'Bad photo address' }); }
  if (target.protocol !== 'https:' || !IMG_HOSTS.has(target.hostname)) return send(res, 400, { error: 'Not an allowed photo' });
  const key = target.href;
  let hit = imgCache.get(key);
  if (!hit) {
    let r;
    try { r = await fetch(key, { headers: { 'User-Agent': 'PaceMatesPrototype/0.1 (' + (process.env.PUBLIC_URL || 'local') + '; walk-together site)' }, signal: AbortSignal.timeout(15000) }); } catch { r = null; }
    // a size Wikimedia won't make (e.g. bigger than the original): fall back to the original file
    if ((!r || !r.ok) && /\/thumb\//.test(key)) {
      const orig = key.replace('/thumb/', '/').replace(/\/[^/]+$/, '').replace('thumb.wikimedia.org', 'upload.wikimedia.org');
      try { r = await fetch(orig, { headers: { 'User-Agent': 'PaceMatesPrototype/0.1' }, signal: AbortSignal.timeout(15000) }); } catch { r = null; }
    }
    const type = r?.headers.get('content-type') || '';
    if (!r || !r.ok || !type.startsWith('image/')) { res.writeHead(404, { 'Cache-Control': 'public, max-age=300' }); return res.end(); }
    const buf = Buffer.from(await r.arrayBuffer());
    if (buf.length > 4e6) { res.writeHead(413); return res.end(); }
    hit = { type, buf };
    imgCache.set(key, hit); imgBytes += buf.length;
    while (imgBytes > 40e6 && imgCache.size) { const [k, v] = imgCache.entries().next().value; imgCache.delete(k); imgBytes -= v.buf.length; }
  }
  res.writeHead(200, { 'Content-Type': hit.type, 'Cache-Control': 'public, max-age=604800, immutable', 'Content-Length': hit.buf.length });
  res.end(hit.buf);
}
const routeCache = new Map(); // planned Explore routes, shared across everyone
const ROUTE_TTL = 30 * 864e5;  // streets barely change: a planned area stays good for a month, so quiet spells don't make Explore slow again
// older saved quiet loops all had the same name: give each one a direction instead
const DIRS = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'];
function nameLoops(start, options) {
  return options.map(o => {
    if (o.title !== 'Quiet back-streets loop' || !o.line?.length) return o;
    const far = o.line.reduce((b, q) => (haversineM(start, q) > b.d ? { q, d: haversineM(start, q) } : b), { q: start, d: -1 }).q;
    const deg = (Math.atan2(far[1] - start[1], far[0] - start[0]) * 180 / Math.PI + 360) % 360;
    return { ...o, title: `Quiet loop to the ${DIRS[Math.round(deg / 45) % 8]}` };
  });
}   // streets don't change much: a planned area stays good for a week
// plan (or reuse) one page of routes for an area, category, distance band and walk/run
function planCategory(start, activity, category, band, page = 0) {
  const ck = `v2|${start[0].toFixed(3)},${start[1].toFixed(3)}|${category}|${band}|${activity}|${page}`;
  let hit = routeCache.get(ck);
  if (!hit || Date.now() - hit.at > ROUTE_TTL) {
    hit = { at: Date.now() };
    hit.value = (async () => {
      const prev = page > 0 ? await planCategory(start, activity, category, band, page - 1) : null; // later pages avoid earlier places
      return explore.byCategory({ start, activity, category, band, page, usedIds: prev?.usedIds || [] });
    })();
    routeCache.set(ck, hit);
    hit.value.then(r => { hit.data = r; hit.done = true;
      if (!explore.hasPhotos(r)) hit.at = Date.now() - ROUTE_TTL + 120e3; // retry missing photos after 2 minutes
      else if (r.partial) hit.at = Date.now() - ROUTE_TTL + 10 * 60e3; // planned while Wikipedia was busy: redo it properly in 10 minutes
      saveExploreSoon(); },
      () => routeCache.delete(ck)); // don't keep failures
    if (routeCache.size > 3000) routeCache.delete(routeCache.keys().next().value);
  }
  return hit.value;
}
// planned routes and looked-up places are kept on disk, so a redeploy doesn't make Explore slow again
const EXPLORE_FILE = path.join(path.dirname(DATA_FILE), 'explore-cache.json');
try {
  const saved = JSON.parse(fs.readFileSync(EXPLORE_FILE, 'utf8'));
  for (const [k, at, data] of saved.routes || []) if (Date.now() - at < ROUTE_TTL) routeCache.set(k, { at, data, done: true, value: Promise.resolve(data) });
  explore.restore(saved.lib);
  console.log(`[explore] restored ${routeCache.size} planned route sets`);
} catch { /* nothing saved yet */ }
let exploreSaveTimer = null;
function saveExploreSoon() {
  if (exploreSaveTimer) return;
  exploreSaveTimer = setTimeout(() => {
    exploreSaveTimer = null;
    const routes = [...routeCache].filter(([, h]) => h.done).map(([k, h]) => [k, h.at, h.data]).slice(-1500);
    fs.writeFile(EXPLORE_FILE + '.tmp', JSON.stringify({ routes, lib: explore.snapshot() }), err => { if (!err) fs.rename(EXPLORE_FILE + '.tmp', EXPLORE_FILE, () => {}); });
  }, 20000);
}
// opening Explore plans every category for that spot in the background, one at a time, so switching is instant
const warming = new Set();
async function warmArea(start, activity, band, first) {
  const spot = `${start[0].toFixed(3)},${start[1].toFixed(3)}|${band}|${activity}`;
  if (warming.has(spot)) return;
  warming.add(spot);
  try {
    const cats = [first, ...Object.keys(explore.CATEGORIES).filter(c => c !== first)];
    for (const c of cats) { try { await planCategory(start, activity, c, band, 0); } catch { /* skip */ } }
    try { await planCategory(start, activity, first, band, 1); } catch { /* "Load more" ready too */ }
  } finally { setTimeout(() => warming.delete(spot), 10 * 60e3); }
}
async function exploreApi(req, res, action, url) {
  const user = currentUser(req);
  if (!user) return send(res, 401, { error: 'Please sign in to explore routes.' });
  if (action !== "warm" && !journeyRateOk(user.id)) return send(res, 429, { error: 'Lots of planning! Give it a few minutes and try again.' });
  try {
    if (action === 'geocode' && req.method === 'GET') {
      const q = str(url.searchParams.get('q'), 120);
      if (!q) return send(res, 400, { error: 'Type a place to search for.' });
      return send(res, 200, { results: await explore.geocode(q) });
    }
    if (action === "warm" && req.method === "GET") {
      const start = coord(url.searchParams.get("lat"), url.searchParams.get("lon"));
      if (start) {
        explore.warm(start, Math.min(Math.max(Number(url.searchParams.get("km")) || 3, 1), 30));
        const cat = url.searchParams.get("category"), band = url.searchParams.get("band");
        if (Object.keys(explore.CATEGORIES).includes(cat) && Object.keys(explore.BANDS).includes(band))
          warmArea(start, url.searchParams.get("activity") === "run" ? "run" : "walk", band, cat);
      }
      return send(res, 202, { ok: true });
    }
    if (action === 'photos' && req.method === 'GET') {
      const start = coord(url.searchParams.get('lat'), url.searchParams.get('lon'));
      if (!start) return send(res, 400, { error: 'Missing location.' });
      const photos = await explore.nearbyPhotos(start);
      console.log(`[explore] nearby photos near ${start[0].toFixed(2)},${start[1].toFixed(2)}: ${photos.length}`);
      return send(res, 200, { photos });
    }
    if (action === 'landmarks' && req.method === 'GET') {
      const start = coord(url.searchParams.get('lat'), url.searchParams.get('lon'));
      if (!start) return send(res, 400, { error: 'Missing location.' });
      const km = Math.min(Math.max(Number(url.searchParams.get('radiusKm')) || 3, 0.5), 10);
      const minKm = Math.min(Math.max(Number(url.searchParams.get('minKm')) || 0.6, 0.2), km * 0.8);
      return send(res, 200, { landmarks: await explore.landmarks(start, km * 1000, minKm * 1000) });
    }
    if (req.method !== 'POST') return send(res, 405, { error: 'Method not allowed' });
    const b = await readBody(req);
    const start = coord(b.lat, b.lon);
    if (!start) return send(res, 400, { error: 'Missing location.' });
    if (action === 'category') {
      const old = { scenic: 'nature', parks: 'nature', waterside: 'nature' }[b.category]; // older pages and saved choices
      const category = Object.keys(explore.CATEGORIES).includes(old || b.category) ? (old || b.category) : 'landmarks';
      const band = Object.keys(explore.BANDS).includes(b.band) ? b.band : '3-6';
      // the same area, category and distance is planned once and shared by everyone for 6 hours
      const activity = b.activity === 'run' ? 'run' : 'walk';
      const page = Math.min(Math.max(Math.floor(Number(b.page)) || 0, 0), 5);
      const t0 = Date.now();
      const { usedIds, ...out } = await planCategory(start, activity, category, band, page);
      out.options = nameLoops(start, out.options);
      console.log(`[explore] ${category} ${band} ${activity} p${page} near ${start[0].toFixed(2)},${start[1].toFixed(2)}: ${out.options.length} routes, ${out.options.filter(o => o.cover || o.stops.some(x => x.img)).length} with photos, ${Date.now() - t0} ms`);
      return send(res, 200, { ...out, more: page < 5 });
    }
    if (action === 'suggest') {
      const distanceKm = Number(b.distanceKm);
      if (!(distanceKm >= 1 && distanceKm <= 30)) return send(res, 400, { error: 'Pick a distance between 1 and 30 km.' });
      const prefs = (Array.isArray(b.prefs) ? b.prefs : []).filter(p => ['quiet', 'parks', 'scenery', 'water', 'landmarks'].includes(p));
      return send(res, 200, await explore.suggest({ start, activity: b.activity === 'run' ? 'run' : 'walk', distanceKm, prefs }));
    }
    if (action === 'to') {
      const dest = coord(b.to?.lat, b.to?.lon);
      if (!dest) return send(res, 400, { error: 'Pick a place to go to.' });
      if (explore.dist(start, dest) > 25000) return send(res, 400, { error: 'That place is too far away for a walk or run.' });
      return send(res, 200, { option: await explore.toPlace(start, { name: str(b.to.name, 120) || "your destination", kind: str(b.to.kind, 120), about: str(b.to.about, 400), lat: dest[0], lon: dest[1] }, !!b.roundTrip) });
    }
    return send(res, 404, { error: 'Not found' });
  } catch (err) {
    if (err.message === 'bad json') throw err;
    return send(res, 503, { error: err.message || 'Route planning is unavailable right now.' });
  }
}

// ---------- journeys (your history of walks and runs) ----------
// Merges event participations (including finished ones you later left) with Explore journeys.
function shape(route, max = 80) {
  if (!route?.length) return [];
  const step = Math.max(1, Math.ceil(route.length / max));
  const out = route.filter((_, i) => i % step === 0);
  if (out[out.length - 1] !== route[route.length - 1]) out.push(route[route.length - 1]);
  return out;
}
function historyFor(user) {
  const items = [];
  const seenEvents = new Set();
  for (const e of Object.values(db.events)) {
    const p = myParticipant(e, user);
    if (!p?.startedAt) continue;
    seenEvents.add(e.id);
    const end = p.finishedAt || p.endedAt || p.lastUpdate || p.startedAt;
    items.push({ id: 'e-' + e.id, kind: 'event', eventId: e.id, title: e.title, activity: e.activity, level: e.level,
      distanceKm: p.distanceKm, targetKm: e.distanceKm, timeMs: Date.parse(end) - Date.parse(p.startedAt),
      finished: !!p.finishedAt || (!!e.open && !!p.endedAt), stopped: !!p.endedAt && !e.open, rank: e.open ? null : p.finishRank || null, open: !!e.open, people: Object.keys(e.participants).length,
      inProgress: !p.finishedAt && !p.endedAt && eventStatus(e) !== "ended", at: p.startedAt, route: p.route || [] });
  }
  for (const r of db.results) {
    if (r.userId !== user.id || seenEvents.has(r.eventId)) continue;
    items.push({ id: 'r-' + r.id, kind: 'event', eventId: db.events[r.eventId] ? r.eventId : null, title: db.events[r.eventId]?.title || `Event ${r.activity}`,
      activity: r.activity, distanceKm: r.distanceKm, targetKm: r.distanceKm, timeMs: r.timeMs, finished: true, rank: null,
      at: new Date(Date.parse(r.finishedAt) - r.timeMs).toISOString(), route: r.route || [] });
  }
  for (const h of db.history) {
    if (h.userId !== user.id) continue;
    items.push({ id: "x-" + h.id, kind: h.kind || "explore", eventId: h.eventId && db.events[h.eventId] ? h.eventId : null, stopped: h.kind === "event", title: h.title, activity: h.activity, distanceKm: h.distanceKm, targetKm: h.plannedKm,
      timeMs: h.timeMs, finished: h.completed, at: h.startedAt, route: h.route || [] });
  }
  return items.sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
}
async function historyApi(req, res, itemId) {
  const user = currentUser(req);
  if (!user) return send(res, 401, { error: 'Please sign in to see your journeys.' });
  if (req.method === 'GET' && !itemId) {
    return send(res, 200, { journeys: historyFor(user).map(({ route, ...rest }) => ({ ...rest, shape: shape(route) })) });
  }
  if (req.method === 'GET') {
    const item = historyFor(user).find(x => x.id === itemId);
    return item ? send(res, 200, item) : send(res, 404, { error: 'Journey not found.' });
  }
  if (req.method === 'POST' && !itemId) {
    // a finished (or ended early) Explore journey; the route is the person's own and only they can see it
    const b = await readBody(req, 400e3);
    const distanceKm = Number(b.distanceKm), timeMs = Number(b.timeMs);
    if (!(distanceKm >= 0.1 && distanceKm <= 100)) return send(res, 400, { error: 'Too short to save.' });
    if (!(timeMs > 0 && timeMs < 24 * 3600e3)) return send(res, 400, { error: 'Invalid time.' });
    if (distanceKm * 1000 / (timeMs / 1000) > MAX_SPEED_MPS) return send(res, 400, { error: 'That was faster than anyone can move on foot.' });
    const route = (Array.isArray(b.route) ? b.route : []).slice(0, 4000).filter(q => Array.isArray(q) && Number.isFinite(q[0]) && Number.isFinite(q[1])
      && Math.abs(q[0]) <= 90 && Math.abs(q[1]) <= 180).map(q => [Math.round(q[0] * 1e6) / 1e6, Math.round(q[1] * 1e6) / 1e6]);
    const h = { id: id(), userId: user.id, title: str(b.title, 120) || 'Explore journey', activity: b.activity === 'run' ? 'run' : 'walk',
      distanceKm: Math.round(distanceKm * 100) / 100, plannedKm: Number(b.plannedKm) > 0 ? Math.round(Number(b.plannedKm) * 100) / 100 : null,
      timeMs: Math.round(timeMs), completed: !!b.completed, startedAt: new Date(Date.now() - timeMs).toISOString(), route,
      pickId: db.picks.some(x => x.id === b.pickId) ? b.pickId : undefined }; // followed someone's recommended route
    db.history.push(h);
    save();
    return send(res, 201, { id: 'x-' + h.id });
  }
  if (req.method === 'POST' && itemId === 'delete') {
    // remove one of your own Explore journeys
    const b = await readBody(req);
    const i = db.history.findIndex(h => "x-" + h.id === b.id && h.userId === user.id && (h.kind || "explore") === "explore");
    if (i < 0) return send(res, 404, { error: 'Journey not found.' });
    db.history.splice(i, 1); save();
    return send(res, 200, { ok: true });
  }
  return send(res, 405, { error: 'Method not allowed' });
}

// ---------- profile: personal bests, people in common, recent journeys ----------
function profileApi(req, res) {
  const user = currentUser(req);
  if (!user) return send(res, 401, { error: 'Please sign in.' });
  const all = historyFor(user).filter(j => !j.inProgress);
  const light = j => ({ id: j.id, kind: j.kind, title: j.title, activity: j.activity, distanceKm: j.distanceKm, timeMs: j.timeMs,
    finished: j.finished, stopped: j.stopped || false, rank: j.rank || null, at: j.at, shape: shape(j.route, 60) });
  const bests = {};
  for (const act of ['run', 'walk']) {
    const list = all.filter(j => j.activity === act && j.distanceKm > 0);
    const longest = list.reduce((a, j) => (!a || j.distanceKm > a.distanceKm ? j : a), null);
    // fastest: best average pace over at least 1 km (so a quick sprint to the corner doesn't count)
    const timed = list.filter(j => j.timeMs > 0 && j.distanceKm >= 1);
    const fastest = timed.reduce((a, j) => (!a || j.timeMs / j.distanceKm < a.timeMs / a.distanceKm ? j : a), null);
    bests[act] = {
      count: list.length, totalKm: Math.round(list.reduce((s, j) => s + j.distanceKm, 0) * 100) / 100,
      longest: longest && light(longest),
      fastest: fastest && { ...light(fastest), paceSecPerKm: fastest.timeMs / 1000 / fastest.distanceKm },
    };
  }
  // people you've set off with most often (both of you started the same event)
  const together = new Map();
  for (const e of Object.values(db.events)) {
    const me = myParticipant(e, user);
    if (!me?.startedAt) continue;
    for (const p of Object.values(e.participants)) {
      if (p.userId === user.id || !p.startedAt || !db.users[p.userId]) continue;
      const t = together.get(p.userId) || { count: 0, last: '' };
      t.count++; if (e.startsAt > t.last) t.last = e.startsAt;
      together.set(p.userId, t);
    }
  }
  const buddies = [...together.entries()].sort((a, b) => b[1].count - a[1].count || b[1].last.localeCompare(a[1].last)).slice(0, 5)
    .map(([uid, t]) => ({ userId: uid, name: db.users[uid].name, location: db.users[uid].location, sample: !!db.users[uid].sample, count: t.count, last: t.last }));
  const unread = isAdmin(user) ? db.messages.filter(m => !m.read).length : 0;
  const trophies = db.awards.filter(a => a.userId === user.id).slice().reverse();
  // this week so far (Monday 00:00 UTC), for the weekly goal
  const wk = new Date(); wk.setUTCHours(0, 0, 0, 0); wk.setUTCDate(wk.getUTCDate() - ((wk.getUTCDay() + 6) % 7));
  const weekKm = Math.round(all.filter(j => Date.parse(j.at) >= wk.getTime()).reduce((s2, j) => s2 + j.distanceKm, 0) * 100) / 100;
  return send(res, 200, { bests, buddies, trophies, weekKm, reliability: relView(user), about: user.about || null, recent: all.slice(0, 5).map(light), journeyCount: all.length, inbox: isAdmin(user) ? { unread, reports: db.reports.filter(r => r.status === 'open').length } : null });
}

// ---------- contact us ----------
const contactUse = new Map();
async function contactApi(req, res, action) {
  const user = currentUser(req);
  if (!action && req.method === 'POST') {
    // signed-out people can write in too (needed for support and account deletion requests); they give an email instead
    const who = user ? user.id : 'ip:' + (req.headers['cf-connecting-ip'] || req.headers['x-forwarded-for'] || req.socket.remoteAddress);
    const now = Date.now(), recentSends = (contactUse.get(who) || []).filter(t => now - t < 3600e3);
    if (recentSends.length >= 5) return send(res, 429, { error: 'Thanks! You\'ve sent a few messages already. Please try again later.' });
    const b = await readBody(req);
    const topics = ['question', 'problem', 'idea', 'safety', 'delete', 'partner', 'other'];
    const message = str(b.message, 2000);
    const email = user ? user.email : str(b.email, 120).toLowerCase();
    if (!user && !EMAIL_RE.test(email)) return send(res, 400, { error: 'Enter your email address so we can reply.' });
    if (message.length < 5) return send(res, 400, { error: 'Please write a little more so we can help.' });
    recentSends.push(now); contactUse.set(who, recentSends);
    db.messages.push({ id: id(), userId: user?.id || null, name: user?.name || '(not signed in)', email, signedIn: !!user, topic: topics.includes(b.topic) ? b.topic : 'other',
      message, at: new Date().toISOString(), read: false });
    if (db.messages.length > 2000) db.messages.splice(0, db.messages.length - 2000);
    save();
    return send(res, 201, { ok: true });
  }
  // inbox: only for admin accounts (ADMIN_USER_IDS)
  if (!user || !isAdmin(user)) return send(res, 404, { error: 'Not found' });
  if (action === 'inbox' && req.method === 'GET') return send(res, 200, { messages: db.messages.slice().reverse() });
  if (action === 'read' && req.method === 'POST') {
    const b = await readBody(req);
    const m = db.messages.find(x => x.id === b.id);
    if (m) { m.read = b.read !== false; save(); }
    return send(res, 200, { ok: true });
  }
  return send(res, 405, { error: 'Method not allowed' });
}

// ---------- group calls (kept in memory; a call ends when the server restarts) ----------
const callRooms = new Map();  // eventId -> Map(participantId -> { name, seen })
const callBox = new Map();    // "eventId|participantId" -> [{ from, data }]
function callMembers(eid) {
  const room = callRooms.get(eid); if (!room) return [];
  const now = Date.now();
  let dropped = false;
  for (const [pid, m] of room) if (now - m.seen > 20000) { room.delete(pid); dropped = true; } // phone went away without saying goodbye
  if (dropped) setTimeout(() => broadcast(eid, { type: "call", members: callMembers(eid) }), 0);
  return [...room].map(([pid, m]) => ({ pid, name: m.name }));
}
// optional relay server for phones behind strict networks (TURN_URL / TURN_USER / TURN_PASS)
const ICE_SERVERS = [{ urls: ["stun:stun.l.google.com:19302", "stun:stun1.l.google.com:19302"] }]
  .concat(process.env.TURN_URL ? [{ urls: process.env.TURN_URL.split(","), username: process.env.TURN_USER || "", credential: process.env.TURN_PASS || "" }] : []);

// ---------- safety: blocking, reports, account deletion ----------
const blockedBy = u => (Array.isArray(u?.blocked) ? u.blocked.filter(id => db.users[id]) : []);
// either person has blocked the other
const blockedEither = (a, b) => !!a && !!b && (blockedBy(a).includes(b.id) || blockedBy(b).includes(a.id));
async function blockApi(req, res) {
  const me = currentUser(req);
  if (!me) return send(res, 401, { error: 'Please sign in.' });
  if (req.method === 'GET') return send(res, 200, { blocked: blockedBy(me).map(id => ({ id, name: db.users[id].name, location: db.users[id].location })) });
  if (req.method !== 'POST') return send(res, 405, { error: 'Method not allowed' });
  const b = await readBody(req);
  const o = db.users[b.userId];
  if (!o || o.id === me.id) return send(res, 400, { error: 'Pick someone to block.' });
  const list = new Set(blockedBy(me));
  if (b.blocked === false) list.delete(o.id); else list.add(o.id);
  me.blocked = [...list];
  save();
  return send(res, 200, { blocked: me.blocked });
}
const REPORT_REASONS = { spam: 'Spam or scam', harassment: 'Harassment or bullying', hate: 'Hate speech or symbols', sexual: 'Sexual or inappropriate content',
  violence: 'Threats or violence', impersonation: 'Pretending to be someone else', unsafe: 'Unsafe behaviour', other: 'Something else' };
const reportUse = new Map();
// what was reported, captured at the time so the evidence survives edits or deletion
function reportTarget(kind, b) {
  if (kind === 'user') { const u = db.users[b.targetId]; return u && { userId: u.id, text: '' }; }
  if (kind === 'message') { const m = db.dms.find(x => x.id === b.targetId); return m && { userId: m.from, text: m.text || '' }; }
  if (kind === 'cheer') {
    const e = db.events[b.eventId], c = e?.cheers.find(x => x.id === b.targetId);
    const p = c && e.participants[c.from];
    return c && { userId: p?.userId || null, text: c.audio ? '[voice cheer] ' + c.audio : c.message, eventId: e.id };
  }
  if (kind === 'event') { const e = db.events[b.targetId]; return e && { userId: e.hostUserId, text: e.title + (e.description ? ' — ' + e.description : ''), eventId: e.id }; }
  if (kind === 'challenge') { const c = db.challenges[b.targetId]; return c && { userId: c.createdBy, text: c.name }; }
  if (kind === 'photo') { const p = db.photos.find(x => x.id === b.targetId); return p && { userId: p.userId, text: '[photo] /api/photo/' + p.file + (p.caption ? ' — ' + p.caption : '') }; }
  if (kind === 'comment') { for (const p of db.posts) { const c = p.comments.find(x => x.id === b.targetId); if (c) return { userId: c.userId, text: c.text, postId: p.id }; } return null; }
  if (kind === 'post') { const p = db.posts.find(x => x.id === b.targetId); return p && { userId: p.userId, text: p.caption || '[shared journey]' }; }
  if (kind === 'squad') { const q = db.squads[b.targetId]; return q && { userId: q.hostId, text: '[squad] ' + q.name + (q.about ? ' — ' + q.about : '') }; }
  if (kind === 'meetup') { const m = db.meetups[b.targetId]; return m && { userId: m.hostUserId, text: '[in-person meetup] ' + m.title + ' @ ' + m.place.name + (m.description ? ' — ' + m.description : '') }; }
  if (kind === 'mcomment') { for (const m of Object.values(db.meetups)) { const c = (m.comments || []).find(x => x.id === b.targetId); if (c) return { userId: c.userId, text: c.text }; } return null; }
  if (kind === 'pick') { const p = db.picks.find(x => x.id === b.targetId); return p && { userId: p.userId, text: '[recommended route] ' + p.title + (p.note ? ' — ' + p.note : '') }; }
  return null;
}
async function reportApi(req, res) {
  const me = currentUser(req);
  if (!me) return send(res, 401, { error: 'Please sign in.' });
  if (req.method !== 'POST') return send(res, 405, { error: 'Method not allowed' });
  const now = Date.now(), recent = (reportUse.get(me.id) || []).filter(t => now - t < 3600e3);
  if (recent.length >= 20) return send(res, 429, { error: 'You have sent a lot of reports. Please try again later.' });
  const b = await readBody(req);
  const kind = ['user', 'message', 'cheer', 'event', 'challenge', 'photo', 'comment', 'post', 'pick', 'meetup', 'mcomment', 'squad'].includes(b.kind) ? b.kind : null;
  const t = kind && reportTarget(kind, b);
  if (!t) return send(res, 400, { error: 'We could not find what you are reporting.' });
  if (t.userId === me.id) return send(res, 400, { error: 'That is your own.' });
  recent.push(now); reportUse.set(me.id, recent);
  db.reports.push({ id: id(), kind, targetId: str(b.targetId, 40), eventId: t.eventId || null, targetUserId: t.userId, targetName: db.users[t.userId]?.name || 'Unknown',
    text: str(t.text, 1000), reason: REPORT_REASONS[b.reason] ? b.reason : 'other', details: str(b.details, 1000),
    reporterId: me.id, reporterName: me.name, at: new Date().toISOString(), status: 'open' });
  if (db.reports.length > 5000) db.reports.splice(0, db.reports.length - 5000);
  save();
  return send(res, 201, { ok: true });
}
// owner only: review reports and act on them
async function reportsAdminApi(req, res) {
  const me = currentUser(req);
  if (!isAdmin(me)) return send(res, 404, { error: 'Not found' });
  if (req.method === 'GET') return send(res, 200, { reasons: REPORT_REASONS, reports: db.reports.slice().reverse().slice(0, 300).map(r => ({ ...r, targetSuspended: !!db.users[r.targetUserId]?.suspended, targetExists: !!db.users[r.targetUserId] })) });
  const b = await readBody(req);
  const r = db.reports.find(x => x.id === b.id);
  if (!r) return send(res, 404, { error: 'Report not found' });
  const target = db.users[r.targetUserId];
  if (b.action === 'dismiss') r.status = 'dismissed';
  else if (b.action === 'reopen') r.status = 'open';
  else if (b.action === 'remove') {
    if (r.kind === 'message') db.dms = db.dms.filter(m => m.id !== r.targetId);
    if (r.kind === 'cheer') { const e = db.events[r.eventId]; if (e) { e.cheers = e.cheers.filter(c => c.id !== r.targetId); broadcast(e.id, { type: 'cheerRemoved', id: r.targetId }); } }
    if (r.kind === 'event') { const e = db.events[r.targetId]; if (e) { delete db.events[e.id]; broadcast(e.id, { type: 'deleted' }); } }
    if (r.kind === 'challenge') delete db.challenges[r.targetId];
    if (r.kind === 'photo') { const i = db.photos.findIndex(x => x.id === r.targetId); if (i >= 0) { const [p] = db.photos.splice(i, 1); fs.promises.unlink(path.join(PHOTO_DIR, p.file)).catch(() => {}); if (p.eventId) broadcast(p.eventId, { type: 'photoRemoved', id: p.id }); } }
    if (r.kind === 'comment') for (const p of db.posts) p.comments = p.comments.filter(c => c.id !== r.targetId);
    if (r.kind === 'post') db.posts = db.posts.filter(x => x.id !== r.targetId);
    if (r.kind === 'pick') db.picks = db.picks.filter(x => x.id !== r.targetId);
    if (r.kind === 'meetup' && db.meetups[r.targetId]) db.meetups[r.targetId].cancelled = true;
    if (r.kind === 'mcomment') for (const m of Object.values(db.meetups)) m.comments = (m.comments || []).filter(c => c.id !== r.targetId);
    r.status = 'removed';
  } else if (b.action === 'suspend' && target && !isAdmin(target)) {
    target.suspended = true;
    for (const [k, sess] of Object.entries(db.sessions)) if (sess.userId === target.id) delete db.sessions[k];
    for (const x of db.reports) if (x.targetUserId === target.id && x.status === 'open') x.status = 'actioned';
    r.status = 'actioned';
  } else if (b.action === 'unsuspend' && target) target.suspended = false;
  else return send(res, 400, { error: 'Unknown action' });
  r.handledAt = new Date().toISOString();
  save();
  return send(res, 200, { ok: true });
}
// removes someone and everything personal about them; finished events keep an anonymous entry so others' results still add up
function deleteAccount(u) {
  const uid = u.id, voice = [];
  for (const e of Object.values(db.events)) {
    for (const [k, sp] of Object.entries(e.spectators || {})) if (sp.userId === uid) delete e.spectators[k];
    const mine = Object.values(e.participants).filter(p => p.userId === uid);
    if (!mine.length && e.hostUserId !== uid) continue;
    const pids = new Set(mine.map(p => p.id));
    e.cheers = (e.cheers || []).filter(c => { if (pids.has(c.from)) { if (c.audio) voice.push(c.audio); return false; } return true; });
    if (eventStatus(e) === 'ended') {
      for (const p of mine) { p.name = 'Deleted member'; p.location = ''; p.userId = null; p.route = []; }
      if (e.hostUserId === uid) { e.hostUserId = null; e.hostName = 'Deleted member'; }
      if (e.winners) e.winners = e.winners.map(w => w.userId === uid ? { ...w, userId: null, name: 'Deleted member', location: '' } : w);
      continue;
    }
    for (const p of mine) delete e.participants[p.id];
    if (e.hostUserId === uid) {
      const next = Object.values(e.participants).filter(p => !p.sample || true).sort((a, b) => Date.parse(a.joinedAt) - Date.parse(b.joinedAt))[0];
      if (!next || e.official) { if (!e.official) { delete db.events[e.id]; broadcast(e.id, { type: 'deleted' }); continue; } }
      else { next.isHost = true; e.hostName = next.name; e.hostUserId = next.userId; broadcast(e.id, { type: 'host', hostName: next.name }); }
    }
    for (const p of mine) broadcast(e.id, { type: 'left', participantId: p.id, name: 'Someone' });
  }
  db.results = db.results.filter(x => x.userId !== uid);
  db.history = db.history.filter(x => x.userId !== uid);
  db.awards = db.awards.filter(a => a.userId !== uid);
  db.dms = db.dms.filter(m => m.from !== uid && m.to !== uid);
  db.messages = db.messages.filter(m => m.userId !== uid);
  db.reports = db.reports.filter(r => r.reporterId !== uid && r.targetUserId !== uid);
  for (const p of db.photos.filter(x => x.userId === uid)) fs.promises.unlink(path.join(PHOTO_DIR, p.file)).catch(() => {});
  db.photos = db.photos.filter(x => x.userId !== uid);
  db.picks = db.picks.filter(x => x.userId !== uid);
  db.passes = db.passes.filter(x => x.userId !== uid);
  for (const sq of Object.values(db.squads)) {
    sq.members = sq.members.filter(x => x !== uid); sq.requests = (sq.requests || []).filter(x => x !== uid);
    if (sq.hostId === uid) { if (sq.members.length) sq.hostId = sq.members[0]; else delete db.squads[sq.id]; } // the squad carries on with a new host
  }
  for (const m of Object.values(db.meetups)) {
    if (m.hostUserId === uid) { delete db.meetups[m.id]; continue; } // their own meetups go with them
    m.going = m.going.filter(x => x !== uid); m.invited = (m.invited || []).filter(x => x !== uid); m.comments = (m.comments || []).filter(c => c.userId !== uid);
  }
  db.posts = db.posts.filter(x => x.userId !== uid);
  for (const p of db.posts) { p.kudos = p.kudos.filter(x => x !== uid); p.comments = p.comments.filter(c => c.userId !== uid); }
  for (const k of Object.keys(db.journeyMeta)) if (k.startsWith(uid + '|')) delete db.journeyMeta[k];
  for (const o of Object.values(db.users)) if (Array.isArray(o.following)) o.following = o.following.filter(x => x !== uid);
  for (const c of Object.values(db.challenges)) {
    c.members = c.members.filter(m => m !== uid);
    if (!c.members.length) delete db.challenges[c.id]; else if (c.createdBy === uid) c.createdBy = c.members[0];
  }
  for (const o of Object.values(db.users)) if (Array.isArray(o.blocked)) o.blocked = o.blocked.filter(x => x !== uid);
  for (const [k, sess] of Object.entries(db.sessions)) if (sess.userId === uid) delete db.sessions[k];
  delete db.users[uid];
  save();
  for (const a of voice) { const file = path.basename(a); fs.promises.unlink(path.join(VOICE_DIR, file)).catch(() => {}); }
}

// ---------- social: photos, journeys anyone can view, feed posts, kudos, comments, follows ----------
const following = u => (Array.isArray(u?.following) ? u.following.filter(x => db.users[x]) : []);
const jKey = (uid, jid) => uid + '|' + jid;
const metaOf = (uid, jid) => db.journeyMeta[jKey(uid, jid)] || {};
// photos belong to an event (everyone in it shares one album) or to someone's own journey
const photoView = p => ({ id: p.id, url: p.ext ? '/img?u=' + encodeURIComponent(p.ext) : '/api/photo/' + p.file, userId: p.userId, name: db.users[p.userId]?.name || 'Someone', at: p.at, caption: p.caption || '' });
function photosFor(uid, j) {
  if (!j) return [];
  const list = j.eventId ? db.photos.filter(p => p.eventId === j.eventId) : db.photos.filter(p => p.journey === jKey(uid, j.id));
  return list.sort((a, b) => a.at.localeCompare(b.at));
}
// never show other people the start or end of someone's route (often their home)
function trimEnds(route, m = 200) {
  if (!route?.length) return [];
  const a = route[0], b = route[route.length - 1];
  return route.filter(q => haversineM(q, a) > m && haversineM(q, b) > m);
}
function haversineM(p, q) {
  const R = 6371000, toR = x => x * Math.PI / 180;
  const dLat = toR(q[0] - p[0]), dLon = toR(q[1] - p[1]);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toR(p[0])) * Math.cos(toR(q[0])) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
// a journey as anyone (signed in) may see it
function journeyView(owner, j, viewer) {
  const mine = viewer && viewer.id === owner.id;
  const meta = metaOf(owner.id, j.id);
  const hidden = !!meta.hideRoute && !mine;
  const route = hidden ? [] : mine ? j.route : trimEnds(j.route);
  const post = db.posts.find(p => p.userId === owner.id && p.jid === j.id);
  return { id: j.id, owner: { id: owner.id, name: owner.name, location: owner.location }, mine, title: j.title, kind: j.kind, eventId: j.eventId || null, activity: j.activity,
    distanceKm: j.distanceKm, targetKm: j.targetKm || null, timeMs: j.timeMs, at: j.at, finished: !!j.finished, stopped: !!j.stopped, rank: j.rank || null, people: j.people || null,
    inProgress: !!j.inProgress, hideRoute: !!meta.hideRoute, routeHidden: hidden, route, shape: shape(route, 60), photos: photosFor(owner.id, j).map(photoView), postId: post?.id || null,
    pickId: db.picks.find(x => x.userId === owner.id && x.jid === j.id)?.id || null };
}
const findJourney = (u, jid) => historyFor(u).find(x => x.id === jid) || null;
async function journeyApi(req, res, uid, jid, action) {
  const me = currentUser(req);
  if (!me) return send(res, 401, { error: 'Please sign in.' });
  const owner = uid === 'me' ? me : db.users[uid];
  if (!owner || owner.suspended || blockedEither(me, owner)) return send(res, 404, { error: 'Journey not found.' });
  const j = findJourney(owner, jid);
  if (!j) return send(res, 404, { error: 'Journey not found.' });
  if (req.method === 'GET') return send(res, 200, journeyView(owner, j, me));
  if (owner.id !== me.id) return send(res, 403, { error: 'Only your own journeys.' });
  const b = await readBody(req);
  if (action === 'settings') {
    const k = jKey(me.id, jid);
    db.journeyMeta[k] = { ...(db.journeyMeta[k] || {}), hideRoute: !!b.hideRoute };
    save();
    return send(res, 200, journeyView(owner, j, me));
  }
  return send(res, 400, { error: 'Unknown action' });
}
// POST /api/photos — raw JPEG; header X-Event (an event you're in) or X-Journey (one of your own journeys)
const photoUse = new Map();
async function photosApi(req, res, action) {
  const me = currentUser(req);
  if (!me) return send(res, 401, { error: 'Please sign in.' });
  if (req.method !== 'POST') return send(res, 405, { error: 'Method not allowed' });
  if (action === 'delete') {
    const b = await readBody(req);
    const i = db.photos.findIndex(p => p.id === b.id && (p.userId === me.id || isAdmin(me)));
    if (i < 0) return send(res, 404, { error: 'Photo not found.' });
    const [p] = db.photos.splice(i, 1); save();
    fs.promises.unlink(path.join(PHOTO_DIR, p.file)).catch(() => {});
    if (p.eventId) broadcast(p.eventId, { type: 'photoRemoved', id: p.id });
    return send(res, 200, { ok: true });
  }
  const type = String(req.headers['content-type'] || '').split(';')[0].trim();
  if (!['image/jpeg', 'image/webp', 'image/png'].includes(type)) return send(res, 415, { error: 'Photos must be JPEG, PNG or WebP.' });
  const now = Date.now(), used = (photoUse.get(me.id) || []).filter(t => now - t < 3600e3);
  if (used.length >= 60) return send(res, 429, { error: "That's a lot of photos for one hour. Try again a bit later." });
  let eventId = null, journey = null;
  const ev = req.headers['x-event'], jr = req.headers['x-journey'];
  if (ev) { const e = db.events[ev]; if (!e || !myParticipant(e, me)) return send(res, 403, { error: 'Join this event to add photos.' }); eventId = e.id; }
  else if (jr) { const j = findJourney(me, String(jr)); if (!j) return send(res, 404, { error: 'Journey not found.' }); if (j.eventId) eventId = j.eventId; else journey = jKey(me.id, j.id); }
  else return send(res, 400, { error: 'Missing event or journey.' });
  let buf;
  try { buf = await readRaw(req, 4e6); } catch { return send(res, 413, { error: 'That photo is too big (4 MB max).' }); }
  if (buf.length < 500) return send(res, 400, { error: 'That photo was empty.' });
  used.push(now); photoUse.set(me.id, used);
  const file = id() + id() + '.' + ({ 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/png': 'png' })[type];
  await fs.promises.mkdir(PHOTO_DIR, { recursive: true });
  await fs.promises.writeFile(path.join(PHOTO_DIR, file), buf);
  const p = { id: id(), file, userId: me.id, eventId, journey, at: new Date().toISOString(), caption: str(decodeURIComponent(req.headers['x-caption'] || ''), 140) };
  db.photos.push(p); save();
  if (eventId) broadcast(eventId, { type: 'photo', photo: photoView(p) });
  return send(res, 201, photoView(p));
}
function servePhoto(res, name) {
  const m = /^([\w-]+)\.(jpg|webp|png)$/.exec(name || '');
  if (!m) return send(res, 404, { error: 'Not found' });
  fs.readFile(path.join(PHOTO_DIR, name), (err, buf) => {
    if (err) return send(res, 404, { error: 'Not found' });
    res.writeHead(200, { 'Content-Type': { jpg: 'image/jpeg', webp: 'image/webp', png: 'image/png' }[m[2]], 'Content-Length': buf.length, 'Cache-Control': 'public, max-age=2592000, immutable' });
    res.end(buf);
  });
}
// ---- feed ----
function postView(p, me) {
  const owner = db.users[p.userId]; if (!owner) return null;
  const j = findJourney(owner, p.jid); if (!j) return null;
  const jv = journeyView(owner, j, me);
  return { id: p.id, at: p.at, caption: p.caption, author: { id: owner.id, name: owner.name, location: owner.location, sample: !!owner.sample },
    following: following(me).includes(owner.id), mine: owner.id === me.id,
    journey: { id: jv.id, kind: jv.kind, title: jv.title, activity: jv.activity, distanceKm: jv.distanceKm, timeMs: jv.timeMs, finished: jv.finished, stopped: jv.stopped, rank: jv.rank, people: jv.people, routeHidden: jv.routeHidden || jv.hideRoute, shape: jv.hideRoute ? [] : jv.shape },
    with: (() => { const e = j.eventId && db.events[j.eventId]; if (!e) return []; return Object.values(e.participants).filter(x => x.startedAt && x.userId !== owner.id).map(x => ({ userId: x.userId, name: x.name })); })(),
    photos: jv.photos.slice(0, 10), kudos: p.kudos.filter(x => db.users[x]).length, gaveKudos: p.kudos.includes(me.id),
    comments: p.comments.filter(c => db.users[c.userId] && !blockedEither(me, db.users[c.userId])).map(c => ({ id: c.id, text: c.text, at: c.at, userId: c.userId, name: db.users[c.userId].name, mine: c.userId === me.id,
      hearts: (c.hearts || []).filter(x => db.users[x]).length, hearted: (c.hearts || []).includes(me.id) })) };
}
// ---- squads: groups run by one host. Members join each other's walks and runs, and can plan squad-only ones ----
const inSquad = (sid, user) => !!(user && db.squads[sid]?.members.includes(user.id));
const SQUAD_COLOURS = ['#e8692e', '#2f6fd6', '#1f9d63', '#7c5cd6', '#c98a00', '#0f8f8a', '#d64545'];
function squadKm(uid, since) {
  const u = db.users[uid]; if (!u) return { km: 0, count: 0 };
  const list = historyFor(u).filter(j => !j.inProgress && j.distanceKm > 0 && (!since || Date.parse(j.at) >= since));
  return { km: Math.round(list.reduce((s, j) => s + j.distanceKm, 0) * 10) / 10, count: list.length };
}
function squadView(sq, me, full = false) {
  const host = db.users[sq.hostId];
  const member = sq.members.includes(me.id), canSee = member || sq.privacy === 'open';
  const v = { id: sq.id, name: sq.name, about: sq.about, privacy: sq.privacy, colour: sq.colour, area: sq.area || '', createdAt: sq.createdAt,
    host: host ? { id: host.id, name: host.name } : null, memberCount: sq.members.length, amHost: sq.hostId === me.id, amMember: member,
    requested: (sq.requests || []).includes(me.id), requestCount: sq.hostId === me.id ? (sq.requests || []).length : 0 };
  if (!full) return v;
  v.canSee = canSee;
  if (!canSee) return v; // private squads: only the name and description until you're in
  const visible = id => db.users[id] && !blockedEither(me, db.users[id]);
  v.members = sq.members.filter(visible).map(id => ({ id, name: db.users[id].name, location: db.users[id].location, sample: !!db.users[id].sample, isHost: id === sq.hostId }));
  if (v.amHost) v.requests = (sq.requests || []).filter(visible).map(id => ({ id, name: db.users[id].name, location: db.users[id].location }));
  // leaderboard: distance this week, this month and all time
  const now = new Date(), week = new Date(now); week.setHours(0, 0, 0, 0); week.setDate(week.getDate() - ((week.getDay() + 6) % 7));
  const month = new Date(now.getFullYear(), now.getMonth(), 1);
  v.leaderboard = Object.fromEntries([['week', week.getTime()], ['month', month.getTime()], ['all', 0]].map(([k, since]) =>
    [k, sq.members.filter(visible).map(id => ({ id, name: db.users[id].name, ...squadKm(id, since) })).sort((a, b) => b.km - a.km)]));
  // what's coming up: squad-only walks and runs, plus anything members are hosting that anyone can join
  const evCard = e => ({ kind: 'online', id: e.id, title: e.title, activity: e.activity, at: e.startsAt, status: eventStatus(e), squadOnly: e.squadId === sq.id,
    host: e.hostName, people: Object.keys(e.participants).length, maxPeople: e.maxPeople, distanceKm: e.open ? null : e.distanceKm });
  const mtCard = m => ({ kind: 'irl', id: m.id, title: m.title, activity: m.activity, at: m.at, status: meetupStatus(m), squadOnly: m.squadId === sq.id,
    host: db.users[m.hostUserId]?.name || '', people: m.going.length, maxPeople: m.maxPeople, distanceKm: m.distanceKm, place: m.place.name });
  const memberSet = new Set(sq.members);
  const evs = Object.values(db.events).filter(e => !e.official && !e.open && (e.squadId === sq.id || (!e.squadId && memberSet.has(e.hostUserId))));
  const mts = Object.values(db.meetups).filter(m => m.squadId === sq.id || (!m.squadId && memberSet.has(m.hostUserId)));
  const all = [...evs.map(evCard), ...mts.map(mtCard)].filter(x => x.status !== 'cancelled');
  v.upcoming = all.filter(x => x.status !== 'ended').sort((a, b) => Date.parse(a.at) - Date.parse(b.at)).slice(0, 30);
  // the squad's own history: its squad-only walks and runs that have happened
  v.history = all.filter(x => x.status === 'ended' && x.squadOnly).sort((a, b) => Date.parse(b.at) - Date.parse(a.at)).slice(0, 30);
  return v;
}
const squadUse = new Map();
async function squadsApi(req, res, sid, action, url) {
  const me = currentUser(req);
  if (!me) return send(res, 401, { error: 'Please sign in.' });
  if (req.method === 'GET' && !sid) {
    // your squads, requests waiting for you, and squads to discover (or search)
    const q = str(url.searchParams.get('q'), 60).toLowerCase();
    const all = Object.values(db.squads).filter(sq => db.users[sq.hostId] && !blockedEither(me, db.users[sq.hostId]));
    const mine = all.filter(sq => sq.members.includes(me.id)).map(sq => squadView(sq, me));
    const city = String(me.location || '').split(',')[0].trim().toLowerCase();
    const others = all.filter(sq => !sq.members.includes(me.id) && (!q || (sq.name + ' ' + (sq.about || '') + ' ' + (sq.area || '')).toLowerCase().includes(q)))
      .sort((a, b) => ((city && (b.area || '').toLowerCase().includes(city)) - (city && (a.area || '').toLowerCase().includes(city))) || b.members.length - a.members.length)
      .slice(0, 30).map(sq => squadView(sq, me));
    return send(res, 200, { mine, discover: others });
  }
  if (req.method === 'GET') {
    const sq = db.squads[sid];
    if (!sq) return send(res, 404, { error: 'Squad not found.' });
    return send(res, 200, squadView(sq, me, true));
  }
  if (req.method !== 'POST') return send(res, 405, { error: 'Method not allowed' });
  const b = await readBody(req);
  const used = (squadUse.get(me.id) || []).filter(t => Date.now() - t < 3600e3);
  if (used.length > 60) return send(res, 429, { error: 'Slow down a little!' });
  used.push(Date.now()); squadUse.set(me.id, used);
  if (!sid) {
    // create a squad: you're the host
    const name = str(b.name, 50);
    if (!name) return send(res, 400, { error: 'Give your squad a name.' });
    if (Object.values(db.squads).filter(x => x.hostId === me.id).length >= 10) return send(res, 400, { error: "You're already hosting 10 squads." });
    const sq = { id: id(), name, about: str(b.about, 300), area: str(b.area, 60), privacy: b.privacy === 'private' ? 'private' : 'open',
      colour: SQUAD_COLOURS.includes(b.colour) ? b.colour : SQUAD_COLOURS[Math.floor(Math.random() * SQUAD_COLOURS.length)],
      hostId: me.id, members: [me.id], requests: [], removed: [], createdAt: new Date().toISOString() };
    db.squads[sq.id] = sq; save();
    return send(res, 201, squadView(sq, me, true));
  }
  const sq = db.squads[sid];
  if (!sq) return send(res, 404, { error: 'Squad not found.' });
  const isHost = sq.hostId === me.id;
  const done = () => { save(); return send(res, 200, squadView(sq, me, true)); };
  if (action === 'join') {
    if ((sq.removed || []).includes(me.id)) return send(res, 403, { error: 'The host removed you from this squad.' });
    if (blockedEither(me, db.users[sq.hostId])) return send(res, 404, { error: 'Squad not found.' });
    if (sq.members.includes(me.id)) return done();
    if (sq.members.length >= 200) return send(res, 400, { error: 'This squad is full.' });
    if (sq.privacy === 'open') { sq.members.push(me.id); return done(); }
    if (!(sq.requests ||= []).includes(me.id)) {
      sq.requests.push(me.id);
      if (db.users[sq.hostId]) sendDm(me, sq.hostId, { kind: 'text', text: `${me.name} asked to join your squad "${sq.name}". You can accept them on the squad page.` });
    }
    return done();
  }
  if (action === 'cancel') { sq.requests = (sq.requests || []).filter(x => x !== me.id); return done(); }
  if (action === 'leave') {
    if (isHost) return send(res, 400, { error: "You're the host. Hand the squad to someone else or delete it." });
    sq.members = sq.members.filter(x => x !== me.id); return done();
  }
  if (!isHost) return send(res, 403, { error: 'Only the host can do that.' });
  const uid = str(b.userId, 40);
  if (action === 'accept' || action === 'decline') {
    if (!(sq.requests || []).includes(uid)) return send(res, 404, { error: 'No request from them.' });
    sq.requests = sq.requests.filter(x => x !== uid);
    if (action === 'accept' && db.users[uid] && !sq.members.includes(uid)) {
      sq.members.push(uid);
      sendDm(me, uid, { kind: 'text', text: `You're in! Welcome to the squad "${sq.name}".` });
    }
    return done();
  }
  if (action === 'remove') {
    if (uid === me.id) return send(res, 400, { error: "You can't remove yourself." });
    sq.members = sq.members.filter(x => x !== uid); (sq.removed ||= []).includes(uid) || sq.removed.push(uid);
    return done();
  }
  if (action === 'handover') {
    if (!sq.members.includes(uid) || uid === me.id) return send(res, 400, { error: 'Pick another member.' });
    sq.hostId = uid; return done();
  }
  if (action === 'update') {
    const name = str(b.name, 50); if (!name) return send(res, 400, { error: 'Give your squad a name.' });
    Object.assign(sq, { name, about: str(b.about, 300), area: str(b.area, 60), privacy: b.privacy === 'private' ? 'private' : 'open', colour: SQUAD_COLOURS.includes(b.colour) ? b.colour : sq.colour });
    if (sq.privacy === 'open' && sq.requests?.length) { for (const r of sq.requests) if (db.users[r] && !sq.members.includes(r)) sq.members.push(r); sq.requests = []; } // opening up lets waiting people in
    for (const e of Object.values(db.events)) if (e.squadId === sq.id) e.squadName = sq.name;
    for (const m of Object.values(db.meetups)) if (m.squadId === sq.id) m.squadName = sq.name;
    return done();
  }
  if (action === 'delete') { delete db.squads[sq.id]; save(); return send(res, 200, { ok: true }); }
  return send(res, 400, { error: 'Unknown action' });
}

// ---- partner offers: routes via a café, shop or museum that gives PaceMates walkers and runners a reward ----
const PARTNER_KINDS = { coffee: 'Coffee', salad: 'Salad & bowls', acai: 'Açaí & smoothies', juice: 'Juice bar', bakery: 'Bakery', museum: 'Museum & gallery', other: 'Shop' };
const PASS_MS = 30 * 60e3; // a reward pass is valid for 30 minutes
const UNLOCK_M = 150;     // you have to actually get to the place to unlock it
const dayKey = (t = Date.now()) => new Date(t).toISOString().slice(0, 10);
function partnerView(pt, admin = false) {
  const v = { id: pt.id, name: pt.name, kind: pt.kind, kindLabel: PARTNER_KINDS[pt.kind] || 'Shop', offer: pt.offer, terms: pt.terms, photo: pt.photo || '',
    place: pt.place, sample: !!pt.sample, active: !!pt.active };
  if (admin) { v.stats = pt.stats || {}; v.createdAt = pt.createdAt; }
  return v;
}
const passView = p => ({ id: p.id, code: p.code, partnerId: p.partnerId, createdAt: p.createdAt, expiresAt: p.expiresAt, redeemedAt: p.redeemedAt || null,
  sample: !!db.partners[p.partnerId]?.sample, partner: db.partners[p.partnerId] ? partnerView(db.partners[p.partnerId]) : null });
function bumpPartner(pt, key, uid) {
  pt.stats ||= {}; pt.seen ||= {};
  const k = `${key}|${uid}|${dayKey()}`; // count each person once a day
  if (pt.seen[k]) return;
  pt.seen[k] = 1; pt.stats[key] = (pt.stats[key] || 0) + 1;
  const keys = Object.keys(pt.seen); if (keys.length > 5000) for (const x of keys.slice(0, 1000)) delete pt.seen[x];
  save();
}
function cleanPartner(b, pt = {}) {
  const lat = Number(b.place?.lat), lon = Number(b.place?.lon);
  const out = { ...pt, name: str(b.name, 80), kind: PARTNER_KINDS[b.kind] ? b.kind : 'other', offer: str(b.offer, 120), terms: str(b.terms, 300),
    photo: /^https:\/\/[^\s"'<>]+$/.test(String(b.photo || '')) ? String(b.photo).slice(0, 500) : '', active: b.active !== false };
  if (Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180) out.place = { lat: Math.round(lat * 1e6) / 1e6, lon: Math.round(lon * 1e6) / 1e6, address: str(b.place?.address, 160) };
  return out;
}
const partnerLoop = (start, pt) => explore.viaPlaceLoop(start, { name: pt.name, lat: pt.place.lat, lon: pt.place.lon, kind: PARTNER_KINDS[pt.kind], img: pt.photo });
async function partnersApi(req, res, pid, action, url) {
  const me = currentUser(req);
  if (!me) return send(res, 401, { error: 'Please sign in.' });
  // --- admin: manage partners and see how they're doing ---
  if (pid === 'admin') {
    if (!isAdmin(me)) return send(res, 404, { error: 'Not found' });
    if (req.method === 'GET') return send(res, 200, { partners: Object.values(db.partners).sort((a, b) => b.createdAt.localeCompare(a.createdAt)).map(pt => partnerView(pt, true)), kinds: PARTNER_KINDS });
    const b = await readBody(req);
    if (action === 'save') {
      const pt = b.id ? db.partners[b.id] : { id: id(), createdAt: new Date().toISOString(), stats: {} };
      if (!pt) return send(res, 404, { error: 'Partner not found.' });
      const next = cleanPartner(b, pt);
      if (!next.name || !next.offer) return send(res, 400, { error: 'A partner needs a name and an offer.' });
      if (!next.place) return send(res, 400, { error: 'Choose where the partner is.' });
      db.partners[pt.id] = next; save();
      return send(res, 200, partnerView(next, true));
    }
    if (action === 'delete') { delete db.partners[b.id]; save(); return send(res, 200, { ok: true }); }
    return send(res, 400, { error: 'Unknown action' });
  }
  // --- your reward passes ---
  if (pid === 'passes') {
    if (req.method === 'GET') return send(res, 200, { passes: db.passes.filter(p => p.userId === me.id && (Date.parse(p.expiresAt) > Date.now() || p.redeemedAt && Date.now() - Date.parse(p.redeemedAt) < 3600e3)).map(passView) });
    const b = await readBody(req);
    const pass = db.passes.find(p => p.id === b.id && p.userId === me.id);
    if (!pass) return send(res, 404, { error: 'Pass not found.' });
    if (action === 'redeem') {
      if (pass.redeemedAt) return send(res, 200, passView(pass));
      if (Date.parse(pass.expiresAt) < Date.now()) return send(res, 400, { error: 'This pass has expired.' });
      if (db.partners[pass.partnerId]?.sample) return send(res, 400, { error: "This is a sample offer, so there's nothing to redeem." });
      pass.redeemedAt = new Date().toISOString();
      if (db.partners[pass.partnerId]) bumpPartner(db.partners[pass.partnerId], 'redeemed', me.id);
      save();
      return send(res, 200, passView(pass));
    }
    return send(res, 400, { error: 'Unknown action' });
  }
  if (req.method === 'GET' && !pid) {
    // offers near a spot, each with a loop from there via the partner and back
    const lat = Number(url.searchParams.get('lat')), lon = Number(url.searchParams.get('lon'));
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return send(res, 400, { error: 'Missing location.' });
    const start = [lat, lon];
    const near = Object.values(db.partners).filter(pt => pt.active && pt.place)
      .map(pt => ({ pt, d: haversineM(start, [pt.place.lat, pt.place.lon]) })).filter(x => x.d < 6000)
      .sort((a, b) => (a.pt.sample ? 1 : 0) - (b.pt.sample ? 1 : 0) || a.d - b.d).slice(0, 8);
    // show the offers straight away: routes that are ready come with them, the rest keep planning in the background
    const routes = near.map(({ pt }) => partnerLoop(start, pt));
    const ready = new Map();
    routes.forEach((p, i) => p.then(r => ready.set(i, r), () => {}));
    await Promise.race([Promise.allSettled(routes), new Promise(r => setTimeout(r, 1500))]);
    return send(res, 200, { offers: near.map(({ pt, d }, i) => ({ partner: partnerView(pt), awayM: Math.round(d), route: ready.get(i) || null })) });
  }
  const pt = db.partners[pid];
  if (!pt || !pt.active) return send(res, 404, { error: 'That offer is no longer running.' });
  if (req.method === 'GET' && action === 'route') {
    const lat = Number(url.searchParams.get('lat')), lon = Number(url.searchParams.get('lon'));
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return send(res, 400, { error: 'Missing location.' });
    try { return send(res, 200, { route: await partnerLoop([lat, lon], pt) }); } catch { return send(res, 503, { error: "Couldn't plan a route there right now. Try again in a minute." }); }
  }
  if (req.method === 'GET') return send(res, 200, partnerView(pt));
  const b = await readBody(req);
  if (action === 'start') { bumpPartner(pt, 'starts', me.id); return send(res, 200, { ok: true }); }
  if (action === 'unlock') {
    // you get the reward by actually arriving at the place on the route
    const lat = Number(b.lat), lon = Number(b.lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return send(res, 400, { error: 'We need your location to unlock this.' });
    if (haversineM([lat, lon], [pt.place.lat, pt.place.lon]) > UNLOCK_M) return send(res, 400, { error: `Get to ${pt.name} to unlock your reward.` });
    const today = db.passes.filter(p => p.userId === me.id && p.partnerId === pt.id && dayKey(Date.parse(p.createdAt)) === dayKey());
    const used = today.find(p => p.redeemedAt);
    if (used) return send(res, 400, { error: `You've already used today's reward at ${pt.name}. Come back tomorrow!` });
    const live = today.find(p => Date.parse(p.expiresAt) > Date.now());
    if (live) return send(res, 200, passView(live));
    const pass = { id: id(), code: Array.from(crypto.randomBytes(6)).map(x => 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[x % 32]).join(''), userId: me.id, partnerId: pt.id,
      createdAt: new Date().toISOString(), expiresAt: new Date(Date.now() + PASS_MS).toISOString() };
    db.passes.push(pass);
    if (db.passes.length > 50000) db.passes.splice(0, db.passes.length - 50000);
    bumpPartner(pt, 'arrivals', me.id);
    save();
    return send(res, 201, passView(pass));
  }
  return send(res, 400, { error: 'Unknown action' });
}

// ---- in person: real-world walks and runs at a meeting point (completely separate from online events) ----
const MEETUP_PACES = { relaxed: 'Relaxed', steady: 'Steady', fast: 'Fast' };
const MEETUP_LIVE_MS = 3 * 3600e3; // a meetup counts as happening for 3 hours after its start
function meetupStatus(m) {
  if (m.cancelled) return 'cancelled';
  const t = Date.parse(m.at), now = Date.now();
  return now > t + MEETUP_LIVE_MS ? 'ended' : now >= t - 15 * 60e3 ? 'now' : 'upcoming';
}
// people only ever see a rough distance to someone else, never where they are
const roughKm = m => m < 1000 ? 'under 1 km' : m < 10000 ? `about ${Math.round(m / 500) / 2} km` : `about ${Math.round(m / 1000)} km`;
function meetupView(m, me, full = false) {
  const host = db.users[m.hostUserId]; if (!host) return null;
  const going = m.going.filter(x => db.users[x] && !blockedEither(me, db.users[x]));
  const v = { id: m.id, title: m.title, activity: m.activity, at: m.at, place: m.place, distanceKm: m.distanceKm, pace: m.pace, maxPeople: m.maxPeople,
    description: m.description, status: meetupStatus(m), sample: !!m.sample,
    host: { id: host.id, name: host.name, location: host.location, sample: !!host.sample, reliability: relScore(host) },
    goingCount: m.going.length, spotsLeft: Math.max(0, m.maxPeople - m.going.length), amHost: host.id === me.id, amGoing: m.going.includes(me.id),
    invitedMe: (m.invited || []).includes(me.id) && !m.going.includes(me.id),
    squadId: m.squadId || null, squadName: m.squadName || null,
    routeTitle: m.route?.title || null, stopNames: (m.route?.stops || []).map(s => s.name.replace(/,\s.*$/, '')).slice(0, 4), shape: m.route ? shape(m.route.line, 50) : [] };
  if (full) {
    v.route = m.route ? { line: m.route.line, distanceM: m.route.distanceM, stops: m.route.stops, steps: m.route.steps || [], title: m.route.title } : null;
    v.going = going.map(x => ({ id: x, name: db.users[x].name, location: db.users[x].location, sample: !!db.users[x].sample, isHost: x === m.hostUserId }));
    v.comments = (m.comments || []).filter(c => db.users[c.userId] && !blockedEither(me, db.users[c.userId]))
      .map(c => ({ id: c.id, userId: c.userId, name: db.users[c.userId].name, text: c.text, at: c.at, mine: c.userId === me.id }));
    if (v.amHost) v.invitedCount = (m.invited || []).length;
  }
  return v;
}
const meetupUse = new Map();
const meetOffers = new Map(); // the routes each host was offered (they can only post one of those)
// route styles a host can pick for an in-person meetup, and the Explore planner each one uses
const MEET_STYLES = { scenic: 'nature', quiet: 'quiet', landmarks: 'landmarks' };
const meetStyle = v => (MEET_STYLES[v] ? v : 'scenic');
// for safety, in-person meetups can't start between 10pm and 4:30am local time (online events can be any time)
function meetupNightTime(atMs, tzOffsetMin, lon) {
  const off = Number.isFinite(tzOffsetMin) && Math.abs(tzOffsetMin) <= 14 * 60 ? tzOffsetMin : -Math.round(lon / 15) * 60; // like Date#getTimezoneOffset
  const local = new Date(atMs - off * 60e3), mins = local.getUTCHours() * 60 + local.getUTCMinutes();
  return mins >= 22 * 60 || mins < 4 * 60 + 30;
}
function meetupRateOk(uid, max = 30) {
  const now = Date.now(), list = (meetupUse.get(uid) || []).filter(t => now - t < 3600e3);
  if (list.length >= max) return false;
  list.push(now); meetupUse.set(uid, list); return true;
}
async function meetupsApi(req, res, mid, action, url) {
  const me = currentUser(req);
  if (!me) return send(res, 401, { error: 'Please sign in.' });
  if (req.method === 'GET' && !mid) {
    // upcoming meetups near a spot
    const lat = Number(url.searchParams.get('lat')), lon = Number(url.searchParams.get('lon'));
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return send(res, 400, { error: 'Missing location.' });
    const radius = Math.min(Math.max(Number(url.searchParams.get('km')) || 10, 1), 50) * 1000;
    const act = url.searchParams.get('activity');
    const list = Object.values(db.meetups)
      .filter(m => ['upcoming', 'now'].includes(meetupStatus(m)) && (!act || act === 'all' || m.activity === act))
      .filter(m => !m.squadId || inSquad(m.squadId, me))
      .filter(m => db.users[m.hostUserId] && !db.users[m.hostUserId].suspended && !blockedEither(me, db.users[m.hostUserId]) && !(m.removed || []).includes(me.id))
      .map(m => ({ m, d: haversineM([lat, lon], [m.place.lat, m.place.lon]) })).filter(x => x.d <= radius)
      .sort((a, b) => Date.parse(a.m.at) - Date.parse(b.m.at)).slice(0, 60)
      .map(x => ({ ...meetupView(x.m, me), awayM: Math.round(x.d) })).filter(Boolean);
    const mine = Object.values(db.meetups).filter(m => (m.hostUserId === me.id || m.going.includes(me.id)) && ['upcoming', 'now'].includes(meetupStatus(m)))
      .sort((a, b) => Date.parse(a.at) - Date.parse(b.at)).map(m => meetupView(m, me)).filter(Boolean);
    const invites = Object.values(db.meetups).filter(m => (m.invited || []).includes(me.id) && !m.going.includes(me.id) && ['upcoming', 'now'].includes(meetupStatus(m)))
      .map(m => meetupView(m, me)).filter(Boolean);
    return send(res, 200, { meetups: list, mine, invites, visible: !!me.nearby?.on });
  }
  if (req.method === 'GET' && mid === 'spots') {
    // very public places near where the host would like to start; meetups can only begin at one of these
    const lat = Number(url.searchParams.get('lat')), lon = Number(url.searchParams.get('lon'));
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return send(res, 400, { error: 'Missing location.' });
    if (!meetupRateOk('s|' + me.id, 60)) return send(res, 429, { error: 'Lots of searching! Try again in a few minutes.' });
    let spots = [];
    try { spots = await explore.meetingSpots([lat, lon]); } catch { /* none */ }
    const keys = Object.keys(db.meetSpots); if (keys.length > 3000) for (const k of keys.slice(0, 1000)) delete db.meetSpots[k];
    for (const p of spots) db.meetSpots[p.id] = { id: p.id, name: p.name.replace(/,\s.*$/, ''), lat: p.lat, lon: p.lon, kind: p.kind || '', img: p.img || '', about: (p.about || '').slice(0, 240) };
    save();
    // start planning routes from the top meeting points now, so they're ready when one is tapped
    const act = url.searchParams.get('activity') === 'run' ? 'run' : 'walk';
    const band0 = act === 'run' ? '3-6' : '1-3';
    (async () => {
      // the closest spot first in every style, then the next few
      const jobs = [];
      spots.slice(0, 4).forEach((p, i) => ['nature', 'quiet', 'landmarks'].forEach(st => { if (i === 0 || st === 'nature' || i < 2) jobs.push([p, st]); }));
      for (const [p, st] of jobs) { try { await planCategory([p.lat, p.lon], act, st, band0, 0); } catch { /* skip */ } }
    })();
    return send(res, 200, { spots: spots.map(p => ({ ...db.meetSpots[p.id], awayM: Math.round(haversineM([lat, lon], [p.lat, p.lon])) })) });
  }
  if (req.method === 'GET' && mid === 'people') {
    // members who chose to be findable, near a meetup's meeting point (for inviting)
    const m = db.meetups[url.searchParams.get('meetup')];
    if (!m || (m.hostUserId !== me.id && !m.going.includes(me.id))) return send(res, 403, { error: 'Only people going can invite others.' });
    const at = [m.place.lat, m.place.lon];
    const people = Object.values(db.users)
      .filter(u => u.id !== me.id && u.nearby?.on && !u.suspended && !blockedEither(me, u) && !m.going.includes(u.id) && !(m.removed || []).includes(u.id))
      .map(u => ({ u, d: haversineM(at, [u.nearby.lat, u.nearby.lon]) })).filter(x => x.d < 15000).sort((a, b) => a.d - b.d).slice(0, 40)
      .map(({ u, d }) => ({ id: u.id, name: u.name, location: u.location, sample: !!u.sample, away: roughKm(d), invited: (m.invited || []).includes(u.id), tags: [] }));
    return send(res, 200, { people });
  }
  if (req.method === 'GET' && mid) {
    const m = db.meetups[mid];
    if (!m || !db.users[m.hostUserId] || blockedEither(me, db.users[m.hostUserId])) return send(res, 404, { error: 'Meetup not found.' });
    if (m.squadId && !inSquad(m.squadId, me) && !m.going.includes(me.id)) return send(res, 403, { error: `This meetup is only for members of ${m.squadName || 'a squad'}.`, squadId: m.squadId });
    if ((m.removed || []).includes(me.id)) return send(res, 403, { error: 'The host removed you from this meetup.' });
    return send(res, 200, meetupView(m, me, true));
  }
  if (req.method !== 'POST') return send(res, 405, { error: 'Method not allowed' });
  const b = await readBody(req);
  if (mid === 'routes') {
    // loop routes from a public meeting point that finish back at the same place
    const spot = db.meetSpots[b.spotId];
    if (!spot) return send(res, 400, { error: 'Choose a meeting point again.' });
    if (!meetupRateOk('r|' + me.id, 60)) return send(res, 429, { error: 'Lots of planning! Try again in a few minutes.' });
    const band = Object.keys(explore.BANDS).includes(b.band) ? b.band : '3-6', page = Math.min(Math.max(Math.floor(Number(b.page)) || 0, 0), 3);
    try {
      const activity = b.activity === 'run' ? 'run' : 'walk', style = meetStyle(b.style);
      const { usedIds, ...plan } = await planCategory([spot.lat, spot.lon], activity, MEET_STYLES[style], band, page);
      plan.options = nameLoops([spot.lat, spot.lon], plan.options);
      // remember exactly what was offered, so the host can only post one of these
      meetOffers.set(`${me.id}|${spot.id}|${activity}|${style}|${band}|${page}`, { at: Date.now(), options: plan.options });
      // get the other styles and distances for this spot ready too, so switching is instant
      for (const st of Object.values(MEET_STYLES)) if (st !== MEET_STYLES[style]) planCategory([spot.lat, spot.lon], activity, st, band, 0).catch(() => {});
      for (const other of Object.keys(explore.BANDS)) if (other !== band) planCategory([spot.lat, spot.lon], activity, MEET_STYLES[style], other, 0).catch(() => {});
      if (meetOffers.size > 2000) meetOffers.delete(meetOffers.keys().next().value);
      return send(res, 200, { options: plan.options, page, more: page < 3 });
    } catch (e) { return send(res, 503, { error: e.message || 'Could not plan routes here right now. Try again in a minute.' }); }
  }
  if (mid === 'visibility') {
    // opt in (or out) of being findable by people hosting meetups nearby; stored only roughly (~1 km)
    if (b.on) {
      const lat = Number(b.lat), lon = Number(b.lon);
      if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return send(res, 400, { error: 'Missing location.' });
      me.nearby = { on: true, lat: Math.round(lat * 100) / 100, lon: Math.round(lon * 100) / 100, at: new Date().toISOString() };
    } else me.nearby = { on: false };
    save();
    return send(res, 200, { visible: !!me.nearby.on });
  }
  if (!mid) {
    // host a new meetup
    if (!meetupRateOk(me.id, 10)) return send(res, 429, { error: "That's a lot of meetups for one hour. Try again later." });
    const title = str(b.title, 80), at = Date.parse(b.at);
    if (!title) return send(res, 400, { error: 'Give your meetup a name.' });
    if (!Number.isFinite(at) || at < Date.now() - 5 * 60e3) return send(res, 400, { error: 'Pick a time in the future.' });
    if (at > Date.now() + 60 * 864e5) return send(res, 400, { error: 'Meetups can be up to 60 days ahead.' });
    if (db.meetSpots[b.spotId] && meetupNightTime(at, Number(b.tzOffset), db.meetSpots[b.spotId].lon))
      return send(res, 400, { error: "For everyone's safety, in-person meetups can only start between 4:30am and 10pm." });
    // for everyone's safety the meeting point and route always come from the app: a public place, and a loop back to it
    const spot = db.meetSpots[b.spotId];
    if (!spot) return send(res, 400, { error: 'Choose one of the suggested meeting points.' });
    const activity = b.activity === 'run' ? 'run' : 'walk';
    const band = Object.keys(explore.BANDS).includes(b.band) ? b.band : '3-6', page = Math.min(Math.max(Math.floor(Number(b.page)) || 0, 0), 3);
    const style = meetStyle(b.style);
    const offer = meetOffers.get(`${me.id}|${spot.id}|${activity}|${style}|${band}|${page}`);
    const opt = offer && Date.now() - offer.at < 6 * 3600e3 ? offer.options.find(o => o.id === Number(b.optionId)) : null;
    if (!opt) return send(res, 400, { error: 'Choose one of the suggested routes.' });
    const step = Math.max(1, Math.ceil(opt.line.length / 500));
    const m = { id: id(), hostUserId: me.id, title, activity, at: new Date(at).toISOString(),
      place: { name: spot.name, lat: spot.lat, lon: spot.lon, kind: spot.kind, img: spot.img },
      route: { title: opt.title, distanceM: opt.distanceM, line: opt.line.filter((_, i) => i % step === 0 || i === opt.line.length - 1),
        stops: opt.stops.map(({ name, lat, lon, img }) => ({ name, lat, lon, img })), steps: opt.steps },
      distanceKm: Math.round(opt.distanceM / 100) / 10, pace: MEETUP_PACES[b.pace] ? b.pace : 'steady',
      maxPeople: Math.min(Math.max(Math.round(Number(b.maxPeople)) || 8, 2), 30), description: str(b.description, 600),
      going: [me.id], invited: [], removed: [], comments: [], createdAt: new Date().toISOString() };
    if (b.squadId) {
      const sq = db.squads[b.squadId];
      if (!sq || !sq.members.includes(me.id)) return send(res, 403, { error: 'Only squad members can plan a squad meetup.' });
      m.squadId = sq.id; m.squadName = sq.name;
    }
    db.meetups[m.id] = m; save();
    return send(res, 201, meetupView(m, me, true));
  }
  const m = db.meetups[mid];
  if (!m || !db.users[m.hostUserId]) return send(res, 404, { error: 'Meetup not found.' });
  const isHost = m.hostUserId === me.id, st = meetupStatus(m);
  if (blockedEither(me, db.users[m.hostUserId])) return send(res, 404, { error: 'Meetup not found.' });
  if (action === 'join') {
    if ((m.removed || []).includes(me.id)) return send(res, 403, { error: 'The host removed you from this meetup.' });
    if (m.squadId && !inSquad(m.squadId, me)) return send(res, 403, { error: `This meetup is only for members of ${m.squadName || 'a squad'}.` });
    if (st === 'ended' || st === 'cancelled') return send(res, 400, { error: st === 'cancelled' ? 'This meetup was cancelled.' : 'This meetup has finished.' });
    if (m.going.includes(me.id)) return send(res, 200, meetupView(m, me, true));
    if (m.going.length >= m.maxPeople) return send(res, 400, { error: "It's full. Ask the host if there's room." });
    m.going.push(me.id); save();
    return send(res, 200, meetupView(m, me, true));
  }
  if (action === 'leave') {
    if (isHost) return send(res, 400, { error: "You're hosting. Cancel the meetup instead." });
    m.going = m.going.filter(x => x !== me.id); m.invited = (m.invited || []).filter(x => x !== me.id); save();
    return send(res, 200, meetupView(m, me, true));
  }
  if (action === 'cancel') {
    if (!isHost) return send(res, 403, { error: 'Only the host can cancel.' });
    m.cancelled = true; save();
    for (const uid of m.going) if (uid !== me.id) sendDm(me, uid, { kind: 'text', text: `Sorry, I've had to cancel "${m.title}" (${new Date(m.at).toUTCString().slice(0, 22)}).` });
    return send(res, 200, meetupView(m, me, true));
  }
  if (action === 'remove') {
    if (!isHost) return send(res, 403, { error: 'Only the host can remove people.' });
    const uid = str(b.userId, 40);
    if (uid === me.id) return send(res, 400, { error: "You can't remove yourself." });
    m.going = m.going.filter(x => x !== uid); m.invited = (m.invited || []).filter(x => x !== uid);
    (m.removed ||= []).includes(uid) || m.removed.push(uid); save();
    return send(res, 200, meetupView(m, me, true));
  }
  if (action === 'invite') {
    if (!isHost && !m.going.includes(me.id)) return send(res, 403, { error: 'Only people going can invite others.' });
    if (st === 'ended' || st === 'cancelled') return send(res, 400, { error: 'This meetup is over.' });
    const ids = (Array.isArray(b.userIds) ? b.userIds : []).slice(0, 20);
    if (!meetupRateOk('inv|' + me.id, 60)) return send(res, 429, { error: "You've sent a lot of invites. Try again later." });
    let sent = 0;
    for (const uid of ids) {
      const u = db.users[uid];
      // only people who chose to be findable (or you've messaged before), never blocked, never removed
      const known = db.dms.some(x => (x.from === me.id && x.to === uid) || (x.from === uid && x.to === me.id)) || following(me).includes(uid);
      if (!u || u.id === me.id || u.suspended || blockedEither(me, u) || (m.removed || []).includes(uid) || m.going.includes(uid) || (m.invited || []).includes(uid)) continue;
      if (!u.nearby?.on && !known) continue;
      (m.invited ||= []).push(uid);
      sendDm(me, uid, { kind: 'meetup', meetupId: m.id, text: str(b.text, 300) });
      sent++;
    }
    save();
    return send(res, 200, { sent });
  }
  if (action === 'comment') {
    if (st === 'cancelled') return send(res, 400, { error: 'This meetup was cancelled.' });
    if ((m.removed || []).includes(me.id)) return send(res, 403, { error: 'The host removed you from this meetup.' });
    if (!meetupRateOk('c|' + me.id, 60)) return send(res, 429, { error: 'Slow down a little!' });
    const text = str(b.text, 400); if (!text) return send(res, 400, { error: 'Write something first.' });
    (m.comments ||= []).push({ id: id(), userId: me.id, text, at: new Date().toISOString() });
    if (m.comments.length > 300) m.comments.splice(0, m.comments.length - 300);
    save();
    return send(res, 201, meetupView(m, me, true));
  }
  if (action === 'uncomment') {
    const c = (m.comments || []).find(x => x.id === b.id);
    if (!c || (c.userId !== me.id && !isHost && !isAdmin(me))) return send(res, 404, { error: 'Not found.' });
    m.comments = m.comments.filter(x => x.id !== c.id); save();
    return send(res, 200, meetupView(m, me, true));
  }
  return send(res, 400, { error: 'Unknown action' });
}

// ---- recommended routes: walks and runs people suggest to others (shown in Explore) ----
// the first and last 200 m are never shown (often someone's front door); people follow the middle
function pickPhotos(pk) {
  const owner = db.users[pk.userId];
  const j = owner && findJourney(owner, pk.jid);
  const own = j ? photosFor(owner.id, j) : [];
  // photos from people who followed this route afterwards
  const followers = db.history.filter(h => h.pickId === pk.id).map(h => jKey(h.userId, 'x-' + h.id));
  const theirs = db.photos.filter(p => p.journey && followers.includes(p.journey));
  const attached = db.photos.filter(p => p.journey === 'pick|' + pk.id); // photos added to the recommendation itself
  return [...attached, ...own, ...theirs].filter(p => db.users[p.userId]);
}
function pickView(pk, me, full = false) {
  const owner = db.users[pk.userId]; if (!owner) return null;
  const photos = pickPhotos(pk).filter(p => !blockedEither(me, db.users[p.userId]));
  const v = { id: pk.id, title: pk.title, note: pk.note, activity: pk.activity, distanceM: pk.distanceM, at: pk.at, sample: !!pk.sample,
    author: { id: owner.id, name: owner.name, location: owner.location, sample: !!owner.sample }, mine: owner.id === me.id,
    uses: db.history.filter(h => h.pickId === pk.id).length, photoCount: photos.length,
    cover: photos[0] ? photoView(photos[0]).url : null, thumbs: photos.slice(1, 5).map(p => photoView(p).url), shape: shape(pk.line, 60) };
  if (full) { v.line = pk.line; v.photos = photos.map(p => ({ ...photoView(p), fromAuthor: p.userId === owner.id })); }
  return v;
}
async function picksApi(req, res, pid, action, url) {
  const me = currentUser(req);
  if (!me) return send(res, 401, { error: 'Please sign in.' });
  if (req.method === 'GET' && !pid) {
    // recommended routes starting near a spot
    const lat = Number(url.searchParams.get('lat')), lon = Number(url.searchParams.get('lon'));
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return send(res, 400, { error: 'Missing location.' });
    const act = url.searchParams.get('activity');
    const near = db.picks.filter(pk => db.users[pk.userId] && !db.users[pk.userId].suspended && !blockedEither(me, db.users[pk.userId]) && (!act || act === 'any' || pk.activity === act))
      .map(pk => ({ pk, d: haversineM([lat, lon], pk.line[0]) })).filter(x => x.d < 25000)
      // closest first, nudged up by how many people followed it and how many photos it has
      .map(x => ({ ...x, score: x.d / 1000 - db.history.filter(h => h.pickId === x.pk.id).length * 0.3 - Math.min(5, pickPhotos(x.pk).length) * 0.3 }))
      .sort((a, b) => a.score - b.score);
    const page = Math.max(0, Math.floor(Number(url.searchParams.get('page')) || 0));
    const slice = near.slice(page * 8, page * 8 + 8);
    return send(res, 200, { picks: slice.map(x => ({ ...pickView(x.pk, me), awayM: Math.round(x.d) })).filter(Boolean), more: near.length > (page + 1) * 8 });
  }
  if (req.method === 'GET' && pid === 'mine') return send(res, 200, { picks: db.picks.filter(pk => pk.userId === me.id).map(pk => ({ id: pk.id, jid: pk.jid })) });
  if (req.method === 'GET' && pid && !action) {
    const pk = db.picks.find(x => x.id === pid);
    if (!pk || !db.users[pk.userId] || blockedEither(me, db.users[pk.userId])) return send(res, 404, { error: 'Route not found.' });
    return send(res, 200, pickView(pk, me, true));
  }
  if (req.method === 'GET' && pid && action === 'plan') {
    // turn-by-turn directions along the recommended line (planned once, then kept)
    const pk = db.picks.find(x => x.id === pid);
    if (!pk) return send(res, 404, { error: 'Route not found.' });
    if (!pk.plan) {
      const L = pk.line, n = Math.min(14, Math.max(2, Math.round(pk.distanceM / 400)));
      const pts = Array.from({ length: n + 1 }, (_, i) => L[Math.round(i * (L.length - 1) / n)]);
      try { pk.plan = await explore.route(pts); save(); }
      catch { return send(res, 200, { line: pk.line, steps: [], distanceM: pk.distanceM }); } // no directions, but the line still guides
    }
    return send(res, 200, pk.plan);
  }
  if (req.method !== 'POST') return send(res, 405, { error: 'Method not allowed' });
  const b = await readBody(req);
  if (!pid) {
    // recommend one of your own journeys
    const j = findJourney(me, str(b.jid, 40));
    if (!j || j.inProgress) return send(res, 404, { error: 'Journey not found.' });
    if (db.picks.some(x => x.userId === me.id && x.jid === j.id)) return send(res, 409, { error: "You've already recommended this one." });
    const line = trimEnds(j.route || []);
    const step = Math.max(1, Math.ceil(line.length / 400));
    const thin = line.filter((_, i) => i % step === 0);
    const distanceM = Math.round(routeLen(line));
    if (thin.length < 5 || distanceM < 500) return send(res, 400, { error: 'This journey is too short (or has no route) to recommend.' });
    const title = str(b.title, 80); if (!title) return send(res, 400, { error: 'Give the route a name.' });
    const pk = { id: id(), userId: me.id, jid: j.id, title, note: str(b.note, 300), activity: j.activity, line: thin, distanceM, at: new Date().toISOString() };
    db.picks.push(pk); save();
    return send(res, 201, pickView(pk, me));
  }
  const pk = db.picks.find(x => x.id === pid);
  if (!pk) return send(res, 404, { error: 'Route not found.' });
  if (action === 'delete') {
    if (pk.userId !== me.id && !isAdmin(me)) return send(res, 403, { error: 'Only your own recommendations.' });
    db.picks = db.picks.filter(x => x.id !== pk.id); save();
    return send(res, 200, { ok: true });
  }
  return send(res, 400, { error: 'Unknown action' });
}

async function feedApi(req, res, pid, action, url) {
  const me = currentUser(req);
  if (!me) return send(res, 401, { error: 'Please sign in.' });
  if (req.method === 'GET' && !pid) {
    const scope = url.searchParams.get('scope') === 'everyone' ? 'everyone' : 'friends';
    const friends = new Set([me.id, ...following(me)]);
    const list = db.posts.filter(p => db.users[p.userId] && !db.users[p.userId].suspended && !blockedEither(me, db.users[p.userId]) && (scope === 'everyone' || friends.has(p.userId)))
      .sort((a, b) => b.at.localeCompare(a.at)).slice(0, 60).map(p => postView(p, me)).filter(Boolean);
    // suggestions: people you've walked or run with that you don't follow yet
    const together = new Map();
    for (const e of Object.values(db.events)) {
      if (!myParticipant(e, me)) continue;
      for (const p of Object.values(e.participants)) if (p.userId && p.userId !== me.id) together.set(p.userId, (together.get(p.userId) || 0) + 1);
    }
    const suggest = [...together].filter(([uid]) => db.users[uid] && !following(me).includes(uid) && !blockedEither(me, db.users[uid])).sort((a, b) => b[1] - a[1]).slice(0, 8)
      .map(([uid, n]) => ({ id: uid, name: db.users[uid].name, location: db.users[uid].location, together: n }));
    return send(res, 200, { scope, posts: list, suggest, followingCount: following(me).length });
  }
  if (req.method === 'GET' && pid) {
    // one post in full: every photo, the route, everyone who was on it with their times, all comments
    const p = db.posts.find(x => x.id === pid);
    const owner = p && db.users[p.userId];
    if (!p || !owner || owner.suspended || blockedEither(me, owner)) return send(res, 404, { error: 'Post not found.' });
    const v = postView(p, me); if (!v) return send(res, 404, { error: 'Post not found.' });
    const j = findJourney(owner, p.jid), jv = journeyView(owner, j, me);
    const e = j.eventId && db.events[j.eventId];
    const people = e ? Object.values(e.participants).filter(x => x.startedAt).map(x => {
      const end = x.finishedAt || x.endedAt || x.lastUpdate || x.startedAt, u = db.users[x.userId];
      return { userId: x.userId, name: x.name, location: x.location, distanceKm: x.distanceKm, timeMs: Date.parse(end) - Date.parse(x.startedAt),
        finished: !!x.finishedAt, rank: x.finishRank || null, stopped: !!x.endedAt, isAuthor: x.userId === owner.id,
        journeyId: u && !blockedEither(me, u) ? 'e-' + e.id : null, photos: jv.photos.filter(ph => ph.userId === x.userId).length };
    }).sort((a, b) => (a.rank || 99) - (b.rank || 99) || b.distanceKm - a.distanceKm) : [];
    return send(res, 200, { ...v, photos: jv.photos, route: jv.routeHidden || jv.hideRoute && !jv.mine ? [] : jv.route, routeHidden: jv.routeHidden,
      event: e ? { id: e.id, title: e.title, distanceKm: e.distanceKm, startsAt: e.startsAt, official: !!e.official } : null, people });
  }
  if (req.method !== 'POST') return send(res, 405, { error: 'Method not allowed' });
  const b = await readBody(req);
  if (!pid) { // share one of your journeys to your feed
    const j = findJourney(me, String(b.jid || ''));
    if (!j) return send(res, 404, { error: 'Journey not found.' });
    if (j.inProgress) return send(res, 400, { error: 'Finish your walk or run first.' });
    if (typeof b.hideRoute === 'boolean') { const k = jKey(me.id, j.id); db.journeyMeta[k] = { ...(db.journeyMeta[k] || {}), hideRoute: b.hideRoute }; }
    let p = db.posts.find(x => x.userId === me.id && x.jid === j.id);
    if (p) p.caption = str(b.caption, 500);
    else { p = { id: id(), userId: me.id, jid: j.id, caption: str(b.caption, 500), at: new Date().toISOString(), kudos: [], comments: [] }; db.posts.push(p); }
    save();
    return send(res, 201, postView(p, me));
  }
  const p = db.posts.find(x => x.id === pid);
  if (!p || !db.users[p.userId] || blockedEither(me, db.users[p.userId])) return send(res, 404, { error: 'Post not found.' });
  if (action === 'kudos') {
    const i = p.kudos.indexOf(me.id);
    if (i >= 0) p.kudos.splice(i, 1); else p.kudos.push(me.id);
    save();
    return send(res, 200, { kudos: p.kudos.length, gaveKudos: i < 0 });
  }
  if (action === 'comment') {
    const text = str(b.text, 500);
    if (!text) return send(res, 400, { error: 'Write a comment first.' });
    if (!dmRateOk(me.id)) return send(res, 429, { error: 'Slow down a little!' });
    p.comments.push({ id: id(), userId: me.id, text, at: new Date().toISOString() });
    if (p.comments.length > 300) p.comments.splice(0, p.comments.length - 300);
    save();
    return send(res, 201, postView(p, me));
  }
  if (action === 'heartc') {
    const c = p.comments.find(x => x.id === b.commentId);
    if (!c) return send(res, 404, { error: 'Comment not found.' });
    c.hearts ||= [];
    const i = c.hearts.indexOf(me.id);
    if (i >= 0) c.hearts.splice(i, 1); else c.hearts.push(me.id);
    save();
    return send(res, 200, { hearts: c.hearts.length, hearted: i < 0 });
  }
  if (action === 'uncomment') {
    const i = p.comments.findIndex(c => c.id === b.commentId && (c.userId === me.id || p.userId === me.id || isAdmin(me)));
    if (i >= 0) { p.comments.splice(i, 1); save(); }
    return send(res, 200, postView(p, me));
  }
  if (action === 'delete') {
    if (p.userId !== me.id && !isAdmin(me)) return send(res, 403, { error: 'Not your post.' });
    db.posts = db.posts.filter(x => x.id !== p.id); save();
    return send(res, 200, { ok: true });
  }
  return send(res, 400, { error: 'Unknown action' });
}
async function followApi(req, res) {
  const me = currentUser(req);
  if (!me) return send(res, 401, { error: 'Please sign in.' });
  const b = await readBody(req);
  const o = db.users[b.userId];
  if (!o || o.id === me.id) return send(res, 400, { error: 'Pick someone to follow.' });
  const set = new Set(following(me));
  if (b.follow === false) set.delete(o.id); else { if (blockedEither(me, o)) return send(res, 403, { error: "You can't follow them." }); set.add(o.id); }
  me.following = [...set]; save();
  return send(res, 200, { following: set.has(o.id) });
}

// ---------- people: search and public profiles ----------
// what someone is doing right now: an event they've started and not finished/ended
function liveNow(uid) {
  for (const e of Object.values(db.events)) {
    if (eventStatus(e) === 'ended') continue;
    const p = Object.values(e.participants).find(x => x.userId === uid);
    if (p?.startedAt && !p.finishedAt && !p.endedAt) return { eventId: e.id, title: e.title, activity: e.activity, distanceKm: p.distanceKm, targetKm: e.distanceKm };
  }
  return null;
}
// their upcoming events that still have space (so you can join them)
function upcomingFor(uid) {
  return Object.values(db.events).filter(e => ['upcoming', 'soon'].includes(eventStatus(e)) && Object.values(e.participants).some(p => p.userId === uid && !p.startedAt))
    .sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt)).slice(0, 5)
    .map(e => ({ id: e.id, title: e.title, activity: e.activity, level: e.level, distanceKm: e.distanceKm, startsAt: e.startsAt, official: !!e.official,
      people: Object.keys(e.participants).length, maxPeople: e.maxPeople || 4 }));
}
function usersApi(req, res, uid, url) {
  const me = currentUser(req);
  if (!me) return send(res, 401, { error: 'Please sign in.' });
  if (req.method !== 'GET') return send(res, 405, { error: 'Method not allowed' });
  // a person as a card in People: who they are, how they move, how reliable they are
  const mine = new Set(following(me));
  const card = (u, extra = {}) => ({ id: u.id, name: u.name, location: u.location, sample: !!u.sample, live: !!liveNow(u.id), following: mine.has(u.id),
    reliability: relScore(u), ...extra }); // sign-up answers stay private
  const visible = u => u.id !== me.id && !u.suspended && !blockedEither(me, u);
  if (uid === 'search') {
    const q = str(url.searchParams.get('q'), 60).toLowerCase();
    if (q.length < 2) return send(res, 200, { users: [] });
    const users = Object.values(db.users).filter(u => visible(u) && u.name.toLowerCase().includes(q))
      .sort((a, b) => (a.name.toLowerCase().startsWith(q) ? 0 : 1) - (b.name.toLowerCase().startsWith(q) ? 0 : 1) || a.name.localeCompare(b.name))
      .slice(0, 20).map(u => card(u));
    return send(res, 200, { users });
  }
  if (uid === 'discover') {
    // people worth knowing: out now, people you've walked or run with, people near you, and who you follow
    const together = new Map();
    for (const e of Object.values(db.events)) {
      const ps = Object.values(e.participants);
      if (!ps.some(x => x.userId === me.id && x.startedAt)) continue;
      for (const x of ps) if (x.userId && x.userId !== me.id && x.startedAt) together.set(x.userId, (together.get(x.userId) || 0) + 1);
    }
    const city = String(me.location || '').split(',')[0].trim().toLowerCase();
    const everyone = Object.values(db.users).filter(visible);
    const live = everyone.filter(u => liveNow(u.id)).slice(0, 12).map(u => card(u));
    const moved = [...together].map(([id, n]) => ({ u: db.users[id], n })).filter(x => x.u && visible(x.u)).sort((a, b) => b.n - a.n).slice(0, 12).map(x => card(x.u, { together: x.n }));
    const near = city ? everyone.filter(u => !mine.has(u.id) && !together.has(u.id) && String(u.location || '').toLowerCase().includes(city))
      .sort((a, b) => relScore(b) - relScore(a)).slice(0, 12).map(u => card(u)) : [];
    const alike = everyone.filter(u => !mine.has(u.id) && !together.has(u.id) && !near.some(n => n.id === u.id) && me.about?.activity && u.about?.activity && (u.about.activity === me.about.activity || u.about.activity === 'both'))
      .sort((a, b) => relScore(b) - relScore(a)).slice(0, 12).map(u => card(u));
    const follows = [...mine].map(id => db.users[id]).filter(u => u && visible(u)).slice(0, 40).map(u => card(u));
    return send(res, 200, { live, moved, near, alike, following: follows, city: city ? String(me.location).split(',')[0].trim() : '' });
  }
  const u = db.users[uid];
  if (!u || u.suspended || blockedBy(u).includes(me.id)) return send(res, 404, { error: 'No one found with that link.' });
  // public profile: name, city, totals, bests, trophies. Never email, routes or anything private.
  const all = historyFor(u).filter(j => !j.inProgress);
  const sum = act => {
    const list = all.filter(j => j.activity === act);
    const timed = list.filter(j => j.timeMs > 0 && j.distanceKm >= 1);
    const fastest = timed.reduce((a, j) => (!a || j.timeMs / j.distanceKm < a.timeMs / a.distanceKm ? j : a), null);
    return { count: list.length, totalKm: Math.round(list.reduce((s, j) => s + j.distanceKm, 0) * 100) / 100,
      longestKm: list.reduce((m, j) => Math.max(m, j.distanceKm), 0), fastestPace: fastest ? fastest.timeMs / 1000 / fastest.distanceKm : null };
  };
  let together = 0;
  for (const e of Object.values(db.events)) {
    const a = myParticipant(e, me), b = myParticipant(e, u);
    if (a?.startedAt && b?.startedAt) together++;
  }
  const ab = u.about || {};
  return send(res, 200, { id: u.id, name: u.name, location: u.location, sample: !!u.sample, since: u.createdAt, isMe: u.id === me.id, reliability: relView(u),
    isFollowing: following(me).includes(u.id), followers: Object.values(db.users).filter(x => following(x).includes(u.id)).length, followingCount: following(u).length,
    recentJourneys: all.slice(0, 12).map(j => { const v = journeyView(u, j, me); return { id: v.id, title: v.title, activity: v.activity, distanceKm: v.distanceKm, timeMs: v.timeMs, at: v.at, finished: v.finished, stopped: v.stopped, shape: v.hideRoute ? [] : v.shape, routeHidden: v.hideRoute, photos: v.photos.length, cover: v.photos[0]?.url || null }; }),
    about: null, // sign-up answers are private: only the app uses them
    run: sum('run'), walk: sum('walk'), journeys: all.length, together,
    trophies: db.awards.filter(a => a.userId === u.id).slice(-10).reverse().map(({ title, place, timeMs, at, eventId }) => ({ title, place, timeMs, at, eventId })),
    live: liveNow(u.id), upcoming: upcomingFor(u.id) });
}

// ---------- direct messages and event invites ----------
const dmUse = new Map();
function dmRateOk(uid) {
  const now = Date.now(), list = (dmUse.get(uid) || []).filter(t => now - t < 60e3);
  if (list.length >= 20) return false;
  list.push(now); dmUse.set(uid, list); return true;
}
function sendDm(from, to, fields) {
  const m = { id: id(), from: from.id, to, at: new Date().toISOString(), read: false, ...fields };
  db.dms.push(m);
  if (db.dms.length > 50000) db.dms.splice(0, db.dms.length - 50000);
  save();
  return m;
}
const dmView = (m, meId) => ({ id: m.id, mine: m.from === meId, text: m.text || '', at: m.at, read: m.read, kind: m.kind || 'text',
  event: m.eventId && db.events[m.eventId] ? { id: m.eventId, title: db.events[m.eventId].title, activity: db.events[m.eventId].activity, startsAt: db.events[m.eventId].startsAt, status: eventStatus(db.events[m.eventId]) } : null,
  challenge: m.challengeId && db.challenges[m.challengeId] ? { id: m.challengeId, name: db.challenges[m.challengeId].name } : null,
  meetup: m.meetupId && db.meetups[m.meetupId] ? { id: m.meetupId, title: db.meetups[m.meetupId].title, activity: db.meetups[m.meetupId].activity, at: db.meetups[m.meetupId].at,
    place: db.meetups[m.meetupId].place.name, status: meetupStatus(db.meetups[m.meetupId]) } : null });
async function dmApi(req, res, other) {
  const me = currentUser(req);
  if (!me) return send(res, 401, { error: 'Please sign in.' });
  if (req.method === 'GET' && !other) {
    // conversation list
    const byOther = new Map();
    for (const m of db.dms) {
      if (m.from !== me.id && m.to !== me.id) continue;
      const o = m.from === me.id ? m.to : m.from;
      const c = byOther.get(o) || { userId: o, unread: 0, last: null };
      c.last = m; if (m.to === me.id && !m.read) c.unread++;
      byOther.set(o, c);
    }
    const list = [...byOther.values()].filter(c => db.users[c.userId] && !blockedBy(me).includes(c.userId)).sort((a, b) => b.last.at.localeCompare(a.last.at))
      .map(c => ({ userId: c.userId, name: db.users[c.userId].name, unread: c.unread, last: dmView(c.last, me.id) }));
    return send(res, 200, { conversations: list, unread: list.reduce((s, c) => s + c.unread, 0) });
  }
  if (req.method === 'GET') {
    const o = db.users[other];
    if (!o) return send(res, 404, { error: 'Not found' });
    const thread = db.dms.filter(m => (m.from === me.id && m.to === o.id) || (m.from === o.id && m.to === me.id));
    let changed = false;
    for (const m of thread) if (m.to === me.id && !m.read) { m.read = true; changed = true; }
    if (changed) save();
    return send(res, 200, { user: { id: o.id, name: o.name, location: o.location }, messages: thread.slice(-200).map(m => dmView(m, me.id)) });
  }
  if (req.method !== 'POST') return send(res, 405, { error: 'Method not allowed' });
  if (!dmRateOk(me.id)) return send(res, 429, { error: 'Slow down a little!' });
  const b = await readBody(req);
  const to = db.users[b.to];
  if (!to || to.id === me.id) return send(res, 400, { error: 'Pick someone to message.' });
  if (blockedEither(me, to) || to.suspended) return send(res, 403, { error: `You can't message ${to.name}.` });
  if (b.eventId) {
    const e = db.events[b.eventId];
    if (!e) return send(res, 400, { error: 'That event no longer exists.' });
    // a proper invite when you're in it (or it's official) and they can still join; otherwise share it as a card
    const canInvite = canJoin(e) && (e.official || myParticipant(e, me)) && !myParticipant(e, to) && (e.official || Object.keys(e.participants).length < (e.maxPeople || 4));
    sendDm(me, to.id, { kind: canInvite ? 'invite' : 'share', eventId: e.id, text: str(b.text, 300) });
    return send(res, 201, { ok: true, kind: canInvite ? 'invite' : 'share' });
  }
  const text = str(b.text, 1000);
  if (!text) return send(res, 400, { error: 'Write a message first.' });
  return send(res, 201, dmView(sendDm(me, to.id, { kind: 'text', text }), me.id));
}

// ---------- challenges: ongoing competitions between friends ----------
// every walk/run each member does in the period counts automatically
function periodStart(c, now = new Date()) {
  if (c.period === 'week') { const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())); d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7)); return d; }
  if (c.period === 'month') return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  return new Date(c.createdAt);
}
function standings(c) {
  const from = periodStart(c).getTime();
  return c.members.filter(uid => db.users[uid]).map(uid => {
    const list = historyFor(db.users[uid]).filter(j => Date.parse(j.at) >= from && (c.activity === 'any' || j.activity === c.activity) && j.distanceKm > 0);
    const km = Math.round(list.reduce((s, j) => s + j.distanceKm, 0) * 100) / 100;
    return { userId: uid, name: db.users[uid].name, location: db.users[uid].location, sample: !!db.users[uid].sample, km, journeys: list.length,
      value: c.metric === 'journeys' ? list.length : km, live: liveNow(uid), upcoming: upcomingFor(uid).slice(0, 2) };
  }).sort((a, b) => b.value - a.value || b.km - a.km);
}
const challengeView = (c, meId) => ({ id: c.id, name: c.name, metric: c.metric, activity: c.activity, period: c.period, createdAt: c.createdAt,
  periodStart: periodStart(c).toISOString(), createdBy: c.createdBy,
  periodEnd: (() => { if (c.period === 'ongoing') return null; const d = periodStart(c); if (c.period === 'week') return new Date(d.getTime() + 7 * 864e5).toISOString(); return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1)).toISOString(); })(), isMember: c.members.includes(meId), standings: standings(c) });
async function challengesApi(req, res, cid, action) {
  const me = currentUser(req);
  if (!me) return send(res, 401, { error: 'Please sign in.' });
  if (req.method === 'GET' && !cid) {
    const mine = Object.values(db.challenges).filter(c => c.members.includes(me.id)).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    return send(res, 200, { challenges: mine.map(c => challengeView(c, me.id)) });
  }
  if (req.method === 'GET') {
    const c = db.challenges[cid];
    // members, and people who were invited to it, can see it
    const invited = db.dms.some(m => m.challengeId === cid && m.to === me.id);
    if (!c || (!c.members.includes(me.id) && !invited)) return send(res, 404, { error: 'Challenge not found.' });
    return send(res, 200, challengeView(c, me.id));
  }
  if (req.method !== 'POST') return send(res, 405, { error: 'Method not allowed' });
  const b = await readBody(req);
  if (!cid) {
    const name = str(b.name, 60);
    if (!name) return send(res, 400, { error: 'Give your challenge a name.' });
    if (Object.values(db.challenges).filter(c => c.createdBy === me.id).length >= 30) return send(res, 400, { error: 'That\'s a lot of challenges! Leave some old ones first.' });
    const c = { id: id(), name, metric: b.metric === 'journeys' ? 'journeys' : 'distance', activity: ['run', 'walk'].includes(b.activity) ? b.activity : 'any',
      period: ['week', 'month'].includes(b.period) ? b.period : 'ongoing', createdBy: me.id, createdAt: new Date().toISOString(), members: [me.id] };
    db.challenges[c.id] = c;
    for (const uid of (Array.isArray(b.invite) ? b.invite : []).slice(0, 20)) if (db.users[uid] && uid !== me.id) sendDm(me, uid, { kind: 'challenge', challengeId: c.id });
    save();
    return send(res, 201, challengeView(c, me.id));
  }
  const c = db.challenges[cid];
  if (!c) return send(res, 404, { error: 'Challenge not found.' });
  if (action === 'join') {
    const invited = db.dms.some(m => m.challengeId === cid && m.to === me.id);
    if (!invited && !c.members.includes(me.id)) return send(res, 403, { error: 'You need an invite to join this challenge.' });
    if (!c.members.includes(me.id)) { if (c.members.length >= 50) return send(res, 400, { error: 'This challenge is full.' }); c.members.push(me.id); save(); }
    return send(res, 200, challengeView(c, me.id));
  }
  if (!c.members.includes(me.id)) return send(res, 403, { error: 'Join the challenge first.' });
  if (action === 'invite') {
    const to = db.users[b.to];
    if (!to || to.id === me.id) return send(res, 400, { error: 'Pick someone to invite.' });
    if (c.members.includes(to.id)) return send(res, 400, { error: `${to.name} is already in it.` });
    sendDm(me, to.id, { kind: 'challenge', challengeId: c.id });
    return send(res, 201, { ok: true });
  }
  if (action === 'leave') {
    c.members = c.members.filter(u => u !== me.id);
    if (!c.members.length) delete db.challenges[c.id];
    save();
    return send(res, 200, { ok: true });
  }
  return send(res, 404, { error: 'Not found' });
}

// ---------- leaderboards ----------
// Months are calendar months in UTC so everyone worldwide shares the same boundaries.
const MIN_KM_FOR_BOARDS = 5; // distance + fastest only count walks/runs of at least 5 km
function monthStart(offset = 0, now = new Date()) {
  return Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + offset, 1);
}
function leaderboard(activity, period) {
  const thisMonth = monthStart(0), lastMonth = monthStart(-1);
  const results = db.results.filter(r => r.activity === activity && db.users[r.userId] && r.timeMs > 0);
  const inPeriod = r => period === 'all' || Date.parse(r.finishedAt) >= thisMonth;
  const who = uid => ({ userId: uid, name: db.users[uid].name, location: db.users[uid].location, sample: !!db.users[uid].sample });
  const byUser = list => list.reduce((m, r) => ((m[r.userId] ||= []).push(r), m), {});
  const paceOf = list => list.reduce((s, r) => s + r.timeMs, 0) / 1000 / list.reduce((s, r) => s + r.distanceKm, 0); // sec per km

  // Most improved: average pace this month vs last month, any distance (inclusive)
  const thisM = byUser(results.filter(r => Date.parse(r.finishedAt) >= thisMonth));
  const lastM = byUser(results.filter(r => { const t = Date.parse(r.finishedAt); return t >= lastMonth && t < thisMonth; }));
  const improved = Object.keys(thisM).filter(uid => lastM[uid]).map(uid => {
    const before = paceOf(lastM[uid]), now = paceOf(thisM[uid]);
    return { ...who(uid), improvementPct: (before - now) / before * 100, paceBefore: before, paceNow: now };
  }).filter(x => x.improvementPct > 0).sort((a, b) => b.improvementPct - a.improvementPct).slice(0, 10);

  // Most distance and fastest: only activities of 5 km or more
  const long = results.filter(r => r.distanceKm >= MIN_KM_FOR_BOARDS && inPeriod(r));
  const longBy = byUser(long);
  const distance = Object.entries(longBy).map(([uid, list]) => ({
    ...who(uid), totalKm: Math.round(list.reduce((s, r) => s + r.distanceKm, 0) * 100) / 100, count: list.length,
  })).sort((a, b) => b.totalKm - a.totalKm).slice(0, 10);
  const fastest = Object.entries(longBy).map(([uid, list]) => {
    const best = list.reduce((a, r) => (r.timeMs / r.distanceKm < a.timeMs / a.distanceKm ? r : a));
    return { ...who(uid), paceSecPerKm: best.timeMs / 1000 / best.distanceKm, timeMs: best.timeMs, distanceKm: best.distanceKm };
  }).sort((a, b) => a.paceSecPerKm - b.paceSecPerKm).slice(0, 10);

  return { activity, period, minKm: MIN_KM_FOR_BOARDS, improved, distance, fastest };
}

// The event is over once it has started, someone set off, and nobody is still moving
// (everyone who started has either finished or ended their walk).
function checkEventOver(e) {
  if (e.endedAt || !['live', 'soon'].includes(eventStatus(e))) return;
  if (Date.now() < Date.parse(e.startsAt)) return; // people may still join before the start time
  const ps = Object.values(e.participants);
  const started = ps.filter(p => p.startedAt);
  if (!started.length || started.some(p => !p.finishedAt && !p.endedAt)) return;
  e.endedAt = new Date().toISOString();
  save();
  broadcast(e.id, { type: 'ended', endedAt: e.endedAt });
}

const myParticipant = (e, user) => (user ? Object.values(e.participants).find(p => p.userId === user.id) || null : null);

// ---------- open-ended tracking ----------
const OPEN_KM = 100; // a ceiling nobody reaches: open-ended tracking has no target
function autoTitle(activity, hour) {
  const h = Number.isFinite(hour) ? hour : new Date().getUTCHours();
  const part = h < 5 ? 'Night' : h < 12 ? 'Morning' : h < 17 ? 'Afternoon' : h < 21 ? 'Evening' : 'Night';
  return `${part} ${activity}`;
}

// ---------- live streams (SSE) ----------
const streams = new Map(); // eventId -> Set<res>
function broadcast(eventId, msg) {
  const set = streams.get(eventId);
  if (!set) return;
  const line = `data: ${JSON.stringify(msg)}\n\n`;
  for (const res of set) res.write(line);
}
setInterval(() => {
  for (const set of streams.values()) for (const res of set) res.write(': ping\n\n');
}, 20000);
// events where everyone stopped before the official start close once the start time passes
setInterval(() => { for (const e of Object.values(db.events)) { checkEventOver(e); finalizeOfficial(e); scoreEvent(e); } }, 30000);

// keep the next official event of each series on the calendar
function nextOccurrence(weekday, hourUTC, after = Date.now()) {
  const d = new Date(after);
  d.setUTCHours(hourUTC, 0, 0, 0);
  let add = (weekday - d.getUTCDay() + 7) % 7;
  if (add === 0 && d.getTime() <= after + 3600e3) add = 7; // too soon (or already passed): next week
  d.setUTCDate(d.getUTCDate() + add);
  return d;
}
function ensureOfficialEvents() {
  for (const s of OFFICIAL_SERIES) {
    const pending = Object.values(db.events).some(e => e.series === s.key && eventStatus(e) !== "ended");
    if (pending) continue;
    const e = { id: id(), title: s.title, activity: s.activity, level: null, distanceKm: s.distanceKm, description: s.description,
      hostName: "PaceMates", hostUserId: null, plannedRoute: null, maxPeople: OFFICIAL_CAP, official: true, series: s.key, prize: DEFAULT_PRIZE,
      startsAt: nextOccurrence(s.weekday, s.hourUTC).toISOString(), createdAt: new Date().toISOString(), participants: {}, cheers: [] };
    db.events[e.id] = e;
    console.log(`Scheduled ${s.title} for ${e.startsAt}`);
  }
  save();
}
// when an official event ends, the three fastest finishers win; winners get a trophy on their profile
function finalizeOfficial(e) {
  if (!e.official || e.winners || eventStatus(e) !== "ended") return;
  const finishers = Object.values(e.participants).filter(p => p.finishedAt && p.startedAt && !p.sample && !db.users[p.userId]?.sample)
    .map(p => ({ ...p, timeMs: Date.parse(p.finishedAt) - Date.parse(p.startedAt) })).sort((a, b) => a.timeMs - b.timeMs).slice(0, 3);
  e.winners = finishers.map((p, i) => ({ userId: p.userId, name: p.name, location: p.location, timeMs: p.timeMs, place: i + 1 }));
  for (const w of e.winners) db.awards.push({ id: id(), userId: w.userId, eventId: e.id, title: e.title, activity: e.activity, place: w.place, timeMs: w.timeMs, prize: e.prize, at: e.endedAt || new Date().toISOString() });
  save();
  broadcast(e.id, { type: "winners", winners: e.winners });
  if (e.winners.length) console.log(`Winners for ${e.title}: ${e.winners.map(w => w.name).join(", ")}`);
}
ensureOfficialEvents();
const sampleKit = createSampleKit({ db, id, save, eventStatus, broadcast, publicParticipant, LEVELS });
setInterval(() => { if (db.sampleMode) { sampleKit.tick(); save(); } }, 5000);
setInterval(() => { if (db.sampleMode) sampleKit.topUpUpcoming(20); }, 3600e3);
// one-time fill on start-up (ADD_SAMPLE_ON_START=1): only ever runs once, so removing the samples later sticks
if (process.env.ADD_SAMPLE_ON_START === "1" && !db.sampleSeededOnce) {
  const r = sampleKit.addSample();
  db.sampleSeededOnce = true; save();
  console.log("Sample data added on start-up:", JSON.stringify(r));
}
setInterval(ensureOfficialEvents, 3600e3);

// ---------- sample feed: sample members share their walks and runs (labelled Sample, removed with the sample data) ----------
let SAMPLE_PHOTOS = {};
try { SAMPLE_PHOTOS = JSON.parse(fs.readFileSync(path.join(__dirname, 'sample-photos.json'), 'utf8')); } catch { /* none */ }
const SAMPLE_CAPTIONS = [
  ['Sunrise 5K and a flat white to finish. Best start to a Saturday ☕️', ['sunrise', 'coffee']],
  ['Slowed right down for the blossom today 🌸 No regrets.', ['flowers', 'park']],
  ['First one back after a cold. Legs remembered how! Thanks for all the cheers 💛', ['park', 'coffee']],
  ['That view at the top was worth every single step.', ['hill', 'coffee']],
  ['Coffee stop halfway round is officially a tradition now.', ['coffee', 'river']],
  ['Moved with people in three different countries this morning and it still feels a bit magic.', ['sunrise', 'park']],
  ['Canal loop. The ducks were out in force 🦆', ['river', 'pastry']],
  ['New personal best! Did not think I had that in me today.', ['park', 'coffee']],
  ['Rainy start, sunny finish. Cinnamon bun absolutely earned 🥐', ['pastry', 'trail']],
  ['The woodland trail was so peaceful today. Just birds and footsteps.', ['trail', 'flowers']],
  ['Short one, but it counts! Slowly getting back into it.', ['coffee']],
  ['Sea air and a good playlist 🌊', ['sea', 'coffee']],
  ['Autumn leaves everywhere. Crunch, crunch, crunch 🍂', ['park', 'pastry']],
  ['Walked the long way round just to see this.', ['hill', 'sunrise']],
  ['Thank you to everyone who cheered me through the last kilometre. You lot are the best 🙌', ['river', 'coffee']],
  ['Easy pace, good chat, great coffee. That is the whole recipe.', ['coffee', 'park']],
  ['Coastal path at golden hour. Could have kept going all day.', ['sea', 'sunrise']],
  ['Little loop before work. Feeling like a new person.', ['sunrise', 'coffee']],
];
const SAMPLE_COMMENTS = ['So lovely! 😍', 'That latte art though ☕️', 'Well done, great pace!', 'Love this view 💛', 'So proud of you!', 'Saving this route for next week',
  'Coffee goals', 'You make it look easy!', 'Next time I am joining you!', 'What a morning!', 'Amazing effort 👏', 'Gorgeous photos', 'That bun looks incredible', 'Keep it up!',
  'This made my day', 'Beautiful 🌿', 'Inspired to get out now!', 'See you at the next one!'];
function seedSampleFeed(count, spreadMs = 0) {
  const rnd = a => a[Math.floor(Math.random() * a.length)];
  const people = Object.values(db.users).filter(u => u.sample);
  if (!people.length || !Object.keys(SAMPLE_PHOTOS).length) return 0;
  let made = 0;
  for (let tries = 0; made < count && tries < count * 8; tries++) {
    const u = rnd(people);
    const options = historyFor(u).filter(x => !x.inProgress && (x.route || []).length > 5 && !db.posts.some(p => p.userId === u.id && p.jid === x.id));
    const group = options.filter(x => x.kind === 'event' && x.eventId && (x.people || 0) > 1 && !db.posts.some(p => p.jid === x.id)); // one post per group event
    const j = (Math.random() < .75 && group.length ? rnd(group) : null) || (Math.random() < .5 ? rnd(options) : null) || group[0];
    if (!j) continue;
    const at = new Date(Date.now() - Math.random() * spreadMs);
    const [caption, themes] = rnd(SAMPLE_CAPTIONS);
    const pics = [...themes, ...(Math.random() < .5 ? [rnd(['park', 'river', 'hill', 'flowers', 'trail'])] : [])].slice(0, 1 + Math.floor(Math.random() * 3) + (themes.length > 1 ? 1 : 0));
    for (const [i, t] of pics.entries()) {
      const url = rnd(SAMPLE_PHOTOS[t] || SAMPLE_PHOTOS.park || []); if (!url) continue;
      db.photos.push({ id: id(), ext: url, file: null, userId: u.id, eventId: j.eventId || null, journey: j.eventId ? null : jKey(u.id, j.id),
        at: new Date(at.getTime() - (pics.length - i) * 6e5).toISOString(), caption: '', sample: true });
    }
    const fans = people.filter(x => x.id !== u.id).sort(() => Math.random() - .5);
    const nComments = Math.floor(Math.random() * 4);
    db.posts.push({ id: id(), userId: u.id, jid: j.id, caption, at: at.toISOString(), sample: true,
      kudos: fans.slice(0, 3 + Math.floor(Math.random() * 22)).map(x => x.id),
      comments: fans.slice(0, nComments).map((x, i) => ({ id: id(), userId: x.id, text: rnd(SAMPLE_COMMENTS), at: new Date(at.getTime() + (i + 1) * (5 + Math.random() * 40) * 6e4).toISOString(),
        hearts: fans.slice(5, 5 + Math.floor(Math.random() * 6)).map(y => y.id) })) });
    made++;
  }
  if (made) save();
  return made;
}
// sample recommended routes: some sample members recommend the journeys they posted (labelled, removable)
const SAMPLE_PICKS = [
  ['Sunrise loop', 'Best before 7am when it is quiet. Lovely light on the way back.'],
  ['Coffee stop circuit', 'There is a great little coffee place about halfway round.'],
  ['The scenic way round', 'A bit longer than it needs to be, but worth it for the views.'],
  ['Easy Sunday loop', 'Flat and gentle. Good if you are just getting started.'],
  ['Back streets and gardens', 'Avoids the busy roads almost the whole way.'],
  ['After-work leg stretcher', 'Well lit, plenty of people about in the evenings.'],
  ['Long way home', 'My go-to when I want to clear my head.'],
  ['Hill and home', 'One proper climb in the middle, then downhill all the way back.'],
];
function seedSamplePicks() {
  let made = 0, have = db.picks.filter(p => p.sample).length;
  for (const post of db.posts.filter(p => p.sample && p.streets)) { // only once the route follows real streets
    if (have + made >= 24) break;
    const u = db.users[post.userId]; if (!u) continue;
    const j = findJourney(u, post.jid); if (!j || db.picks.some(p => p.userId === u.id && p.jid === j.id)) continue;
    const line = trimEnds(j.route || []); const distanceM = Math.round(routeLen(line));
    if (line.length < 5 || distanceM < 800) continue;
    const step = Math.max(1, Math.ceil(line.length / 400));
    const [title, note] = SAMPLE_PICKS[(have + made) % SAMPLE_PICKS.length];
    db.picks.push({ id: id(), userId: u.id, jid: j.id, title, note, activity: j.activity, line: line.filter((_, i) => i % step === 0), distanceM, at: post.at, sample: true });
    made++;
  }
  if (made) save();
  return made;
}
// sample partner offers from made-up businesses, so people can see how partner rewards work (clearly labelled, never redeemable)
// photos of food and drink from Wikimedia Commons (no shop names in them, since these businesses are made up)
const WM = 'https://thumb.wikimedia.org/wikipedia/commons/thumb/';
const SAMPLE_FOOD = {
  acai: WM + 'a/a8/Acai_bowl_%2842113818935%29.jpg/960px-Acai_bowl_%2842113818935%29.jpg',
  acai2: WM + 'e/e1/Acai_bowl_-_A%C3%A7a%C3%AD_na_tigela.jpg/960px-Acai_bowl_-_A%C3%A7a%C3%AD_na_tigela.jpg',
  salad: WM + '4/47/Healthy_salad_bowl_%2842231145040%29.jpg/960px-Healthy_salad_bowl_%2842231145040%29.jpg',
  salad2: WM + '6/64/Healthy_quinoa_salad_with_dried_fruit.jpg/960px-Healthy_quinoa_salad_with_dried_fruit.jpg',
  smoothie: WM + '3/37/Smoothie_bowlin_%28Unsplash%29.jpg/960px-Smoothie_bowlin_%28Unsplash%29.jpg',
  juice: WM + '8/8c/Glass_of_Fresh_Orange_Juice.jpg/960px-Glass_of_Fresh_Orange_Juice.jpg',
  bread: WM + '9/9f/Sourdough_Loaf_%28217346645%29.jpeg/960px-Sourdough_Loaf_%28217346645%29.jpeg',
  toast: WM + 'f/f2/Beans_on_sourdough_toast.jpg/960px-Beans_on_sourdough_toast.jpg',
  latte: WM + '4/49/A_person_holds_a_cup_of_cappuccino_featuring_intricate_latte_art%2C_sitting_at_a_caf%C3%A9_table.jpg/960px-A_person_holds_a_cup_of_cappuccino_featuring_intricate_latte_art%2C_sitting_at_a_caf%C3%A9_table.jpg',
};
// [name, kind, offer, lat, lon, photo, area]
const SAMPLE_PARTNERS = [
  ['Bean There Coffee', 'coffee', '10% off any coffee', 51.5245, -0.1505, 'coffee:0', 'Marylebone'],
  ['The Daily Grind', 'coffee', 'Free extra shot in any drink', 51.5142, -0.1437, 'latte', 'Soho'],
  ['Green Bowl Salad Bar', 'salad', 'Free topping on any salad bowl', 51.5065, -0.1145, 'salad', 'South Bank'],
  ['Açaí Wave', 'acai', '£1 off any açaí bowl', 51.503, -0.152, 'acai', 'Hyde Park Corner'],
  ['Rise & Knead Bakery', 'bakery', 'Free pastry with any hot drink', 51.539, -0.042, 'bread', 'Victoria Park'],
  ['Squeeze Juice Co.', 'juice', '20% off fresh juices', 51.5305, -0.1235, 'juice', "King's Cross"],
  ['Blend Smoothie Bar', 'acai', 'Free chia or granola topping', 51.5125, -0.1225, 'smoothie', 'Covent Garden'],
  ['Sunday Toast', 'bakery', '10% off brunch', 51.5255, -0.0790, 'toast', 'Shoreditch'],
  ['Quinoa & Co', 'salad', 'Free drink with any bowl', 51.4995, -0.1335, 'salad2', 'Westminster'],
  ['Camden Pour', 'coffee', 'Buy 1 coffee, get your next half price', 51.5395, -0.1430, 'coffee:2', 'Camden'],
  ['Northern Pour', 'coffee', 'Free extra shot', 53.4815, -2.237, 'coffee:3', 'Manchester'],
  ['Pressed Manchester', 'juice', '15% off any juice', 53.4835, -2.2405, 'juice', 'Manchester'],
  ['Meadow Brew', 'coffee', '10% off your order', 55.942, -3.189, 'coffee:4', 'Edinburgh'],
  ['Crumb & Co', 'bakery', 'Free pastry with any coffee', 55.951, -3.192, 'bread', 'Edinburgh'],
  ['Uptown Grind', 'coffee', '$1 off any latte', 40.7745, -73.9715, 'coffee:5', 'New York'],
  ['Acai Brooklyn', 'acai', '$2 off any bowl', 40.7586, -73.9850, 'acai2', 'New York'],
  ['Harbour Bowls', 'acai', 'Free granola top-up', -33.859, 151.212, 'smoothie', 'Sydney'],
  ['Circular Quay Coffee', 'coffee', 'Free cookie with any coffee', -33.861, 151.2105, 'coffee:6', 'Sydney'],
];
const sampleFoodPhoto = k => { const [t, n] = String(k).split(':'); return n !== undefined ? (SAMPLE_PHOTOS[t] || [])[Number(n)] || (SAMPLE_PHOTOS[t] || [])[0] || '' : SAMPLE_FOOD[t] || ''; };
function seedSamplePartners() {
  if (!db.sampleMode) return 0;
  if ((db.samplePartnersV || 0) < 2) { for (const pt of Object.values(db.partners)) if (pt.sample) delete db.partners[pt.id]; db.samplePartnersV = 2; } // bigger, better-looking set
  if (Object.values(db.partners).some(p => p.sample)) return 0;
  for (const [name, kind, offer, lat, lon, ph, area] of SAMPLE_PARTNERS) {
    const pid = id();
    db.partners[pid] = { id: pid, name, kind, offer, terms: 'Sample offer from a made-up business, to show how partner rewards work.', photo: sampleFoodPhoto(ph),
      place: { lat, lon, address: area }, active: true, sample: true, createdAt: new Date().toISOString(), stats: {} };
  }
  save();
  return SAMPLE_PARTNERS.length;
}
// extra sample recommended routes: loops from popular spots, recommended by sample members, with photos (labelled Sample)
const SAMPLE_PICK_SPOTS = [
  ['Oxford Circus, London', 51.515, -0.141], ['Westminster, London', 51.5007, -0.1246], ["King's Cross, London", 51.5308, -0.1238], ['South Bank, London', 51.5055, -0.116],
  ['Hyde Park Corner, London', 51.5027, -0.1527], ['Camden, London', 51.539, -0.1426], ['Greenwich, London', 51.4826, -0.0077], ['Clapham Common, London', 51.4618, -0.1384],
  ['Hampstead Heath, London', 51.5608, -0.1636], ['Shoreditch, London', 51.5265, -0.0786], ['Manchester', 53.4808, -2.2426], ['Edinburgh', 55.9533, -3.1883],
  ['Leeds', 53.7997, -1.5492], ['Bristol', 51.4545, -2.5879], ['New York', 40.758, -73.9855], ['Sydney', -33.8688, 151.2093],
];
const SAMPLE_PICK_TEXT = [
  ['My favourite morning loop', 'Quiet first thing, and the light on the way back is lovely.'], ['Coffee and a wander', 'Grab a takeaway at the start and just enjoy it.'],
  ['The scenic way round', 'Longer than it needs to be, but worth it for the views.'], ['Easy Sunday stroll', 'Flat and gentle. Perfect if you are just getting started.'],
  ['Best 5K in the area', 'Wide paths, hardly any crossings. Great for a steady run.'], ['Lunch-break leg stretch', 'Back in under an hour, feeling brand new.'],
  ['Green escape', 'You forget you are in the city for most of it.'], ['Sights on the way', 'Takes in all the famous bits without the crowds if you go early.'],
  ['After-work unwind', 'Well lit and plenty of people about in the evenings.'], ['Run club favourite', 'We do this every Thursday. Nice mix of flat and one small hill.'],
];
let seedingPicks = false;
async function seedMoreSamplePicks() {
  if (!db.sampleMode || seedingPicks || (db.samplePicksV || 0) >= 2) return 0;
  const people = Object.values(db.users).filter(u => u.sample);
  if (people.length < 4) return 0;
  seedingPicks = true;
  const rnd = a => a[Math.floor(Math.random() * a.length)];
  let made = 0;
  try {
    for (const [label, lat, lon] of SAMPLE_PICK_SPOTS) {
      for (const [cat, activity, band] of [['nature', 'walk', '3-6'], ['landmarks', Math.random() < .5 ? 'run' : 'walk', '3-6']]) {
        let opt;
        try { opt = rnd((await planCategory([lat, lon], activity, cat, band, 0)).options); } catch { continue; }
        if (!opt?.line?.length) continue;
        const u = rnd(people), [title, note] = SAMPLE_PICK_TEXT[(made + Math.floor(Math.random() * 3)) % SAMPLE_PICK_TEXT.length];
        const step = Math.max(1, Math.ceil(opt.line.length / 400));
        const pk = { id: id(), userId: u.id, jid: null, title, note, activity, line: opt.line.filter((_, i) => i % step === 0), distanceM: opt.distanceM,
          at: new Date(Date.now() - Math.random() * 20 * 864e5).toISOString(), sample: true };
        db.picks.push(pk);
        // photos: the places it passes, plus a couple of "on the way" shots from other sample members
        const pics = [...opt.stops.filter(x => x.img).map(x => x.img).slice(0, 3), rnd(SAMPLE_PHOTOS[cat === 'nature' ? 'park' : 'coffee'] || []), rnd(SAMPLE_PHOTOS[cat === 'nature' ? 'trail' : 'sunrise'] || [])].filter(Boolean);
        pics.forEach((url, i) => db.photos.push({ id: id(), ext: url, file: null, userId: i < 2 ? u.id : rnd(people).id, eventId: null, journey: 'pick|' + pk.id,
          at: new Date(Date.parse(pk.at) + i * 6e5).toISOString(), caption: '', sample: true }));
        // a few people "followed" it
        for (let k = 0; k < Math.floor(Math.random() * 6); k++) db.history.push({ id: id(), userId: rnd(people).id, title, activity, distanceKm: Math.round(opt.distanceM / 10) / 100, plannedKm: Math.round(opt.distanceM / 10) / 100,
          timeMs: Math.round(opt.distanceM / (activity === 'run' ? 2.8 : 1.35) * 1000), completed: true, startedAt: new Date(Date.parse(pk.at) + (k + 1) * 864e5).toISOString(), route: [], pickId: pk.id, sample: true });
        made++;
      }
    }
    db.samplePicksV = 2;
    save();
  } finally { seedingPicks = false; }
  return made;
}
// sample in-person meetups at well-known public places (labelled Sample, removed with the rest of the sample data)
const SAMPLE_SPOTS = [ // [place, lat, lon, UTC offset in hours (rough, for sensible local times)]
  ["Speakers' Corner, Hyde Park, London", 51.5126, -0.1595, 0], ["Boating Lake, Regent's Park, London", 51.5262, -0.1527, 0],
  ['Southbank Centre, London', 51.5058, -0.1166, 0], ['Pavilion Café, Victoria Park, London', 51.5368, -0.0391, 0],
  ['Piccadilly Gardens, Manchester', 53.481, -2.2366, 0], ['Roundhay Park Mansion, Leeds', 53.8379, -1.4986, 0],
  ['Middle Meadow Walk, Edinburgh', 55.9406, -3.1913, 0], ["Fusiliers' Arch, St Stephen's Green, Dublin", 53.3394, -6.261, 0],
  ['Bethesda Fountain, Central Park, New York', 40.774, -73.9708, -5], ['Opera House forecourt, Sydney', -33.8572, 151.2151, 11],
];
const SAMPLE_MEETS = [
  ['walk', 'Saturday morning social walk', 'Easy pace, lots of chatting. We usually grab a coffee at the end. Everyone welcome!', 'relaxed', 5],
  ['run', 'Beginner-friendly 5K', "No one gets left behind. We'll do walk breaks if anyone needs them.", 'relaxed', 5],
  ['run', 'Steady 8K before work', 'Conversational pace, about 6 min/km. Back in time for 8:30.', 'steady', 8],
  ['walk', 'Lunchtime leg stretch', 'Quick loop, back within the hour.', 'steady', 4],
  ['run', 'Tempo Tuesday', 'Warm-up, 4K at tempo, cool-down. Fairly quick.', 'fast', 7],
  ['walk', 'Sunset stroll', 'Gentle walk to catch the sunset. Bring a camera!', 'relaxed', 4],
  ['walk', 'New to the area? Walk and talk', 'Meet a few friendly faces and learn the best routes round here.', 'relaxed', 6],
  ['run', 'Sunday long run', 'Easy pace, longer distance. Water stop halfway.', 'steady', 14],
];
const SAMPLE_MCOMMENTS = ["I'll be there! First time, how will I find you?", "Look for the orange cap, I'll be by the entrance 👋", 'Is it OK to bring my dog?', 'Running 5 min late, start without me and I will catch up!', 'Loved last week, see you all there', 'What pace roughly?'];
let seedingMeetups = false;
async function seedSampleMeetups() {
  if (!db.sampleMode || seedingMeetups) return 0;
  seedingMeetups = true;
  try { return await seedSampleMeetupsNow(); } finally { seedingMeetups = false; }
}
async function seedSampleMeetupsNow() {
  // every meetup follows an app-made loop now: replace older sample meetups that don't
  for (const m of Object.values(db.meetups)) if (m.sample && !m.route) delete db.meetups[m.id];
  const people = Object.values(db.users).filter(u => u.sample);
  if (people.length < 4) return 0;
  const rnd = a => a[Math.floor(Math.random() * a.length)];
  let made = 0;
  for (const [place, lat, lon, tz] of SAMPLE_SPOTS) {
    const upcoming = Object.values(db.meetups).filter(m => m.sample && m.place.name === place && meetupStatus(m) === 'upcoming').length;
    for (let k = upcoming; k < 2; k++) {
      const [activity, title, description, pace, km] = rnd(SAMPLE_MEETS);
      const band = activity === 'walk' ? (km <= 4 ? '1-3' : '3-6') : (km <= 8 ? '3-6' : '6-15');
      let opt = null;
      try { opt = rnd((await planCategory([lat, lon], activity, 'landmarks', band, 0)).options); } catch { /* planner busy: try next time */ }
      if (!opt) continue;
      const day = new Date(); day.setUTCHours(0, 0, 0, 0);
      const local = rnd([7, 8, 9, 12, 18, 19]);
      const at = new Date(day.getTime() + (1 + Math.floor(Math.random() * 6)) * 864e5 + (local - tz) * 3600e3 + rnd([0, 30]) * 60e3);
      const host = rnd(people), crew = people.filter(u => u.id !== host.id).sort(() => Math.random() - .5);
      const going = [host.id, ...crew.slice(0, 1 + Math.floor(Math.random() * 6)).map(u => u.id)];
      const step = Math.max(1, Math.ceil(opt.line.length / 500));
      const m = { id: id(), hostUserId: host.id, title, activity, at: at.toISOString(), place: { name: place, lat, lon },
        route: { title: opt.title, distanceM: opt.distanceM, line: opt.line.filter((_, i) => i % step === 0 || i === opt.line.length - 1),
          stops: opt.stops.map(({ name, lat: a, lon: o, img }) => ({ name, lat: a, lon: o, img })), steps: opt.steps },
        distanceKm: Math.round(opt.distanceM / 100) / 10, pace, maxPeople: rnd([8, 10, 12, 15]),
        description, going, invited: [], removed: [], comments: [], createdAt: new Date().toISOString(), sample: true };
      const nC = Math.floor(Math.random() * 3);
      for (let i = 0; i < nC; i++) m.comments.push({ id: id(), userId: rnd(going), text: SAMPLE_MCOMMENTS[(i * 2 + made) % SAMPLE_MCOMMENTS.length], at: new Date(Date.now() - (nC - i) * 3600e3).toISOString() });
      db.meetups[m.id] = m; made++;
    }
  }
  // tidy away old sample meetups
  for (const m of Object.values(db.meetups)) if (m.sample && Date.now() - Date.parse(m.at) > 7 * 864e5) delete db.meetups[m.id];
  if (made) save();
  return made;
}
setInterval(() => seedSampleMeetups(), 60 * 60e3);
// fill the feed once, then a new sample post every so often while sample mode is on
// sample routes on real streets: the routes people see on feed posts follow actual streets and paths
const routeLen = pts => { let m = 0; for (let i = 1; i < pts.length; i++) m += haversineM(pts[i - 1], pts[i]); return m; };
function cutTo(pts, metres) { // the first `metres` of a route
  let m = 0; const out = [pts[0]];
  for (let i = 1; i < pts.length; i++) { m += haversineM(pts[i - 1], pts[i]); out.push(pts[i]); if (m >= metres) break; }
  return out;
}
let streetsBusy = false;
async function streetSamplePosts() {
  if (streetsBusy) return; streetsBusy = true;
  let done = 0;
  try {
    for (const post of db.posts.filter(p => p.sample && !p.streets)) {
      const u = db.users[post.userId]; if (!u) continue;
      const evId = post.jid.startsWith('e-') ? post.jid.slice(2) : null;
      const e = evId && db.events[evId], part = e && Object.values(e.participants).find(x => x.userId === u.id);
      const h = post.jid.startsWith('x-') ? db.history.find(x => 'x-' + x.id === post.jid) : null;
      const res = post.jid.startsWith('r-') ? db.results.find(x => 'r-' + x.id === post.jid) : null;
      const base = part ? (part._route || part.route) : (h || res)?.route;
      if (!base || base.length < 6) { post.streets = true; continue; }
      const wanted = (part ? part.distanceKm : (h || res).distanceKm) * 1000;
      const loopy = haversineM(base[0], base[base.length - 1]) < 150;
      const way = [0, .2, .4, .6, .8].map(t => base[Math.floor(t * (base.length - 1))]).concat([loopy ? base[0] : base[base.length - 1]]);
      try {
        const rt = await explore.route(way);
        if (!rt?.line?.length) throw new Error('no line');
        let line = rt.line.length > 1 ? rt.line : base;
        if (routeLen(line) > wanted * 1.05) line = cutTo(line, wanted);
        if (part) { part._route = rt.line; part.route = line; for (const r2 of db.results) if (r2.userId === u.id && r2.eventId === e.id) r2.route = line; }
        else (h || res).route = line;
        post.streets = true; done++;
      } catch { /* try again next time */ }
      await new Promise(r => setTimeout(r, 400)); // gentle on the free route planners
    }
  } finally { streetsBusy = false; if (done) { save(); console.log('Sample routes put on real streets:', done); } }
}
setInterval(() => { if (db.sampleMode) streetSamplePosts().then(() => seedSamplePicks()); }, 10 * 60e3);
setTimeout(() => {
  if (!db.sampleMode) return;
  if (!db.sampleRoutesV2) { console.log('Sample routes redrawn:', sampleKit.regenRoutes()); db.sampleRoutesV2 = true; save(); }
  if (!db.sampleFeedV2) { db.posts = db.posts.filter(p => !p.sample); db.photos = db.photos.filter(p => !p.sample); db.sampleFeedV2 = true; }
  if (!db.posts.some(p => p.sample)) console.log('Sample feed posts added:', seedSampleFeed(36, 72 * 3600e3));
  streetSamplePosts().then(() => { const n = seedSamplePicks(); if (n) console.log('Sample recommended routes added:', n); });
  seedSampleMeetups().then(n => { if (n) console.log('Sample meetups added:', n); });
  { const n = seedSamplePartners(); if (n) console.log('Sample partner offers added:', n); }
  setTimeout(() => seedMoreSamplePicks().then(n => { if (n) console.log('More sample recommended routes added:', n); }), 60e3); // after the busy start-up
}, 4000);
setInterval(() => { if (db.sampleMode && Math.random() < .6) seedSampleFeed(1); }, 25 * 60e3);

// ---------- API ----------
async function api(req, res, parts) {
  const [, , eventId, action] = parts; // ['', 'api', ...]
  const method = req.method;

  if (parts[1] === 'events' || parts[1] === undefined) { /* fallthrough */ }

  // GET /api/events
  if (!eventId && method === 'GET') {
    const viewer = currentUser(req);
    const list = Object.values(db.events)
      .filter(e => !e.squadId || inSquad(e.squadId, viewer)) // squad-only events: members only
      .map(summary)
      .filter(e => e.status !== 'ended' || Date.now() - Date.parse(e.startsAt) < 3 * 24 * 3600e3)
      .sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt));
    return send(res, 200, list);
  }

  // POST /api/events  (create; host auto-joins)
  if (!eventId && method === 'POST') {
    const user = currentUser(req);
    if (!user) return send(res, 401, { error: 'Please sign in to host an event.' });
    const b = await readBody(req, 600e3); // may carry a planned route from Explore
    if (b.quick) {
      // "Track a walk or run": no scheduling, no target. It works out walk or run from your speed.
      const live = Object.values(db.events).find(x => x.open && x.hostUserId === user.id && eventStatus(x) !== 'ended');
      if (live && !Object.values(live.participants).some(p => p.userId === user.id && (p.endedAt || p.finishedAt))) return send(res, 200, { event: publicEvent(live), resumed: true });
      const act = b.activity === 'run' ? 'run' : 'walk';
      const now = new Date();
      const e = { id: id(), title: autoTitle(act, Number(b.hour)), activity: act, level: act === 'run' ? 'intermediate' : 'normal', distanceKm: OPEN_KM, open: true,
        description: '', hostName: user.name, hostUserId: user.id, plannedRoute: null, maxPeople: 1, official: false, prize: '',
        startsAt: now.toISOString(), createdAt: now.toISOString(), localHour: Number.isFinite(Number(b.hour)) ? Number(b.hour) : null, participants: {}, cheers: [] };
      const host = newParticipant(user, true);
      host.startedAt = now.toISOString(); host.status = 'active'; host.lastUpdate = host.startedAt;
      e.participants[host.id] = host;
      db.events[e.id] = e;
      save();
      return send(res, 201, { event: publicEvent(e) });
    }
    const title = str(b.title, 80);
    const hostName = user.name;
    const distanceKm = Number(b.distanceKm);
    const startsAt = new Date(b.startsAt);
    const activity = b.activity === 'run' ? 'run' : b.activity === 'walk' ? 'walk' : null;
    if (!activity) return send(res, 400, { error: 'Choose walk or run.' });
    // official PaceMates events (open to everyone, with prizes) can only be created by admin accounts
    const official = !!b.official && isAdmin(user);
    const level = LEVELS[activity].includes(b.level) ? b.level : null;
    if (!level && !official) return send(res, 400, { error: `Choose how fast this ${activity} will be.` });
    if (!title) return send(res, 400, { error: 'Give your event a name.' });
    if (!(distanceKm >= 0.5 && distanceKm <= 100)) return send(res, 400, { error: 'Distance must be between 0.5 and 100 km.' });
    if (isNaN(startsAt) || startsAt.getTime() < Date.now() - 5 * 60e3) return send(res, 400, { error: 'Pick a start time in the future.' });
    // group size, counting the host: 2, 3 or 4 people (official events are open to everyone)
    const squad = b.squadId ? db.squads[b.squadId] : null;
    if (b.squadId && (!squad || !squad.members.includes(user.id))) return send(res, 403, { error: 'Only squad members can plan a squad walk or run.' });
    const maxPeople = official ? OFFICIAL_CAP : squad ? ([2, 4, 6, 8, 10, 15, 20, 30].includes(Number(b.maxPeople)) ? Number(b.maxPeople) : 10)
      : [1, 2, 3, 4].includes(Number(b.maxPeople)) ? Number(b.maxPeople) : 4; // 1 = solo: just the host, friends can watch

    const e = {
      id: id(), title, activity, level, distanceKm: Math.round(distanceKm * 100) / 100,
      description: str(b.description, 500), hostName: official ? 'PaceMates' : hostName, hostUserId: official ? null : user.id,
      plannedRoute: cleanPlannedRoute(b.route), maxPeople,
      official, prize: official ? (str(b.prize, 200) || DEFAULT_PRIZE) : '',
      startsAt: startsAt.toISOString(), createdAt: new Date().toISOString(),
      participants: {}, cheers: [],
      ...(squad ? { squadId: squad.id, squadName: squad.name } : {}), // only squad members can see and join it
    };
    if (!official) { const host = newParticipant(user, true); e.participants[host.id] = host; }
    db.events[e.id] = e;
    save();
    return send(res, 201, { event: publicEvent(e) });
  }

  const e = db.events[eventId];
  if (!e) return send(res, 404, { error: 'Event not found.' });
  // squad-only events: only members can see them (or anyone already taking part)
  if (e.squadId && !inSquad(e.squadId, currentUser(req)) && !myParticipant(e, currentUser(req)))
    return send(res, 403, { error: `This is a squad-only ${e.activity} for ${e.squadName || 'a squad'}.`, squadId: e.squadId });

  // GET /api/events/:id
  if (!action && method === 'GET') return send(res, 200, publicEvent(e));

  // GET /api/events/:id/stream  (Server-Sent Events)
  if (action === 'stream' && method === 'GET') {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache',
      Connection: 'keep-alive', 'X-Accel-Buffering': 'no',
    });
    res.write(`data: ${JSON.stringify({ type: 'snapshot', event: publicEvent(e) })}\n\n`);
    if (!streams.has(e.id)) streams.set(e.id, new Set());
    streams.get(e.id).add(res);
    req.on('close', () => streams.get(e.id)?.delete(res));
    return;
  }

  // GET/POST /api/events/:id/call — group voice call between people in this event.
  // Audio flows directly between phones (WebRTC); the server only passes the connection messages along.
  if (action === "call") {
    const cu = currentUser(req), part = cu && myParticipant(e, cu), spec = cu && !part && mySpectator(e, cu);
    const cp = part || (spec && (e.callApproved || []).includes(cu.id) ? spec : null);
    if (spec && !cp) {
      // a spectator who hasn't been let in yet: they can ask the host
      if (method === "GET") return send(res, 200, { me: null, members: callMembers(e.id), signals: [], approved: false, requested: (e.callRequests || []).includes(cu.id) });
      const rb = await readBody(req);
      if (rb.action !== "request") return send(res, 403, { error: "The host needs to let you into the call first." });
      if ((e.removed || []).includes(cu.id)) return send(res, 403, { error: "The host removed you from this event." });
      if (!(e.callRequests ||= []).includes(cu.id)) e.callRequests.push(cu.id);
      save();
      broadcast(e.id, { type: "callRequest", spectatorId: spec.id, userId: cu.id, name: spec.name });
      return send(res, 200, { requested: true });
    }
    if (!cp) return send(res, 403, { error: "Join this event to use the group call." });
    if (e.official) return send(res, 400, { error: "Group calls are for group walks and runs." });
    if (eventStatus(e) === "ended") return send(res, 400, { error: "This event is over." });
    const room = callRooms.get(e.id) || new Map(); callRooms.set(e.id, room);
    const boxKey = e.id + "|" + cp.id;
    if (method === "GET") {
      if (room.has(cp.id)) room.get(cp.id).seen = Date.now();
      const signals = callBox.get(boxKey) || []; callBox.delete(boxKey);
      return send(res, 200, { me: cp.id, members: callMembers(e.id), signals });
    }
    const cb = await readBody(req, 200e3);
    if (cb.action === "approve") { // the host lets a spectator into the call (or says no)
      if (!part?.isHost) return send(res, 403, { error: "Only the host can do that." });
      const sp = Object.values(e.spectators || {}).find(x => x.id === cb.spectatorId);
      if (!sp) return send(res, 404, { error: "They're not watching any more." });
      e.callRequests = (e.callRequests || []).filter(x => x !== sp.userId);
      if (cb.ok) { if (!(e.callApproved ||= []).includes(sp.userId)) e.callApproved.push(sp.userId); }
      save();
      broadcast(e.id, { type: "callApproval", spectatorId: sp.id, userId: sp.userId, ok: !!cb.ok });
      return send(res, 200, { ok: true });
    }
    if (cb.action === "join") {
      if (!room.has(cp.id) && room.size >= 8) return send(res, 400, { error: "This call is full (8 people)." });
      room.set(cp.id, { name: cp.name, seen: Date.now() });
      broadcast(e.id, { type: "call", members: callMembers(e.id) });
      return send(res, 200, { me: cp.id, members: callMembers(e.id) });
    }
    if (cb.action === "leave") {
      room.delete(cp.id); callBox.delete(boxKey);
      broadcast(e.id, { type: "call", members: callMembers(e.id) });
      return send(res, 200, { ok: true });
    }
    if (cb.action === "signal") {
      if (!room.has(cp.id) || !room.has(cb.to)) return send(res, 400, { error: "Not in the call." });
      const k = e.id + "|" + cb.to, list = callBox.get(k) || [];
      list.push({ from: cp.id, data: cb.data }); if (list.length > 300) list.splice(0, list.length - 300);
      callBox.set(k, list);
      return send(res, 200, { ok: true });
    }
    return send(res, 400, { error: "Unknown call action" });
  }

  // POST /api/events/:id/voice  — raw audio body; identity + recipient in headers
  if (action === 'voice' && method === 'POST') {
    const vp = myParticipant(e, currentUser(req)) || mySpectator(e, currentUser(req));
    if (!vp) return send(res, 403, { error: 'Join or watch this event to cheer.' });
    if (eventStatus(e) === 'ended') return send(res, 400, { error: 'This has finished, so cheers are closed.' });
    const vto = req.headers['x-to'];
    if (vto && vto !== 'all' && (e.participants[vto]?.finishedAt || e.participants[vto]?.endedAt)) return send(res, 400, { error: "They've already finished." });
    const type = String(req.headers['content-type'] || '').split(';')[0].trim();
    const ext = AUDIO_TYPES[type];
    if (!ext) return send(res, 415, { error: 'Unsupported audio format.' });
    if (vp.lastCheer && Date.now() - vp.lastCheer < 2000) return send(res, 429, { error: 'Slow down a little!' });
    let audio;
    try { audio = await readRaw(req, MAX_VOICE_BYTES); } catch { return send(res, 413, { error: 'Voice cheer too long (max ~20 seconds).' }); }
    if (audio.length < 200) return send(res, 400, { error: 'That recording was empty.' });
    vp.lastCheer = Date.now();
    const file = `${id()}${id()}.${ext}`;
    await fs.promises.mkdir(VOICE_DIR, { recursive: true });
    await fs.promises.writeFile(path.join(VOICE_DIR, file), audio);
    const toH = req.headers['x-to'];
    const to = toH === 'all' || !e.participants[toH] ? 'all' : toH;
    const duration = Math.min(30, Math.max(0, Number(req.headers['x-duration']) || 0));
    const cheer = { id: id(), from: vp.id, fromName: vp.name, to, message: '🎙️ Voice cheer',
      audio: `/api/voice/${file}`, duration: Math.round(duration * 10) / 10, at: new Date().toISOString() };
    e.cheers.push(cheer);
    if (e.cheers.length > 300) e.cheers.splice(0, e.cheers.length - 300);
    save();
    broadcast(e.id, { type: 'cheer', cheer });
    return send(res, 201, cheer);
  }

  if (method !== 'POST') return send(res, 405, { error: 'Method not allowed' });
  const b = await readBody(req);
  const user = currentUser(req);
  if (!user) return send(res, 401, { error: 'Please sign in first.' });

  // POST /api/events/:id/watch  — follow along as a spectator: cheer, and ask to join the call
  if (action === 'watch') {
    if ((e.removed || []).includes(user.id)) return send(res, 403, { error: 'The host removed you from this event.' });
    if (eventStatus(e) === 'ended') return send(res, 400, { error: 'This event has finished.' });
    if (myParticipant(e, user)) return send(res, 400, { error: "You're already taking part." });
    const have = mySpectator(e, user);
    if (have) return send(res, 200, have);
    const sp = { id: id(), userId: user.id, name: user.name, location: user.location, joinedAt: new Date().toISOString() };
    (e.spectators ||= {})[sp.id] = sp;
    save();
    broadcast(e.id, { type: 'spectator', spectator: { ...sp, callOk: false } });
    return send(res, 201, sp);
  }
  if (action === 'unwatch') {
    const sp = mySpectator(e, user);
    if (sp) { delete e.spectators[sp.id]; e.callRequests = (e.callRequests || []).filter(x => x !== user.id); e.callApproved = (e.callApproved || []).filter(x => x !== user.id); save(); broadcast(e.id, { type: 'spectatorLeft', id: sp.id, userId: user.id, name: sp.name }); }
    return send(res, 200, { ok: true });
  }
  // a spectator's cheer
  if (action === 'cheer' && !myParticipant(e, user) && mySpectator(e, user)) {
    const sp = mySpectator(e, user);
    if (eventStatus(e) === 'ended') return send(res, 400, { error: 'This has finished, so cheers are closed.' });
    if (b.to !== 'all' && (e.participants[b.to]?.finishedAt || e.participants[b.to]?.endedAt)) return send(res, 400, { error: "They've already finished." });
    const message = str(b.message, 100);
    if (!message) return send(res, 400, { error: 'Empty cheer.' });
    if (sp.lastCheer && Date.now() - sp.lastCheer < 2000) return send(res, 429, { error: 'Slow down a little!' });
    sp.lastCheer = Date.now();
    const cheer = { id: id(), from: sp.id, fromName: sp.name, spectator: true, to: b.to === 'all' || !e.participants[b.to] ? 'all' : b.to, message, at: new Date().toISOString() };
    e.cheers.push(cheer);
    if (e.cheers.length > 300) e.cheers.splice(0, e.cheers.length - 300);
    save();
    broadcast(e.id, { type: 'cheer', cheer });
    return send(res, 201, cheer);
  }

  // POST /api/events/:id/join  (uses the signed-in account's name and location)
  if (action === 'join') {
    const existing = myParticipant(e, user);
    if (existing) return send(res, 200, publicParticipant(existing));
    if (e.squadId && !inSquad(e.squadId, user)) return send(res, 403, { error: `This is a squad-only ${e.activity} for ${e.squadName || 'a squad'}. Join the squad to take part.` });
    if (eventStatus(e) === 'ended') return send(res, 400, { error: 'This event has finished.' });
    if ((e.removed || []).includes(user.id)) return send(res, 403, { error: 'The host removed you from this event.' });
    if (!canJoin(e)) return send(res, 400, { error: 'This event has already started, so joining is closed.' });
    const cap = e.maxPeople || 4;
    if (Object.keys(e.participants).length >= cap) return send(res, 400, { error: e.official ? 'This event is full.' : cap === 1 ? `This is a solo ${e.activity}, but you can watch and cheer.` : `This ${e.activity} is full (${cap} people max).` });
    const p = newParticipant(user, false);
    e.participants[p.id] = p;
    const was = mySpectator(e, user); // watching → taking part
    if (was) { delete e.spectators[was.id]; broadcast(e.id, { type: 'spectatorLeft', id: was.id, userId: user.id, name: was.name }); }
    save();
    broadcast(e.id, { type: 'participant', participant: publicParticipant(p) });
    return send(res, 201, publicParticipant(p));
  }

  const p = myParticipant(e, user);
  if (!p) return send(res, 403, { error: 'Join this event first.' });

  // POST /api/events/:id/remove  — the host removes someone who hasn't set off yet
  if (action === 'remove') {
    if (!p.isHost || e.official) return send(res, 403, { error: 'Only the host can remove people.' });
    const watcher = (e.spectators || {})[b.participantId];
    if (watcher) {
      delete e.spectators[watcher.id];
      (e.removed ||= []).push(watcher.userId);
      e.callApproved = (e.callApproved || []).filter(x => x !== watcher.userId); e.callRequests = (e.callRequests || []).filter(x => x !== watcher.userId);
      callRooms.get(e.id)?.delete(watcher.id);
      save();
      broadcast(e.id, { type: 'spectatorLeft', id: watcher.id, userId: watcher.userId, name: watcher.name, removed: true });
      broadcast(e.id, { type: 'call', members: callMembers(e.id) });
      return send(res, 200, { ok: true });
    }
    const target = e.participants[b.participantId];
    if (!target) return send(res, 404, { error: 'They are not in this event any more.' });
    if (target.id === p.id) return send(res, 400, { error: "You can't remove yourself. Leave the event instead." });
    if (target.startedAt) return send(res, 400, { error: `${target.name} has already set off, so they can't be removed.` });
    if (eventStatus(e) === 'ended') return send(res, 400, { error: 'This event has finished.' });
    delete e.participants[target.id];
    (e.removed ||= []).push(target.userId);
    save();
    broadcast(e.id, { type: 'left', participantId: target.id, name: target.name, removed: true });
    return send(res, 200, { ok: true });
  }

  // POST /api/events/:id/leave  — remove yourself from the event
  if (action === 'leave') {
    // pulling out in the last 30 minutes (or after the start without setting off) is a late cancellation
    if (!p.startedAt && !e.official && Date.now() > Date.parse(e.startsAt) - 30 * 60e3) relApply(db.users[p.userId], 'lateCancel');
    // a walk you started but didn't finish stays in your Journeys even after leaving
    if (p.startedAt && !p.finishedAt && p.distanceKm >= 0.05) {
      const end = Date.parse(p.endedAt || p.lastUpdate || new Date().toISOString());
      db.history.push({ id: id(), userId: p.userId, kind: "event", eventId: e.id, title: e.title, activity: e.activity,
        distanceKm: p.distanceKm, plannedKm: e.distanceKm, timeMs: Math.max(1000, end - Date.parse(p.startedAt)),
        completed: false, startedAt: p.startedAt, route: (p.route || []).slice() });
    }
    delete e.participants[p.id];
    if (p.isHost) {
      const next = Object.values(e.participants).sort((a, b2) => Date.parse(a.joinedAt) - Date.parse(b2.joinedAt))[0];
      if (!next) {
        // nobody left: the event goes away
        delete db.events[e.id];
        save();
        broadcast(e.id, { type: 'deleted' });
        return send(res, 200, { ok: true, deleted: true });
      }
      next.isHost = true;
      e.hostName = next.name; e.hostUserId = next.userId;
      broadcast(e.id, { type: 'participant', participant: publicParticipant(next) });
      broadcast(e.id, { type: 'host', hostName: next.name });
    }
    // re-number finishers so places stay correct
    Object.values(e.participants).filter(x => x.finishedAt)
      .sort((a, b2) => Date.parse(a.finishedAt) - Date.parse(b2.finishedAt))
      .forEach((x, i) => { if (x.finishRank !== i + 1) { x.finishRank = i + 1; broadcast(e.id, { type: 'participant', participant: publicParticipant(x) }); } });
    checkEventOver(e);
    save();
    broadcast(e.id, { type: 'left', participantId: p.id, name: p.name });
    return send(res, 200, { ok: true });
  }

  // POST /api/events/:id/stop  — end my walk/run now; others carry on, and I keep my distance + time
  if (action === 'stop') {
    if (!p.startedAt) return send(res, 400, { error: "You haven't started yet. Use Leave instead." });
    if (p.finishedAt || p.endedAt) return send(res, 200, publicParticipant(p));
    p.endedAt = new Date().toISOString();
    p.status = 'stopped';
    if (e.open && p.distanceKm >= 0.1) {
      db.results.push({ id: id(), userId: p.userId, eventId: e.id, activity: e.activity, distanceKm: p.distanceKm,
        timeMs: Date.parse(p.endedAt) - Date.parse(p.startedAt), finishedAt: p.endedAt, route: (p.route || []).slice(), open: true });
    }
    save();
    broadcast(e.id, { type: 'participant', participant: publicParticipant(p) });
    checkEventOver(e);
    return send(res, 200, publicParticipant(p));
  }

  // POST /api/events/:id/start
  if (action === 'start') {
    if (!canStart(e)) return send(res, 400, { error: eventStatus(e) === 'ended' ? 'This event has finished.' : 'This event has not started yet.' });
    if (p.endedAt) return send(res, 400, { error: "You've already ended your walk in this event." });
    if (!p.startedAt) { p.startedAt = new Date().toISOString(); p.status = 'active'; p.lastUpdate = p.startedAt; }
    save();
    broadcast(e.id, { type: 'participant', participant: publicParticipant(p) });
    return send(res, 200, publicParticipant(p));
  }

  // POST /api/events/:id/progress  { distanceKm, source }
  if (action === 'progress') {
    if (!p.startedAt) return send(res, 400, { error: 'Start first.' });
    if (p.endedAt) return send(res, 200, publicParticipant(p));
    if (p.finishedAt) return send(res, 200, publicParticipant(p));
    if (eventStatus(e) === 'ended') return send(res, 400, { error: 'This event has finished.' });
    // Distance must come from physically moving (GPS). The simulator only exists in dev mode.
    if (b.source !== 'gps' && !(DEV_TOOLS && b.source === 'sim')) return send(res, 400, { error: 'Distance can only come from GPS.' });
    const d = Number(b.distanceKm);
    if (!(d >= 0)) return send(res, 400, { error: 'Invalid distance.' });
    const now = Date.now();
    // Basic sanity check: distance can't grow faster than a sprinter (with slack for batching).
    const since = (now - Date.parse(p.lastUpdate || p.startedAt)) / 1000;
    const maxGain = (MAX_SPEED_MPS * since + 150) / 1000;
    const next = Math.min(Math.max(d, p.distanceKm), p.distanceKm + maxGain);
    p.distanceKm = Math.round(next * 1000) / 1000;
    p.lastUpdate = new Date(now).toISOString();
    p.source = b.source;
    // route points (the client never sends points near the person's start, for privacy)
    const pts = cleanPoints(b.points);
    if (pts.length) {
      p.route ||= [];
      p.route.push(...pts);
      if (p.route.length > MAX_ROUTE_POINTS) p.route.splice(0, p.route.length - MAX_ROUTE_POINTS);
      broadcast(e.id, { type: 'route', participantId: p.id, points: pts });
    }
    if (e.open && p.startedAt) {
      const secs = (now - Date.parse(p.startedAt)) / 1000;
      if (secs >= 90 && p.distanceKm >= 0.2) {
        const kmh = p.distanceKm / (secs / 3600);
        const act = kmh >= 7.5 ? 'run' : 'walk'; // faster than a brisk walk counts as a run
        if (act !== e.activity) {
          e.activity = act; e.level = act === 'run' ? 'intermediate' : 'normal';
          if (/^(Morning|Afternoon|Evening|Night) (walk|run)$/.test(e.title)) e.title = autoTitle(act, e.localHour);
          broadcast(e.id, { type: 'eventInfo', activity: e.activity, level: e.level, title: e.title });
        }
      }
    }
    if (p.distanceKm >= e.distanceKm) {
      p.distanceKm = e.distanceKm;
      p.finishedAt = p.lastUpdate;
      p.status = 'finished';
      p.finishRank = Object.values(e.participants).filter(x => x.finishedAt).length;
      // permanent record for the leaderboards (kept even if the person later leaves the event)
      db.results.push({ id: id(), userId: p.userId, eventId: e.id, activity: e.activity, distanceKm: e.distanceKm,
        timeMs: Date.parse(p.finishedAt) - Date.parse(p.startedAt), finishedAt: p.finishedAt,
        route: (p.route || []).slice() });   // the shared part of their route (start zone already removed)
    }
    save();
    broadcast(e.id, { type: 'participant', participant: publicParticipant(p) });
    checkEventOver(e);
    return send(res, 200, publicParticipant(p));
  }

  // POST /api/events/:id/cheer  { to (participantId|'all'), message }
  if (action === 'cheer') {
    if (eventStatus(e) === 'ended') return send(res, 400, { error: 'This has finished, so cheers are closed.' });
    if (b.to !== 'all' && (e.participants[b.to]?.finishedAt || e.participants[b.to]?.endedAt)) return send(res, 400, { error: "They've already finished." });
    const message = str(b.message, 100);
    if (!message) return send(res, 400, { error: 'Empty cheer.' });
    const to = b.to === 'all' || !e.participants[b.to] ? 'all' : b.to;
    // light rate limit: 1 cheer per 2 seconds per participant
    if (p.lastCheer && Date.now() - p.lastCheer < 2000) return send(res, 429, { error: 'Slow down a little!' });
    p.lastCheer = Date.now();
    const cheer = { id: id(), from: p.id, fromName: p.name, to, message, at: new Date().toISOString() };
    e.cheers.push(cheer);
    if (e.cheers.length > 300) e.cheers.splice(0, e.cheers.length - 300);
    save();
    broadcast(e.id, { type: 'cheer', cheer });
    return send(res, 201, cheer);
  }

  return send(res, 404, { error: 'Unknown action' });
}

function newParticipant(user, isHost) {
  return {
    id: id(), userId: user.id,
    name: user.name, location: user.location, isHost, joinedAt: new Date().toISOString(),
    status: 'joined', startedAt: null, finishedAt: null, lastUpdate: null, distanceKm: 0,
  };
}

// ---------- static files ----------
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css',
  '.svg': 'image/svg+xml', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png' };
function serveStatic(req, res, urlPath) {
  let file = path.normalize(path.join(PUBLIC_DIR, urlPath === '/' ? 'index.html' : urlPath));
  if (!file.startsWith(PUBLIC_DIR)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, buf) => {
    if (err) {
      // SPA fallback
      return fs.readFile(path.join(PUBLIC_DIR, 'index.html'), (e2, html) => {
        res.writeHead(e2 ? 404 : 200, { 'Content-Type': TYPES['.html'], 'Cache-Control': 'no-cache' });
        res.end(html ? html.toString().replace(/(src|href)="\/([a-z]+\.(?:js|css))"/g, `$1="/$2?v=${BUILD}"`) : html);
      });
    }
    // the page asks for its scripts and styles under this version's name, so a browser can never mix in old copies
    if (path.basename(file) === 'index.html') buf = Buffer.from(buf.toString().replace(/(src|href)="\/([a-z]+\.(?:js|css))"/g, `$1="/$2?v=${BUILD}"`));
    // always check for a newer copy (cheap: unchanged files answer 304), so updates show up straight away
    const etag = '"' + crypto.createHash('sha1').update(buf).digest('base64url') + '"';
    const headers = { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache', ETag: etag };
    if (req.headers['if-none-match'] === etag) { res.writeHead(304, headers); return res.end(); }
    res.writeHead(200, headers);
    res.end(buf);
  });
}

const seenVisit = new Map();
function visitLog(req, url, what) {
  const ua = String(req.headers['user-agent'] || '');
  const dev = /iPhone/.test(ua) ? 'iPhone' : /iPad/.test(ua) ? 'iPad' : /Android/.test(ua) ? 'Android' : /Macintosh/.test(ua) ? 'Mac' : /Windows/.test(ua) ? 'Windows' : 'other';
  const browser = /CriOS|Chrome/.test(ua) && !/Edg/.test(ua) ? 'Chrome' : /FxiOS|Firefox/.test(ua) ? 'Firefox' : /Edg/.test(ua) ? 'Edge' : /Safari/.test(ua) ? 'Safari' : 'other';
  const key = (req.headers['x-forwarded-for'] || '').split(',')[0] + '|' + what;
  const now = Date.now(); if (now - (seenVisit.get(key) || 0) < 20000) return; seenVisit.set(key, now);
  if (seenVisit.size > 2000) seenVisit.clear();
  console.log(`[visit] ${what} | ${dev} ${browser}`);
}
// standard browser protections on every response
const CSP = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline' https://cdnjs.cloudflare.com https://cdn.jsdelivr.net https://accounts.google.com",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com https://cdnjs.cloudflare.com https://cdn.jsdelivr.net https://accounts.google.com",
  "font-src 'self' https://fonts.gstatic.com data:",
  "img-src 'self' data: blob: https:",
  "connect-src 'self' https://tiles.openfreemap.org https://cdn.jsdelivr.net https://accounts.google.com",
  "worker-src 'self' blob:", "child-src blob:", "media-src 'self' blob:",
  "frame-src https://accounts.google.com", "frame-ancestors 'none'", "base-uri 'self'", "form-action 'self'", "object-src 'none'",
].join('; ');
function securityHeaders(req, res) {
  res.setHeader('Content-Security-Policy', CSP);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'geolocation=(self), microphone=(self), camera=(self), payment=()');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups'); // lets "Sign in with Google" pop-ups work
  if (isHttps(req)) res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
}
http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  securityHeaders(req, res);
  if (url.pathname === '/explore.js') visitLog(req, url, 'explore.js ' + (url.searchParams.get('v') ? 'version ' + url.searchParams.get('v').slice(0, 6) + (url.searchParams.get('v') === BUILD ? ' (latest)' : ' (OLD)') : 'with NO version (old page)'));
  if (url.pathname === '/img') { const m = (url.searchParams.get('u') || '').match(/\/(\d+)px-/); visitLog(req, url, 'photo requested ' + (m ? m[1] + 'px' : 'original size')); }
  if (url.pathname === '/styles.css') visitLog(req, url, 'styles.css ' + (url.searchParams.get('v') === BUILD ? '(latest)' : '(OLD ' + (url.searchParams.get('v') || 'no version') + ')'));
  const parts = url.pathname.split('/').filter(Boolean); // e.g. ['api','events','abc','join']
  try {
    if (parts[0] === 'api' && parts[1] === 'events') return await api(req, res, ['', 'events', parts[2], parts[3]]);
    if (parts[0] === 'api' && parts[1] === 'voice' && req.method === 'GET') return serveVoice(res, parts[2]);
    if (parts[0] === 'api' && parts[1] === 'auth') return await authApi(req, res, parts[2]);
    if (parts[0] === 'api' && parts[1] === 'explore') return await exploreApi(req, res, parts[2], url);
    if (parts[0] === "api" && parts[1] === "history") return await historyApi(req, res, parts[2]);
    if (parts[0] === "api" && parts[1] === "profile" && req.method === "GET") return profileApi(req, res);
    if (parts[0] === "api" && parts[1] === "contact") return await contactApi(req, res, parts[2]);
    if (parts[0] === "api" && parts[1] === "users") return usersApi(req, res, parts[2], url);
    if (parts[0] === "api" && parts[1] === "block") return await blockApi(req, res);
    if (parts[0] === "api" && parts[1] === "photo" && req.method === "GET") return servePhoto(res, parts[2]);
    if (parts[0] === "api" && parts[1] === "photos") return await photosApi(req, res, parts[2]);
    if (parts[0] === "api" && parts[1] === "journey") return await journeyApi(req, res, parts[2], parts[3], parts[4]);
    if (parts[0] === "api" && parts[1] === "feed") return await feedApi(req, res, parts[2], parts[3], url);
    if (parts[0] === "api" && parts[1] === "picks") return await picksApi(req, res, parts[2], parts[3], url);
    if (parts[0] === "api" && parts[1] === "meetups") return await meetupsApi(req, res, parts[2], parts[3], url);
    if (parts[0] === "api" && parts[1] === "partners") return await partnersApi(req, res, parts[2], parts[3], url);
    if (parts[0] === "api" && parts[1] === "squads") return await squadsApi(req, res, parts[2], parts[3], url);
    if (parts[0] === "api" && parts[1] === "follow" && req.method === "POST") return await followApi(req, res);
    if (parts[0] === "api" && parts[1] === "report") return await reportApi(req, res);
    if (parts[0] === "api" && parts[1] === "admin" && parts[2] === "reports") return await reportsAdminApi(req, res);
    if (parts[0] === "api" && parts[1] === "dm") return await dmApi(req, res, parts[2]);
    if (parts[0] === "api" && parts[1] === "challenges") return await challengesApi(req, res, parts[2], parts[3]);
    if (parts[0] === 'api' && parts[1] === 'leaderboard' && req.method === 'GET') {
      const activity = url.searchParams.get('activity') === 'walk' ? 'walk' : 'run';
      const period = url.searchParams.get('period') === 'all' ? 'all' : 'month';
      return send(res, 200, leaderboard(activity, period));
    }
    // one-time data move: only exists while IMPORT_TOKEN is set, and only into an empty server
    if (url.pathname === '/healthz') return send(res, 200, { ok: true, uptimeMin: Math.round(process.uptime() / 60), build: BUILD }); // for uptime monitors
    if (parts[0] === "api" && parts[1] === "admin" && parts[2] === "problems") {
      const u = currentUser(req);
      if (!isAdmin(u)) return send(res, 404, { error: "Not found" });
      if (req.method === 'POST') { db.problems = []; save(); return send(res, 200, { ok: true }); }
      return send(res, 200, { problems: db.problems.slice().reverse() });
    }
    if (parts[0] === "api" && parts[1] === "admin" && parts[2] === "backup") {
      const u = currentUser(req);
      if (!isAdmin(u)) return send(res, 404, { error: "Not found" });
      const gz = require('zlib').gzipSync(JSON.stringify(db));
      const kept = fs.existsSync(BACKUP_DIR) ? fs.readdirSync(BACKUP_DIR).filter(f => /^data-.*\.json\.gz$/.test(f)).length : 0;
      if (url.searchParams.get('info')) return send(res, 200, { kept, sizeKb: Math.round(gz.length / 1024), latest: kept ? fs.readdirSync(BACKUP_DIR).filter(f => /^data-/.test(f)).sort().pop() : null });
      res.writeHead(200, { 'Content-Type': 'application/gzip', 'Content-Disposition': `attachment; filename="pacemates-backup-${new Date().toISOString().slice(0, 10)}.json.gz"`, 'Cache-Control': 'no-store' });
      return res.end(gz);
    }
    if (parts[0] === "api" && parts[1] === "admin" && parts[2] === "sample") {
      const u = currentUser(req);
      if (!isAdmin(u)) return send(res, 404, { error: "Not found" });
      if (req.method === "GET") return send(res, 200, sampleKit.counts());
      const b = await readBody(req);
      if (b.action === "add") return send(res, 200, { ...sampleKit.addSample(), ...sampleKit.counts() });
      if (b.action === "remove") { const r = sampleKit.removeSample(); db.posts = db.posts.filter(p => !p.sample && db.users[p.userId]); db.photos = db.photos.filter(p => !p.sample); db.picks = db.picks.filter(p => !p.sample && db.users[p.userId]); for (const pt of Object.values(db.partners)) if (pt.sample) delete db.partners[pt.id]; db.samplePicksV = 0; db.samplePartnersV = 0; for (const m of Object.values(db.meetups)) { if (m.sample || !db.users[m.hostUserId]) delete db.meetups[m.id]; else m.going = m.going.filter(x => db.users[x]); } for (const p of db.posts) { p.kudos = p.kudos.filter(x => db.users[x]); p.comments = p.comments.filter(c => db.users[c.userId]); } save(); return send(res, 200, { ...r, ...sampleKit.counts() }); }
      return send(res, 400, { error: "Unknown action" });
    }
    // site colour scheme, chosen by the owner from their account
    if (parts[0] === "api" && parts[1] === "admin" && parts[2] === "theme" && req.method === "POST") {
      const u = currentUser(req);
      if (!isAdmin(u)) return send(res, 404, { error: "Not found" });
      const b = await readBody(req);
      if (!SITE_THEMES.includes(b.theme)) return send(res, 400, { error: "Unknown colour scheme" });
      db.siteTheme = b.theme; save();
      return send(res, 200, { theme: db.siteTheme });
    }
    if (parts[0] === 'api' && parts[1] === 'admin' && parts[2] === 'import' && req.method === 'POST') {
      const token = process.env.IMPORT_TOKEN, given = String(req.headers['x-import-token'] || '');
      if (!token || token.length < 32) return send(res, 404, { error: 'Not found' });
      const a = Buffer.from(sha256(given)), b2 = Buffer.from(sha256(token));
      if (!crypto.timingSafeEqual(a, b2)) return send(res, 403, { error: 'Forbidden' });
      if (Object.keys(db.users).length) return send(res, 409, { error: 'This server already has accounts.' });
      const imp = await readBody(req, 5e6);
      if (!imp || typeof imp !== 'object' || typeof imp.users !== 'object') return send(res, 400, { error: 'Bad import' });
      db = imp;
      db.events ||= {}; db.users ||= {}; db.sessions ||= {}; db.results ||= []; db.history ||= []; db.messages ||= []; db.awards ||= []; db.dms ||= []; db.challenges ||= {};
      fs.writeFileSync(DATA_FILE, JSON.stringify(db));
      console.log(`Imported data: ${Object.keys(db.users).length} accounts`);
      return send(res, 200, { accounts: Object.keys(db.users).length, events: Object.keys(db.events).length });
    }
    if (parts[0] === 'img' && req.method === 'GET') return await imgProxy(req, res, url);
    if (parts[0] === 'api' && parts[1] === 'clientlog' && req.method === 'POST') {
      const ip = req.headers['x-forwarded-for'] || req.socket.remoteAddress, now = Date.now();
      const used = (clientLogUse.get(ip) || []).filter(t => now - t < 3600e3);
      if (used.length < 30) {
        used.push(now); clientLogUse.set(ip, used);
        const b = await readBody(req).catch(() => ({}));
        const u = currentUser(req);
        console.log(`[phone ${str(b.kind, 20)}] ${str(b.msg, 300)} | ${str(b.extra, 800)} | page ${str(b.page, 60)} | ${u ? 'user ' + u.id : 'signed out'} | mem ${b.mem} w ${b.w} | build ${str(b.build, 20)} | ${str(b.ua, 200)}`);
        if (['error', 'promise'].includes(b.kind)) noteProblem({ where: 'phone', msg: str(b.msg, 300), detail: str(b.extra, 300), page: str(b.page, 60), user: u ? u.name : null, device: str(b.ua, 160), build: str(b.build, 12) });
      }
      return send(res, 200, { ok: true });
    }
    if (parts[0] === 'api' && parts[1] === 'config') return send(res, 200, { devTools: DEV_TOOLS, iceServers: ICE_SERVERS, theme: SITE_THEMES.includes(db.siteTheme) ? db.siteTheme : 'midnight', build: BUILD, googleClientId: GOOGLE_CLIENT_ID || null });
    if (parts[0] === 'api') return send(res, 404, { error: 'Not found' });
    serveStatic(req, res, url.pathname);
  } catch (err) {
    if (err.message === 'bad json') { if (!res.headersSent) send(res, 400, { error: 'Invalid request.' }); return; }
    console.error(err);
    noteProblem({ where: 'server', msg: String(err.message || err).slice(0, 300), detail: String(err.stack || '').split('\n').slice(1, 3).join(' ').slice(0, 300), page: `${req.method} ${url.pathname}`.slice(0, 80) });
    if (!res.headersSent) send(res, 500, { error: 'Server error' });
  }
}).listen(PORT, '::', () => console.log(`PaceMates running on port ${PORT}${process.env.PUBLIC_URL ? ' → ' + process.env.PUBLIC_URL : ''}`));
setTimeout(() => explore.selfCheck?.(), 3000);

