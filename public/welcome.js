/* Welcome questions after sign-up: what you're looking for, fitness experience (and walk/run),
   and current fitness (and how often). Answers shape your profile and event filters. */
'use strict';

const ABOUT = {
  goals: [['fitter', 'Get fitter'], ['people', 'Meet new people'], ['habit', 'Build a habit'], ['weight', 'Lose weight'], ['race', 'Train for a race'],
    ['explore', 'Explore my area'], ['motivation', 'Stay motivated'], ['wellbeing', 'Clear my head']],
  experience: [['new', 'Brand new', "I haven't really exercised before"], ['some', 'A little', 'On and off, nothing regular'],
    ['regular', 'Fairly experienced', "I've been active for a year or more"], ['athlete', 'Very experienced', 'Years of training, races or sport']],
  fitness: [['walk20', 'Building up', 'A 20-minute walk is a good effort'], ['walk60', 'Comfortable walker', 'I can walk for an hour without trouble'],
    ['run5', 'Can run a 5K', 'I can run 5 km without stopping'], ['run10', 'Strong runner', 'I can run 10 km or more']],
  activity: [['walk', 'Walking'], ['run', 'Running'], ['both', 'Both']],
  level: [['starting', 'Just starting', 'New to this, going at my own pace'], ['returning', 'Getting back into it', 'Done it before, building up again'],
    ['regular', 'Regular', 'Out most weeks, comfortable'], ['competitive', 'Competitive', 'Chasing times and personal bests']],
  frequency: [['1-2', '1–2 times'], ['3-4', '3–4 times'], ['5+', '5+ times']],
  times: [['morning', 'Early mornings'], ['lunch', 'Lunchtimes'], ['evening', 'Evenings'], ['weekends', 'Weekends']],
};
const aboutLabel = (k, v) => (ABOUT[k].find(x => x[0] === v) || [])[1] || '';

function viewWelcome(next = '/') {
  if (!currentUser) return needSignIn('get started', '/welcome');
  const prev = currentUser.about || {};
  const A = { goals: prev.goals || [], experience: prev.experience || null, fitness: prev.fitness || null, activity: prev.activity || null,
    level: prev.level || null, frequency: prev.frequency || null, weeklyKm: prev.weeklyKm || null, times: prev.times || [], bio: prev.bio || '' };
  const needCity = !currentUser.location; // Google sign-ups may not have one yet
  let city = '';
  let step = 0;
  const STEPS = 3;

  const pickMany = (k) => `<div class="picks">${ABOUT[k].map(([v, l]) => `<button type="button" class="pick ${A[k].includes(v) ? 'on' : ''}" data-many="${k}" data-v="${v}"><span class="box" aria-hidden="true"></span>${l}</button>`).join('')}</div>`;
  const pickOne = (k) => `<div class="segctl">${ABOUT[k].map(([v, l]) => `<button type="button" class="chip ${A[k] === v ? 'on' : ''}" data-one="${k}" data-v="${v}">${l}</button>`).join('')}</div>`;
  const cards = (k) => `<div class="levelpick">${ABOUT[k].map(([v, l, h]) => `<button type="button" class="level ${A[k] === v ? 'on' : ''}" data-one="${k}" data-v="${v}"><b>${l}</b><span>${h}</span></button>`).join('')}</div>`;

  function render() {
    let q = '';
    if (step === 0) q = `
      <h1>What are you looking for?</h1>
      <p class="muted">Pick as many as you like.</p>
      ${pickMany('goals')}
      ${needCity ? `<div class="row" style="margin-top:18px"><label for="wCity">Where are you based?</label>
        <input id="wCity" maxlength="60" placeholder="e.g. Lisbon, Portugal" value="${esc(city || guessCity())}">
        <div class="muted small" style="margin-top:4px">Shown next to your name so people know where you're moving from.</div></div>` : ''}`;
    else if (step === 1) q = `
      <h1>How much fitness experience do you have?</h1>
      <p class="muted">There's no wrong answer. It helps us suggest the right events and routes for you.</p>
      ${cards('experience')}
      <div class="row" style="margin-top:18px"><label>Do you mostly walk, run or both?</label>${pickOne('activity')}</div>`;
    else q = `
      <h1>How fit do you feel right now?</h1>
      <p class="muted">Be honest. You can change this any time.</p>
      ${cards('fitness')}
      <div class="row" style="margin-top:18px"><label>How often do you want to get out each week?</label>${pickOne('frequency')}</div>`;
    app.innerHTML = `
      <div class="authwrap welcome">
        <div class="wprog"><span style="width:${((step + 1) / STEPS) * 100}%"></span></div>
        <p class="muted small" style="margin:10px 0 0">Question ${step + 1} of ${STEPS} · ${ic('lock')} Only PaceMates sees your answers</p>
        ${q}
        <p class="error" id="wErr"></p>
        <div class="wnav">
          ${step > 0 ? '<button class="btn secondary" id="wBack">Back</button>' : (needCity ? '<span></span>' : '<button class="textbtn" id="wSkip">Skip for now</button>')}
          <button class="btn" id="wNext">${step === STEPS - 1 ? 'Finish' : 'Next'}</button>
        </div>
      </div>`;
    app.querySelectorAll('[data-many]').forEach(b => b.onclick = () => {
      const k = b.dataset.many, v = b.dataset.v;
      A[k] = A[k].includes(v) ? A[k].filter(x => x !== v) : [...A[k], v];
      b.classList.toggle('on');
    });
    app.querySelectorAll('[data-one]').forEach(b => b.onclick = () => {
      A[b.dataset.one] = b.dataset.v;
      app.querySelectorAll(`[data-one="${b.dataset.one}"]`).forEach(x => x.classList.toggle('on', x === b));
    });
    $('#wBack')?.addEventListener('click', () => { keepCity(); step--; render(); });
    $('#wSkip')?.addEventListener('click', () => { location.hash = '#' + next; });
    $('#wNext').onclick = async () => {
      keepCity();
      const err = t => ($('#wErr').textContent = t);
      if (step === 0 && needCity && !city) return err('Add your city so people know where you are.');
      if (step === 1 && !A.experience) return err('Choose the one that fits you best.');
      if (step === 1 && !A.activity) return err('Choose walking, running or both.');
      if (step === 2 && !A.fitness) return err('Choose the one that fits you best.');
      if (step < STEPS - 1) { step++; render(); window.scrollTo(0, 0); return; }
      // the older "level" and weekly goal still drive filters and the profile, so work them out from the answers
      A.level = { new: 'starting', some: 'returning', regular: 'regular', athlete: 'competitive' }[A.experience] || A.level;
      if (!prev.weeklyKm) A.weeklyKm = { walk20: 10, walk60: 20, run5: 20, run10: 35 }[A.fitness] || null;
      try {
        $('#wNext').disabled = true;
        if (needCity) currentUser = (await api('/auth/me', { name: currentUser.name, location: city })).user;
        currentUser = (await api('/auth/about', A)).user;
        renderTopbar();
        toast('All set. Welcome to PaceMates!', 'info');
        location.hash = '#' + next;
      } catch (e) { err(e.message); $('#wNext').disabled = false; }
    };
  }
  const keepCity = () => { const t = $('#wCity'); if (t) city = t.value.trim(); };
  render();
}

// small summary of someone's answers (used on profiles)
function aboutBlock(ab, { mine = false, weekKm = null } = {}) {
  if (!ab) return mine ? `<a class="card inboxcard" href="#/welcome?next=/account">${ic('user')}<b>Help us tailor PaceMates to you</b><span class="muted small">Private · 2 min</span></a>` : '';
  const tags = [{ walk: 'Walker', run: 'Runner', both: 'Walks & runs' }[ab.activity], (ab.experience ? { new: 'New to fitness', some: 'Some experience', regular: 'Experienced', athlete: 'Very experienced' }[ab.experience] : aboutLabel('level', ab.level)), aboutLabel('fitness', ab.fitness), ...(ab.goals || []).map(g => aboutLabel('goals', g))].filter(Boolean);
  const goal = mine && ab.weeklyKm ? `
    <div class="goalbar"><div class="racer-head"><b>This week</b><span><b>${fmtDist(weekKm || 0, 1)}</b> <span class="muted small">of ${fmtDist(ab.weeklyKm, 0)}</span></span></div>
      <div class="track"><div class="fill" style="width:${Math.min(100, ((weekKm || 0) / ab.weeklyKm) * 100)}%"></div></div>
      <span class="muted small">${(weekKm || 0) >= ab.weeklyKm ? 'Goal reached this week. Brilliant!' : `${fmtDist(Math.max(0, ab.weeklyKm - (weekKm || 0)), 1)} to go · resets Monday`}</span></div>` : '';
  return `<div class="card aboutcard">
    ${mine ? `<p class="muted small about-private">${ic('lock')} Only you and PaceMates can see these. We use them to suggest events, routes and people for you.</p>` : ''}
    ${ab.bio ? `<p style="margin:0 0 10px">${esc(ab.bio)}</p>` : ''}
    ${tags.length ? `<div class="tags">${tags.map(t => `<span class="tag">${esc(t)}</span>`).join('')}</div>` : ''}
    ${goal}
    ${mine ? '<a class="textbtn small" href="#/welcome?next=/account">Edit your answers</a>' : ''}
  </div>`;
}
