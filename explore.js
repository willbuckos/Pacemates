// Explore: finds nearby places (OpenStreetMap via Nominatim) and walking routes
// (OSRM foot profile run by FOSSGIS), and turns them into loop or landmark journeys with
// spoken-style turn-by-turn directions.
'use strict';

// Wikipedia and OpenStreetMap ask apps to identify themselves with a way to find out more;
// generic names get throttled. PUBLIC_URL is the site's public address when it's online.
const UA = `PaceMatesPrototype/0.1 (${process.env.PUBLIC_URL || 'local prototype'}; walk-together site)`;
const NOMINATIM = 'https://nominatim.openstreetmap.org';
const OSRM = 'https://routing.openstreetmap.de/routed-foot/route/v1/foot';

// What each preference means in OpenStreetMap terms (Nominatim "special phrase" searches)
const PREF_QUERIES = {
  quiet: ['[park]', '[garden]'],            // quiet: route through green space and back streets
  parks: ['[park]', '[garden]', '[nature reserve]'],
  scenery: ['[viewpoint]', '[lake]', '[beach]'],
  water: ['[lake]', '[river]', '[canal]', '[marina]'],
  landmarks: ['[attraction]', '[monument]', '[museum]', '[memorial]', '[castle]'],
};
const LANDMARK_QUERIES = ['[attraction]', '[monument]', '[museum]', '[memorial]', '[castle]', '[viewpoint]', '[artwork]'];

// ---------- small geo helpers ----------
const R = 6371000, rad = Math.PI / 180;
function dist(a, b) {
  const x = Math.sin((b[0] - a[0]) * rad / 2) ** 2 + Math.cos(a[0] * rad) * Math.cos(b[0] * rad) * Math.sin((b[1] - a[1]) * rad / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
}
function offset([lat, lon], meters, bearingDeg) {
  const br = bearingDeg * rad, d = meters / R, la = lat * rad, lo = lon * rad;
  const la2 = Math.asin(Math.sin(la) * Math.cos(d) + Math.cos(la) * Math.sin(d) * Math.cos(br));
  const lo2 = lo + Math.atan2(Math.sin(br) * Math.sin(d) * Math.cos(la), Math.cos(d) - Math.sin(la) * Math.sin(la2));
  return [la2 / rad, ((lo2 / rad + 540) % 360) - 180];
}

// ---------- polite access to the public services ----------
const cache = new Map(); // key -> { at, value }
function cached(key, ttlMs, fn) {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < ttlMs) return hit.value;
  const entry = { at: Date.now(), ttl: ttlMs };
  const p = fn().then(v => { entry.data = v; entry.done = true; return v; }, err => { cache.delete(key); throw err; });
  entry.value = p;
  cache.set(key, entry);
  if (cache.size > 3000) cache.delete(cache.keys().next().value);
  return p;
}
// Nominatim allows at most 1 request per second: queue them
let nomChain = Promise.resolve();
function nominatim(path) {
  const run = nomChain.then(async () => {
    const r = await fetch(NOMINATIM + path, { headers: { 'User-Agent': UA, 'Accept-Language': 'en' }, signal: AbortSignal.timeout(12000) });
    if (!r.ok) throw new Error('Place search is busy (' + r.status + ')');
    return r.json();
  });
  nomChain = run.catch(() => {}).then(() => new Promise(res => setTimeout(res, 1100)));
  return run;
}

async function searchNear([lat, lon], phrase, radiusM) {
  const dLat = radiusM / 111320, dLon = radiusM / (111320 * Math.cos(lat * rad));
  const box = [lon - dLon, lat + dLat, lon + dLon, lat - dLat].map(n => n.toFixed(5)).join(',');
  const key = `n|${phrase}|${lat.toFixed(3)}|${lon.toFixed(3)}|${Math.round(radiusM / 250)}`;
  const rows = await cached(key, 3600e3, () =>
    nominatim(`/search?q=${encodeURIComponent(phrase)}&format=jsonv2&limit=25&bounded=1&extratags=1&viewbox=${box}`));
  // small plaques and stones aren't somewhere to walk to (blue plaques are usually just a person's name)
  return rows.filter(r => r.name && !/plaque|stolperstein|stone|bench|grave/.test(String(r.extratags?.memorial || '') + ' ' + String(r.type || ''))).map(r => {
    const p = [Number(r.lat), Number(r.lon)];
    return { id: `${r.osm_type}${r.osm_id}`, name: r.name, lat: p[0], lon: p[1], kind: kindLabel(r.type, r.category), distanceM: Math.round(dist([lat, lon], p)) };
  }).filter(r => r.distanceM <= radiusM * 1.1);
}
function kindLabel(type, category) {
  const t = String(type || category || '').replace(/_/g, ' ');
  return t.charAt(0).toUpperCase() + t.slice(1);
}
async function placesFor(start, phrases, radiusM) {
  const seen = new Map();
  for (const ph of phrases) {
    try { for (const r of await searchNear(start, ph, radiusM)) if (!seen.has(r.id)) seen.set(r.id, r); }
    catch { /* one category failing shouldn't sink the rest */ }
  }
  return [...seen.values()];
}

// ---------- routing + directions ----------
// the public route planner is shared: ask it at most two things at once
let routeActive = 0; const routeQueue = [];
let routeNextAt = 0;
async function routeSlot(fn) {
  if (routeActive >= 2) await new Promise(r => routeQueue.push(r));
  routeActive++;
  // be polite to the free planners: at most about 3 requests a second from this server
  const wait = Math.max(0, routeNextAt - Date.now()); routeNextAt = Math.max(Date.now(), routeNextAt) + 300;
  if (wait) await new Promise(r => setTimeout(r, wait));
  try { return await fn(); } finally { routeActive--; routeQueue.shift()?.(); }
}
// ---- backup walking planner (Valhalla, also run on OpenStreetMap data) for when the main one won't answer ----
const VALHALLA = 'https://valhalla1.openstreetmap.de/route';
let osrmRestUntil = 0; // after the main planner stops answering, give it a rest and use the backup
function decode6(str) {
  const pts = []; let i = 0, lat = 0, lon = 0;
  while (i < str.length) {
    for (const which of [0, 1]) {
      let shift = 0, result = 0, b;
      do { b = str.charCodeAt(i++) - 63; result |= (b & 0x1f) << shift; shift += 5; } while (b >= 0x20);
      const d = result & 1 ? ~(result >> 1) : result >> 1;
      if (which === 0) lat += d; else lon += d;
    }
    pts.push([Math.round(lat) / 1e6, Math.round(lon) / 1e6]);
  }
  return pts;
}
async function routeValhalla(points, names) {
  const body = JSON.stringify({ locations: points.map(([lat, lon], i) => ({ lat, lon, type: i === 0 || i === points.length - 1 ? 'break' : 'through' })),
    costing: 'pedestrian', directions_options: { units: 'kilometers', language: 'en-GB' } });
  const r = await routeSlot(() => fetch(VALHALLA, { method: 'POST', headers: { 'Content-Type': 'application/json', 'User-Agent': UA }, body, signal: AbortSignal.timeout(20000) }))
    .catch(err => ({ ok: false, status: 'no answer (' + err.message + ')' }));
  if (!r.ok) { console.log(`[explore] backup planner refused: HTTP ${r.status}`); throw new Error('Route planner is busy'); }
  const trip = (await r.json()).trip;
  if (!trip?.legs?.length) throw new Error('No walkable route found here');
  const line = [], steps = [];
  const looped = dist(points[0], points[points.length - 1]) < 30;
  trip.legs.forEach((leg, li) => {
    const shape = decode6(leg.shape);
    for (const m of leg.maneuvers || []) {
      const at = shape[m.begin_shape_index] || shape[0];
      let text = m.instruction || '';
      if ([4, 5, 6].includes(m.type)) { // arrived
        const last = li === trip.legs.length - 1;
        text = !last ? '' : looped ? "You're back where you started" : (names[names.length - 1] ? `You've reached ${names[names.length - 1]}` : text);
      }
      if ([1, 2, 3].includes(m.type) && li > 0) continue; // the "start" of each later leg is just a waypoint
      if (text) steps.push({ lat: at[0], lon: at[1], text: text.replace(/\.$/, ''), distanceM: Math.round((m.length || 0) * 1000) });
    }
    line.push(...(line.length ? shape.slice(1) : shape));
  });
  return { distanceM: Math.round(trip.summary.length * 1000), line, steps };
}
async function route(points, names = []) {   // names: what each waypoint is called (for "you've reached …")
  const coords = points.map(([la, lo]) => `${lo.toFixed(6)},${la.toFixed(6)}`).join(';');
  return cached("r|" + coords + "|" + names.join("|"), 30 * 864e5, async () => {
    let r = null;
    if (Date.now() > osrmRestUntil) {
      r = await routeSlot(() => fetch(`${OSRM}/${coords}?overview=full&geometries=geojson&steps=true`, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(10000) }))
        .catch(err => ({ ok: false, status: 'no answer (' + err.message + ')' }));
      if (!r.ok) {
        console.log(`[explore] route planner refused: HTTP ${r.status}; using the backup planner for 5 minutes`);
        osrmRestUntil = Date.now() + 5 * 60e3;
      }
    }
    if (!r?.ok) return routeValhalla(points, names);
    const j = await r.json();
    if (j.code !== 'Ok' || !j.routes?.length) throw new Error('No walkable route found here');
    const rt = j.routes[0];
    const steps = [];
    const looped = dist(points[0], points[points.length - 1]) < 30;
    rt.legs.forEach((leg, li) => leg.steps.forEach(s => {
      let text = instruction(s);
      if (s.maneuver.type === "arrive") {
        const last = li === rt.legs.length - 1;
        text = !last ? (names[li + 1] ? `You've reached ${names[li + 1]}. Keep going` : "")
          : looped ? "You're back where you started" : (names[li + 1] ? `You've reached ${names[li + 1]}` : text);
      }
      if (!text) return;
      steps.push({ lat: s.maneuver.location[1], lon: s.maneuver.location[0], text, distanceM: Math.round(s.distance) });
    }));
    return { distanceM: Math.round(rt.distance), line: rt.geometry.coordinates.map(([lo, la]) => [Math.round(la * 1e6) / 1e6, Math.round(lo * 1e6) / 1e6]), steps };
  });
}
const ORD = n => n + ({ 1: 'st', 2: 'nd', 3: 'rd' }[n] || 'th');
function instruction(s) {
  const m = s.maneuver, onto = s.name ? ` onto ${s.name}` : '', on = s.name ? ` on ${s.name}` : '';
  const dir = (m.modifier || '').replace('sharp ', 'sharp ').replace('slight ', 'slightly ');
  const compass = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'][Math.round(((m.bearing_after || 0) % 360) / 45) % 8];
  switch (m.type) {
    case 'depart': return `Head ${compass}${on}`;
    case 'arrive': return s.name ? `You've reached ${s.name}` : 'You have arrived';
    case 'turn': case 'end of road':
      if (m.modifier === 'straight') return `Continue straight${onto}`;
      if (m.modifier === 'uturn') return 'Turn around';
      return `${m.type === 'end of road' ? 'At the end of the path, turn' : 'Turn'} ${dir}${onto}`;
    case 'fork': return `Keep ${(m.modifier || '').includes('left') ? 'left' : 'right'} at the fork${onto}`;
    case 'roundabout': case 'rotary': return `At the roundabout, take the ${ORD(m.exit || 1)} exit${onto}`;
    case 'new name': case 'continue': return s.name && m.modifier && m.modifier !== 'straight' ? `Bear ${dir}${onto}` : (s.name ? `Continue onto ${s.name}` : '');
    case 'merge': case 'on ramp': case 'off ramp': return `Bear ${dir || 'ahead'}${onto}`;
    default: return m.modifier ? `Go ${dir}${onto}` : '';
  }
}

// ---------- journey builders ----------
function loopWaypoints(start, targetM, bearing) {
  // three points on a circle that passes through the start; real paths wiggle, so aim ~25% short
  const r = (targetM * 0.8) / (2 * Math.PI);
  const centre = offset(start, r, bearing);
  return [70, 180, 290].map(a => offset(centre, r, (bearing + 180 + a) % 360));
}

// ---------- local knowledge: notable places from Wikipedia ----------
// Wikipedia's geosearch finds places notable enough to have an article, with a short summary.
const WIKI = 'https://en.wikipedia.org/w/api.php';
const THEMES = {
  history: { icon: '🏛️', label: 'History & landmarks',
    words: /\b(?:memorial|monument|statue|church|cathedral|abbey|chapel|palace|castle|museum|gallery|arch\b|listed|historic|tower|theatre|hall\b|house\b|mansion|fort|ruin|temple|mosque|synagogue|cemetery|obelisk|column|cross\b|landmark|library|market|clock)/ },
  green: { icon: '🌳', label: 'Green & quiet',
    words: /\b(?:park\b|garden|gardens|common\b|heath|wood\b|woods|woodland|forest|nature reserve|meadow|green\b|arboretum|allotment|orchard|cemetery)/ },
  water: { icon: '🌊', label: 'Waterside',
    words: /\b(?:river|lake|canal|pond|reservoir|dock|pier|beach|bridge|fountain|waterfall|harbour|harbor|marina|lido|wharf|quay|embankment|weir|lock\b|stream|brook|bay\b|coast)/ },
  shopping: { icon: '', label: 'Shopping streets',
    words: /\b(?:shopping|shop\b|shops\b|store\b|market|marketplace|arcade|department store|high street|mall\b|bazaar|souk|street\b|boulevard|avenue\b|galleria|emporium|food hall)/ },
  views: { icon: '🏞️', label: 'Views & scenery',
    words: /\b(?:hill|viewpoint|view\b|summit|peak|cliff|observatory|tower|lookout|mount\b|ridge|beacon|promenade|terrace)/ },
};
// things with articles that aren't nice to walk to
const NOT_A_PLACE = /station|hotel|club\b|company|school|college|university|street\b|road\b|junction|movement|constituency|ward\b|district|neighbourhood|area of|suburb|borough|restaurant|shop\b|store\b|bank\b|office|embassy|hospital|airport|event\b|band\b|album|film|television|newspaper|organisation|organization|business|retailer|brand|apartment|residential|tunnel|motorway|railway|line\b|bus\b|parliament constituency|electoral/;
// articles about things that happened somewhere, not places you can see
const NOT_A_PLACE_EVENT = /incident|siege|attack|bombing|murder|riot|protest|robbery|crash|explosion|hostage|disaster|battle of|killing|shooting|fire of|\d{4} (in|event)|festival|parade|concert|game\b|match\b/;
const PREF_THEMES = { landmarks: ['history'], parks: ['green'], quiet: ['green'], water: ['water'], scenery: ['views', 'water'] };

// geosearch returns the nearest articles first, which in a city are all a few hundred metres away,
// so search from the start plus a ring of points further out and merge
async function wikiNearby(start, radiusM) {
  const ringR = Math.min(radiusM * 0.6, 3500);
  const centres = [start];
  if (ringR > 700) for (let b = 0; b < 360; b += 60) centres.push(offset(start, ringR, b));
  const each = Math.min(10000, Math.max(800, ringR * 0.9, centres.length === 1 ? radiusM : 0));
  const lists = [], began = Date.now();
  let failed = 0;
  for (const c of centres) {
    if (Date.now() - began > 10000) { failed++; break; } // don't keep people waiting: use what we have
    lists.push(await wikiAround(c, each).catch(() => { failed++; return []; }));
  } // one at a time: Wikipedia asks for serial requests
  const byId = new Map();
  for (const p of lists.flat()) if (!byId.has(p.id)) byId.set(p.id, { ...p, distanceM: Math.round(dist(start, [p.lat, p.lon])) });
  const out = [...byId.values()].filter(p => p.distanceM <= radiusM * 1.1);
  out.partial = failed > 0; // Wikipedia was busy: the list may be missing places
  return out;
}
async function wikiGet(q, what) {
  for (let attempt = 0; attempt < 4; attempt++) {
    await wikiTurn();
    const r = await fetch(`${WIKI}?${q}`, { headers: { 'User-Agent': UA, 'Api-User-Agent': UA }, signal: AbortSignal.timeout(12000) }).catch(err => ({ ok: false, status: 'network ' + err.message }));
    if (r.ok) return r.json();
    console.log(`[explore] wikipedia ${what} attempt ${attempt + 1}: HTTP ${r.status}`);
    if (r.status !== 429 && !(r.status >= 500) && !String(r.status).startsWith('network')) break;
    await new Promise(res => setTimeout(res, 1500 * (attempt + 1))); // asked to slow down: back off
  }
  throw new Error('Place info is busy');
}
// space Wikipedia requests out across the whole server (all users), ~4 per second at most
let wikiNext = 0;
function wikiTurn() {
  const now = Date.now(), at = Math.max(now, wikiNext);
  wikiNext = at + 250;
  return new Promise(r => setTimeout(r, at - now));
}
async function wikiAround([lat, lon], radiusM) {
  const r = Math.min(10000, Math.max(500, Math.round(radiusM)));
  const key = `w4|${lat.toFixed(3)}|${lon.toFixed(3)}|${Math.round(r / 500)}`;
  return cached(key, 3 * 864e5, async () => {
    const q = new URLSearchParams({ action: 'query', format: 'json', generator: 'geosearch', ggscoord: `${lat}|${lon}`, ggsradius: String(r), ggslimit: '400',
      prop: 'coordinates|description|extracts|pageimages|info', exintro: '1', explaintext: '1', exsentences: '2', exlimit: '20', colimit: 'max', piprop: 'thumbnail', pithumbsize: '640', pilimit: '50' });
    let res;
    for (let attempt = 0; attempt < 3; attempt++) {
      await wikiTurn();
      res = await fetch(`${WIKI}?${q}`, { headers: { 'User-Agent': UA, 'Api-User-Agent': UA }, signal: AbortSignal.timeout(12000) });
      if (res.status !== 429) break;
      await new Promise(r => setTimeout(r, 2000 * (attempt + 1))); // asked to slow down: back off
    }
    if (!res.ok) throw new Error('Place info is busy (' + res.status + ')');
    const pages = Object.values((await res.json()).query?.pages || {});
    return pages.filter(p => p.coordinates?.[0]).map(p => {
      // the short description ("Statue by Antonio Canova", "Park in London") says what a thing is far more
      // reliably than its title ("25 Park Lane" is a building, not a park)
      const desc = (p.description || "").toLowerCase();
      // descriptions read "<what it is> in/on/at <where>": theme on the "what", not the "where"
      // ("War memorial on Hyde Park Corner" is a memorial, not a park)
      const what = desc.split(/\s(?:in|on|at|near|of|by|beside|within|formerly|located|off)\s/)[0];
      const text = what || p.title.toLowerCase();
      const themes = Object.keys(THEMES).filter(t => THEMES[t].words.test(text));
      const pos = [p.coordinates[0].lat, p.coordinates[0].lon];
      return { id: 'w' + p.pageid, name: p.title, lat: pos[0], lon: pos[1], kind: p.description || '', themes, img: p.thumbnail?.source || '', len: p.length || 0,
        about: (p.extract || '').replace(/\s+/g, ' ').replace(/\s*\([^)]*\)/g, '').trim().slice(0, 320),
        // streets and shops are normally skipped, except when they're what shopping routes are about
        skip: (NOT_A_PLACE.test(desc) && !themes.includes("shopping")) || /restaurant|hotel|station|bank\b|office|embassy|hospital/.test(desc) && themes.includes("shopping") || NOT_A_PLACE_EVENT.test(desc) || /formerly|former |demolished|destroyed|defunct|no longer|lost /.test(desc) || /^\d/.test(p.title) || /^(list|lists|outline|index) of/i.test(p.title) || /embassy|high commission|consulate|headquarters of/i.test(p.title) };
    }).filter(p => !p.skip && p.themes.length);
  });
}

// Nominatim fills gaps (e.g. small parks without Wikipedia articles)
async function osmThemed(start, theme, radiusM) {
  const phrases = { green: ['[park]', '[garden]'], water: ['[lake]', '[river]'], views: ['[viewpoint]'], history: ['[monument]', '[memorial]'], shopping: ['[marketplace]', '[mall]', '[department store]'] }[theme] || [];
  return (await placesFor(start, phrases, radiusM)).map(p => ({ ...p, themes: [theme], about: '' }));
}

// order stops around the start so the loop doesn't cross itself
function orderAround(start, stops) {
  const ang = s => Math.atan2(s.lon - start[1], s.lat - start[0]);
  return [...stops].sort((a, b) => ang(a) - ang(b));
}
function straightLoop(start, stops) {
  const pts = [start, ...stops.map(s => [s.lat, s.lon]), start];
  let m = 0; for (let i = 1; i < pts.length; i++) m += dist(pts[i - 1], pts[i]);
  return m;
}
// choose 1–3 places of a theme whose loop is closest to the target length (favouring more, better-known places)
// 0–3: how well known a place is (Wikipedia article length, plus a photo)
const fame = p => Math.min(2, (p.len || 0) / 30000) + (p.img ? 1 : 0);
function pickStops(start, pool, targetM, used, wiggle = 1.3) { // wiggle: how much longer real paths are than straight lines
  // places at a sensible spread of distances for this length (not just the nearest few)
  const ideal = targetM / (2 * Math.PI) * 1.4;
  const cands = pool.filter(p => !used.has(p.id) && p.distanceM > Math.max(120, targetM * 0.06) && p.distanceM < targetM * 0.5)
    // favour well-known places (long Wikipedia article, a photo), then a sensible distance
    .sort((a, b) => fame(b) - fame(a) || Math.abs(a.distanceM - ideal) - Math.abs(b.distanceM - ideal)).slice(0, 16);
  let best = null, bestScore = Infinity;
  const consider = set => {
    const ordered = orderAround(start, set);
    const err = Math.abs(straightLoop(start, ordered) * wiggle - targetM) / targetM;
    const score = err - set.length * 0.06 - set.filter(s => s.kind).length * 0.02 - set.reduce((t, s) => t + fame(s), 0) * 0.04;
    if (err < 0.45 && score < bestScore) { best = ordered; bestScore = score; }
  };
  for (let i = 0; i < cands.length; i++) {
    consider([cands[i]]);
    for (let j = i + 1; j < cands.length; j++) {
      if (dist([cands[i].lat, cands[i].lon], [cands[j].lat, cands[j].lon]) < 80) continue; // basically the same spot
      consider([cands[i], cands[j]]);
      for (let k = j + 1; k < Math.min(cands.length, 10); k++) consider([cands[i], cands[j], cands[k]]);
    }
  }
  return best;
}

async function suggest({ start, activity, distanceKm, prefs }) {
  const targetM = distanceKm * 1000;
  const radius = Math.min(Math.max(targetM / 2.2, 800), 10000);
  let themes = [...new Set((prefs.length ? prefs : ['landmarks', 'parks', 'water']).flatMap(p => PREF_THEMES[p] || []))];
  if (!themes.length) themes = ['history', 'green', 'water'];

  let places = [];
  try { places = await wikiNearby(start, radius); } catch { /* fall back to OpenStreetMap below */ }
  for (const t of themes) {
    if (places.filter(p => p.themes.includes(t) && p.distanceM < targetM * 0.55).length < 2) {
      try { places = places.concat(await osmThemed(start, t, radius)); } catch { /* ignore */ }
    }
  }

  // one option per theme, plus a "best of the area" mix, each through different places
  const plans = [], used = new Set();
  const pools = themes.map(t => ({ key: t, ...THEMES[t], pool: places.filter(p => p.themes.includes(t)) }));
  if (themes.length < 3) pools.push({ key: 'mix', icon: '✨', label: 'Best of the area', pool: places.filter(p => p.kind) });
  const routeVia = stops => route([start, ...stops.map(s => [s.lat, s.lon]), start], ['', ...stops.map(s => s.name), '']);
  for (const t of pools.slice(0, 4)) {
    let stops = pickStops(start, t.pool, targetM, used);
    if (!stops) continue;
    try {
      let rt = await routeVia(stops);
      // real paths are rarely 1.3× the straight line: measure it, then pick again with the true figure
      if (Math.abs(rt.distanceM - targetM) / targetM > 0.15) {
        const wiggle = rt.distanceM / straightLoop(start, stops);
        const again = pickStops(start, t.pool, targetM, used, wiggle);
        if (again && again.map(s => s.id).join() !== stops.map(s => s.id).join()) {
          const rt2 = await routeVia(again);
          if (Math.abs(rt2.distanceM - targetM) < Math.abs(rt.distanceM - targetM)) { stops = again; rt = rt2; }
        }
      }
      if (Math.abs(rt.distanceM - targetM) / targetM > 0.4) continue; // couldn't get near the distance asked for
      stops.forEach(s => used.add(s.id));
      plans.push({ theme: t, stops, rt });
    } catch { /* skip plans the router can't serve */ }
  }
  // always have something: a shaped loop of the right length
  const bearing = Math.floor(Math.random() * 360);
  if (plans.length < 2) {
    try {
      let rt = await route([start, ...loopWaypoints(start, targetM, bearing), start]);
      if (Math.abs(rt.distanceM - targetM) / targetM > 0.2) rt = await route([start, ...loopWaypoints(start, targetM * (targetM / rt.distanceM), bearing), start]);
      plans.push({ theme: { key: 'loop', icon: '🔁', label: 'Simple loop' }, stops: [], rt });
    } catch { /* ignore */ }
  }

  const options = [];
  for (const plan of plans) {
    {
      const rt = plan.rt;
      const names = plan.stops.map(s => s.name);
      options.push({
        id: 0, theme: plan.theme.key, themeLabel: plan.theme.label,
        title: names.length ? (names.length > 2 ? `${names.slice(0, 2).join(', ')} & more` : names.join(' & ')) : `${(rt.distanceM / 1000).toFixed(1)} km loop from here`,
        kind: 'loop', stops: plan.stops.map(({ id, name, lat, lon, kind, about, img }) => ({ id, name, lat, lon, kind, about, img: img || '' })), ...rt,
      });
    }
  }
  if (!options.length) throw new Error('Could not plan a route here right now. Please try again in a minute.');
  await fillAbout(options.flatMap(o => o.stops));
  // the themes they asked for first, then the bonus mix, then a plain loop
  const rank = o => (o.theme === 'loop' ? 2 : o.theme === 'mix' ? 1 : 0);
  options.sort((a, b) => rank(a) - rank(b) || Math.abs(a.distanceM - targetM) - Math.abs(b.distanceM - targetM));
  options.forEach((o, i) => { o.id = i + 1; });
  return { activity, targetM, themes, matchedPlaces: places.length, options };
}

// summaries for the places a route actually passes (the nearby search only includes 20 per request)
async function fillAbout(stops) {
  const need = [...new Set(stops.filter(s => (!s.about || !s.img) && /^w\d+$/.test(s.id || "")).map(s => s.id.slice(1)))].slice(0, 20);
  if (!need.length) return;
  try {
    const q = new URLSearchParams({ action: "query", format: "json", pageids: need.join("|"), prop: "extracts|pageimages", exintro: "1", explaintext: "1", exsentences: "2", exlimit: "20", piprop: "thumbnail", pithumbsize: "640", pilimit: "20" });
    const key = "x2|" + need.join("|");
    const pages = await cached(key, 7 * 864e5, async () => (await wikiGet(q, 'stop details')).query?.pages || {});
    for (const s of stops) {
      const p = pages[s.id?.slice(1)];
      if (p?.extract && !s.about) s.about = p.extract.replace(/\s+/g, " ").replace(/\s*\([^)]*\)/g, "").trim().slice(0, 320);
      if (p?.thumbnail?.source && !s.img) s.img = p.thumbnail.source;
    }
  } catch (err) { console.log('[explore] stop details failed: ' + err.message); }
}

// every route gets a cover photo: one of its own stops, or else a well-known place near the far end of the route
async function photosNear([lat, lon], radiusM = 900) {
  const key = `p|${lat.toFixed(3)}|${lon.toFixed(3)}|${radiusM}`;
  return cached(key, 7 * 864e5, async () => {
    const q = new URLSearchParams({ action: 'query', format: 'json', generator: 'geosearch', ggscoord: `${lat}|${lon}`, ggsradius: String(radiusM), ggslimit: '50',
      prop: 'pageimages|info|description', piprop: 'thumbnail', pithumbsize: '640', pilimit: '50' });
    return Object.values((await wikiGet(q, 'photos')).query?.pages || {})
      .filter(p => p.thumbnail?.source && !/^(list|lists|outline|index) of/i.test(p.title) && !/school|academy|college\b|hospital|prison|surgery|clinic/i.test(p.title + " " + (p.description || "")) && !/\b(born|died|politician|footballer|singer|actor|actress|writer|company|band)\b/i.test(p.description || '')
        && !/\.svg|logo|map|flag|coat_of_arms/i.test(p.thumbnail.source))
      .map(p => ({ name: p.title, img: p.thumbnail.source, len: p.length || 0 }))
      .sort((a, b) => b.len - a.len);
  });
}
async function addCovers(start, options) {
  const used = new Set(options.flatMap(o => o.stops.filter(s => s.img).slice(0, 1).map(s => s.img)));
  for (const o of options) {
    if (o.stops.some(s => s.img)) continue;
    // the point of the route furthest from the start: the "destination" view of a loop
    const far = (o.line || []).reduce((best, p) => (dist(start, p) > best.d ? { p, d: dist(start, p) } : best), { p: start, d: -1 }).p;
    try {
      let list = await photosNear(far, 900);
      if (!list.length) list = await photosNear(far, 3000);
      const pick = list.find(p => !used.has(p.img)) || list[0];
      if (pick) { o.cover = { img: pick.img, name: pick.name }; used.add(pick.img); }
    } catch (err) { console.log('[explore] cover photo failed: ' + err.message); }
  }
  // anything still without a photo: a well-known place near the start
  if (options.some(o => !o.cover && !o.stops.some(s => s.img))) {
    try {
      const near = await nearbyPhotos(start);
      for (const o of options) if (!o.cover && !o.stops.some(s => s.img) && near.length) { const p = near.find(x => !used.has(x.img)) || near[0]; o.cover = { img: p.img, name: p.name }; used.add(p.img); }
    } catch { /* ignore */ }
  }
}
const hasPhotos = res => (res.options || []).every(o => o.cover || o.stops.some(s => s.img));

// ---------- Explore categories: several ready-made routes from where you are ----------
const CATEGORIES = {
  landmarks: { label: "Landmarks", themes: ["history"] },
  nature: { label: "Nature", themes: ["green", "water", "views"] }, // parks, gardens, rivers, lakes, viewpoints and hills
  shopping: { label: "Shopping streets", themes: ["shopping"] },
  quiet: { label: "Quiet roads", themes: ["green"], quiet: true },
};
// distance bands people can pick, and the route lengths offered inside each
const BANDS = { "1-3": [1.2, 1.8, 2.4, 3], "3-6": [3, 4, 5, 6], "6-15": [7, 9, 12, 15] };
async function byCategory({ start, activity, category, band, page = 0, usedIds = [] }) {
  const cat = CATEGORIES[category] || CATEGORIES.landmarks;
  const lengths = BANDS[band] || BANDS["3-6"];
  const radius = Math.min(Math.max((lengths[lengths.length - 1] * 1000) / 2.2, 800), 10000);
  let places = [], partial = false;
  try { places = await wikiNearby(start, radius); partial = !!places.partial; } catch { partial = true; }
  let pool = places.filter(p => p.themes.some(t => cat.themes.includes(t)));
  if (category === "shopping") {
    // markets, arcades, department stores and high streets first; ordinary streets only if there aren't enough
    const strong = pool.filter(p => /shopping|market|arcade|department store|high street|mall\b|bazaar|souk|shop\b|store\b|food hall|galleria/.test((p.kind || "").toLowerCase() + " " + p.name.toLowerCase()));
    if (strong.length >= 3) pool = strong;
  }
  // the old Scenic, Parks and Waterside categories are now one: Nature
  if (pool.length < 4) for (const t of cat.themes) { try { pool = pool.concat(await osmThemed(start, t, radius)); } catch { /* ignore */ } }
  const routeVia = stops => route([start, ...stops.map(s => [s.lat, s.lon]), start], ["", ...stops.map(s => s.name), ""]);
  const shaped = async (targetM, bearing) => {
    let rt = await route([start, ...loopWaypoints(start, targetM, bearing), start]);
    if (Math.abs(rt.distanceM - targetM) / targetM > 0.35) rt = await route([start, ...loopWaypoints(start, targetM * (targetM / rt.distanceM), bearing), start]);
    return rt;
  };
  // choose places for every length first (each length gets different places), then plan the routes together
  // "Load more" (page 1, 2…): different places and different directions from the earlier pages
  const used = new Set(usedIds), plans = [];
  lengths.forEach((km, i) => {
    const targetM = km * 1000;
    // quiet roads: alternate simple loops through back streets with loops via green spaces
    // quiet roads: loops through back streets in different directions (no landmark or park stops)
    const stops = cat.quiet ? null : pickStops(start, pool, targetM, used) || (page ? null : pickStops(start, pool, targetM, new Set()));
    if (stops) stops.forEach(s => used.add(s.id));
    plans.push({ km, targetM, stops, bearing: (i * 97 + 40 + page * 151) % 360 });
  });
  const options = (await Promise.all(plans.map(async p => {
    try {
      let rt = p.stops ? await routeVia(p.stops) : await shaped(p.targetM, p.bearing);
      if (p.stops && Math.abs(rt.distanceM - p.targetM) / p.targetM > 0.15) {
        const again = pickStops(start, pool, p.targetM, new Set(), rt.distanceM / straightLoop(start, p.stops));
        if (again) { const rt2 = await routeVia(again); if (Math.abs(rt2.distanceM - p.targetM) < Math.abs(rt.distanceM - p.targetM)) { p.stops = again; rt = rt2; } }
      }
      // too far off the length? use a simple loop of the right size instead
      if (Math.abs(rt.distanceM - p.targetM) / p.targetM > 0.4) { p.stops = null; rt = await shaped(p.targetM, p.bearing); }
      const names = (p.stops || []).map(s => s.name.replace(/,\s.*$/, "")); // "Statue of X, London" → "Statue of X"
      return { id: 0, theme: category, themeLabel: cat.label, kind: "loop",
        title: names.length ? (names.length > 2 ? `${names.slice(0, 2).join(", ")} & more` : names.join(" & ")) : (cat.quiet ? `Quiet loop to the ${['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'][Math.round(p.bearing / 45) % 8]}` : `${(rt.distanceM / 1000).toFixed(1)} km loop`),
        stops: (p.stops || []).map(({ id, name, lat, lon, kind, about, img }) => ({ id, name, lat, lon, kind, about, img: img || '' })), ...rt };
    } catch { return null; }
  }))).filter(Boolean);
  if (!options.length) throw new Error("Could not plan routes here right now. Please try again in a minute.");
  // drop near-duplicates (same length and same places)
  const seen = new Set();
  const unique = options.filter(o => { const k = Math.round(o.distanceM / 500) + "|" + o.stops.map(s => s.id).join(","); if (seen.has(k)) return false; seen.add(k); return true; });
  await fillAbout(unique.flatMap(o => o.stops));
  await addCovers(start, unique);
  unique.sort((a, b) => a.distanceM - b.distanceM).forEach((o, i) => { o.id = i + 1; });
  return { category, label: cat.label, activity, band, page, matchedPlaces: pool.length, options: unique, partial,
    usedIds: [...new Set([...usedIds, ...unique.flatMap(o => o.stops.map(s => s.id))])] };
}

// a handful of places genuinely worth the trip: notable (photo, proper write-up, a real landmark),
// not on your doorstep, and spread out rather than five things on the same street
const GREAT = /cathedral|palace|castle|abbey|basilica|monument|museum|gallery|tower|bridge|lighthouse|fort|fortress|ruins?\b|viewpoint|observatory|hill|summit|lake|harbou?r|pier|square|plaza|gardens?\b|park\b|statue|memorial|temple|shrine|mosque|church|opera|theatre|stadium|market|landmark|amphitheatre|arch\b|gate\b|column/;
const MINOR = /plaque|grave|tomb|house in|building in|office|street|road|apartment|residence|listed building|pub\b|school|bus|station|car park|sculpture by|mural/;
async function landmarks(start, radiusM, minM = 600) {
  let list = [];
  try { list = (await wikiNearby(start, radiusM)).filter(p => p.themes.some(t => ['history', 'views', 'water', 'green'].includes(t))); } catch { /* fall back */ }
  if (list.length < 5) {
    try { list = list.concat((await placesFor(start, LANDMARK_QUERIES, radiusM)).map(p => ({ ...p, about: '' }))); } catch { /* ignore */ }
  }
  const seen = new Set();
  const score = p => {
    const k = (p.kind || '').toLowerCase();
    return (p.img ? 4 : 0) + (GREAT.test(k) || GREAT.test(p.name.toLowerCase()) ? 3 : 0) - (MINOR.test(k) ? 4 : 0)
      + ((p.about || '').length > 140 ? 1 : 0) + (p.themes?.includes('views') ? 1 : 0)
      + Math.min(8, Math.floor((p.len || 0) / 12000)); // long Wikipedia articles = famous places
  };
  let pool = list.filter(p => p.distanceM >= minM && p.distanceM <= radiusM && !seen.has(p.name) && seen.add(p.name));
  pool = pool.sort((a, b) => score(b) - score(a)).slice(0, 20);
  await fillAbout(pool); // also brings in photos
  pool.sort((a, b) => score(b) - score(a) || a.distanceM - b.distanceM);
  const picks = [];
  for (const p of pool) {
    if (score(p) < 4) continue; // only places with a photo or that are clearly landmarks
    if (picks.some(q => dist([q.lat, q.lon], [p.lat, p.lon]) < 400)) continue; // spread them out
    picks.push(p);
    if (picks.length === 5) break;
  }
  return picks.sort((a, b) => a.distanceM - b.distanceM)
    .map(({ id, name, lat, lon, kind, about, distanceM, img }) => ({ id, name, lat, lon, kind, about, distanceM, img: img || "" }));
}

// very public places to meet strangers at: well-known landmarks, squares, park gates, stations, big churches…
const PUBLIC_OK = /\b(square|plaza|park|gardens?|common|green|station|cathedral|church|abbey|museum|gallery|monument|statue|fountain|tower|bridge|pier|market|landmark|memorial|arch|gate|theatre|library|town hall|city hall|castle|palace|stadium|centre|center|lake|harbou?r|promenade|beach|quay|wharf|clock tower)\b/i;
async function meetingSpots(start) {
  let list = [];
  for (const r of [1200, 2500, 4000]) {
    try { list = await landmarks(start, r, 0); } catch { list = []; }
    list = list.filter(p => PUBLIC_OK.test((p.kind || '') + ' ' + p.name));
    if (list.length >= 3) break;
  }
  return list.slice(0, 6);
}

async function toPlace(start, place, roundTrip) {
  const dest = [place.lat, place.lon];
  const rt = await route(roundTrip ? [start, dest, start] : [start, dest], ["", place.name, ""]);
  return { id: 1, kind: roundTrip ? "there-and-back" : "one-way", themeLabel: roundTrip ? "There and back" : "One way", title: `${roundTrip ? "There and back to" : "To"} ${place.name}`, stops: [{ name: place.name, lat: place.lat, lon: place.lon, kind: place.kind || "", about: place.about || "", img: place.img || "" }], ...rt };
}

// a loop from the start that calls in at one place (a partner café, shop or museum) and comes back a different way
async function viaPlaceLoop(start, place) {
  const dest = [place.lat, place.lon], d = dist(start, dest);
  const toRad = x => x * Math.PI / 180;
  const y = Math.sin(toRad(dest[1] - start[1])) * Math.cos(toRad(dest[0]));
  const x = Math.cos(toRad(start[0])) * Math.sin(toRad(dest[0])) - Math.sin(toRad(start[0])) * Math.cos(toRad(dest[0])) * Math.cos(toRad(dest[1] - start[1]));
  const bearing = (Math.atan2(y, x) * 180 / Math.PI + 360) % 360;
  const mid = offset(start, d * 0.5, bearing), side = offset(mid, Math.max(250, d * 0.4), bearing + 90);
  let rt;
  try { rt = await route([start, dest, side, start], ['', place.name, '', '']); }
  catch { rt = await route([start, dest, start], ['', place.name, '']); }
  if (rt.distanceM > d * 4.2) rt = await route([start, dest, start], ['', place.name, '']); // the detour got silly: just there and back
  return { id: 1, kind: 'loop', title: `Loop via ${place.name}`, stops: [{ name: place.name, lat: place.lat, lon: place.lon, kind: place.kind || '', about: '', img: place.img || '' }], ...rt };
}

async function geocode(q) {
  const rows = await cached('g|' + q.toLowerCase(), 3600e3, () => nominatim(`/search?q=${encodeURIComponent(q)}&format=jsonv2&limit=5`));
  return rows.map(r => ({ name: r.display_name, lat: Number(r.lat), lon: Number(r.lon) }));
}

// start gathering places for an area in the background, so "Suggest routes" is quick when tapped
function warm(start, distanceKm) {
  const radius = Math.min(Math.max(distanceKm * 1000 / 2.2, 800), 10000);
  wikiNearby(start, radius).catch(() => {});
}

// photos of well-known places around a point, shown instantly while routes are being planned
async function nearbyPhotos(start) {
  let list = [];
  try { list = await photosNear(start, 1500); } catch { /* ignore */ }
  if (list.length < 4) { try { list = list.concat(await photosNear(start, 4000)); } catch { /* ignore */ } }
  const seen = new Set();
  return list.filter(p => !seen.has(p.img) && seen.add(p.img)).slice(0, 8).map(({ name, img }) => ({ name, img }));
}
// keep finished lookups (places, photos, routes) across restarts, so a redeploy doesn't make Explore slow again
function snapshot() {
  const out = [];
  for (const [k, e] of cache) if (e.done && Date.now() - e.at < e.ttl) out.push([k, e.at, e.ttl, e.data]);
  return out.slice(-2500);
}
function restore(rows) {
  for (const [k, at, ttl, data] of rows || []) {
    if (Date.now() - at >= ttl) continue;
    cache.set(k, { at, ttl, data, done: true, value: Promise.resolve(data) });
  }
}
module.exports = { viaPlaceLoop, meetingSpots, snapshot, restore, suggest, byCategory, CATEGORIES, BANDS, landmarks, toPlace, geocode, dist, warm, nearbyPhotos, hasPhotos };

// start-up check: can this server reach Wikipedia and get place photos? (written to the log)
module.exports.selfCheck = async () => {
  const t0 = Date.now();
  try {
    const q = new URLSearchParams({ action: 'query', format: 'json', generator: 'geosearch', ggscoord: '51.5007|-0.1246', ggsradius: '1000', ggslimit: '20',
      prop: 'pageimages', piprop: 'thumbnail', pithumbsize: '640', pilimit: '20' });
    const r = await fetch(`${WIKI}?${q}`, { headers: { 'User-Agent': UA, 'Api-User-Agent': UA }, signal: AbortSignal.timeout(12000) });
    const body = await r.text();
    let pages = [], withImg = 0;
    try { pages = Object.values(JSON.parse(body).query?.pages || {}); withImg = pages.filter(p => p.thumbnail).length; } catch { /* not JSON */ }
    const sample = pages.find(p => p.thumbnail)?.thumbnail.source || '';
    let imgStatus = '-';
    if (sample) { try { imgStatus = (await fetch(sample, { method: 'HEAD', headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(8000) })).status; } catch (e) { imgStatus = 'err ' + e.message; } }
    console.log(`[explore check] wikipedia HTTP ${r.status}, ${pages.length} places, ${withImg} with photos, photo HTTP ${imgStatus}, ${Date.now() - t0} ms${r.ok ? '' : ' body: ' + body.slice(0, 200)}`);
  } catch (e) { console.log(`[explore check] failed: ${e.message}`); }
  try {
    const t1 = Date.now();
    const r = await fetch(`${OSRM}/-0.1246,51.5007;-0.1200,51.5030?overview=false`, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(15000) });
    const body = await r.text();
    console.log(`[explore check] route planner HTTP ${r.status}, ${Date.now() - t1} ms: ${body.slice(0, 120).replace(/\s+/g, ' ')}`);
  } catch (err) { console.log(`[explore check] route planner failed: ${err.message}`); }
  try {
    const t2 = Date.now();
    const v = await routeValhalla([[51.5560, -0.1780], [51.5605, -0.1640], [51.5560, -0.1780]], ['', 'test', '']);
    console.log(`[explore check] backup planner OK: ${v.distanceM} m, ${v.steps.length} steps, ${Date.now() - t2} ms`);
  } catch (err) { console.log(`[explore check] backup planner failed: ${err.message}`); }
};
module.exports.routeValhalla = routeValhalla; // used by tests

module.exports.route = route; // used to put sample routes on real streets
