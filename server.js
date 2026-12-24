// Servidor online do RED ZONE MOBILE.
// Cada sala (fila da Ranqueada, partida, X1) é um "Durable Object": ele guarda quem está conectado
// e repassa o estado de cada jogador (posição, tiros, acertos) para os outros da mesma sala.
// Mensagens do jogo novo (v2):
//   {t:"p",p}  perfil (nome, skin, equipe): só quando muda      "s…" posição, em ritmo fixo      "e…" acertos, paredes, granadas, mortes
//   "ping"     respondido com "pong" pelo próprio Cloudflare, sem acordar a sala
// O jogo antigo (só {t:"p"}) continua sendo atendido.
import { DurableObject } from "cloudflare:workers";

const MAX_MSG = 16000;      // tamanho máximo de uma mensagem
const MAX_PLAYERS = 60;     // jogadores por sala
const GRACE = 12000;        // quem perde a conexão tem esse tempo para voltar para o mesmo lugar
const MAX_RATE = 90;        // mensagens por segundo de cada jogador

export class GameRoom extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.state = new Map(); // id -> perfil grande demais para o anexo da conexão
    this.last = new Map();  // id -> última posição
    this.rate = new Map();
    this.off = {};          // id -> { p, until }: caiu e pode voltar
    try { ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong")); } catch (e) {}
    ctx.blockConcurrencyWhile(async () => { this.off = (await ctx.storage.get("off")) || {}; });
  }

  att(ws) { try { return ws.deserializeAttachment() || {}; } catch (e) { return {}; } }

  others(ws, out) {
    for (const o of this.ctx.getWebSockets()) if (o !== ws) { try { o.send(out); } catch (e) {} }
  }

  async fetch(request) {
    // o jogo manda uma chave aleatória; o id público é um resumo dela, então só o dono consegue voltar para o mesmo lugar
    const k = new URL(request.url).searchParams.get("k") || "";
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
    return new Response(null, { status: 101, webSocket: client });
  }

  webSocketMessage(ws, msg) {
    if (typeof msg !== "string" || msg.length > MAX_MSG) return;
    const a = this.att(ws);
    if (!a.id) return;
    const sec = Math.floor(Date.now() / 1000), r = this.rate.get(a.id);
    if (!r || r.s !== sec) this.rate.set(a.id, { s: sec, n: 1 });
    else if (++r.n > MAX_RATE) return;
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
      if (small) { ws.serializeAttachment({ id: a.id, v2: true, p: d.p }); this.state.delete(a.id); }
      else this.state.set(a.id, d.p);
    } else this.state.set(a.id, d.p);
    this.others(ws, JSON.stringify({ t: "p", id: a.id, p: d.p }));
  }

  async webSocketClose(ws, code) {
    const a = this.att(ws);
    try { ws.close(1000, "tchau"); } catch (e) {}
    if (!a.id) return;                   // conexão antiga, já trocada por outra
    try { ws.serializeAttachment({}); } catch (e) {}
    this.rate.delete(a.id);
    const p = this.state.get(a.id) || a.p || {};
    if (a.v2 && code !== 1000) {         // caiu sem avisar: guarda o lugar por alguns segundos
      this.off[a.id] = { p, until: Date.now() + GRACE };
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
    // ---- carteira de diamantes (sem login): w:<ID do jogador> -> { d: diamantes, own: {item:1} } ----
    if (url.pathname.startsWith("/w/")) {
      const pid = String(body.p || "");
      if (!/^[A-Z0-9]{10}$/.test(pid)) return json({ error: "id" }, 400);
      const w = (await st.get("w:" + pid)) || { d: 0, own: {}, hist: [] };
      if (url.pathname === "/w/get") return json({ d: w.d, own: w.own });
      if (url.pathname === "/w/credit") {
        const pay = String(body.pay || ""), n = body.d | 0;
        if (!pay || n <= 0 || n > 5000) return json({ error: "credito" }, 400);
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
        if (item === "ev_all") EV_ITEMS.forEach(k => { w.own[k] = 1; }); else w.own[item] = 1;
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
  if (wantPid && wantPid !== pid) return { ok: false, status: "outro jogador" };
  if (Math.abs(Number(pay.transaction_amount) - pack.price) > 0.009) return { ok: false, status: "valor" };
  const stub = env.ACCOUNTS.get(env.ACCOUNTS.idFromName("contas"));
  const r = await stub.fetch(new Request("https://contas/w/credit", { method: "POST", body: JSON.stringify({ p: pid, pay: String(pay.id), d: pack.d }) }));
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
