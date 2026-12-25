/* Squads: groups run by one host. Members join each other's walks and runs and can plan squad-only ones
   (online or in person). Each squad has a leaderboard, its own history and a member list.
   Lives inside Social (Feed | Squads). Uses helpers from app.js, social.js and legal.js. */
'use strict';

const SQ_COLOURS = ['#e8692e', '#2f6fd6', '#1f9d63', '#7c5cd6', '#c98a00', '#0f8f8a', '#d64545'];
window.pmSquads = window.pmSquads || {}; // name lookup for the "plan a squad walk" forms
const socialSwitch = on => `<div class="segctl competenav socialnav"><a class="chip ${on === 'feed' ? 'on' : ''}" href="#/social">Feed</a><a class="chip ${on === 'squads' ? 'on' : ''}" href="#/squads">Squads</a></div>`;
const sqBadge = (sq, big = false) => `<span class="sq-badge ${big ? 'big' : ''}" style="--sq:${sq.colour || '#e8692e'}">${esc(initialsOf(sq.name))}</span>`;
const sqBack = (href, label) => `<p class="backrow"><a class="backbtn" href="${href}"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg><span>${label}</span></a></p>`;
function sqCard(sq) {
  window.pmSquads[sq.id] = { id: sq.id, name: sq.name };
  return `<a class="sqcard" href="#/s/${encodeURIComponent(sq.id)}">
    ${sqBadge(sq)}
    <span class="sq-main"><b>${esc(sq.name)}</b>
      <span class="muted small">${sq.memberCount} ${sq.memberCount === 1 ? 'member' : 'members'}${sq.area ? ' · ' + esc(sq.area) : ''}${sq.host ? ' · hosted by ' + esc(sq.host.name.split(' ')[0]) : ''}</span>
      ${sq.about ? `<span class="sq-about">${esc(sq.about)}</span>` : ''}</span>
    <span class="sq-side">
      <span class="pc-tag ${sq.privacy === 'private' ? '' : 'hl'}">${sq.privacy === 'private' ? `${ic('lock')} Private` : 'Open'}</span>
      ${sq.requestCount ? `<span class="badge live">${sq.requestCount} waiting</span>` : sq.amHost ? '<span class="muted small">Host</span>' : sq.amMember ? '<span class="muted small">Member</span>' : sq.requested ? '<span class="muted small">Requested</span>' : ''}
    </span></a>`;
}

// ---- the list: your squads, and squads to find ----
function viewSquads() {
  if (!currentUser) return needSignIn('join a squad', '/squads');
  let q = '', d = null;
  const draw = () => {
    const box = $('#sqBox'); if (!box) return;
    if (!d) { box.innerHTML = '<div class="sqcard skel"></div><div class="sqcard skel"></div>'; return; }
    box.innerHTML = `
      ${d.mine.length ? `<h2 class="h2row">Your squads <span class="muted small">${d.mine.length}</span></h2><div class="sqlist">${d.mine.map(sqCard).join('')}</div>` : ''}
      <h2 class="h2row">${q ? 'Results' : 'Find a squad'}</h2>
      ${d.discover.length ? `<div class="sqlist">${d.discover.map(sqCard).join('')}</div>`
        : `<div class="card xbusy">${ic('users')}<b>${q ? `No squads match "${esc(q)}"` : 'No squads to join yet'}</b><span class="muted small">Start one for your running club, friends or workmates.</span><a class="btn" href="#/squads/new">Create a squad</a></div>`}`;
  };
  app.innerHTML = `
    ${socialSwitch('squads')}
    <div class="peoplehead">
      <h1>Squads</h1>
      <p class="muted">Your running club, friends or workmates in one place. Join each other's walks and runs, plan squad-only ones and see who's covered the most.</p>
      <a class="btn" href="#/squads/new">${ic('plus')} Create a squad</a>
      <div class="searchbox big" style="margin-top:14px">${ic('search')}<input id="sqQ" placeholder="Search squads" autocomplete="off"></div>
    </div>
    <div id="sqBox"></div>`;
  draw();
  let t = null;
  const load = async () => { try { d = await api('/squads' + (q ? '?q=' + encodeURIComponent(q) : '')); } catch (e) { $('#sqBox').innerHTML = `<p class="error">${esc(e.message)}</p>`; return; } draw(); };
  $('#sqQ').oninput = e => { clearTimeout(t); t = setTimeout(() => { q = e.target.value.trim(); load(); }, 250); };
  load();
}

// ---- create or edit a squad ----
function viewSquadForm(sid = null) {
  if (!currentUser) return needSignIn('create a squad', '/squads/new');
  const F = { name: '', about: '', area: (currentUser.location || '').split(',')[0], privacy: 'open', colour: SQ_COLOURS[0] };
  const render = () => {
    app.innerHTML = `
      ${sqBack(sid ? `#/s/${encodeURIComponent(sid)}` : '#/squads', sid ? 'Squad' : 'Squads')}
      <h1>${sid ? 'Edit squad' : 'Create a squad'}</h1>
      <form class="card" id="sqForm" novalidate>
        <div class="row"><label for="sqName">Name</label><input id="sqName" maxlength="50" value="${esc(F.name)}" placeholder="e.g. Clapham Sunday Runners"></div>
        <div class="row"><label for="sqAbout">What's it about? <span class="muted">(optional)</span></label><textarea id="sqAbout" rows="3" maxlength="300" placeholder="e.g. Friendly 5Ks every Sunday morning, all paces welcome">${esc(F.about)}</textarea></div>
        <div class="row"><label for="sqArea">Area <span class="muted">(optional)</span></label><input id="sqArea" maxlength="60" value="${esc(F.area)}" placeholder="e.g. South London"></div>
        <div class="row"><label>Who can join?</label>
          <div class="chopts">
            <button type="button" class="chopt ${F.privacy === 'open' ? 'on' : ''}" data-priv="open">${ic('users')}<b>Open</b><span>Anyone can join straight away</span></button>
            <button type="button" class="chopt ${F.privacy === 'private' ? 'on' : ''}" data-priv="private">${ic('lock')}<b>Private</b><span>People ask, and you accept them</span></button>
          </div></div>
        <div class="row"><label>Colour</label><div class="sq-colours">${SQ_COLOURS.map(c => `<button type="button" class="sq-col ${F.colour === c ? 'on' : ''}" data-col="${c}" style="--sq:${c}" aria-label="Colour"></button>`).join('')}</div></div>
        <p class="error" id="sqErr"></p>
        <button class="btn big" type="submit">${sid ? 'Save changes' : 'Create squad'}</button>
        ${sid ? '<button type="button" class="textbtn" id="sqDel" style="margin-top:12px;color:#d93025">Delete this squad</button>' : ''}
      </form>`;
    const keep = () => { F.name = $('#sqName').value; F.about = $('#sqAbout').value; F.area = $('#sqArea').value; };
    app.querySelectorAll('[data-priv]').forEach(b => b.onclick = () => { keep(); F.privacy = b.dataset.priv; render(); });
    app.querySelectorAll('[data-col]').forEach(b => b.onclick = () => { keep(); F.colour = b.dataset.col; render(); });
    $('#sqDel')?.addEventListener('click', async () => {
      if (!await pmSheet({ icon: 'leave', tone: 'danger', title: 'Delete this squad?', text: 'The squad, its member list and leaderboard are removed. Walks and runs already planned stay as they are.', ok: 'Delete', cancel: 'Keep it' })) return;
      try { await api(`/squads/${encodeURIComponent(sid)}/delete`, {}); toast('Squad deleted', 'info'); location.hash = '#/squads'; } catch (e) { toast(e.message, 'info'); }
    });
    $('#sqForm').onsubmit = async e => {
      e.preventDefault(); keep();
      if (!F.name.trim()) return ($('#sqErr').textContent = 'Give your squad a name.');
      const btn = e.target.querySelector('[type=submit]'); btn.disabled = true;
      try {
        const sq = await api(sid ? `/squads/${encodeURIComponent(sid)}/update` : '/squads', F);
        toast(sid ? 'Saved' : 'Squad created! Invite people to join.', 'info');
        location.hash = '#/s/' + sq.id;
      } catch (err) { $('#sqErr').textContent = err.message; btn.disabled = false; }
    };
  };
  if (sid) api('/squads/' + encodeURIComponent(sid)).then(sq => { Object.assign(F, { name: sq.name, about: sq.about || '', area: sq.area || '', privacy: sq.privacy, colour: sq.colour }); render(); }).catch(e => { app.innerHTML = `<div class="empty">${esc(e.message)}</div>`; });
  else render();
}

// ---- one squad ----
function viewSquad(sid) {
  if (!currentUser) return needSignIn('see this squad', '/s/' + sid);
  let sq = null, tab = 'activity', period = 'week';
  const act = async (path, body = {}, msg) => { try { sq = await api(`/squads/${encodeURIComponent(sid)}/${path}`, body); if (msg) toast(msg, 'info'); render(); } catch (e) { toast(e.message, 'info'); } };
  const eventRow = x => {
    const d = new Date(x.at);
    return `<a class="card mcard sqev" href="${x.kind === 'irl' ? '#/m/' : '#/e/'}${encodeURIComponent(x.id)}">
      <div class="mc-date"><span>${esc(d.toLocaleDateString(undefined, { month: 'short' }))}</span><b>${d.getDate()}</b><span>${esc(d.toLocaleDateString(undefined, { weekday: 'short' }))}</span></div>
      <div class="mc-body">
        <div class="mc-top">${modePill(x.kind === 'irl' ? 'irl' : 'online')}${x.squadOnly ? `<span class="squadpill">${ic('lock')} Squad only</span>` : ''}<span class="mc-when">${x.status === 'live' || x.status === 'now' ? '<span class="livedot"></span>Happening now' : x.status === 'ended' ? esc(d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' })) : `${esc(nbDay(x.at))} · ${esc(nbTime(x.at))}`}</span></div>
        <b class="mc-title">${esc(x.title)}</b>
        <span class="mc-meta">${x.activity === 'run' ? 'Run' : 'Walk'}${x.distanceKm ? ' · ' + fmtDist(x.distanceKm, 1) : ''}${x.place ? ' · ' + esc(x.place) : ''} · hosted by ${esc((x.host || '').split(' ')[0])}</span>
        <span class="mc-foot"><span class="mc-going">${ic('users')} ${x.people}${x.status === 'ended' ? ' took part' : ` of ${x.maxPeople} going`}</span></span>
      </div></a>`;
  };
  const render = () => {
    window.pmSquads[sq.id] = { id: sq.id, name: sq.name };
    const lb = sq.leaderboard?.[period] || [], top = lb[0]?.km || 0;
    app.innerHTML = `
      ${socialSwitch('squads')}
      ${sqBack('#/squads', 'Squads')}
      <div class="sqhero" style="--sq:${sq.colour}">
        ${sqBadge(sq, true)}
        <div class="sqhero-t"><h1>${esc(sq.name)}</h1>
          <span class="muted small">${sq.privacy === 'private' ? `${ic('lock')} Private squad` : 'Open squad'} · ${sq.memberCount} ${sq.memberCount === 1 ? 'member' : 'members'}${sq.area ? ' · ' + esc(sq.area) : ''}</span>
          ${sq.host ? `<span class="muted small">Hosted by <a href="#/u/${encodeURIComponent(sq.host.id)}">${esc(sq.host.name)}</a></span>` : ''}</div>
        ${sq.amHost ? `<a class="btn secondary sm" href="#/s/${encodeURIComponent(sq.id)}/edit">Edit</a>` : ''}
      </div>
      ${sq.about ? `<p class="sq-desc">${esc(sq.about)}</p>` : ''}
      <div class="sq-actions">
        ${sq.amMember ? `<button class="btn" id="sqPlan">${ic('plus')} Plan a squad walk or run</button>`
          : sq.requested ? '<button class="btn secondary" id="sqCancel">Request sent · Cancel</button>'
          : `<button class="btn" id="sqJoin">${sq.privacy === 'private' ? 'Ask to join' : 'Join squad'}</button>`}
        <button class="btn secondary" id="sqShare">${ic('share')} Invite</button>
      </div>
      ${sq.amHost && sq.requests?.length ? `<div class="card sqreq"><b>${sq.requests.length} ${sq.requests.length === 1 ? 'person wants' : 'people want'} to join</b>${sq.requests.map(r => `
        <div class="person"><span class="mini-av" style="--av:${avColor(r.name)}">${esc(initialsOf(r.name))}</span><a class="pbody" href="#/u/${encodeURIComponent(r.id)}"><b>${esc(r.name)}</b><span class="muted small">${esc(r.location || '')}</span></a>
          <button class="btn sm" data-acc="${r.id}">Accept</button><button class="textbtn small" data-dec="${r.id}">Decline</button></div>`).join('')}</div>` : ''}
      ${!sq.canSee ? `<div class="card xbusy">${ic('lock')}<b>This squad is private</b><span class="muted small">Ask to join, and once the host accepts you you'll see its walks, runs and leaderboard.</span></div>` : `
      <div class="segctl sqtabs">${[['activity', 'Walks & runs'], ['board', 'Leaderboard'], ['members', 'Members']].map(([k, l]) => `<button class="chip ${tab === k ? 'on' : ''}" data-tab="${k}">${l}</button>`).join('')}</div>
      ${tab === 'activity' ? `
        <h2 class="h2row">Coming up <span class="muted small">${sq.upcoming.length || ''}</span></h2>
        ${sq.upcoming.length ? sq.upcoming.map(eventRow).join('') : `<div class="empty">Nothing planned yet.${sq.amMember ? ' Plan the first squad walk or run!' : ''}</div>`}
        <h2 class="h2row">Squad history</h2>
        ${sq.history.length ? sq.history.map(eventRow).join('') : '<div class="empty">Squad-only walks and runs will show here once they\'ve happened.</div>'}`
      : tab === 'board' ? `
        <div class="segctl sqperiod">${[['week', 'This week'], ['month', 'This month'], ['all', 'All time']].map(([k, l]) => `<button class="chip ${period === k ? 'on' : ''}" data-period="${k}">${l}</button>`).join('')}</div>
        <div class="card chstand">${lb.map((m, i) => `
          <div class="standing ${m.id === currentUser.id ? 'me' : ''}"><div class="srow">
            <span class="rank ${i < 3 ? 'r' + (i + 1) : ''}">${i + 1}</span>
            <span class="mini-av" style="--av:${avColor(m.name)}">${esc(initialsOf(m.name))}</span>
            <a class="pbody" href="#/u/${encodeURIComponent(m.id)}"><b>${esc(m.name)}${m.id === currentUser.id ? ' (you)' : ''}</b><span class="muted small">${m.count} ${m.count === 1 ? 'walk or run' : 'walks & runs'}</span></a>
            <b class="sval">${fmtDist(m.km, 1)}</b></div>
            <span class="chc-bar wide"><i style="width:${top ? Math.max(3, m.km / top * 100) : 3}%"></i></span></div>`).join('') || '<p class="muted small" style="margin:0">No walks or runs yet.</p>'}</div>`
      : `
        <div class="card">${sq.members.map(m => `
          <div class="person"><span class="mini-av" style="--av:${avColor(m.name)}">${esc(initialsOf(m.name))}</span>
            <a class="pbody" href="#/u/${encodeURIComponent(m.id)}"><b>${esc(m.name)}${sampleTag(m)}</b><span class="muted small">${m.isHost ? 'Host' : esc(m.location || '')}</span></a>
            ${sq.amHost && !m.isHost ? `<button class="cb-more" data-mem="${m.id}" data-nm="${esc(m.name)}" aria-label="Options">•••</button>` : ''}</div>`).join('')}</div>`}`}
      <p style="text-align:center;margin-top:16px">${sq.amMember && !sq.amHost ? '<button class="textbtn" id="sqLeave">Leave squad</button>' : ''}${!sq.amHost ? ' <button class="textbtn small" id="sqReport">Report squad</button>' : ''}</p>`;
    app.querySelectorAll('[data-tab]').forEach(b => b.onclick = () => { tab = b.dataset.tab; render(); });
    app.querySelectorAll('[data-period]').forEach(b => b.onclick = () => { period = b.dataset.period; render(); });
    $('#sqJoin')?.addEventListener('click', () => act('join', {}, sq.privacy === 'private' ? 'Request sent. The host will let you know.' : `Welcome to ${sq.name}!`));
    $('#sqCancel')?.addEventListener('click', () => act('cancel', {}, 'Request cancelled'));
    $('#sqLeave')?.addEventListener('click', async () => { if (await pmSheet({ icon: 'leave', title: `Leave ${sq.name}?`, text: 'You can join again later (or ask again if it\'s private).', ok: 'Leave', cancel: 'Stay' })) act('leave', {}, 'You left the squad'); });
    $('#sqReport')?.addEventListener('click', () => pmReport({ kind: 'squad', targetId: sq.id, what: 'this squad' }));
    app.querySelectorAll('[data-acc]').forEach(b => b.onclick = () => act('accept', { userId: b.dataset.acc }, 'Accepted'));
    app.querySelectorAll('[data-dec]').forEach(b => b.onclick = () => act('decline', { userId: b.dataset.dec }, 'Declined'));
    app.querySelectorAll('[data-mem]').forEach(b => b.onclick = () => pmActions(b.dataset.nm, [
      { label: 'Make them the host', icon: 'user', run: async () => { if (await pmSheet({ icon: 'user', title: `Make ${b.dataset.nm} the host?`, text: "They'll run the squad and you'll be a regular member.", ok: 'Hand over', cancel: 'Cancel' })) act('handover', { userId: b.dataset.mem }, 'Host handed over'); } },
      { label: 'Remove from squad', icon: 'leave', danger: true, run: async () => { if (await pmSheet({ icon: 'leave', tone: 'danger', title: `Remove ${b.dataset.nm}?`, text: "They'll be taken out of the squad and can't rejoin.", ok: 'Remove', cancel: 'Keep them' })) act('remove', { userId: b.dataset.mem }, 'Removed'); } },
    ]));
    $('#sqPlan')?.addEventListener('click', () => pmActions(`Plan a walk or run for ${sq.name}`, [
      { label: 'Online: everyone joins from where they are', icon: 'globe', run: () => { location.hash = `#/new?squad=${encodeURIComponent(sq.id)}`; } },
      { label: 'In person: meet up at a public spot', icon: 'meet', run: () => { location.hash = `#/nearby/new?squad=${encodeURIComponent(sq.id)}`; } },
    ]));
    $('#sqShare')?.addEventListener('click', async () => {
      const url = location.origin + '/#/s/' + sq.id, text = `Join my squad "${sq.name}" on PaceMates`;
      if (navigator.share) { try { await navigator.share({ title: sq.name, text, url }); } catch { /* cancelled */ } }
      else { try { await navigator.clipboard.writeText(url); toast('Link copied', 'info'); } catch { toast(url, 'info'); } }
    });
  };
  api('/squads/' + encodeURIComponent(sid)).then(v => { sq = v; render(); }).catch(e => { app.innerHTML = `${sqBack('#/squads', 'Squads')}<div class="empty">${esc(e.message)}</div>`; });
}
