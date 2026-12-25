/* Partner offers: routes via a café, shop or museum that gives PaceMates people a reward when they arrive.
   The reward pass, the admin Partners page (stats to show partners) and the "Become a partner" form.
   Uses helpers from app.js, map.js, legal.js and explore.js. */
'use strict';

const PARTNER_ICON = { coffee: 'coffee', salad: 'leaf', acai: 'leaf', juice: 'leaf', bakery: 'coffee', museum: 'landmark', other: 'gift' };
const backTo = (href, label) => `<p class="backrow"><a class="backbtn" href="${href}"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg><span>${label}</span></a></p>`;

// the reward pass: shown to staff at the counter. The moving clock and shimmer make a screenshot easy to spot.
function showPass(pass, onChange) {
  const wrap = document.createElement('div');
  wrap.className = 'passwrap';
  const pt = pass.partner || {};
  const draw = () => {
    const left = Date.parse(pass.expiresAt) - Date.now();
    const used = !!pass.redeemedAt, expired = !used && left <= 0;
    wrap.innerHTML = `<div class="pass ${used ? 'used' : expired ? 'expired' : ''}" role="dialog" aria-modal="true" aria-label="Reward pass">
      <button class="pass-x" aria-label="Close">✕</button>
      ${pass.sample ? '<div class="pass-sample">Sample offer from a made-up business. There is nothing to redeem.</div>' : ''}
      <div class="pass-top"><span class="pass-ic">${ic(PARTNER_ICON[pt.kind] || 'gift')}</span><div><small>PaceMates reward</small><b>${esc(pt.name || '')}</b></div></div>
      <div class="pass-offer">${esc(pt.offer || '')}</div>
      <div class="pass-who">for <b>${esc(currentUser.name)}</b></div>
      <div class="pass-code" aria-label="Pass code">${esc(pass.code)}</div>
      <div class="pass-live"><span class="pass-dot"></span><span id="passClock">${new Date().toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit', second: '2-digit' })}</span></div>
      <div class="pass-shine"></div>
      <div class="pass-state">${used ? `${ic('check')} Used at ${new Date(pass.redeemedAt).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}` : expired ? 'This pass has expired' : `Valid for <b id="passLeft">${Math.floor(left / 60000)}:${String(Math.floor(left / 1000) % 60).padStart(2, '0')}</b>`}</div>
      ${pt.terms ? `<p class="pass-terms">${esc(pt.terms)}</p>` : ''}
      ${!used && !expired && !pass.sample ? '<button class="btn big pass-redeem" id="passRedeem">Staff: tap once used</button><p class="pass-hint">Show this screen at the counter. Staff tap the button above after giving you the reward.</p>' : ''}
    </div>`;
    wrap.querySelector('.pass-x').onclick = close;
    wrap.querySelector('#passRedeem')?.addEventListener('click', async () => {
      if (!await pmSheet({ icon: 'check', title: 'Mark as used?', text: `Only staff at ${pt.name} should tap this, once the reward has been given.`, ok: 'Yes, used', cancel: 'Not yet' })) return;
      try { Object.assign(pass, await api('/partners/passes/redeem', { id: pass.id })); draw(); onChange?.(); toast('Reward used. Enjoy!', 'info'); }
      catch (e) { toast(e.message, 'info'); }
    });
  };
  const tick = setInterval(() => {
    const c = wrap.querySelector('#passClock'); if (c) c.textContent = new Date().toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    const l = wrap.querySelector('#passLeft'), left = Date.parse(pass.expiresAt) - Date.now();
    if (l) { if (left <= 0) draw(); else l.textContent = `${Math.floor(left / 60000)}:${String(Math.floor(left / 1000) % 60).padStart(2, '0')}`; }
  }, 1000);
  function close() { clearInterval(tick); wrap.classList.remove('in'); setTimeout(() => wrap.remove(), 220); }
  draw();
  document.body.appendChild(wrap);
  requestAnimationFrame(() => wrap.classList.add('in'));
  if (typeof buzz === "function") buzz([60, 40, 120]);
}

// ---- admin: partners and how they're doing ----
function viewPartnerAdmin() {
  if (!currentUser) return needSignIn('manage partners', '/partners');
  if (!currentUser.isAdmin) { app.innerHTML = '<div class="empty">Only the site owner can manage partners.</div>'; return; }
  let data = null, editing = null, map = null, pin = null;
  const blank = () => ({ name: '', kind: 'coffee', offer: '', terms: '', photo: '', active: true, place: null });
  const render = () => {
    map?.remove(); map = null;
    if (!data) { app.innerHTML = backTo('#/account', 'Profile') + '<p class="muted">Loading…</p>'; return; }
    const st = data.partners.reduce((a, p) => { for (const k of ['starts', 'arrivals', 'redeemed']) a[k] += p.stats?.[k] || 0; return a; }, { starts: 0, arrivals: 0, redeemed: 0 });
    app.innerHTML = `${backTo('#/account', 'Profile')}
      <h1>Partners</h1>
      <p class="muted">Cafés, shops and museums that give PaceMates walkers and runners a reward. Their offers show in Explore › Offers with a route that goes there.</p>
      <div class="card"><div class="statgrid" style="margin-top:0">
        <div><b>${st.starts}</b><span>Routes started</span></div><div><b>${st.arrivals}</b><span>Arrived</span></div><div><b>${st.redeemed}</b><span>Rewards used</span></div></div>
        <p class="muted small" style="margin:10px 0 0">Each person is counted once a day per partner. Share a partner's numbers with them to show the visits you send.</p></div>
      ${editing ? editor() : `<button class="btn big" id="ptNew">${ic('plus')} Add a partner</button>`}
      <h2 class="h2row">All partners <span class="muted small">${data.partners.length}</span></h2>
      ${data.partners.length ? data.partners.map(p => `
        <div class="card ptrow">
          <span class="pt-ic">${p.photo ? `<img src="${esc(p.photo)}" alt="" loading="lazy">` : ic(PARTNER_ICON[p.kind] || 'gift')}</span>
          <div class="pt-main"><b>${esc(p.name)}${p.sample ? ' ' + sampleTag({ sample: true }) : ''}${p.active ? '' : ' <span class="pc-tag">Paused</span>'}</b>
            <span class="muted small">${esc(data.kinds[p.kind] || '')} · ${esc(p.offer)}</span>
            <span class="pt-stats"><span><b>${p.stats?.starts || 0}</b> started</span><span><b>${p.stats?.arrivals || 0}</b> arrived</span><span><b>${p.stats?.redeemed || 0}</b> used</span></span></div>
          <button class="btn secondary sm" data-edit="${p.id}">Edit</button>
        </div>`).join('') : '<div class="empty">No partners yet.</div>'}`;
    wire();
  };
  const editor = () => `
    <form class="card ptform" id="ptForm" novalidate>
      <h2 style="margin:0 0 12px">${editing.id ? 'Edit partner' : 'New partner'}</h2>
      <div class="row"><label for="ptName">Business name</label><input id="ptName" maxlength="80" value="${esc(editing.name)}" placeholder="e.g. The Corner Café"></div>
      <div class="row"><label for="ptKind">Type</label><select id="ptKind">${Object.entries(data.kinds).map(([k, l]) => `<option value="${k}" ${editing.kind === k ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select></div>
      <div class="row"><label for="ptOffer">The offer</label><input id="ptOffer" maxlength="120" value="${esc(editing.offer)}" placeholder="e.g. 10% off any coffee"></div>
      <div class="row"><label for="ptTerms">Terms <span class="muted">(optional)</span></label><input id="ptTerms" maxlength="300" value="${esc(editing.terms)}" placeholder="e.g. One per person per day. Not with other offers."></div>
      <div class="row"><label for="ptPhoto">Photo link <span class="muted">(optional, https)</span></label><input id="ptPhoto" maxlength="500" value="${esc(editing.photo)}" placeholder="https://…"></div>
      <div class="row"><label>Where is it?</label>
        <button type="button" class="btn secondary" id="ptPlace" style="width:100%">${ic('pin')} ${editing.place ? 'Change location' : 'Find the location'}</button>
        <div id="ptMap" class="map" style="height:200px;margin-top:10px" ${editing.place ? '' : 'hidden'}></div>
        <p class="muted small" style="margin:6px 0 0">Drag the pin onto the front door. People unlock the reward within ${150} m of it.</p></div>
      <label class="switchrow" style="margin:6px 0 12px"><input type="checkbox" class="switch" id="ptActive" ${editing.active ? 'checked' : ''}><span><b>Live in Explore</b><br><span class="muted small">Turn off to pause the offer</span></span></label>
      <p class="error" id="ptErr"></p>
      <button class="btn big" type="submit">Save partner</button>
      <div style="display:flex;justify-content:space-between;margin-top:8px"><button type="button" class="textbtn" id="ptCancel">Cancel</button>${editing.id ? '<button type="button" class="textbtn" id="ptDel" style="color:var(--danger,#d33)">Delete partner</button>' : ''}</div>
    </form>`;
  function wire() {
    $('#ptNew')?.addEventListener('click', () => { editing = blank(); render(); });
    app.querySelectorAll('[data-edit]').forEach(b => b.onclick = () => { editing = JSON.parse(JSON.stringify(data.partners.find(p => p.id === b.dataset.edit))); render(); window.scrollTo(0, 0); });
    const f = $('#ptForm'); if (!f) return;
    const keep = () => { editing.name = $('#ptName').value; editing.kind = $('#ptKind').value; editing.offer = $('#ptOffer').value; editing.terms = $('#ptTerms').value; editing.photo = $('#ptPhoto').value; editing.active = $('#ptActive').checked; };
    const showMap = () => {
      $('#ptMap').hidden = false;
      map = PMap.create($('#ptMap'), { center: [editing.place.lat, editing.place.lon], zoom: 17, minimal: true });
      if (!map) return;
      pin = L.marker([editing.place.lat, editing.place.lon], { draggable: true, icon: L.divIcon({ className: 'map-pin', html: '<span class="pin"></span>', iconSize: [20, 20], iconAnchor: [10, 10] }) }).addTo(map);
      pin.on('dragend', () => { const p = pin.getLatLng(); editing.place.lat = p.lat; editing.place.lon = p.lng; });
      map.on('click', e => { pin.setLatLng(e.latlng); editing.place.lat = e.latlng.lat; editing.place.lon = e.latlng.lng; });
    };
    if (editing.place) showMap();
    $('#ptPlace').onclick = async () => {
      keep();
      const p = await placeSearchSheet('Where is the partner?');
      if (!p) return;
      editing.place = { lat: p.lat, lon: p.lon, address: p.name === 'Your location' ? '' : p.name };
      render();
    };
    $('#ptCancel').onclick = () => { editing = null; render(); };
    $('#ptDel')?.addEventListener('click', async () => {
      if (!await pmSheet({ icon: 'leave', tone: 'danger', title: `Delete ${editing.name}?`, text: 'Their offer disappears from Explore. Their numbers are deleted too.', ok: 'Delete', cancel: 'Keep' })) return;
      await api('/partners/admin/delete', { id: editing.id }); editing = null; load();
    });
    f.onsubmit = async e => {
      e.preventDefault(); keep();
      try { await api('/partners/admin/save', editing); toast('Partner saved', 'info'); editing = null; load(); }
      catch (err) { $('#ptErr').textContent = err.message; }
    };
  }
  const load = async () => { try { data = await api('/partners/admin'); } catch (e) { app.innerHTML = `<p class="error">${esc(e.message)}</p>`; return; } render(); };
  cleanup = () => map?.remove();
  render(); load();
}

// ---- for businesses: ask to become a partner (lands in the contact inbox) ----
function viewBecomePartner() {
  app.innerHTML = `${backTo('#/explore', 'Explore')}
    <div class="peoplehead"><span class="chc-ic big" style="background:color-mix(in srgb,#f97316 16%,var(--surface));color:#ea580c">${ic('gift')}</span>
      <h1>Become a PaceMates partner</h1>
      <p class="muted">Run a café, juice bar, bakery, shop or museum? We plan walking and running routes that come to your door, and people unlock your offer when they arrive. You only give the reward to people who actually turn up.</p></div>
    <div class="card bp-how">
      <div><b>1</b><span>You choose an offer, like 10% off a coffee or a free topping.</span></div>
      <div><b>2</b><span>We add a route via you in Explore › Offers for people nearby.</span></div>
      <div><b>3</b><span>They walk or run there and show a live reward pass at your counter.</span></div>
      <div><b>4</b><span>We send you monthly numbers: routes started, arrivals and rewards used.</span></div>
    </div>
    <form class="card" id="bpForm" novalidate>
      <div class="row"><label for="bpBiz">Business name</label><input id="bpBiz" maxlength="80"></div>
      <div class="row"><label for="bpWhere">Address</label><input id="bpWhere" maxlength="160" placeholder="Street, town or city"></div>
      <div class="row"><label for="bpOffer">What offer would you like to give?</label><input id="bpOffer" maxlength="120" placeholder="e.g. 10% off any coffee"></div>
      ${currentUser ? '' : '<div class="row"><label for="bpEmail">Your email</label><input id="bpEmail" type="email" maxlength="120" autocomplete="email"></div>'}
      <div class="row"><label for="bpMore">Anything else? <span class="muted">(optional)</span></label><textarea id="bpMore" rows="3" maxlength="800"></textarea></div>
      <p class="error" id="bpErr"></p>
      <button class="btn big" type="submit">Send</button>
    </form>`;
  $('#bpForm').onsubmit = async e => {
    e.preventDefault();
    const biz = $('#bpBiz').value.trim(), where = $('#bpWhere').value.trim(), offer = $('#bpOffer').value.trim();
    if (!biz || !where) return ($('#bpErr').textContent = 'Tell us the business name and address.');
    const btn = e.target.querySelector('[type=submit]'); btn.disabled = true;
    try {
      await api('/contact', { topic: 'partner', email: $('#bpEmail')?.value.trim(), message: `PARTNER ENQUIRY\nBusiness: ${biz}\nAddress: ${where}\nOffer: ${offer || '(not given)'}\n\n${$('#bpMore').value.trim()}` });
      app.querySelector('#bpForm').outerHTML = `<div class="card xbusy">${ic('check')}<b>Thanks! We'll be in touch.</b><span class="muted small">We usually reply within a few days.</span></div>`;
    } catch (err) { $('#bpErr').textContent = err.message; btn.disabled = false; }
  };
}
