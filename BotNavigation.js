// @ts-check
/* RED ZONE MOBILE: por onde o bot anda e atrás do que ele se esconde.
   O caminho em volta das paredes continua sendo o do jogo (world.navDir). Aqui entram:
   procurar cobertura, achar o ponto de espiar, o ponto de flanco e não deixar dois bots no mesmo lugar. */
(function (root) {
  'use strict';
  const RZ = root.RZBots, U = RZ.util, C = RZ.CONFIG;
  const CELL = 12;
  /** @type {Pt[]|null} */ let src = null;
  /** @type {Map<number, Pt[]>} */ let grid = new Map();
  const gk = (x, z) => Math.floor(x / CELL) * 100003 + Math.floor(z / CELL);

  /** Refaz o índice só quando o mapa muda. @param {Pt[]} covers */
  function index(covers) {
    if (covers === src) return;
    src = covers; grid = new Map();
    for (const c of covers) { const k = gk(c.x, c.z); const a = grid.get(k); a ? a.push(c) : grid.set(k, [c]); }
  }

  // ---- reservas: porta, janela ou caixa com dono não recebe outro bot ----
  /** cada bot tem no máximo um lugar reservado @type {Map<EntId, {x: number, z: number, until: number}>} */ const claims = new Map();
  /** @param {number} x @param {number} z @param {EntId} id @param {number} now */
  function taken(x, z, id, now) {
    const r = C.SPACING * C.SPACING * .7;
    for (const [k, c] of claims) if (k !== id && c.until > now && (c.x - x) ** 2 + (c.z - z) ** 2 < r) return true;
    return false;
  }
  /** @param {number} x @param {number} z @param {EntId} id @param {number} now @param {number} s */
  function claim(x, z, id, now, s) {
    const c = claims.get(id); if (c) { c.x = x; c.z = z; c.until = now + s; } else claims.set(id, { x, z, until: now + s });
  }

  const buf = /** @type {{c: Pt, s: number}[]} */([]);
  /** Coberturas em volta de um ponto, da melhor para a pior, sem gastar raio.
   * @param {number} x @param {number} z @param {number} R @param {(c: Pt, d: number) => number} score menor é melhor; 1e9 descarta */
  function near(x, z, R, score) {
    buf.length = 0;
    const a = Math.floor((x - R) / CELL), b = Math.floor((x + R) / CELL), c0 = Math.floor((z - R) / CELL), c1 = Math.floor((z + R) / CELL);
    for (let i = a; i <= b; i++) for (let j = c0; j <= c1; j++) {
      const L = grid.get(i * 100003 + j); if (!L) continue;
      for (const c of L) {
        const d = Math.hypot(c.x - x, c.z - z); if (d > R) continue;
        const s = score(c, d); if (s < 1e8) buf.push({ c, s });
      }
    }
    return buf.sort((p, q) => p.s - q.s);
  }

  /** Dá para se esconder aqui e, com um passo ou ficando em pé, ver o inimigo?
   * @param {number} x @param {number} z @param {Pt3} t @param {World} w @returns {Cover|null} */
  function test(x, z, t, w) {
    const y = w.ground(x, z), ty = t.y + 1.35;
    if (w.losPt(x, y + .95, z, t.x, ty, t.z)) return null;            // agachado aqui ainda leva tiro
    const over = w.losPt(x, y + 1.6, z, t.x, ty, t.z);
    const k = { x, z, px: x, pz: z, over, until: 0 };
    if (over) return k;                                               // cobertura baixa: basta levantar
    const d = Math.hypot(t.x - x, t.z - z) || 1, sx = -(t.z - z) / d, sz = (t.x - x) / d, first = Math.random() < .5 ? 1 : -1;
    for (const r of [1.3, 2.3, 3.4]) for (const s of [first, -first]) {
      const qx = x + sx * r * s, qz = z + sz * r * s;
      if (w.blocked(qx, qz) || !w.line(x, z, qx, qz)) continue;
      if (w.losPt(qx, w.ground(qx, qz) + 1.5, qz, t.x, ty, t.z)) { k.px = qx; k.pz = qz; return k; }
    }
    return k;                                                         // esconde, mas não dá para espiar (serve para curar)
  }

  const inZone = (w, x, z, m) => !w.zone.on || Math.hypot(x - w.zone.cx, z - w.zone.cz) < w.zone.r - m;

  /** Melhor cobertura contra uma ameaça. @param {Brain} ai @param {BotBody} me @param {Pt3} t @param {World} w @param {boolean} needPeek @returns {Cover|null} */
  function cover(ai, me, t, w, needPeek) {
    index(w.covers);
    const px = me.pos.x, pz = me.pos.z, now = w.now, dT = Math.hypot(t.x - px, t.z - pz) || 1;
    const L = near(px, pz, 20, (c, d) => {
      const e = Math.hypot(c.x - t.x, c.z - t.z);
      if (e < 7 || !inZone(w, c.x, c.z, 3) || taken(c.x, c.z, ai.id, now)) return 1e9;
      const toward = ((c.x - px) * (t.x - px) + (c.z - pz) * (t.z - pz)) / dT; // correr na direção do inimigo é ruim
      return d + Math.max(0, toward) * .6;
    });
    let hide = null;
    for (let i = 0; i < L.length && i < 5; i++) {
      const k = test(L[i].c.x, L[i].c.z, t, w); if (!k) continue;
      if (!needPeek || k.over || k.px !== k.x || k.pz !== k.z) { claim(k.x, k.z, ai.id, now, 6); k.until = now + 6; return k; }
      hide = hide || k;
    }
    if (hide) { claim(hide.x, hide.z, ai.id, now, 4); hide.until = now + 4; }
    return needPeek ? null : hide;
  }

  /** Ponto de flanco: chega no inimigo por um ângulo de 35 a 70 graus, de preferência com cobertura.
   * @param {Brain} ai @param {BotBody} me @param {Pt3} t @param {World} w @param {number} side 1 ou -1 */
  function flank(ai, me, t, w, side) {
    index(w.covers);
    const px = me.pos.x, pz = me.pos.z, now = w.now, base = Math.atan2(pz - t.z, px - t.x), d0 = Math.hypot(px - t.x, pz - t.z);
    const ideal = U.clamp(d0 * .7, 11, 26), lo = C.FLANK_MIN * U.RAD, hi = C.FLANK_MAX * U.RAD, mid = (lo + hi) / 2;
    const L = near(t.x, t.z, Math.min(34, ideal + 9), (c, d) => {
      if (d < 9 || !inZone(w, c.x, c.z, 4) || taken(c.x, c.z, ai.id, now)) return 1e9;
      const a = U.wrap(Math.atan2(c.z - t.z, c.x - t.x) - base), m = Math.abs(a);
      if (m < lo || m > hi) return 1e9;
      return Math.abs(d - ideal) + Math.abs(m - mid) * 8 + (a * side > 0 ? 0 : 10) + Math.hypot(c.x - px, c.z - pz) * .15;
    });
    for (let i = 0; i < L.length && i < 3; i++) {
      const c = L[i].c, y = w.ground(c.x, c.z);
      if (!w.losPt(c.x, y + .95, c.z, t.x, t.y + 1.35, t.z)) { claim(c.x, c.z, ai.id, now, 8); return { x: c.x, z: c.z, side, until: now + 9 }; }
    }
    for (const s of [side, -side]) for (const m of [mid, lo + .05, hi - .05]) {
      const a = base + m * s, x = t.x + Math.cos(a) * ideal, z = t.z + Math.sin(a) * ideal;
      if (!w.blocked(x, z) && inZone(w, x, z, 4) && !taken(x, z, ai.id, now)) { claim(x, z, ai.id, now, 8); return { x, z, side: s, until: now + 9 }; }
    }
    return null;
  }

  /** Um lugar tranquilo a uma certa distância de um ponto. @param {Brain} ai @param {BotBody} me @param {Pt} p @param {number} a @param {number} b @param {World} w @returns {Pt|null} */
  function around(ai, me, p, a, b, w) {
    index(w.covers);
    const L = near(p.x, p.z, b, (c, d) => d < a || !inZone(w, c.x, c.z, 5) || taken(c.x, c.z, ai.id, w.now) ? 1e9 : Math.hypot(c.x - me.pos.x, c.z - me.pos.z) + Math.random() * 12);
    if (L.length) { claim(L[0].c.x, L[0].c.z, ai.id, w.now, 6); return L[0].c; }
    for (let i = 0; i < 6; i++) { const q = Math.random() * 6.283, r = U.rr(a, b), x = p.x + Math.cos(q) * r, z = p.z + Math.sin(q) * r; if (!w.blocked(x, z) && inZone(w, x, z, 5)) return { x, z }; }
    return null;
  }

  const out = [0, 0];
  /** Direção do passo: caminho do jogo + espaço entre parceiros. Se o parceiro está logo na frente, indo para o
   *  mesmo lado (porta ou corredor), espera em vez de empilhar.
   * @param {Brain} ai @param {BotBody} me @param {World} w @param {number} gx @param {number} gz @param {number} dt @returns {number[]} [x, z, velocidade 0..1] */
  function steer(ai, me, w, gx, gz, dt) {
    const n = w.navDir(me, gx, gz, dt); let x = n[0], z = n[1], k = 1;
    if (ai.lod < 2 && C.SQUAD_SIZE > 1) for (const e of w.ents) {
      if (e.sq !== ai.sq || e.id === ai.id) continue;
      const dx = e.x - me.pos.x, dz = e.z - me.pos.z, d = Math.hypot(dx, dz);
      if (d > C.SPACING || d < .01) continue;
      const ahead = (dx * x + dz * z) / d;
      if (ahead > .75 && ai.id > e.id) k = Math.min(k, .35);          // fila: quem tem o número maior espera
      const f = (1 - d / C.SPACING) * .7; x -= dx / d * f; z -= dz / d * f;
    }
    const l = Math.hypot(x, z) || 1; out[0] = x / l; out[1] = z / l; out[2] = k; return out;
  }

  /** Parado colado no parceiro: dá um passo para o lado. @param {Brain} ai @param {BotBody} me @param {World} w @returns {number[]|null} */
  function apart(ai, me, w) {
    if (C.SQUAD_SIZE < 2 || ai.lod > 1) return null;
    for (const e of w.ents) if (e.sq === ai.sq && e.id !== ai.id && ai.id > e.id) {
      const dx = me.pos.x - e.x, dz = me.pos.z - e.z, d = Math.hypot(dx, dz); if (d > 1.6) continue;
      const a = d > .05 ? Math.atan2(dz, dx) : ai.side, x = Math.cos(a), z = Math.sin(a);
      if (!w.blocked(me.pos.x + x, me.pos.z + z)) { out[0] = x; out[1] = z; out[2] = 1; return out; }
    }
    return null;
  }

  function reset() { claims.clear(); }
  RZ.Navigation = { index, cover, test, flank, around, steer, apart, claim, taken, inZone, reset };
})(typeof window !== 'undefined' ? window : globalThis);
