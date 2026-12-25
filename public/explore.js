/* Explore: pick a category (landmarks, nature, shopping streets, quiet roads…) and get several
   ready-made routes from where you are, through real local places. Follow one with a map and spoken
   directions, or host it as an event. Uses helpers from app.js, map.js and guide.js. */
'use strict';

const EXPLORE_CATS = [ // key, icon, name, colour, the mood of the page, a photo that sets the scene (Wikimedia Commons)
  ['picks', 'heart', 'Recommended by others nearby', '#9a6a12', 'Loved by people near you', 'https://thumb.wikimedia.org/wikipedia/commons/thumb/7/70/Autumn_leaves_in_Linn_Park%2C_Glasgow.jpg/960px-Autumn_leaves_in_Linn_Park%2C_Glasgow.jpg'],
  ['offers', 'gift', 'Offers', '#8a4b2a', 'Treat yourself on the way', 'https://thumb.wikimedia.org/wikipedia/commons/thumb/4/49/A_person_holds_a_cup_of_cappuccino_featuring_intricate_latte_art%2C_sitting_at_a_caf%C3%A9_table.jpg/960px-A_person_holds_a_cup_of_cappuccino_featuring_intricate_latte_art%2C_sitting_at_a_caf%C3%A9_table.jpg'],
  ['landmarks', 'landmark', 'Landmarks', '#7d6640', 'History and famous sights', 'https://thumb.wikimedia.org/wikipedia/commons/thumb/6/6b/Palace_of_Westminster_London_2023_01.jpg/960px-Palace_of_Westminster_London_2023_01.jpg'],
  ['nature', 'tree', 'Nature', '#3f6b34', 'Fresh air, trees and water', 'https://thumb.wikimedia.org/wikipedia/commons/thumb/4/45/Woodland_path_in_Easton_Lodge_Gardens%2C_Little_Easton%2C_Essex%2C_England_04.jpg/960px-Woodland_path_in_Easton_Lodge_Gardens%2C_Little_Easton%2C_Essex%2C_England_04.jpg'],
  ['shopping', 'bag', 'Shopping streets', '#3d5a73', 'Browse, stroll and window-shop', 'https://thumb.wikimedia.org/wikipedia/commons/thumb/7/72/Rue_du_Petit-Champlain_in_Quebec_City%2C_a_pedestrian_shopping_street.jpg/960px-Rue_du_Petit-Champlain_in_Quebec_City%2C_a_pedestrian_shopping_street.jpg'],
  ['quiet', 'leaf', 'Quiet roads', '#3e6b66', 'Peaceful back streets, fewer cars', 'https://thumb.wikimedia.org/wikipedia/commons/thumb/1/16/Canal_and_towpath_-_geograph.org.uk_-_6406956.jpg/960px-Canal_and_towpath_-_geograph.org.uk_-_6406956.jpg'],
];
const catInfo = c => EXPLORE_CATS.find(x => x[0] === c) || EXPLORE_CATS[2];
const catColor = c => (EXPLORE_CATS.find(x => x[0] === c) || [])[3] || '#8b5cf6';
// a big drawing of the route's shape, used as a cover when there's no photo
function coverArt(pts, w = 320, h = 170) {
  if (!pts || pts.length < 2) return '';
  pts = pts.filter((_, i) => i % Math.max(1, Math.ceil(pts.length / 120)) === 0);
  const k = Math.cos(pts[0][0] * Math.PI / 180);
  const xs = pts.map(p => p[1] * k), ys = pts.map(p => -p[0]);
  const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
  const pad = 26, s = Math.min((w - pad * 2) / ((maxX - minX) || 1), (h - pad * 2) / ((maxY - minY) || 1));
  const ox = (w - (maxX - minX) * s) / 2, oy = (h - (maxY - minY) * s) / 2;
  const d = xs.map((x, i) => `${(ox + (x - minX) * s).toFixed(1)},${(oy + (ys[i] - minY) * s).toFixed(1)}`).join(' ');
  const [sx, sy] = d.split(' ')[0].split(',');
  return `<svg viewBox="0 0 ${w} ${h}" preserveAspectRatio="xMidYMid meet" aria-hidden="true">
    <polyline points="${d}" fill="none" stroke="rgba(0,0,0,.18)" stroke-width="9" stroke-linecap="round" stroke-linejoin="round"/>
    <polyline points="${d}" fill="none" stroke="#fff" stroke-width="4.5" stroke-linecap="round" stroke-linejoin="round"/>
    <circle cx="${sx}" cy="${sy}" r="6" fill="#fff"/></svg>`;
}
// ---- remembered results, so Explore opens instantly ----
const exKey = (act, cat, band, s) => `${act}|${cat}|${band}|${s.lat.toFixed(4)},${s.lon.toFixed(4)}`;
const spotKey = s => `${s.lat.toFixed(3)},${s.lon.toFixed(3)}`;
const xStore = {
  get(k, maxAgeMs) { try { const v = JSON.parse(localStorage.getItem('pm:x:' + k)); return v && Date.now() - v.at < maxAgeMs ? v : null; } catch { return null; } },
  set(k, data) {
    try {
      localStorage.setItem('pm:x:' + k, JSON.stringify({ at: Date.now(), data }));
      const idx = (JSON.parse(localStorage.getItem('pm:x:index') || '[]')).filter(x => x !== k); idx.push(k);
      while (idx.length > 40) localStorage.removeItem('pm:x:' + idx.shift()); // keep the 40 most recent
      localStorage.setItem('pm:x:index', JSON.stringify(idx));
    } catch { /* storage full or blocked: just don't remember */ }
  },
};
const coverOf = o => (o.stops || []).find(s => s.img)?.img || o.cover?.img || '';
const preloadImgs = urls => urls.filter(Boolean).slice(0, 4).forEach(u => { const i = new Image(); i.decoding = 'async'; i.src = viaUs(sized(u, 500)); });
// get Explore ready before it's opened: your usual routes first (with their photos), then the other categories
let exPrefetching = false;
async function prefetchExplore() {
  if (exPrefetching || !currentUser) return;
  let start = store.get('pm:jStart', null);
  exPrefetching = true;
  if (!start?.lat) {
    // never explored on this device: start from the city on the account
    try {
      const { results } = await api('/explore/geocode?q=' + encodeURIComponent(currentUser.location));
      if (!results[0]) { exPrefetching = false; return; }
      start = { lat: results[0].lat, lon: results[0].lon, label: currentUser.location };
      store.set('pm:jStart', start); store.set('pm:jApprox', true);
    } catch { exPrefetching = false; return; }
  }
  const act = store.get('pm:jAct', 'walk'), band = store.get('pm:jBand', '1-3'), first = store.get('pm:jCat', 'landmarks');
  try {
    if (!xStore.get('ph|' + spotKey(start), 7 * 864e5)) {
      const { photos } = await api(`/explore/photos?lat=${start.lat}&lon=${start.lon}`);
      xStore.set('ph|' + spotKey(start), photos); preloadImgs(photos.slice(0, 4).map(p => p.img));
    }
    for (const [n, cat] of [first].entries()) { // just your usual category: be gentle on the free route planner
      const k = exKey(act, cat, band, start);
      const kept = xStore.get(k, 3600e3);
      if (kept && kept.data.every(o => coverOf(o))) continue;
      const res = await api('/explore/category', { lat: start.lat, lon: start.lon, activity: act, category: cat, band });
      if (res.options.every(o => coverOf(o))) xStore.set(k, res.options);
      if (n === 0) preloadImgs(res.options.map(coverOf));
    }
  } catch { /* try again next time */ }
  exPrefetching = false;
}
const photoOf = o => (o.stops || []).find(s => s.img)?.img || o.cover?.img || '';
// Wikimedia thumbnails come in standard widths (120, 250, 330, 500, 960…): small pictures get small files, which keeps phones fast
const sized = (u, w) => (u && /\/thumb\//.test(u) ? u.replace(/\/\d+px-([^/?]+)(\?.*)?$/, `/${w}px-$1`) : u);
// photos come through PaceMates' own address (/img), so nothing between you and the site can block them
const viaUs = u => u ? '/img?u=' + encodeURIComponent(u) : '';
const imgTag = (src, cls = '', w = 500) => src ? `<img class="${cls}" src="${esc(viaUs(sized(src, w)))}" alt="" loading="lazy" decoding="async" onerror="this.remove()">` : '';

function viewExplore() {
  if (!currentUser) return needSignIn('explore routes near you', '/explore');
  const J = {
    step: 'where',
    start: store.get('pm:jStart', null),            // { lat, lon, label }
    activity: store.get('pm:jAct', 'walk'),
    category: store.get('pm:jCat', 'landmarks'),
    band: store.get('pm:jBand', '1-3'),                // 1-3 / 3-6 / 6-15 km
    cache: {},                                       // category|activity|place → { options } or { error }
    options: [], chosen: 0, landmarks: null, err: '', approx: store.get('pm:jApprox', false),
  };
  let map = null, layers = [];
  const clearMap = () => { layers.forEach(l => l.remove()); layers = []; };
  const killMap = () => { map?.remove(); map = null; layers = []; };
  const estTime = m => fmtDur((m / 1000) * (J.activity === 'run' ? 6 : 12) * 60000); // ~10 km/h run, ~5 km/h walk
  const firstSentence = s => RouteGuide.firstSentence(s);
  const key = () => exKey(J.activity, J.category, J.band, J.start);
  // "1–3 km", or roughly the same in miles when that's the chosen unit
  const bandLabel = (lo, hi) => unit === "mi" ? `${+(lo / KM_PER_MI).toFixed(1)}–${+(hi / KM_PER_MI).toFixed(1)} mi` : `${lo}–${hi} km`;
  const catLabel = c => (EXPLORE_CATS.find(x => x[0] === c) || [])[2] || '';

  function render() {
    killMap();
    if (J.step === 'nav') return; // navigation renders itself
    let body = '';
    if (J.step === 'where' || !J.start) {
      body = `
        <h1>Explore</h1>
        <p class="muted">Ready-made routes right where you are: landmarks, nature, shopping streets and more.</p>
        <div class="card">
          <h3 style="margin-top:0">Where are you starting?</h3>
          <button class="btn big" id="useLoc">${ic('locate')} Use my current location</button>
          <form class="sharebox" id="placeForm" style="margin-top:12px"><input id="placeQ" placeholder="…or search for a place, e.g. Hyde Park, London"><button class="btn secondary">Search</button></form>
          <div id="placeResults"></div>
        </div>`;
    } else if (J.step === 'browse') {
      const res = J.cache[key()];
      const [, catIcon, , catCol, catMood, catPhoto] = catInfo(J.category);
      body = `
        <div class="exwrap" data-excat="${J.category}" style="--exc:${catCol}">
        <div class="exband">
        <img class="exband-photo" src="${esc(viaUs(catPhoto))}" alt="" decoding="async" fetchpriority="high">
        <span class="exband-shade"></span>
        <div class="exband-in">
        <span class="exmood">${ic(catIcon)} ${esc(catMood)}</span>
        <div class="exhead">
          <div><h1 style="margin:0">Explore</h1>
            <p class="muted small" style="margin:2px 0 0">${ic('pin')} From <b>${esc(J.start.label)}</b> · <a href="#" id="changeWhere">change</a></p>${J.approx ? `<button class="xnear" id="useHere">${ic('locate')} Use my exact location</button>` : ''}</div>
          <div class="segctl small" style="flex-shrink:0">
            <button class="chip ${J.activity === 'walk' ? 'on' : ''}" data-act="walk">Walk</button>
            <button class="chip ${J.activity === 'run' ? 'on' : ''}" data-act="run">Run</button>
          </div>
        </div>
        </div></div>
        <div class="catbar" role="tablist">${EXPLORE_CATS.map(([k, icon, label]) => `
          <button class="cat ${J.category === k ? 'on' : ''}" data-cat="${k}" role="tab" aria-selected="${J.category === k}" style="--cc:${catColor(k)}"><span class="cat-ic">${ic(icon)}</span><span>${label}</span></button>`).join('')}</div>
        ${J.category === 'picks' ? picksBody() : J.category === 'offers' ? offersBody() : `
        <div class="bandrow"><span class="muted small">Distance</span>
          <div class="segctl">${[["1-3", 1, 3], ["3-6", 3, 6], ["6-15", 6, 15]].map(([k, lo, hi]) => `<button class="chip ${J.band === k ? "on" : ""}" data-band="${k}">${bandLabel(lo, hi)}</button>`).join("")}</div></div>
        <div id="routeList">${
          !res ? '<div class="xgrid">' + Array.from({ length: 4 }, (_, i) => { const ph = (J.photos || [])[i];
              return `<div class="xcard skel" style="--cc:${catColor(J.category)}"><div class="xc-cover ${ph ? 'photo' : ''}"><div class="xc-art"></div>${ph ? imgTag(ph.img, 'xc-img') : ''}<span class="xc-shade"></span>
                <span class="xc-badge xc-finding"><i></i>Planning route</span>${ph ? `<b class="xc-title">Near ${esc(ph.name)}</b>` : ''}<span class="xc-shine"></span></div>
                <div class="xc-body"><div class="sk sk-line"></div></div></div>`; }).join('') + '</div>'
            + `<p class="muted small" style="text-align:center">Finding ${esc(catLabel(J.category).toLowerCase())} near you…</p>`
          : res.error ? `<div class="card xbusy">${ic('route')}<b>The route planner is busy right now</b><span class="muted small">Lots of people are planning routes. Give it a moment and try again.</span><button class="btn secondary" id="retry">Try again</button></div>`
          : '<div class="xgrid">' + (() => { const used = new Set(); return res.options.map((o, i) => {
              // a different cover photo for each card where possible
              const spare = (J.photos || []).find(p => !used.has(p.img)) || (J.photos || [])[i % Math.max(1, (J.photos || []).length)];
              const photo = (o.stops.find(s => s.img && !used.has(s.img)) || o.stops.find(s => s.img))?.img || o.cover?.img || spare?.img || ''; if (photo) used.add(photo);
              if (!coverOf(o) && spare) o.cover = { img: spare.img, name: spare.name }; // the journey page shows the same photo
              const thumbs = o.stops.filter(s => s.img).slice(0, 4);
              return `
            <div class="xcard" role="button" tabindex="0" data-opt="${i}" style="--cc:${catColor(J.category)}">
              <div class="xc-cover ${photo ? 'photo' : ''}">
                <div class="xc-art">${coverArt(o.line)}</div>
                ${imgTag(photo, 'xc-img')}
                <span class="xc-shade"></span>
                <span class="xc-badge">${fmtDist(o.distanceM / 1000, 1)} · ${estTime(o.distanceM)}</span>
                ${photo ? `<span class="xc-trace">${routeSvg(o.line.filter((_, k) => k % Math.max(1, Math.ceil(o.line.length / 60)) === 0), 46)}</span>` : ''}
                <b class="xc-title">${esc(o.title)}</b>
              </div>
              <div class="xc-body">
                ${thumbs.length ? `<span class="xc-thumbs">${thumbs.map(s => `<span>${imgTag(s.img, '', 120)}</span>`).join('')}</span>` : ''}
                <span class="xc-stops">${o.stops.length ? `<b>${o.stops.length} ${o.stops.length === 1 ? 'stop' : 'stops'}</b> · ${o.stops.map(s => esc(s.name.replace(/,\s.*$/, ''))).join(' · ')}` : (J.category === 'quiet' ? 'Back streets away from main roads' : 'A loop of the right length from your start')}</span>
              </div>
            </div>`; }).join(''); })() + '</div>'
            + (res.noMore ? `<p class="muted small" style="text-align:center;margin:14px 0 0">That's every ${esc(catLabel(J.category).toLowerCase())} route we can find from here. Try another distance or category.</p>`
              : `<div class="xmore"><button class="btn secondary" id="moreBtn" ${res.loadingMore ? 'disabled' : ''}>${res.loadingMore ? '<span class="spin"></span> Finding more routes…' : 'Load more routes'}</button></div>`)
        }</div>
        ${J.category === 'landmarks' && res && !res.error ? `
          <h2 class="h2row">Worth the trip <span class="muted small">Head to one place</span></h2>
          <div id="lmList">${J.landmarks === null ? '<p class="muted small">Loading nearby places…</p>'
            : J.landmarks.length ? `<div class="lmrow">${J.landmarks.slice(0, 12).map((l, i) => `
              <div class="lmtile">
                <div class="lm-pic">${l.img ? imgTag(l.img, '', 330) : `<span class="lm-noimg">${ic('landmark')}</span>`}<span class="lm-dist">${fmtDist(l.distanceM / 1000, 1)}</span></div>
                <b>${esc(l.name)}</b><span class="muted small lm-kind">${esc(l.kind || 'Landmark')}</span>
                <div class="lm-btns"><button data-lm="${i}" data-rt="0">One way</button><button data-lm="${i}" data-rt="1">There &amp; back</button></div>
              </div>`).join('')}</div>` : '<p class="muted small">No single landmarks found close by.</p>'}</div>` : ''}`}
        ${J.err ? `<p class="error">${esc(J.err)}</p>` : ''}
        </div>`;
    } else if (J.step === 'offer') {
      const { partner: pt, route: o } = J.offer;
      body = `
        <div class="xhero ${pt.photo ? 'photo' : ''}" style="--cc:${catColor('offers')};margin-top:6px"><div class="xc-art">${o ? coverArt(o.line, 360, 200) : ''}</div>${pt.photo ? `<img class="xc-img" src="${esc(viaUs(pt.photo))}" alt="" decoding="async">` : ''}<span class="xc-shade"></span>
          <button class="xback" id="backBtn" aria-label="Back to offers"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M15 5l-7 7 7 7"/></svg><span>Offers</span></button>
          <div class="xhero-txt"><span class="xc-pill">${ic('check')} PaceMates partner · ${esc(pt.kindLabel)}</span><h1>${esc(pt.name)}</h1>${pt.place?.address ? `<span class="of-addr">${ic('pin')} ${esc(pt.place.address)}</span>` : ''}</div></div>
        ${pt.sample ? '<p class="notice" style="margin-top:12px">Sample offer from a made-up business, to show how partner rewards work.</p>' : ''}
        <div class="of-coupon big"><span class="of-cic">${ic('gift')}</span><div><small>Your reward</small><b>${esc(pt.offer)}</b></div></div>
        <div class="of-steps">
          <div><span>1</span><b>Start the route</b><small>A loop from where you are</small></div>
          <div><span>2</span><b>Arrive at ${esc(pt.name)}</b><small>Your reward pass unlocks</small></div>
          <div><span>3</span><b>Show your pass</b><small>Staff tap it once used</small></div>
        </div>
        ${o ? `<p class="muted small" style="margin:12px 0 0">${fmtDist(o.distanceM / 1000, 1)} loop · about ${estTime(o.distanceM)} ${J.activity === 'run' ? 'running' : 'walking'} · from ${esc(J.start.label)}, via ${esc(pt.name)} and back</p>
          <div id="jMap" class="map tall" style="margin-top:12px"></div>
          <button class="btn big" id="ofGo" style="margin-top:14px">${ic('play')} Start this ${J.activity}</button>`
          : J.offer.routeErr ? '<p class="notice">Couldn\'t plan a route there right now. Try again in a minute.</p>' : '<div class="map tall skel" style="margin-top:12px;display:grid;place-items:center"><span class="muted small">Planning your route…</span></div>'}
        ${pt.terms ? `<p class="muted small" style="margin:10px 0 0">${esc(pt.terms)}</p>` : ''}`;
    } else if (J.step === 'pick') {
      const pk = J.pick;
      body = !pk ? '<p class="muted" style="text-align:center;margin-top:40px">Loading route…</p>' : `
        <div class="xhero ${pk.cover ? 'photo' : ''}" style="--cc:${catColor('picks')};margin-top:6px"><div class="xc-art">${coverArt(pk.line, 360, 200)}</div>${pk.cover ? `<img class="xc-img" src="${esc(pk.cover)}" alt="" decoding="async">` : ''}<span class="xc-shade"></span>
          <button class="xback" id="backBtn" aria-label="Back to recommended routes"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M15 5l-7 7 7 7"/></svg><span>Recommended nearby</span></button>
          <div class="xhero-txt"><span class="xc-pill">Recommended by others nearby</span><h1>${esc(pk.title)}</h1></div></div>
        <div class="pk-by">
          <a class="avatar" href="#/u/${encodeURIComponent(pk.author.id)}">${esc(initialsOf(pk.author.name))}</a>
          <div><b><a href="#/u/${encodeURIComponent(pk.author.id)}">${esc(pk.author.name)}</a>${sampleTag(pk.author)}</b><span class="muted small">${esc(pk.author.location || '')}</span></div>
          ${pk.mine ? '<button class="textbtn small" id="pkDel">Remove</button>' : '<button class="cb-more" id="pkMore" aria-label="More options">•••</button>'}
        </div>
        ${pk.note ? `<p class="pk-note">“${esc(pk.note)}”</p>` : ''}
        <p class="muted small" style="margin:6px 0 0">${fmtDist(pk.distanceM / 1000, 1)} · about ${estTime(pk.distanceM)} ${pk.activity === 'run' ? 'running' : 'walking'} · ${pk.uses ? `${pk.uses} ${pk.uses === 1 ? 'person has' : 'people have'} followed it` : 'Be the first to follow it'}</p>
        <div id="jMap" class="map tall" style="margin-top:12px"></div>
        <h2 class="h2row">Photos <span class="muted small">${pk.photos.length ? `${pk.photos.length} from people who've done it` : ''}</span></h2>
        ${pk.photos.length ? `<div class="pk-gallery">${pk.photos.map((ph, i) => `<button class="pk-ph" data-ph="${i}"><img src="${esc(ph.url)}" alt="" loading="lazy" decoding="async"><span>${esc(ph.fromAuthor ? ph.name.split(' ')[0] : ph.name.split(' ')[0] + ' (followed)')}</span></button>`).join('')}</div>`
          : '<p class="muted small">No photos yet. Follow it and add yours from your journey afterwards.</p>'}
        <button class="btn big" id="pkGo" style="margin-top:16px">${ic('play')} Follow this ${pk.activity}</button>
        <p class="muted small" style="text-align:center;margin:8px 0 0">The very start and end are left off to keep people's homes private, so head to the start of the line on the map.</p>`;
    } else if (J.step === 'results') {
      const o = J.options[J.chosen];
      body = `
        <div class="xhero ${photoOf(o) ? 'photo' : ''}" style="--cc:${catColor(J.category)};margin-top:6px"><div class="xc-art">${coverArt(o.line, 360, 200)}</div>${imgTag(photoOf(o), 'xc-img', 960)}<span class="xc-shade"></span>
          <button class="xback" id="backBtn" aria-label="Back to ${esc(catLabel(J.category) || 'routes')}"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M15 5l-7 7 7 7"/></svg><span>${esc(catLabel(J.category) || 'Routes')}</span></button>
          ${!o.stops.some(s => s.img) && o.cover ? `<span class="xhero-credit">Near ${esc(o.cover.name)}</span>` : ''}
          <div class="xhero-txt"><span class="xc-pill">${esc(catLabel(J.category))}</span><h1>${esc(o.title)}</h1></div></div>
        <p class="muted small" style="margin:10px 0 0">${fmtDist(o.distanceM / 1000, 1)} · about ${estTime(o.distanceM)} ${J.activity === 'run' ? 'running' : 'walking'} · ${o.steps.length} turns · from ${esc(J.start.label)}</p>
        <div id="jMap" class="map tall" style="margin-top:12px"></div>
        ${o.stops.length ? `<ol class="xstops">${o.stops.map((s, n) => `
          <li><span class="xs-pic">${s.img ? imgTag(s.img, '', 120) : ''}<i>${n + 1}</i></span>
            <div><b>${esc(s.name)}</b>${s.kind ? `<span class="muted small">${esc(s.kind)}</span>` : ''}
            ${s.about ? `<p>${esc(firstSentence(s.about))}</p>` : ''}</div></li>`).join('')}</ol>
          <p class="muted small" style="margin:0 0 10px">${ic('volume')} You'll hear about each place as you reach it.</p>` : '<p class="muted small">A loop of the right distance from where you are.</p>'}
        <button class="btn big" id="goBtn">${ic('play')} Start this ${J.activity}</button>
        <button class="btn secondary big" id="hostBtn">${ic('users')} Host this as a group ${J.activity}</button>`;
    }
    app.innerHTML = `${body}<p class="muted small" style="text-align:center;margin-top:20px">Place info and photos from Wikipedia · maps &amp; routes from OpenStreetMap<br><span style="opacity:.6">Version ${esc(String(typeof loadedBuild !== 'undefined' && loadedBuild || '').slice(0, 6))}</span></p>`;
    wire();
  }

  // ---- Offers: routes via partner cafés, shops and museums, with a reward on arrival ----
  const ofKey = () => spotKey(J.start);
  function offersBody() {
    const O = (J.offers ||= {})[ofKey()];
    const passes = (J.passes || []).filter(p => !p.redeemedAt && Date.parse(p.expiresAt) > Date.now());
    const intro = `<p class="muted small" style="margin:4px 0 12px;text-align:center">Routes via local partners. Get there on the route and unlock a reward to show at the counter.</p>
      ${passes.map((p, i) => `<button class="passready" data-pass="${i}">${ic('gift')}<span><b>Your reward at ${esc(p.partner?.name || '')} is ready</b><span class="muted small">${esc(p.partner?.offer || '')} · tap to show your pass</span></span><span aria-hidden="true">›</span></button>`).join('')}`;
    const joinUs = `<a class="crosslink" href="#/partner">${ic('gift')}<span>Run a café, shop or museum? <b>Become a partner</b></span><span aria-hidden="true">→</span></a>`;
    if (!O) return intro + '<div class="xgrid">' + Array.from({ length: 2 }, () => `<div class="xcard skel"><div class="xc-cover"><div class="xc-art"></div><span class="xc-shade"></span><span class="xc-badge xc-finding"><i></i>Finding offers</span></div><div class="xc-body"><div class="sk sk-line"></div></div></div>`).join('') + '</div>';
    if (O.error) return intro + `<div class="card xbusy">${ic('gift')}<b>Couldn't load offers</b><span class="muted small">${esc(O.error)}</span><button class="btn secondary" id="ofRetry">Try again</button></div>`;
    if (!O.list.length) return intro + `<div class="card xbusy">${ic('gift')}<b>No partner offers near here yet</b><span class="muted small">We're adding cafés, shops and museums all the time.</span></div>` + joinUs;
    return intro + '<div class="ofgrid">' + O.list.map((x, i) => `
      <div class="ofcard" role="button" tabindex="0" data-offer="${i}">
        <div class="of-photo">${x.partner.photo ? `<img src="${esc(viaUs(x.partner.photo))}" alt="" loading="lazy" decoding="async" onerror="this.remove()">` : `<span class="of-noimg">${ic('gift')}</span>`}
          <span class="of-badge">${ic('check')} PaceMates partner</span>
          ${x.route ? `<span class="of-dist">${fmtDist(x.route.distanceM / 1000, 1)} loop</span>` : ''}
        </div>
        <div class="of-body">
          <div class="of-name"><b>${esc(x.partner.name)}</b>${x.partner.sample ? sampleTag({ sample: true }) : ''}<span>${esc(x.partner.kindLabel)}${x.partner.place?.address ? ' · ' + esc(x.partner.place.address) : ''} · ${x.awayM < 1000 ? Math.round(x.awayM / 50) * 50 + ' m away' : fmtDist(x.awayM / 1000, 1) + ' away'}</span></div>
          <div class="of-coupon"><span class="of-cic">${ic('gift')}</span><div><b>${esc(x.partner.offer)}</b><small>Unlocks when you arrive on the route</small></div></div>
        </div>
      </div>`).join('') + '</div>' + joinUs;
  }
  async function loadOffers() {
    const k = ofKey();
    api('/partners/passes').then(r => { J.passes = r.passes; if (J.step === 'browse' && J.category === 'offers') render(); }).catch(() => {});
    if ((J.offers ||= {})[k] && !J.offers[k].error) return;
    try { J.offers[k] = { list: (await api(`/partners?lat=${J.start.lat}&lon=${J.start.lon}`)).offers }; }
    catch (e) { J.offers[k] = { error: e.message }; }
    if (J.step === 'browse' && J.category === 'offers' && ofKey() === k) render();
  }
  const distM = (a, b) => { const R = 6371000, t = x => x * Math.PI / 180, dLa = t(b[0] - a[0]), dLo = t(b[1] - a[1]); const h = Math.sin(dLa / 2) ** 2 + Math.cos(t(a[0])) * Math.cos(t(b[0])) * Math.sin(dLo / 2) ** 2; return 2 * R * Math.asin(Math.sqrt(h)); };
  // during the walk/run: unlock the reward on arrival (automatically, or with the button if GPS is shy)
  async function tryUnlock(here, manual = false) {
    const pt = J.partner; if (!pt || J.unlocking || J.unlocked) return;
    if (!manual && distM(here, [pt.place.lat, pt.place.lon]) > 120) return;
    J.unlocking = true;
    try {
      const pass = await api(`/partners/${encodeURIComponent(pt.id)}/unlock`, { lat: here[0], lon: here[1] });
      J.unlocked = true;
      speak(`You've reached ${pt.name}. Your reward is unlocked.`);
      showPass(pass);
      const b = $('#navUnlock'); if (b) { b.innerHTML = `${ic('gift')} Show my reward`; b.onclick = () => showPass(pass); }
    } catch (e) { if (manual) toast(e.message, 'info'); }
    J.unlocking = false;
  }

  // ---- Recommended: routes other people suggest ----
  const pkKey = () => `${spotKey(J.start)}|${J.activity}`;
  function picksBody() {
    const P = (J.picks ||= {})[pkKey()];
    const intro = `<p class="muted small" style="margin:4px 0 12px;text-align:center">Walks and runs that other people near <b>${esc(J.start.label)}</b> recommend. Recommend your own from any journey you've finished.</p>`;
    if (!P) return intro + '<div class="xgrid">' + Array.from({ length: 2 }, () => `<div class="xcard skel"><div class="xc-cover"><div class="xc-art"></div><span class="xc-shade"></span></div><div class="xc-body"><div class="sk sk-line"></div></div></div>`).join('') + '</div>';
    if (P.error) return `<div class="card xbusy">${ic('route')}<b>Couldn't load recommended routes</b><span class="muted small">${esc(P.error)}</span><button class="btn secondary" id="pkRetry">Try again</button></div>`;
    if (!P.list.length) return intro + `<div class="card xbusy">${ic('heart')}<b>No one nearby has recommended a ${J.activity} yet</b><span class="muted small">Finish a ${J.activity}, then open it in Journeys and tap "Recommend this route" so others can follow it.</span></div>`;
    return intro + '<div class="xgrid">' + P.list.map((pk, i) => `
      <div class="xcard" role="button" tabindex="0" data-pick="${i}" style="--cc:${catColor('picks')}">
        <div class="xc-cover ${pk.cover ? 'photo' : ''}">
          <div class="xc-art">${coverArt(pk.shape)}</div>
          ${pk.cover ? `<img class="xc-img" src="${esc(pk.cover)}" alt="" loading="lazy" decoding="async" onerror="this.remove()">` : ''}
          <span class="xc-shade"></span>
          <span class="xc-badge">${fmtDist(pk.distanceM / 1000, 1)} · ${estTime(pk.distanceM)}</span>
          ${pk.cover ? `<span class="xc-trace">${routeSvg(pk.shape, 46)}</span>` : ''}
          <b class="xc-title">${esc(pk.title)}</b>
        </div>
        <div class="xc-body">
          ${pk.thumbs.length ? `<span class="xc-thumbs">${pk.thumbs.map(u => `<span><img src="${esc(u)}" alt="" loading="lazy"></span>`).join('')}</span>` : ''}
          <span class="xc-stops"><b>${esc(pk.author.name.split(' ')[0])}</b>${pk.sample ? ' ' + sampleTag({ sample: true }) : ''} · ${pk.awayM < 1000 ? 'starts nearby' : fmtDist(pk.awayM / 1000, 1) + ' away'}${pk.uses ? ` · ${pk.uses} followed` : ''}${pk.photoCount ? ` · ${pk.photoCount} ${pk.photoCount === 1 ? 'photo' : 'photos'}` : ''}</span>
        </div>
      </div>`).join('') + '</div>'
      + (P.more ? `<div class="xmore"><button class="btn secondary" id="pkMoreBtn" ${P.loading ? 'disabled' : ''}>${P.loading ? '<span class="spin"></span> Loading…' : 'Load more routes'}</button></div>` : '');
  }
  async function loadPicks(more = false) {
    const k = pkKey(), P = (J.picks ||= {})[k];
    if (P && !more && !P.error) return;
    if (more) { P.loading = true; render(); }
    const page = more ? (P.page || 0) + 1 : 0;
    try {
      const r = await api(`/picks?lat=${J.start.lat}&lon=${J.start.lon}&activity=${J.activity}&page=${page}`);
      J.picks[k] = { list: (more ? P.list : []).concat(r.picks), page, more: r.more };
    } catch (e) { if (more) { P.loading = false; P.more = false; } else J.picks[k] = { error: e.message }; }
    if (J.step === 'browse' && J.category === 'picks' && pkKey() === k) render();
  }
  async function openPick(id) {
    J.step = 'pick'; J.pick = null; render(); window.scrollTo(0, 0);
    try { J.pick = await api('/picks/' + encodeURIComponent(id)); }
    catch (e) { toast(e.message, 'info'); J.step = 'browse'; }
    render();
  }
  async function followPick() {
    const pk = J.pick, btn = $('#pkGo');
    btn.disabled = true; btn.innerHTML = '<span class="spin"></span> Getting directions…';
    let plan;
    try { plan = await api(`/picks/${encodeURIComponent(pk.id)}/plan`); }
    catch { plan = { line: pk.line, steps: [], distanceM: pk.distanceM }; }
    J.activity = pk.activity;
    J.pickId = pk.id;
    startNav({ title: pk.title, kind: 'loop', stops: [], line: plan.line?.length ? plan.line : pk.line, steps: plan.steps || [], distanceM: plan.distanceM || pk.distanceM });
  }

  let statsSent = false;
  function photoStats() {
    if (statsSent || !document.querySelector('.xcard:not(.skel)')) return;
    statsSent = true;
    setTimeout(() => {
      const cards = [...document.querySelectorAll('.xcard:not(.skel)')];
      const imgs = cards.map(c => c.querySelector('.xc-img')).filter(Boolean);
      const failed = [];
      const res = J.cache[key()];
      const noData = (res?.options || []).filter(o => !coverOf(o)).length;
      // a photo that failed is removed from the page (onerror), so count what remains and compare
      const ok = imgs.filter(i => i.complete && i.naturalWidth > 0).length, pending = imgs.filter(i => !i.complete).length;
      cards.forEach(c => { if (!c.querySelector('.xc-img')) failed.push(c.dataset.opt); });
      const firstSrc = (res?.options || []).map(coverOf).find(Boolean) || '';
      window.pmDiag?.('explore-photos', `cards ${cards.length}, photos shown ${ok}, still loading ${pending}, cards without photo ${failed.length}, routes with no photo data ${noData}, nearby photos ${(J.photos || []).length}`, 'cat ' + J.category + ' ' + J.band + ' | first photo ' + firstSrc.slice(0, 160));
    }, 4000);
  }
  function wire() {
    if (J.step === 'browse') photoStats();
    $('#changeWhere')?.addEventListener('click', e => { e.preventDefault(); J.step = 'where'; render(); });
    $('#useHere')?.addEventListener('click', () => {
      if (!navigator.geolocation || !window.isSecureContext) return toast('Location needs a secure (https) link.', 'info');
      $('#useHere').textContent = 'Finding you…';
      navigator.geolocation.getCurrentPosition(pos => { J.approx = false; setStart(pos.coords.latitude, pos.coords.longitude, 'your location'); },
        () => { toast('Location permission denied. You can still explore around ' + J.start.label + '.', 'info'); render(); }, { enableHighAccuracy: true, timeout: 15000, maximumAge: 60000 });
    });
    $('#useLoc')?.addEventListener('click', () => {
      if (!navigator.geolocation || !window.isSecureContext) return toast('Location needs a secure (https) link. Search for a place instead.', 'info');
      $('#useLoc').textContent = 'Finding you…';
      navigator.geolocation.getCurrentPosition(pos => {
        setStart(pos.coords.latitude, pos.coords.longitude, 'your location');
      }, err => {
        $('#useLoc').innerHTML = `${ic('locate')} Use my current location`;
        toast(err.code === 1 ? 'Location permission denied. Search for a place instead.' : 'Could not get your location. Search for a place instead.', 'info');
      }, { enableHighAccuracy: true, timeout: 15000, maximumAge: 60000 });
    });
    $('#placeForm')?.addEventListener('submit', async e => {
      e.preventDefault();
      const q = $('#placeQ').value.trim(); if (!q) return;
      $('#placeResults').innerHTML = '<p class="muted small">Searching…</p>';
      try {
        const { results } = await api('/explore/geocode?q=' + encodeURIComponent(q));
        $('#placeResults').innerHTML = results.length ? results.map((r, i) => `<button class="option" data-place="${i}"><span class="small">${esc(r.name)}</span></button>`).join('') : '<p class="muted small">Nothing found.</p>';
        $('#placeResults').querySelectorAll('[data-place]').forEach(b => b.onclick = () => { const r = results[b.dataset.place]; J.approx = false; setStart(r.lat, r.lon, r.name.split(',').slice(0, 2).join(',')); });
      } catch (err) { $('#placeResults').innerHTML = `<p class="error">${esc(err.message)}</p>`; }
    });
    app.querySelectorAll('[data-act]').forEach(b => b.onclick = () => { J.activity = b.dataset.act; store.set('pm:jAct', J.activity); load(); });
    app.querySelectorAll('[data-band]').forEach(b => b.onclick = () => { J.band = b.dataset.band; store.set('pm:jBand', J.band); J.landmarks = null; load(); });
    app.querySelectorAll('[data-cat]').forEach(b => b.onclick = () => {
      J.category = b.dataset.cat; store.set('pm:jCat', J.category); load();
      b.scrollIntoView({ inline: 'center', block: 'nearest', behavior: 'smooth' });
    });
    $('#retry')?.addEventListener('click', () => { delete J.cache[key()]; load(); });
    $('#moreBtn')?.addEventListener('click', loadMore);
    $('#pkMoreBtn')?.addEventListener('click', () => loadPicks(true));
    $('#ofRetry')?.addEventListener('click', () => { delete J.offers[ofKey()]; render(); loadOffers(); });
    app.querySelectorAll('[data-pass]').forEach(b => b.onclick = () => { const p = (J.passes || []).filter(p => !p.redeemedAt && Date.parse(p.expiresAt) > Date.now())[b.dataset.pass]; if (p) showPass(p, () => render()); });
    app.querySelectorAll('[data-offer]').forEach(b => {
      b.onclick = async () => {
        const x = J.offers[ofKey()].list[b.dataset.offer];
        J.offer = x; J.step = 'offer'; render(); window.scrollTo(0, 0);
        if (!x.route) { // still being planned: fetch it for this offer
          try { x.route = (await api(`/partners/${encodeURIComponent(x.partner.id)}/route?lat=${J.start.lat}&lon=${J.start.lon}`)).route; } catch (e) { x.routeErr = e.message; }
          if (J.step === 'offer' && J.offer === x) render();
        }
      };
      b.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); b.click(); } };
    });
    if (J.step === 'offer' && J.offer?.route) {
      const { partner: pt, route: o } = J.offer;
      map = PMap.create($('#jMap'), { center: [J.start.lat, J.start.lon], zoom: 14, minimal: true });
      if (map) {
        const line = PMap.line(map, o.line, PMap.color('--accent'), { weight: 6 });
        layers.push(line, PMap.dot(map, [J.start.lat, J.start.lon], PMap.color('--me'), { label: 'Start' }), PMap.pin(map, [pt.place.lat, pt.place.lon], `${pt.name}: ${pt.offer}`));
        PMap.fit(map, [line]);
      }
      $('#ofGo').onclick = () => {
        J.partner = pt; J.unlocked = false;
        api(`/partners/${encodeURIComponent(pt.id)}/start`, {}).catch(() => {});
        startNav({ ...o, title: `Via ${pt.name}` });
      };
    }
    $('#pkRetry')?.addEventListener('click', () => { delete J.picks[pkKey()]; loadPicks(); });
    app.querySelectorAll('[data-pick]').forEach(b => {
      b.onclick = () => openPick(J.picks[pkKey()].list[b.dataset.pick].id);
      b.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); b.click(); } };
    });
    if (J.step === 'pick' && J.pick) {
      const pk = J.pick;
      map = PMap.create($('#jMap'), { center: pk.line[0], zoom: 14, minimal: true });
      const line = PMap.line(map, pk.line, PMap.color('--accent'), { weight: 6 });
      layers.push(line, PMap.dot(map, pk.line[0], PMap.color('--me'), { label: 'Start' }));
      PMap.fit(map, [line]);
      $('#pkGo').onclick = followPick;
      app.querySelectorAll('[data-ph]').forEach(b => b.onclick = () => window.open(pk.photos[b.dataset.ph].url, '_blank', 'noopener'));
      $('#pkDel')?.addEventListener('click', async () => {
        if (!await pmSheet({ icon: 'leave', tone: 'danger', title: 'Stop recommending this route?', text: "It will no longer show in Explore. Your journey itself isn't touched.", ok: 'Remove', cancel: 'Keep it' })) return;
        try { await api(`/picks/${encodeURIComponent(pk.id)}/delete`, {}); delete J.picks?.[pkKey()]; toast('No longer recommended to others', 'info'); load(); } catch (e) { toast(e.message, 'info'); }
      });
      $('#pkMore')?.addEventListener('click', () => pmActions('Recommended route', [
        { label: 'Report route', icon: 'flag', run: () => pmReport({ kind: 'pick', targetId: pk.id, what: 'this route' }) },
        { label: `Block ${pk.author.name.split(' ')[0]}`, icon: 'leave', danger: true, run: () => pmBlock(pk.author.id, pk.author.name) },
      ]));
    }
    app.querySelectorAll('[data-opt]').forEach(b => b.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); b.click(); } });
    app.querySelectorAll('[data-opt]').forEach(b => b.onclick = () => {
      J.options = J.cache[key()].options; J.chosen = Number(b.dataset.opt); J.step = 'results'; render(); window.scrollTo(0, 0);
    });
    app.querySelectorAll('[data-lm]').forEach(b => b.onclick = () => routeToLandmark(J.landmarks[b.dataset.lm], b.dataset.rt === '1'));
    $('#backBtn')?.addEventListener('click', e => { e.preventDefault(); J.step = 'browse'; render(); });
    if (J.step === 'results') {
      map = PMap.create($('#jMap'), { center: [J.start.lat, J.start.lon], zoom: 14, minimal: true });
      drawOption();
      $('#goBtn').onclick = () => startNav(J.options[J.chosen]);
      $('#hostBtn').onclick = () => hostRoute(J.options[J.chosen]);
    }
  }

  function setStart(lat, lon, label) {
    J.start = { lat, lon, label };
    if (label === 'your location') J.approx = false;
    store.set('pm:jStart', J.start); store.set('pm:jApprox', !!J.approx);
    J.landmarks = null; J.photos = null;
    load();
  }

  // routes for the current category (cached per category, walk/run and place)
  // ask the server to plan every category for this spot in the background, so switching is instant
  let warmedFor = '';
  function warmAll() {
    const w = `${spotKey(J.start)}|${J.activity}|${J.band}`;
    if (warmedFor === w) return;
    warmedFor = w;
    const km = { '1-3': 3, '3-6': 6, '6-15': 15 }[J.band] || 6;
    api(`/explore/warm?lat=${J.start.lat}&lon=${J.start.lon}&km=${km}&activity=${J.activity}&band=${J.band}&category=${['picks', 'offers'].includes(J.category) ? 'landmarks' : J.category}`).catch(() => {});
  }
  async function loadMore() {
    const k = key(), res = J.cache[k];
    if (!res?.options || res.loadingMore) return;
    res.loadingMore = true; render();
    try {
      const page = (res.page || 0) + 1;
      const more = await api('/explore/category', { lat: J.start.lat, lon: J.start.lon, activity: J.activity, category: J.category, band: J.band, page });
      const seen = new Set(res.options.map(o => o.title + '|' + Math.round(o.distanceM / 200)));
      const fresh = more.options.filter(o => !seen.has(o.title + '|' + Math.round(o.distanceM / 200)));
      res.options = res.options.concat(fresh); res.page = page;
      if (!fresh.length || !more.more) res.noMore = true;
      xStore.set(k, res.options);
    } catch { res.noMore = true; }
    res.loadingMore = false;
    if (key() === k && J.step === 'browse') render();
  }

  async function load() {
    J.step = 'browse'; J.err = ''; J.pickId = null; J.partner = null;
    warmAll();
    if (J.category === 'picks') { render(); loadPicks(); return; }
    if (J.category === 'offers') { render(); loadOffers(); return; }
    const k = key();
    if (!J.cache[k]) { const kept = xStore.get(k, 7 * 864e5); if (kept) J.cache[k] = { options: kept.data, page: Math.max(0, Math.ceil(kept.data.length / 4) - 1), stale: Date.now() - kept.at > 3600e3 || !kept.data.every(o => coverOf(o)) }; }
    if (!J.photos) { const kept = xStore.get('ph|' + spotKey(J.start), 7 * 864e5); if (kept) J.photos = kept.data; }
    render();
    if (!J.photos) loadPhotos();
    if (J.category === 'landmarks' && J.landmarks === null) loadLandmarks();
    if (J.cache[k] && !J.cache[k].stale && !J.cache[k].error) return;
    try {
      const res = await api('/explore/category', { lat: J.start.lat, lon: J.start.lon, activity: J.activity, category: J.category, band: J.band });
      const complete = res.options.every(o => coverOf(o));
      J.cache[k] = { options: res.options, page: 0 };
      if (complete) xStore.set(k, res.options); else J.cache[k].stale = true;
    } catch (e) {
      if (J.cache[k]?.options) return; // keep showing what we had
      // busy route planner: keep the photo cards up and quietly try again
      if (!J.retried?.[k]) {
        (J.retried ||= {})[k] = true;
        setTimeout(() => { if (key() === k && J.step === 'browse' && !J.cache[k]?.options) load(); }, 12000);
        return;
      }
      J.cache[k] = { error: e.message };
    }
    if (key() === k && J.step === 'browse') render();
  }
  async function loadPhotos() {
    const at = spotKey(J.start);
    try {
      const { photos } = await api(`/explore/photos?lat=${J.start.lat}&lon=${J.start.lon}`);
      xStore.set('ph|' + at, photos);
      if (spotKey(J.start) !== at) return;
      J.photos = photos;
      if (J.step === 'browse' && !J.cache[key()]) render();
    } catch { /* the loading cards just stay plain */ }
  }
  async function loadLandmarks() {
    try {
      // one-way distance that suits the chosen band, never somewhere on your doorstep
      const [r, min] = { '1-3': [3, 0.7], '3-6': [6, 1.5], '6-15': [10, 3] }[J.band] || [3, 0.7];
      const want = J.band, lk = 'lm|' + want + '|' + spotKey(J.start);
      const kept = xStore.get(lk, 864e5);
      if (kept) { J.landmarks = kept.data; if (J.step === 'browse' && J.category === 'landmarks') render(); return; }
      const res = (await api(`/explore/landmarks?lat=${J.start.lat}&lon=${J.start.lon}&radiusKm=${r}&minKm=${min}`)).landmarks;
      xStore.set(lk, res);
      if (want !== J.band) return;
      J.landmarks = res;
    } catch { J.landmarks = []; }
    if (J.step === 'browse' && J.category === 'landmarks') render();
  }

  function drawOption() {
    if (!map) return;
    clearMap();
    const o = J.options[J.chosen];
    const line = PMap.line(map, o.line, PMap.color('--accent'), { weight: 6 });
    layers.push(line, PMap.dot(map, [J.start.lat, J.start.lon], PMap.color('--me'), { label: 'Start' }));
    o.stops.forEach((s, i) => layers.push(PMap.pin(map, [s.lat, s.lon], `${i + 1}. ${s.name}`)));
    PMap.fit(map, [line]);
  }

  async function routeToLandmark(l, roundTrip) {
    toast(`Planning a route to ${l.name}…`, 'info');
    try {
      const { option } = await api('/explore/to', { lat: J.start.lat, lon: J.start.lon, to: { lat: l.lat, lon: l.lon, name: l.name, kind: l.kind, about: l.about }, roundTrip });
      J.options = [option]; J.chosen = 0; J.step = 'results'; render(); window.scrollTo(0, 0);
    } catch (e) { J.err = e.message; render(); }
  }

  // hand the route to the Host form; the event will carry it so people nearby can follow it
  function hostRoute(o) {
    const pending = {
      activity: J.activity,
      title: o.stops.length ? `${J.activity === 'run' ? 'Run' : 'Walk'}: ${o.title}` : `${(o.distanceM / 1000).toFixed(1)} km ${J.activity} loop`,
      distanceKm: Math.round(o.distanceM / 100) / 10,
      description: `Route from ${J.start.label}${o.stops.length ? ' past ' + o.stops.map(s => s.name).join(', ') : ''}. Nearby? Follow it with spoken directions. Somewhere else? Do the same distance wherever you are.`,
      route: { title: o.title, themeLabel: o.themeLabel, startLabel: J.start.label, line: o.line, steps: o.steps, stops: o.stops, distanceM: o.distanceM },
    };
    try { sessionStorage.setItem('pm:hostRoute', JSON.stringify(pending)); } catch { /* ignore */ }
    window.pmHostRoute = pending;
    location.hash = '#/new';
  }

  // ===================== turn-by-turn navigation =====================
  let N = null;
  function startNav(o) {
    J.step = 'nav';
    killMap();
    const G = new RouteGuide(o, { activity: J.activity });
    N = { o, G, walked: [], startedAt: Date.now(), done: false, watch: null, sim: null, wake: null };
    app.innerHTML = `
      <div class="navwrap">
        <div class="navbanner" id="navBanner"><b id="navNext">Getting your location…</b><span id="navIn"></span></div>
        ${J.partner ? `<button class="btn navunlock" id="navUnlock">${ic('gift')} I'm at ${esc(J.partner.name)}: unlock my reward</button>` : ''}
        <div id="navMap" class="map navmap"></div>
        <div class="card">
          <div class="statgrid" style="margin-top:0">
            <div><b id="navDone">0.00</b><span>${unitLabel()} done</span></div>
            <div><b id="navLeft">${fmtDist(G.total / 1000)}</b><span>to go</span></div>
            <div><b id="navTime">0:00</b><span>time</span></div>
          </div>
          <div class="gps" id="navGps"></div>
          <div class="seg" style="justify-content:space-between;margin-top:12px">
            <button class="toggle" id="navVoice" type="button"></button>
            <button class="btn secondary" id="navEnd">End ${J.activity}</button>
          </div>
          ${devTools ? `<details style="margin-top:12px"><summary>Testing tools (dev mode only)</summary>
            <div class="seg" style="margin-top:8px"><button class="chip" data-nsim="5">Walk it (5 km/h)</button><button class="chip" data-nsim="40">Fast-forward</button><button class="chip" data-nsim="0">Stop</button></div></details>` : ''}
        </div>
      </div>`;
    map = PMap.create($('#navMap'), { center: o.line[0], zoom: 16 });
    const routeLine = PMap.line(map, o.line, PMap.color('--accent'), { weight: 7, opacity: .75 });
    N.walkedLine = PMap.line(map, [], PMap.color('--me'), { weight: 6 });
    o.stops.forEach((s, i) => PMap.pin(map, [s.lat, s.lon], `${i + 1}. ${s.name}`));
    N.me = null;
    PMap.fit(map, [routeLine]);

    const vb = $('#navVoice');
    const setV = () => { const on = store.get('pm:voice', true); vb.innerHTML = `${ic(on ? "volume" : "mute")} Voice <span class="swt" aria-hidden="true"></span>`; vb.setAttribute("aria-pressed", on); vb.classList.toggle('on', on); };
    vb.onclick = () => { store.set('pm:voice', !store.get('pm:voice', true)); setV(); };
    setV();
    $('#navUnlock')?.addEventListener('click', () => { const here = N.walked[N.walked.length - 1]; if (!here) return toast('Waiting for your location…', 'info'); tryUnlock(here, true); });
    $('#navEnd').onclick = async () => {
      if (N.done) { location.hash = '#/journeys'; return; }
      const enough = N.G.progress >= 100;
      if (!await pmSheet({ icon: 'stop', tone: 'danger', title: 'End now?', text: enough ? "What you've done so far will be saved to your Journeys." : "This journey is too short to save.", ok: 'End', cancel: 'Keep going' })) return;
      if (enough) await saveJourney(false);
      stopNav(); J.step = 'results'; render();
    };
    app.querySelectorAll('[data-nsim]').forEach(b => b.onclick = () => simulate(Number(b.dataset.nsim)));

    G.intro();
    if (navigator.geolocation && window.isSecureContext) {
      N.watch = navigator.geolocation.watchPosition(p => onNavPos(p.coords.latitude, p.coords.longitude, p.coords.accuracy),
        err => setNavGps('err', err.code === 1 ? 'Location permission denied' : 'GPS trouble: ' + err.message),
        { enableHighAccuracy: true, maximumAge: 0, timeout: 30000 });
    } else setNavGps('err', 'GPS needs a secure (https) link');
    try { navigator.wakeLock?.request('screen').then(w => { N.wake = w; }).catch(() => {}); } catch { /* ignore */ }
    N.timer = setInterval(() => { const t = $('#navTime'); if (t) t.textContent = fmtDur(Date.now() - N.startedAt); }, 1000);
  }
  function setNavGps(cls, text) { const g = $('#navGps'); if (g) g.innerHTML = `<span class="dot ${cls}"></span>${esc(text)}`; }

  function onNavPos(lat, lon, acc = 5) {
    if (!N || N.done) return;
    if (acc > 50) return setNavGps('weak', `Weak GPS (±${Math.round(acc)} m)`);
    setNavGps('ok', `GPS locked (±${Math.round(acc)} m)`);
    const here = [lat, lon];
    N.walked.push(here); N.walkedLine.setLatLngs(N.walked);
    if (!N.me) N.me = PMap.dot(map, here, PMap.color('--me'), { radius: 9 }); else N.me.setLatLng(here);
    map.panTo(here, { animate: true });
    PMap.setHome(map, here);
    const s = N.G.update(lat, lon);
    if (J.partner) tryUnlock(here);
    $('#navDone').textContent = toUnit(s.progress / 1000).toFixed(2);
    $('#navLeft').textContent = fmtDist(s.left / 1000);
    if (s.next) { $('#navNext').textContent = s.next.text; $('#navIn').textContent = RouteGuide.inText(s.next.inM); }
    if (s.finished) finishNav();
  }

  function finishNav() {
    N.done = true;
    const time = fmtDur(Date.now() - N.startedAt);
    speak(`You've finished. ${(N.G.total / 1000).toFixed(1)} kilometres in ${time.replace(':', ' minutes ')}. Great job!`);
    buzz([200, 100, 200, 100, 400]);
    $('#navNext').textContent = 'Complete';
    $('#navIn').textContent = `${fmtDist(N.G.total / 1000)} in ${time}`;
    $('#navEnd').textContent = 'See it in Journeys →';
    clearInterval(N.sim); navigator.geolocation?.clearWatch(N.watch);
    saveJourney(true);
  }

  // keep a record in the person's Journeys (their own full route; nobody else sees it)
  async function saveJourney(completed) {
    if (!N || N.saved) return;
    N.saved = true;
    const step = Math.max(1, Math.ceil(N.walked.length / 3000));
    try {
      await api('/history', {
        title: N.o.title, activity: J.activity, completed,
        distanceKm: (completed ? N.G.total : N.G.progress) / 1000, plannedKm: N.G.total / 1000,
        timeMs: Date.now() - N.startedAt, route: N.walked.filter((_, i) => i % step === 0), pickId: J.pickId || undefined,
      });
      toast('Saved to your Journeys', 'info');
    } catch (e) { N.saved = false; toast('Could not save this: ' + e.message, 'info'); }
  }

  // dev-mode only: glide along the planned route so directions can be tried at a desk
  function simulate(kmh) {
    clearInterval(N.sim); N.sim = null;
    if (!kmh) return;
    const at = RouteGuide.pointAlong(N.o.line);
    let along = N.G.progress;
    N.sim = setInterval(() => {
      if (!N) return;
      along = Math.min(at.total, along + kmh / 3.6);
      const p = at(along);
      onNavPos(p[0], p[1], 5);
      if (!N || along >= at.total) clearInterval(N?.sim);
    }, 1000);
  }

  function stopNav() {
    if (!N) return;
    clearInterval(N.sim); clearInterval(N.timer);
    if (N.watch != null) navigator.geolocation?.clearWatch(N.watch);
    try { N.wake?.release(); } catch { /* ignore */ }
    try { speechSynthesis.cancel(); } catch { /* ignore */ }
    N = null;
  }

  if (J.start) load(); else autoStart();
  async function autoStart() {
    J.step = 'browse'; J.start = null;
    app.innerHTML = `<div class="exhead"><div><h1 style="margin:0">Explore</h1><p class="muted small" style="margin:2px 0 0">${ic('pin')} Finding routes near you…</p></div></div>
      <div class="xgrid">${Array.from({ length: 4 }, () => `<div class="xcard skel" style="--cc:${catColor(J.category)}"><div class="xc-cover"><div class="xc-art"></div><span class="xc-shade"></span><span class="xc-badge xc-finding"><i></i>Finding routes</span></div><div class="xc-body"><div class="sk sk-line"></div></div></div>`).join('')}</div>`;
    // 1) location already allowed in this browser: use it without asking
    try {
      const perm = await navigator.permissions?.query({ name: 'geolocation' });
      if (perm?.state === 'granted' && window.isSecureContext) {
        const pos = await new Promise((ok, no) => navigator.geolocation.getCurrentPosition(ok, no, { enableHighAccuracy: false, timeout: 8000, maximumAge: 300000 }));
        return setStart(pos.coords.latitude, pos.coords.longitude, 'your location');
      }
    } catch { /* fall through */ }
    // 2) the city on your account
    try {
      const { results } = await api('/explore/geocode?q=' + encodeURIComponent(currentUser.location));
      if (results[0]) { J.approx = true; return setStart(results[0].lat, results[0].lon, currentUser.location); }
    } catch { /* fall through */ }
    // 3) ask
    J.step = 'where'; render();
  }
  onUnitChange = () => { if (J.step !== 'nav') render(); };
  cleanup = () => { stopNav(); killMap(); };
}
