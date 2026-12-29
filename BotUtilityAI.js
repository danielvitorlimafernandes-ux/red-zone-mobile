// @ts-check
/* RED ZONE MOBILE: o que o bot QUER fazer.
   Cada ação ganha uma nota de 0 a 1 e a maior vence. Todas as regras de emboscada estão nesta tabela. */
(function (root) {
  'use strict';
  const RZ = root.RZBots, U = RZ.util, C = RZ.CONFIG, P = RZ.Perception;
  /** @type {BotState[]} */
  const STATES = ['PATROL_LOOT', 'ROTATE_ZONE', 'ENGAGE_FLANK', 'PEEK_SHOOT', 'HEAL_REPOSITION', 'THIRD_PARTY'];

  /** Quem vale mais a pena atacar: visível, perto, machucado, sem colete ou distraído com outra pessoa.
   * @param {Brain} ai @param {BotBody} me @param {World} w */
  function chooseTarget(ai, me, w) {
    let best = null, bs = .12;
    for (const c of ai.contacts) {
      const e = w.byId.get(c.id); if (!e || c.knowT < 0) continue;
      const d = Math.hypot(c.x - me.pos.x, c.z - me.pos.z), age = w.now - c.knowT;
      if (!e.human && d > C.BOT_VS_BOT * 1.4 && ai.hurtBy !== e.id) continue;
      let s = 1 / (1 + d / 25) - age * .06;
      if (c.vis) {                                                    // só avalia vida e distração de quem está vendo
        s += .35 + .25 * (1 - e.hp) + .2 * (1 - e.shield);
        if (e.busy || (e.fighting && e.fighting !== ai.id)) s += .22;
      }
      if (ai.hurtBy === c.id && w.now - ai.hurtT < 3) s += .3;
      if (ai.tgt === c) s += .15;                                     // não fica trocando de alvo à toa
      if (!e.human) s *= .8;
      if (s > bs) { bs = s; best = c; }
    }
    if (best !== ai.tgt) { ai.tgt = best; ai.tgtT = w.now; ai.cover = null; ai.flank = null; ai.flankDoneT = -99; }
  }

  /** Quanto falta para a zona pegar este bot: 0 tranquilo, 1 já está no gás. @param {BotBody} me @param {World} w */
  function zoneUrgency(me, w) {
    const Z = w.zone; if (!Z.on) return 0;
    if (Math.hypot(me.pos.x - Z.cx, me.pos.z - Z.cz) > Z.r - 4) return 1;
    if (Z.end) return 0;
    const out = Math.hypot(me.pos.x - Z.nx, me.pos.z - Z.nz) - (Z.nr - 5); if (out <= 0) return 0;
    if (Z.closing) return .85;
    return U.clamp(1 - (Z.t - out / 4.5) / 35, 0, .85);
  }

  /** @param {Brain} ai @param {BotBody} me @param {World} w */
  function decide(ai, me, w) {
    chooseTarget(ai, me, w);
    const now = w.now, T = ai.tgt, e = T && w.byId.get(T.id), S = ai.scores, hp = me.hp / me.maxHp;
    const d = T ? Math.hypot(T.x - me.pos.x, T.z - me.pos.z) : 1e9, seen = T ? now - T.seenT : 99, hot = now - ai.hurtT;
    const zu = zoneUrgency(me, w), danger = T && (T.vis || seen < 3) || hot < 3;
    let why = '';

    S.PATROL_LOOT = me.armed === false ? .92 : ai.heard && !T ? .4 : .25;
    S.ROTATE_ZONE = zu >= 1 ? (T && T.vis && d < 12 ? .8 : .97) : zu * .95;
    S.HEAL_REPOSITION = me.healT > 0 ? 1 : hp < C.HEAL_HP ? (me.meds > 0 ? .95 : danger ? .78 : 0) : hp < .75 && me.meds > 0 && !danger && !T ? .5 : 0;
    if (T && e && me.armed !== false) {
      const distracted = e.fighting && e.fighting !== ai.id || e.busy;
      S.PEEK_SHOOT = T.vis ? .72 + (d < 14 ? .15 : 0) + (ai.cover ? .06 : 0) : seen < 3.5 ? .56 : .3;
      let f = d > 11 && d < 65 ? .5 : 0;
      if (f) {
        if (T.src !== 'eye' || seen > 1.2) f += .14;                  // ouviu ou perdeu de vista: dá a volta
        if (distracted) f += .16;
        if (ai.role === 'flank') f += .2; else if (ai.role === 'hold') f -= .25;
        if (!ai.cover && T.vis) f += .1;                              // sem cobertura não encara de frente
        if (hot < 1.2) f -= .15;
        if (now - ai.flankDoneT < 9) f -= .35;
      }
      S.ENGAGE_FLANK = Math.max(0, f);
    } else S.PEEK_SHOOT = S.ENGAGE_FLANK = 0;
    const F = !T && hot > 4 && hp > .6 && me.armed !== false ? P.fightNear(ai, me, w) : null;
    S.THIRD_PARTY = F ? .6 : 0;

    if (S[ai.state] < .9 && S[ai.state] > 0) S[ai.state] += now - ai.stateT < .8 ? .2 : .08; // termina o que começou
    /** @type {BotState} */ let win = 'PATROL_LOOT';
    for (const k of STATES) if (S[k] > S[win]) win = k;

    if (win === 'HEAL_REPOSITION') why = me.healT > 0 ? 'curando' : hp < C.HEAL_HP ? 'vida em ' + Math.round(hp * 100) + '%' : 'sem perigo, completa a vida';
    else if (win === 'ROTATE_ZONE') why = zu >= 1 ? 'fora da zona' : 'zona vai fechar';
    else if (win === 'THIRD_PARTY') why = 'ouviu tiroteio de outros';
    else if (win === 'PATROL_LOOT') why = me.armed === false ? 'sem arma' : ai.heard ? 'investigar som: ' + ai.heard.kind : 'patrulha';
    else if (T && e) why = (T.vis ? 'vendo' : T.src === 'ear' ? 'ouviu' : T.src === 'mate' ? 'parceiro avisou' : T.src === 'pain' ? 'levou tiro' : 'perdeu de vista')
      + (e.fighting && e.fighting !== ai.id ? ', alvo distraído' : '') + (T.vis && e.shield < .1 ? ', alvo sem colete' : '') + (win === 'ENGAGE_FLANK' ? ', flanco' : '');

    if (win !== ai.state) {
      ai.state = win; ai.stateT = now; ai.goal = null; ai.phase = 'hide'; ai.phaseT = 0;
      if (C.ENABLE_BOT_DEBUG) { ai.log.push(now.toFixed(1) + ' ' + win + ' (' + why + ')'); if (ai.log.length > 12) ai.log.shift(); }
    }
    ai.reason = why;
    return F;
  }

  RZ.Utility = { STATES, decide, chooseTarget, zoneUrgency };
})(typeof window !== 'undefined' ? window : globalThis);
