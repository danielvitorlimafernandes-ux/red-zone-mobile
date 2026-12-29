/* RED ZONE MOBILE: chat de voz (WebRTC).
   O som vai direto de um celular para o outro. O servidor só apresenta os dois (voice-offer, voice-answer, voice-ice).
   Quem usa: new VoiceChatManager({ send, me, peers, onChange, onError }).
     send(msg)  manda uma mensagem para o servidor da sala
     me()       id deste jogador na sala
     peers()    [{ id, squad, dist, live }] dos jogadores que estão na partida agora                       */
(function (root) {
  'use strict';
  const MODES = ['off', 'squad', 'all'];
  const AUDIO = { audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1, sampleRate: 16000 }, video: false };
  const STUN = [{ urls: 'stun:stun.cloudflare.com:3478' }, { urls: 'stun:stun.l.google.com:19302' }];
  const BITRATE = 16000;                       // cerca de 2 KB por segundo de fala; quase nada em silêncio (DTX)
  const NEAR_IN = 25, NEAR_OUT = 30, FULL = 6; // metros: liga, desliga, volume cheio
  const MAX_NEAR = 6;                          // no máximo 6 desconhecidos ao mesmo tempo
  const IDLE = 8000, CONNECT = 12000;
  const now = () => performance.now();
  const TAPS = ['pointerdown', 'pointerup', 'touchend', 'click'];   // no celular, só soltar o dedo (touchend/click) libera o som; pointerdown não conta
  const HOLD = 10000;                          // guarda uma chamada que chegou cedo demais

  // voz econômica: Opus mono, sem gastar dados no silêncio, com proteção contra perda de pacote
  function lowBand(sdp) {
    const m = /a=rtpmap:(\d+) opus\/48000/i.exec(sdp); if (!m) return sdp;
    const pt = m[1], want = { minptime: 10, useinbandfec: 1, usedtx: 1, stereo: 0, 'sprop-stereo': 0, maxaveragebitrate: BITRATE, maxplaybackrate: 16000 };
    const re = new RegExp('a=fmtp:' + pt + ' ([^\\r\\n]*)'), f = re.exec(sdp), o = {};
    if (f) f[1].split(';').forEach(q => { const i = q.indexOf('='); if (i > 0) o[q.slice(0, i).trim()] = q.slice(i + 1).trim(); });
    const line = 'a=fmtp:' + pt + ' ' + Object.entries(Object.assign(o, want)).map(e => e.join('=')).join(';');
    return f ? sdp.replace(re, line) : sdp.replace(m[0], m[0] + '\r\n' + line);
  }

  class VoiceChatManager {
    constructor(opt) {
      this.opt = opt; this.mic = 'off'; this.spk = 'squad'; this.speaking = false;
      this.peers = new Map(); this.track = null; this.stream = null; this.busy = 0; this.on = false;
      this.ice = STUN; this.turn = false; this.iceAt = -1e9; this.hidden = false; this._sig = ''; this._err = null;
      this.ios = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
      this.timer = setInterval(() => this.tick(), 300);
      this._vis = () => { this.hidden = document.hidden; if (this.track) this.track.enabled = !this.hidden; if (this.hidden) this.setSpeaking(false); else this.unlock(); };
      this._tap = () => this.unlock();
      document.addEventListener('visibilitychange', this._vis);
      TAPS.forEach(e => document.addEventListener(e, this._tap, true));
    }
    static get supported() { return !!(root.RTCPeerConnection && navigator.mediaDevices && navigator.mediaDevices.getUserMedia); }

    // ---------- sala ----------
    attach(keep) { this.detach(keep); this.on = true; this.iceAt = -1e9; this.sendState(true); }
    // keep: troca de sala com a mesma equipe (lobby ⇄ partida). Só o modo Equipe continua ligado
    detach(keep) {
      for (const p of this.peers.values()) this.close(p);
      this.peers.clear(); this.on = false; this._sig = '';
      if (!(keep && this.mic === 'squad' && this.track)) { this.busy++; this.mic = 'off'; this.stopMic(); }
      this.changed();
    }
    // a minha conexão com a sala caiu e voltou: os outros já fecharam o lado deles, então refaz tudo
    resume() { if (!this.on) return; for (const p of this.peers.values()) { this.close(p); p.mic = 'off'; p.spk = 'off'; p.talk = false; p.fails = 0; p.next = 0; p.wait = null; } this.sendState(true); this.changed(); }
    destroy() { this.detach(); clearInterval(this.timer); document.removeEventListener('visibilitychange', this._vis); TAPS.forEach(e => document.removeEventListener(e, this._tap, true)); if (this.ctx) this.ctx.close().catch(() => {}); }

    // ---------- escolhas do jogador ----------
    async setMic(mode) {
      if (!MODES.includes(mode)) return false;
      const my = ++this.busy;
      if (mode === 'off') { this.mic = 'off'; this.stopMic(); this.sendState(); this.changed(); return true; }
      this.unlock();
      if (!this.track && !(await this.startMic(my))) { if (my === this.busy) { this.mic = 'off'; this.sendState(); this.changed(); } return false; }
      if (my !== this.busy) return false;
      this.mic = mode; this.sendState(); this.tick(); this.changed(); return true;
    }
    setSpeaker(mode) { if (!MODES.includes(mode)) return; this.spk = mode; this.unlock(); this.sendState(); this.tick(); this.changed(); }

    // ---------- microfone ----------
    async startMic(my) {
      if (!VoiceChatManager.supported) { this.fail('sem-suporte'); return false; }
      let s;
      try { s = await navigator.mediaDevices.getUserMedia(AUDIO); }
      catch (e) {
        if (e && (e.name === 'OverconstrainedError' || e.name === 'TypeError')) { try { s = await navigator.mediaDevices.getUserMedia({ audio: true }); } catch (e2) { e = e2; } }
        if (!s) { if (my === this.busy) this.fail(e && e.name === 'NotAllowedError' ? 'negado' : e && e.name === 'NotFoundError' ? 'sem-microfone' : 'ocupado'); return false; }
      }
      if (my !== this.busy || !this.on) { s.getTracks().forEach(t => t.stop()); return false; }  // mudou de ideia enquanto esperava
      this.stream = s; this.track = s.getAudioTracks()[0]; this.track.enabled = !document.hidden;
      this.track.onended = () => { if (this.stream === s) { this.setMic('off'); this.fail('caiu'); } };
      this.listen(s); return true;
    }
    stopMic() {
      if (this.vad) { clearInterval(this.vad.t); try { this.vad.src.disconnect(); } catch (e) {} this.vad = null; }
      for (const p of this.peers.values()) this.feed(p, null);
      if (this.stream) { const s = this.stream; this.stream = this.track = null; s.getTracks().forEach(t => t.stop()); }
      this.setSpeaking(false);
    }
    // percebe quando a pessoa está falando, já descontando o barulho de fundo
    listen(s) {
      const c = this.audio(); if (!c) return;
      try {
        const src = c.createMediaStreamSource(s), an = c.createAnalyser(); an.fftSize = 512; src.connect(an);
        const b = new Uint8Array(an.fftSize); let floor = .006, last = -1e9, up = 0;
        this.vad = { src, an, t: setInterval(() => {
          an.getByteTimeDomainData(b); let q = 0; for (let i = 0; i < b.length; i++) { const v = (b[i] - 128) / 128; q += v * v; }
          const r = Math.sqrt(q / b.length), loud = r > Math.max(.014, floor * 2.6), t = now();
          floor += (Math.min(r, .05) - floor) * (r < floor ? .3 : loud ? .004 : .03);
          up = loud ? up + 1 : 0; if (up >= 2) last = t;
          this.setSpeaking(!this.hidden && t - last < 450);
        }, 80) };
      } catch (e) {}
    }
    setSpeaking(v) { if (this.speaking === v) return; this.speaking = v; this.sendState(); this.changed(); }

    // ---------- mensagens ----------
    sendState(force) {
      if (!this.on) return; const sig = this.mic + this.spk + this.speaking; if (!force && sig === this._sig) return;
      if (this.opt.send({ type: 'voice-state', micMode: this.mic, speakerMode: this.spk, isSpeaking: this.speaking }) !== false) this._sig = sig; else this._sig = '';
    }
    peer(id) { let p = this.peers.get(id); if (!p) this.peers.set(id, p = { id, mic: 'off', spk: 'off', talk: false, pc: null, fails: 0, next: 0, idle: 0, sq: false, dist: 1e9, live: false, here: false, near: false }); return p; }
    handle(d) {
      if (!this.on || !d) return;
      if (d.type === 'voice-state') { const p = this.peer(String(d.playerId)); p.mic = MODES.includes(d.micMode) ? d.micMode : 'off'; p.spk = MODES.includes(d.speakerMode) ? d.speakerMode : 'off'; p.talk = d.isSpeaking === true; this.tick(); this.changed(); }
      else if (d.type === 'voice-peer-left') { const p = this.peers.get(String(d.playerId)); if (p) { this.close(p); this.peers.delete(p.id); this.changed(); } }
      else if (d.type === 'voice-ice-servers') { this.iceWait = 0; this.log('turn', null, { turn: !!(d.iceServers && d.iceServers.length) }); if (Array.isArray(d.iceServers) && d.iceServers.length) { this.ice = d.iceServers; this.turn = true; } }
      else if (d.type === 'voice-offer') this.onOffer(String(d.fromId), d.sdp).catch(() => {});
      else if (d.type === 'voice-answer') this.onAnswer(String(d.fromId), d.sdp).catch(() => {});
      else if (d.type === 'voice-ice') this.onIce(String(d.fromId), d.candidate);
    }

    // ---------- quem fala com quem ----------
    reach(mode, p) { return mode === 'squad' ? p.sq : mode === 'all' ? p.sq || (p.live && p.near) : false; }
    tx(p) { return p.here && !!this.track && this.reach(this.mic, p) && this.reach(p.spk, p); }
    rx(p) { return p.here && this.reach(p.mic, p) && this.reach(this.spk, p); }
    vol(p) { if (!this.rx(p)) return 0; if (p.sq) return 1; const k = Math.max(0, Math.min(1, (NEAR_OUT - p.dist) / (NEAR_OUT - FULL))); return k * k; }
    tick() {
      if (!this.on) return; const t = now(), L = this.opt.peers(), seen = new Set();
      for (const q of L) { const p = this.peer(q.id); seen.add(q.id); p.here = true; p.sq = !!q.squad; p.dist = q.dist; p.live = !!q.live; p.close_ = q.dist < (p.near ? NEAR_OUT : NEAR_IN); }
      const near = [...this.peers.values()].filter(p => { if (!seen.has(p.id)) { p.here = false; p.close_ = false; } return p.close_ && !p.sq; }).sort((a, b) => a.dist - b.dist);
      this.peers.forEach(p => { p.near = false; }); near.forEach((p, i) => { p.near = i < MAX_NEAR; });
      const me = this.opt.me(), any = [...this.peers.values()].some(p => this.tx(p) || this.rx(p));
      if (any && t - this.iceAt > 45 * 60e3) { this.iceAt = t; this.opt.send({ type: 'voice-ice-servers' }); this.iceWait = t + 2500; }
      let sig = '';
      for (const p of this.peers.values()) {
        const want = this.tx(p) || this.rx(p);
        if (p.wait) { if (t > p.wait.until) { this.log('offer-vencida', p); p.wait = null; } else if (want && p.here) { const w = p.wait; p.wait = null; this.onOffer(p.id, w.sdp, w.q).catch(() => {}); } }
        if (want) p.idle = 0; else if (p.pc && !p.idle) p.idle = t;
        if (p.pc && (!p.here || (p.idle && t - p.idle > IDLE))) { this.close(p); p.fails = 0; p.next = 0; }
        if (p.pc) {
          if (p.pc.connectionState === 'connected') { p.fails = 0; p.bad = 0; }
          else if (p.pc.connectionState === 'failed' || t - p.born > CONNECT && !p.up) this.retry(p);
          else if (p.pc.connectionState === 'disconnected') { if (!p.bad) p.bad = t; else if (t - p.bad > 5000) this.retry(p); }
        }
        // só o de id menor liga: assim os dois nunca ligam ao mesmo tempo
        if (want && !p.pc && me && me < p.id && t > p.next && t > (this.iceWait || 0)) this.call(p).catch(() => this.retry(p));
        if (p.pc) { this.feed(p, this.tx(p) ? this.track : null); this.setVol(p, this.vol(p)); }
        if (p.talk && this.rx(p)) sig += p.id;
      }
      if (sig !== this._talk) { this._talk = sig; this.changed(); }
    }
    talking() { return [...this.peers.values()].filter(p => p.talk && this.rx(p)).map(p => p.id); }

    // ---------- ligação direta ----------
    make(p) {
      this.close(p);
      // com o retransmissor ligado, desconhecido nunca vê o endereço de internet do outro
      const pc = new RTCPeerConnection({ iceServers: this.ice, bundlePolicy: 'max-bundle', iceTransportPolicy: this.turn && !p.sq ? 'relay' : 'all' });
      p.pc = pc; p.q = []; p.born = now(); p.up = false; p.bad = 0; p.idle = 0; p.sent = undefined; p.snd = null; p.rd = false;
      pc.onicecandidate = e => { if (p.pc === pc && e.candidate && e.candidate.candidate) this.opt.send({ type: 'voice-ice', targetId: p.id, candidate: e.candidate.toJSON() }); };
      pc.ontrack = e => { if (p.pc === pc) this.play(p, e.track); };
      pc.onconnectionstatechange = () => { if (p.pc === pc) this.log('estado', p); if (p.pc === pc && pc.connectionState === 'connected') { p.up = true; this.limit(p); this.changed(); } };
      return pc;
    }
    async call(p) {
      const pc = this.make(p), tr = pc.addTransceiver('audio', { direction: 'sendrecv' }); p.snd = tr.sender; this.feed(p, this.tx(p) ? this.track : null);
      const o = await pc.createOffer(); if (p.pc !== pc) return;
      await pc.setLocalDescription(o); if (p.pc !== pc) return;
      this.opt.send({ type: 'voice-offer', targetId: p.id, sdp: lowBand(o.sdp) });
    }
    async onOffer(id, sdp, early) {
      if (!early) this.tick(); const me = this.opt.me();
      if (typeof sdp !== 'string' || !(id < me)) return;
      const p = this.peer(id);
      // só atende quem as minhas escolhas deixam. Se ele ainda não apareceu aqui ou está na beira do alcance, guarda e tenta de novo no tick
      if (!(this.tx(p) || this.rx(p))) { this.close(p); p.wait = { sdp, q: [], until: now() + HOLD }; this.log('offer-guardada', p); return; }
      p.wait = null; const pc = this.make(p); if (early) p.q = early;
      try {
        await pc.setRemoteDescription({ type: 'offer', sdp }); if (p.pc !== pc) return;
        const tr = pc.getTransceivers()[0]; if (!tr) throw 0; tr.direction = 'sendrecv'; p.snd = tr.sender; this.feed(p, this.tx(p) ? this.track : null);
        p.rd = true; this.flush(p);
        const a = await pc.createAnswer(); if (p.pc !== pc) return;
        await pc.setLocalDescription(a); if (p.pc !== pc) return;
        this.opt.send({ type: 'voice-answer', targetId: id, sdp: lowBand(a.sdp) });
      } catch (e) { if (p.pc === pc) this.close(p); }
    }
    async onAnswer(id, sdp) {
      const p = this.peers.get(id), pc = p && p.pc; if (!pc || typeof sdp !== 'string' || pc.signalingState !== 'have-local-offer') return;
      try { await pc.setRemoteDescription({ type: 'answer', sdp }); if (p.pc === pc) { p.rd = true; this.flush(p); } } catch (e) { if (p.pc === pc) this.retry(p); }
    }
    onIce(id, c) { const p = this.peers.get(id); if (!p || !c || typeof c !== 'object') return; if (p.wait) { if (p.wait.q.length < 40) p.wait.q.push(c); return; } if (!p.pc) return; if (p.rd) p.pc.addIceCandidate(c).catch(() => {}); else if (p.q.length < 40) p.q.push(c); }
    flush(p) { for (const c of p.q.splice(0)) p.pc.addIceCandidate(c).catch(() => {}); }
    feed(p, track) { if (!p.snd || p.sent === track) return; p.sent = track; const s = p.snd; s.replaceTrack(track).catch(() => { if (p.snd === s) p.sent = undefined; }); }
    limit(p) { try { const q = p.snd.getParameters(); if (q.encodings && q.encodings[0]) { q.encodings[0].maxBitrate = BITRATE + 4000; p.snd.setParameters(q).catch(() => {}); } } catch (e) {} }
    retry(p) { this.log('tenta-de-novo', p); this.close(p); p.fails++; p.next = now() + Math.min(30000, 1500 * Math.pow(2, p.fails - 1)); }
    close(p) {
      const pc = p.pc; p.pc = null; p.snd = null; p.sent = undefined; p.up = false;
      if (pc) { pc.onicecandidate = pc.ontrack = pc.onconnectionstatechange = null; try { pc.close(); } catch (e) {} }
      if (p.gain) { try { p.src.disconnect(); p.gain.disconnect(); } catch (e) {} p.gain = p.src = null; }
      if (p.el) { p.el.pause(); p.el.srcObject = null; p.el = null; }
    }

    // ---------- som ----------
    audio() { if (!this.ctx) { try { this.ctx = new (root.AudioContext || root.webkitAudioContext)(); } catch (e) { return null; } } if (this.ctx.state !== 'running') this.ctx.resume().catch(() => {}); return this.ctx; }
    unlock() { if (this.ios && this.on && !this.ctx && this.spk !== 'off') this.audio(); if (this.ctx && this.ctx.state !== 'running') this.ctx.resume().catch(() => {}); for (const p of this.peers.values()) if (p.el && p.el.paused) p.el.play().catch(() => {}); }
    play(p, track) {
      const s = new MediaStream([track]), el = new Audio(); el.autoplay = true; el.playsInline = true; el.srcObject = s; el.volume = 0; p.el = el;
      // no iPhone o volume do elemento é fixo: lá quem controla é o AudioContext
      if (this.ios) { const c = this.audio(); if (c) { el.muted = true; p.src = c.createMediaStreamSource(s); p.gain = c.createGain(); p.gain.gain.value = 0; p.src.connect(p.gain); p.gain.connect(c.destination); } }
      el.play().catch(() => {}); this.setVol(p, this.vol(p));
    }
    setVol(p, v) { p.v = v; if (p.gain) p.gain.gain.setTargetAtTime(v, this.ctx.currentTime, .08); else if (p.el && Math.abs(p.el.volume - v) > .01) p.el.volume = v; }

    // [VOICE_DEBUG] temporário: só escreve com ?debug=1 no endereço
    log(ev, p, x) { if (!this.opt.log) return; const pc = p && p.pc; this.opt.log(Object.assign({ ev, playerId: this.opt.me(), targetId: p ? p.id : null, connectionState: pc ? pc.connectionState : '-', iceState: pc ? pc.iceConnectionState : '-', audioTrackEnabled: this.track ? this.track.enabled : null, audioCtxState: this.ctx ? this.ctx.state : '-', mic: this.mic, spk: this.spk }, x)); }
    changed() { if (this.opt.onChange) this.opt.onChange(this); }
    fail(k) { if (this.opt.onError) this.opt.onError(k); }
  }
  VoiceChatManager.lowBand = lowBand;
  root.VoiceChatManager = VoiceChatManager;
})(window);
