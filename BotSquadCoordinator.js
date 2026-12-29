// @ts-check
/* RED ZONE MOBILE: trabalho em dupla.
   Divide papéis (um segura o ângulo, o outro dá a volta), passa informação com atraso
   e limita quantos bots atiram no mesmo jogador ao mesmo tempo. */
(function (root) {
  'use strict';
  const RZ = root.RZBots, U = RZ.util, C = RZ.CONFIG, P = RZ.Perception;
  /** @type {Map<number, {nextT: number, focus: EntId|null, focusT: number}>} */ const squads = new Map();
  /** quem está atirando em cada jogador @type {Map<EntId, Map<EntId, number>>} */ const shooters = new Map();

  /** @param {number} index número do bot */
  const squadOf = index => Math.floor(index / Math.max(1, C.SQUAD_SIZE));

  /** Vaga para atirar neste alvo. Contra bots não há limite. @param {Brain} ai @param {Ent} e @param {number} now */
  function mayShoot(ai, e, now) {
    if (!e.human) return true;
    let m = shooters.get(e.id); if (!m) shooters.set(e.id, m = new Map());
    if (!m.has(ai.id)) {
      let n = 0; for (const [k, t] of m) t < now ? m.delete(k) : n++;
      if (n >= C.MAX_SHOOTERS) return false;
    }
    m.set(ai.id, now + 1.2); return true;
  }

  /** @param {Brain[]} team cérebros vivos do esquadrão @param {World} w */
  function update(team, w) {
    if (!team.length) return;
    const now = w.now, id = team[0].sq; let S = squads.get(id);
    if (!S) squads.set(id, S = { nextT: 0, focus: null, focusT: -9 });
    if (now < S.nextT) return; S.nextT = now + .4;
    if (team.length === 1) { team[0].role = 'solo'; return; }

    // quem está vendo alguém avisa: o parceiro recebe a posição aproximada, com atraso
    /** @type {Brain|null} */ let spot = null; let c = /** @type {Contact|null} */(null);
    for (const a of team) if (a.tgt && a.tgt.vis && (!c || a.tgt.id === S.focus)) { spot = a; c = a.tgt; }
    if (!spot || !c) { if (now - S.focusT > 6) { S.focus = null; for (const a of team) a.role = 'solo'; } return; }
    if (S.focus !== c.id) { S.focus = c.id; S.focusT = now; }
    if (now - S.focusT < C.SHARE_DELAY) return;
    const e = w.byId.get(c.id); if (!e) return;
    for (const a of team) if (a !== spot) {
      const p = w.byId.get(a.id); if (p && Math.hypot(p.x - e.x, p.z - e.z) < 95) P.rough(a, e, 2, 'mate', now);
    }
    // papéis: quem tem cobertura e visão segura; os outros vão um para cada lado
    let hold = spot;
    for (const a of team) if (a.tgt && a.tgt.id === c.id && a.tgt.vis && a.cover && !hold.cover) hold = a;
    let side = hold.side;
    for (const a of team) {
      if (a === hold) { a.role = 'hold'; continue; }
      a.role = 'flank'; a.side = side = -side;
    }
  }

  function reset() { squads.clear(); shooters.clear(); }
  RZ.Squad = { squadOf, mayShoot, update, reset, shooters };
})(typeof window !== 'undefined' ? window : globalThis);
