// Sample data: realistic-looking members, events, results and journeys so the site looks lived-in.
// Everything created here carries `sample: true` and can be removed in one go with removeSample().
// Sample members can't sign in and can never win official events or trophies.
'use strict';
const crypto = require('crypto');

const FIRST = ['Ava', 'Leo', 'Mia', 'Noah', 'Zara', 'Kai', 'Isla', 'Omar', 'Lena', 'Mateo', 'Priya', 'Arjun', 'Sofia', 'Luca', 'Yuki', 'Hana', 'Kofi', 'Amara', 'Diego', 'Elena',
  'Finn', 'Nora', 'Sami', 'Ines', 'Tariq', 'Maya', 'Jonas', 'Freya', 'Rafael', 'Chloe', 'Ethan', 'Aisha', 'Mei', 'Hugo', 'Layla', 'Nikhil', 'Zoe', 'Tomas', 'Ana', 'Ben',
  'Grace', 'Kenji', 'Lucia', 'Max', 'Rosa', 'Sven', 'Thandi', 'Yara', 'Felix', 'Imani', 'Jack', 'Lily', 'Malik', 'Nina', 'Oscar', 'Pia', 'Ravi', 'Sara', 'Theo', 'Vera'];
const LAST = ['Okafor', 'Silva', 'Nguyen', 'Müller', 'Rossi', 'Kim', 'Patel', 'Garcia', 'Jensen', 'Haddad', 'Tanaka', 'Mensah', 'Novak', 'Costa', 'Ahmed', 'Larsen', 'Dubois', 'Chen',
  'Kowalski', 'Moreno', 'Okoye', 'Andersson', 'Sato', 'Fernandes', 'Brown', 'Ibrahim', 'Rahman', 'Walsh', 'Lopez', 'Schmidt', 'Murphy', 'Nakamura', 'Adeyemi', 'Petrov', 'Reyes', 'Hughes'];
const CITIES = [
  ['London, UK', 51.507, -0.128], ['Manchester, UK', 53.48, -2.242], ['Edinburgh, UK', 55.953, -3.188], ['Dublin, Ireland', 53.35, -6.26], ['Paris, France', 48.857, 2.352],
  ['Berlin, Germany', 52.52, 13.405], ['Madrid, Spain', 40.417, -3.704], ['Barcelona, Spain', 41.385, 2.173], ['Lisbon, Portugal', 38.722, -9.139], ['Rome, Italy', 41.903, 12.496],
  ['Amsterdam, Netherlands', 52.368, 4.904], ['Copenhagen, Denmark', 55.676, 12.568], ['Stockholm, Sweden', 59.329, 18.069], ['Oslo, Norway', 59.914, 10.752], ['Warsaw, Poland', 52.23, 21.012],
  ['Athens, Greece', 37.984, 23.728], ['Istanbul, Türkiye', 41.008, 28.978], ['Cairo, Egypt', 30.044, 31.236], ['Lagos, Nigeria', 6.524, 3.379], ['Accra, Ghana', 5.603, -0.187],
  ['Nairobi, Kenya', -1.292, 36.822], ['Cape Town, South Africa', -33.925, 18.424], ['Dubai, UAE', 25.205, 55.271], ['Mumbai, India', 19.076, 72.878], ['Bengaluru, India', 12.972, 77.595],
  ['Singapore', 1.352, 103.82], ['Bangkok, Thailand', 13.756, 100.502], ['Hong Kong', 22.319, 114.169], ['Seoul, South Korea', 37.567, 126.978], ['Tokyo, Japan', 35.676, 139.65],
  ['Osaka, Japan', 34.694, 135.502], ['Sydney, Australia', -33.869, 151.209], ['Melbourne, Australia', -37.814, 144.963], ['Auckland, New Zealand', -36.849, 174.763],
  ['Vancouver, Canada', 49.283, -123.121], ['Toronto, Canada', 43.653, -79.383], ['New York, USA', 40.713, -74.006], ['Boston, USA', 42.36, -71.059], ['Chicago, USA', 41.878, -87.63],
  ['Austin, USA', 30.267, -97.743], ['San Francisco, USA', 37.775, -122.419], ['Mexico City, Mexico', 19.433, -99.133], ['Bogotá, Colombia', 4.711, -74.072],
  ['São Paulo, Brazil', -23.551, -46.633], ['Buenos Aires, Argentina', -34.604, -58.382]];
const RUN_TITLES = ['Sunrise 5K', 'Lunchtime loop', 'Riverside 10K', 'Sunday long run', 'Tempo Tuesday', 'Easy evening jog', 'Couch to 5K crew', 'Half marathon prep',
  'Night owls 8K', 'Park parkrun warm-up', 'Hill repeats club', 'Beach run', 'Recovery run', 'Weekend 10K', 'Before-work 5K', 'Track session'];
const WALK_TITLES = ['Park walk & talk', 'Coffee walk', 'Canal stroll', 'Morning power walk', 'Sunset walk', 'Lunch break walk', 'Weekend wander', 'Dog walkers meet-up',
  'Brisk 5K walk', 'Step count challenge', 'Old town walk', 'Green space ramble'];

// deterministic random so the sample set looks the same each time it's added
function rng(seed) { let s = seed >>> 0; return () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

// a loop route of about `km` around a point (for maps and journey outlines)
// believable routes: walk a city's street grid (random angle and block size) with corners, jogs and the odd
// diagonal shortcut, in one of several shapes, then scale to the right length and add a little GPS wobble
function loopRoute(lat, lon, km, r) {
  const target = km * 1000;
  const th = r() * Math.PI / 2, block = 70 + r() * 90;
  const dir = k => [Math.cos(th + ((k % 4) + 4) % 4 * Math.PI / 2), Math.sin(th + ((k % 4) + 4) % 4 * Math.PI / 2)];
  let pts = [[0, 0]];
  const at = () => pts[pts.length - 1];
  const go = (k, n) => { const [dx, dy] = dir(k); const [x, y] = at(); pts.push([x + dx * block * n, y + dy * block * n]); };
  const goTo = ([tx, ty]) => { // back towards a point along the grid: one way, then the other
    const [x, y] = at(), [ax, ay] = dir(0), [bx, by] = dir(1);
    const u = (tx - x) * ax + (ty - y) * ay, v = (tx - x) * bx + (ty - y) * by;
    if (r() < .5) { pts.push([x + ax * u, y + ay * u]); pts.push([tx, ty]); } else { pts.push([x + bx * v, y + by * v]); pts.push([tx, ty]); }
  };
  const blockLoop = (a, b, turn) => { let k = Math.floor(r() * 4);
    for (const len of [a, b, a, b]) {
      if (len > 2 && r() < .55) { const sIdx = 1 + Math.floor(r() * (len - 1)), jk = k + turn; go(k, sIdx); go(jk, 1); go(k, len - sIdx); go(jk + 2, 1); } else go(k, len);
      k += turn;
    } };
  const style = r();
  if (style < .26) blockLoop(2 + Math.floor(r() * 4), 2 + Math.floor(r() * 4), r() < .5 ? 1 : 3);
  else if (style < .44) { // out and back along the same streets
    let k = Math.floor(r() * 4); const legs = 3 + Math.floor(r() * 4);
    for (let n = 0; n < legs; n++) { go(k, 1 + Math.floor(r() * 4)); k += r() < .5 ? 1 : 3; if (r() < .3) k += 2; }
    const back = pts.slice(0, -1).reverse().map(([x, y]) => [x + 9, y + 7]); pts = pts.concat(back);
  } else if (style < .64) { // lollipop: a stem, a loop, back down the stem
    const k = Math.floor(r() * 4); go(k, 2 + Math.floor(r() * 3)); if (r() < .6) go(k + 1, 1 + Math.floor(r() * 2));
    const stem = pts.slice(); blockLoop(2 + Math.floor(r() * 3), 2 + Math.floor(r() * 3), r() < .5 ? 1 : 3);
    pts = pts.concat(stem.slice(0, -1).reverse().map(([x, y]) => [x + 8, y - 6]));
  } else if (style < .76) { // figure of eight: two loops either side of the start
    blockLoop(2 + Math.floor(r() * 2), 2 + Math.floor(r() * 3), 1); blockLoop(2 + Math.floor(r() * 2), 2 + Math.floor(r() * 3), 3);
  } else { // wander, then make your way home
    let k = Math.floor(r() * 4); const legs = 6 + Math.floor(r() * 6);
    for (let n = 0; n < legs; n++) { go(k, 1 + Math.floor(r() * 3)); const t = r(); k += t < .4 ? 1 : t < .8 ? 3 : 0; }
    goTo([0, 0]);
  }
  // a diagonal shortcut (through a park or square) now and then
  if (pts.length > 5 && r() < .5) { const c = 2 + Math.floor(r() * (pts.length - 4)); pts.splice(c, 1); }
  // scale to the right length
  let len = 0; for (let n = 1; n < pts.length; n++) len += Math.hypot(pts[n][0] - pts[n - 1][0], pts[n][1] - pts[n - 1][1]);
  const k2 = len ? target / len : 1;
  // somewhere in the person's part of town, points every ~25 m with a little GPS wobble
  const cLat = lat + (r() - 0.5) * 0.03, cLon = lon + (r() - 0.5) * 0.045, mLat = 111320, mLon = 111320 * Math.cos(cLat * Math.PI / 180);
  const out = [];
  for (let n = 1; n < pts.length; n++) {
    const [x0, y0] = pts[n - 1].map(v => v * k2), [x1, y1] = pts[n].map(v => v * k2);
    const steps = Math.max(1, Math.round(Math.hypot(x1 - x0, y1 - y0) / 25));
    for (let q = n === 1 ? 0 : 1; q <= steps; q++) {
      const t = q / steps, x = x0 + (x1 - x0) * t + (r() - .5) * 5, y = y0 + (y1 - y0) * t + (r() - .5) * 5;
      out.push([+(cLat + y / mLat).toFixed(6), +(cLon + x / mLon).toFixed(6)]);
    }
  }
  return out.length > 1 ? out : [[lat, lon], [lat + 0.001, lon]];
}
const along = (route, frac) => route.slice(0, Math.max(2, Math.round(route.length * Math.min(1, frac))));

const hash = str => { let h = 2166136261; for (const ch of String(str)) h = Math.imul(h ^ ch.charCodeAt(0), 16777619); return h >>> 0; };
function createSampleKit({ db, id, save, eventStatus, broadcast, publicParticipant, LEVELS }) {
  const users = () => Object.values(db.users).filter(u => u.sample);
  const pick = (r, a) => a[Math.floor(r() * a.length)];

  function makeParticipant(u, isHost, joinedAt) {
    return { id: id(), userId: u.id, name: u.name, location: u.location, isHost, joinedAt, status: 'joined', startedAt: null, finishedAt: null,
      lastUpdate: null, distanceKm: 0, sample: true };
  }

  function addSample() {
    if (users().length) return { added: 0, note: 'Sample data is already there' };
    const r = rng(20261105);
    const now = Date.now();
    // ---- members ----
    const members = [];
    const usedNames = new Set();
    for (let i = 0; i < 100; i++) {
      let name; do { name = `${pick(r, FIRST)} ${pick(r, LAST)}`; } while (usedNames.has(name)); usedNames.add(name);
      const [location, lat, lon] = CITIES[i % CITIES.length];
      const runner = r() < 0.65;
      const u = { id: id(), email: `sample-${i}@pacemates.invalid`, name, location, salt: crypto.randomBytes(8).toString('hex'),
        passwordHash: crypto.randomBytes(64).toString('hex'), createdAt: new Date(now - (60 + r() * 200) * 864e5).toISOString(), sample: true,
        _lat: lat, _lon: lon, _runPace: 255 + r() * 170, _walkPace: 560 + r() * 230, _runner: runner };
      db.users[u.id] = u; members.push(u);
    }
    // ---- about two months of finished events with 2–4 people each ----
    let events = 0;
    for (let day = 60; day >= 1; day--) {
      const perDay = 2 + Math.floor(r() * 3);
      for (let k = 0; k < perDay; k++) {
        const host = pick(r, members);
        const activity = host._runner ? (r() < 0.85 ? 'run' : 'walk') : (r() < 0.8 ? 'walk' : 'run');
        const km = activity === 'run' ? pick(r, [5, 5, 5, 6, 8, 10, 10, 12, 15, 21.1]) : pick(r, [3, 4, 5, 5, 6, 8]);
        const level = pick(r, LEVELS[activity]);
        const startsAt = now - day * 864e5 + (6 + r() * 14) * 3600e3;
        const maxPeople = 2 + Math.floor(r() * 3);
        const e = { id: id(), title: pick(r, activity === 'run' ? RUN_TITLES : WALK_TITLES), activity, level, distanceKm: km, description: '',
          hostName: host.name, hostUserId: host.id, plannedRoute: null, maxPeople, official: false, prize: '', sample: true,
          startsAt: new Date(startsAt).toISOString(), createdAt: new Date(startsAt - 3 * 864e5).toISOString(), participants: {}, cheers: [] };
        const crew = [host];
        while (crew.length < maxPeople && r() < 0.8) { const m = pick(r, members); if (!crew.includes(m)) crew.push(m); }
        // people get a little quicker over the two months (feeds "most improved")
        const trend = 1 + (day / 60) * 0.06;
        const finishers = [];
        crew.forEach((u, i) => {
          const p = makeParticipant(u, i === 0, e.createdAt);
          const pace = (activity === 'run' ? u._runPace : u._walkPace) * trend * (0.94 + r() * 0.12);
          const start = startsAt + r() * 60e3;
          const stopped = r() < 0.08;
          const doneKm = stopped ? Math.round(km * (0.35 + r() * 0.5) * 100) / 100 : km;
          const end = start + doneKm * pace * 1000;
          Object.assign(p, { startedAt: new Date(start).toISOString(), lastUpdate: new Date(end).toISOString(), distanceKm: doneKm,
            status: stopped ? 'stopped' : 'finished', route: along(loopRoute(u._lat, u._lon, km, r), doneKm / km) });
          if (stopped) p.endedAt = p.lastUpdate; else { p.finishedAt = p.lastUpdate; finishers.push(p); }
          e.participants[p.id] = p;
        });
        finishers.sort((a, b) => Date.parse(a.finishedAt) - Date.parse(b.finishedAt)).forEach((p, i) => {
          p.finishRank = i + 1;
          db.results.push({ id: id(), userId: p.userId, eventId: e.id, activity, distanceKm: km, timeMs: Date.parse(p.finishedAt) - Date.parse(p.startedAt),
            finishedAt: p.finishedAt, route: p.route, sample: true });
        });
        e.endedAt = new Date(Math.max(...Object.values(e.participants).map(p => Date.parse(p.lastUpdate)))).toISOString();
        db.events[e.id] = e; events++;
      }
    }
    // ---- solo Explore walks and runs ----
    for (let i = 0; i < 80; i++) {
      const u = pick(r, members), activity = u._runner ? 'run' : 'walk';
      const km = Math.round((activity === 'run' ? 3 + r() * 9 : 2 + r() * 5) * 10) / 10;
      const pace = activity === 'run' ? u._runPace : u._walkPace;
      db.history.push({ id: id(), userId: u.id, kind: 'explore', title: pick(r, ['Loop via the park', 'Riverside loop', 'Old town & landmarks', 'Green & quiet loop', 'Waterside loop', 'Views & scenery loop']),
        activity, distanceKm: km, plannedKm: km, timeMs: Math.round(km * pace * 1000), completed: true,
        startedAt: new Date(now - (1 + r() * 55) * 864e5).toISOString(), route: loopRoute(u._lat, u._lon, km, r), sample: true });
    }
    // ---- upcoming events, and entrants for the official World events ----
    const upcoming = topUpUpcoming(22, r);
    let entrants = 0;
    for (const e of Object.values(db.events)) {
      if (!e.official || eventStatus(e) === 'ended') continue;
      const want = e.activity === 'run' ? 46 : 28;
      const pool = members.filter(u => (e.activity === 'run') === u._runner || r() < 0.2);
      for (const u of pool.slice(0, want)) {
        if (Object.values(e.participants).some(p => p.userId === u.id)) continue;
        const p = makeParticipant(u, false, new Date(now - r() * 3 * 864e5).toISOString());
        e.participants[p.id] = p; entrants++;
      }
    }
    db.sampleMode = true; db.sampleSeededOnce = true;
    save();
    return { added: members.length, eventsAdded: events + upcoming, entrants };
  }

  // keep a healthy number of upcoming sample events on the list (some with spots left, some full)
  function topUpUpcoming(target = 20, r = rng(Date.now() & 0xffffffff)) {
    const members = users(); if (!members.length) return 0;
    const now = Date.now();
    const current = Object.values(db.events).filter(e => e.sample && ['upcoming', 'soon'].includes(eventStatus(e))).length;
    let made = 0;
    for (let i = current; i < target; i++) {
      const host = pick(r, members);
      const activity = host._runner ? 'run' : 'walk';
      const km = activity === 'run' ? pick(r, [5, 5, 8, 10, 10, 15, 21.1]) : pick(r, [3, 4, 5, 6]);
      const maxPeople = 2 + Math.floor(r() * 3);
      // spread over the next week at sensible local-ish times, the first few soon so the list feels active
      const startsAt = now + (i < 3 ? (0.5 + i) * 3600e3 : (2 + r() * 160) * 3600e3);
      const e = { id: id(), title: pick(r, activity === 'run' ? RUN_TITLES : WALK_TITLES), activity, level: pick(r, LEVELS[activity]), distanceKm: km,
        description: pick(r, ['All paces welcome, we stick together.', 'Chatty pace, coffee after.', 'Pushing the pace a bit today.', 'Join from anywhere!', '']),
        hostName: host.name, hostUserId: host.id, plannedRoute: null, maxPeople, official: false, prize: '', sample: true,
        startsAt: new Date(Math.round(startsAt / 300000) * 300000).toISOString(), createdAt: new Date(now).toISOString(), participants: {}, cheers: [] };
      const crew = [host];
      const extra = Math.floor(r() * maxPeople);
      while (crew.length < 1 + extra && crew.length < maxPeople) { const m = pick(r, members); if (!crew.includes(m)) crew.push(m); }
      crew.forEach((u, k) => { const p = makeParticipant(u, k === 0, e.createdAt); e.participants[p.id] = p; });
      db.events[e.id] = e; made++;
    }
    if (made) save();
    return made;
  }

  // every few seconds: sample members in live events set off and move at a believable pace
  function tick() {
    if (!db.sampleMode) return;
    const now = Date.now();
    for (const e of Object.values(db.events)) {
      if (eventStatus(e) !== 'live') continue;
      for (const p of Object.values(e.participants)) {
        if (!p.sample || p.finishedAt || p.endedAt) continue;
        const u = db.users[p.userId]; if (!u) continue;
        if (!p.startedAt) {
          // set off within the first couple of minutes after the start
          if (now - Date.parse(e.startsAt) < (p.id.charCodeAt(0) % 120) * 1000) continue;
          p.startedAt = new Date(now).toISOString(); p.status = 'active'; p.lastUpdate = p.startedAt;
          p._route = loopRoute(u._lat, u._lon, e.distanceKm, rng(p.id.charCodeAt(1) * 7919 + p.id.charCodeAt(2)));
          broadcast(e.id, { type: 'participant', participant: publicParticipant(p) });
          continue;
        }
        const pace = (e.activity === 'run' ? u._runPace : u._walkPace) * (0.95 + Math.random() * 0.1); // sec per km
        const km = Math.min(e.distanceKm, (now - Date.parse(p.startedAt)) / 1000 / pace);
        if (km - p.distanceKm < 0.005) continue;
        const before = p.route?.length || 0;
        p.distanceKm = Math.round(km * 1000) / 1000; p.lastUpdate = new Date(now).toISOString();
        p.route = along(p._route || loopRoute(u._lat, u._lon, e.distanceKm, rng(7)), km / e.distanceKm);
        if (p.route.length > before) broadcast(e.id, { type: 'route', participantId: p.id, points: p.route.slice(before) });
        if (km >= e.distanceKm) {
          p.finishedAt = p.lastUpdate; p.status = 'finished';
          p.finishRank = Object.values(e.participants).filter(x => x.finishedAt).length;
          db.results.push({ id: id(), userId: p.userId, eventId: e.id, activity: e.activity, distanceKm: e.distanceKm,
            timeMs: Date.parse(p.finishedAt) - Date.parse(p.startedAt), finishedAt: p.finishedAt, route: p.route, sample: true });
        }
        broadcast(e.id, { type: 'participant', participant: publicParticipant(p) });
      }
    }
  }

  // remove every trace of sample data; real members keep their own walks and runs
  function removeSample() {
    const ids = new Set(users().map(u => u.id));
    let events = 0, kept = 0;
    for (const e of Object.values(db.events)) {
      if (e.sample) {
        // a real person who took part in a sample event keeps it in their Journeys
        for (const p of Object.values(e.participants)) {
          if (ids.has(p.userId) || !p.startedAt || !db.users[p.userId]) continue;
          const end = Date.parse(p.finishedAt || p.endedAt || p.lastUpdate || p.startedAt);
          db.history.push({ id: id(), userId: p.userId, kind: 'event', eventId: e.id, title: e.title, activity: e.activity, distanceKm: p.distanceKm,
            plannedKm: e.distanceKm, timeMs: Math.max(1000, end - Date.parse(p.startedAt)), completed: !!p.finishedAt, startedAt: p.startedAt, route: p.route || [] });
          kept++;
        }
        delete db.events[e.id]; events++;
        continue;
      }
      // real events: take sample people out (and keep finishing places in order)
      let changed = false;
      for (const p of Object.values(e.participants)) if (ids.has(p.userId)) { delete e.participants[p.id]; changed = true; }
      if (changed) Object.values(e.participants).filter(x => x.finishedAt).sort((a, b) => Date.parse(a.finishedAt) - Date.parse(b.finishedAt)).forEach((x, i) => { x.finishRank = i + 1; });
    }
    db.results = db.results.filter(x => !x.sample && !ids.has(x.userId));
    db.history = db.history.filter(x => !x.sample && !ids.has(x.userId));
    db.dms = db.dms.filter(m => !ids.has(m.from) && !ids.has(m.to));
    db.awards = db.awards.filter(a => !ids.has(a.userId));
    for (const c of Object.values(db.challenges)) {
      c.members = c.members.filter(u => !ids.has(u));
      if (!c.members.length) delete db.challenges[c.id];
    }
    for (const [k, s] of Object.entries(db.sessions)) if (ids.has(s.userId)) delete db.sessions[k];
    for (const uid of ids) delete db.users[uid];
    db.sampleMode = false;
    save();
    return { removed: ids.size, eventsRemoved: events, kept };
  }

  const counts = () => ({ members: users().length, events: Object.values(db.events).filter(e => e.sample).length,
    results: db.results.filter(x => x.sample).length, on: !!db.sampleMode });

  function regenRoutes() {
    let n = 0;
    for (const e of Object.values(db.events)) for (const p of Object.values(e.participants)) {
      const u = db.users[p.userId]; if (!u?.sample || !p.route?.length) continue;
      const full = loopRoute(u._lat, u._lon, e.distanceKm, rng(hash(p.id)));
      p._route = full; p.route = along(full, (p.distanceKm || e.distanceKm) / e.distanceKm); n++;
      for (const res of db.results) if (res.userId === u.id && res.eventId === e.id) res.route = p.route;
    }
    for (const h of db.history) { const u = db.users[h.userId]; if (!u?.sample || !h.route?.length || h.kind === 'event') continue; h.route = loopRoute(u._lat, u._lon, h.distanceKm || 3, rng(hash(h.id))); n++; }
    for (const res of db.results) { const u = db.users[res.userId]; if (!u?.sample || !res.route?.length || db.events[res.eventId]) continue; res.route = loopRoute(u._lat, u._lon, res.distanceKm, rng(hash(res.id))); n++; }
    return n;
  }
  return { addSample, removeSample, topUpUpcoming, tick, counts, regenRoutes };
}

module.exports = { createSampleKit };
