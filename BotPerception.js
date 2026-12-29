// @ts-check
/* RED ZONE MOBILE: o que cada bot SABE.
   Um bot só conhece um inimigo de quatro jeitos: viu, ouviu, levou tiro dele ou o parceiro avisou.
   Nada aqui entrega a posição de alguém escondido. */
(function (root) {
  'use strict';
  const RZ = root.RZBots, U = RZ.util, C = RZ.CONFIG;

  /** Sons recentes da partida (anel de tamanho fixo, sem criar lixo de memória). @type {SoundEv[]} */
  const sounds = [];
  const MAX_SOUNDS = 48;
  let soundN = 0;
  /** Tiroteios em andamento, usados pela "terceira equipe". @type {Fight[]} */
  const fights = [];

  /**
   * O jogo avisa que algo fez barulho.
   * @param {SoundKind} kind @param {EntId} id @param {number} sq @param {number} x @param {number} z @param {number} now
   */
  function sound(kind, id, sq, x, z, now) {
    const S = C.SOUND[kind], i = soundN % MAX_SOUNDS;
    const e = sounds[i] || (sounds[i] = /** @type {any} */({}));
    e.kind = kind; e.id = id; e.sq = sq; e.x = x; e.z = z; e.t = now; e.r = S.r; e.life = S.life; e.n = ++soundN;
  }

  /** a atirou em b: abre ou renova o tiroteio entre os dois. @param {Ent} a @param {Ent} b @param {number} now */
  function noteFight(a, b, now) {
    let f = null;
    for (const q of fights) if ((q.a === a.id && q.b === b.id) || (q.a === b.id && q.b === a.id)) { f = q; break; }
    if (!f) {
      if (fights.length > 24) fights.shift();
      f = { a: a.id, b: b.id, t0: now, t: now, x: 0, z: 0 }; fights.push(f);
    } else if (now - f.t > 6) f.t0 = now;
    f.t = now; f.x = (a.x + b.x) / 2; f.z = (a.z + b.z) / 2;
  }

  /** Volume que chega ao ouvido: cai com a distância e com o tempo (0 = não ouve). @param {SoundEv} s @param {number} d @param {number} now */
  const loudness = (s, d, now) => d >= s.r ? 0 : (1 - d / s.r) * Math.max(0, 1 - (now - s.t) / s.life);

  /** @param {Brain} ai @param {EntId} id @returns {Contact} */
  function contact(ai, id) {
    for (const c of ai.contacts) if (c.id === id) return c;
    let c;
    if (ai.contacts.length < 6) { c = /** @type {Contact} */({}); ai.contacts.push(c); }
    else { c = ai.contacts[0]; for (const q of ai.contacts) if (q !== ai.tgt && (c === ai.tgt || q.knowT < c.knowT)) c = q; }
    c.id = id; c.x = c.y = c.z = c.vx = c.vz = c.aware = 0; c.los = c.vis = false; c.seenT = c.knowT = -99; c.src = 'ear';
    return c;
  }

  /** Marca uma posição aproximada (ouvida, sentida ou contada). Não apaga uma informação melhor e mais nova.
   * @param {Brain} ai @param {Ent} e @param {number} err @param {Contact['src']} src @param {number} now */
  function rough(ai, e, err, src, now) {
    const c = contact(ai, e.id);
    if (c.vis || now - c.seenT < .6) return c;
    c.x = e.x + U.gauss() * err * .6; c.z = e.z + U.gauss() * err * .6; c.y = e.y; c.vx = c.vz = 0; c.knowT = now; c.src = src;
    return c;
  }

  const pick = /** @type {(Ent|null)[]} */([null, null, null]), pickD = [0, 0, 0];

  /** Atualiza visão, audição e memória. Roda no ritmo de decisão, não a cada quadro.
   * @param {Brain} ai @param {BotBody} me @param {World} w @param {number} dt tempo desde a última decisão */
  function update(ai, me, w, dt) {
    const now = w.now, px = me.pos.x, pz = me.pos.z, half = C.FOV * U.RAD / 2;
    for (const c of ai.contacts) c.los = false;

    // --- visão: escolhe até 3 candidatos e gasta raio só com eles ---
    pick[0] = pick[1] = pick[2] = null; pickD[0] = pickD[1] = pickD[2] = 1e9;
    for (const e of w.ents) {
      if (e.id === ai.id || e.sq === ai.sq) continue;
      const dx = e.x - px, dz = e.z - pz, d2 = dx * dx + dz * dz;
      if (d2 > C.VIEW * C.VIEW) continue;
      const d = Math.sqrt(d2);
      if (d > C.CLOSE_SENSE && Math.abs(U.wrap(U.yawTo(dx, dz) - me.yaw)) > half) continue;
      let q = d;
      if (ai.tgt && ai.tgt.id === e.id) q = -1;                       // o alvo atual é sempre conferido
      else if (!e.human && d > C.BOT_VS_BOT && ai.hurtBy !== e.id) continue;
      else if (now - e.shotT < .6) q *= .5;                           // clarão de tiro chama atenção
      for (let i = 0; i < 3; i++) if (q < pickD[i]) {
        for (let k = 2; k > i; k--) { pick[k] = pick[k - 1]; pickD[k] = pickD[k - 1]; }
        pick[i] = e; pickD[i] = q; break;
      }
    }
    for (let i = 0; i < 3; i++) {
      const e = pick[i]; if (!e) break;
      if (w.rays <= 0 && i > 0) break;                                // orçamento do quadro acabou: só o alvo
      w.rays--;
      if (!w.los(me, e)) continue;
      const d = Math.hypot(e.x - px, e.z - pz), c = contact(ai, e.id);
      let t = C.NOTICE_BASE + d * C.NOTICE_PER_M;
      if (e.stance !== 'stand' && d > 20) t *= 1.7;                   // abaixado longe é mais difícil de notar
      if (now - e.shotT < .8 || now - c.knowT < 2) t *= .6;           // atirou ou já era esperado ali
      c.los = true; c.aware = Math.min(1, c.aware + dt / t);
      if (c.aware >= 1) { c.vis = true; c.x = e.x; c.y = e.y; c.z = e.z; c.vx = e.vx; c.vz = e.vz; c.seenT = c.knowT = now; c.src = 'eye'; }
    }
    pick[0] = pick[1] = pick[2] = null;

    // --- audição ---
    let best = null, bl = .06;
    for (const s of sounds) {
      if (s.n <= ai.hearN || s.id === ai.id || s.sq === ai.sq) continue;
      const d = Math.hypot(s.x - px, s.z - pz), l = loudness(s, d, now);
      if (l > bl) { bl = l; best = s; }
    }
    ai.hearN = soundN;
    if (best) {
      const d = Math.hypot(best.x - px, best.z - pz), err = 1 + d * C.HEAR_ERROR;
      ai.heard = { x: best.x + U.gauss() * err * .6, z: best.z + U.gauss() * err * .6, t: now, kind: best.kind, id: best.id };
      const e = w.byId.get(best.id);
      if (e && (e.human || d < C.BOT_VS_BOT) && best.kind !== 'boom') rough(ai, e, err, 'ear', now);
    } else if (ai.heard && now - ai.heard.t > 7) ai.heard = null;

    // --- dor: sabe mais ou menos de onde veio o tiro ---
    if (ai.hurtBy && now - ai.hurtT < .3) {
      const e = w.byId.get(ai.hurtBy);
      if (e) rough(ai, e, 1.5 + Math.hypot(e.x - px, e.z - pz) * .08, 'pain', now);
    }

    // --- memória ---
    for (let i = ai.contacts.length - 1; i >= 0; i--) {
      const c = ai.contacts[i];
      if (!c.los) { c.vis = false; c.aware = Math.max(0, c.aware - dt * .7); }
      if (now - c.knowT > C.MEMORY && c.aware <= 0 || !w.byId.has(c.id)) { if (ai.tgt === c) ai.tgt = null; ai.contacts.splice(i, 1); }
    }
  }

  /** Tiroteio de outros que valha a pena. @param {Brain} ai @param {BotBody} me @param {World} w @returns {Fight|null} */
  function fightNear(ai, me, w) {
    let best = null, bd = C.THIRD_MAX;
    for (const f of fights) {
      if (w.now - f.t > 6 || f.t - f.t0 < .8 || f.a === ai.id || f.b === ai.id) continue;
      const a = w.byId.get(f.a), b = w.byId.get(f.b);
      if (a && a.sq === ai.sq || b && b.sq === ai.sq || !a && !b) continue;
      const d = Math.hypot(f.x - me.pos.x, f.z - me.pos.z);
      if (d < bd && d > 8) { bd = d; best = f; }
    }
    return best;
  }

  function reset() { sounds.length = 0; soundN = 0; fights.length = 0; }

  RZ.Perception = { sound, noteFight, loudness, update, contact, rough, fightNear, reset };
})(typeof window !== 'undefined' ? window : globalThis);
