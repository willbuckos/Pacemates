/* Compete (challenges + leaderboards + people), public profiles, messages and invites.
   Uses helpers from app.js (api, $, esc, ic, toast, fmtDist, fmtDur, fmtWhen, levelTag, ordinal…). */
'use strict';

const initialsOf = n => (n || '?').split(/\s+/).map(w => w[0] || '').join('').slice(0, 2).toUpperCase();
const paceStr = sec => { if (!sec) return '–'; const v = unit === 'mi' ? sec * KM_PER_MI : sec; return `${Math.floor(v / 60)}:${String(Math.round(v % 60)).padStart(2, '0')} /${unitLabel()}`; };
const PERIOD = { week: 'This week', month: 'This month', ongoing: 'All time' };
const METRIC = { distance: 'Most distance', journeys: 'Most walks & runs' };
const ACT = { any: 'Walks & runs', run: 'Runs only', walk: 'Walks only' };

// sub-navigation shared by the three Compete pages
function competeNav(active) {
  const item = (key, href, label) => `<a class="chip ${active === key ? 'on' : ''}" href="${href}">${label}</a>`;
  return `<div class="segctl competenav">${item('challenges', '#/compete', 'Challenges')}${item('leaderboard', '#/leaderboard', 'Leaderboards')}${item('people', '#/people', 'People')}</div>`;
}

// a person row used across search, standings and messages
function personRow(u, right = '', href = `#/u/${encodeURIComponent(u.userId || u.id)}`) {
  return `<a class="person" href="${href}">
    <div class="avatar">${esc(initialsOf(u.name))}</div>
    <div class="pbody"><b>${esc(u.name)}${sampleTag(u)}${u.live ? ' <span class="livedot" title="Out now"></span>' : ''}</b><span class="muted small">${esc(u.location || '')}</span></div>
    ${right}</a>`;
}

// ===================== Challenges =====================
// ---- shared bits for challenge pages ----
const chLeft = c => {
  if (!c.periodEnd) return 'Never resets';
  const ms = Date.parse(c.periodEnd) - Date.now(), d = Math.floor(ms / 864e5), h = Math.floor(ms / 3600e3);
  return ms <= 0 ? 'Resetting now' : d >= 1 ? `Resets in ${d} day${d === 1 ? '' : 's'}` : `Resets in ${Math.max(1, h)} hour${h === 1 ? '' : 's'}`;
};
const chTags = c => `<span class="ch-tags"><span class="pc-tag">${METRIC[c.metric]}</span><span class="pc-tag">${ACT[c.activity]}</span><span class="pc-tag">${PERIOD[c.period]}</span></span>`;
const chVal = (c, s) => c.metric === 'journeys' ? `${s.value} ${s.value === 1 ? 'journey' : 'journeys'}` : fmtDist(s.km, 1);
const miniAv = (name, cls = '') => `<span class="mini-av ${cls}" style="--av:${avColor(name)}">${esc(initialsOf(name))}</span>`;

function viewCompete() {
  if (!currentUser) return needSignIn('compete with friends', '/compete');
  let creating = false;
  const draft = { name: '', metric: 'distance', activity: 'any', period: 'month', invite: [] };
  const render = async () => {
    let data;
    try { data = await api('/challenges'); } catch (e) { app.innerHTML = competeNav('challenges') + `<p class="notice">${esc(e.message)}</p>`; return; }
    const tiles = (key, opts) => `<div class="chopts">${opts.map(([v, icon, l, h]) => `<button type="button" class="chopt ${draft[key] === v ? 'on' : ''}" data-k="${key}" data-v="${v}">${ic(icon)}<b>${l}</b>${h ? `<span>${h}</span>` : ''}</button>`).join('')}</div>`;
    const seg = (key, opts) => `<div class="segctl">${Object.entries(opts).map(([v, l]) => `<button type="button" class="chip ${draft[key] === v ? 'on' : ''}" data-k="${key}" data-v="${v}">${l}</button>`).join('')}</div>`;
    app.innerHTML = `
      ${competeNav('challenges')}
      <div class="peoplehead">
        <h1>Challenges</h1>
        <p class="muted">Friendly competitions with friends. Every walk and run you each do counts automatically.</p>
        ${creating ? '' : `<button class="btn" id="newCh">${ic('plus')} Start a challenge</button>`}
      </div>
      ${creating ? `
      <form class="card chform" id="chForm" novalidate>
        <h2 style="margin:0 0 12px">New challenge</h2>
        <div class="row"><label for="chName">Name</label><input id="chName" maxlength="60" placeholder="e.g. November distance battle" value="${esc(draft.name)}"></div>
        <div class="row"><label>Who wins?</label>${tiles('metric', [['distance', 'route', 'Most distance', 'Total km covered'], ['journeys', 'flame', 'Most outings', 'Number of walks & runs']])}</div>
        <div class="row"><label>What counts</label>${seg('activity', { any: 'Walks & runs', run: 'Runs', walk: 'Walks' })}</div>
        <div class="row"><label>Starts again</label>${seg('period', { week: 'Every week', month: 'Every month', ongoing: 'Never' })}</div>
        <div class="row"><label for="chFind">Invite people</label>
          ${draft.invite.length ? `<div class="chpicked">${draft.invite.map(u => `<span class="chpick">${miniAv(u.name)}${esc(u.name.split(' ')[0])}<button type="button" data-unpick="${u.id}" aria-label="Remove ${esc(u.name)}">×</button></span>`).join('')}</div>` : ''}
          <div class="searchbox big">${ic('search')}<input id="chFind" placeholder="Search by name" autocomplete="off"></div>
          <div id="chResults" class="chresults"></div></div>
        <p class="error" id="chErr"></p>
        <button class="btn big" type="submit">${ic('trophy')} Start challenge</button>
        <button class="btn linkish" type="button" id="chCancel" style="color:var(--muted)">Cancel</button>
      </form>` : ''}
      ${data.challenges.length ? `<div class="chlist">${data.challenges.map(c => {
        const top = c.standings.slice(0, 3), leader = c.standings[0]?.value || 0;
        const myPos = c.standings.findIndex(s => s.userId === currentUser.id);
        return `<a class="chcard2" href="#/c/${c.id}">
          <div class="chc-head">
            <span class="chc-ic">${ic('trophy')}</span>
            <div class="chc-t"><b>${esc(c.name)}</b>${chTags(c)}</div>
            ${myPos >= 0 ? `<span class="chc-pos ${myPos === 0 ? 'first' : ''}"><small>You're</small><b>${ordinal(myPos + 1)}</b></span>` : ''}
          </div>
          <div class="chc-board">${top.map((s, i) => `
            <div class="chc-row ${s.userId === currentUser.id ? 'me' : ''}">
              <span class="rank ${'r' + (i + 1)}">${i + 1}</span>${miniAv(s.name)}
              <span class="chc-name">${esc(s.userId === currentUser.id ? 'You' : s.name.split(' ')[0])}${s.live ? '<span class="livedot"></span>' : ''}</span>
              <span class="chc-bar"><i style="width:${leader ? Math.max(4, s.value / leader * 100) : 4}%"></i></span>
              <b class="chc-val">${chVal(c, s)}</b>
            </div>`).join('')}</div>
          <div class="chc-foot"><span>${ic('users')} ${c.standings.length} ${c.standings.length === 1 ? 'person' : 'people'}</span><span>${ic('clock')} ${chLeft(c)}</span></div>
        </a>`; }).join('')}</div>`
      : (creating ? '' : `<div class="card xbusy chempty">${ic('trophy')}<b>No challenges yet</b><span class="muted small">Start one and invite friends. It runs in the background and everyone's walks and runs count.</span></div>`)}`;
    wire();
  };
  function wire() {
    $('#newCh')?.addEventListener('click', () => { creating = true; render(); });
    const f = $('#chForm'); if (!f) return;
    $('#chCancel').onclick = () => { creating = false; render(); };
    $('#chName').oninput = e => { draft.name = e.target.value; };
    f.querySelectorAll('[data-k]').forEach(b => b.onclick = () => { draft[b.dataset.k] = b.dataset.v; f.querySelectorAll(`[data-k="${b.dataset.k}"]`).forEach(x => x.classList.toggle('on', x === b)); });
    f.querySelectorAll('[data-unpick]').forEach(b => b.onclick = () => { draft.invite = draft.invite.filter(u => u.id !== b.dataset.unpick); render(); });
    let t = null;
    $('#chFind').oninput = e => {
      clearTimeout(t);
      const q = e.target.value.trim();
      t = setTimeout(async () => {
        if (q.length < 2) { $('#chResults').innerHTML = ''; return; }
        const { users } = await api('/users/search?q=' + encodeURIComponent(q)).catch(() => ({ users: [] }));
        $('#chResults').innerHTML = users.length ? users.map(u => `<button type="button" class="chres" data-pick="${u.id}" data-name="${esc(u.name)}">${miniAv(u.name)}<span class="pbody"><b>${esc(u.name)}</b><span class="muted small">${esc(u.location)}</span></span><span class="chres-add">${draft.invite.some(x => x.id === u.id) ? 'Added' : 'Add'}</span></button>`).join('') : '<p class="muted small">No one found.</p>';
        $('#chResults').querySelectorAll('[data-pick]').forEach(b => b.onclick = () => {
          if (!draft.invite.some(u => u.id === b.dataset.pick)) draft.invite.push({ id: b.dataset.pick, name: b.dataset.name });
          draft.name = $('#chName').value;
          render();
        });
      }, 250);
    };
    f.onsubmit = async e => {
      e.preventDefault();
      draft.name = $('#chName').value.trim();
      try {
        const c = await api('/challenges', { ...draft, invite: draft.invite.map(u => u.id) });
        toast(draft.invite.length ? `Challenge started. Invites sent to ${draft.invite.length} ${draft.invite.length === 1 ? 'person' : 'people'}.` : 'Challenge started', 'info');
        location.hash = '#/c/' + c.id;
      } catch (err) { $('#chErr').textContent = err.message; }
    };
  }
  render();
}

function viewChallenge(cid) {
  if (!currentUser) return needSignIn('see this challenge', '/c/' + cid);
  let timer = null;
  const render = async () => {
    let c;
    try { c = await api('/challenges/' + encodeURIComponent(cid)); }
    catch (e) { app.innerHTML = competeNav('challenges') + `<div class="empty" style="margin-top:16px">${esc(e.message)} <a href="#/compete">Back to challenges</a></div>`; return; }
    const leader = c.standings[0]?.value || 0;
    const podium = c.standings.slice(0, 3);
    const order = [podium[1], podium[0], podium[2]].filter(Boolean); // 2nd, 1st, 3rd
    app.innerHTML = `
      ${competeNav('challenges')}
      <p class="backrow"><a class="backbtn" href="#/compete"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg><span>All challenges</span></a></p>
      <div class="chhero">
        <span class="chc-ic big">${ic('trophy')}</span>
        <h1>${esc(c.name)}</h1>
        ${chTags(c)}
        <p class="muted small" style="margin:8px 0 0">${ic('clock')} ${chLeft(c)}${c.period !== 'ongoing' ? ` · started ${new Date(c.periodStart).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}` : ''}</p>
      </div>
      ${!c.isMember ? `<div class="card chjoin"><b>You've been invited to this challenge</b><span class="muted small">Join and every walk and run you do counts towards it.</span><button class="btn big" id="joinCh">Join challenge</button></div>` : ''}
      ${order.length ? `<div class="podium3">${order.map(s => { const i = c.standings.indexOf(s); return `
        <a class="pod p${i + 1}" href="#/u/${encodeURIComponent(s.userId)}">
          ${miniAv(s.name, 'lg')}${i === 0 ? `<span class="pod-crown">${ic('trophy')}</span>` : ''}
          <b>${esc(s.userId === currentUser.id ? 'You' : s.name.split(' ')[0])}</b>
          <span class="pod-val">${chVal(c, s)}</span>
          <span class="pod-step"><span>${i + 1}</span></span>
        </a>`; }).join('')}</div>` : ''}
      <h2 class="h2row">Standings <span class="muted small">${c.standings.length} ${c.standings.length === 1 ? 'person' : 'people'}</span></h2>
      <div class="card chstand">${c.standings.map((s, i) => `
        <div class="standing ${s.userId === currentUser.id ? 'me' : ''}">
          <div class="srow">
            <span class="rank ${i < 3 ? 'r' + (i + 1) : ''}">${i + 1}</span>
            ${miniAv(s.name)}
            <a class="pbody" href="#/u/${encodeURIComponent(s.userId)}"><b>${esc(s.name)}${s.userId === currentUser.id ? ' (you)' : ''}${sampleTag(s)}</b><span class="muted small">${esc(s.location)}</span></a>
            <b class="sval">${chVal(c, s)}</b>
          </div>
          <span class="chc-bar wide"><i style="width:${leader ? Math.max(3, s.value / leader * 100) : 3}%"></i></span>
          ${s.live ? `<a class="liveline" href="#/e/${s.live.eventId}"><span class="livedot"></span><span><b>Out now</b> ${modePill('online')} ${esc(s.live.title)} · ${fmtDist(s.live.distanceKm, 1)} of ${fmtDist(s.live.targetKm, 1)}</span><span class="watch">Watch ›</span></a>` : ''}
          ${s.userId !== currentUser.id && s.upcoming.length ? `<div class="nextline">${ic('calendar')}Next: ${modePill('online')} <a href="#/e/${s.upcoming[0].id}">${esc(s.upcoming[0].title)}</a> · ${esc(fmtWhen(s.upcoming[0].startsAt))}</div>` : ''}
        </div>`).join('')}</div>
      ${c.isMember ? `
      <h2>Invite someone</h2>
      <div class="searchbox big">${ic('search')}<input id="invFind" placeholder="Search by name" autocomplete="off"></div><div id="invResults" class="chresults"></div>
      <p style="text-align:center;margin-top:18px"><button class="textbtn" id="leaveCh">Leave this challenge</button></p>` : ''}
      ${currentUser && c.createdBy !== currentUser.id ? '<p class="evfoot"><span></span><button class="textbtn small" id="repCh">Report challenge</button></p>' : ''}`;
    $('#joinCh')?.addEventListener('click', async () => { try { await api(`/challenges/${cid}/join`, {}); toast('You\'re in', 'info'); render(); } catch (e) { toast(e.message, 'info'); } });
    $('#repCh')?.addEventListener('click', () => pmReport({ kind: 'challenge', targetId: cid, what: 'this challenge' }));
    $('#leaveCh')?.addEventListener('click', async () => { if (!await pmSheet({ icon: 'leave', tone: 'danger', title: 'Leave this challenge?', text: 'Your progress in it stops counting.', ok: 'Leave', cancel: 'Stay' })) return; await api(`/challenges/${cid}/leave`, {}); location.hash = '#/compete'; });
    peoplePicker('#invFind', '#invResults', 'Invite', async u => { await api(`/challenges/${cid}/invite`, { to: u.id }); toast(`Invite sent to ${u.name}`, 'info'); });
  };
  render();
  timer = setInterval(() => { if (!document.querySelector('#invFind:focus')) render(); }, 30000);
  cleanup = () => clearInterval(timer);
}

// a search box that lists people with an action button
function peoplePicker(inputSel, resultsSel, actionLabel, onPick) {
  const input = $(inputSel); if (!input) return;
  let t = null;
  input.oninput = () => {
    clearTimeout(t);
    t = setTimeout(async () => {
      const q = input.value.trim(), box = $(resultsSel);
      if (q.length < 2) { box.innerHTML = ''; return; }
      const { users } = await api('/users/search?q=' + encodeURIComponent(q)).catch(() => ({ users: [] }));
      box.innerHTML = users.length ? users.map(u => `<div class="person chres">${miniAv(u.name)}<div class="pbody"><b>${esc(u.name)}</b><span class="muted small">${esc(u.location)}</span></div><button class="btn secondary sm" data-act-on="${u.id}" data-name="${esc(u.name)}">${actionLabel}</button></div>`).join('') : '<p class="muted small">No one found.</p>';
      box.querySelectorAll('[data-act-on]').forEach(b => b.onclick = async () => {
        b.disabled = true;
        try { await onPick({ id: b.dataset.actOn, name: b.dataset.name }); b.textContent = 'Sent'; }
        catch (e) { toast(e.message, 'info'); b.disabled = false; }
      });
    }, 250);
  };
}

// ===================== People =====================
// a friendly colour per person (same person, same colour everywhere on this page)
const avColor = name => { let h = 0; for (const c of String(name || '')) h = (h * 31 + c.charCodeAt(0)) >>> 0; return PALETTE[h % PALETTE.length]; };
const EXP_LABEL = { new: 'New to fitness', some: 'Some experience', regular: 'Experienced', athlete: 'Very experienced', starting: 'Just starting', returning: 'Getting back into it', competitive: 'Competitive' };
function personCard(u) {
  const tags = [{ walk: 'Walker', run: 'Runner', both: 'Walks & runs' }[u.activity], EXP_LABEL[u.experience]].filter(Boolean);
  return `<a class="pcard" href="#/u/${encodeURIComponent(u.id)}">
    <span class="pc-av" style="--av:${avColor(u.name)}">${esc(initialsOf(u.name))}${u.live ? '<span class="pc-live" title="Out now"></span>' : ''}</span>
    <span class="pc-main">
      <b>${esc(u.name)}${sampleTag(u)}</b>
      <span class="pc-loc">${u.location ? `${ic('pin')}${esc(u.location)}` : ''}</span>
      ${tags.length || u.together ? `<span class="pc-tags">${u.together ? `<span class="pc-tag hl">${u.together} together</span>` : ''}${tags.map(t => `<span class="pc-tag">${esc(t)}</span>`).join('')}</span>` : ''}
    </span>
    <span class="pc-side">
      <span class="pc-rel" title="Turns up on time"><b>${u.reliability}%</b><small>reliable</small></span>
      <button class="followbtn ${u.following ? 'on' : ''}" data-fol="${u.id}">${u.following ? 'Following' : 'Follow'}</button>
    </span>
  </a>`;
}
function viewPeople() {
  if (!currentUser) return needSignIn('find people', '/people');
  app.innerHTML = `
    ${competeNav('people')}
    <div class="peoplehead">
      <h1>People</h1>
      <p class="muted">Find walking and running buddies. Tap anyone to see their profile, message them, invite them or challenge them.</p>
      <div class="searchbox big">${ic('search')}<input id="pq" placeholder="Search by name" autocomplete="off" enterkeyhint="search"><button class="sb-x" id="pqX" aria-label="Clear search" hidden>✕</button></div>
    </div>
    <div id="pbox"><div class="pgrid2">${Array.from({ length: 4 }, () => '<div class="pcard skel"><span class="pc-av"></span><span class="pc-main"><span class="sk sk-line"></span><span class="sk sk-line short"></span></span></div>').join('')}</div></div>`;
  let D = null;
  const wireCards = root => root.querySelectorAll('[data-fol]').forEach(b => wireFollowBtn(root, b.dataset.fol));
  const section = (title, sub, list) => list?.length ? `<section class="psec"><h2 class="h2row">${title}${sub ? ` <span class="muted small">${sub}</span>` : ''}</h2><div class="pgrid2">${list.map(personCard).join('')}</div></section>` : '';
  const drawHome = () => {
    const box = $('#pbox'); if (!box || !D) return;
    const any = D.live.length || D.moved.length || D.near.length || D.alike.length || D.following.length;
    box.innerHTML = any ? [
      section('<span class="livedot"></span>Out now', 'on a walk or run right now', D.live),
      section("People you've moved with", 'from walks and runs you did together', D.moved),
      section(D.city ? `Near ${esc(D.city)}` : 'Near you', 'people in your area', D.near),
      section('Move like you', 'similar walkers and runners', D.alike),
      section('Following', D.following.length ? `${D.following.length}` : '', D.following),
    ].join('') : `<div class="card xbusy">${ic('users')}<b>No one to show yet</b><span class="muted small">Search for someone by name, or join an event to meet people.</span><a class="btn" href="#/">Find an event</a></div>`;
    wireCards(box);
  };
  api('/users/discover').then(d => { D = d; if (!$('#pq')?.value.trim()) drawHome(); }).catch(e => { const box = $('#pbox'); if (box) box.innerHTML = `<p class="error">${esc(e.message)}</p>`; });
  let t = null;
  const q = $('#pq');
  q.oninput = () => {
    clearTimeout(t);
    $('#pqX').hidden = !q.value;
    t = setTimeout(async () => {
      const term = q.value.trim(), box = $('#pbox');
      if (term.length < 2) { if (D) drawHome(); return; }
      const { users } = await api('/users/search?q=' + encodeURIComponent(term)).catch(() => ({ users: [] }));
      if (q.value.trim() !== term) return;
      box.innerHTML = users.length ? `<section class="psec"><h2 class="h2row">Results <span class="muted small">${users.length}</span></h2><div class="pgrid2">${users.map(personCard).join('')}</div></section>`
        : `<div class="card xbusy">${ic('search')}<b>No one called "${esc(term)}"</b><span class="muted small">Check the spelling, or try just their first name.</span></div>`;
      wireCards(box);
    }, 220);
  };
  $('#pqX').onclick = () => { q.value = ''; q.oninput(); q.focus(); };
}

function viewUser(uid) {
  if (!currentUser) return needSignIn('see this profile', '/u/' + uid);
  if (uid === currentUser.id) { location.hash = '#/account'; return; }
  app.innerHTML = '<p class="muted">Loading…</p>';
  api('/users/' + encodeURIComponent(uid)).then(u => {
    app.innerHTML = `
      ${competeNav('people')}
      <div class="phead" style="margin-top:18px">
        <div class="avatar big">${esc(initialsOf(u.name))}</div>
        <button class="morebtn" id="uMore" aria-label="More options">•••</button>
        ${u.isMe ? "" : `<button class="followbtn big ${u.isFollowing ? "on" : ""}" id="uFollow">${u.isFollowing ? "Following" : "Follow"}</button>`}
        <div><h1 style="margin:0">${esc(u.name)} ${sampleTag(u)}</h1>
          <p class="muted meta" style="margin:2px 0 0"><span>${ic('users')}<b id="uFollowers">${u.followers}</b>&nbsp;followers · ${u.followingCount} following</span><span>${ic('pin')}${esc(u.location)}</span>${u.together ? `<span>${ic('users')}${u.together} together</span>` : ''}</p></div>
      </div>
      ${relCard(u.reliability, { name: u.name })}
      <div class="actions3">
        <a class="btn" href="#/messages/${encodeURIComponent(u.id)}">${ic('mail')} Message</a>
        <button class="btn secondary" id="inviteBtn">${ic('calendar')} Invite</button>
        <button class="btn secondary" id="challengeBtn">${ic('trophy')} Challenge</button>
      </div>
      <div id="invitePanel"></div>
      ${u.live ? `<div class="card liveline big"><span class="livedot"></span><div><b>Out now</b> ${modePill('online')}<span class="muted small">${esc(u.live.title)} · ${fmtDist(u.live.distanceKm)} of ${fmtDist(u.live.targetKm, 1)}</span></div><a class="btn secondary sm" href="#/e/${u.live.eventId}">Watch</a></div>` : ''}
      <div class="card"><div class="statgrid" style="margin-top:0">
        <div><b>${u.journeys}</b><span>Journeys</span></div>
        <div><b>${fmtDist(u.run.totalKm, 1)}</b><span>Run</span></div>
        <div><b>${fmtDist(u.walk.totalKm, 1)}</b><span>Walked</span></div></div></div>
      <div class="bests">
        <div class="best"><span class="muted small">Longest run</span><b>${u.run.longestKm ? fmtDist(u.run.longestKm) : '–'}</b></div>
        <div class="best"><span class="muted small">Longest walk</span><b>${u.walk.longestKm ? fmtDist(u.walk.longestKm) : '–'}</b></div>
        <div class="best"><span class="muted small">Fastest run</span><b>${paceStr(u.run.fastestPace)}</b></div>
        <div class="best"><span class="muted small">Fastest walk</span><b>${paceStr(u.walk.fastestPace)}</b></div>
      </div>
      <h2 class="h2row">Walks &amp; runs <span class="muted small">${u.recentJourneys?.length ? 'Tap one for the route and photos' : ''}</span></h2>
      ${journeyList(u.id, u.recentJourneys || [])}
      ${u.upcoming.length ? `<h2>Upcoming events</h2>${u.upcoming.map(e => `
        <a class="card" href="#/e/${e.id}"><div class="card-top"><div><h3>${esc(e.title)}</h3>${modePill('online')} ${levelTag(e)}</div>
          <span class="badge">${e.official ? 'Official' : `${e.people} of ${e.maxPeople}`}</span></div>
          <div class="meta"><span>${ic('route')}${fmtDist(e.distanceKm, 1)}</span><span>${ic('clock')}${esc(fmtWhen(e.startsAt))}</span></div></a>`).join('')}` : ''}
      ${u.trophies.length ? `<h2>Trophies</h2><div class="card">${u.trophies.map(t => `<a class="person" href="#/e/${t.eventId}"><span class="rank r${t.place}">${t.place}</span><div class="pbody"><b>${esc(t.title)}</b><span class="muted small">${modePill('online')} ${ordinal(t.place)} place · ${fmtDur(t.timeMs)}</span></div></a>`).join('')}</div>` : ''}
      <p class="muted small">On PaceMates since ${new Date(u.since).toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}</p>`;
    // invite them to one of your upcoming events
    $('#uFollow')?.addEventListener('click', async e => {
      const b = e.currentTarget, on = !b.classList.contains('on');
      try { await setFollow(u.id, on); b.classList.toggle('on', on); b.textContent = on ? 'Following' : 'Follow'; const f = $('#uFollowers'); if (f) f.textContent = Number(f.textContent) + (on ? 1 : -1); } catch (err) { toast(err.message, 'info'); }
    });
    $('#uMore').onclick = () => {
      const first = u.name.split(' ')[0];
      pmActions(u.name, [
        { label: `Report ${first}`, icon: 'flag', run: () => pmReport({ kind: 'user', targetId: u.id, what: first }) },
        isBlocked(u.id)
          ? { label: `Unblock ${first}`, icon: 'lock', run: async () => { await api('/block', { userId: u.id, blocked: false }); currentUser.blocked = (currentUser.blocked || []).filter(x => x !== u.id); toast('Unblocked', 'info'); } }
          : { label: `Block ${first}`, icon: 'lock', danger: true, run: async () => { if (await pmBlock(u.id, u.name)) location.hash = '#/people'; } },
      ]);
    };
    $('#inviteBtn').onclick = async () => {
      const panel = $('#invitePanel');
      if (panel.innerHTML) { panel.innerHTML = ''; return; }
      const evs = (await api('/events')).filter(e => ['upcoming', 'soon'].includes(statusOf(e)));
      const mine = [];
      for (const e of evs) {
        if (e.official) { mine.push(e); continue; }
        const full = await api('/events/' + e.id).catch(() => null);
        if (full?.participants.some(p => p.userId === currentUser.id) && full.participants.length < (full.maxPeople || 4)) mine.push(e);
      }
      panel.innerHTML = `<div class="card"><b>Invite ${esc(u.name.split(' ')[0])} to…</b>${mine.length ? mine.map(e => `
        <div class="person"><div class="pbody"><b>${esc(e.title)}</b><span class="muted small">${esc(fmtWhen(e.startsAt))} · ${fmtDist(e.distanceKm, 1)}</span></div><button class="btn secondary sm" data-inv="${e.id}">Invite</button></div>`).join('')
        : `<p class="muted small">You're not in any upcoming events with space. <a href="#/new">Host one</a> first.</p>`}</div>`;
      panel.querySelectorAll('[data-inv]').forEach(b => b.onclick = async () => {
        b.disabled = true;
        try { await api('/dm', { to: u.id, eventId: b.dataset.inv }); b.textContent = 'Invited'; } catch (e) { toast(e.message, 'info'); b.disabled = false; }
      });
    };
    // challenge them: a quick one-to-one monthly distance challenge (they get an invite)
    $('#challengeBtn').onclick = async () => {
      const name = prompt(`Name your challenge with ${u.name.split(' ')[0]}`, `${currentUser.name.split(' ')[0]} vs ${u.name.split(' ')[0]}`);
      if (!name) return;
      try { const c = await api('/challenges', { name, metric: 'distance', activity: 'any', period: 'month', invite: [u.id] }); toast('Challenge sent', 'info'); location.hash = '#/c/' + c.id; }
      catch (e) { toast(e.message, 'info'); }
    };
  }).catch(e => { app.innerHTML = `<div class="empty">${esc(e.message)} <a href="#/people">Find people</a></div>`; });
}

// ===================== Messages =====================
function viewMessages() {
  if (!currentUser) return needSignIn('see your messages', '/messages');
  api('/dm').then(({ conversations }) => {
    const preview = m => m.kind === 'meetup' ? `In-person meetup: ${m.meetup?.title || ''}` : m.kind === 'invite' ? `Online event invite: ${m.event?.title || ''}` : m.kind === 'share' ? `Shared online event: ${m.event?.title || ''}` : m.kind === 'challenge' ? `Challenge: ${m.challenge?.name || ''}` : m.text;
    app.innerHTML = `
      <p class="backrow"><a class="backbtn" href="#/account"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg><span>Profile</span></a></p>
      <h1>Messages</h1>
      ${conversations.length ? `<div class="card">${conversations.map(c => `
        <a class="person" href="#/messages/${encodeURIComponent(c.userId)}">
          <div class="avatar">${esc(initialsOf(c.name))}</div>
          <div class="pbody"><b>${esc(c.name)}</b><span class="muted small">${c.last.mine ? 'You: ' : ''}${esc(preview(c.last).slice(0, 70))}</span></div>
          ${c.unread ? `<span class="badge soft">${c.unread}</span>` : `<span class="muted small">${new Date(c.last.at).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}</span>`}
        </a>`).join('')}</div>` : '<div class="empty">No messages yet. Find someone in <a href="#/people">People</a> to say hello.</div>'}`;
  }).catch(e => { app.innerHTML = `<p class="notice">${esc(e.message)}</p>`; });
}

function viewThread(uid) {
  if (!currentUser) return needSignIn('see your messages', '/messages/' + uid);
  let timer = null;
  const render = async (keepDraft = '') => {
    let d;
    try { d = await api('/dm/' + encodeURIComponent(uid)); } catch (e) { app.innerHTML = `<div class="empty">${esc(e.message)}</div>`; return; }
    const bubble = m => {
      let body = esc(m.text);
      if (m.kind === 'invite' && m.event) body = `<span class="invite">${ic('calendar')}<span><b>${m.mine ? 'You invited them' : 'Invited you'} to ${esc(m.event.title)}</b>${modePill('online')}<span class="small">${esc(fmtWhen(m.event.startsAt))}</span></span></span>${m.text ? `<p>${esc(m.text)}</p>` : ''}${!m.mine && ['upcoming', 'soon'].includes(m.event.status) ? `<a class="btn sm" href="#/e/${m.event.id}">View &amp; join</a>` : ''}`;
      if (m.kind === 'share' && m.event) body = `<span class="invite">${ic('share')}<span><b>${m.mine ? 'You shared' : 'Shared with you'}: ${esc(m.event.title)}</b>${modePill('online')}<span class="small">${esc(fmtWhen(m.event.startsAt))}</span></span></span>${m.text ? `<p>${esc(m.text)}</p>` : ''}${!m.mine ? `<a class="btn sm" href="#/e/${m.event.id}">View</a>` : ''}`;
      if (m.kind === 'meetup' && m.meetup) body = `<span class="invite">${ic('pin')}<span><b>${m.mine ? 'You invited them to' : 'Invited you to'} ${esc(m.meetup.title)}</b>${modePill('irl')}<span class="small">${esc(fmtWhen(m.meetup.at))} · ${esc(m.meetup.place)}</span></span></span>${m.text ? `<p>${esc(m.text)}</p>` : ''}${!m.mine && ['upcoming', 'now'].includes(m.meetup.status) ? `<a class="btn sm" href="#/m/${m.meetup.id}">View &amp; join</a>` : ''}`;
      if (m.kind === 'challenge' && m.challenge) body = `<span class="invite">${ic('trophy')}<span><b>${m.mine ? 'You challenged them' : 'Challenged you'}: ${esc(m.challenge.name)}</b></span></span>${!m.mine ? `<a class="btn sm" href="#/c/${m.challenge.id}">View challenge</a>` : ''}`;
      return `<div class="msgrow ${m.mine ? 'mine' : ''}" data-mid="${m.id}"><div class="bubble">${body}<time>${new Date(m.at).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}</time></div></div>`;
    };
    app.innerHTML = `
      <div class="threadhead"><a class="backbtn icon" href="#/messages" aria-label="Back to messages"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg></a><a class="person" href="#/u/${encodeURIComponent(d.user.id)}" style="border:0;padding:0"><div class="avatar">${esc(initialsOf(d.user.name))}</div><div class="pbody"><b>${esc(d.user.name)}</b><span class="muted small">${esc(d.user.location)}</span></div></a><button class="morebtn" id="tMore" aria-label="More options">•••</button></div>
      <div class="thread" id="thread">${d.messages.length ? d.messages.map(bubble).join('') : '<p class="muted small" style="text-align:center">Say hello</p>'}</div>
      <form class="composer" id="composer"><input id="msg" maxlength="1000" placeholder="Message" autocomplete="off" value="${esc(keepDraft)}"><button class="btn" aria-label="Send">${ic('send')}</button></form>`;
    const th = $('#thread'); th.scrollTop = th.scrollHeight; window.scrollTo(0, document.body.scrollHeight);
    const name = d.user.name, first = name.split(' ')[0];
    $('#tMore').onclick = () => pmActions(name, [
      { label: `Report ${first}`, icon: 'flag', run: () => pmReport({ kind: 'user', targetId: d.user.id, what: first }) },
      isBlocked(d.user.id)
        ? { label: `Unblock ${first}`, icon: 'lock', run: async () => { await api('/block', { userId: d.user.id, blocked: false }); currentUser.blocked = (currentUser.blocked || []).filter(x => x !== d.user.id); toast('Unblocked', 'info'); render(); } }
        : { label: `Block ${first}`, icon: 'lock', danger: true, run: async () => { if (await pmBlock(d.user.id, name)) location.hash = '#/messages'; } },
    ]);
    // the small ••• next to one of their messages: report it
    app.querySelectorAll('.msgrow:not(.mine)').forEach(row => {
      const btn = document.createElement('button');
      btn.className = 'msg-more'; btn.setAttribute('aria-label', 'More options for this message'); btn.textContent = '•••';
      row.appendChild(btn);
    });
    app.querySelectorAll('.msg-more').forEach(b => b.addEventListener('click', e => {
      e.stopPropagation();
      const mid = b.parentElement.dataset.mid;
      pmActions('Message from ' + first, [{ label: 'Report message', icon: 'flag', run: () => pmReport({ kind: 'message', targetId: mid, what: 'this message' }) }]);
    }));
    if (isBlocked(d.user.id)) { const c = $('#composer'); if (c) c.outerHTML = `<p class="muted small" style="text-align:center">You blocked ${esc(first)}. <a href="#/blocked">Manage blocked people</a></p>`; }
    $('#composer').onsubmit = async e => {
      e.preventDefault();
      const text = $('#msg').value.trim(); if (!text) return;
      try { await api('/dm', { to: uid, text }); render(); } catch (err) { toast(err.message, 'info'); }
    };
  };
  render();
  timer = setInterval(() => render($('#msg')?.value || ''), 8000);
  cleanup = () => clearInterval(timer);
}

// unread messages dot on the Profile tab
async function refreshUnread() {
  if (!currentUser) return;
  try {
    const { unread } = await api('/dm');
    const tab = $('#acctLink');
    let dot = tab.querySelector('.tabdot');
    if (unread && !dot) { dot = document.createElement('span'); dot.className = 'tabdot'; tab.appendChild(dot); }
    if (!unread && dot) dot.remove();
    if (dot) dot.textContent = unread > 9 ? '9+' : unread;
  } catch { /* offline: try again later */ }
}
setInterval(refreshUnread, 30000);
setTimeout(refreshUnread, 1500);
