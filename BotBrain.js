// @ts-check
/* RED ZONE MOBILE: junta os módulos.
   think(): decide no ritmo de C.TICK_* (12 por segundo perto do jogador).
   drive(): roda a cada quadro e transforma a decisão em andar, virar e mirar, sem trancos. */
(function (root) {
  'use strict';
  const RZ = root.RZBots;
  // faltou enviar algum arquivo? Não registra nada e o jogo segue com a IA antiga
  if (!RZ || !RZ.CONFIG || !RZ.Perception || !RZ.Utility || !RZ.Combat || !RZ.Navigation || !RZ.Squad) { console.warn('[BOTS] faltam arquivos da IA nova; usando a antiga'); return; }
  const U = RZ.util, C = RZ.CONFIG;
  const { Perception: Per, Utility: Uti, Combat: Com, Navigation: Nav, Squad: Sq } = RZ;

  /** @param {number} index @returns {Brain} */
  function create(index) {
    return {
      id: 'b' + index, sq: Sq.squadOf(index), lod: 2, nextT: 0, lastT: 0, humD: 1e9,
      state: 'PATROL_LOOT', stateT: 0, reason: '', scores: {}, contacts: [], tgt: null, tgtT: 0, hearN: 0, heard: null,
      hurtT: -99, hurtBy: null, cover: null, coverTry: 0, phase: 'hide', phaseT: 0, flank: null, flankDoneT: -99,
      side: Math.random() < .5 ? 1 : -1, role: 'solo', goal: null, wallT: -99, dodge: 1, dodgeT: 0, crouchT: 0, farT: 0,
      order: { gx: 0, gz: 0, go: false, spd: 0, stance: 'stand', face: null, shoot: false, suppress: false, heal: false, wall: false, strafe: false },
      aim: Com.create(), log: []
    };
  }

  /** Faixa de detalhe pela distância ao jogador real mais próximo. Quem está brigando com um jogador é sempre completo.
   * @param {Brain} ai @param {BotBody} me @param {World} w */
  function setLod(ai, me, w) {
    let m = 1e9; for (const e of w.ents) if (e.human) { const q = (e.x - me.pos.x) ** 2 + (e.z - me.pos.z) ** 2; if (q < m) m = q; }
    ai.humD = Math.sqrt(m);
    const e = ai.tgt && w.byId.get(ai.tgt.id);
    ai.lod = ai.humD <= C.LOD_NEAR || (e && e.human) || w.now - ai.hurtT < 5 ? 0 : ai.humD <= C.LOD_MID ? 1 : 2;
  }

  /** @param {Order} o @param {Pt|null} p @param {number} spd */
  const go = (o, p, spd) => { if (p) { o.gx = p.x; o.gz = p.z; o.go = true; o.spd = spd; } };
  const dist = (me, p) => Math.hypot(p.x - me.pos.x, p.z - me.pos.z);

  /** Uma decisão completa. @param {Brain} ai @param {BotBody} me @param {World} w */
  function think(ai, me, w) {
    const now = w.now, dt = ai.lastT ? U.clamp(now - ai.lastT, .02, .2) : .02; ai.lastT = now;
    setLod(ai, me, w);
    ai.nextT = now + 1 / (ai.lod === 0 ? C.TICK_NEAR : ai.lod === 1 ? C.TICK_MID : C.TICK_FAR) * U.rr(.9, 1.1);
    if (ai.lod < 2) Per.update(ai, me, w, dt); else { ai.contacts.length = 0; ai.tgt = null; ai.heard = null; }
    const fight = Uti.decide(ai, me, w), o = ai.order, T = ai.tgt, e = T && w.byId.get(T.id);
    o.go = o.shoot = o.suppress = o.heal = o.wall = o.strafe = false; o.stance = 'stand'; o.face = null; o.spd = 0;
    if (T) o.face = U.yawTo(T.x - me.pos.x, T.z - me.pos.z);
    const d = T ? dist(me, T) : 1e9;

    switch (ai.state) {
      case 'PATROL_LOOT': patrol(ai, me, w, o); break;
      case 'ROTATE_ZONE': rotate(ai, me, w, o); if (!(T && T.vis && d < 25)) o.face = null; break;
      case 'THIRD_PARTY': if (fight) third(ai, me, w, o, fight); break;
      case 'ENGAGE_FLANK': if (T) flankMove(ai, me, w, o, T); break;
      case 'PEEK_SHOOT': if (T && e) peek(ai, me, w, o, T, e, d, dt); break;
      case 'HEAL_REPOSITION': heal(ai, me, w, o, T, d); break;
    }
    // viu um vulto e ainda não tem certeza: para de varrer e olha para lá
    if (!T) for (const c of ai.contacts) if (c.los) { const q = w.byId.get(c.id); if (q) o.face = U.yawTo(q.x - me.pos.x, q.z - me.pos.z); break; }
    // atirar: só vendo, com arma e com vaga (no máximo 3 no mesmo jogador)
    if (T && e && T.vis && (ai.state !== 'HEAL_REPOSITION' || d < 8)) o.shoot = Sq.mayShoot(ai, e, now);
  }

  /** @param {Brain} ai @param {BotBody} me @param {World} w @param {Order} o */
  function patrol(ai, me, w, o) {
    if (me.armed === false) { const g = w.gun(me); if (g) { go(o, g, 7); return; } }
    if (ai.heard && ai.lod < 2 && me.armed !== false) {
      if (!ai.goal || w.now > ai.goal.until) { const p = Nav.around(ai, me, ai.heard, 9, 24, w); if (p) ai.goal = { x: p.x, z: p.z, until: w.now + 6 }; }
      if (ai.goal && dist(me, ai.goal) > 1.5) go(o, ai.goal, 5.2); else { o.stance = 'crouch'; o.face = U.yawTo(ai.heard.x - me.pos.x, ai.heard.z - me.pos.z); }
      return;
    }
    if (!ai.goal || w.now > ai.goal.until || dist(me, ai.goal) < 2) {
      // próximo ponto: perto do parceiro, puxando aos poucos para a próxima zona
      let x = me.pos.x, z = me.pos.z;
      for (const e of w.ents) if (e.sq === ai.sq && e.id !== ai.id && ai.id > e.id) { x = e.x; z = e.z; }
      if (w.zone.on) { const k = .22; x += (w.zone.nx - x) * k; z += (w.zone.nz - z) * k; }
      const p = Nav.around(ai, me, { x, z }, 5, 34, w); ai.goal = p ? { x: p.x, z: p.z, until: w.now + U.rr(10, 16) } : { x, z, until: w.now + 5 };
    }
    go(o, ai.goal, 5.4);
  }

  /** @param {Brain} ai @param {BotBody} me @param {World} w @param {Order} o */
  function rotate(ai, me, w, o) {
    const Z = w.zone, inNow = Math.hypot(me.pos.x - Z.cx, me.pos.z - Z.cz) > Z.r - 4 && Z.end;
    const cx = inNow ? Z.cx : Z.nx, cz = inNow ? Z.cz : Z.nz, r = inNow ? Z.r : Z.nr;
    if (!ai.goal || w.now > ai.goal.until || dist(me, ai.goal) < 2) {
      const a = Math.atan2(me.pos.z - cz, me.pos.x - cx) + U.rr(-.35, .35), k = r * U.rr(.45, .8);
      ai.goal = { x: cx + Math.cos(a) * k, z: cz + Math.sin(a) * k, until: w.now + 12 };
    }
    go(o, ai.goal, 7);
  }

  /** Terceira equipe: chega perto, espera o fim da troca de tiro e só então entra.
   * @param {Brain} ai @param {BotBody} me @param {World} w @param {Order} o @param {Fight} f */
  function third(ai, me, w, o, f) {
    const quiet = w.now - f.t > C.THIRD_QUIET || w.now - ai.stateT > 14; // não espera para sempre
    if (quiet) { ai.reason = 'tiroteio acabou: entra'; if (dist(me, f) > 9) go(o, f, 6.2); return; }
    if (!ai.goal || w.now > ai.goal.until) { const p = Nav.around(ai, me, f, C.THIRD_MIN, C.THIRD_MIN + 16, w); if (p) ai.goal = { x: p.x, z: p.z, until: w.now + 8 }; }
    if (ai.goal && dist(me, ai.goal) > 1.5) go(o, ai.goal, 5.6);
    else { ai.reason = 'espera o tiroteio acabar'; o.stance = 'crouch'; o.face = U.yawTo(f.x - me.pos.x, f.z - me.pos.z); }
  }

  /** @param {Brain} ai @param {BotBody} me @param {World} w @param {Order} o @param {Contact} T */
  function flankMove(ai, me, w, o, T) {
    if (!ai.flank || w.now > ai.flank.until) {
      const f = Nav.flank(ai, me, T, w, ai.side);
      if (!f) { ai.flankDoneT = w.now; ai.flank = null; return; }
      ai.flank = f; ai.side = f.side;
    }
    if (dist(me, ai.flank) < 1.6) { ai.flankDoneT = w.now; ai.flank = null; ai.cover = null; return; }
    go(o, ai.flank, 6.6);
    if (!T.vis) o.face = null;
  }

  /** @param {Brain} ai @param {BotBody} me @param {World} w @param {Order} o @param {Contact} T @param {Ent} e @param {number} d @param {number} dt */
  function peek(ai, me, w, o, T, e, d, dt) {
    const now = w.now;
    // de perto e com o alvo fraco ou ocupado: investida curta
    if (d < 11 && T.vis && (e.busy || e.hp < .35)) { ai.reason = 'investida curta'; go(o, T, 7); return; }
    if (d < 9 && T.vis) { o.strafe = true; o.spd = 6.4; return; }

    if ((!ai.cover || now > ai.cover.until) && now > ai.coverTry) {
      ai.coverTry = now + .5;
      const k = Nav.cover(ai, me, T, w, true); if (k) { if (!ai.cover || ai.cover.x !== k.x || ai.cover.z !== k.z) { ai.phase = 'hide'; ai.phaseT = 0; } ai.cover = k; } else if (ai.cover && now > ai.cover.until) ai.cover = null;
    }
    const k = ai.cover;
    if (!k) {
      // campo aberto: anda de lado atirando em rajadas; levando tiro, levanta a parede de gelo. Nunca corre reto para cima
      o.strafe = true; o.spd = 5.2; if (T.vis && now - ai.hurtT < 1 && me.gloo > (me.meds > 0 ? 1 : 0) && now - ai.wallT > 6) { o.wall = true; ai.wallT = now; }
      if (!T.vis) { o.strafe = false; o.stance = 'crouch'; }
      return;
    }
    k.until = Math.max(k.until, now + 1); Nav.claim(k.x, k.z, ai.id, now, 3);
    const must = me.reloadT > 0 || me.ammo <= 0 || now - ai.hurtT < .25;   // recarregar ou levou tiro: volta a se esconder
    ai.phaseT -= dt;
    if (must && ai.phase === 'peek') { ai.phase = 'hide'; ai.phaseT = U.rr(.7, 1.4); }
    else if (ai.phaseT <= 0) { if (ai.phase === 'hide' && !must && dist(me, k) < 1.6) { ai.phase = 'peek'; ai.phaseT = U.rr(1.3, 2.4) + (d > 35 ? .5 : 0); } else if (ai.phase === 'peek') { ai.phase = 'hide'; ai.phaseT = U.rr(.6, 1.3); } }
    const p = ai.phase === 'peek' ? { x: k.px, z: k.pz } : k, dp = dist(me, p);
    if (dp > .45) go(o, p, dp > 4 ? 6.6 : 3.4);
    o.stance = ai.phase === 'hide' && dp < 1 ? 'crouch' : 'stand';
    o.suppress = ai.role === 'hold' && !T.vis && ai.phase === 'peek' && now - T.seenT < 2.5;
  }

  /** @param {Brain} ai @param {BotBody} me @param {World} w @param {Order} o @param {Contact|null} T @param {number} d */
  function heal(ai, me, w, o, T, d) {
    const now = w.now; if (me.healT > 0) { o.stance = 'crouch'; return; }
    const hot = T && (T.vis || now - T.seenT < 1.2) || now - ai.hurtT < 1.2;
    if (!hot) { o.stance = 'crouch'; o.heal = me.meds > 0; return; }
    if (T) {
      if (T.vis && me.gloo > 0 && d > 3 && now - ai.wallT > 5) { o.wall = true; ai.wallT = now; return; }
      if ((!ai.cover || now > ai.cover.until) && now > ai.coverTry) { ai.coverTry = now + .4; ai.cover = Nav.cover(ai, me, T, w, false); }
      if (ai.cover) { if (dist(me, ai.cover) > .8) { go(o, ai.cover, 7); if (d > 10) o.face = null; } else { o.stance = 'crouch'; o.heal = !T.vis && me.meds > 0; } return; }
      const l = d || 1; go(o, { x: me.pos.x - (T.x - me.pos.x) / l * 9, z: me.pos.z - (T.z - me.pos.z) / l * 9 }, 7); if (d > 10) o.face = null;
    }
  }

  /** Sem alvo, vai olhando para os lados enquanto anda. @param {Brain} ai @param {World} w */
  const scan = (ai, w) => Math.sin(w.now * .9 + ai.side * 2 + ai.dodge) * .95;

  const res = { vx: 0, vz: 0, spd: 0, yaw: 0, pitch: 0, stance: /** @type {Stance} */('stand'), locked: false };
  /** Um quadro de execução. O resultado é reaproveitado: leia e use na hora.
   * @param {Brain} ai @param {BotBody} me @param {World} w @param {number} dt */
  function drive(ai, me, w, dt) {
    const o = ai.order, T = ai.tgt; res.vx = res.vz = res.spd = 0; res.stance = o.stance; res.pitch = 0;
    if (ai.lod < 2) Com.update(ai, me, w, dt, o.shoot || o.suppress); else ai.aim.fire = false;
    if (o.strafe && T) {
      ai.dodgeT -= dt; ai.crouchT -= dt;
      if (ai.dodgeT <= 0) { ai.dodgeT = U.rr(.45, 1.1); ai.dodge = -ai.dodge; if (Math.random() < .3) ai.crouchT = U.rr(.4, .9); }
      const dx = T.x - me.pos.x, dz = T.z - me.pos.z, l = Math.hypot(dx, dz) || 1, back = l < 5 ? -.5 : 0;
      let x = -dz / l * ai.dodge + dx / l * back, z = dx / l * ai.dodge + dz / l * back;
      if (w.blocked(me.pos.x + x, me.pos.z + z)) { ai.dodge = -ai.dodge; x = -x; z = -z; }
      const n = Math.hypot(x, z) || 1; res.vx = x / n; res.vz = z / n; res.spd = o.spd; if (ai.crouchT > 0) res.stance = 'crouch';
    } else if (o.go && Math.hypot(o.gx - me.pos.x, o.gz - me.pos.z) > .35) {
      const s = Nav.steer(ai, me, w, o.gx, o.gz, dt); res.vx = s[0]; res.vz = s[1]; res.spd = o.spd * s[2];
    } else if (me.healT <= 0) { const s = Nav.apart(ai, me, w); if (s) { res.vx = s[0]; res.vz = s[1]; res.spd = 2.5; } }
    const eye = T && ai.lod < 2 && (T.vis || ai.aim.on > 0) && (ai.state !== 'HEAL_REPOSITION' || T.vis);
    const want = eye || o.suppress ? ai.aim.yaw : o.face !== null ? o.face : res.spd > .3 ? U.yawTo(res.vx, res.vz) + (T ? 0 : scan(ai, w)) : me.yaw + scan(ai, w) * dt;
    res.yaw = Com.turn(me.yaw, want, dt); res.locked = !!eye || o.suppress; if (res.locked) res.pitch = ai.aim.pitch;
    return res;
  }

  /** Bot longe de todos: briga com outro bot só na conta, sem raio nem mira. Devolve em quem acertou, ou null.
   * @param {Brain} ai @param {BotBody} me @param {World} w @param {number} dt @returns {Ent|null} */
  function farFight(ai, me, w, dt) {
    ai.farT -= dt; if (ai.farT > 0 || me.armed === false) return null; ai.farT = U.rr(.7, 1.1);
    let b = null, bd = C.BOT_VS_BOT;
    for (const e of w.ents) { if (e.human || e.sq === ai.sq || e.id === ai.id) continue; const d = Math.hypot(e.x - me.pos.x, e.z - me.pos.z); if (d < bd) { bd = d; b = e; } }
    return b && w.line(me.pos.x, me.pos.z, b.x, b.z) && Math.random() < .75 ? b : null;
  }

  function reset() { Per.reset(); Nav.reset(); Sq.reset(); }
  RZ.Brain = { create, think, drive, farFight, reset };
})(typeof window !== 'undefined' ? window : globalThis);
