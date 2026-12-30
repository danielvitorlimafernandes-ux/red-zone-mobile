// Servidor online do RED ZONE MOBILE.
// Cada sala (fila da Ranqueada, partida, X1) é um "Durable Object": ele guarda quem está conectado
// e repassa o estado de cada jogador (posição, tiros, acertos) para os outros da mesma sala.
// Mensagens do jogo novo (v2):
//   {t:"p",p}  perfil (nome, skin, equipe): só quando muda      "s…" posição, em ritmo fixo      "e…" acertos, paredes, granadas, mortes
//   {type:"voice-…"} chat de voz: o servidor só apresenta os jogadores, o som não passa por aqui (ver voice())
//   "ping"     respondido com "pong" pelo próprio Cloudflare, sem acordar a sala
// O jogo antigo (só {t:"p"}) continua sendo atendido.
import { DurableObject } from "cloudflare:workers";

const MAX_MSG = 16000;      // tamanho máximo de uma mensagem
const MAX_PLAYERS = 60;     // jogadores por sala
const RZ_DEBUG = true;       // temporário: registros [VOICE_DEBUG] e [SPEC_DEBUG] no painel da Cloudflare (troque para false depois)
const GRACE_MATCH = 32000;  // dentro da partida: o jogo tenta reconectar por 30 s, então o lugar tem que durar mais que isso
const GRACE = 12000;        // quem perde a conexão tem esse tempo para voltar para o mesmo lugar
const MAX_RATE = 90;        // mensagens por segundo de cada jogador
const MAX_VOICE = 120;      // idem, só do chat de voz (contadas à parte: não atrapalham o jogo)
const VMODES = ["off", "squad", "all"];

export class GameRoom extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.state = new Map(); // id -> perfil grande demais para o anexo da conexão
    this.last = new Map();  // id -> última posição
    this.rate = new Map();
    this.iceT = new Map();  // id -> quando pediu a lista de servidores de voz
    this.off = {};          // id -> { p, until }: caiu e pode voltar
    try { ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong")); } catch (e) {}
    ctx.blockConcurrencyWhile(async () => { this.off = (await ctx.storage.get("off")) || {}; });
  }

  att(ws) { try { return ws.deserializeAttachment() || {}; } catch (e) { return {}; } }

  dbg(tag, o) { if (RZ_DEBUG) console.log("[" + tag + "] " + JSON.stringify({ roomId: this.ctx.id.name || this.room || "?", ...o, conectados: this.ctx.getWebSockets().length })); }
  others(ws, out) {
    for (const o of this.ctx.getWebSockets()) if (o !== ws) { try { o.send(out); } catch (e) {} }
  }

  async fetch(request) {
    // o jogo manda uma chave aleatória; o id público é um resumo dela, então só o dono consegue voltar para o mesmo lugar
    const k = new URL(request.url).searchParams.get("k") || ""; this.room = decodeURIComponent(new URL(request.url).pathname.slice(4));
    let id = crypto.randomUUID().replace(/-/g, "").slice(0, 10), v2 = false;
    if (/^[a-z0-9]{16,64}$/i.test(k)) {
      const h = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode("rz" + k)));
      id = [...h.slice(0, 5)].map(x => x.toString(16).padStart(2, "0")).join(""); v2 = true;
    }
    let back = !!this.off[id], old = null;
    const live = this.ctx.getWebSockets();
    for (const ws of live) if (this.att(ws).id === id) { old = ws; back = true; }
    if (!old && live.length >= MAX_PLAYERS) return new Response("Sala cheia", { status: 503 });
    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    this.ctx.acceptWebSocket(server);
    const prev = (this.off[id] && this.off[id].p) || (old && (this.state.get(id) || this.att(old).p)) || null;
    server.serializeAttachment(prev && JSON.stringify(prev).length < 1500 ? { id, v2, p: prev } : { id, v2 });
    if (old) { try { old.serializeAttachment({}); old.close(4000, "outra conexão"); } catch (e) {} }
    if (this.off[id]) { delete this.off[id]; await this.ctx.storage.put("off", this.off); }
    const peers = [];
    for (const ws of this.ctx.getWebSockets()) {
      if (ws === server) continue;
      const a = this.att(ws);
      if (a.id && a.id !== id) peers.push({ id: a.id, p: this.state.get(a.id) || a.p || {}, s: this.last.get(a.id) });
    }
    for (const x in this.off) peers.push({ id: x, p: this.off[x].p || {}, off: 1 });
    server.send(JSON.stringify({ t: "hi", v: 2, id, peers, now: Date.now() }));
    if (back) this.others(server, JSON.stringify({ t: "on", id }));
    if (old) this.others(server, JSON.stringify({ type: "voice-peer-left", playerId: id }));   // trocou de conexão: os outros refazem a voz com ele na hora
    for (const ws of this.ctx.getWebSockets()) {   // quem já está com o chat de voz
      const a = this.att(ws); if (ws !== server && a.id && a.vc) server.send(this.vstate(a));
    }
    return new Response(null, { status: 101, webSocket: client });
  }

  webSocketMessage(ws, msg) {
    if (typeof msg !== "string" || msg.length > MAX_MSG) return;
    const a = this.att(ws);
    if (!a.id) return;
    const sec = Math.floor(Date.now() / 1000), r = this.rate.get(a.id);
    const vz = msg.startsWith('{"type":"voice-');
    if (!r || r.s !== sec) this.rate.set(a.id, { s: sec, n: vz ? 0 : 1, v: vz ? 1 : 0 });
    else if (vz ? ++r.v > MAX_VOICE : ++r.n > MAX_RATE) return;
    if (vz) { let q; try { q = JSON.parse(msg); } catch (e) { return; } return this.voice(ws, a, q); }
    const c = msg[0];
    if (c === "s" || c === "e") {       // repasse direto, sem abrir a mensagem
      if (c === "s") { if (msg.length > 240) return; this.last.set(a.id, msg); }
      this.others(ws, c + a.id + msg.slice(1));
      return;
    }
    let d;
    try { d = JSON.parse(msg); } catch (e) { return; }
    if (!d || d.t !== "p" || typeof d.p !== "object") return;
    if (a.v2) {                          // perfil junto da conexão: não se perde quando a sala "dorme"
      const small = JSON.stringify(d.p).length < 1500;
      if (small) { ws.serializeAttachment({ id: a.id, v2: true, p: d.p, vc: a.vc }); this.state.delete(a.id); }
      else this.state.set(a.id, d.p);
    } else this.state.set(a.id, d.p);
    this.others(ws, JSON.stringify({ t: "p", id: a.id, p: d.p }));
  }

  // ---------- chat de voz: só sinalização (WebRTC) ----------
  // vc = [microfone, alto-falante, falando]. A sala é este objeto; o esquadrão é a equipe do perfil (tm).
  squad(a) { const p = this.state.get(a.id) || a.p || {}; return typeof p.tm === "string" && p.tm ? p.tm.slice(0, 12) : null; }
  vstate(a) { return JSON.stringify({ type: "voice-state", playerId: a.id, squadId: this.squad(a), micMode: a.vc[0], speakerMode: a.vc[1], isSpeaking: a.vc[2] }); }
  // os dois precisam ter escolhido se falar: um fala para o outro e o outro aceita ouvir
  vpair(a, b) {
    if (!a.vc || !b.vc) return false;
    const s = this.squad(a), same = !!s && s === this.squad(b), ok = m => m === "all" || (m === "squad" && same);
    return (ok(a.vc[0]) && ok(b.vc[1])) || (ok(b.vc[0]) && ok(a.vc[1]));
  }
  async voice(ws, a, d) {
    if (d.type === "voice-state") {
      const vc = [VMODES.includes(d.micMode) ? d.micMode : "off", VMODES.includes(d.speakerMode) ? d.speakerMode : "off", d.isSpeaking === true && d.micMode !== "off"];
      a.vc = vc; ws.serializeAttachment(a); this.others(ws, this.vstate(a)); return;
    }
    if (d.type === "voice-ice-servers") {          // retransmissor para redes que não deixam a ligação direta (opcional)
      if (!a.vc || Date.now() - (this.iceT.get(a.id) || 0) < 600e3) return;
      this.iceT.set(a.id, Date.now());
      const l = await turnServers(this.env); this.dbg("VOICE_DEBUG", { ev: "turn", playerId: a.id, turn: !!l });
      try { ws.send(JSON.stringify({ type: "voice-ice-servers", iceServers: l || [] })); } catch (e) {}   // responde sempre: sem TURN o jogo não fica esperando
      return;
    }
    const id = String(d.targetId || "");
    if (!id || id === a.id) return;
    const to = this.ctx.getWebSockets().find(o => o !== ws && this.att(o).id === id);
    const no = !to ? "alvo-fora-da-sala" : !this.vpair(a, this.att(to)) ? "canais-diferentes" : "";
    if (d.type !== "voice-ice" || no) this.dbg("VOICE_DEBUG", { ev: no ? "descartada" : "entregue", tipo: d.type, motivo: no || undefined, playerId: a.id, targetId: id });
    if (no) return;
    let m = null;
    if (d.type === "voice-offer" && typeof d.sdp === "string" && d.sdp.length < 12000) m = { type: d.type, fromId: a.id, fromSquadId: this.squad(a), sdp: d.sdp };
    else if (d.type === "voice-answer" && typeof d.sdp === "string" && d.sdp.length < 12000) m = { type: d.type, fromId: a.id, sdp: d.sdp };
    else if (d.type === "voice-ice" && d.candidate && typeof d.candidate === "object" && JSON.stringify(d.candidate).length < 1200) m = { type: d.type, fromId: a.id, candidate: d.candidate };
    if (m) { try { to.send(JSON.stringify(m)); } catch (e) {} }
  }

  async webSocketClose(ws, code) {
    const a = this.att(ws);
    try { ws.close(1000, "tchau"); } catch (e) {}
    if (!a.id) return;                   // conexão antiga, já trocada por outra
    try { ws.serializeAttachment({}); } catch (e) {}
    if (a.vc) this.others(ws, JSON.stringify({ type: "voice-peer-left", playerId: a.id }));
    this.rate.delete(a.id); this.iceT.delete(a.id);
    const p = this.state.get(a.id) || a.p || {};
    if (a.v2 && code !== 1000) {         // caiu sem avisar: guarda o lugar por alguns segundos
      this.off[a.id] = { p, until: Date.now() + (p.ig ? GRACE_MATCH : GRACE) };
      this.dbg("SPEC_DEBUG", { ev: "caiu", playerId: a.id, code });
      this.others(ws, JSON.stringify({ t: "off", id: a.id }));
      await this.ctx.storage.put("off", this.off);
      await this.ctx.storage.setAlarm(this.nextOff() + 200);
      return;
    }
    this.gone(ws, a.id);
  }

  gone(ws, id) {
    this.state.delete(id); this.last.delete(id);
    this.others(ws, JSON.stringify({ t: "bye", id }));
  }

  nextOff() { return Math.min(...Object.values(this.off).map(o => o.until)); }

  async alarm() {
    const t = Date.now();
    for (const id in this.off) {
      if (this.off[id].until <= t) { delete this.off[id]; this.gone(null, id); }
    }
    const next = this.nextOff();
    if (next < Infinity) { await this.ctx.storage.put("off", this.off); await this.ctx.storage.setAlarm(next + 200); }
    else await this.ctx.storage.delete("off");
  }

  webSocketError(ws) { return this.webSocketClose(ws, 1011); }
}

// Retransmissor de voz da Cloudflare (Realtime TURN). Só funciona se as variáveis TURN_KEY_ID e TURN_KEY_API_TOKEN existirem no painel.
async function turnServers(env) {
  if (!env || !env.TURN_KEY_ID || !env.TURN_KEY_API_TOKEN) return null;
  try {
    const r = await fetch("https://rtc.live.cloudflare.com/v1/turn/keys/" + env.TURN_KEY_ID + "/credentials/generate-ice-servers", { method: "POST", headers: { authorization: "Bearer " + env.TURN_KEY_API_TOKEN, "content-type": "application/json" }, body: JSON.stringify({ ttl: 7200 }) });
    if (!r.ok) return null;
    const l = (await r.json()).iceServers;
    return Array.isArray(l) && l.length ? l : null;
  } catch (e) { return null; }
}

// ---------- contas (login com Google) e nível da conta ----------
// Uma única "gaveta" guarda todas as contas: u:<id do Google> -> conta, s:<sessão> -> de quem é a sessão.
const json = (o, st = 200) => new Response(JSON.stringify(o), { status: st, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });
const SESSION_DAYS = 120;
const LV_XP_MAX = 2000000;
function cleanSave(s) {
  const o = {};
  if (s && typeof s === "object") {
    if (typeof s.nick === "string") { const v = s.nick.trim().replace(/\s+/g, " ").slice(0, 14); if (v.length >= 3) o.nick = v; }
    if (typeof s.uid === "string" && /^\d{9}$/.test(s.uid)) o.uid = s.uid;
    if (Number.isFinite(s.xp)) o.xp = Math.max(0, Math.min(LV_XP_MAX, Math.floor(s.xp)));
    if (s.rank && typeof s.rank === "object") o.rank = { lvl: s.rank.lvl | 0, pts: s.rank.pts | 0, best: s.rank.best | 0 };
    // RED ZONE RANK (patentes novas): 18 níveis, pontos dentro do nível
    if (s.rank2 && typeof s.rank2 === "object") {
      const lv = Math.max(0, Math.min(17, s.rank2.lvl | 0));
      o.rank2 = { lvl: lv, pts: Math.max(0, Math.min(1000000, s.rank2.pts | 0)), best: Math.max(lv, Math.min(17, s.rank2.best | 0)) };
    }
    if (typeof s.skin === "string") o.skin = s.skin.slice(0, 24);
    if (typeof s.char === "string") o.char = s.char.slice(0, 24);
  }
  return o;
}
// ---------- AMIGOS E GRUPO (sem código de sala) ----------
// Uma "gaveta" só dela (nome "social") guarda: a:<ID> -> amigos e pedidos do jogador, p:<grupo> -> quem está no grupo,
// si -> convites abertos, so -> quem caiu e ainda pode voltar para o grupo. A presença vem da própria conexão (WebSocket).
// Mensagens que chegam: hello, heartbeat, listFriends, addFriend, respondFriend, removeFriend, sendInvite, respondInvite,
//                       leaveParty, setPartySize, startPartyMatchmaking, cancelMatchmaking
const INVITE_MS = 20000, PARTY_GRACE = 45000, DEAD_MS = 80000, MAX_FRIENDS = 60, MAX_REQ = 30;
const sNick = v => String(v || "").replace(/[^\p{L}\p{N} _.-]/gu, "").trim().slice(0, 14) || "Jogador";
const isUid = v => typeof v === "string" && /^\d{9}$/.test(v);
const hex = async t => [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(t)))].map(x => x.toString(16).padStart(2, "0")).join("");
class Social {
  constructor(ctx, env) {
    this.ctx = ctx; this.env = env; this.st = ctx.storage; this.rate = new Map(); this.map = null;
    try { ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong")); } catch (e) {}
  }
  att(ws) { try { return ws.deserializeAttachment() || {}; } catch (e) { return {}; } }
  // ID -> conexão. Refeito quando o servidor "acorda"
  socks() {
    if (!this.map) { this.map = new Map(); for (const ws of this.ctx.getWebSockets()) { const a = this.att(ws); if (a.u) this.map.set(a.u, ws); } }
    return this.map;
  }
  send(ws, o) { try { ws.send(JSON.stringify(o)); return true; } catch (e) { return false; } }
  to(u, o) { const ws = this.socks().get(u); return ws ? this.send(ws, o) : false; }
  status(u) {
    const ws = this.socks().get(u); if (!ws) return "OFFLINE";
    const a = this.att(ws); let t = a.t || 0;
    try { const p = this.ctx.getWebSocketAutoResponseTimestamp(ws); if (p) t = Math.max(t, +p); } catch (e) {}
    return Date.now() - t > DEAD_MS ? "OFFLINE" : a.s || "IN_LOBBY";
  }
  async acc(u) { return isUid(u) ? (await this.st.get("a:" + u)) || null : null; }
  save(u, r) { return this.st.put("a:" + u, r); }
  accept(request) {
    const pair = new WebSocketPair(), [client, server] = Object.values(pair);
    this.ctx.acceptWebSocket(server); server.serializeAttachment({});
    return new Response(null, { status: 101, webSocket: client });
  }
  async friends(r) {
    const out = [];
    for (const u of r.f) { const x = await this.acc(u); if (x) out.push({ u, n: x.n, s: this.status(u), lv: x.lv | 0, rk: x.rk | 0, g: !!x.p }); }
    return out;
  }
  async requests(r) { const out = []; for (const u of r.r) { const x = await this.acc(u); if (x) out.push({ u, n: x.n, lv: x.lv | 0 }); } return out; }
  async sendFriends(u) { const r = await this.acc(u); if (r) this.to(u, { t: "friends", f: await this.friends(r), r: await this.requests(r) }); }
  async tellFriends(u, r) { const o = { t: "presence", u, n: r.n, s: this.status(u), lv: r.lv | 0, rk: r.rk | 0, g: !!r.p }; for (const f of r.f) this.to(f, o); }

  // ---- grupo ----
  async partyInfo(p) {
    const m = [];
    for (const u of p.m) { const x = await this.acc(u); m.push({ u, n: x ? x.n : "Jogador", s: this.status(u), lv: x ? x.lv | 0 : 0, rk: x ? x.rk | 0 : 0, lk: x ? x.lk : null }); }
    return { t: "party", id: p.id, ld: p.ld, sz: p.sz, q: p.q || 0, m };
  }
  async sendParty(p) { const o = await this.partyInfo(p); for (const u of p.m) this.to(u, o); }
  async party(r) { return r && r.p ? (await this.st.get("p:" + r.p)) || null : null; }
  async leave(u) {
    const r = await this.acc(u); if (!r || !r.p) return;
    const p = await this.party(r); r.p = null; await this.save(u, r); this.to(u, { t: "party", id: null }); await this.tellFriends(u, r);
    if (!p) return;
    p.m = p.m.filter(x => x !== u); p.q = 0;
    if (p.ld === u) p.ld = p.m[0] || null;
    const inv = await this.invites();
    if (p.m.length < 2 && !inv.some(i => i.p === p.id && i.exp > Date.now())) return this.dissolve(p);
    await this.st.put("p:" + p.id, p); await this.sendParty(p);
  }
  async dissolve(p) {
    await this.st.delete("p:" + p.id);
    for (const u of p.m) { const r = await this.acc(u); if (r && r.p === p.id) { r.p = null; await this.save(u, r); this.to(u, { t: "party", id: null }); await this.tellFriends(u, r); } }
  }

  // ---- convites: valem 20 s ----
  async invites() { return (await this.st.get("si")) || []; }
  async away() { return (await this.st.get("so")) || {}; }
  async plan() {
    const t = [...(await this.invites()).map(i => i.exp), ...Object.values(await this.away())];
    if (t.length) await this.st.setAlarm(Math.max(Date.now() + 50, Math.min(...t) + 100)); else await this.st.deleteAlarm();
  }
  async alarm() {
    const now = Date.now(), all = await this.invites(), old = all.filter(i => i.exp <= now), off = await this.away(), gone = [];
    if (old.length) {
      await this.st.put("si", all.filter(i => i.exp > now));
      for (const i of old) { this.to(i.to, { t: "inviteExpired", id: i.id }); this.to(i.from, { t: "inviteAnswer", u: i.to, n: i.tn, a: "expired" }); await this.tidy(i.p); }
    }
    for (const u in off) if (off[u] <= now) { delete off[u]; if (!this.socks().has(u)) gone.push(u); }
    await this.st.put("so", off);
    for (const u of gone) await this.leave(u);
    await this.plan();
  }
  // grupo de uma pessoa só e sem convite aberto não precisa existir
  async tidy(pid) {
    const p = await this.st.get("p:" + pid); if (!p || p.m.length > 1) return;
    if (!(await this.invites()).some(i => i.p === pid)) await this.dissolve(p);
  }

  async hello(ws, d) {
    if (typeof d.key !== "string" || !/^[a-z0-9]{32,64}$/i.test(d.key)) return this.send(ws, { t: "error", c: "key" });
    const h = await hex("rzs" + d.key), now = Date.now(); let sub = null;
    if (typeof d.tok === "string" && d.tok.length > 20 && d.tok.length < 200) {
      try { const q = await this.env.ACCOUNTS.get(this.env.ACCOUNTS.idFromName("contas")).fetch(new Request("https://contas/who", { headers: { authorization: "Bearer " + d.tok } })); if (q.ok) sub = (await q.json()).id || null; } catch (e) {}
    }
    let u = isUid(d.uid) ? d.uid : null, r = u && await this.acc(u);
    if (r && !r.k.includes(h)) {
      // mesmo ID em outro aparelho: só entra se for a mesma conta Google. Senão o jogador recebe um ID novo
      if (sub && r.s === sub) { r.k.push(h); if (r.k.length > 6) r.k.shift(); } else { r = null; u = null; }
    }
    if (!u) do { u = String(100000000 + Math.floor(Math.random() * 899999999)); } while (await this.acc(u));
    if (!r) r = { k: [h], f: [], r: [], c: now, p: null };
    if (sub && !r.s) r.s = sub;
    this.look(r, d); await this.save(u, r);
    const old = this.socks().get(u);
    if (old && old !== ws) { try { old.serializeAttachment({}); old.close(4000, "aberto em outro lugar"); } catch (e) {} }
    ws.serializeAttachment({ u, s: d.s === "IN_MATCH" ? "IN_MATCH" : "IN_LOBBY", t: now }); this.socks().set(u, ws);
    const off = await this.away(); if (off[u]) { delete off[u]; await this.st.put("so", off); }
    let p = await this.party(r); if (r.p && (!p || !p.m.includes(u))) { r.p = null; p = null; await this.save(u, r); }
    this.send(ws, { t: "welcome", uid: u, now, f: await this.friends(r), r: await this.requests(r) });
    if (p) await this.sendParty(p); else this.send(ws, { t: "party", id: null });
    for (const i of await this.invites()) if (i.to === u && i.exp > now) this.send(ws, this.invMsg(i));
    await this.tellFriends(u, r);
  }
  look(r, d) {
    if (d.n !== undefined) r.n = sNick(d.n);
    if (Number.isFinite(d.lv)) r.lv = Math.max(0, Math.min(999, d.lv | 0));
    if (Number.isFinite(d.rk)) r.rk = Math.max(0, Math.min(17, d.rk | 0));
    if (d.lk && typeof d.lk === "object" && JSON.stringify(d.lk).length < 900) r.lk = d.lk;
    if (!r.n) r.n = "Jogador";
  }
  invMsg(i) { return { t: "invite", id: i.id, u: i.from, n: i.n, lv: i.lv, rk: i.rk, sz: i.sz, ms: Math.max(0, i.exp - Date.now()) }; }

  async message(ws, msg) {
    if (typeof msg !== "string" || msg.length > 4000) return;
    let d; try { d = JSON.parse(msg); } catch (e) { return; }
    if (!d || typeof d !== "object") return;
    const a = this.att(ws), now = Date.now(), q = this.rate.get(ws) || { t: now, n: 0 };
    if (now - q.t > 5000) { q.t = now; q.n = 0; } this.rate.set(ws, q);
    if (++q.n > 25) return;
    if (d.t === "hello") return a.u ? null : this.hello(ws, d);
    if (!a.u) return;
    const u = a.u, r = await this.acc(u), err = (c, x) => this.send(ws, Object.assign({ t: "error", c, op: d.t }, x)); if (!r) return;
    switch (d.t) {
      case "heartbeat": {
        const s = d.s === "IN_MATCH" ? "IN_MATCH" : "IN_LOBBY", was = a.s, b = JSON.stringify([r.n, r.lv, r.rk, r.lk]);
        ws.serializeAttachment({ u, s, t: now }); this.look(r, d);
        const mud = b !== JSON.stringify([r.n, r.lv, r.rk, r.lk]); if (mud) await this.save(u, r);
        if (mud || s !== was) {
          await this.tellFriends(u, r); const p = await this.party(r);
          if (p) { if (p.q && p.ld === u && s === "IN_LOBBY" && was === "IN_MATCH") { p.q = 0; await this.st.put("p:" + p.id, p); } await this.sendParty(p); }   // líder voltou ao lobby: grupo liberado
        }
        return;
      }
      case "listFriends": return this.sendFriends(u);
      case "addFriend": {
        const id = String(d.id || "").replace(/\D/g, ""), o = await this.acc(id);
        if (id === u) return err("eu"); if (!o) return err("naoExiste"); if (r.f.includes(id)) return err("jaAmigo", { n: o.n });
        if (r.f.length >= MAX_FRIENDS || o.f.length >= MAX_FRIENDS) return err("cheio");
        if (r.r.includes(id)) return this.befriend(u, r, id, o);          // ele já tinha pedido: vira amigo na hora
        if (!o.r.includes(u)) { if (o.r.length >= MAX_REQ) o.r.shift(); o.r.push(u); await this.save(id, o); await this.sendFriends(id); this.to(id, { t: "friendRequest", u, n: r.n }); }
        return this.send(ws, { t: "requestSent", u: id, n: o.n });
      }
      case "respondFriend": {
        const id = String(d.id || ""), o = await this.acc(id); if (!r.r.includes(id)) return;
        if (d.ok && o) return this.befriend(u, r, id, o);
        r.r = r.r.filter(x => x !== id); await this.save(u, r); return this.sendFriends(u);
      }
      case "removeFriend": {
        const id = String(d.id || ""), o = await this.acc(id); r.f = r.f.filter(x => x !== id); await this.save(u, r);
        if (o) { o.f = o.f.filter(x => x !== u); await this.save(id, o); await this.sendFriends(id); }
        return this.sendFriends(u);
      }
      case "sendInvite": {
        const id = String(d.to || ""), o = await this.acc(id); if (!o || !r.f.includes(id)) return err("naoAmigo");
        const s = this.status(id); if (s !== "IN_LOBBY") return err(s === "IN_MATCH" ? "emPartida" : "offline", { n: o.n });
        let p = await this.party(r), all = (await this.invites()).filter(i => i.exp > now);
        if (p && p.m.includes(id)) return err("jaNoGrupo", { n: o.n });
        if (p && p.m.length >= p.sz) return err("grupoCheio");
        if (p && p.q) return err("procurando");
        if (all.some(i => i.to === id && i.from === u)) return err("jaConvidado", { n: o.n });
        if (all.filter(i => i.to === id).length >= 3) return err("ocupado", { n: o.n });
        if (!p) { p = { id: crypto.randomUUID().slice(0, 13), ld: u, sz: d.sz === 4 ? 4 : 2, m: [u], q: 0 }; await this.st.put("p:" + p.id, p); r.p = p.id; await this.save(u, r); await this.sendParty(p); }
        const i = { id: crypto.randomUUID().slice(0, 13), p: p.id, from: u, n: r.n, lv: r.lv | 0, rk: r.rk | 0, to: id, tn: o.n, sz: p.sz, exp: now + INVITE_MS };
        all.push(i); await this.st.put("si", all); await this.plan();
        this.to(id, this.invMsg(i)); return this.send(ws, { t: "inviteSent", u: id, n: o.n, ms: INVITE_MS });
      }
      case "respondInvite": {
        const all = await this.invites(), i = all.find(x => x.id === d.id && x.to === u); if (!i) return err("expirou");
        await this.st.put("si", all.filter(x => x !== i)); await this.plan();
        const tell = k => this.to(i.from, { t: "inviteAnswer", u, n: r.n, a: k });
        if (i.exp <= now) { tell("expired"); await this.tidy(i.p); return err("expirou"); }
        if (!d.ok) { tell("declined"); return this.tidy(i.p); }
        let p = await this.st.get("p:" + i.p); if (!p) return err("grupoAcabou");
        if (p.m.includes(u)) return this.sendParty(p);
        if (p.m.length >= p.sz) { tell("full"); return err("grupoCheio"); }
        if (p.q) return err("procurando");
        if (r.p) await this.leave(u);                                      // sai do grupo antigo antes de entrar no novo
        const me = await this.acc(u); me.p = p.id; await this.save(u, me);
        p = await this.st.get("p:" + i.p) || p; p.m.push(u); await this.st.put("p:" + p.id, p);
        tell("accepted"); await this.sendParty(p); return this.tellFriends(u, me);
      }
      case "leaveParty": return this.leave(u);
      case "setPartySize": {
        const p = await this.party(r), sz = d.sz === 4 ? 4 : 2; if (!p || p.ld !== u) return; if (p.m.length > sz) return err("genteDemais");
        p.sz = sz; await this.st.put("p:" + p.id, p); return this.sendParty(p);
      }
      case "startPartyMatchmaking": {
        const p = await this.party(r); if (!p || p.m.length < 2) return err("semGrupo"); if (p.ld !== u) return err("soLider"); if (p.q) return;
        const no = []; for (const x of p.m) if (x !== u && this.status(x) !== "IN_LOBBY") { const y = await this.acc(x); no.push(y ? y.n : "Jogador"); }
        if (no.length) return err("naoPronto", { n: no.join(", ") });
        // um número de time por partida: a fila junta todo mundo com o mesmo número, na mesma partida e no mesmo time
        p.q = 1; await this.st.put("p:" + p.id, p); const pa = String(10000 + Math.floor(Math.random() * 90000));
        for (const x of p.m) this.to(x, { t: "startMatch", pa, pz: p.m.length });
        return this.sendParty(p);
      }
      case "cancelMatchmaking": {
        const p = await this.party(r); if (!p || !p.q) return; p.q = 0; await this.st.put("p:" + p.id, p);
        if (!d.done) for (const x of p.m) if (x !== u) this.to(x, { t: "matchCancelled", n: r.n });
        return this.sendParty(p);
      }
    }
  }
  async befriend(u, r, id, o) {
    r.r = r.r.filter(x => x !== id); o.r = o.r.filter(x => x !== u);
    if (r.f.length >= MAX_FRIENDS || o.f.length >= MAX_FRIENDS) { await this.save(u, r); await this.save(id, o); this.to(u, { t: "error", c: "cheio", op: "addFriend" }); return this.sendFriends(u); }
    if (!r.f.includes(id)) r.f.push(id); if (!o.f.includes(u)) o.f.push(u);
    await this.save(u, r); await this.save(id, o); await this.sendFriends(u); await this.sendFriends(id);
    this.to(u, { t: "friendAdded", u: id, n: o.n }); this.to(id, { t: "friendAdded", u, n: r.n });
  }
  async close(ws) {
    const a = this.att(ws); this.rate.delete(ws); try { ws.close(1000, "tchau"); } catch (e) {}
    if (!a.u || this.socks().get(a.u) !== ws) return;
    this.socks().delete(a.u); const r = await this.acc(a.u); if (!r) return;
    const p = await this.party(r);
    if (p) { const off = await this.away(); off[a.u] = Date.now() + PARTY_GRACE; await this.st.put("so", off); await this.plan(); await this.sendParty(p); }   // caiu: 45 s para voltar ao grupo
    await this.tellFriends(a.u, r);
  }
}
const newPid = () => { const A = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; return [...crypto.getRandomValues(new Uint8Array(10))].map(x => A[x % A.length]).join(""); };
export class Accounts extends DurableObject {
  // a gaveta "social" (amigos e grupo) usa a mesma classe, com outro nome e outros dados
  soc() { return this._soc || (this._soc = new Social(this.ctx, this.env)); }
  webSocketMessage(ws, msg) { return this.soc().message(ws, msg); }
  webSocketClose(ws) { return this.soc().close(ws); }
  webSocketError(ws) { return this.soc().close(ws); }
  alarm() { return this.soc().alarm(); }
  // carteira de um ID. "mv" = foi juntada na carteira de uma conta Google
  async wallet(pid) {
    let w = await this.ctx.storage.get("w:" + pid);
    if (w && w.mv) { pid = w.mv; w = await this.ctx.storage.get("w:" + pid); }
    return { pid, w: w || { d: 0, own: {}, hist: [] } };
  }
  async fetch(request) {
    const url = new URL(request.url), st = this.ctx.storage, now = Date.now();
    if (url.pathname === "/social") return this.soc().accept(request);
    const body = request.method === "POST" ? await request.json().catch(() => ({})) : {};
    if (url.pathname === "/login") {
      const g = body.g || {};
      let acc = (await st.get("u:" + g.sub)) || { sub: g.sub, created: now, save: { xp: 0 }, lastXpT: now };
      acc.name = g.name || ""; acc.pic = g.pic || ""; acc.seen = now;
      await st.put("u:" + g.sub, acc);
      const token = crypto.randomUUID().replace(/-/g, "") + crypto.randomUUID().replace(/-/g, "");
      await st.put("s:" + token, { sub: g.sub, exp: now + SESSION_DAYS * 864e5 });
      return json({ token, user: { name: acc.name, pic: acc.pic }, save: acc.save });
    }
    // ---- login pelo navegador para o app instalado no iPhone: a página de login deixa a sessão aqui e o jogo busca ----
    if (url.pathname === "/handoff/put" || url.pathname === "/handoff/get") {
      const c = String(body.c || "");
      if (!/^[a-z0-9]{32,64}$/.test(c)) return json({ error: "codigo" }, 400);
      if (url.pathname === "/handoff/put") { await st.put("h:" + c, { d: body.d, exp: now + 10 * 60e3 }); return json({ ok: true }); }
      const h = await st.get("h:" + c);
      if (!h || h.exp < now) return json({ pending: true });
      await st.delete("h:" + c);
      return json(h.d);
    }
    // ---- carteira de diamantes w:<ID> -> { d: diamantes, own: {item:1}, sub: conta Google dona } ----
    if (url.pathname.startsWith("/w/")) {
      if (!/^[A-Z0-9]{10}$/.test(String(body.p || ""))) return json({ error: "id" }, 400);
      const { pid, w } = await this.wallet(String(body.p));
      if (url.pathname === "/w/get") return json({ d: w.d, own: w.own });
      if (url.pathname === "/w/credit") {
        const pay = String(body.pay || ""), n = body.d | 0;
        if (!pay || n <= 0 || n > 5000) return json({ error: "credito" }, 400);
        // quem pede a conferência tem que ser o dono da carteira que pagou (mesmo que ela já tenha ido para a conta Google)
        if (body.want && (await this.wallet(String(body.want))).pid !== pid) return json({ error: "outro jogador" }, 409);
        if (await st.get("pay:" + pay)) return json({ d: w.d, own: w.own, dup: true }); // pagamento já creditado
        w.d += n; w.hist.push({ t: now, pay, d: n }); if (w.hist.length > 50) w.hist.shift();
        await st.put("pay:" + pay, { pid, d: n, t: now });
        await st.put("w:" + pid, w);
        return json({ d: w.d, own: w.own, added: n });
      }
      if (url.pathname === "/w/redeem") {
        const h = String(body.h || ""), item = String(body.item || "");
        if (!/^[0-9a-f]{64}$/.test(h) || !item) return json({ error: "codigo" }, 400);
        const used = await st.get("code:" + h);
        if (used) return json({ error: "usado", d: w.d, own: w.own }, 409);
        await st.put("code:" + h, { pid, t: now, item });
        if (item === "all") Object.keys(ITEMS).forEach(k => { w.own[k] = 1; });
        else if (item === "ev_all") EV_ITEMS.forEach(k => { w.own[k] = 1; }); else w.own[item] = 1;
        w.hist.push({ t: now, code: h.slice(0, 8), item }); if (w.hist.length > 50) w.hist.shift();
        await st.put("w:" + pid, w);
        return json({ d: w.d, own: w.own, redeemed: item });
      }
      if (url.pathname === "/w/spend") {
        const item = String(body.item || ""), cost = body.cost | 0;
        if (!item || cost <= 0) return json({ error: "item" }, 400);
        if (w.own[item]) return json({ d: w.d, own: w.own, owned: true });
        if (w.d < cost) return json({ error: "sem diamantes", d: w.d, own: w.own }, 402);
        w.d -= cost; w.own[item] = 1; w.hist.push({ t: now, item, d: -cost }); if (w.hist.length > 50) w.hist.shift();
        await st.put("w:" + pid, w);
        return json({ d: w.d, own: w.own, bought: item });
      }
      return json({ error: "rota" }, 404);
    }
    const token = (request.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
    const ses = token ? await st.get("s:" + token) : null;
    if (!ses || ses.exp < now) return json({ error: "sessao" }, 401);
    const acc = await st.get("u:" + ses.sub);
    if (!acc) return json({ error: "conta" }, 401);
    if (url.pathname === "/who") return json({ id: await hex("rzsub" + ses.sub) });   // só entre as gavetas
    if (url.pathname === "/me") return json({ user: { name: acc.name, pic: acc.pic }, save: acc.save });
    // ---- diamantes e skins na conta Google: a carteira do aparelho passa a ser da conta ----
    if (url.pathname === "/link") {
      if (!/^[A-Z0-9]{10}$/.test(String(body.p || ""))) return json({ error: "id" }, 400);
      const here = await this.wallet(String(body.p)), mine = acc.wal ? await this.wallet(acc.wal) : null, out = (pid, w) => json({ p: pid, d: w.d, own: w.own });
      const free = !here.w.sub;                        // carteira deste aparelho ainda sem dono
      if (!mine) {
        let { pid, w } = here;
        if (!free && w.sub !== ses.sub) { do pid = newPid(); while (await st.get("w:" + pid)); w = { d: 0, own: {}, hist: [] }; }   // é de outra conta: começa uma nova
        w.sub = ses.sub; acc.wal = pid;
        await st.put({ ["w:" + pid]: w, ["u:" + ses.sub]: acc });
        return out(pid, w);
      }
      if (free && here.pid !== mine.pid && (here.w.d > 0 || Object.keys(here.w.own).length)) {   // junta o que foi comprado aqui sem login
        const a = here.w, b = mine.w;
        b.d += a.d; Object.assign(b.own, a.own); b.hist.push({ t: now, from: here.pid, d: a.d }); if (b.hist.length > 50) b.hist.shift();
        await st.put({ ["w:" + mine.pid]: b, ["w:" + here.pid]: { d: 0, own: {}, hist: a.hist, mv: mine.pid } });
      } else if (free && here.pid !== mine.pid) {      // vazia: só aponta para a conta (um pagamento ainda em análise cai no lugar certo)
        await st.put("w:" + here.pid, { d: 0, own: {}, hist: here.w.hist, mv: mine.pid });
      }
      return out(mine.pid, mine.w);
    }
    if (url.pathname === "/save") {
      const n = cleanSave(body.save), old = acc.save || {};
      // o nível só sobe, e no máximo o que dá para ganhar jogando nesse tempo (evita trapaça)
      if (n.xp !== undefined) {
        const secs = Math.max(0, (now - (acc.lastXpT || now)) / 1000);
        const cap = (old.xp | 0) + 900 + secs * 4;
        n.xp = Math.max(old.xp | 0, Math.floor(Math.min(n.xp, cap)));
        if (n.xp > (old.xp | 0)) acc.lastXpT = now;
      }
      acc.save = Object.assign({}, old, n);
      await st.put("u:" + ses.sub, acc);
      return json({ ok: true, save: acc.save });
    }
    if (url.pathname === "/logout") { await st.delete("s:" + token); return json({ ok: true }); }
    return json({ error: "rota" }, 404);
  }
}
async function verifyGoogle(cred, clientId) {
  // confere o "crachá" que o Google deu para o jogador (assinatura, para qual jogo é, validade)
  const r = await fetch("https://oauth2.googleapis.com/tokeninfo?id_token=" + encodeURIComponent(cred));
  if (!r.ok) return null;
  const t = await r.json();
  if (t.aud !== clientId) return null;
  if (t.iss !== "accounts.google.com" && t.iss !== "https://accounts.google.com") return null;
  if ((+t.exp) * 1000 < Date.now()) return null;
  return { sub: String(t.sub), name: String(t.given_name || t.name || "").slice(0, 40), pic: String(t.picture || "") };
}
// ---------- loja de diamantes (Mercado Pago Checkout Pro) ----------
// O token do Mercado Pago fica SÓ no Cloudflare, como "secret" com o nome MP_TOKEN. Nunca no jogo.
const PACKS = { p100: { d: 100, price: 1.99 }, p310: { d: 310, price: 4.99 }, p520: { d: 520, price: 9.99 }, p1060: { d: 1060, price: 19.99 }, p4000: { d: 4000, price: 59.9 } };
const ITEMS = {
  elite: { cost: 100, name: "Passe de Elite" },
  // Evento Coroa Roxa: skins de arma (o preço vale o que está aqui, nunca o que o celular mandar)
  ev_sniper: { cost: 700, name: "Sniper Juízo Final" },
  ev_doze: { cost: 1000, name: "12 Trono de Ferro" },
  ev_smg: { cost: 1500, name: "SMG Coroa Roxa" },
  ev_ar7: { cost: 2000, name: "AR-7 Nuvem Solar" },
  // skins de personagem
  sk_ceifador: { cost: 1200, name: "Skin Ceifador" },
  sk_ronin: { cost: 4000, name: "Skin Ronin Neon" },
  sk_pistoleiro: { cost: 2400, name: "Skin Pistoleiro" },
  sk_inquisidor: { cost: 3000, name: "Skin Inquisidor" },
  sk_safira: { cost: 700, name: "Skin Safira" },
  sk_cyberwave: { cost: 4000, name: "Skin Cyberwave" },
  sk_dragao: { cost: 4500, name: "Skin Dragão Solar" },
  // kit: roupa da Thay, roupa do Mayk e prancha em uma compra só
  kit_arcanjo: { cost: 5000, name: "Kit Arcanjo" },
};
// Códigos de uso único que liberam o Passe de Elite. Aqui fica só o "resumo" (hash) de cada código,
// então quem olhar este arquivo não descobre os códigos. Cada código funciona uma única vez.
const CODES = new Set(["32729aa19298dcddd482838adfca19c8fdd5398a9a54ee9152e7b2d26a85c6aa", "96b7ff56dbc9490ea54f8b4deccd227ec27a00f2a22f2545e38431b71e5b4070", "6c641be59c475680d63717c9444ea44b5432ebdd993ca9eeae0f137283396656", "2329f00c2a70d6ff6be088131c6e7033aa6f03ef8add201052381f602ce601b3", "d6e42225b6ea7e1b4c52608d8ccec861eab7f3557a940db546bea0b19faa6ded"]);
// Códigos de uso único do Evento Coroa Roxa: cada um libera as 4 armas do evento.
const EV_CODES = new Set(["5bd4500409c1b3299214d200b62689bdf7a9ab6d27ca36d48f4e7c33d6ee4234", "63385a1a5acdf073845c1c3ca85111e22d654413123ad2d49ec6e442494e9a4c", "5650f485a1e4a2c5a872db3b90445b53c5cc812dd5b2efadf99c3853a240a69d", "fc26f33ad31b4ed0fa48737192f31d4416a1b9a9c080d5ef8a86f29d39c026ad", "161c0d83a788654079bc3a43a0c5a0f6b8d91a419800ab00c78f4405407ab3c9"]);
// Códigos de uso único que liberam a skin Ceifador.
// Códigos de uso único que liberam a skin Ronin Neon.
const RONIN_CODES = new Set(["c011b3838a37ad12b1b301aa358df618b3a6ea27bce67d6b4bf7d81b4886b08e", "56bbc043d53f18972ab59ea077a26cb573a196b2f917057b7941893df1ad9834"]);
// Códigos de uso único que liberam a skin Pistoleiro.
const PIST_CODES = new Set(["2aed00b8dfe53f815035d63b8ce45b3b577672c0a8db345f003237c48e5186c8", "2d94b8d4bd10f29cd7a5b87785f82fd92b4f9f089f9d5c81efc50fa004fbb153"]);
// Códigos de uso único que liberam a skin Inquisidor.
const INQ_CODES = new Set(["b6a85ee899bc9ab5dfe7cec5dc15e24b3fd22529c85fdfc4f288749e5197a2d4", "c715697401ea12666e512b82b871199e04135e38435904a2ee51baf627aed33f"]);
// Códigos de uso único que liberam a skin Safira.
const SAF_CODES = new Set(["f9eb5f5e765020a368a8aa8758bab8d3e607222c45b79c9af73f36e22269ed24", "ee6d478ff82ade5300400f1576863200e7fc9eaeb734594f29fbbbdda32b8c67"]);
// Códigos de uso único que liberam a skin Cyberwave.
const CYB_CODES = new Set(["7067ba36bce1da3d7fedf0e6113927b193ff8acb1acd87963d52cd9e513adfcf", "27229290278daf7cb89ad6f480a89f6f2d62a536bfd753c5b9a8f3952ccf6b79"]);
const CEIF_CODES = new Set(["1d565fa52586c9e193652f783123220f3d701b5bc1775edf97881f9f1912c836", "ef68a180e1159add730b007c1c551f57b7472a7408a57b8dedecf3052a4d79b4"]);
// Código de uso único que libera TODAS as skins pagas da loja (tudo o que está em ITEMS).
const ALL_CODES = new Set(["f010755d63c5313bc7f4f1eec8953f859be577e0b065dc851e834df30ac1288a"]);
const EV_ITEMS = ["ev_sniper", "ev_doze", "ev_smg", "ev_ar7"];
async function codeHash(c) {
  const t = "redzone:" + String(c || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  const b = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(t));
  return [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, "0")).join("");
}
const mpBase = env => (env.MP_API || "https://api.mercadopago.com").replace(/\/$/, "");
async function mpPayment(env, id) {
  if (!/^\d{1,20}$/.test(String(id))) return null;
  const r = await fetch(mpBase(env) + "/v1/payments/" + id, { headers: { authorization: "Bearer " + env.MP_TOKEN } });
  return r.ok ? r.json() : null;
}
// confere um pagamento direto no Mercado Pago e credita os diamantes uma única vez
async function creditPayment(env, id, wantPid) {
  const pay = await mpPayment(env, id);
  if (!pay || pay.status !== "approved") return { ok: false, status: pay ? pay.status : "nao encontrado" };
  const [pid, pk] = String(pay.external_reference || "").split("|");
  const pack = PACKS[pk];
  if (!pack || !/^[A-Z0-9]{10}$/.test(pid || "")) return { ok: false, status: "referencia" };
  if (Math.abs(Number(pay.transaction_amount) - pack.price) > 0.009) return { ok: false, status: "valor" };
  const stub = env.ACCOUNTS.get(env.ACCOUNTS.idFromName("contas"));
  const r = await stub.fetch(new Request("https://contas/w/credit", { method: "POST", body: JSON.stringify({ p: pid, pay: String(pay.id), d: pack.d, want: wantPid || "" }) }));
  if (!r.ok) return { ok: false, status: (await r.json()).error };
  return Object.assign({ ok: true }, await r.json());
}
async function shop(request, env, url) {
  const on = !!(env.MP_TOKEN || "").trim();
  const stub = env.ACCOUNTS.get(env.ACCOUNTS.idFromName("contas"));
  const W = (path, o) => stub.fetch(new Request("https://contas" + path, { method: "POST", body: JSON.stringify(o) }));
  if (url.pathname === "/api/shop") return json({ on, packs: PACKS, items: ITEMS });
  if (url.pathname === "/api/mp/hook") {
    // aviso do Mercado Pago: só pega o número do pagamento e confere tudo direto na API dele
    let id = url.searchParams.get("data.id") || url.searchParams.get("id") || "";
    const type = url.searchParams.get("type") || url.searchParams.get("topic") || "";
    if (request.method === "POST") { const b = await request.json().catch(() => ({})); if (b && b.data && b.data.id) id = String(b.data.id); }
    if (on && id && (!type || type === "payment")) await creditPayment(env, id).catch(() => null);
    return new Response("ok");
  }
  const b = request.method === "POST" ? await request.json().catch(() => ({})) : {};
  const pid = String(b.p || "");
  if (!/^[A-Z0-9]{10}$/.test(pid)) return json({ error: "id" }, 400);
  if (url.pathname === "/api/wallet") return W("/w/get", { p: pid });
  if (url.pathname === "/api/redeem") {
    const h = await codeHash(b.code);
    if (ALL_CODES.has(h)) return W("/w/redeem", { p: pid, h, item: "all" });
    if (CODES.has(h)) return W("/w/redeem", { p: pid, h, item: "elite" });
    if (RONIN_CODES.has(h)) return W("/w/redeem", { p: pid, h, item: "sk_ronin" });
    if (PIST_CODES.has(h)) return W("/w/redeem", { p: pid, h, item: "sk_pistoleiro" });
    if (INQ_CODES.has(h)) return W("/w/redeem", { p: pid, h, item: "sk_inquisidor" });
    if (SAF_CODES.has(h)) return W("/w/redeem", { p: pid, h, item: "sk_safira" });
    if (CYB_CODES.has(h)) return W("/w/redeem", { p: pid, h, item: "sk_cyberwave" });
    if (CEIF_CODES.has(h)) return W("/w/redeem", { p: pid, h, item: "sk_ceifador" });
    if (EV_CODES.has(h)) return W("/w/redeem", { p: pid, h, item: "ev_all" });
    return json({ error: "invalido" }, 404);
  }
  if (url.pathname === "/api/spend") {
    const it = ITEMS[b.item];
    if (!it) return json({ error: "item" }, 400);
    return W("/w/spend", { p: pid, item: b.item, cost: it.cost });
  }
  if (!on) return json({ error: "loja desligada" }, 503);
  if (url.pathname === "/api/buy") {
    const pk = PACKS[b.pack];
    if (!pk) return json({ error: "pacote" }, 400);
    const origin = url.origin;
    const pref = {
      items: [{ id: b.pack, title: pk.d + " diamantes - RED ZONE MOBILE", quantity: 1, unit_price: pk.price, currency_id: "BRL" }],
      external_reference: pid + "|" + b.pack,
      notification_url: origin + "/api/mp/hook",
      back_urls: { success: origin + "/?loja=ok", pending: origin + "/?loja=pendente", failure: origin + "/?loja=erro" },
      auto_return: "approved",
      statement_descriptor: "REDZONE",
    };
    const r = await fetch(mpBase(env) + "/checkout/preferences", { method: "POST", headers: { "content-type": "application/json", authorization: "Bearer " + env.MP_TOKEN }, body: JSON.stringify(pref) });
    const o = await r.json().catch(() => ({}));
    if (!r.ok || !o.init_point) return json({ error: "mercado pago", detail: o.message || r.status }, 502);
    return json({ url: o.init_point });
  }
  if (url.pathname === "/api/claim") {
    const res = await creditPayment(env, String(b.pay || ""), pid);
    return json(res, res.ok ? 200 : 409);
  }
  return json({ error: "rota" }, 404);
}
async function api(request, env, url) {
  const cid = (env.GOOGLE_CLIENT_ID || "").trim();
  if (url.pathname === "/api/config") return json({ google: cid });
  if (/^\/api\/(shop|wallet|spend|buy|claim|redeem|mp\/hook)$/.test(url.pathname)) return shop(request, env, url);
  if (!cid) return json({ error: "login desligado" }, 503);
  const stub = env.ACCOUNTS.get(env.ACCOUNTS.idFromName("contas"));
  if (url.pathname === "/api/login" && request.method === "POST") {
    const b = await request.json().catch(() => ({}));
    const g = b && typeof b.credential === "string" ? await verifyGoogle(b.credential, cid) : null;
    if (!g) return json({ error: "login do Google inválido" }, 401);
    const res = await stub.fetch(new Request("https://contas/login", { method: "POST", body: JSON.stringify({ g }) }));
    const code = typeof b.code === "string" ? b.code : "";
    if (!/^[a-z0-9]{32,64}$/.test(code)) return res;
    // veio da página de login aberta pelo app do iPhone: guarda a sessão para o jogo pegar
    const d = await res.json();
    await stub.fetch(new Request("https://contas/handoff/put", { method: "POST", body: JSON.stringify({ c: code, d }) }));
    return json(d);
  }
  if (url.pathname === "/api/login/poll" && request.method === "POST") {
    const b = await request.json().catch(() => ({}));
    return stub.fetch(new Request("https://contas/handoff/get", { method: "POST", body: JSON.stringify({ c: String(b.c || "") }) }));
  }
  const map = { "/api/me": ["/me", "GET"], "/api/save": ["/save", "POST"], "/api/logout": ["/logout", "POST"], "/api/wallet/link": ["/link", "POST"] };
  const m = map[url.pathname];
  if (!m || request.method !== m[1]) return json({ error: "rota" }, 404);
  const len = +(request.headers.get("content-length") || 0);
  if (len > 8000) return json({ error: "grande" }, 413);
  return stub.fetch(new Request("https://contas" + m[0], { method: m[1], headers: { authorization: request.headers.get("authorization") || "" }, body: m[1] === "POST" ? await request.text() : undefined }));
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname.startsWith("/ws/")) {
      if (request.headers.get("Upgrade") !== "websocket") return new Response("Use WebSocket", { status: 426 });
      const name = decodeURIComponent(url.pathname.slice(4));
      if (!/^[a-z0-9-]{1,48}$/i.test(name)) return new Response("Sala inválida", { status: 400 });
      const stub = env.ROOMS.get(env.ROOMS.idFromName(name));
      return stub.fetch(request);
    }
    if (url.pathname === "/social") {
      if (request.headers.get("Upgrade") !== "websocket") return new Response("Use WebSocket", { status: 426 });
      return env.ACCOUNTS.get(env.ACCOUNTS.idFromName("social")).fetch(request);
    }
    if (url.pathname.startsWith("/api/")) return api(request, env, url);
    if (url.pathname === "/status" && url.searchParams.has("voz")) return new Response((await turnServers(env)) ? "Voz: retransmissor (TURN) LIGADO ✔" : "Voz: retransmissor (TURN) DESLIGADO ✖", { headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" } });
    if (url.pathname === "/status") return new Response("Servidor do RED ZONE MOBILE funcionando ✔", { headers: { "content-type": "text/plain; charset=utf-8" } });
    return env.ASSETS.fetch(request);
  },
};
