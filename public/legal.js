/* Store-required pages: Privacy Policy, Terms of Use, Community Guidelines, Support,
   account deletion, blocked people, reporting, and the owner's report queue. */
'use strict';

const LEGAL_UPDATED = '6 November 2026';

function legalPage(title, intro, sections) {
  app.innerHTML = `
    <article class="legal">
      <p class="backrow"><a class="backbtn" href="#/support"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg><span>Help &amp; support</span></a></p>
      <h1>${title}</h1>
      <p class="muted small">Last updated ${LEGAL_UPDATED}</p>
      ${intro ? `<p class="lead">${intro}</p>` : ''}
      ${sections.map(([h, body]) => `<section><h2>${h}</h2>${body}</section>`).join('')}
      <nav class="legal-links">${legalLinks()}</nav>
    </article>`;
}
const legalLinks = () => `<a href="#/privacy">Privacy Policy</a><a href="#/terms">Terms of Use</a><a href="#/guidelines">Community Guidelines</a><a href="#/support">Help &amp; support</a>`;
const ul = items => `<ul>${items.map(i => `<li>${i}</li>`).join('')}</ul>`;

function viewPrivacy() {
  legalPage('Privacy Policy', 'PaceMates lets people walk and run together from anywhere. This page explains, in plain English, what we collect, why, who can see it, and how to delete it.', [
    ['What we collect', ul([
      '<b>Your account:</b> name, email address, city or country, and your password (stored only as a secure scrambled hash, never in readable form). If you sign in with Google, Google shares your name, email address and a Google account ID with us. We never see your Google password.',
      '<b>Your profile answers:</b> your goals, level, weekly target and the short line about yourself, if you choose to give them.',
      '<b>Location while you are moving:</b> when you start a walk or run in an event, or follow an Explore route, we use your phone\'s GPS to measure distance and draw your route. We only use location while tracking is switched on.',
      '<b>Your activity:</b> distances, times, paces, routes, results and trophies.',
      '<b>Things you send:</b> cheers (written and voice recordings), messages, invitations, challenges and messages to us through the contact form.',
      '<b>Reports:</b> if you report something, we keep your report and a copy of what you reported.',
      '<b>A sign-in cookie</b> that keeps you signed in. Settings such as colours and km/miles are saved only on your device.',
    ])],
    ['What we do not do', ul([
      'We do not sell your data or share it with advertisers.',
      'We do not use advertising or tracking cookies.',
      'We do not record group calls: call audio goes directly between the phones in the call and is never stored.',
    ])],
    ['Who can see what', ul([
      '<b>People in the same event</b> see your name, city, live progress, pace and route. For your safety, the 200 metres around where you start (often your home) are never shown to anyone else.',
      '<b>Other members</b> can see your public profile: name, city, totals, personal bests, trophies, your profile answers and upcoming events you have joined. Never your email address.',
      '<b>Messages</b> are only visible to you and the person you are talking to.',
      '<b>Cheers</b> are visible to everyone in that event.',
      '<b>Explore routes</b> you do on your own are only visible to you.',
      '<b>The PaceMates team</b> can see reported content and messages sent to us, so we can keep the community safe and answer you.',
    ])],
    ['Services we rely on', `<p>To run PaceMates we use a small number of trusted services. They only receive what they need:</p>` + ul([
      '<b>Railway</b> hosts the app and stores its data.',
      '<b>OpenStreetMap</b> provides the maps. Your device downloads map images directly from it.',
      '<b>OpenStreetMap search (Nominatim) and route planning (OSRM)</b> receive the place you search for or the start point of a route you plan, to work out the route.',
      '<b>Wikipedia</b> provides information and photos about places near the routes. It receives the area being searched, not who you are.',
      '<b>Google connection servers</b> help two phones find each other for a group call. They see network addresses but not the call itself.',
    ])],
    ['How long we keep it', `<p>We keep your information while you have an account. When you delete your account we permanently delete your profile, routes, journeys, results, trophies, messages, cheers, voice recordings, challenges and contact messages. Events that have already finished keep an anonymous "Deleted member" entry so other people's results still make sense.</p>`],
    ['Your choices and rights', ul([
      'You can see and change your details on your Profile at any time.',
      'You can delete your account and data yourself: <b>Profile → Delete account</b>. If you can no longer sign in, use the form on the <a href="#/support">Help &amp; support</a> page.',
      'You can turn location off at any time in your phone\'s settings. PaceMates then cannot measure distance.',
      'Depending on where you live (for example the UK or EU), you have rights to access, correct, delete, restrict or object to how we use your data, and to complain to your data protection authority (in the UK, the Information Commissioner\'s Office).',
    ])],
    ['Age limit', `<p>PaceMates is only for adults aged 18 and over, and we do not knowingly collect information from anyone younger. If you think someone under 18 has an account, please tell us and we will delete it.</p>`],
    ['Security', `<p>Connections to PaceMates are encrypted (https), passwords are stored as secure hashes, and sign-in attempts are limited to stop guessing. No system is perfect, so please use a password you do not use anywhere else.</p>`],
    ['Changes and contact', `<p>If we change this policy we will update the date at the top and, for important changes, tell you in the app. Questions? Contact us from the <a href="#/support">Help &amp; support</a> page.</p>`],
  ]);
}

function viewTerms() {
  legalPage('Terms of Use', 'These terms are the agreement between you and PaceMates. By creating an account or using PaceMates you agree to them.', [
    ['Who can use PaceMates', `<p>You must be at least 18 years old and able to agree to these terms. One account per person, with your real name or a name people know you by.</p>`],
    ['Your safety comes first', ul([
      'Walking and running carry risks. Only exercise at a level that is right for your health and fitness, and talk to a doctor if you are unsure.',
      'Always obey traffic laws, watch where you are going and stay aware of your surroundings. Do not look at your phone while crossing roads.',
      'Routes and directions are suggestions generated from public map data. They can be wrong or out of date. Use your own judgement and do not enter places that are unsafe, private or closed.',
      'PaceMates does not supervise events. You take part at your own risk.',
    ])],
    ['Your account', `<p>Keep your password private and tell us if you think someone else has used your account. You are responsible for what happens on your account.</p>`],
    ['What you post', ul([
      'You keep ownership of what you post (cheers, messages, events, challenges, profile text). You give PaceMates permission to store and show it to the people it is meant for, so the app can work.',
      'You must follow the <a href="#/guidelines">Community Guidelines</a>. <b>We have zero tolerance for objectionable content and abusive behaviour.</b>',
      'You can report anything or anyone from inside the app, and block people so they cannot contact you. We review reports and act on them within 24 hours, by removing content and suspending or removing accounts.',
    ])],
    ['Fair play', `<p>Distances must come from you really moving. Faking GPS, sharing accounts, or otherwise cheating on leaderboards, challenges or official events is not allowed and can lead to results being removed and the account being suspended.</p>`],
    ['Official events and prizes', `<p>PaceMates may run official events with prizes. Each event shows its prize and rules. Results are based on recorded distance and time; we may check results and disqualify entries that look wrong. Sample (demo) members cannot win. Prizes have no cash alternative unless stated, and we may change or cancel an event if we have to.</p>`],
    ['The service', `<p>We work hard to keep PaceMates running well, but it is provided "as is" and may sometimes be unavailable, change, or have mistakes. We may update features at any time.</p>`],
    ['Responsibility', `<p>To the extent the law allows, PaceMates is not responsible for injury, loss or damage that comes from taking part in walks or runs, following routes, or from other members' behaviour. Nothing in these terms limits responsibility that cannot legally be limited, such as for death or personal injury caused by negligence.</p>`],
    ['Ending things', `<p>You can stop using PaceMates and delete your account at any time from your Profile. We may suspend or close accounts that break these terms or the Community Guidelines.</p>`],
    ['App stores', `<p>If you use PaceMates through the Apple App Store or Google Play, their standard terms also apply. Apple and Google are not responsible for PaceMates or its content.</p>`],
    ['Changes and law', `<p>We may update these terms; we will change the date above and tell you about important changes in the app. These terms are governed by the laws of England and Wales, and you may also have rights under the laws of the country where you live.</p>`],
  ]);
}

function viewGuidelines() {
  legalPage('Community Guidelines', 'PaceMates works because people encourage each other. These guidelines keep it friendly and safe for everyone, wherever they are.', [
    ['Be kind', ul(['Cheer people on, whatever their pace. Everyone started somewhere.', 'Disagree politely. No insults, name-calling or pile-ons.'])],
    ['Never allowed', ul([
      'Harassment, bullying, threats or encouraging someone to hurt themselves.',
      'Hate speech or attacks on anyone because of race, ethnicity, nationality, religion, disability, sex, gender identity, sexual orientation or age.',
      'Sexual content, nudity or sexual messages, and anything involving minors.',
      'Spam, scams, advertising or asking people for money.',
      'Pretending to be someone else.',
      'Sharing other people\'s private information, such as their address or where they start their walks.',
      'Illegal activity, or encouraging dangerous behaviour.',
    ])],
    ['Play fair', ul(['Only record distance you really cover on foot.', 'One account per person.', 'Don\'t create events or challenges just to collect people\'s information.'])],
    ['Stay safe', ul(['Never share your home address or exact start point with people you don\'t know.', 'You never need to meet anyone in person to use PaceMates.', 'If someone makes you uncomfortable, block them and report them.'])],
    ['Meeting in person', ul([
      'In-person meetups are optional. Only go if you want to.',
      'Meet in busy public places: park entrances, cafés, landmarks. Never at someone\'s home.',
      'Tell a friend where you\'re going and when you expect to be back. Take your phone.',
      'Hosts: be on time, stick to the pace you advertised, and make sure no one gets left behind.',
      'Never pressure anyone to go somewhere else, share their address or meet alone.',
      'If you feel unsafe, leave, and call the local emergency number if you need help. Then report it to us.',
    ])],
    ['Reporting and blocking', `<p>Tap <b>Report</b> on a profile, message, cheer, event, meetup or challenge to tell us about it. Tap <b>Block</b> on someone's profile or in a conversation to stop them contacting you. We review every report within 24 hours. Reports are confidential: the person you report is not told who reported them.</p>`],
    ['What happens if the rules are broken', `<p>Depending on how serious it is, we remove content, warn the person, suspend their account, or remove it permanently. Serious threats or illegal content may be passed to the police.</p>`],
  ]);
}

// public support page (required by the app stores): help, contact (even when signed out), account deletion
function viewSupport() {
  app.innerHTML = `
    <article class="legal">
      <h1>Help &amp; support</h1>
      <p class="lead">Stuck, found a problem, or need something removed? We read every message.</p>
      <div class="supgrid">
        <a class="supcard" href="${currentUser ? '#/account' : '#/signin?next=/account'}">${ic('user')}<b>Your account</b><span>Edit your details and see answers to common questions</span></a>
        <a class="supcard" href="#/guidelines">${ic('users')}<b>Community Guidelines</b><span>How to report or block someone</span></a>
        <a class="supcard" href="#/privacy">${ic('lock')}<b>Privacy Policy</b><span>What we collect and who can see it</span></a>
        <a class="supcard" href="#/terms">${ic('flag')}<b>Terms of Use</b><span>The rules for using PaceMates</span></a>
      </div>

      <h2>Delete your account</h2>
      <p>${currentUser ? 'You can delete your account and all your data straight away:' : 'Signed in? Go to <b>Profile → Delete account</b>. It takes a few seconds and removes all your data.'}</p>
      ${currentUser ? `<a class="btn secondary" href="#/account/delete" style="color:var(--danger)">Delete my account</a>` : `<p class="muted small">Can't sign in any more? Send us a message below from the email address on your account, choose "Delete my account", and we will delete it within 7 days.</p>`}

      <h2>Contact us</h2>
      <form class="card" id="supForm" novalidate>
        ${currentUser ? `<p class="muted small" style="margin-top:0">We'll reply to ${esc(currentUser.email)}.</p>` : `
        <div class="row"><label for="sEmail">Your email</label><input id="sEmail" type="email" autocomplete="email" maxlength="120" placeholder="So we can reply"></div>`}
        <div class="row"><label id="sTopicL">What's it about?</label>${topicPicker('sTopic', ['question', 'problem', 'safety', 'delete', 'idea', 'other'])}</div>
        <div class="row"><label for="sMsg">Message</label><textarea id="sMsg" rows="4" maxlength="2000" placeholder="Tell us what's going on…"></textarea></div>
        <p class="error" id="sErr"></p>
        <button class="btn big" type="submit">Send</button>
      </form>
      <nav class="legal-links">${legalLinks()}</nav>
    </article>`;
  wireTopicPicker('sTopic');
  $('#supForm').onsubmit = async e => {
    e.preventDefault();
    const btn = e.target.querySelector('[type=submit]');
    $('#sErr').textContent = ''; btn.disabled = true;
    try {
      await api('/contact', { topic: $('#sTopic').dataset.value, message: $('#sMsg').value.trim(), email: $('#sEmail')?.value.trim() });
      e.target.innerHTML = `<div class="sent-ok">${ic('check')}<b>Thanks, we've got your message.</b><span class="muted small">We'll reply by email, usually within a couple of days.</span></div>`;
    } catch (err) { $('#sErr').textContent = err.message; btn.disabled = false; }
  };
}

// ---- delete account (Apple requires this to be possible inside the app) ----
function viewDeleteAccount() {
  if (!currentUser) return needSignIn('delete your account', '/account/delete');
  app.innerHTML = `
    <article class="legal">
      <p class="backrow"><a class="backbtn" href="#/account"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg><span>Profile</span></a></p>
      <h1>Delete your account</h1>
      <div class="card dangercard">
        <p style="margin-top:0">This permanently deletes:</p>
        ${ul(['Your profile, email address and sign-in details', 'All your journeys, routes, results and trophies', 'Your messages, cheers and voice recordings', 'Your challenges and the events you are in (events you host pass to someone else)'])}
        <p class="muted small">Finished events keep an anonymous "Deleted member" entry so other people's results still add up. This can't be undone.</p>
        ${currentUser.hasPassword === false
          ? '<div class="row"><label for="dPw">Type DELETE to confirm</label><input id="dPw" autocomplete="off" autocapitalize="characters" placeholder="DELETE"></div>'
          : '<div class="row"><label for="dPw">Enter your password to confirm</label><input id="dPw" type="password" autocomplete="current-password"></div>'}
        <p class="error" id="dErr"></p>
        <button class="btn big dangerbtn" id="dGo">Delete my account</button>
        <a class="btn secondary big" href="#/account" style="margin-top:8px">Keep my account</a>
      </div>
    </article>`;
  $('#dGo').onclick = async () => {
    const pw = $('#dPw').value;
    const noPw = currentUser.hasPassword === false;
    if (noPw ? pw.trim().toUpperCase() !== 'DELETE' : !pw) return ($('#dErr').textContent = noPw ? 'Type DELETE to confirm.' : 'Enter your password.');
    if (!await pmSheet({ icon: 'leave', tone: 'danger', title: 'Delete your account for good?', text: 'All your data will be removed permanently.', ok: 'Delete everything', cancel: 'Cancel' })) return;
    $('#dGo').disabled = true; $('#dErr').textContent = '';
    try {
      await api('/auth/delete', noPw ? { confirm: 'DELETE' } : { password: pw });
      currentUser = null; renderTopbar();
      for (const k of ['pm:filters', 'pm:jStart']) try { localStorage.removeItem(k); } catch { /* ignore */ }
      toast('Your account has been deleted.', 'info');
      location.hash = '#/';
    } catch (err) { $('#dErr').textContent = err.message; $('#dGo').disabled = false; }
  };
}

// ---- blocked people ----
async function viewBlocked() {
  if (!currentUser) return needSignIn('see blocked people', '/blocked');
  app.innerHTML = `<p class="backrow"><a class="backbtn" href="#/account"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg><span>Profile</span></a></p><h1>Blocked people</h1>
    <p class="muted">Blocked people can't message you, see your profile or find you in search, and their cheers are hidden from you.</p><div class="card" id="blkList"><p class="muted small" style="margin:0">Loading…</p></div>`;
  const draw = async () => {
    const { blocked } = await api('/block');
    currentUser.blocked = blocked.map(b => b.id);
    $('#blkList').innerHTML = blocked.length ? blocked.map(b => `<div class="person"><div class="avatar">${esc(b.name.split(/\s+/).map(w => w[0]).join('').slice(0, 2).toUpperCase())}</div>
      <div class="pbody"><b>${esc(b.name)}</b><span class="muted small">${esc(b.location || '')}</span></div><button class="btn secondary" data-unblock="${b.id}">Unblock</button></div>`).join('')
      : '<p class="muted small" style="margin:0">You haven\'t blocked anyone.</p>';
    $('#blkList').querySelectorAll('[data-unblock]').forEach(x => x.onclick = async () => { await api('/block', { userId: x.dataset.unblock, blocked: false }); toast('Unblocked', 'info'); draw(); });
  };
  try { await draw(); } catch (e) { $('#blkList').innerHTML = `<p class="error">${esc(e.message)}</p>`; }
}

// ---- report & block (used on profiles, messages, cheers, events, challenges) ----
const REPORT_CHOICES = [['harassment', 'Harassment or bullying'], ['hate', 'Hate speech or symbols'], ['sexual', 'Sexual or inappropriate content'], ['violence', 'Threats or violence'],
  ['spam', 'Spam or scam'], ['impersonation', 'Pretending to be someone else'], ['unsafe', 'Unsafe behaviour'], ['other', 'Something else']];
function pmReport({ kind, targetId, eventId = null, what = 'this' }) {
  return new Promise(resolve => {
    const wrap = document.createElement('div');
    wrap.className = 'sheetwrap';
    wrap.innerHTML = `<div class="sheet-bg"></div>
      <div class="sheetx report" role="dialog" aria-modal="true" aria-labelledby="rpTitle">
        <span class="sh-grab" aria-hidden="true"></span>
        <h3 id="rpTitle">Report ${esc(what)}</h3>
        <p>Why are you reporting it? The person won't know it was you.</p>
        <div class="rp-list">${REPORT_CHOICES.map(([k, l], i) => `<label class="rp-opt"><input type="radio" name="rpReason" value="${k}" ${i === 0 ? 'checked' : ''}><span>${l}</span></label>`).join('')}</div>
        <textarea id="rpDetails" rows="2" maxlength="1000" placeholder="Anything else we should know? (optional)"></textarea>
        <p class="error" id="rpErr" style="margin:6px 0 0"></p>
        <div class="sh-btns"><button class="sh-ok">Send report</button><button class="sh-cancel">Cancel</button></div>
      </div>`;
    document.body.appendChild(wrap);
    requestAnimationFrame(() => wrap.classList.add('in'));
    const done = v => { wrap.classList.remove('in'); setTimeout(() => wrap.remove(), 220); resolve(v); };
    wrap.querySelector('.sheet-bg').onclick = () => done(false);
    wrap.querySelector('.sh-cancel').onclick = () => done(false);
    wrap.querySelector('.sh-ok').onclick = async e => {
      e.target.disabled = true;
      try {
        await api('/report', { kind, targetId, eventId, reason: wrap.querySelector('input[name=rpReason]:checked').value, details: wrap.querySelector('#rpDetails').value.trim() });
        done(true);
        toast('Thanks. We\'ll review it within 24 hours.', 'info');
      } catch (err) { wrap.querySelector('#rpErr').textContent = err.message; e.target.disabled = false; }
    };
  });
}
async function pmBlock(userId, name) {
  if (!await pmSheet({ icon: 'lock', tone: 'danger', title: `Block ${name}?`, text: `${name} won't be able to message you, see your profile or find you, and you won't see their cheers. They aren't told.`, ok: 'Block', cancel: 'Cancel' })) return false;
  try {
    const r = await api('/block', { userId, blocked: true });
    if (currentUser) currentUser.blocked = r.blocked;
    toast(`${name} is blocked`, 'info');
    return true;
  } catch (e) { toast(e.message, 'info'); return false; }
}
const isBlocked = uid => !!uid && !!currentUser?.blocked?.includes(uid);

// ---- owner: review reports ----
async function viewReports() {
  if (!currentUser?.isAdmin) { location.hash = '#/account'; return; }
  app.innerHTML = `<p class="backrow"><a class="backbtn" href="#/account"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg><span>Profile</span></a></p><h1>Reports</h1>
    <p class="muted">Review each report within 24 hours (the app stores expect this). Only you can see this page.</p>
    <div class="segctl" id="rpFilter" style="margin-bottom:12px"><button class="chip on" data-f="open">Open</button><button class="chip" data-f="all">All</button></div><div id="rpBox"><p class="muted">Loading…</p></div>`;
  let filter = 'open', data = null;
  const kindName = { user: 'Profile', message: 'Message', cheer: 'Cheer', event: 'Event', challenge: 'Challenge' };
  const draw = () => {
    const list = data.reports.filter(r => filter === 'all' || r.status === 'open');
    $('#rpBox').innerHTML = list.length ? list.map(r => `
      <div class="card rpcard ${r.status}">
        <div class="card-top"><b>${kindName[r.kind] || r.kind} · ${esc(data.reasons[r.reason] || r.reason)}</b><span class="badge ${r.status === 'open' ? 'live' : ''}">${r.status}</span></div>
        <p class="muted small" style="margin:4px 0">${esc(new Date(r.at).toLocaleString())} · reported by ${esc(r.reporterName)}</p>
        <p style="margin:6px 0">About <a href="#/u/${encodeURIComponent(r.targetUserId || '')}">${esc(r.targetName)}</a>${r.targetSuspended ? ' <span class="badge">suspended</span>' : ''}${!r.targetExists ? ' <span class="muted small">(account deleted)</span>' : ''}</p>
        ${r.text ? `<blockquote class="rpquote">${esc(r.text)}</blockquote>` : ''}
        ${r.details ? `<p class="small"><b>Reporter says:</b> ${esc(r.details)}</p>` : ''}
        <div class="rpbtns">
          ${r.status === 'open' ? `<button class="chip" data-a="dismiss" data-id="${r.id}">Dismiss</button>` : `<button class="chip" data-a="reopen" data-id="${r.id}">Reopen</button>`}
          ${['message', 'cheer', 'event', 'challenge'].includes(r.kind) && r.status !== 'removed' ? `<button class="chip" data-a="remove" data-id="${r.id}">Remove ${kindName[r.kind].toLowerCase()}</button>` : ''}
          ${r.targetExists ? (r.targetSuspended ? `<button class="chip" data-a="unsuspend" data-id="${r.id}">Unsuspend</button>` : `<button class="chip danger" data-a="suspend" data-id="${r.id}">Suspend ${esc(r.targetName.split(' ')[0])}</button>`) : ''}
        </div>
      </div>`).join('') : `<div class="empty">${filter === 'open' ? 'No open reports. All clear!' : 'No reports yet.'}</div>`;
    $('#rpBox').querySelectorAll('[data-a]').forEach(b => b.onclick = async () => {
      if (b.dataset.a === 'suspend' && !await pmSheet({ icon: 'lock', tone: 'danger', title: 'Suspend this account?', text: 'They are signed out everywhere and can\'t sign in, message or appear in search until you unsuspend them.', ok: 'Suspend', cancel: 'Cancel' })) return;
      await api('/admin/reports', { id: b.dataset.id, action: b.dataset.a });
      data = await api('/admin/reports'); draw();
    });
  };
  $('#rpFilter').querySelectorAll('[data-f]').forEach(b => b.onclick = () => { filter = b.dataset.f; $('#rpFilter').querySelectorAll('[data-f]').forEach(x => x.classList.toggle('on', x === b)); draw(); });
  try { data = await api('/admin/reports'); draw(); } catch (e) { $('#rpBox').innerHTML = `<p class="error">${esc(e.message)}</p>`; }
}

// a small action sheet: pmActions('Title', [{ label, icon, danger, run }])
function pmActions(title, items) {
  const wrap = document.createElement('div');
  wrap.className = 'sheetwrap';
  wrap.innerHTML = `<div class="sheet-bg"></div><div class="sheetx actions" role="dialog" aria-modal="true"><span class="sh-grab" aria-hidden="true"></span>
    ${title ? `<p class="act-title">${esc(title)}</p>` : ''}
    <div class="act-list">${items.map((it, i) => `<button class="act ${it.danger ? 'danger' : ''}" data-i="${i}">${it.icon ? ic(it.icon) : ''}<span>${esc(it.label)}</span></button>`).join('')}</div>
    <div class="sh-btns"><button class="sh-cancel">Cancel</button></div></div>`;
  document.body.appendChild(wrap);
  requestAnimationFrame(() => wrap.classList.add('in'));
  const close = () => { wrap.classList.remove('in'); setTimeout(() => wrap.remove(), 220); };
  wrap.querySelector('.sheet-bg').onclick = close;
  wrap.querySelector('.sh-cancel').onclick = close;
  wrap.querySelectorAll('[data-i]').forEach(b => b.onclick = () => { close(); setTimeout(() => items[b.dataset.i].run(), 230); });
}
