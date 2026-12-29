// @ts-check
/* RED ZONE MOBILE: mira e gatilho.
   O bot não "sorteia" acerto: ele aponta a arma com erro humano e a bala segue em linha reta.
   Este módulo só diz PARA ONDE aponta e SE aperta o gatilho; quem confere parede e dano é o jogo. */
(function (root) {
  'use strict';
  const RZ = root.RZBots, U = RZ.util, C = RZ.CONFIG;

  /** @returns {Aim} */
  const create = () => ({ id: null, react: 0, sig: C.AIM_START, ex: 0, ey: 0, pvx: 0, pvz: 0, on: 0, burst: 0, pause: 0, lastShot: -9, yaw: 0, pitch: 0, fire: false, x: 0, y: 0, z: 0 });

  /** Ritmo de tiro para a distância. @param {number} d */
  const rhythm = d => { for (const r of C.BURST) if (d <= r[0]) return r; return C.BURST[C.BURST.length - 1]; };

  /** Vira o corpo sem passar do limite de um pulso humano (nunca 180 graus de uma vez).
   * @param {number} yaw @param {number} want @param {number} dt */
  function turn(yaw, want, dt) {
    const e = U.wrap(want - yaw), m = C.TURN_MAX * U.RAD * dt;
    return U.wrap(yaw + U.clamp(e * Math.min(1, dt * 11), -m, m));
  }

  /** Onde o bot ACHA que o alvo está: ele enxerga com atraso e tenta prever o movimento (também de carro).
   *  Quem muda de direção na hora certa engana a previsão. @param {Aim} a @param {Ent} e @param {number} d */
  function lead(a, e, d) {
    const t = C.AIM_LAG + (C.BULLET_SPEED > 0 ? d / C.BULLET_SPEED : 0);
    a.x = e.x - e.vx * C.AIM_LAG + a.pvx * t; a.z = e.z - e.vz * C.AIM_LAG + a.pvz * t;
    a.y = e.y + (e.veh ? 1.2 : e.stance === 'prone' ? .3 : e.stance === 'crouch' ? .85 : 1.2);
  }

  /** Um passo de mira. Roda a cada quadro, mas só para quem está em combate.
   * @param {Brain} ai @param {BotBody} me @param {World} w @param {number} dt @param {boolean} may o plano e o esquadrão liberam atirar */
  function update(ai, me, w, dt, may) {
    const a = ai.aim, T = ai.tgt, e = T && w.byId.get(T.id); a.fire = false;
    if (!T || !e) { a.id = null; a.on = 0; return; }
    const dx0 = e.x - me.pos.x, dz0 = e.z - me.pos.z, d = Math.hypot(dx0, dz0) || .01;

    if (T.vis) {
      if (a.id !== T.id || a.on <= 0) {                               // acabou de ver: reage e começa com a mira aberta
        a.react = U.rr(C.REACT[0], C.REACT[1]) * (d < 8 ? .75 : 1);
        a.sig = Math.max(a.id === T.id ? a.sig : 0, C.AIM_START); a.pvx = a.pvz = 0; a.burst = 0; a.pause = 0; a.id = T.id;
        a.ex = U.gauss() * a.sig; a.ey = U.gauss() * a.sig * .6;
      }
      a.on = .35;                                                     // piscada atrás de um poste não zera a mira
      const k = Math.min(1, dt / .28); a.pvx += (e.vx - a.pvx) * k; a.pvz += (e.vz - a.pvz) * k;
      lead(a, e, d);
    } else {
      a.on -= dt;
      if (a.id !== T.id) { a.id = T.id; a.sig = C.AIM_START; a.burst = 0; a.pause = 0; }
      a.x = T.x; a.y = T.y + 1.1; a.z = T.z;                          // só a última posição conhecida
    }
    if (a.react > 0) a.react -= dt;

    // erro da mira: firma com o tempo; abre com recuo, corrida própria, alvo cruzando e dor
    const ang = Math.abs(e.vx * dz0 - e.vz * dx0) / (d * d) / U.RAD;
    const want = C.AIM_BEST + (me.hspeed > 1 ? .45 : 0) + (me.onGround ? 0 : 1.6) + Math.min(2.4, ang * C.AIM_TRACK) + (w.now - ai.hurtT < .35 ? .7 : 0) - (me.stance !== 'stand' ? .12 : 0);
    if (a.react <= 0) a.sig += (want - a.sig) * Math.min(1, dt / C.AIM_SETTLE);
    const q = Math.min(1, dt / .3), g = Math.sqrt(2 * q);             // tremor suave, não um pulo por tiro
    a.ex += -a.ex * q + U.gauss() * a.sig * g * .7; a.ey += -a.ey * q + U.gauss() * a.sig * .6 * g * .7;

    const dx = a.x - me.pos.x, dz = a.z - me.pos.z, dd = Math.hypot(dx, dz) || .01;
    a.yaw = U.yawTo(dx, dz); a.pitch = Math.atan2(a.y - (me.pos.y + 1.4), dd);

    // gatilho: mesmas travas de um jogador (cadência, pente, recarga) + reação + rajada
    if (a.pause > 0) { a.pause -= dt; return; }
    const W = w.weapon(me);
    if (!may || a.react > 0 || me.armed === false || me.reloadT > 0 || me.healT > 0 || me.ammo <= 0) return;
    if (!T.vis && !ai.order.suppress) return;
    if (Math.abs(U.wrap(a.yaw - me.yaw)) > 4 * U.RAD) return;         // ainda está virando
    if (w.now - a.lastShot < W.int) return;
    a.fire = true;
  }

  /** O jogo confirma que o tiro saiu: soma recuo e controla a rajada. @param {Brain} ai @param {number} d @param {number} now */
  function fired(ai, d, now) {
    const a = ai.aim, r = rhythm(d); a.lastShot = now; a.sig = Math.min(C.AIM_START * 1.3, a.sig + C.AIM_PER_SHOT);
    if (a.burst <= 0) a.burst = Math.round(U.rr(r[1], r[2]));
    if (--a.burst <= 0) a.pause = U.rr(r[3], r[4]);
  }

  /** Desvio final do tiro, em radianos [lado, altura]. @param {Aim} a @param {number} spread @returns {number[]} */
  const off = [0, 0];
  function error(a, spread) { const s = spread / 2; off[0] = a.ex * U.RAD + U.gauss() * s; off[1] = a.ey * U.RAD + U.gauss() * s; return off; }

  /** A bala (reta) passa pelo corpo? 0 = não, 1 = corpo, 2 = cabeça. Usa o tamanho do boneco, igual para todos.
   * @param {number[]} o origem @param {number[]} v direção unitária @param {Ent} e @returns {{zone: 0|1|2, dist: number}} */
  const res = { zone: /** @type {0|1|2} */(0), dist: 0 };
  function hitTest(o, v, e) {
    res.zone = 0; res.dist = 0;
    const st = e.stance, top = e.veh ? 1.9 : st === 'prone' ? .45 : st === 'crouch' ? 1.05 : 1.45, r = e.veh ? 1.25 : .27, bot = Math.min(.25, top - .1);
    const hor = v[0] * v[0] + v[2] * v[2]; if (hor < 1e-6) return res;
    const dx = e.x - o[0], dz = e.z - o[2], t = (dx * v[0] + dz * v[2]) / hor; if (t <= 0) return res;
    const mx = v[0] * t - dx, mz = v[2] * t - dz, side = Math.hypot(mx, mz), h = o[1] + v[1] * t - e.y;
    res.dist = t;
    if (!e.veh && st !== 'prone' && Math.hypot(side, h - (top + .2)) < .14) res.zone = 2;
    else if (side < r && h > bot - .1 && h < top + .05) res.zone = 1;
    return res;
  }

  RZ.Combat = { create, turn, lead, update, fired, error, hitTest, rhythm };
})(typeof window !== 'undefined' ? window : globalThis);
