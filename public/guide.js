/* RouteGuide: follows your GPS along a planned route and talks you round it.
   - turn-by-turn directions about 40 m before each turn
   - tells you about each place on the route as you approach it (from Wikipedia)
   - a progress update every km/mile, and a nudge if you wander off the route
   Shared by Explore and by events that have a planned route. Uses speak/toast/buzz from app.js. */
'use strict';

class RouteGuide {
  constructor(route, { activity = "walk", narrate = true, progressUpdates = true } = {}) {
    this.route = route;
    this.activity = activity;
    this.narrate = narrate;
    this.progressUpdates = progressUpdates; // events already announce each km themselves
    const line = route.line;
    const k = Math.cos(line[0][0] * Math.PI / 180);
    this.toXY = ([la, lo]) => [lo * 111320 * k, la * 110540];
    this.xy = line.map(this.toXY);
    this.cum = [0];
    for (let i = 1; i < this.xy.length; i++) this.cum.push(this.cum[i - 1] + Math.hypot(this.xy[i][0] - this.xy[i - 1][0], this.xy[i][1] - this.xy[i - 1][1]));
    this.total = this.cum[this.cum.length - 1];
    this.idx = 0; this.progress = 0; this.lastUnit = 0; this.offCount = 0; this.lastOffWarn = 0; this.finished = false;
    let from = 0;
    this.steps = (route.steps || []).map(s => { const sn = this.snap([s.lat, s.lon], from, 400); from = sn.idx; return { ...s, along: sn.along, said: false }; });
    // where the route passes closest to each place (a lake's pin is in the middle of the water)
    this.stops = (route.stops || []).map(s => ({ ...s, along: this.snap([s.lat, s.lon], 0).along, told: false }));
  }
  // where along the route a point is and how far off it you are, looking forward only
  // (on out-and-back routes the way home overlaps the way out)
  snap(p, from = 0, window = Infinity) {
    const q = this.toXY(p), xy = this.xy;
    let best = { off: Infinity, along: 0, idx: from };
    const hi = Math.min(xy.length - 1, window === Infinity ? xy.length - 1 : from + window);
    for (let i = Math.max(0, from); i < hi; i++) {
      const [ax, ay] = xy[i], [bx, by] = xy[i + 1], dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy || 1;
      const t = Math.max(0, Math.min(1, ((q[0] - ax) * dx + (q[1] - ay) * dy) / L2));
      const off = Math.hypot(q[0] - (ax + t * dx), q[1] - (ay + t * dy));
      if (off < best.off) best = { off, along: this.cum[i] + t * Math.sqrt(L2), idx: i };
    }
    return best;
  }
  distanceTo(p, s) { const a = this.toXY(p), b = this.toXY([s.lat, s.lon]); return Math.hypot(a[0] - b[0], a[1] - b[1]); }
  intro() {
    const places = this.stops.map(s => s.name);
    speak(`Let's go. Your ${this.activity} is ${(this.total / 1000).toFixed(1)} kilometres${places.length ? `, passing ${places.slice(0, 3).join(', ')}` : ''}. ${this.steps[0]?.text || ''}.`);
    if (this.steps[0]) this.steps[0].said = true;
  }
  // feed a GPS position; returns what to show on screen
  update(lat, lon) {
    if (this.finished) return this.state(null);
    const here = [lat, lon];
    const sn = this.snap(here, this.idx, 60);
    const near = sn.off < 60 ? sn : this.snap(here, this.idx);
    const onRoute = near.off < 40;
    if (onRoute) { this.idx = near.idx; this.progress = Math.max(this.progress, near.along); this.offCount = 0; }
    else if (++this.offCount >= 3 && Date.now() - this.lastOffWarn > 60000) {
      this.lastOffWarn = Date.now();
      speak("You've gone off the route. Head back to the route line.");
      toast('Off route: head back to the route line', 'info');
    }
    const left = Math.max(0, this.total - this.progress);
    // places along the way
    if (this.narrate) for (const s of this.stops) {
      if (s.told || !(this.progress >= s.along - 80 || this.distanceTo(here, s) < 70)) continue;
      s.told = true;
      const first = RouteGuide.firstSentence(s.about);
      speak(`Coming up: ${s.name}. ${first}`);
      toast(`${s.name}${first ? ': ' + first : ''}`);
      buzz(80);
    }
    // the next turn
    const next = this.steps.find(s => s.along > this.progress + 3);
    let nextInfo = null;
    if (next) {
      const inM = Math.max(0, next.along - this.progress);
      nextInfo = { text: next.text, inM };
      if (!next.said && inM <= 40) {
        next.said = true;
        speak(inM > 15 ? `In ${Math.round(inM / 5) * 5} metres, ${next.text.charAt(0).toLowerCase() + next.text.slice(1)}` : next.text);
        buzz(60);
      }
    }
    // a quick update every km (or mile)
    const unitM = unit === 'mi' ? 1609.344 : 1000, whole = Math.floor(this.progress / unitM);
    if (this.progressUpdates && whole > this.lastUnit && left > 200) {
      this.lastUnit = whole;
      speak(`${whole} ${unit === 'mi' ? 'mile' : 'kilometre'}${whole > 1 ? 's' : ''} done. ${toUnit(left / 1000).toFixed(1)} to go.`);
    }
    if (left < 25 && this.progress > this.total * 0.6) this.finished = true;
    return this.state(nextInfo, !onRoute);
  }
  state(next, offRoute = false) {
    return { progress: this.progress, total: this.total, left: Math.max(0, this.total - this.progress), next, offRoute, finished: this.finished };
  }
  // dev-mode helper: a function that returns the point `d` metres along a line
  static pointAlong(line) {
    const r = Math.PI / 180, seg = (a, b) => { const x = Math.sin((b[0] - a[0]) * r / 2) ** 2 + Math.cos(a[0] * r) * Math.cos(b[0] * r) * Math.sin((b[1] - a[1]) * r / 2) ** 2; return 12742000 * Math.asin(Math.sqrt(x)); };
    const cum = [0];
    for (let j = 1; j < line.length; j++) cum.push(cum[j - 1] + seg(line[j - 1], line[j]));
    const at = d => {
      let j = 1; while (j < cum.length - 1 && cum[j] < d) j++;
      const t = Math.min(1, Math.max(0, (d - cum[j - 1]) / ((cum[j] - cum[j - 1]) || 1)));
      return [line[j - 1][0] + t * (line[j][0] - line[j - 1][0]), line[j - 1][1] + t * (line[j][1] - line[j - 1][1])];
    };
    at.total = cum[cum.length - 1];
    return at;
  }
  // first sentence of a description, without being fooled by "No. 38" or "St. James"
  static firstSentence(text) {
    const t = (text || "").trim();
    const m = t.slice(40).search(/[.!?]\s+[A-Z]/);
    return (m < 0 ? t : t.slice(0, 40 + m + 1)).slice(0, 240);
  }
  // short label for the banner: "in 120 m" / "now"
  static inText(m) { return m < 15 ? 'now' : `in ${m < 1000 ? Math.round(m / 5) * 5 + ' m' : fmtDist(m / 1000, 1)}`; }
}
