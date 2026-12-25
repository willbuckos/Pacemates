/* Journeys: your history of walks and runs (from events and from Explore), each with its route. */
'use strict';

// a tiny route outline drawn as SVG (cheap: no map needed for the list)
function routeSvg(pts, size = 64) {
  if (!pts || pts.length < 2) return `<div class="jshape empty">${ic('map')}</div>`;
  const k = Math.cos(pts[0][0] * Math.PI / 180);
  const xs = pts.map(p => p[1] * k), ys = pts.map(p => -p[0]);
  const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
  const span = Math.max(maxX - minX, maxY - minY) || 1, pad = 7, s = (size - pad * 2) / span;
  const ox = pad + (size - pad * 2 - (maxX - minX) * s) / 2, oy = pad + (size - pad * 2 - (maxY - minY) * s) / 2;
  const d = xs.map((x, i) => `${(ox + (x - minX) * s).toFixed(1)},${(oy + (ys[i] - minY) * s).toFixed(1)}`).join(' ');
  const [ex, ey] = d.split(' ').pop().split(',');
  return `<svg class="jshape" viewBox="0 0 ${size} ${size}" width="${size}" height="${size}" aria-hidden="true">
    <polyline points="${d}" fill="none" style="stroke:var(--accent)" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>
    <circle cx="${ex}" cy="${ey}" r="3.5" style="fill:var(--text);stroke:var(--surface)" stroke-width="1.5"/></svg>`;
}
const paceText = (ms, km) => (km >= 0.05 ? fmtPace(ms, km) : '–');
const journeyWhen = iso => new Date(iso).toLocaleString(undefined, { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
function journeyStatus(j) {
  if (j.inProgress) return '<span class="jbadge live">In progress</span>';
  if (j.kind === 'event') return j.finished ? `<span class="jbadge done">Finished${j.rank ? ' · ' + ordinal(j.rank) : ''}</span>` : j.stopped ? '<span class="jbadge">Ended early</span>' : '<span class="jbadge">Didn\'t finish</span>';
  return j.finished ? '<span class="jbadge done">Completed</span>' : '<span class="jbadge">Ended early</span>';
}

function viewJourneys() {
  if (!currentUser) return needSignIn('see your journeys', '/journeys');
  let list = null, err = '', filter = store.get('pm:jFilter', 'all');
  const render = () => {
    const shown = (list || []).filter(j => filter === 'all' || j.activity === filter);
    const done = (list || []).filter(j => !j.inProgress);
    const totalKm = done.reduce((s, j) => s + j.distanceKm, 0);
    app.innerHTML = `
      <p class="backrow"><a class="backbtn" href="#/account"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg><span>Profile</span></a></p>
      <h1>Your journeys</h1>
      <p class="muted">Every walk and run you've done, from events and from Explore.</p>
      ${err ? `<p class="notice">${esc(err)}</p>` : ''}
      ${list === null ? (err ? '' : '<p class="muted">Loading…</p>') : `
      <div class="card jsummary">
        <div class="statgrid" style="margin-top:0">
          <div><b>${done.length}</b><span>Journeys</span></div>
          <div><b>${fmtDist(totalKm, 1)}</b><span>Total distance</span></div>
          <div><b>${fmtDur(done.reduce((s, j) => s + j.timeMs, 0))}</b><span>Time moving</span></div>
        </div>
      </div>
      <div class="segctl" style="margin:4px 0 12px">
        ${[['all', 'All'], ['run', 'Runs'], ['walk', 'Walks']].map(([k, l]) => `<button class="chip ${filter === k ? 'on' : ''}" data-f="${k}">${l}</button>`).join('')}
      </div>
      ${shown.length ? shown.map(j => `
        <a class="card jcard" href="#/j/me/${encodeURIComponent(j.id)}">
          ${routeSvg(j.shape)}
          <div class="jbody">
            <div class="jtitle"><b>${esc(j.title)}</b></div>
            <div class="muted small">${j.activity === 'run' ? 'Run' : 'Walk'} · ${j.kind === 'event' ? 'Event' : 'Explore'} · ${esc(journeyWhen(j.at))}</div>
            <div class="jstats"><b>${fmtDist(j.distanceKm)}</b><span>${fmtDur(j.timeMs)}</span><span>${paceText(j.timeMs, j.distanceKm)}</span>${journeyStatus(j)}</div>
          </div>
        </a>`).join('') : `<div class="empty">${list.length ? 'No ' + (filter === 'run' ? 'runs' : 'walks') + ' yet.' : 'No journeys yet. Join an <a href="#/">event</a> or head out with <a href="#/explore">Explore</a>, and your walks and runs will appear here.'}</div>`}`}`;
    app.querySelectorAll('[data-f]').forEach(b => b.onclick = () => { filter = b.dataset.f; store.set('pm:jFilter', filter); render(); });
  };
  const load = async () => {
    try { list = (await api('/history')).journeys; err = ''; }
    catch (e) { err = e.message; if (e.offline) setTimeout(() => { if (location.hash === '#/journeys') load(); }, 4000); }
    render();
  };
  render(); load();
  onUnitChange = render;
}

function viewJourney(id) {
  if (!currentUser) return needSignIn('see your journeys', '/journeys');
  let j = null, map = null;
  app.innerHTML = '<p class="muted">Loading…</p>';
  const render = () => {
    map?.remove(); map = null;
    if (!j) return;
    app.innerHTML = `
      <p class="backrow"><a class="backbtn" href="#/journeys"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg><span>All journeys</span></a></p>
      <h1>${actIcon(j.activity)} ${esc(j.title)}</h1>
      <div class="meta" style="margin-top:0">
        <span>${ic(j.kind === 'event' ? 'calendar' : 'compass')}${j.kind === 'event' ? 'Event' : 'Explore'}</span>
        <span>${ic('clock')}${esc(journeyWhen(j.at))}</span>
        ${j.people > 1 ? `<span>${ic('users')}with ${j.people - 1} other${j.people > 2 ? 's' : ''}</span>` : ''}
        ${journeyStatus(j)}
      </div>
      <div class="card mystats" style="margin-top:14px">
        <div class="bignum">${toUnit(j.distanceKm).toFixed(2)}</div>
        <div class="muted">${unitLabel()}${j.targetKm && Math.abs(j.targetKm - j.distanceKm) > 0.01 ? ` of ${fmtDist(j.targetKm, 1)} planned` : ''}</div>
        <div class="statgrid">
          <div><b>${fmtDur(j.timeMs)}</b><span>Time</span></div>
          <div><b>${paceText(j.timeMs, j.distanceKm)}</b><span>Avg pace</span></div>
          <div><b>${j.rank ? '#' + j.rank : (j.finished ? '✓' : '–')}</b><span>${j.rank ? 'Place' : 'Finished'}</span></div>
        </div>
      </div>
      <div class="card">
        ${j.route.length > 1 ? '<div id="jMap" class="map tall"></div>' : '<p class="muted" style="margin:0">No route was recorded for this one.</p>'}
        ${j.kind === 'event' && j.route.length > 1 ? '<p class="muted small" style="margin:8px 0 0">' + ic('lock') + ' Event routes leave out the 200 m around where you started, same as everyone else sees.</p>' : ''}
      </div>
      ${j.eventId ? `<a class="btn secondary big" href="#/e/${encodeURIComponent(j.eventId)}">${ic('globe')} Open the online event</a>` : ''}
      ${j.kind === 'explore' ? '<button class="btn linkish" id="jDelete">Delete this journey</button>' : ''}`;
    if (j.route.length > 1) {
      map = PMap.create($('#jMap'));
      if (map) {
        const line = PMap.line(map, j.route, PMap.color('--accent'), { weight: 6 });
        PMap.dot(map, j.route[0], PMap.color('--ok'), { label: 'Start' });
        PMap.dot(map, j.route[j.route.length - 1], PMap.color('--me'), { label: j.finished ? 'Finish' : 'End' });
        PMap.fit(map, [line]);
      }
    }
    $('#jDelete')?.addEventListener('click', async () => {
      if (!await pmSheet({ icon: 'leave', tone: 'danger', title: 'Delete this journey?', text: "This can't be undone.", ok: 'Delete', cancel: 'Keep it' })) return;
      try { await api('/history/delete', { id: j.id }); toast('Journey deleted', 'info'); location.hash = '#/journeys'; }
      catch (e) { toast(e.message, 'info'); }
    });
  };
  api('/history/' + encodeURIComponent(id))
    .then(x => { j = x; render(); })
    .catch(e => { app.innerHTML = `<div class="empty">${esc(e.message)} <a href="#/journeys">Back to your journeys</a></div>`; });
  onUnitChange = render;
  cleanup = () => { map?.remove(); };
}
