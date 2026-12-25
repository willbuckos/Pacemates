/* Group voice call for people in the same walk/run. Audio goes directly between phones (WebRTC);
   the server only relays the connection set-up messages. Newcomers call everyone already in the
   room, so two people never try to call each other at the same time. */
'use strict';

class GroupCall {
  constructor(eventId, onChange) {
    this.eventId = eventId;
    this.onChange = onChange || (() => {});
    this.peers = new Map();     // participantId -> { pc, audio, pending: [] }
    this.members = [];
    this.me = null;
    this.stream = null;
    this.muted = false;
    this.active = false;
    this.poll = null;
  }
  get url() { return `/events/${this.eventId}/call`; }
  async join() {
    if (!navigator.mediaDevices?.getUserMedia || !window.RTCPeerConnection) throw new Error('Calls need a browser with microphone support.');
    this.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
    const r = await api(this.url, { action: 'join' });
    this.me = r.me; this.members = r.members; this.active = true;
    for (const m of r.members) if (m.pid !== this.me) await this.call(m.pid);
    this.poll = setInterval(() => this.tick(), 1200);
    this.onChange();
  }
  async leave() {
    if (!this.active) return;
    this.active = false;
    clearInterval(this.poll);
    for (const pid of [...this.peers.keys()]) this.drop(pid);
    this.stream?.getTracks().forEach(t => t.stop());
    this.stream = null;
    try { await api(this.url, { action: 'leave' }); } catch { /* ignore */ }
    this.onChange();
  }
  toggleMute() {
    this.muted = !this.muted;
    this.stream?.getAudioTracks().forEach(t => { t.enabled = !this.muted; });
    this.onChange();
  }
  send(to, data) { return api(this.url, { action: 'signal', to, data }).catch(() => {}); }
  peer(pid) {
    let p = this.peers.get(pid);
    if (p) return p;
    const pc = new RTCPeerConnection({ iceServers: window.pmIce || [{ urls: 'stun:stun.l.google.com:19302' }] });
    const audio = new Audio(); audio.autoplay = true; audio.playsInline = true;
    p = { pc, audio, pending: [], state: 'connecting' };
    this.peers.set(pid, p);
    this.stream?.getTracks().forEach(t => pc.addTrack(t, this.stream));
    pc.onicecandidate = e => { if (e.candidate) this.send(pid, { candidate: e.candidate.toJSON() }); };
    pc.ontrack = e => { audio.srcObject = e.streams[0]; audio.play().catch(() => {}); };
    pc.onconnectionstatechange = () => {
      p.state = pc.connectionState;
      if (pc.connectionState === 'failed') this.drop(pid);
      this.onChange();
    };
    return p;
  }
  async call(pid) {
    const { pc } = this.peer(pid);
    await pc.setLocalDescription(await pc.createOffer());
    await this.send(pid, { sdp: pc.localDescription.toJSON() });
  }
  async handle(from, data) {
    const p = this.peer(from), pc = p.pc;
    try {
      if (data.sdp) {
        await pc.setRemoteDescription(data.sdp);
        if (data.sdp.type === 'offer') { await pc.setLocalDescription(await pc.createAnswer()); await this.send(from, { sdp: pc.localDescription.toJSON() }); }
        for (const c of p.pending.splice(0)) await pc.addIceCandidate(c).catch(() => {});
      } else if (data.candidate) {
        if (pc.remoteDescription) await pc.addIceCandidate(data.candidate).catch(() => {}); else p.pending.push(data.candidate);
      }
    } catch { /* a bad message shouldn't end the call */ }
  }
  drop(pid) {
    const p = this.peers.get(pid); if (!p) return;
    try { p.pc.close(); } catch { /* ignore */ }
    p.audio.srcObject = null;
    this.peers.delete(pid);
  }
  async tick() {
    if (!this.active) return;
    let r;
    try { r = await api(this.url); } catch { return; }
    this.members = r.members;
    for (const s of r.signals) await this.handle(s.from, s.data);
    const here = new Set(r.members.map(m => m.pid));
    for (const pid of [...this.peers.keys()]) if (!here.has(pid)) this.drop(pid);
    if (!here.has(this.me)) { this.active = false; clearInterval(this.poll); } // dropped by the server
    this.onChange();
  }
  stateOf(pid) { return pid === this.me ? 'you' : (this.peers.get(pid)?.state || 'connecting'); }
}
