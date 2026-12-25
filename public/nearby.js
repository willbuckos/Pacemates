/* In person: real walks and runs at a meeting point with people nearby. Completely separate from
   online events: a meetup is only ever in person. Uses helpers from app.js, map.js, social.js and legal.js. */
'use strict';

const PACES = { relaxed: ['Relaxed', 'Chatty, no one left behind'], steady: ['Steady', 'Comfortable, conversational'], fast: ['Fast', 'Pushing the pace'] };
const backArrow = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg>';
const nbDay = iso => {
  const d = new Date(iso), today = new Date(); today.setHours(0, 0, 0, 0);
  const diff = Math.round((new Date(d.getFullYear(), d.getMonth(), d.getDate()) - today) / 864e5);
  return diff === 0 ? 'Today' : diff === 1 ? 'Tomorrow' : d.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'short' });
};
const nbTime = iso => new Date(iso).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
const awayLabel = m => m < 1000 ? `${Math.max(100, Math.round(m / 100) * 100)} m away` : `${fmtDist(m / 1000, 1)} away`;
const directionsUrl = p => `https://www.google.com/maps/dir/?api=1&destination=${p.lat},${p.lon}`;

// where "near me" is: chosen here, or Explore's start, or the city on the account
async function nbWhere() {
  const kept = store.get('pm:nbStart', null) || store.get('pm:jStart', null);
  if (kept?.lat) return kept;
  try {
    const { results } = await api('/explore/geocode?q=' + encodeURIComponent(currentUser.location));
    if (results[0]) { const w = { lat: results[0].lat, lon: results[0].lon, label: currentUser.location }; store.set('pm:nbStart', w); return w; }
  } catch { /* fall through */ }
  return null;
}
function nbLocate() {
  return new Promise((ok, no) => {
    if (!navigator.geolocation || !window.isSecureContext) return no(new Error('Location needs a secure (https) link. Search for a place instead.'));
    navigator.geolocation.getCurrentPosition(p => ok({ lat: p.coords.latitude, lon: p.coords.longitude }), () => no(new Error("Couldn't get your location. Search for a place instead.")),
      { enableHighAccuracy: false, timeout: 10000, maximumAge: 300000 });
  });
}
// search for a place (meeting point or "near")
function placeSearchSheet(title) {
  return new Promise(resolve => {
    const wrap = document.createElement('div');
    wrap.className = 'sheetwrap';
    wrap.innerHTML = `<div class="sheet-bg"></div><div class="sheetx" role="dialog" aria-modal="true" aria-label="${esc(title)}"><span class="sh-grab" aria-hidden="true"></span>
      <h3 style="margin:4px 0 10px">${esc(title)}</h3>
      <button class="btn secondary" id="psHere" style="width:100%">${ic('locate')} Use my current location</button>
      <form id="psForm" class="sharebox" style="margin-top:10px"><input id="psQ" placeholder="Search, e.g. Hyde Park, London" autocomplete="off"><button class="btn">Search</button></form>
      <div id="psRes" class="psres"></div>
      <div class="sh-btns"><button class="sh-cancel">Cancel</button></div></div>`;
    document.body.appendChild(wrap);
    requestAnimationFrame(() => wrap.classList.add('in'));
    const close = v => { wrap.classList.remove('in'); setTimeout(() => wrap.remove(), 220); resolve(v); };
    wrap.querySelector('.sheet-bg').onclick = () => close(null);
    wrap.querySelector('.sh-cancel').onclick = () => close(null);
    wrap.querySelector('#psHere').onclick = async () => {
      try { const p = await nbLocate(); close({ ...p, label: 'Your location', name: 'Your location' }); }
      catch (e) { wrap.querySelector('#psRes').innerHTML = `<p class="error">${esc(e.message)}</p>`; }
    };
    wrap.querySelector('#psForm').onsubmit = async e => {
      e.preventDefault();
      const q = wrap.querySelector('#psQ').value.trim(); if (!q) return;
      const box = wrap.querySelector('#psRes'); box.innerHTML = '<p class="muted small">Searching…</p>';
      try {
        const { results } = await api('/explore/geocode?q=' + encodeURIComponent(q));
        box.innerHTML = results.length ? results.map((r, i) => `<button class="option" data-r="${i}"><span class="small">${esc(r.name)}</span></button>`).join('') : '<p class="muted small">Nothing found. Try adding the town or city.</p>';
        box.querySelectorAll('[data-r]').forEach(b => b.onclick = () => { const r = results[b.dataset.r]; const short = r.name.split(',').slice(0, 2).join(',').trim(); close({ lat: r.lat, lon: r.lon, label: short, name: short }); });
      } catch (err) { box.innerHTML = `<p class="error">${esc(err.message)}</p>`; }
    };
    setTimeout(() => wrap.querySelector('#psQ').focus(), 250);
  });
}

function meetCard(m, { away = true } = {}) {
  const d = new Date(m.at);
  return `<a class="card mcard" href="#/m/${encodeURIComponent(m.id)}">
    <div class="mc-date"><span>${esc(d.toLocaleDateString(undefined, { month: 'short' }))}</span><b>${d.getDate()}</b><span>${esc(d.toLocaleDateString(undefined, { weekday: 'short' }))}</span></div>
    <div class="mc-body">
      <div class="mc-top">${modePill('irl')}${m.squadId ? `<span class="squadpill">${ic('users')} ${esc(m.squadName || 'Squad')}</span>` : ''}<span class="mc-when">${esc(nbDay(m.at))} · ${esc(nbTime(m.at))}</span>${m.status === 'now' ? '<span class="badge live">Happening now</span>' : ''}${m.sample ? sampleTag({ sample: true }) : ''}</div>
      <b class="mc-title">${esc(m.title)}</b>
      <span class="mc-place">${ic('pin')}${esc(m.place.name)}</span>
      <span class="mc-meta">${m.activity === 'run' ? 'Run' : 'Walk'}${m.distanceKm ? ` · ${fmtDist(m.distanceKm, 1)}${m.routeTitle ? ' loop' : ''}` : ''} · ${esc(PACES[m.pace]?.[0] || '')}${away && m.awayM != null ? ` · ${esc(awayLabel(m.awayM))}` : ''}</span>
      <span class="mc-foot"><span class="mc-going">${ic('users')} ${m.goingCount} going</span><span class="muted small">${m.amHost ? "You're hosting" : m.amGoing ? "You're going" : m.spotsLeft ? `${m.spotsLeft} ${m.spotsLeft === 1 ? 'spot' : 'spots'} left` : 'Full'}</span></span>
    </div></a>`;
}

// the top of Events (In person): the same warm photo card as Online, with what's on near you
const IRL_PHOTO = 'https://thumb.wikimedia.org/wikipedia/commons/thumb/a/a2/Sunlight_on_a_Woodland_Path_in_Autumn_-_panoramio.jpg/960px-Sunlight_on_a_Woodland_Path_in_Autumn_-_panoramio.jpg';
function irlHero(S, d) {
  const hr = new Date().getHours();
  const hello = currentUser ? `${hr < 12 ? 'Good morning' : hr < 18 ? 'Good afternoon' : 'Good evening'}, ${esc(currentUser.name.split(' ')[0])}` : 'Welcome to PaceMates';
  let liveLine = '';
  if (d) {
    const week = d.meetups.filter(m => Date.parse(m.at) - Date.now() < 7 * 864e5);
    const going = week.reduce((n, m) => n + (m.goingCount || 0), 0);
    const now = d.meetups.filter(m => m.status === 'now').length;
    const bits = [now ? `<b>${now}</b> happening now` : '', week.length ? `<b>${week.length}</b> ${week.length === 1 ? 'meetup' : 'meetups'} near you this week` : '', going ? `<b>${going}</b> going` : ''].filter(Boolean);
    liveLine = bits.length ? `<span class="hh-live">${now ? '<span class="livedot"></span>' : ''}${bits.join(' · ')}</span>` : '';
  }
  const next = (d?.meetups || []).find(m => !m.amHost && !m.amGoing && m.spotsLeft);
  return `<section class="homehero">
    <div class="hh-card irl">
      <img src="${esc(viaUs(IRL_PHOTO))}" alt="" decoding="async" fetchpriority="high">
      <span class="hh-shade"></span>
      <div class="hh-text">
        <span class="hh-hi">${hello}</span>
        <h1>Meet up and move together, for real.</h1>
        <p>Walk or run side by side with people near you, from a busy public place and back.</p>
        ${liveLine}
      </div>
    </div>
    <div class="hh-actions">
      <a class="hh-tile primary irl" href="#/nearby/new"><span class="hh-ic">${ic('plus')}</span><span><b>Host a meetup</b><small>We pick a public spot and the route</small></span></a>
      <button class="hh-tile" id="nbChange"><span class="hh-ic">${ic('pin')}</span><span><b>Near ${esc(S.where?.label || '…')}</b><small>Change area</small></span></button>
      ${next ? `<a class="hh-tile" href="#/m/${encodeURIComponent(next.id)}"><span class="hh-ic green">${ic('meet')}</span><span><b>${esc(next.title)}</b><small>${esc(nbDay(next.at))} ${esc(nbTime(next.at))} · ${next.goingCount} going</small></span></a>` : ''}
    </div>
  </section>`;
}

function viewNearby() {
  if (!currentUser) {
    // signed out: the same welcoming front page, with a friendly way in
    app.innerHTML = `${modeSwitch('irl')}${irlHero({ where: null }, null).replace(/<div class="hh-actions">[\s\S]*<\/div>\s*<\/section>$/, '</section>')}
      <div class="card welcomecta">
        <b>Find walks and runs near you</b>
        <span class="muted small">Join friendly meetups that start at busy public places and loop back, or walk and run online with people anywhere.</span>
        <div class="herobtns"><a class="btn" href="#/signup?next=/">Create a free account</a><a class="btn secondary" href="#/signin?next=/">Sign in</a></div>
      </div>
      <div class="card nbsafe">${ic('lock')}<div><b>Meeting people safely</b><span class="muted small">Every meetup starts at a busy public place, on a route the app plans, between 4:30am and 10pm. You can report or block anyone.</span></div></div>`;
    return;
  }
  const S = { where: null, data: null, err: '', act: store.get('pm:nbAct', 'all'), km: store.get('pm:nbKm', 10), view: 'list', when: 'any' }; // always opens on the list; the map is a quick look
  let map = null;
  const render = () => {
    map?.remove(); map = null;
    const d = S.data;
    app.innerHTML = `
      ${modeSwitch('irl')}
      ${irlHero(S, d)}
      <div class="filterbar">
        <div class="fsels">
          <label class="fsel ${S.act !== 'all' ? 'active' : ''}"><select id="nbAct" aria-label="Type">${[['all', 'All types'], ['walk', 'Walks'], ['run', 'Runs']].map(([v, l]) => `<option value="${v}" ${S.act === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
          <label class="fsel ${S.km !== 10 ? 'active' : ''}"><select id="nbKm" aria-label="How far away">${[2, 5, 10, 25].map(k => `<option value="${k}" ${S.km === k ? 'selected' : ''}>Within ${unit === 'mi' ? Math.round(k / KM_PER_MI) + ' mi' : k + ' km'}</option>`).join('')}</select></label>
          <label class="fsel ${S.when !== 'any' ? 'active' : ''}"><select id="nbWhen" aria-label="When">${[['any', 'Any time'], ['today', 'Today'], ['week', 'Next 7 days']].map(([v, l]) => `<option value="${v}" ${S.when === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
        </div>
        <div class="frow2"><button class="textbtn" id="nbMapBtn">${ic(S.view === 'map' ? 'calendar' : 'map')} ${S.view === 'map' ? 'Back to the list' : 'See them on a map'}</button></div>
      </div>
      ${d?.invites?.length ? `<h2 class="h2row">You're invited <span class="muted small">${d.invites.length}</span></h2>${d.invites.map(m => meetCard(m, { away: false })).join('')}` : ''}
      ${d?.mine?.length ? `<h2 class="h2row">Your meetups</h2>${d.mine.map(m => meetCard(m, { away: false })).join('')}` : ''}
      ${S.err ? `<p class="notice">${esc(S.err)}</p>` : !d ? '<div class="card skel" style="height:120px"></div><div class="card skel" style="height:120px"></div>'
        : S.view === 'map' ? '<h2 class="h2row">On the map</h2><div id="nbMap" class="map tall"></div>'
        : (() => {
          const now = Date.now(), endOfToday = new Date(); endOfToday.setHours(23, 59, 59, 999);
          const list = d.meetups.filter(m => S.when === 'any' || (S.when === 'today' ? Date.parse(m.at) <= endOfToday : Date.parse(m.at) - now < 7 * 864e5));
          const nowL = list.filter(m => m.status === 'now'), week = list.filter(m => m.status !== 'now' && Date.parse(m.at) - now < 7 * 864e5), later = list.filter(m => m.status !== 'now' && Date.parse(m.at) - now >= 7 * 864e5);
          const sec = (t, l, empty) => `<h2 class="h2row">${t}</h2>` + (l.length ? l.map(m => meetCard(m)).join('') : empty ? `<div class="empty">${empty}</div>` : '');
          if (!list.length) return `<h2 class="h2row">Near you</h2><div class="card xbusy">${ic('users')}<b>No meetups ${S.when === 'today' ? 'today' : ''} near here yet</b><span class="muted small">Be the first: host one and invite people nearby.</span><a class="btn" href="#/nearby/new">Host a meetup</a></div>`;
          return (nowL.length ? sec('<span class="livedot"></span>Happening now', nowL) : '') + sec('This week', week, 'Nothing else this week. Why not host one?') + (later.length ? sec('Later', later) : '');
        })()}
      <div class="card nbvis">
        <label class="switchrow"><input type="checkbox" class="switch" id="nbVis" ${d?.visible ? 'checked' : ''}><span><b>Let people nearby invite me</b><br>
          <span class="muted small">Hosts near you can send you invites. They only ever see roughly how far away you are, never where.</span></span></label>
      </div>
      <div class="card nbsafe">${ic('lock')}<div><b>Meeting people safely</b><span class="muted small">Meet in busy public places, tell someone where you're going, and trust your instincts. If anyone makes you uncomfortable, report or block them. <a href="#/guidelines">Community Guidelines</a></span></div></div>`;
    $('#nbAct').onchange = e => { S.act = e.target.value; store.set('pm:nbAct', S.act); load(); };
    $('#nbKm').onchange = e => { S.km = Number(e.target.value); store.set('pm:nbKm', S.km); load(); };
    $('#nbWhen').onchange = e => { S.when = e.target.value; render(); };
    $('#nbMapBtn').onclick = () => { S.view = S.view === 'map' ? 'list' : 'map'; render(); };
    $('#nbChange').onclick = async e => {
      e.preventDefault();
      const w = await placeSearchSheet('Show meetups near…');
      if (w) { S.where = { lat: w.lat, lon: w.lon, label: w.label }; store.set('pm:nbStart', S.where); load(); }
    };
    $('#nbVis').onchange = async e => {
      const on = e.target.checked;
      try {
        let body = { on: false };
        if (on) {
          let at = S.where;
          try { at = await nbLocate(); } catch { /* fall back to the chosen area */ }
          if (!at) throw new Error('Choose where you are first.');
          body = { on: true, lat: at.lat, lon: at.lon };
        }
        await api('/meetups/visibility', body);
        toast(on ? 'People hosting nearby can now invite you' : "You're hidden from people nearby", 'info');
      } catch (err) { e.target.checked = !on; toast(err.message, 'info'); }
    };
    if (S.view === 'map' && d && $('#nbMap')) {
      map = PMap.create($('#nbMap'), { center: [S.where.lat, S.where.lon], zoom: 12, minimal: true });
      if (map) {
        const layers = [PMap.dot(map, [S.where.lat, S.where.lon], PMap.color('--me'), { label: 'You' })];
        for (const m of d.meetups) {
          const pin = PMap.pin(map, [m.place.lat, m.place.lon], `${nbDay(m.at)} ${nbTime(m.at)} · ${m.title}`);
          // tap a pin: a small preview card first; tap the card to open the meetup
          const d0 = new Date(m.at);
          pin.bindPopup(`<a class="mpop" href="#/m/${encodeURIComponent(m.id)}">
            <span class="mpop-date"><small>${esc(d0.toLocaleDateString(undefined, { month: 'short' }))}</small><b>${d0.getDate()}</b></span>
            <span class="mpop-body">
              <span class="mpop-when">${m.status === 'now' ? 'Happening now' : `${esc(nbDay(m.at))} · ${esc(nbTime(m.at))}`}</span>
              <b>${esc(m.title)}</b>
              <span class="mpop-meta">${ic('pin')}${esc(m.place.name)}</span>
              <span class="mpop-meta">${m.activity === 'run' ? 'Run' : 'Walk'}${m.distanceKm ? ' · ' + fmtDist(m.distanceKm, 1) : ''} · ${esc(PACES[m.pace]?.[0] || '')} · ${m.goingCount} going</span>
              <span class="mpop-go">View meetup ›</span>
            </span></a>`, { className: 'pm-popup', closeButton: false, maxWidth: 290, minWidth: 250, offset: [0, -6], autoPanPadding: [20, 20] });
          pin.unbindTooltip();
          layers.push(pin);
        }
        if (d.meetups.length) PMap.fit(map, layers, 14);
      }
    }
  };
  const load = async () => {
    S.err = '';
    if (!S.where) S.where = await nbWhere();
    if (!S.where) { S.err = 'Choose where you are to see meetups near you.'; render(); return; }
    render();
    try { S.data = await api(`/meetups?lat=${S.where.lat}&lon=${S.where.lon}&km=${S.km}&activity=${S.act}`); }
    catch (e) { S.err = e.message; }
    render();
  };
  cleanup = () => map?.remove();
  load();
}

// ---- host a meetup: the app picks a busy public meeting point and a loop that ends back there ----
function viewNewMeetup(squadId = null) {
  if (!currentUser) return needSignIn('host a meetup', '/nearby/new');
  const squad = squadId ? (window.pmSquads || {})[squadId] || { id: squadId, name: 'your squad' } : null; // a squad-only meetup
  const soon = new Date(Date.now() + 864e5); soon.setMinutes(0, 0, 0); soon.setHours(9);
  const local = d => new Date(d.getTime() - d.getTimezoneOffset() * 60e3).toISOString().slice(0, 16);
  const F = { step: 'area', activity: store.get('pm:nbHostAct', 'walk'), area: null, spots: null, spot: null, band: null, routes: {}, chosen: null, pace: 'relaxed', err: '', style: store.get('pm:nbStyle', 'scenic') };
  const STYLES = [['scenic', 'tree', 'Scenic', 'Parks, gardens and water'], ['quiet', 'leaf', 'Quiet streets', 'Away from main roads'], ['landmarks', 'landmark', 'Landmarks', 'Busy, famous sights']];
  const bandFor = a => a === 'run' ? '3-6' : '1-3';
  F.band = bandFor(F.activity);
  let map = null;
  const head = (n, title, sub) => `
    <p class="backrow"><a class="backbtn" href="#/nearby" id="hBack">${backArrow}<span>${n > 1 ? 'Back' : 'Events'}</span></a></p>
    <div class="wprog"><span style="width:${n * 25}%"></span></div>
    <p class="muted small" style="margin:10px 0 0;display:flex;align-items:center;gap:8px">${modePill('irl')}<span>Step ${n} of 4</span></p>
    <h1 style="margin:4px 0 6px">${title}</h1>${sub ? `<p class="muted" style="margin:0 0 14px">${sub}</p>` : ''}`;
  const rKey = () => `${F.spot?.id}|${F.activity}|${F.style}|${F.band}`;
  const render = () => {
    map?.remove(); map = null;
    let body = '';
    if (F.step === 'area') body = (squad ? `<p class="squadnote">${ic('users')} Only members of <b>${esc(squad.name)}</b> will see and join this meetup.</p>` : '') + head(1, squad ? 'Plan an in-person squad meetup' : 'Host an in-person meetup', "Tell us roughly where you'd like to start. For everyone's safety we'll suggest a busy public meeting point close by and routes that finish back there.") + `
      <div class="card">
        <div class="row"><label>Walk or run?</label><div class="segctl">${[['walk', 'Walk'], ['run', 'Run']].map(([k, l]) => `<button type="button" class="chip ${F.activity === k ? 'on' : ''}" data-a="${k}">${l}</button>`).join('')}</div></div>
        <div class="row"><label>Roughly where?</label>
          <button class="btn big" id="hHere">${ic('locate')} Near my current location</button>
          <button class="btn secondary" id="hSearch" style="margin-top:8px;width:100%">${ic('search')} Search for an area</button></div>
        <p class="error">${esc(F.err)}</p>
      </div>`;
    else if (F.step === 'spot') body = head(2, 'Choose a meeting point', `Busy, well-known places near <b>${esc(F.area.label)}</b>. Everyone meets here and the route finishes back here.`) + (
      !F.spots ? '<div class="spotgrid">' + Array.from({ length: 4 }, () => '<div class="spotcard skel"><div class="sp-pic"></div><div class="sk sk-line"></div></div>').join('') + '</div><p class="muted small" style="text-align:center">Finding public places nearby…</p>'
      : F.spots.length ? '<div class="spotgrid">' + F.spots.map((p, i) => `
        <button class="spotcard" data-spot="${i}">
          <span class="sp-pic">${p.img ? imgTag(p.img, '', 330) : `<span class="lm-noimg">${ic('landmark')}</span>`}<span class="lm-dist">${p.awayM < 1000 ? Math.round(p.awayM / 50) * 50 + ' m' : fmtDist(p.awayM / 1000, 1)}</span></span>
          <b>${esc(p.name)}</b><span class="muted small">${esc(p.kind || 'Public place')}</span>
        </button>`).join('') + '</div>'
      : `<div class="card xbusy">${ic('landmark')}<b>No busy public places found close by</b><span class="muted small">Try somewhere more central, like a town centre or a big park.</span><button class="btn secondary" id="hArea">Choose another area</button></div>`);
    else if (F.step === 'route') {
      const R = F.routes[rKey()];
      body = head(3, 'Choose a route', `Loops from <b>${esc(F.spot.name)}</b>, always finishing back where you started.`) + `
        <div class="stylepick">${STYLES.map(([k, icon, l, h]) => `<button class="stopt ${F.style === k ? 'on' : ''}" data-style="${k}">${ic(icon)}<b>${l}</b><span>${h}</span></button>`).join('')}</div>
        <div class="bandrow"><span class="muted small">Distance</span>
          <div class="segctl">${[['1-3', 1, 3], ['3-6', 3, 6], ['6-15', 6, 15]].map(([k, lo, hi]) => `<button class="chip ${F.band === k ? 'on' : ''}" data-band="${k}">${unit === 'mi' ? `${+(lo / KM_PER_MI).toFixed(1)}–${+(hi / KM_PER_MI).toFixed(1)} mi` : `${lo}–${hi} km`}</button>`).join('')}</div></div>
        ${!R || (!R.options && !R.error) ? '<div class="xgrid">' + Array.from({ length: 4 }, () => `<div class="xcard skel"><div class="xc-cover"><div class="xc-art"></div><span class="xc-shade"></span><span class="xc-badge xc-finding"><i></i>Planning route</span></div><div class="xc-body"><div class="sk sk-line"></div></div></div>`).join('') + '</div>'
          : R.error ? `<div class="card xbusy">${ic('route')}<b>Couldn't plan routes right now</b><span class="muted small">${esc(R.error)}</span><button class="btn secondary" id="hRetry">Try again</button></div>`
          : '<div class="xgrid">' + R.options.map((o, i) => {
              const photo = o.stops.find(x => x.img)?.img || o.cover?.img || F.spot.img;
              return `<div class="xcard" role="button" tabindex="0" data-route="${i}">
                <div class="xc-cover ${photo ? 'photo' : ''}"><div class="xc-art">${coverArt(o.line)}</div>${imgTag(photo, 'xc-img')}<span class="xc-shade"></span>
                  <span class="xc-badge">${fmtDist(o.distanceM / 1000, 1)} · loop</span>
                  ${photo ? `<span class="xc-trace">${routeSvg(o.line.filter((_, k) => k % Math.max(1, Math.ceil(o.line.length / 60)) === 0), 46)}</span>` : ''}
                  <b class="xc-title">${esc(o.title)}</b></div>
                <div class="xc-body"><span class="xc-stops">${o.stops.length ? `<b>Passes</b> ${o.stops.map(x => esc(x.name.replace(/,\s.*$/, ''))).join(' · ')}` : 'A loop of the right length'} · back to ${esc(F.spot.name)}</span></div>
              </div>`; }).join('') + '</div>'
            + (R.more ? `<div class="xmore"><button class="btn secondary" id="hMore" ${R.loading ? 'disabled' : ''}>${R.loading ? '<span class="spin"></span> Finding more…' : 'Load more routes'}</button></div>` : '')}`;
    } else {
      const o = F.chosen.o;
      body = head(4, 'Final details') + `
        <div class="card mplan">
          <div id="hMap" class="map" style="height:220px"></div>
          <div class="mp-row" style="margin-top:10px">${ic('pin')}<div><b>Start &amp; finish: ${esc(F.spot.name)}</b><span class="muted small">${esc((STYLES.find(x => x[0] === F.chosen.style) || [])[2] || '')} · ${esc(o.title)} · ${fmtDist(o.distanceM / 1000, 1)} loop</span></div>
            <button class="textbtn small" id="hChange">Change</button></div>
        </div>
        <form class="card" id="mForm" novalidate>
          <div class="row"><label for="mTitle">Name</label><input id="mTitle" maxlength="80" value="${esc(F.title || (F.activity === 'run' ? 'Run' : 'Walk') + ' from ' + F.spot.name)}"></div>
          <div class="row"><label for="mAt">When</label><input id="mAt" type="datetime-local" value="${F.at || local(soon)}" min="${local(new Date())}">
            <p class="muted small" style="margin:6px 0 0">${ic('lock')} For safety, in-person meetups start between 4:30am and 10pm.</p></div>
          <div class="row"><label>Pace</label><div class="levelpick">${Object.entries(PACES).map(([k, [l, h]]) => `<button type="button" class="level ${F.pace === k ? 'on' : ''}" data-p="${k}"><b>${l}</b><span>${h}</span></button>`).join('')}</div></div>
          <div class="row"><label for="mMax">How many people, including you?</label><select id="mMax">${[4, 6, 8, 10, 12, 15, 20, 30].map(n => `<option value="${n}" ${n === 8 ? 'selected' : ''}>${n}</option>`).join('')}</select></div>
          <div class="row"><label for="mDesc">Anything people should know? <span class="muted">(optional)</span></label><textarea id="mDesc" rows="3" maxlength="600" placeholder="e.g. Coffee afterwards. I'll be wearing a red jacket."></textarea></div>
          <p class="error" id="mErr"></p>
          <button class="btn big" type="submit">Post meetup</button>
          <p class="muted small" style="text-align:center;margin:10px 0 0">By posting you agree to the <a href="#/guidelines">Community Guidelines</a>.</p>
        </form>`;
    }
    app.innerHTML = body;
    wire();
  };
  const go = step => { F.step = step; F.err = ''; render(); window.scrollTo(0, 0); };
  async function setArea(a) {
    F.area = a; F.spots = null; F.spot = null; go('spot');
    try { F.spots = (await api(`/meetups/spots?lat=${a.lat}&lon=${a.lon}&activity=${F.activity}`)).spots; } catch (e) { F.spots = []; toast(e.message, 'info'); }
    if (F.step === 'spot') render();
  }
  async function loadRoutes(more = false) {
    const k = rKey(), R = F.routes[k] ||= {};
    if (R.options && !more) return;
    if (more) { R.loading = true; render(); }
    const page = more ? (R.page || 0) + 1 : 0;
    try {
      const r = await api('/meetups/routes', { spotId: F.spot.id, activity: F.activity, style: F.style, band: F.band, page });
      const seen = new Set((R.options || []).map(o => o.title + '|' + Math.round(o.distanceM / 200)));
      const fresh = r.options.map(o => ({ ...o, page })).filter(o => !seen.has(o.title + '|' + Math.round(o.distanceM / 200)));
      R.options = (R.options || []).concat(fresh); R.page = page; R.more = r.more && (!more || fresh.length > 0); R.error = null;
    } catch (e) { if (more) R.more = false; else R.error = e.message; }
    R.loading = false;
    if (F.step === 'route' && rKey() === k) render();
  }
  function wire() {
    $('#hBack').onclick = e => {
      if (F.step === 'area') return; // plain link back to Nearby
      e.preventDefault();
      keepDetails();
      go({ spot: 'area', route: 'spot', details: 'route' }[F.step]);
    };
    app.querySelectorAll('[data-a]').forEach(b => b.onclick = () => { F.activity = b.dataset.a; F.band = bandFor(F.activity); store.set('pm:nbHostAct', F.activity); app.querySelectorAll('[data-a]').forEach(x => x.classList.toggle('on', x === b)); });
    $('#hHere')?.addEventListener('click', async () => {
      try { const p = await nbLocate(); setArea({ ...p, label: 'your location' }); } catch (e) { F.err = e.message; render(); }
    });
    $('#hSearch')?.addEventListener('click', async () => { const p = await placeSearchSheet('Roughly where?'); if (p) setArea(p); });
    $('#hArea')?.addEventListener('click', () => go('area'));
    app.querySelectorAll('[data-spot]').forEach(b => b.onclick = () => { F.spot = F.spots[b.dataset.spot]; go('route'); loadRoutes(); });
    app.querySelectorAll('[data-band]').forEach(b => b.onclick = () => { F.band = b.dataset.band; render(); loadRoutes(); });
    app.querySelectorAll('[data-style]').forEach(b => b.onclick = () => { F.style = b.dataset.style; store.set('pm:nbStyle', F.style); render(); loadRoutes(); });
    $('#hRetry')?.addEventListener('click', () => { delete F.routes[rKey()]; render(); loadRoutes(); });
    $('#hMore')?.addEventListener('click', () => loadRoutes(true));
    app.querySelectorAll('[data-route]').forEach(b => {
      b.onclick = () => { const o = F.routes[rKey()].options[b.dataset.route]; F.chosen = { o, band: F.band, style: F.style, page: o.page || 0 }; go('details'); };
      b.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); b.click(); } };
    });
    if (F.step === 'details') {
      const o = F.chosen.o;
      map = PMap.create($('#hMap'), { center: [F.spot.lat, F.spot.lon], zoom: 14, minimal: true });
      if (map) {
        const line = PMap.line(map, o.line, PMap.color('--accent'), { weight: 5 });
        PMap.dot(map, [F.spot.lat, F.spot.lon], PMap.color('--me'), { label: 'Start & finish' });
        PMap.fit(map, [line]);
      }
      $('#hChange').onclick = () => { keepDetails(); go('route'); };
      app.querySelectorAll('[data-p]').forEach(b => b.onclick = () => { F.pace = b.dataset.p; app.querySelectorAll('[data-p]').forEach(x => x.classList.toggle('on', x === b)); });
      $('#mForm').onsubmit = async e => {
        e.preventDefault();
        const err = t => { $('#mErr').textContent = t; };
        const title = $('#mTitle').value.trim(), at = new Date($('#mAt').value);
        if (!title) return err('Give your meetup a name.');
        if (!(at.getTime() > Date.now())) return err('Pick a time in the future.');
        const mins = at.getHours() * 60 + at.getMinutes();
        if (mins >= 22 * 60 || mins < 4 * 60 + 30) return err("For everyone's safety, in-person meetups can only start between 4:30am and 10pm. Online events can be any time.");
        const btn = e.target.querySelector('[type=submit]'); btn.disabled = true;
        try {
          const m = await api('/meetups', { title, activity: F.activity, at: at.toISOString(), spotId: F.spot.id, style: F.chosen.style, band: F.chosen.band, page: F.chosen.page, optionId: o.id, tzOffset: at.getTimezoneOffset(),
            pace: F.pace, maxPeople: Number($('#mMax').value), description: $('#mDesc').value.trim(), squadId: squad?.id || null });
          toast('Your meetup is up! Invite people nearby.', 'info');
          location.hash = '#/m/' + m.id;
        } catch (ex) { err(ex.message); btn.disabled = false; }
      };
    }
  }
  const keepDetails = () => { if ($('#mTitle')) F.title = $('#mTitle').value; if ($('#mAt')) F.at = $('#mAt').value; };
  cleanup = () => map?.remove();
  render();
}

// ---- one meetup ----
function viewMeetup(id) {
  if (!currentUser) return needSignIn('see this meetup', '/m/' + id);
  let map = null, m = null;
  const render = () => {
    map?.remove(); map = null;
    const over = m.status === 'ended' || m.status === 'cancelled';
    app.innerHTML = `
      <p class="backrow"><a class="backbtn" href="#/nearby">${backArrow}<span>Events</span></a></p>
      ${m.status === 'cancelled' ? '<p class="notice">This meetup was cancelled.</p>' : m.status === 'ended' ? '<p class="notice">This meetup has finished.</p>' : ''}
      <div class="mhead">
        <div class="mc-date big"><span>${esc(new Date(m.at).toLocaleDateString(undefined, { month: 'short' }))}</span><b>${new Date(m.at).getDate()}</b><span>${esc(new Date(m.at).toLocaleDateString(undefined, { weekday: 'short' }))}</span></div>
        <div>${modePill('irl', ' · ' + (m.activity === 'run' ? 'Run' : 'Walk'))}${m.sample ? ' ' + sampleTag({ sample: true }) : ''}
          <h1 style="margin:6px 0 2px">${esc(m.title)}</h1>
          <p class="muted" style="margin:0">${esc(nbDay(m.at))} at ${esc(nbTime(m.at))}</p></div>
      </div>
      <div class="card mplace">
        <div class="mp-row">${ic('pin')}<div><b>${esc(m.place.name)}</b><span class="muted small">${m.route ? 'Meeting point · start &amp; finish' : 'Meeting point'}</span></div>
          <a class="btn secondary sm" href="${directionsUrl(m.place)}" target="_blank" rel="noopener">Directions</a></div>
        <div id="mpMap" class="map" style="height:${m.route ? 260 : 200}px;margin-top:10px"></div>
        ${m.route ? `<p class="muted small" style="margin:10px 0 0">${ic('route')} <b>${esc(m.route.title)}</b> · ${fmtDist(m.route.distanceM / 1000, 1)} loop chosen by PaceMates, through busy, well-known places and back to the start.</p>
          ${m.route.stops.length ? `<ol class="xstops mstops">${m.route.stops.map((x, n) => `<li><span class="xs-pic">${x.img ? imgTag(x.img, '', 120) : ''}<i>${n + 1}</i></span><div><b>${esc(x.name.replace(/,\s.*$/, ''))}</b></div></li>`).join('')}</ol>` : ''}` : ''}
      </div>
      <div class="card"><div class="statgrid" style="margin-top:0">
        <div><b>${m.distanceKm ? fmtDist(m.distanceKm, 1) : '—'}</b><span>Distance</span></div>
        <div><b>${esc(PACES[m.pace]?.[0] || '')}</b><span>Pace</span></div>
        <div><b>${m.goingCount}/${m.maxPeople}</b><span>Going</span></div></div>
        ${m.description ? `<p style="margin:12px 0 0">${esc(m.description)}</p>` : ''}</div>
      <div class="mactions">
        ${over ? '' : m.amHost ? `<button class="btn big" id="mInvite">${ic('users')} Invite people nearby</button>`
          : m.amGoing ? `<button class="btn big secondary" id="mLeave">You're going · Can't make it</button><button class="btn" id="mInvite" style="margin-top:8px">${ic('users')} Invite people nearby</button>`
          : m.spotsLeft ? `<button class="btn big" id="mJoin">${m.invitedMe ? 'Accept invite · ' : ''}I'm going</button>` : '<p class="muted" style="text-align:center">This meetup is full.</p>'}
        ${!over ? `<button class="btn secondary" id="mShare" style="margin-top:8px">${ic('share')} Share</button>` : ''}
      </div>
      <h2 class="h2row">Who's going <span class="muted small">${m.going.length}</span></h2>
      <div class="card">${m.going.map(p => `
        <div class="person">
          <a class="avatar" href="#/u/${encodeURIComponent(p.id)}">${esc(initialsOf(p.name))}</a>
          <a class="pbody" href="#/u/${encodeURIComponent(p.id)}"><b>${esc(p.name)}${sampleTag(p)}</b><span class="muted small">${p.isHost ? `Host · ${m.host.reliability}% reliable` : esc(p.location || '')}</span></a>
          ${m.amHost && !p.isHost && !over ? `<button class="textbtn small" data-rm="${esc(p.id)}" data-nm="${esc(p.name)}">Remove</button>` : ''}
        </div>`).join('')}</div>
      <h2 class="h2row">Questions &amp; updates</h2>
      <div class="card mcomments">
        ${m.comments.length ? m.comments.map(c => `<div class="mcm" data-cid="${c.id}"><span class="avatar sm">${esc(initialsOf(c.name))}</span><div><b>${esc(c.name.split(' ')[0])}</b> <span class="muted small">${esc(journeyWhen(c.at))}</span>
          ${c.mine || m.amHost ? '<button class="cb-more" data-del aria-label="Delete">×</button>' : '<button class="cb-more" data-rep aria-label="More options">•••</button>'}<p>${esc(c.text)}</p></div></div>`).join('')
          : '<p class="muted small" style="margin:0">No messages yet. Ask a question or say how to find you.</p>'}
        ${m.status !== 'cancelled' ? '<form class="sharebox" id="mcForm" style="margin-top:12px"><input id="mcText" maxlength="400" placeholder="Ask a question or post an update…" autocomplete="off"><button class="btn">Post</button></form>' : ''}
      </div>
      <div class="card nbsafe">${ic('lock')}<div><b>Meeting people safely</b><span class="muted small">Meet in a busy public place and tell someone where you're going. You can report or block anyone from their profile.</span></div></div>
      <p style="text-align:center;margin-top:12px">${m.amHost && !over ? '<button class="textbtn" id="mCancel">Cancel this meetup</button>' : !m.amHost ? '<button class="textbtn" id="mReport">Report this meetup</button>' : ''}</p>`;
    map = PMap.create($('#mpMap'), { center: [m.place.lat, m.place.lon], zoom: 16, minimal: true });
    if (map) {
      if (m.route) {
        const line = PMap.line(map, m.route.line, PMap.color('--accent'), { weight: 5 });
        m.route.stops.forEach((x, n) => PMap.pin(map, [x.lat, x.lon], `${n + 1}. ${x.name}`));
        PMap.dot(map, [m.place.lat, m.place.lon], PMap.color('--me'), { label: 'Start & finish' });
        PMap.fit(map, [line]);
      } else PMap.pin(map, [m.place.lat, m.place.lon], m.place.name);
    }
    const act = async (path, body = {}, msg) => { try { m = await api(`/meetups/${encodeURIComponent(id)}/${path}`, body); if (msg) toast(msg, 'info'); render(); } catch (e) { toast(e.message, 'info'); } };
    $('#mJoin')?.addEventListener('click', () => act('join', {}, "You're going! See you there."));
    $('#mLeave')?.addEventListener('click', async () => { if (await pmSheet({ icon: 'leave', title: "Can't make it?", text: 'Let the host know by leaving, so someone else can take your spot.', ok: 'Leave', cancel: 'Stay' })) act('leave', {}, 'You left the meetup'); });
    $('#mCancel')?.addEventListener('click', async () => { if (await pmSheet({ icon: 'leave', tone: 'danger', title: 'Cancel this meetup?', text: "Everyone going gets a message to say it's off.", ok: 'Cancel meetup', cancel: 'Keep it' })) act('cancel', {}, 'Meetup cancelled'); });
    $('#mReport')?.addEventListener('click', () => pmReport({ kind: 'meetup', targetId: m.id, what: 'this meetup' }));
    $('#mInvite')?.addEventListener('click', () => inviteNearbySheet(m));
    $('#mShare')?.addEventListener('click', async () => {
      const url = location.origin + '/#/m/' + m.id, text = `In-person meetup: ${m.title}, ${nbDay(m.at)} ${nbTime(m.at)}. We meet at ${m.place.name}. Join me on PaceMates`;
      if (navigator.share) { try { await navigator.share({ title: m.title, text, url }); } catch { /* cancelled */ } }
      else { try { await navigator.clipboard.writeText(url); toast('Link copied', 'info'); } catch { toast(url, 'info'); } }
    });
    app.querySelectorAll('[data-rm]').forEach(b => b.onclick = async () => {
      if (await pmSheet({ icon: 'leave', tone: 'danger', title: `Remove ${b.dataset.nm}?`, text: "They'll be taken off this meetup and can't rejoin it.", ok: 'Remove', cancel: 'Keep them' })) act('remove', { userId: b.dataset.rm }, `${b.dataset.nm} was removed`);
    });
    app.querySelectorAll('[data-del]').forEach(b => b.onclick = () => act('uncomment', { id: b.closest('.mcm').dataset.cid }));
    app.querySelectorAll('[data-rep]').forEach(b => b.onclick = () => {
      const c = m.comments.find(x => x.id === b.closest('.mcm').dataset.cid); if (!c) return;
      pmActions(`Message from ${c.name.split(' ')[0]}`, [
        { label: 'Report message', icon: 'flag', run: () => pmReport({ kind: 'mcomment', targetId: c.id, what: 'this message' }) },
        { label: `Block ${c.name.split(' ')[0]}`, icon: 'leave', danger: true, run: () => pmBlock(c.userId, c.name) },
      ]);
    });
    $('#mcForm')?.addEventListener('submit', async e => {
      e.preventDefault();
      const text = $('#mcText').value.trim(); if (!text) return;
      e.target.querySelector('button').disabled = true;
      await act('comment', { text });
    });
  };
  const load = async () => {
    try { m = await api('/meetups/' + encodeURIComponent(id)); }
    catch (e) { app.innerHTML = `<p class="backrow"><a class="backbtn" href="#/nearby">${backArrow}<span>Events</span></a></p><div class="empty">${esc(e.message)}</div>`; return; }
    render();
  };
  cleanup = () => map?.remove();
  load();
}

// pick people nearby (who chose to be findable) and send them an invite message
async function inviteNearbySheet(m) {
  let people;
  try { people = (await api('/meetups/people?meetup=' + encodeURIComponent(m.id))).people; } catch (e) { return toast(e.message, 'info'); }
  const wrap = document.createElement('div');
  wrap.className = 'sheetwrap';
  const picked = new Set();
  wrap.innerHTML = `<div class="sheet-bg"></div><div class="sheetx" role="dialog" aria-modal="true" aria-label="Invite people nearby"><span class="sh-grab" aria-hidden="true"></span>
    <h3 style="margin:4px 0 4px">Invite people nearby</h3>
    <p class="muted small" style="margin:0 0 12px">People near ${esc(m.place.name)} who are happy to be invited. They'll get a message from you.</p>
    <div class="invlist">${people.length ? people.map(p => `
      <button class="invp ${p.invited ? 'done' : ''}" data-id="${esc(p.id)}" ${p.invited ? 'disabled' : ''}>
        <span class="avatar">${esc(initialsOf(p.name))}</span>
        <span class="pbody"><b>${esc(p.name)}${sampleTag(p)}</b><span class="muted small">${esc(p.away)}${p.tags.length ? ' · ' + esc(p.tags.join(' · ')) : ''}</span></span>
        <span class="invtick">${p.invited ? 'Invited' : ''}</span>
      </button>`).join('') : `<p class="muted small">Nobody nearby has turned on invites yet. Share the link instead, and ask friends to turn on "Let people nearby invite me" under Events › In person.</p>`}</div>
    ${people.length ? '<input id="invMsg" maxlength="300" placeholder="Add a note (optional)" style="margin-top:10px">' : ''}
    <div class="sh-btns"><button class="sh-cancel">Close</button>${people.length ? '<button class="btn" id="invGo" disabled>Send invites</button>' : ''}</div></div>`;
  document.body.appendChild(wrap);
  requestAnimationFrame(() => wrap.classList.add('in'));
  const close = () => { wrap.classList.remove('in'); setTimeout(() => wrap.remove(), 220); };
  wrap.querySelector('.sheet-bg').onclick = close;
  wrap.querySelector('.sh-cancel').onclick = close;
  const go = wrap.querySelector('#invGo');
  wrap.querySelectorAll('.invp:not(.done)').forEach(b => b.onclick = () => {
    const id = b.dataset.id;
    if (picked.has(id)) picked.delete(id); else picked.add(id);
    b.classList.toggle('on', picked.has(id)); b.querySelector('.invtick').textContent = picked.has(id) ? '✓' : '';
    go.disabled = !picked.size; go.textContent = picked.size ? `Send ${picked.size} ${picked.size === 1 ? 'invite' : 'invites'}` : 'Send invites';
  });
  go?.addEventListener('click', async () => {
    go.disabled = true;
    try {
      const r = await api(`/meetups/${encodeURIComponent(m.id)}/invite`, { userIds: [...picked], text: wrap.querySelector('#invMsg')?.value.trim() || '' });
      toast(r.sent ? `${r.sent} ${r.sent === 1 ? 'invite' : 'invites'} sent` : 'No invites sent', 'info');
      close();
    } catch (e) { toast(e.message, 'info'); go.disabled = false; }
  });
}
