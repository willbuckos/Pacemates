/* Social: friends' and everyone's feed, journeys anyone can look at, photos (album per walk/run),
   sharing a finished journey to your feed, kudos, comments and following. */
'use strict';

// ---------- photos: pick, shrink on the phone, upload ----------
async function shrinkPhoto(file, max = 1600) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = url; });
    const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement('canvas');
    c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    return await new Promise(ok => c.toBlob(ok, 'image/jpeg', 0.82));
  } finally { URL.revokeObjectURL(url); }
}
// opens the phone's camera / photo library; target = { eventId } or { jid }
function addPhotos(target, onDone) {
  const input = document.createElement('input');
  input.type = 'file'; input.accept = 'image/*'; input.multiple = true;
  input.onchange = async () => {
    const files = [...input.files].slice(0, 10);
    if (!files.length) return;
    let ok = 0;
    toast(`Adding ${files.length} photo${files.length === 1 ? '' : 's'}…`, 'info');
    for (const f of files) {
      try {
        const blob = await shrinkPhoto(f);
        const r = await fetch('/api/photos', { method: 'POST', body: blob, headers: { 'Content-Type': 'image/jpeg', ...(target.eventId ? { 'X-Event': target.eventId } : { 'X-Journey': target.jid }) } });
        const j = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(j.error || 'Could not add that photo');
        ok++;
      } catch (e) { toast(e.message, 'info'); }
    }
    if (ok) toast(`${ok} photo${ok === 1 ? '' : 's'} added`, 'info');
    onDone?.();
  };
  input.click();
}
// full-screen photo viewer with swipe/arrow keys
function openPhotos(photos, start = 0) {
  if (!photos.length) return;
  let i = start;
  const wrap = document.createElement('div');
  wrap.className = 'lightbox';
  const draw = () => {
    const p = photos[i];
    wrap.innerHTML = `<button class="lb-close" aria-label="Close">✕</button>
      <img src="${esc(p.url)}" alt="">
      <div class="lb-info"><b>${esc(p.name)}</b>${p.caption ? ` · ${esc(p.caption)}` : ''}<span>${i + 1} / ${photos.length}</span>
        ${currentUser && p.userId !== currentUser.id ? '<button class="lb-more" aria-label="More options">•••</button>' : ''}
        ${currentUser && p.userId === currentUser.id ? '<button class="lb-del">Delete</button>' : ''}</div>
      ${photos.length > 1 ? '<button class="lb-prev" aria-label="Previous">‹</button><button class="lb-next" aria-label="Next">›</button>' : ''}`;
    wrap.querySelector('.lb-close').onclick = close;
    wrap.querySelector('.lb-prev')?.addEventListener('click', e => { e.stopPropagation(); i = (i - 1 + photos.length) % photos.length; draw(); });
    wrap.querySelector('.lb-next')?.addEventListener('click', e => { e.stopPropagation(); i = (i + 1) % photos.length; draw(); });
    wrap.querySelector('.lb-more')?.addEventListener('click', e => { e.stopPropagation(); pmActions('Photo from ' + p.name.split(' ')[0], [{ label: 'Report photo', icon: 'flag', run: () => pmReport({ kind: 'photo', targetId: p.id, what: 'this photo' }) }]); });
    wrap.querySelector('.lb-del')?.addEventListener('click', async e => {
      e.stopPropagation();
      if (!await pmSheet({ icon: 'leave', tone: 'danger', title: 'Delete this photo?', text: 'It will be removed from the journey for everyone.', ok: 'Delete', cancel: 'Keep it' })) return;
      try { await api('/photos/delete', { id: p.id }); photos.splice(i, 1); toast('Photo deleted', 'info'); if (!photos.length) close(); else { i = Math.min(i, photos.length - 1); draw(); } window.dispatchEvent(new Event('pm:photos')); }
      catch (err) { toast(err.message, 'info'); }
    });
  };
  const close = () => { document.removeEventListener('keydown', onKey); wrap.remove(); };
  const onKey = e => { if (e.key === 'Escape') close(); if (e.key === 'ArrowRight') { i = (i + 1) % photos.length; draw(); } if (e.key === 'ArrowLeft') { i = (i - 1 + photos.length) % photos.length; draw(); } };
  let x0 = null;
  wrap.addEventListener('touchstart', e => { x0 = e.touches[0].clientX; }, { passive: true });
  wrap.addEventListener('touchend', e => { if (x0 == null || photos.length < 2) return; const dx = e.changedTouches[0].clientX - x0; if (Math.abs(dx) > 50) { i = (i + (dx < 0 ? 1 : -1) + photos.length) % photos.length; draw(); } x0 = null; });
  document.addEventListener('keydown', onKey);
  draw(); document.body.appendChild(wrap);
}
const photoStrip = (photos, max = 12) => photos.length ? `<div class="pstrip">${photos.slice(0, max).map((p, i) => `<button class="pthumb" data-ph="${i}" aria-label="Photo by ${esc(p.name)}"><img src="${esc(p.url)}" alt="" loading="lazy" decoding="async"></button>`).join('')}</div>` : '';
const wirePhotoStrip = (root, photos) => root.querySelectorAll('[data-ph]').forEach(b => b.onclick = () => openPhotos(photos, Number(b.dataset.ph)));

// ---------- route picture (no map tiles: light and quick for feeds) ----------
function routeArt(pts, color = 'var(--accent)', w = 600, h = 260) {
  if (!pts || pts.length < 2) return '';
  const k = Math.cos(pts[0][0] * Math.PI / 180);
  const xs = pts.map(p => p[1] * k), ys = pts.map(p => -p[0]);
  const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
  const pad = 26, s = Math.min((w - pad * 2) / ((maxX - minX) || 1e-9), (h - pad * 2) / ((maxY - minY) || 1e-9));
  const ox = (w - (maxX - minX) * s) / 2, oy = (h - (maxY - minY) * s) / 2;
  const d = xs.map((x, i) => `${(ox + (x - minX) * s).toFixed(1)},${(oy + (ys[i] - minY) * s).toFixed(1)}`).join(' ');
  const [ex, ey] = d.split(' ').pop().split(',');
  return `<svg class="routeart" viewBox="0 0 ${w} ${h}" preserveAspectRatio="xMidYMid meet" aria-hidden="true">
    <polyline points="${d}" fill="none" stroke="var(--bg)" stroke-width="12" stroke-linecap="round" stroke-linejoin="round" opacity=".7"/>
    <polyline points="${d}" fill="none" style="stroke:${color}" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/>
    <circle cx="${ex}" cy="${ey}" r="8" style="fill:${color}" stroke="#fff" stroke-width="3"/></svg>`;
}
const paceOf = (ms, km) => (km > 0.05 ? fmtPace(ms, km) : '–');
const ago = iso => { const s = (Date.now() - Date.parse(iso)) / 1000; return s < 60 ? 'just now' : s < 3600 ? `${Math.floor(s / 60)}m ago` : s < 86400 ? `${Math.floor(s / 3600)}h ago` : s < 7 * 86400 ? `${Math.floor(s / 86400)}d ago` : new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short' }); };
const actWord = a => (a === 'run' ? 'Run' : 'Walk');

// ---------- follow ----------
async function setFollow(uid, on) {
  const r = await api('/follow', { userId: uid, follow: on });
  if (currentUser) currentUser.following = on ? [...new Set([...(currentUser.following || []), uid])] : (currentUser.following || []).filter(x => x !== uid);
  return r.following;
}

// ---------- the Social tab ----------
function viewSocial(scope = store.get('pm:feedScope', 'friends')) {
  if (!currentUser) return needSignIn('see what your friends are up to', '/social');
  app.innerHTML = `
    ${socialSwitch('feed')}
    <div class="sochead"><h1 style="margin:0">Social</h1>
      <button class="btn sm" id="shareJ">${ic('plus')} Share a journey</button></div>
    <div class="segctl" id="feedScope" style="margin:12px 0 14px"><button class="chip ${scope === 'friends' ? 'on' : ''}" data-scope="friends">Friends</button><button class="chip ${scope === 'everyone' ? 'on' : ''}" data-scope="everyone">Everyone</button></div>
    <div id="feedBox"><div class="post skel"><div class="sk sk-line"></div><div class="sk sk-line short"></div></div></div>`;
  $('#feedScope').querySelectorAll('[data-scope]').forEach(b => b.onclick = () => { store.set('pm:feedScope', b.dataset.scope); viewSocial(b.dataset.scope); });
  $('#shareJ').onclick = () => pickJourneyToShare();
  api('/feed?scope=' + scope).then(d => {
    const box = $('#feedBox'); if (!box) return;
    const sugg = d.suggest.length ? `<div class="card follsugg"><b>People you've moved with</b><span class="muted small">Follow them to see their walks and runs here</span>
      <div class="fs-row">${d.suggest.map(u => `<div class="fs-p"><a href="#/u/${encodeURIComponent(u.id)}" class="avatar">${esc(initialsOf(u.name))}</a><b>${esc(u.name.split(' ')[0])}</b><span class="muted small">${u.together} together</span><button class="invp-btn" data-follow="${u.id}">Follow</button></div>`).join('')}</div></div>` : '';
    const empty = scope === 'friends'
      ? `<div class="empty">${d.followingCount ? 'Nothing from your friends yet.' : "You're not following anyone yet."} Share your own walks and runs, follow people from their profiles, or look at <a href="#" id="toEveryone">Everyone</a>.</div>`
      : '<div class="empty">No one has shared a journey yet. Be the first!</div>';
    box.innerHTML = (d.posts.length ? d.posts.map(postCard).join('') : empty) + (scope === 'friends' && d.posts.length < 4 ? sugg : '');
    $('#toEveryone')?.addEventListener('click', e => { e.preventDefault(); store.set('pm:feedScope', 'everyone'); viewSocial('everyone'); });
    box.querySelectorAll('[data-follow]').forEach(b => b.onclick = async () => { b.disabled = true; try { await setFollow(b.dataset.follow, true); b.textContent = 'Following'; b.classList.add('done'); } catch (e) { toast(e.message, 'info'); b.disabled = false; } });
    d.posts.forEach(p => wirePost(box.querySelector(`[data-post="${p.id}"]`), p));
  }).catch(e => { const box = $('#feedBox'); if (box) box.innerHTML = `<p class="error">${esc(e.message)}</p>`; });
}

const likesText = n => n ? `${n} ${n === 1 ? 'like' : 'likes'}` : 'No likes yet';
const cmtsText = n => n ? `${n} ${n === 1 ? 'comment' : 'comments'}` : 'No comments yet';
function postCard(p) {
  const j = p.journey, cover = p.photos[0];
  const last = p.comments.slice(-2);
  return `<article class="card post" data-post="${p.id}" tabindex="0" aria-label="${esc(p.author.name)}: ${esc(j.title)}">
    <header class="post-h"><a href="#/u/${encodeURIComponent(p.author.id)}" class="avatar">${esc(initialsOf(p.author.name))}</a>
      <div class="post-who"><a href="#/u/${encodeURIComponent(p.author.id)}"><b>${esc(p.author.name)}</b></a>${sampleTag(p.author)}<span class="muted small">${esc(ago(p.at))}${p.author.location ? ' · ' + esc(p.author.location) : ''}</span></div>
      ${p.mine ? '' : `<button class="followbtn ${p.following ? 'on' : ''}" data-fol="${p.author.id}">${p.following ? 'Following' : 'Follow'}</button>`}
      <button class="morebtn sm" data-more aria-label="More options">•••</button></header>
    <div class="post-body">
      <div class="post-titlerow"><b class="post-title">${esc(j.title)}</b>${j.kind === 'event' ? modePill('online') : ''}</div>
      ${p.caption ? `<p class="post-cap">${esc(p.caption)}</p>` : ''}
    </div>
    ${cover ? `<div class="post-hero"><img src="${esc(cover.url)}" alt="" loading="lazy" decoding="async">
        ${p.photos.length > 1 ? `<span class="post-more">${ic('plus')}${p.photos.length - 1} photo${p.photos.length - 1 === 1 ? '' : 's'}</span>` : ''}
        ${!j.routeHidden && j.shape.length > 1 ? `<span class="post-inset">${routeArt(j.shape, 'var(--accent)', 200, 140)}</span>` : ''}</div>`
      : !j.routeHidden && j.shape.length > 1 ? `<div class="post-route">${routeArt(j.shape)}</div>` : ''}
    <div class="post-stats"><span><small>${actWord(j.activity)}</small><b>${fmtDist(j.distanceKm)}</b></span><span><small>Time</small><b>${fmtDur(j.timeMs)}</b></span><span><small>Pace</small><b>${esc(paceOf(j.timeMs, j.distanceKm))}</b></span></div>
    ${p.with?.length ? `<div class="post-with"><span class="pw-av">${p.with.slice(0, 4).map(w => `<span class="avatar sm">${esc(initialsOf(w.name))}</span>`).join('')}</span>
      <span class="small">${p.author.name.split(' ')[0]} went with <b>${p.with.slice(0, 2).map(w => esc(w.name.split(' ')[0])).join(p.with.length === 2 ? ' and ' : ', ')}</b>${p.with.length > 2 ? ` and ${p.with.length - 2} other${p.with.length - 2 === 1 ? '' : 's'}` : ''}</span></div>` : ''}
    <div class="post-counts">
      <span class="pcount-likes ${p.kudos ? '' : 'none'}" data-likes><span class="hdot">${ic('heart')}</span>${likesText(p.kudos)}</span>
      <button class="pcount-cmts" data-cmtcount>${cmtsText(p.comments.length)}</button>
    </div>
    <footer class="post-f">
      <button class="kudos ${p.gaveKudos ? 'on' : ''}" data-kudos aria-label="${p.gaveKudos ? 'Unlike' : 'Like'} this post">${ic('heart')}<span class="lbl">${p.gaveKudos ? 'Liked' : 'Like'}</span></button>
      <button class="cmt" data-cmt>${ic('chat')}<span class="lbl">Comment</span></button>
      <button class="shr-post" data-share>${ic('share')}<span class="lbl">Share</span></button>
    </footer>
    ${last.length ? `<div class="post-cmts">
      ${p.comments.length > last.length ? `<button class="pc-all" data-cmtcount>View all ${p.comments.length} comments</button>` : ''}
      ${last.map(c => `<p><b>${esc(c.name.split(' ')[0])}</b> ${esc(c.text)}</p>`).join('')}
    </div>` : ''}
  </article>`;
}
function wirePost(el, p) {
  if (!el) return;
  // tap anywhere on the post (except its buttons and links) to open it
  el.addEventListener('click', e => { if (e.target.closest('a, button')) return; location.hash = '#/p/' + p.id; });
  el.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target === el) location.hash = '#/p/' + p.id; });
  wireFollowBtn(el, p.author.id);
  el.querySelector('[data-more]').onclick = () => postMenu(p, () => el.remove());
  wireKudos(el.querySelector('[data-kudos]'), p);
  el.querySelector('[data-cmt]').onclick = () => { location.hash = '#/p/' + p.id + '?c=1'; };
  el.querySelectorAll('[data-cmtcount]').forEach(b => b.onclick = e => { e.stopPropagation(); location.hash = '#/p/' + p.id + '?c=1'; });
  el.querySelector('[data-share]')?.addEventListener('click', async e => {
    e.stopPropagation();
    const url = location.origin + '/#/p/' + p.id, text = `${p.author.name.split(' ')[0]}'s ${p.journey.activity} on PaceMates: ${p.journey.title}`;
    if (navigator.share) { try { await navigator.share({ title: p.journey.title, text, url }); } catch { /* cancelled */ } }
    else { try { await navigator.clipboard.writeText(url); toast('Link copied', 'info'); } catch { toast(url, 'info'); } }
  });
}
function wireFollowBtn(root, uid) {
  root.querySelectorAll(`[data-fol="${uid}"]`).forEach(b => b.onclick = async e => {
    e.stopPropagation(); e.preventDefault(); // the button can sit inside a link (People cards)
    const on = !b.classList.contains('on');
    try { await setFollow(uid, on); document.querySelectorAll(`[data-fol="${uid}"]`).forEach(x => { x.classList.toggle('on', on); x.textContent = on ? 'Following' : 'Follow'; }); } catch (err) { toast(err.message, 'info'); }
  });
}
function postMenu(p, onRemoved) {
  pmActions(p.mine ? 'Your post' : `Post by ${p.author.name.split(' ')[0]}`, p.mine
    ? [{ label: 'Remove from feed', icon: 'leave', danger: true, run: async () => { await api(`/feed/${p.id}/delete`, {}); onRemoved?.(); toast('Removed from your feed', 'info'); } }]
    : [{ label: 'Report post', icon: 'flag', run: () => pmReport({ kind: 'post', targetId: p.id, what: 'this post' }) }]);
}
function wireKudos(kb, p) {
  if (!kb) return;
  kb.onclick = async e => {
    e.stopPropagation();
    try {
      const r = await api(`/feed/${p.id}/kudos`, {}); p.kudos = r.kudos; p.gaveKudos = r.gaveKudos; kb.classList.toggle('on', r.gaveKudos);
      const lbl = kb.querySelector('.lbl');
      if (lbl) lbl.textContent = r.gaveKudos ? 'Liked' : 'Like'; else kb.querySelector('span').textContent = r.kudos || '';
      const cnt = kb.closest('.post')?.querySelector('[data-likes]');
      if (cnt) { cnt.lastChild.textContent = likesText(r.kudos); cnt.classList.toggle('none', !r.kudos); }
      if (r.gaveKudos) buzz(20);
    }
    catch (err) { toast(err.message, 'info'); }
  };
}
// the full comments thread with a box to add one
function mountComments(box, p) {
  const draw = () => {
    box.innerHTML = (p.comments.length ? p.comments.map(c => `<div class="cmt-row"><a href="#/u/${encodeURIComponent(c.userId)}" class="avatar sm">${esc(initialsOf(c.name))}</a><div><b>${esc(c.name.split(' ')[0])}</b> ${esc(c.text)}<span class="muted small"> · ${esc(ago(c.at))}</span>
      <button class="cheart ${c.hearted ? 'on' : ''}" data-ch="${c.id}" aria-label="Heart this comment">${ic('heart')}<span>${c.hearts || ''}</span></button>
      ${c.mine || p.mine ? `<button class="cmt-x" data-del="${c.id}" aria-label="Delete comment">✕</button>` : `<button class="cmt-x" data-rep="${c.id}" aria-label="Report comment">•••</button>`}</div></div>`).join('') : '<p class="muted small" style="margin:10px 0 0">No comments yet. Say something nice!</p>')
      + `<form class="cmt-form"><input maxlength="500" placeholder="Add a comment…" autocomplete="off"><button class="cp-send" aria-label="Post comment">${ic('send')}</button></form>`;
    box.querySelector('form').onsubmit = async e => {
      e.preventDefault();
      const input = e.target.querySelector('input'), text = input.value.trim(); if (!text) return;
      try { const np = await api(`/feed/${p.id}/comment`, { text }); p.comments = np.comments; draw(); box.querySelector('input').focus(); }
      catch (err) { toast(err.message, 'info'); }
    };
    box.querySelectorAll('[data-del]').forEach(b => b.onclick = async () => { const np = await api(`/feed/${p.id}/uncomment`, { commentId: b.dataset.del }); p.comments = np.comments; draw(); });
    box.querySelectorAll('[data-rep]').forEach(b => b.onclick = () => pmReport({ kind: 'comment', targetId: b.dataset.rep, what: 'this comment' }));
    box.querySelectorAll('[data-ch]').forEach(b => b.onclick = async () => {
      try { const r = await api(`/feed/${p.id}/heartc`, { commentId: b.dataset.ch }); const cm = p.comments.find(x => x.id === b.dataset.ch); if (cm) { cm.hearts = r.hearts; cm.hearted = r.hearted; } b.classList.toggle('on', r.hearted); b.querySelector('span').textContent = r.hearts || ''; if (r.hearted) buzz(15); }
      catch (err) { toast(err.message, 'info'); }
    });
  };
  draw();
}

// ---------- one post in full: photos, route, who was on it with their times, kudos and comments ----------
function viewPost(pid, focusComments = false) {
  if (!currentUser) return needSignIn('see this post', '/p/' + pid);
  let map = null;
  cleanup = () => map?.remove();
  api('/feed/' + encodeURIComponent(pid)).then(p => {
    const j = p.journey;
    const when = new Date(p.event?.startsAt || p.at).toLocaleString(undefined, { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
    app.innerHTML = `
      <p class="backrow"><a class="backbtn" href="#/social"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg><span>Social</span></a></p>
      <article class="postpage">
        <header class="post-h" style="padding:0"><a href="#/u/${encodeURIComponent(p.author.id)}" class="avatar">${esc(initialsOf(p.author.name))}</a>
          <div class="post-who"><a href="#/u/${encodeURIComponent(p.author.id)}"><b>${esc(p.author.name)}</b></a><span class="muted small">${esc(ago(p.at))}${p.author.location ? ' · ' + esc(p.author.location) : ''}</span></div>
          ${p.mine ? '' : `<button class="followbtn ${p.following ? 'on' : ''}" data-fol="${p.author.id}">${p.following ? 'Following' : 'Follow'}</button>`}
          <button class="morebtn sm" id="ppMore" aria-label="More options">•••</button></header>
        <h1 class="pp-title">${esc(j.title)}</h1>
        <p class="muted small" style="margin:0">${actWord(j.activity)} · ${esc(when)}</p>
        ${p.caption ? `<p class="pp-cap">${esc(p.caption)}</p>` : ''}
        <div class="card"><div class="statgrid" style="margin-top:0">
          <div><b>${fmtDist(j.distanceKm)}</b><span>Distance</span></div><div><b>${fmtDur(j.timeMs)}</b><span>Time</span></div><div><b>${esc(paceOf(j.timeMs, j.distanceKm))}</b><span>Avg pace</span></div></div></div>
        ${p.photos.length ? `<h2 class="h2row">Journey photos <span class="muted small">${p.photos.length}</span></h2>
          <div class="pgrid">${p.photos.map((ph, i) => `<button class="pgrid-i" data-ph="${i}"><img src="${esc(ph.url)}" alt="" loading="lazy" decoding="async"><span>${esc(ph.name.split(' ')[0])}</span></button>`).join('')}</div>` : ''}
        ${p.people.length > 1 ? `<h2 class="h2row">Who was on it <span class="muted small">${p.people.length} people</span></h2>
          <div class="card whocard">${p.people.map((x, i) => `
            <a class="who" href="${x.journeyId ? `#/j/${encodeURIComponent(x.userId)}/${encodeURIComponent(x.journeyId)}` : `#/u/${encodeURIComponent(x.userId || '')}`}">
              <span class="who-rank ${x.rank && x.rank <= 3 ? 'r' + x.rank : ''}">${x.rank || '–'}</span>
              <span class="avatar sm">${esc(initialsOf(x.name))}</span>
              <span class="who-id"><b>${esc(x.name)}${x.isAuthor ? ' <span class="muted small">· posted this</span>' : ''}</b><span class="muted small">${esc(x.location || '')}${x.photos ? ` · ${x.photos} photo${x.photos === 1 ? '' : 's'}` : ''}</span></span>
              <span class="who-t"><b>${fmtDur(x.timeMs)}</b><span class="muted small">${fmtDist(x.distanceKm)}${x.stopped ? ' · ended' : ''}</span></span></a>`).join('')}</div>` : ''}
        ${p.routeHidden ? `<div class="card jp-hidden" style="margin-top:14px">${ic('lock')}<span>${esc(p.author.name.split(' ')[0])} keeps this route private</span></div>`
          : p.route.length > 1 ? `<h2>Route</h2><div id="ppMap" class="map clean"></div>${p.mine ? '' : '<p class="muted small" style="margin:6px 2px 0">The start and end are hidden for privacy.</p>'}` : ''}
        <div class="pp-actions"><button class="kudos ${p.gaveKudos ? 'on' : ''}" id="ppKudos" aria-label="Heart this post">${ic('heart')} <span>${p.kudos || ''}</span></button>
          ${p.event ? `<a class="btn secondary sm" href="#/e/${encodeURIComponent(p.event.id)}">Open the online ${j.activity}</a>` : ''}</div>
        <h2 id="ppComments">Comments</h2>
        <div class="card pp-cmts"></div>
      </article>`;
    wirePhotoStrip(app, p.photos);
    wireFollowBtn(app, p.author.id);
    $('#ppMore').onclick = () => postMenu(p, () => { location.hash = '#/social'; });
    wireKudos($('#ppKudos'), p);
    mountComments(app.querySelector('.pp-cmts'), p);
    if (p.route.length > 1 && $('#ppMap')) {
      map = PMap.create($('#ppMap'), { minimal: true });
      if (map) {
        const c = PMap.color('--accent');
        PMap.line(map, p.route, PMap.color('--tiles') === 'dark' ? '#0b0d10' : '#fff', { weight: 12, opacity: .85 });
        const line = PMap.line(map, p.route, c, { weight: 6, opacity: 1 });
        L.circleMarker(p.route[p.route.length - 1], { radius: 7, color: '#fff', weight: 3, fillColor: c, fillOpacity: 1 }).addTo(map);
        PMap.fit(map, [line], 17);
      }
    }
    if (focusComments) { $('#ppComments').scrollIntoView({ block: 'start' }); app.querySelector('.pp-cmts input')?.focus(); }
  }).catch(e => { app.innerHTML = `<div class="empty">${esc(e.message)} <a href="#/social">Back to Social</a></div>`; });
}

// ---------- share a finished journey to your feed ----------
async function shareToFeed(jid, title = '') {
  let j;
  try { j = await api('/journey/me/' + encodeURIComponent(jid)); } catch (e) { return toast(e.message, 'info'); }
  return new Promise(resolve => {
    const wrap = document.createElement('div');
    wrap.className = 'sheetwrap';
    wrap.innerHTML = `<div class="sheet-bg"></div><div class="sheetx feedsheet" role="dialog" aria-modal="true" aria-labelledby="fsTitle"><span class="sh-grab" aria-hidden="true"></span>
      <h3 id="fsTitle">Share to your feed</h3>
      <p>${esc(title || j.title)} · ${fmtDist(j.distanceKm)} in ${fmtDur(j.timeMs)}</p>
      <textarea id="fsCap" rows="3" maxlength="500" placeholder="How did it go? (optional)"></textarea>
      <div class="fs-photos">${j.photos.length ? `${photoStrip(j.photos, 8)}<span class="muted small">${j.photos.length} photo${j.photos.length === 1 ? '' : 's'} from this ${j.activity} will be included</span>` : '<span class="muted small">No photos yet. You can add some from the journey page.</span>'}</div>
      <label class="switchrow fs-hide"><input type="checkbox" class="switch" id="fsHide" ${j.hideRoute ? 'checked' : ''}><span><b>Hide map route</b><br><span class="muted small">Others see your stats and photos, but not where you went</span></span></label>
      <div class="sh-btns"><button class="sh-ok">Share</button><button class="sh-cancel">Not now</button></div></div>`;
    document.body.appendChild(wrap);
    requestAnimationFrame(() => wrap.classList.add('in'));
    wirePhotoStrip(wrap, j.photos);
    const done = v => { wrap.classList.remove('in'); setTimeout(() => wrap.remove(), 220); resolve(v); };
    wrap.querySelector('.sheet-bg').onclick = () => done(false);
    wrap.querySelector('.sh-cancel').onclick = () => done(false);
    wrap.querySelector('.sh-ok').onclick = async e => {
      e.target.disabled = true;
      try { await api('/feed', { jid, caption: wrap.querySelector('#fsCap').value.trim(), hideRoute: wrap.querySelector('#fsHide').checked }); toast('Shared to your feed', 'info'); done(true); }
      catch (err) { toast(err.message, 'info'); e.target.disabled = false; }
    };
  });
}
async function pickJourneyToShare() {
  let list;
  try { list = (await api('/history')).journeys.filter(j => !j.inProgress).slice(0, 12); } catch (e) { return toast(e.message, 'info'); }
  if (!list.length) return toast('Finish a walk or run first, then share it here.', 'info');
  pmActions('Which journey?', list.map(j => ({ label: `${j.title} · ${fmtDist(j.distanceKm)} · ${journeyWhen(j.at)}`, icon: j.activity === 'run' ? 'run' : 'walk', run: async () => { if (await shareToFeed(j.id, j.title)) viewSocial('friends'); } })));
}

// ---------- a journey page anyone can open: stats, route (unless hidden), photos ----------
function viewJourneyPage(uid, jid) {
  if (!currentUser) return needSignIn('see this journey', `/j/${uid}/${jid}`);
  let map = null;
  const load = async () => {
    let j;
    try { j = await api(`/journey/${encodeURIComponent(uid)}/${encodeURIComponent(jid)}`); } catch (e) { app.innerHTML = `<div class="empty">${esc(e.message)}</div>`; return; }
    map?.remove(); map = null;
    const status = j.finished ? (j.rank ? `Finished ${ordinal(j.rank)}` : 'Finished') : j.stopped ? 'Ended early' : j.inProgress ? 'In progress' : 'Done';
    app.innerHTML = `
      <p class="backrow"><a class="backbtn" href="${j.mine ? '#/journeys' : `#/u/${encodeURIComponent(j.owner.id)}`}"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg><span>${j.mine ? 'Your journeys' : esc(j.owner.name)}</span></a></p>
      <div class="jp-head"><a href="#/u/${encodeURIComponent(j.owner.id)}" class="avatar">${esc(initialsOf(j.owner.name))}</a>
        <div><h1 style="margin:0">${esc(j.title)}</h1><p class="muted small" style="margin:2px 0 0">${esc(j.mine ? 'You' : j.owner.name)} · ${actWord(j.activity)} · ${esc(new Date(j.at).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }))} · ${status}</p></div></div>
      <div class="card"><div class="statgrid" style="margin-top:0">
        <div><b>${fmtDist(j.distanceKm)}</b><span>Distance</span></div><div><b>${fmtDur(j.timeMs)}</b><span>Time</span></div><div><b>${esc(paceOf(j.timeMs, j.distanceKm))}</b><span>Avg pace</span></div>
      </div></div>
      ${j.routeHidden ? `<div class="card jp-hidden">${ic('lock')}<span>${esc(j.owner.name.split(' ')[0])} keeps this route private</span></div>`
        : j.route.length > 1 ? `<div id="jpMap" class="map clean" style="height:300px"></div>${j.mine ? '' : '<p class="muted small" style="margin:6px 2px 0">The start and end are hidden for privacy.</p>'}` : '<div class="card muted small">No route was recorded.</div>'}
      ${j.mine ? `<div class="card jp-own">
        <label class="switchrow"><input type="checkbox" class="switch" id="jpHide" ${j.hideRoute ? 'checked' : ''}><span><b>Hide map route</b><br><span class="muted small">Others can still see your stats and photos</span></span></label>
        <div class="jp-btns"><button class="btn" id="jpShare">${ic('share')} ${j.postId ? 'Edit feed post' : 'Share to feed'}</button><button class="btn secondary" id="jpAdd">${ic('plus')} Add photos</button></div>
        ${j.route.length > 5 && !j.inProgress ? (j.pickId
          ? `<a class="jp-rec on" href="#/explore" id="jpRecView">${ic('heart')}<span><b>Recommended to others nearby</b><br><span class="muted small">Shows in Explore for people near here</span></span></a>`
          : `<button class="jp-rec" id="jpRec">${ic('heart')}<span><b>Recommend this route to others nearby</b><br><span class="muted small">It shows in Explore for people near here</span></span></button>`) : ''}</div>` : ''}
      <h2 class="h2row">Photos <span class="muted small">${j.photos.length || ''}</span></h2>
      ${j.photos.length ? `<div class="pgrid">${j.photos.map((p, i) => `<button class="pgrid-i" data-ph="${i}"><img src="${esc(p.url)}" alt="" loading="lazy" decoding="async"><span>${esc(p.name.split(' ')[0])}</span></button>`).join('')}</div>`
        : `<div class="empty">${j.mine ? 'No photos yet. Add some to remember it by.' : 'No photos from this one.'}</div>`}
      ${j.eventId ? `<p>${modePill('online')} <a href="#/e/${encodeURIComponent(j.eventId)}">Open the online ${j.activity} this was part of →</a></p>` : ''}`;
    wirePhotoStrip(app, j.photos);
    if (j.route.length > 1 && $('#jpMap')) {
      map = PMap.create($('#jpMap'), { minimal: true });
      if (map) {
        const c = PMap.color('--accent');
        const casing = PMap.line(map, j.route, PMap.color('--tiles') === 'dark' ? '#0b0d10' : '#fff', { weight: 12, opacity: .85 });
        const line = PMap.line(map, j.route, c, { weight: 6, opacity: 1 });
        L.circleMarker(j.route[j.route.length - 1], { radius: 7, color: '#fff', weight: 3, fillColor: c, fillOpacity: 1 }).addTo(map);
        PMap.fit(map, [line, casing], 17);
      }
    }
    $('#jpHide')?.addEventListener('change', async e => { try { await api(`/journey/me/${encodeURIComponent(jid)}/settings`, { hideRoute: e.target.checked }); toast(e.target.checked ? 'Route hidden from others' : 'Route visible to others', 'info'); } catch (err) { toast(err.message, 'info'); } });
    $('#jpShare')?.addEventListener('click', async () => { if (await shareToFeed(jid, j.title)) load(); });
    $('#jpAdd')?.addEventListener('click', () => addPhotos(j.eventId ? { eventId: j.eventId } : { jid }, load));
    $('#jpRec')?.addEventListener('click', async () => { if (await recommendSheet(jid, j)) load(); });
    $('#jpRecView')?.addEventListener('click', () => { store.set('pm:jCat', 'picks'); });
  };
  const reload = () => load();
  window.addEventListener('pm:photos', reload);
  cleanup = () => { map?.remove(); window.removeEventListener('pm:photos', reload); };
  load();
}

// recommend one of your journeys so people nearby can follow it in Explore
function recommendSheet(jid, j) {
  return new Promise(resolve => {
    const wrap = document.createElement('div');
    wrap.className = 'sheetwrap';
    wrap.innerHTML = `<div class="sheet-bg"></div><div class="sheetx" role="dialog" aria-modal="true" aria-label="Recommend this route"><span class="sh-grab" aria-hidden="true"></span>
      <h3 style="margin:4px 0 4px">Recommend this route</h3>
      <p class="muted small" style="margin:0 0 12px">It shows in Explore for people near the start. The first and last 200 m are left off so nobody can see where you live. Your photos from this ${esc(j.activity)} go with it.</p>
      <div class="row"><label for="rcTitle">Give it a name</label><input id="rcTitle" maxlength="80" placeholder="e.g. Sunrise loop by the canal" value="${esc(/journey|walk|run|event/i.test(j.title) ? '' : j.title)}"></div>
      <div class="row"><label for="rcNote">Why do you like it? <span class="muted">(optional)</span></label><textarea id="rcNote" rows="3" maxlength="300" placeholder="e.g. Flat and quiet, with a great coffee stop halfway"></textarea></div>
      <p class="error" id="rcErr"></p>
      <div class="sh-btns"><button class="sh-cancel">Cancel</button><button class="btn" id="rcGo">Recommend</button></div></div>`;
    document.body.appendChild(wrap);
    requestAnimationFrame(() => wrap.classList.add('in'));
    const close = ok => { wrap.classList.remove('in'); setTimeout(() => wrap.remove(), 220); resolve(ok); };
    wrap.querySelector('.sheet-bg').onclick = () => close(false);
    wrap.querySelector('.sh-cancel').onclick = () => close(false);
    wrap.querySelector('#rcGo').onclick = async () => {
      const title = wrap.querySelector('#rcTitle').value.trim();
      if (!title) return (wrap.querySelector('#rcErr').textContent = 'Give the route a name.');
      wrap.querySelector('#rcGo').disabled = true;
      try {
        await api('/picks', { jid, title, note: wrap.querySelector('#rcNote').value.trim() });
        toast('Recommended! People nearby can now find it in Explore.', 'info');
        close(true);
      } catch (e) { wrap.querySelector('#rcErr').textContent = e.message; wrap.querySelector('#rcGo').disabled = false; }
    };
    setTimeout(() => wrap.querySelector('#rcTitle').focus(), 250);
  });
}

// small list of journeys for profiles
function journeyList(uid, list) {
  return list.length ? list.map(j => `<a class="card jcard" href="#/j/${encodeURIComponent(uid)}/${encodeURIComponent(j.id)}">
      ${j.cover ? `<span class="jcover"><img src="${esc(j.cover)}" alt="" loading="lazy"></span>` : j.routeHidden ? `<div class="jshape empty">${ic('lock')}</div>` : routeSvg(j.shape)}
      <div class="jbody"><div class="jtitle"><b>${esc(j.title)}</b></div>
        <div class="muted small">${actWord(j.activity)} · ${esc(journeyWhen(j.at))}${j.photos ? ` · ${j.photos} photo${j.photos === 1 ? '' : 's'}` : ''}</div>
        <div class="jstats"><b>${fmtDist(j.distanceKm)}</b><span>${fmtDur(j.timeMs)}</span><span>${esc(paceOf(j.timeMs, j.distanceKm))}</span></div></div></a>`).join('')
    : '<div class="empty">No walks or runs yet.</div>';
}
