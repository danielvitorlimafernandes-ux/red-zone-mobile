// Servidor online do RED ZONE MOBILE.
// Cada sala (fila da Ranqueada, partida, X1) é um "Durable Object": ele guarda quem está conectado
// e repassa o estado de cada jogador (posição, tiros, acertos) para os outros da mesma sala.
import { DurableObject } from "cloudflare:workers";

const MAX_MSG = 16000;      // tamanho máximo de uma mensagem
const MAX_PLAYERS = 60;     // jogadores por sala

export class GameRoom extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.state = new Map(); // id do jogador -> último estado enviado
  }

  async fetch(request) {
    if (this.ctx.getWebSockets().length >= MAX_PLAYERS) return new Response("Sala cheia", { status: 503 });
    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    const id = crypto.randomUUID().replace(/-/g, "").slice(0, 10);
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({ id });
    const peers = [];
    for (const ws of this.ctx.getWebSockets()) {
      if (ws === server) continue;
      const a = ws.deserializeAttachment();
      if (a && a.id) peers.push({ id: a.id, p: this.state.get(a.id) || {} });
    }
    server.send(JSON.stringify({ t: "hi", id, peers }));
    return new Response(null, { status: 101, webSocket: client });
  }

  webSocketMessage(ws, msg) {
    if (typeof msg !== "string" || msg.length > MAX_MSG) return;
    let d;
    try { d = JSON.parse(msg); } catch (e) { return; }
    if (!d || d.t !== "p" || typeof d.p !== "object") return;
    const a = ws.deserializeAttachment() || {};
    if (!a.id) return;
    this.state.set(a.id, d.p);
    const out = JSON.stringify({ t: "p", id: a.id, p: d.p });
    for (const other of this.ctx.getWebSockets()) {
      if (other !== ws) { try { other.send(out); } catch (e) {} }
    }
  }

  webSocketClose(ws, code) {
    const a = ws.deserializeAttachment() || {};
    if (a.id) this.state.delete(a.id);
    const out = JSON.stringify({ t: "bye", id: a.id });
    for (const other of this.ctx.getWebSockets()) {
      if (other !== ws) { try { other.send(out); } catch (e) {} }
    }
    try { ws.close(1000, "tchau"); } catch (e) {}
  }

  webSocketError(ws) { this.webSocketClose(ws, 1011); }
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
    if (typeof s.skin === "string") o.skin = s.skin.slice(0, 24);
    if (typeof s.char === "string") o.char = s.char.slice(0, 24);
  }
  return o;
}
export class Accounts extends DurableObject {
  async fetch(request) {
    const url = new URL(request.url), st = this.ctx.storage, now = Date.now();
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
    const token = (request.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
    const ses = token ? await st.get("s:" + token) : null;
    if (!ses || ses.exp < now) return json({ error: "sessao" }, 401);
    const acc = await st.get("u:" + ses.sub);
    if (!acc) return json({ error: "conta" }, 401);
    if (url.pathname === "/me") return json({ user: { name: acc.name, pic: acc.pic }, save: acc.save });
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
async function api(request, env, url) {
  const cid = (env.GOOGLE_CLIENT_ID || "").trim();
  if (url.pathname === "/api/config") return json({ google: cid });
  if (!cid) return json({ error: "login desligado" }, 503);
  const stub = env.ACCOUNTS.get(env.ACCOUNTS.idFromName("contas"));
  if (url.pathname === "/api/login" && request.method === "POST") {
    const b = await request.json().catch(() => ({}));
    const g = b && typeof b.credential === "string" ? await verifyGoogle(b.credential, cid) : null;
    if (!g) return json({ error: "login do Google inválido" }, 401);
    return stub.fetch(new Request("https://contas/login", { method: "POST", body: JSON.stringify({ g }) }));
  }
  const map = { "/api/me": ["/me", "GET"], "/api/save": ["/save", "POST"], "/api/logout": ["/logout", "POST"] };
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
    if (url.pathname.startsWith("/api/")) return api(request, env, url);
    if (url.pathname === "/status") return new Response("Servidor do RED ZONE MOBILE funcionando ✔", { headers: { "content-type": "text/plain; charset=utf-8" } });
    return env.ASSETS.fetch(request);
  },
};
