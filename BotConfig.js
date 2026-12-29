// @ts-check
/* RED ZONE MOBILE: ajustes da IA dos bots. Tudo o que é número de "dificuldade" fica aqui.
   Distâncias em metros, tempos em segundos, ângulos em graus. */
(function (root) {
  'use strict';
  const RZ = root.RZBots = root.RZBots || {};

  RZ.CONFIG = {
    ENABLE_BOT_AI: true,       // false = volta para a IA antiga, sem mexer em mais nada
    ENABLE_BOT_DEBUG: false,   // true = etiqueta em cima dos bots com estado, alvo, cobertura e motivo

    // ---- ritmo das decisões ----
    TICK_NEAR: 12,             // decisões por segundo perto de um jogador real
    TICK_MID: 6,
    TICK_FAR: 2,               // longe de todo mundo: só anda, sem raio de visão nem mira
    LOD_NEAR: 90,
    LOD_MID: 180,
    RAYS_PER_FRAME: 14,        // teto de raios de visão por quadro, somando todos os bots

    // ---- visão e audição ----
    VIEW: 75,                  // mesmo alcance da IA antiga
    FOV: 120,
    CLOSE_SENSE: 5,            // tão perto que percebe mesmo de costas
    NOTICE_BASE: .10,          // tempo para notar alguém = base + distância * por metro
    NOTICE_PER_M: .008,
    MEMORY: 8,                 // esquece o alvo depois disso
    SOUND: {                   // raio em que se ouve e quanto tempo o som "vale"
      shot: { r: 95, life: 5 }, boom: { r: 120, life: 6 }, vehicle: { r: 60, life: 2 }, step: { r: 16, life: 1.5 }
    },
    HEAR_ERROR: .14,           // erro da posição ouvida, por metro de distância

    // ---- decisão ----
    HEAL_HP: .35,              // abaixo de 35% de vida: recuar e curar
    FLANK_MIN: 35, FLANK_MAX: 70,
    BOT_VS_BOT: 28,            // bots só brigam entre si de perto, para a partida durar
    THIRD_MIN: 22, THIRD_MAX: 95,
    THIRD_QUIET: 1.6,          // silêncio depois do tiroteio antes de entrar

    // ---- combate humano ----
    REACT: [.26, .46],         // atraso de reação ao ver o alvo
    TURN_MAX: 235,             // giro máximo por segundo (180 graus leva no mínimo 0,77 s)
    AIM_LAG: .2,               // a mira segue o alvo com este atraso e tenta prever
    AIM_START: 3.0,            // erro ao começar a atirar...
    AIM_BEST: .34,             // ...e o melhor que ele consegue depois de firmar a mira
    AIM_SETTLE: .6,
    AIM_PER_SHOT: .07,          // recuo: cada tiro da rajada abre a mira
    AIM_TRACK: .035,           // alvo correndo de lado: erro extra por grau/segundo
    BULLET_SPEED: 0,           // 0 = tiro instantâneo, igual ao dos jogadores
    // ritmo por distância: [até quantos metros, tiros min, tiros max, pausa min, pausa max]
    BURST: [[12, 5, 9, .18, .38], [35, 4, 7, .28, .55], [1e9, 3, 5, .35, .7]],
    MAX_SHOOTERS: 3,           // no máximo 3 bots atirando no mesmo jogador ao mesmo tempo

    // ---- esquadrão ----
    SQUAD_SIZE: 2,             // 1 = todo bot sozinho
    SHARE_DELAY: .5,           // tempo para avisar o parceiro
    SPACING: 3
  };

  /** Números pequenos usados por todos os módulos. */
  RZ.util = {
    /** @param {number} v @param {number} a @param {number} b */
    clamp: (v, a, b) => v < a ? a : v > b ? b : v,
    /** @param {number} a */
    wrap: a => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; },
    /** @param {number} a @param {number} b */
    rr: (a, b) => a + Math.random() * (b - a),
    /** ruído com média 0 e desvio 1 (aproximado) */
    gauss: () => (Math.random() + Math.random() + Math.random() + Math.random() - 2) * 1.73,
    /** direção para onde o boneco olha @param {number} dx @param {number} dz */
    yawTo: (dx, dz) => Math.atan2(-dx, -dz),
    RAD: Math.PI / 180
  };
})(typeof window !== 'undefined' ? window : globalThis);
