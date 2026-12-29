/* RED ZONE MOBILE: KIT ARCANJO (arte do dono do jogo). Roupa da Thay, roupa do Mayk e prancha voadora.
   Tudo é montado aqui, em cima do esqueleto que já existe: a roupa copia os pesos do corpo e mede o corpo para nunca entrar na pele.
   Uso pelo jogo: KitArcanjo.dress(R, D, 'thaylla'|'mayk', pele) -> malhas; KitArcanjo.board() -> prancha; KitArcanjo.tick(dt) -> relógio das luzes. */
(function (root) {
'use strict';
const PI = Math.PI, P2 = PI * 2, TIME = { value: 0 };
const cl = (v, a, b) => v < a ? a : v > b ? b : v, mix = (a, b, t) => a + (b - a) * t;
const sm = (a, b, x) => { x = cl((x - a) / (b - a), 0, 1); return x * x * (3 - 2 * x); };
// tabela [[x, a, b, ...], ...] com passagem suave entre as linhas; x cresce
const tab = (K, x) => { let i = 0; while (i < K.length - 2 && x > K[i + 1][0]) i++; const a = K[i], b = K[i + 1], k = cl((x - a[0]) / (b[0] - a[0]), 0, 1); return a.map((v, j) => v + (b[j] - v) * k); };
const COL = { white: '#e4e8f0', shade: '#b9c1d0', blue: '#273f74', blueD: '#182c5c', navy: '#14213f', gold: '#d3a045', goldD: '#8d6322', cyan: '#3fdcff', ice: '#c6f8ff', dark: '#1b1d24', dark2: '#2a2d36', tan: '#a5793a', tanD: '#7c5726' };

// =====================================================================================
// Pintura: desenha em METROS sobre a folha de textura, então nada sai esticado
// =====================================================================================
const AW = 2048, AH = 1024;
const REG = { J: [0, 0, 1024, 512], S: [1024, 0, 512, 512], T: [1536, 0, 512, 512], P: [0, 512, 1024, 512], C: [1024, 512, 512, 256], H: [1536, 512, 256, 512], K: [1024, 768, 256, 256], W: [1960, 960, 64, 64] };
const uvOf = (r, u, v) => { const q = REG[r]; return [(q[0] + 1.5 + cl(u, 0, 1) * (q[2] - 3)) / AW, 1 - (q[1] + 1.5 + cl(v, 0, 1) * (q[3] - 3)) / AH]; };
function region(g, r, ax, ay, w, h, turn) { // canto (ax, ay) = lado esquerdo e topo em metros; y para cima
  const q = REG[r]; g.save(); g.beginPath(); g.rect(q[0], q[1], q[2], q[3]); g.clip();
  if (turn) g.setTransform(0, q[3] / w, -q[2] / h, 0, q[0] + ay * q[2] / h, q[1] - ax * q[3] / w);
  else g.setTransform(q[2] / w, 0, 0, -q[3] / h, q[0] - ax * q[2] / w, q[1] + ay * q[3] / h);
}
const poly = (g, P, close) => { g.beginPath(); P.forEach((p, i) => i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1])); if (close) g.closePath(); };
const fill = (g, P, c) => { poly(g, P, 1); g.fillStyle = c; g.fill(); };
const line = (g, P, w, c, close) => { poly(g, P, close); g.lineWidth = w; g.strokeStyle = c; g.lineJoin = 'round'; g.lineCap = 'round'; g.stroke(); };
const trim = (g, P, w, close) => { line(g, P, w * 1.55, 'rgba(20,24,40,.55)', close); line(g, P, w, COL.gold, close); line(g, P, w * .35, '#f3d58b', close); };
const stitch = (g, P, c = 'rgba(70,80,105,.55)') => { line(g, P, .0012, c); g.setLineDash([.005, .003]); line(g, P.map(p => [p[0] + .004, p[1]]), .001, c); g.setLineDash([]); };
// uma pena: base, direção, comprimento, largura e curva
function plume(g, x, y, a, l, w, bend = 0, o = {}) {
  const c = Math.cos(a), s = Math.sin(a), p = (u, v) => [x + c * u - s * v, y + s * u + c * v], tip = p(l, bend * l), A = p(l * .35, w + bend * l * .1), B = p(l * .78, w * .75 + bend * l * .6), C = p(l * .72, -w * .55 + bend * l * .6), E = p(l * .3, -w * .7 + bend * l * .1);
  g.beginPath(); g.moveTo(x, y); g.bezierCurveTo(...A, ...B, ...tip); g.bezierCurveTo(...C, ...E, x, y); g.closePath();
  const G = g.createLinearGradient(x, y, tip[0], tip[1]); G.addColorStop(0, o.c0 || '#1593cf'); G.addColorStop(.5, o.c1 || '#38cdfb'); G.addColorStop(1, o.c2 || '#a8f3ff');
  g.lineWidth = o.lw || .0028; g.strokeStyle = o.st || '#0e4f86'; g.lineJoin = 'round'; g.stroke(); g.fillStyle = G; g.fill();
  line(g, [p(l * .08, 0), p(l * .5, bend * l * .28), p(l * .86, bend * l * .8)], (o.lw || .0028) * .38, 'rgba(235,253,255,.8)');
}
// asa desenhada: penas saindo de uma linha curva (S = pontos da linha, da raiz para a ponta)
function wingArt(g, S, n, len, wid, a0, a1, bend, o) {
  const at = t => { const k = t * (S.length - 1), i = Math.min(S.length - 2, k | 0), f = k - i; return [mix(S[i][0], S[i + 1][0], f), mix(S[i][1], S[i + 1][1], f)]; };
  for (let layer = 0; layer < 2; layer++) for (let i = 0; i < n; i++) { const t = i / (n - 1), p = at(t), L = len(t) * (layer ? .55 : 1); plume(g, p[0], p[1], mix(a0, a1, t), L, wid * (layer ? .85 : 1) * (.7 + .3 * L / len(1)), bend, o); }
}
const star4 = (g, x, y, w, h, c0 = '#eaffff', c1 = '#39d2ff') => { const G = g.createRadialGradient(x, y, 0, x, y, h); G.addColorStop(0, c0); G.addColorStop(.5, c1); G.addColorStop(1, '#1b8fd0'); const P = []; for (let i = 0; i < 8; i++) { const a = i * PI / 4, r = i % 2 ? .28 : 1; P.push([x + Math.sin(a) * w * r, y + Math.cos(a) * h * r]); } line(g, P, h * .09, '#0e4f86', 1); fill(g, P, G); };

function sheet(who, G) {
  const c = document.createElement('canvas'); c.width = AW; c.height = AH; const g = c.getContext('2d'), her = who === 'thaylla';
  g.fillStyle = COL.white; g.fillRect(0, 0, AW, AH); g.fillStyle = '#fff'; g.fillRect(1940, 940, 108, 84);
  const cloth = (r, col, n = 420) => { const q = REG[r]; g.save(); g.setTransform(1, 0, 0, 1, 0, 0); g.beginPath(); g.rect(...q); g.clip(); g.fillStyle = col; g.fillRect(...q); g.globalAlpha = .035; for (let i = 0; i < n; i++) { g.fillStyle = i % 2 ? '#000' : '#fff'; const s = 8 + (i * 37 % 60); g.beginPath(); g.ellipse(q[0] + (i * 7919 % q[2]), q[1] + (i * 104729 % q[3]), s, s * .3, i, 0, 7); g.fill(); } g.restore(); };

  // ---------- jaqueta: x = ângulo * raio médio, y = altura ----------
  const jr = G.jr, W = P2 * jr, y0 = G.jy[0], y1 = G.jy[1], X = a => a * jr, both = f => { f(a => X(a), 1); f(a => W - X(a), -1); };
  cloth('J', COL.white); region(g, 'J', 0, y1, W, y1 - y0);
  { const S = g.createLinearGradient(0, y1, 0, y0); S.addColorStop(0, 'rgba(120,135,170,0)'); S.addColorStop(1, 'rgba(110,125,160,.28)'); g.fillStyle = S; g.fillRect(0, y0, W, y1 - y0); }
  if (her) {
    both((x, s) => {
      // pala azul: desce em ponta no meio das costas e sobe na frente, com friso dourado
      const E = [[x(.20), 1.352], [x(.50), 1.318], [x(.80), 1.348], [x(1.18), 1.362], [x(1.60), 1.345], [x(2.15), 1.315], [x(2.62), 1.252], [x(PI), 1.205]];
      const B = g.createLinearGradient(0, 1.48, 0, 1.2); B.addColorStop(0, '#2c4f9a'); B.addColorStop(1, '#1c3468'); fill(g, [[x(0), 1.6], ...[[x(0), 1.36]], ...E, [x(PI), 1.6]], B);
      trim(g, E, .0075);
      wingArt(g, [[x(.50), 1.350], [x(.62), 1.362], [x(.78), 1.380]], 5, t => .036 + .028 * t, .0125, s > 0 ? .1 : PI - .1, s > 0 ? .8 : PI - .8, .1 * s);
      // recorte e bolso inclinado
      stitch(g, [[x(.62), 1.315], [x(.78), 1.24], [x(.74), 1.15]]); stitch(g, [[x(1.75), 1.33], [x(1.72), 1.15]]); stitch(g, [[x(2.45), 1.27], [x(2.3), 1.15]]);
      const k = [[x(.66), 1.262], [x(.70), 1.268], [x(.94), 1.190], [x(.90), 1.184]]; line(g, k, .006, 'rgba(20,30,60,.6)', 1); fill(g, k, COL.blue); line(g, [[x(.69), 1.258], [x(.91), 1.192]], .0016, '#6f8fd6');
    });
    // emblema das costas: lança dourada com cristal e asas de luz
    const m = X(PI); for (const s of [1, -1]) { wingArt(g, [[m + s * .012, 1.268], [m + s * .030, 1.300], [m + s * .058, 1.338], [m + s * .078, 1.372]], 7, t => .056 + .036 * t, .0155, s > 0 ? -.25 : PI + .25, s > 0 ? .95 : PI - .95, .10 * s); }
    const L = [[m, 1.425], [m + .016, 1.375], [m + .009, 1.352], [m + .021, 1.325], [m + .007, 1.292], [m, 1.222], [m - .007, 1.292], [m - .021, 1.325], [m - .009, 1.352], [m - .016, 1.375]];
    line(g, L, .008, '#0f1c44', 1); const A = g.createLinearGradient(m - .02, 0, m + .02, 0); A.addColorStop(0, '#8d6322'); A.addColorStop(.45, '#f3d58b'); A.addColorStop(.55, '#d3a045'); A.addColorStop(1, '#7c5520'); fill(g, L, A); star4(g, m, 1.332, .009, .030);
  } else {
    both((x, s) => {
      // lateral azul com friso dourado em degrau
      const E = [[x(1.02), 1.0], [x(1.02), 1.115], [x(.90), 1.150], [x(.98), 1.235], [x(1.22), 1.285], [x(1.30), 1.345], [x(1.9), 1.345], [x(2.02), 1.27], [x(2.28), 1.235], [x(2.22), 1.12], [x(2.30), 1.0]];
      const B = g.createLinearGradient(0, 1.35, 0, 1.03); B.addColorStop(0, '#2c4f9a'); B.addColorStop(1, '#1c3468'); fill(g, E, B); trim(g, E.slice(0, 5), .0075); trim(g, E.slice(7), .0065);
      line(g, [[x(.86), 1.075], [x(1.00), 1.150]].map(p => [p[0], p[1]]), .010, 'rgba(20,24,40,.5)'); line(g, [[x(.86), 1.075], [x(1.00), 1.150]], .0062, COL.gold);
      stitch(g, [[x(.36), 1.40], [x(.62), 1.36], [x(.95), 1.42]]); stitch(g, [[x(.42), 1.25], [x(.78), 1.215], [x(.88), 1.16]]); stitch(g, [[x(2.3), 1.24], [x(2.42), 1.33], [x(2.2), 1.43]]);
      // asa de luz no peito
      wingArt(g, [[x(.42), 1.262], [x(.43), 1.290], [x(.47), 1.318], [x(.54), 1.340]], 7, t => .050 + .046 * t, .0165, s > 0 ? -.35 : PI + .35, s > 0 ? .85 : PI - .85, .12 * s);
    });
    const m = X(PI);
    // brasão das costas: arco e penas douradas com cristal aceso
    const gd = { c0: '#8d6322', c1: '#d3a045', c2: '#f6dfa0', st: '#5a3d12' };
    for (const s of [1, -1]) { wingArt(g, [[m + s * .010, 1.198], [m + s * .020, 1.232], [m + s * .034, 1.262], [m + s * .050, 1.285]], 5, t => .044 + .030 * t, .0150, s > 0 ? .30 : PI - .30, s > 0 ? .85 : PI - .85, .14 * s, gd);
      const Q = [[m + s * .012, 1.300], [m + s * .034, 1.330], [m + s * .052, 1.375], [m + s * .058, 1.425], [m + s * .044, 1.392], [m + s * .026, 1.352], [m + s * .006, 1.332]]; line(g, Q, .006, 'rgba(60,40,10,.8)', 1); fill(g, Q, COL.gold); line(g, [Q[0], Q[1], Q[2], Q[3]], .0022, '#f6dfa0'); }
    const L = [[m, 1.430], [m + .012, 1.388], [m + .007, 1.366], [m + .024, 1.318], [m + .011, 1.280], [m, 1.158], [m - .011, 1.280], [m - .024, 1.318], [m - .007, 1.366], [m - .012, 1.388]]; line(g, L, .010, COL.goldD, 1); line(g, L, .006, COL.gold, 1);
    const A = g.createLinearGradient(m - .024, 0, m + .024, 0); A.addColorStop(0, '#2bbdf0'); A.addColorStop(.49, '#9af1ff'); A.addColorStop(.51, '#46d8ff'); A.addColorStop(1, '#1a9fdc'); fill(g, L, A); star4(g, m, 1.318, .014, .036, '#fff', '#a5f4ff');
  }
  g.restore();

  // ---------- manga: x = ângulo * .062 (0 = lado de fora), y = -distância do ombro ----------
  cloth('S', COL.white); const sr = .062, SW = P2 * sr, SL = G.sl; region(g, 'S', -SW / 2, 0, SW, SL);
  { const S = g.createLinearGradient(0, 0, 0, -SL); S.addColorStop(0, 'rgba(120,135,170,0)'); S.addColorStop(1, 'rgba(110,125,160,.25)'); g.fillStyle = S; g.fillRect(-SW / 2, -SL, SW, SL); }
  if (her) {
    const E = [[-.21, -.085], [-.10, -.085], [-.045, -.100], [0, -.128], [.045, -.100], [.10, -.085], [.21, -.085]]; fill(g, [[-.21, .1], ...E, [.21, .1]], '#28488c'); trim(g, E, .007);
    for (const s of [1, -1]) wingArt(g, [[s * .006, -.098], [s * .016, -.075], [s * .030, -.050]], 5, t => .030 + .022 * t, .0110, s > 0 ? .1 : PI - .1, s > 0 ? 1.05 : PI - 1.05, .1 * s);
    star4(g, 0, -.088, .006, .017);
    // faixa dourada até o punho
    for (const s of [1, -1]) line(g, [[s * .0145, -.195], [s * .0145, -.6]], .002, 'rgba(70,80,105,.6)'); fill(g, [[-.012, -.185], [.012, -.185], [.012, -.6], [-.012, -.6]], COL.gold); fill(g, [[-.004, -.185], [.004, -.185], [.004, -.6], [-.004, -.6]], '#f0d48c'); for (let i = 0; i < 4; i++) fill(g, [[-.013, -.26 - i * .06], [.013, -.245 - i * .06], [.013, -.253 - i * .06], [-.013, -.268 - i * .06]], '#8d6322');
  } else {
    fill(g, [[-.21, -.105], [-.055, -.115], [-.030, -.150], [.030, -.150], [.055, -.115], [.21, -.105], [.21, -.255], [.08, -.255], [.035, -.232], [-.035, -.232], [-.08, -.255], [-.21, -.255]], '#28488c'); trim(g, [[-.21, -.105], [-.055, -.115], [-.030, -.150], [.030, -.150], [.055, -.115], [.21, -.105]], .005); trim(g, [[-.21, -.255], [-.08, -.255], [-.035, -.232], [.035, -.232], [.08, -.255], [.21, -.255]], .005);
    for (const s of [1, -1]) { wingArt(g, [[s * .010, -.066], [s * .020, -.050]], 3, t => .026 + .016 * t, .0095, s > 0 ? .2 : PI - .2, s > 0 ? .9 : PI - .9, .1 * s, { c0: '#8d6322', c1: '#d3a045', c2: '#f6dfa0', st: '#6b4c1a' }); }
    // raio aceso no antebraço
    const e = SL, Z = [[-.030, -e], [-.034, -e + .115], [0, -e + .165], [.034, -e + .115], [.030, -e]]; fill(g, Z, '#28488c'); trim(g, Z, .0055); for (const s of [1, -1]) { plume(g, s * .004, -e + .030, PI / 2 - s * .34, .095, .014, .1 * -s); plume(g, s * .004, -e + .018, PI / 2 - s * .75, .050, .011, .1 * -s); } plume(g, 0, -e + .022, PI / 2, .120, .014);
  }
  g.restore();

  // ---------- blusa de baixo: vista de frente ----------
  const ty = G.ty; cloth('T', her ? COL.blue : '#182a55', 90); region(g, 'T', -.18, ty[1], .36, ty[1] - ty[0]);
  if (her) {
    const E = [[-.2, 1.372], [-.075, 1.372], [-.040, 1.358], [-.020, 1.372], [0, 1.352], [.020, 1.372], [.040, 1.358], [.075, 1.372], [.2, 1.372]]; fill(g, [[-.2, 1.7], ...E, [.2, 1.7]], '#18264a');
    trim(g, E, .0065); trim(g, [[0, 1.375], [0, 1.56]], .005); fill(g, [[-.006, 1.462], [.006, 1.462], [.004, 1.440], [-.004, 1.440]], '#f3d58b'); line(g, [[-.012, 1.375], [-.014, 1.56]], .001, '#40558f'); line(g, [[.012, 1.375], [.014, 1.56]], .001, '#40558f');
    for (const s of [1, -1]) { stitch(g, [[s * .055, 1.36], [s * .072, 1.27], [s * .055, 1.17]], 'rgba(130,160,230,.35)'); line(g, [[s * .02, 1.205], [s * .05, 1.215], [s * .08, 1.205]], .0016, 'rgba(130,160,230,.35)'); }
    fill(g, [[-.2, 1.196], [.2, 1.196], [.2, 1.0], [-.2, 1.0]], '#171b26'); line(g, [[-.2, 1.196], [.2, 1.196]], .002, '#4a5470'); fill(g, [[-.013, 1.192], [.013, 1.192], [.013, 1.166], [-.013, 1.166]], '#3b4150'); line(g, [[-.2, 1.179], [.2, 1.179]], .001, '#2c3344');
  } else {
    fill(g, [[-.2, 1.7], [.2, 1.7], [.2, 1.47], [.05, 1.47], [0, 1.44], [-.05, 1.47], [-.2, 1.47]], '#121d3c'); trim(g, [[0, 1.40], [0, 1.66]], .005); line(g, [[-.05, 1.47], [0, 1.44], [.05, 1.47]], .002, '#40558f'); fill(g, [[-.006, 1.44], [.006, 1.44], [.004, 1.412], [-.004, 1.412]], '#f3d58b');
    for (const s of [1, -1]) for (let i = 0; i < 4; i++) line(g, [[s * .015, 1.22 - i * .05], [s * .06, 1.205 - i * .05], [s * .1, 1.22 - i * .05]], .002, 'rgba(8,14,34,.35)');
    // símbolo aceso
    const q = 1.352; for (const s of [1, -1]) { plume(g, s * .004, q - .032, s > 0 ? .95 : PI - .95, .062, .0085, .16 * s); plume(g, s * .004, q - .044, s > 0 ? .55 : PI - .55, .040, .007, .16 * s); } fill(g, [[0, q + .046], [.020, q + .018], [.011, q + .018], [0, q + .032], [-.011, q + .018], [-.020, q + .018]], '#5fe4ff'); star4(g, 0, q - .018, .012, .040); fill(g, [[-.004, q - .030], [.004, q - .030], [0, q - .092]], '#8ff0ff');
  }
  g.restore();

  // ---------- calça: x = ângulo * .1 (0 = frente, .157 = lado de fora, .314 = trás), y = altura ----------
  const py = G.py, PH = py[1] - py[0], f = (py[1] - .19) / .81, Y = y => .19 + (y - .19) * f; cloth('P', COL.blue, 420); region(g, 'P', 0, py[1], P2 * .1, PH, 1);
  { const S = g.createLinearGradient(0, py[1], 0, py[0]); S.addColorStop(0, 'rgba(60,110,220,.20)'); S.addColorStop(1, 'rgba(6,12,40,.35)'); g.fillStyle = S; g.fillRect(-.1, py[0], .9, PH); }
  stitch(g, [[.236, Y(.98)], [.232, Y(.23)]], 'rgba(150,180,240,.32)');
  // vivo dourado na costura de fora
  trim(g, [[.158, Y(1)], [.158, Y(.21)]], .0045); if (her) trim(g, [[.085, Y(.985)], [.098, Y(.945)], [.128, Y(.915)], [.158, Y(.912)]], .0045); else trim(g, [[.100, Y(.985)], [.108, Y(.915)], [.120, Y(.84)]], .0045);
  // bolso de trás
  line(g, [[.215, Y(.925)], [.290, Y(.915)]], .003, '#0f2456'); line(g, [[.215, Y(.921)], [.290, Y(.911)]], .001, 'rgba(150,180,240,.5)');
  // asa grande: sobe pela frente da coxa
  { const up = PI / 2, S = [[.098, Y(.505)], [.074, Y(.555)], [.060, Y(.620)], [.060, Y(.690)], [.070, Y(.750)]];
    wingArt(g, S, 10, t => (.080 + .120 * t) * f, .0215, up + .70, up - .10, -.06); wingArt(g, S.map(p => [p[0] + .006, p[1] - .008]), 8, t => (.040 + .050 * t) * f, .0165, up - .85, up - .40, .10);
    // asa de baixo: contorna o joelho e desce pela canela
    const S2 = [[.160, Y(.300)], [.140, Y(.350)], [.118, Y(.405)], [.104, Y(.460)]]; wingArt(g, S2, 9, t => (.056 + .070 * t) * f, .0200, up + .95, up + .28, -.10); wingArt(g, S2, 7, t => (.034 + .034 * t) * f, .0150, up - .6, up - .15, .12);
    // asa da panturrilha, atrás
    wingArt(g, [[.238, Y(.262)], [.222, Y(.300)], [.212, Y(.340)]], 7, t => (.052 + .062 * t) * f, .0195, up - 1.0, up - .25, .10); }
  g.restore();

  // ---------- tênis: vista de lado, x = 0 calcanhar .. 1 bico, y = altura ----------
  cloth('K', '#e6eaf1', 40); region(g, 'K', 0, .21, 1, .21);
  { const bl = '#26458a', ed = 'rgba(40,52,84,.75)', e = (P, w = .0016, c = ed) => { g.save(); line(g, P, w, c); g.restore(); };
    // na folha 1 = comprimento do pé: as linhas usam escala própria para não engrossar
    const L = (P, w, c) => { g.save(); const q = REG.K; g.setTransform(1, 0, 0, 1, 0, 0); g.beginPath(); P.forEach((p, i) => { const x = q[0] + p[0] * q[2], y = q[1] + (.21 - p[1]) / .21 * q[3]; i ? g.lineTo(x, y) : g.moveTo(x, y); }); g.lineWidth = w; g.strokeStyle = c; g.lineJoin = g.lineCap = 'round'; g.stroke(); g.restore(); };
    const back = [[0, .04], [.17, .04], [.20, .085], [.13, .112], [0, .118]], mid_ = [[.24, .040], [.60, .040], [.66, .058], [.52, .082], [.40, .112], [.30, .106]], coll = [[0, .158], [.55, .158], [.55, .21], [0, .21]], toe = [[.72, .02], [1, .02], [1, .09], [.74, .09], [.69, .055]];
    fill(g, toe, '#f1f4f8'); L([[.74, .10], [.69, .055], [.73, .02]], 2, ed); fill(g, back, bl); fill(g, mid_, bl); fill(g, coll, '#cfd6e2'); for (const P of [back, mid_]) { L([...P, P[0]], 4.5, 'rgba(20,28,60,.8)'); L([...P, P[0]], 2.4, her ? COL.gold : '#aeb8cc'); } L([[0, .158], [.55, .158]], 2, ed);
    L([[.20, .150], [.24, .100], [.215, .04]], 1.6, ed); L([[.44, .118], [.60, .088], [.70, .066]], 1.8, ed); g.setLineDash([4, 3]); L([[.45, .112], [.61, .082], [.70, .061]], 1, 'rgba(70,80,105,.7)'); g.setLineDash([]); for (let i = 0; i < 5; i++) { const q = REG.K; g.save(); g.setTransform(1, 0, 0, 1, 0, 0); g.fillStyle = '#4a5470'; g.beginPath(); g.arc(q[0] + (.80 + i * .032) * q[2], q[1] + (.21 - .062 + i * .002) / .21 * q[3], 2.2, 0, 7); g.fill(); g.restore(); } }
  g.restore();

  // ---------- gola (dentro), cabelo e penas ----------
  { const q = REG.C, G_ = g.createLinearGradient(0, q[1], 0, q[1] + q[3]); G_.addColorStop(0, '#2a7fc4'); G_.addColorStop(1, '#174a96'); g.fillStyle = G_; g.fillRect(...q); g.strokeStyle = 'rgba(150,225,255,.28)'; g.lineWidth = 2; for (let i = -8; i < 40; i++) { g.beginPath(); g.moveTo(q[0] + i * 20, q[1]); g.lineTo(q[0] + i * 20 + 120, q[1] + 256); g.stroke(); } }
  { const q = REG.H; g.fillStyle = '#17131a'; g.fillRect(...q); for (let i = 0; i < 420; i++) { const x = q[0] + (i * 7919 % 256), a = .12 + (i * 31 % 40) / 110; g.strokeStyle = i % 3 ? `rgba(8,6,10,${a})` : `rgba(96,84,96,${a})`; g.lineWidth = 1 + i % 3 * .5; g.beginPath(); g.moveTo(x, q[1]); g.bezierCurveTo(x + 6, q[1] + 170, x - 6, q[1] + 340, x + (i % 7) - 3, q[1] + 512); g.stroke(); } }
  return c;
}

// =====================================================================================
// Montagem
// =====================================================================================
function build(D, who) {
  const T = root.THREE, her = who === 'thaylla', M = D.meta, bi = {}; M.bones.forEach((b, i) => bi[b.n] = i);
  const V = (x, y, z) => new T.Vector3(x, y, z), Hd = n => V(...M.bones[bi[n]].h), Tl = n => V(...M.bones[bi[n]].t);
  let sd = her ? 77 : 91; const rnd = () => (sd = (sd * 16807) % 2147483647) / 2147483647;
  const nv = M.nv, X = new Float32Array(nv * 3); for (let i = 0; i < nv * 3; i++) X[i] = D.pos[i] * 1e-4;
  const dom = new Uint8Array(nv); for (let v = 0; v < nv; v++) { let b = 0; for (let j = 1; j < 4; j++) if (D.sw[v * 4 + j] > D.sw[v * 4 + b]) b = j; dom[v] = D.si[v * 4 + b]; }
  const nm = M.bones.map(b => b.n), is = re => { const o = nm.map(n => re.test(n)); return v => o[dom[v]]; };
  const lin = {}, col = c => lin[c] || (lin[c] = new T.Color(c).convertSRGBToLinear());

  // ---- buffers: S = sólido, G = luz (asas, auréola, visor) ----
  const mkB = () => ({ p: [], n: [], c: [], u: [], k: [], i: [], w: [], t: [] }), S = mkB(), G = mkB(); let B = S, W = null;
  // pesos copiados dos vértices do corpo mais próximos
  const near = re => { const ok = is(re), ids = []; for (let v = 0; v < nv; v++) if (ok(v)) ids.push(v); const g = new Map(), h = v => Math.floor(v * 20) + 64; ids.forEach(v => { const k = h(X[v * 3]) << 16 | h(X[v * 3 + 1]) << 8 | h(X[v * 3 + 2]); let l = g.get(k); if (!l) g.set(k, l = []); l.push(v); });
    const memo = new Map(); return p => { const mk = Math.round(p[0] * 300) * 4e6 + Math.round(p[1] * 300) * 2e3 + Math.round(p[2] * 300), old = memo.get(mk); if (old) return old; const bd = [9, 9, 9, 9, 9, 9], bq = [0, 0, 0, 0, 0, 0], gx = h(p[0]), gy = h(p[1]), gz = h(p[2]); for (let r = 0; r < 9; r++) { for (let x = -r; x <= r; x++) for (let y = -r; y <= r; y++) for (let z = -r; z <= r; z++) { if (Math.max(Math.abs(x), Math.abs(y), Math.abs(z)) < r) continue; const l = g.get(gx + x << 16 | gy + y << 8 | gz + z); if (l) for (const v of l) { const a = X[v * 3] - p[0], b = X[v * 3 + 1] - p[1], c = X[v * 3 + 2] - p[2], d = a * a + b * b + c * c; if (d < bd[5]) { let j = 5; while (j > 0 && bd[j - 1] > d) { bd[j] = bd[j - 1]; bq[j] = bq[j - 1]; j--; } bd[j] = d; bq[j] = v; } } } if (bd[5] <= r * r * .0025) break; }
      const m = {}; for (let j = 0; j < 6; j++) { const v = bq[j], k = 1 / (bd[j] + 3e-4); for (let q = 0; q < 4; q++) if (D.sw[v * 4 + q]) m[D.si[v * 4 + q]] = (m[D.si[v * 4 + q]] || 0) + k * D.sw[v * 4 + q]; } const res = pack(Object.entries(m).map(([a, b]) => [+a, b])); memo.set(mk, res); return res; }; };
  const pack = w => { w = w.sort((a, b) => b[1] - a[1]).slice(0, 4); let s = 0, ac = 0; w.forEach(x => s += x[1]); const z = [0, 0, 0, 0, 0, 0, 0, 0]; w.forEach((x, q) => { z[q] = x[0]; z[q + 4] = Math.round(x[1] / s * 255); ac += z[q + 4]; }); z[4] += 255 - ac; return z; };
  const one = n => { const l = pack([[bi[n], 1]]); return () => l; }, two = (a, b, t) => { const l = pack([[bi[a], 1 - t], [bi[b], t]]); return () => l; }, rigid = (f, p) => { const l = f(p); return () => l; };

  // ---- malhas ----
  const vtx = (p, uv, c, kd, al = 1, fl = 0) => { const i = B.p.length / 3; B.p.push(p[0], p[1], p[2]); B.n.push(0, 0, 0); B.c.push(c.r, c.g, c.b, al); B.u.push(uv[0], uv[1]); B.k.push(kd, fl); const w = p.w || (p.w = W(p)); B.i.push(w[0], w[1], w[2], w[3]); B.w.push(w[4], w[5], w[6], w[7]); return i; };
  const WH = uvOf('W', .5, .5);
  const face = (a, b, c) => { const p = B.p, x = i => p[i * 3], y = i => p[i * 3 + 1], z = i => p[i * 3 + 2], ux = x(b) - x(a), uy = y(b) - y(a), uz = z(b) - z(a), vx = x(c) - x(a), vy = y(c) - y(a), vz = z(c) - z(a), nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx; if (nx * nx + ny * ny + nz * nz < 1e-18) return; B.t.push(a, b, c); for (const i of [a, b, c]) { B.n[i * 3] += nx; B.n[i * 3 + 1] += ny; B.n[i * 3 + 2] += nz; } };
  // malha em linhas e colunas; wrap = fecha a volta (normais iguais na emenda); p.uv, p.c, p.al, p.fl opcionais
  function grid(R, c, kd = 0, o = {}) { const C = col(c || '#ffffff'), I = R.map(r => r.map(p => vtx(p, p.uv || WH, p.c ? col(p.c) : C, kd, p.al === undefined ? 1 : p.al, p.fl || 0))); for (let i = 0; i < I.length - 1; i++) for (let j = 0; j < I[i].length - 1; j++) { if (o.skip && o.skip(i, j)) continue; const a = I[i][j], b = I[i][j + 1], d = I[i + 1][j], e = I[i + 1][j + 1]; face(a, b, e); face(a, e, d); }
    const weld = (a, b) => { for (let k = 0; k < 3; k++) { const s = B.n[a * 3 + k] + B.n[b * 3 + k]; B.n[a * 3 + k] = B.n[b * 3 + k] = s; } }; if (o.wrap) for (const r of I) weld(r[0], r[r.length - 1]); return I; }
  // faces retas: cada quadrado com seus próprios vértices
  const flat = (R, c, kd) => { for (let i = 0; i < R.length - 1; i++) for (let j = 0; j < R[i].length - 1; j++) grid([[R[i][j], R[i][j + 1]], [R[i + 1][j], R[i + 1][j + 1]]], typeof c === 'function' ? c(i, j) : c, kd); };
  const curve = (P, n) => new T.CatmullRomCurve3(P.map(p => V(p[0], p[1], p[2]))).getPoints(n).map(v => v.toArray());
  function frame(P, i) { const a = V(...P[Math.max(0, i - 1)].slice(0, 3)), d = V(...P[Math.min(P.length - 1, i + 1)].slice(0, 3)).sub(a).normalize(), u = Math.abs(d.y) > .85 ? V(1, 0, 0) : V(0, 1, 0); u.addScaledVector(d, -u.dot(d)).normalize(); return [d, u, V(0, 0, 0).crossVectors(d, u)]; }
  const tube = (P, r, c, kd = 0, n = 6, cap = true) => { const R = P.map((p, i) => { const [, u, v] = frame(P, i), q = typeof r === 'function' ? r(i / (P.length - 1)) : r; return Array.from({ length: n + 1 }, (_, j) => { const t = j % n / n * P2, o = V(p[0], p[1], p[2]).addScaledVector(u, Math.cos(t) * q).addScaledVector(v, Math.sin(t) * q).toArray(); if (p.c) o.c = p.c; if (p.fl) o.fl = p.fl; return o; }); }); if (cap) { const e = p => Array.from({ length: n + 1 }, () => { const o = p.slice(0, 3); if (p.c) o.c = p.c; if (p.fl) o.fl = p.fl; return o; }); R.unshift(e(P[0])); R.push(e(P[P.length - 1])); } grid(R, c, kd, { wrap: true }); };
  const ring = (P, r, c, kd, n) => tube([...P, P[0]], r, c, kd, n, false);
  // caixa com cantos chanfrados sobre uma superfície m(x, y, altura)
  const box = (m, x0, x1, y0, y1, h0, h1, c, kd = 2, k = .16, top) => { const d = Math.min(x1 - x0, y1 - y0) * k, hm = h1 - (h1 - h0) * .25, r = (e, h, q) => [m(x0 + e + q, y0 + e, h), m(x1 - e - q, y0 + e, h), m(x1 - e, y0 + e + q, h), m(x1 - e, y1 - e - q, h), m(x1 - e - q, y1 - e, h), m(x0 + e + q, y1 - e, h), m(x0 + e, y1 - e - q, h), m(x0 + e, y0 + e + q, h), m(x0 + e + q, y0 + e, h)], q = d * .8; const cp = R => R.map(p => p.slice(0, 3)); const A = r(0, h0, q), C = r(0, hm, q), E = r(d, h1, q * .6); grid([A, C], c, kd, { wrap: true }); grid([cp(C), E], c, kd, { wrap: true }); const c0 = E.slice(0, 8).reduce((s, p) => s.map((v, i) => v + p[i] / 8), [0, 0, 0]); grid([cp(E), E.map(() => c0.slice())], top || c, kd); };
  // fivela vazada
  const buckle = (m, x, y, w, h, z, c = '#aeb4c2', t = .0035, d = .006, kd = 1) => { const q = (a, b, e) => m(x + a, y + b, z + e); for (const e of [-1, 1]) { box(q, e * w - t, e * w + t, -h - t, h + t, -.003, d, c, kd); box(q, -w, w, e * h - t, e * h + t, -.003, d, c, kd); } box(q, -t * .7, t * .7, -h, h, 0, d * 1.15, c, kd); };
  // fita com espessura que segue a superfície m(x, y, h); P = [[x, y, altura extra?]]
  const strap = (m, P, w, h, c, o = {}) => { const th = o.th || .004, kd = o.kd === undefined ? 2 : o.kd, R = P.map((p, i) => { const a = P[Math.max(0, i - 1)], b = P[Math.min(P.length - 1, i + 1)], dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1, nx = -dy / l, ny = dx / l, H = h + (p[2] || 0); return [[-1, -th], [-1, -.0008], [-.86, .0008], [0, .0016], [.86, .0008], [1, -.0008], [1, -th]].map(([k, z]) => { const q = m(p[0] + nx * k * w, p[1] + ny * k * w, H + z); if (o.edge && Math.abs(k) > .8) q.c = o.edge; return q; }); }); grid(R, c, kd); };
  // quadro plano encostado na superfície: bolsas e fivelas não entortam
  const plane = (m, x, y, rot = 0) => { const o = V(...m(x, y, 0)), U = V(...m(x + .012, y, 0)).sub(V(...m(x - .012, y, 0))).normalize(), Y0 = V(...m(x, y + .012, 0)).sub(V(...m(x, y - .012, 0))), n = V(0, 0, 0).crossVectors(U, Y0).normalize(); if (n.dot(V(...m(x, y, .02)).sub(o)) < 0) n.negate(); const Y = Y0.addScaledVector(n, -Y0.dot(n)).normalize(), Xx = V(0, 0, 0).crossVectors(Y, n).normalize(); if (Xx.dot(U) < 0) Xx.negate(); const c = Math.cos(rot), s = Math.sin(rot); return (a, b, h) => o.clone().addScaledVector(Xx, a * c - b * s).addScaledVector(Y, a * s + b * c).addScaledVector(n, h).toArray(); };

  // ---- medida do corpo: a roupa nunca fica por dentro da pele ----
  function gauge(re, cx, cz, nA, dy) { const ok = is(re); let lo = 1e9, hi = -1e9; for (let v = 0; v < nv; v++) if (ok(v)) { const y = X[v * 3 + 1]; lo = Math.min(lo, y); hi = Math.max(hi, y); } const i0 = Math.floor(lo / dy) - 1, nY = Math.ceil(hi / dy) - i0 + 2; let g = new Float32Array(nY * nA);
    for (let v = 0; v < nv; v++) if (ok(v)) { const y = X[v * 3 + 1], x = X[v * 3] - cx(y), z = X[v * 3 + 2] - cz(y), r = Math.hypot(x, z), a = (Math.atan2(x, -z) + P2) % P2, b = Math.round(y / dy) - i0, c = Math.round(a / P2 * nA); for (let e = -1; e <= 1; e++) for (let f = -1; f <= 1; f++) { const k = cl(b + f, 0, nY - 1) * nA + (c + e + nA) % nA; if (g[k] < r) g[k] = r; } }
    for (let t = 0; t < 2; t++) { const n = g.slice(); for (let i = 0; i < nY; i++) for (let j = 0; j < nA; j++) { let s = 0, w = 0; for (let e = -1; e <= 1; e++) for (let f = -1; f <= 1; f++) { const q = g[cl(i + e, 0, nY - 1) * nA + (j + f + nA) % nA]; if (q > 0) { const k = (e ? 1 : 2) * (f ? 1 : 2); s += q * k; w += k; } } n[i * nA + j] = w && g[i * nA + j] > 0 ? s / w : g[i * nA + j]; } g = n; }
    return (p, h) => { const y = p[1], x = p[0] - cx(y), z = p[2] - cz(y), r = Math.hypot(x, z), a = (Math.atan2(x, -z) + P2) % P2 / P2 * nA, yy = cl(y / dy - i0, 0, nY - 1.001), i = yy | 0, j = a | 0, u = yy - i, t = a - j, at = (b, c) => g[b * nA + c % nA], q = mix(mix(at(i, j), at(i, j + 1), t), mix(at(i + 1, j), at(i + 1, j + 1), t), u); if (q && r < q + h) { const k = (q + h) / (r || 1e-4); p[0] = cx(y) + x * k; p[2] = cz(y) + z * k; } return p; }; }
  const fold = (u, v, s) => Math.sin(v * 7.1 + 1.7 * Math.sin(u + s)) * .5 + Math.sin(v * 12.7 + 2.3 * Math.sin(u * 2 + s * 1.7) + s) * .32 + Math.sin(v * 4.3 - u * 1.5 + s * 2.1) * .3;

  // ================= números de cada corpo =================
  const K = her ? {
    TB: [[1.130, .140, -.158, .052], [1.145, .146, -.166, .058], [1.165, .162, -.184, .074], [1.20, .172, -.196, .082], [1.25, .174, -.212, .082], [1.30, .175, -.215, .086], [1.35, .175, -.200, .092], [1.40, .170, -.168, .094], [1.435, .150, -.134, .088], [1.458, .118, -.112, .076], [1.472, .100, -.098, .068]],
    open: [[1.13, .066], [1.25, .070], [1.35, .066], [1.42, .068], [1.472, .062]], hem: [1.130, 1.165], neck: 1.472, sl: null,
    col: { b: [1.464, .100, -.098, .070], m: [1.500, .116, -.118, .082], t: [1.532, .116, -.124, .080], back: .008, o: .66 },
    arm: [[-.05, .046], [-.024, .063], [.012, .071], [.055, .0705], [.10, .066], [.15, .062], [.20, .060], [.25, .061], [.30, .062], [.34, .060], [.37, .052], [.386, .042]], armN: .386,
    UP: [[1.0, .152, -.142, .058], [.975, .168, -.145, .084], [.94, .180, -.140, .108], [.90, .188, -.136, .120], [.86, .194, -.138, .110], [.82, .198, -.141, .088], [.78, .200, -.143, .062], [.74, .200, -.144, .05]],
    LG: [[.84, .105, -.034, .094, .108], [.78, .106, -.044, .094, .102], [.74, .110, -.048, .090, .096], [.68, .115, -.052, .086, .091], [.62, .121, -.055, .081, .086], [.56, .129, -.055, .075, .080], [.50, .137, -.050, .071, .077], [.45, .144, -.040, .073, .079], [.40, .149, -.030, .076, .082], [.35, .154, -.023, .077, .081], [.30, .159, -.017, .076, .077], [.262, .163, -.016, .066, .066], [.236, .166, -.017, .052, .053], [.200, .169, -.019, .047, .048]],
    cr: [.735, .786], crP: .79, top: 1.0, belt: .985, jr: .165, chest: 1.25, wing: [0, 0], head: [0, 1.655, -.050]
  } : {
    TB: [[1.030, .166, -.150, .104], [1.045, .172, -.158, .108], [1.068, .190, -.176, .116], [1.12, .196, -.180, .112], [1.20, .200, -.178, .106], [1.28, .206, -.182, .108], [1.36, .210, -.184, .114], [1.42, .208, -.170, .112], [1.465, .190, -.146, .102], [1.500, .158, -.124, .092], [1.522, .128, -.112, .084], [1.535, .114, -.106, .080]],
    open: [[1.03, .052], [1.2, .058], [1.35, .060], [1.45, .066], [1.535, .070]], hem: [1.030, 1.068], neck: 1.535,
    col: { b: [1.526, .114, -.106, .080], m: [1.565, .130, -.128, .092], t: [1.600, .129, -.135, .087], back: .008, o: .66 },
    arm: [[-.05, .056], [-.024, .076], [.012, .085], [.055, .084], [.10, .079], [.15, .074], [.20, .071], [.25, .071], [.30, .071], [.34, .068], [.37, .060], [.386, .048]], armN: .386,
    UP: [[1.045, .162, -.136, .092], [1.01, .170, -.134, .100], [.97, .180, -.134, .106], [.93, .190, -.134, .108], [.88, .200, -.135, .098], [.84, .206, -.137, .086], [.80, .209, -.138, .076], [.74, .209, -.14, .06]],
    LG: [[.86, .116, -.010, .094, .110], [.80, .122, -.018, .094, .106], [.74, .126, -.022, .091, .101], [.68, .131, -.024, .088, .096], [.62, .138, -.024, .084, .091], [.56, .146, -.022, .079, .086], [.50, .154, -.016, .077, .084], [.45, .160, -.006, .080, .088], [.40, .168, .002, .084, .092], [.35, .177, .004, .085, .090], [.30, .186, .002, .083, .084], [.262, .192, .000, .072, .072], [.236, .196, -.002, .056, .058], [.200, .199, -.004, .050, .052]],
    cr: [.775, .826], crP: .83, top: 1.045, belt: 1.022, jr: .185, chest: 1.32, wing: [.02, .072], head: [0, 1.712, -.055]
  };
  const A0 = Hd('uparm_r'), E0 = Hd('farm_r'), H0 = Hd('hand_r'), L1 = A0.distanceTo(E0), L2 = E0.distanceTo(H0), Lc = (L1 + L2) * .90;
  const JY = [K.TB[0][0], K.TB[K.TB.length - 1][0]], TY = her ? [1.10, 1.58] : [.99, 1.66], PY = [.19, K.top];
  const paint = { jr: K.jr, jy: JY, sl: Lc, ty: TY, py: PY };

  // ================= calça =================
  const dn = (Q, y) => { let i = 0; while (i < Q.length - 2 && y < Q[i + 1][0]) i++; const a = Q[i], b = Q[i + 1], k = cl((a[0] - y) / (a[0] - b[0]), 0, 1); return a.map((v, j) => v + (b[j] - v) * k); };
  const hipG = gauge(/^(hips|spine|thigh)/, () => 0, () => -.02, 40, .014), legG = {};
  for (const q of ['r', 'l']) { const s = q === 'r' ? 1 : -1; legG[q] = gauge(new RegExp('^(thigh|shin)_' + q), y => s * dn(K.LG, y)[1], y => dn(K.LG, y)[2], 28, .016); }
  const pant0 = (s, th, y, h = 0) => { const g = dn(K.LG, Math.min(K.LG[0][0], y)), rx = th > PI && th < P2 ? mix(g[3], Math.max(g[3], g[1] - .009), sm(K.cr[0] - .20, K.cr[0] - .03, y)) : g[3], lx = g[1] + Math.sin(th) * (rx + h), lz = g[2] - Math.cos(th) * (g[4] + h); if (y < K.cr[0]) return [s * lx, y, lz]; const u = dn(K.UP, y), c = (u[2] + u[3]) / 2, rz = (u[3] - u[2]) / 2 + h, q = v => Math.sign(v) * Math.pow(Math.abs(v), .88); let ux, uz; if (th <= PI) { ux = (u[1] + h) * q(Math.sin(th)); uz = c - rz * q(Math.cos(th)); } else { ux = 0; uz = (c + rz) - 2 * rz * (th - PI) / PI; } const b = sm(K.cr[0], K.cr[1], y); return [s * (lx + (ux - lx) * b), y, lz + (uz - lz) * b]; };
  const pant = (s, th, y, h = 0) => { const p = pant0(s, th, y, h); if (y > K.crP) { if (th <= PI) { const x0 = p[0]; hipG(p, .005 + h); if (Math.abs(x0) < 1e-6) p[0] = 0; } } else if (y < K.cr[0]) legG[s > 0 ? 'r' : 'l'](p, .005 + h); return p; };
  const wHip = near(/^(hips|spine|thigh)/), wLeg = { r: near(/^(hips|thigh_r|shin_r)/), l: near(/^(hips|thigh_l|shin_l)/) };
  const blend = (a, b, k) => { const o = {}; for (let j = 0; j < 4; j++) { if (a[j + 4]) o[a[j]] = (o[a[j]] || 0) + a[j + 4] * (1 - k); if (b[j + 4]) o[b[j]] = (o[b[j]] || 0) + b[j + 4] * k; } return pack(Object.entries(o).map(([i, v]) => [+i, v])); };
  const wPant = q => p => { const y = p[1]; if (y > K.crP + .01) return wHip(p); const a = wLeg[q](p); return y < K.crP - .05 ? a : blend(a, wHip(p), (y - K.crP + .05) / .06); };
  for (const q of ['r', 'l']) { const s = q === 'r' ? 1 : -1; W = wPant(q); const ys = []; for (let y = K.top; y > .262; y -= (y > K.crP + .03 || y < K.crP - .06 ? .0165 : .0125)) ys.push(y); ys.push(.262, .250); const N = 28, cr = s * 1.3;
    const R = ys.map(y => Array.from({ length: N + 1 }, (_, j) => { const th = j / N * P2, knee = Math.exp(-(((y - (her ? .50 : .54)) / .07) ** 2)), low = sm(.46, .30, y), up = sm(K.crP - .02, K.crP - .12, y), am = (.0022 + .0060 * knee + .0085 * low) * Math.max(up, .22 * sm(K.top, K.top - .06, y)) * sm(.255, .285, y), edge = y > K.crP - .015 && (j === 0 || j >= N / 2);
      const p = pant(s, th, y, edge ? 0 : Math.max(-.004, fold(th + cr, y * 7.5, q === 'r' ? 0 : 2) * am) + .001); let ut = th; if (y > K.cr[0] - .03) { const g = dn(K.LG, Math.min(K.LG[0][0], y)); let a = Math.atan2(Math.abs(p[0]) - g[1], -(p[2] - g[2])); if (th > PI * .8 && a < 0) a += P2; ut = mix(th, a, sm(K.cr[0] - .03, K.cr[0], y)); } p.uv = uvOf('P', (PY[1] - y) / (PY[1] - PY[0]), ut / P2); return p; }));
    grid(R, '#ffffff', 0, { skip: (i, j) => ys[i + 1] > K.crP - .012 && j >= N / 2 });
    // punho canelado
    const n = 60; grid([[.252, .004], [.246, .000], [.236, .003], [.222, .0035], [.208, .003], [.201, -.001], [.199, -.008]].map(([y, h]) => Array.from({ length: n + 1 }, (_, j) => { const p = pant(s, j % n / n * P2, y, h + (j % 2 ? .0011 : -.0012)); p.c = j % 2 ? '#2b4c94' : '#162a58'; return p; })), '#ffffff', 0, { wrap: true });
  }
  // braguilha
  W = wHip; { const f = y => pant(1, 0, y, .0015); line3([K.top - .03, K.top - .07, K.top - .11, K.top - .15].map(f), .0011); line3([K.top - .03, K.top - .08, K.top - .12, K.top - .135].map((y, i) => { const p = pant(1, i === 3 ? .06 : .16, y, .0015); return p; }), .0009); }
  function line3(P, r, c = '#0f2456', kd = 0) { tube(P, r, c, kd, 4); }

  // ---- bolso cargo do lado de fora ----
  const cargo = (s, y0, c, flapC) => { const S_ = s > 0 ? 'r' : 'l'; W = rigid(wPant(S_), pant(s, PI / 2, y0)); const m = plane((x, y, h) => pant(s, PI / 2 + x / .1, y, h), 0, y0);
    box(m, -.050, .050, -.070, .058, -.020, .024, c, 0, .10); box(m, -.036, .036, -.056, .020, .020, .0285, c, 0, .14); box(m, -.054, .054, .022, .070, -.016, .031, flapC, 0, .14);
    for (const P of [[[-.054, .023], [.054, .023]]]) tube(P.map(([x, y]) => m(x, y, .029)), .0022, COL.gold, 1, 5); tube([m(-.054, .024, .028), m(-.054, .066, .026), m(.054, .066, .026), m(.054, .024, .028)], .0015, COL.gold, 1, 4); box(m, -.0065, .0065, .020, .034, .028, .0345, COL.gold, 1);
    // tira pendurada
    tube(curve([m(.040, .020, .032), m(.044, -.040, .034), m(.040, -.100, .024), m(.043, -.140, .014)], 8), .0032, COL.dark, 2, 5); const e = m(.043, -.146, .014); tube([e, [e[0], e[1] - .012, e[2]]], .0042, '#8f95a3', 1, 6); };
  cargo(-1, her ? .735 : .765, '#223f7e', '#2a4a90'); if (her) cargo(1, .735, '#223f7e', '#2a4a90');

  // ---- tira da coxa ----
  { const s = 1, y0 = her ? .712 : .742, g = (x, y, h) => pant(s, x / .1, y, h); W = p => wPant('r')([p[0], Math.min(p[1], K.crP - .05), p[2]]); const L = []; for (let i = 0; i <= 40; i++) L.push([i / 40 * P2 * .1, y0 + .008 * Math.cos(i / 40 * P2)]); if (!her) { strap(g, L, .0135, .006, COL.dark, { edge: '#0e0f13' }); strap(g, L.map(p => [p[0], p[1] - .040]), .009, .005, COL.dark, { edge: '#0e0f13' }); } else strap(g, L, .0125, .006, COL.dark, { edge: '#0e0f13' });
    W = rigid(wPant('r'), g(.04, y0 - .02, 0)); const f = plane(g, .035, y0 + .006); box(f, -.016, .016, -.014, .014, .004, .013, '#3a3e4a', 2); box(f, -.010, .010, -.0095, .0095, .010, .0155, '#5a6070', 1); if (!her) { const f2 = plane(g, .06, y0 + .004); buckle(f2, 0, 0, .012, .013, .008, COL.gold); } }

  // ================= cinto, fivela, bolsas =================
  const hipR = (a, y, h) => { const s = a > PI ? -1 : 1, t = a > PI ? P2 - a : a, p = pant(s, t, y, h); return p; }, HP = (x, y, h) => hipR(((x / .16) % P2 + P2) % P2, y, h);
  W = wHip;
  { const y = K.belt, L = []; for (let i = 0; i <= 56; i++) L.push([i / 56 * P2 * .16, y]); 
    // cós e passadores
    grid([[K.top + .006, -.006], [K.top + .006, .003], [K.top - .014, .0045], [K.top - .032, .0035], [K.top - .034, -.001]].map(([yy, h]) => Array.from({ length: 57 }, (_, i) => HP(i / 56 * P2 * .16, Math.min(yy, K.top), h).map((v, k) => k === 1 ? yy : v))), '#203a76', 0, { wrap: true });
    strap(HP, L, .0145, .010, COL.dark, { edge: '#0e0f13', th: .007 });
    for (const a of [.62, 1.45, 2.45, 3.83, 4.83, 5.66]) { const m = plane(HP, a * .16, y); box(m, -.0065, .0065, -.021, .021, .002, .0145, '#26458a', 0); }
    const m = plane(HP, 0, y); box(m, -.030, .030, -.0165, .0165, .006, .018, '#4c515e', 2, .2); box(m, -.021, .021, -.0095, .0095, .015, .0215, '#6b7180', 1, .2); for (const e of [-1, 1]) { box(m, e * .034 - .004, e * .034 + .004, -.0155, .0155, .006, .0165, '#2f333d', 2); box(m, e * .016 - .002, e * .016 + .002, -.0085, .0085, .020, .0235, '#8f95a3', 1); } }
  // segundo cinto, inclinado
  { const y = K.belt, a0 = her ? 1.9 : 1.7, L = []; for (let i = 0; i <= 44; i++) { const t = i / 44, a = mix(-a0, a0 + .2, t); L.push([a * .16, y - .020 - .052 * Math.pow(cl((a + a0) / (2 * a0), 0, 1), 1.0)]); } strap(HP, L, .0115, .0085, '#24262e', { edge: '#101116', th: .006 }); const back = []; for (let i = 0; i <= 30; i++) { const t = i / 30, a = mix(a0 + .2, P2 - a0, t); back.push([a * .16, mix(y - .072, y - .020, t)]); } strap(HP, back, .0115, .0085, '#24262e', { edge: '#101116', th: .006 });
    const b = plane(HP, .95 * .16, y - .0585, -.12); W = rigid(wHip, HP(.95 * .16, y - .05, 0)); buckle(b, 0, 0, .0115, .0135, .010, her ? '#8f95a3' : COL.gold, .0028, .005); W = wHip; const b2 = plane(HP, 2.7 * .16, y - .058, .1); buckle(b2, 0, 0, .0115, .0135, .010, COL.gold, .0028, .005); }
  const pouch = (m, w, h, d, c = COL.tan, cd = COL.tanD) => { box(m, -w, w, -h, h * .72, -.006, d, c, 2, .16); box(m, -w * 1.06, w * 1.06, h * .05, h, -.008, d + .005, c, 2, .18); box(m, -w * .22, w * .22, -h * .32, h * .5, d - .002, d + .0085, cd, 2, .2); box(m, -w * .12, w * .12, -h * .16, h * .02, d + .006, d + .0115, '#d9b15e', 1, .3); tube([m(-w * .98, h * .05, d + .003), m(w * .98, h * .05, d + .003)], .0011, cd, 2, 4); for (const e of [-1, 1]) tube([m(e * w * .8, -h * .85, d - .001), m(e * w * .8, h * .02, d + .001)], .0009, cd, 2, 4); };
  if (her) for (const s of [1, -1]) { const a = s > 0 ? 1.52 : P2 - 1.40, y = s > 0 ? K.belt - .075 : K.belt - .022, m = plane(HP, a * .16, y, s > 0 ? -.06 : 0); W = rigid(wHip, HP(a * .16, K.belt - .02, 0)); pouch((x, yy, h) => m(x, yy, h + .010), .034, .044, .034); }

  // ================= blusa de baixo: o próprio corpo, 5 mm para fora =================
  const N0 = i => { const l = Math.hypot(D.nor[i * 3], D.nor[i * 3 + 1], D.nor[i * 3 + 2]) || 1; return [D.nor[i * 3] / l, D.nor[i * 3 + 1] / l, D.nor[i * 3 + 2] / l]; };
  function shell(test, off, cfn, uvf, kd) { const map = new Map(), get = v => { let i = map.get(v); if (i !== undefined) return i; const n = N0(v), o = typeof off === 'function' ? off(v) : off, p = [X[v * 3] + n[0] * o, X[v * 3 + 1] + n[1] * o, X[v * 3 + 2] + n[2] * o]; p.w = [D.si[v * 4], D.si[v * 4 + 1], D.si[v * 4 + 2], D.si[v * 4 + 3], D.sw[v * 4], D.sw[v * 4 + 1], D.sw[v * 4 + 2], D.sw[v * 4 + 3]]; i = vtx(p, uvf ? uvf(p) : WH, col(cfn(v, p)), kd); B.n[i * 3] = n[0] * 1e-9; map.set(v, i); return i; };
    // vértices repetidos na emenda do mapa do corpo recebem a mesma normal
    for (let f = 0; f < D.idx.length; f += 3) { const a = D.idx[f], b = D.idx[f + 1], c = D.idx[f + 2]; if (test(a) && test(b) && test(c)) face(get(a), get(b), get(c)); } for (const [v, i] of map) { const n = N0(v); for (let k = 0; k < 3; k++) B.n[i * 3 + k] = n[k]; } }
  const tor = is(/^(hips|spine|chest|neck|clav)/), torU = is(/^(hips|spine|chest|neck|clav|uparm)/), nk = is(/^(neck|head)/);
  const tuv = p => uvOf('T', (p[0] + .18) / .36, (TY[1] - p[1]) / (TY[1] - TY[0]));
  shell(v => { const x = X[v * 3], y = X[v * 3 + 1], z = X[v * 3 + 2]; return torU(v) && y > (her ? 1.13 : 1.0) && y < (her ? 1.565 : 1.64) && (y > (her ? 1.43 : 1.5) ? Math.abs(x) < .13 : z < .02 && Math.abs(x) < .16) || nk(v) && y < (her ? 1.545 : 1.625) && y > 1.4 && z > -.085; }, v => X[v * 3 + 1] > (her ? 1.45 : 1.53) ? .0045 : .0062, () => '#ffffff', tuv, 5);

  // ================= jaqueta =================
  const pw = v => Math.sign(v) * Math.pow(Math.abs(v), .84), torG = gauge(/^(hips|spine|chest|clav)/, () => 0, () => -.03, 40, .014);
  const tp0 = (a, y, h = 0) => { const [, rx, zf, zb] = tab(K.TB, y), c = (zf + zb) / 2, rz = (zb - zf) / 2 + h; return [(rx + h) * pw(Math.sin(a)), y, c - rz * pw(Math.cos(a))]; };
  const tp = (a, y, h = 0) => { const p = tp0(a, y, h); return y < (her ? 1.40 : 1.46) ? torG(p, .010 + h) : p; };
  const opn = y => { const rx = tab(K.TB, y)[1]; return Math.asin(Math.pow(Math.min(.96, tab(K.open, y)[1] / rx), 1 / .84)); };
  const wJ = near(/^(hips|spine|chest|neck|clav|uparm)/); W = wJ;
  { const N = 48, ys = [K.hem[1] - .004]; for (let y = K.hem[1] + .012; y < K.neck - .002; y += .0165) ys.push(y); ys.push(K.neck);
    const row = (y, h, f) => { const o = opn(y); return Array.from({ length: N + 1 }, (_, j) => { const a = o + (P2 - 2 * o) * j / N, e = Math.min(j, N - j), am = .0055 * sm(0, 5, e) * sm(K.neck, K.neck - .08, y) * (.5 + .9 * sm(K.hem[1] + .10, K.hem[1], y)); const p = tp(a, y, h + (f ? fold(a * 2, y * 6, 1) * am * (Math.abs(a - PI) < .7 ? .35 : 1) : 0)); p.uv = uvOf('J', a / P2, (JY[1] - y) / (JY[1] - JY[0])); return p; }); };
    grid(ys.map(y => row(y, y < K.hem[1] + .001 ? -.002 : 0, 1)), '#ffffff', 0);
    grid(ys.filter((_, i) => i % 3 === 0 || i === ys.length - 1).map(y => row(y, -.013).map(p => { delete p.uv; return p; })), '#33477e', 0);
    // barra canelada
    const n = 150, rib = (y, h) => { const o = opn(y); return Array.from({ length: n + 1 }, (_, j) => { const a = o + (P2 - 2 * o) * j / n, p = tp(a, y, h + (j % 2 ? .0013 : -.0013)); const tab_ = !her && Math.abs(Math.min(a, P2 - a) - opn(y)) < .26; p.c = tab_ ? '#dfe3ec' : j % 2 ? '#2b4c94' : '#162a58'; return p; }); }; const h0 = K.hem[0], hh = K.hem[1] - K.hem[0]; grid([rib(h0 + .001, -.008), rib(h0, 0), rib(h0 + hh * .3, .002), rib(h0 + hh * .7, .002), rib(h0 + hh, -.001), rib(h0 + hh + .003, -.005)], '#ffffff', 0);
    if (!her) for (const s of [1, -1]) strap((x, y, h) => tp(PI + x / .17, y, h), [[s * .115, h0 + hh * .5], [s * .14, h0 + hh * .5], [s * .175, h0 + hh * .5]], .006, .005, '#e4e8f0', { kd: 0 });
    // zíper dourado: fita, dentes e puxador
    for (const s of [1, -1]) { const E = []; for (let y = h0 + .004; y < K.neck; y += .02) E.push(tp(s * opn(y), y, .001)); E.push(tp(s * opn(K.neck), K.neck, .001)); tube(E, .0042, '#203a76', 0, 6); const C = new T.CatmullRomCurve3(E.map(p => V(...p))), m = 50; for (let i = 0; i < m; i++) { const p = C.getPointAt((i + .5) / m), t = (x, y, h) => [p.x - s * x, p.y + y, p.z - h], a = .0010, b = .0088, e = .0021, w = W([p.x, p.y, p.z]), q = (...v) => { const o = t(...v); o.w = w; return o; }; grid([[q(a, -e, 0), q(b, -e, 0)], [q(a, -e * .7, .0045), q(b, -e * .7, .0045)], [q(a, e * .7, .0045), q(b, e * .7, .0045)], [q(a, e, 0), q(b, e, 0)]], i % 2 ? '#e0b45c' : '#c08f3a', 1); } }
    { const p = tp(-opn(h0 + .012), h0 + .010, .004), m = (x, y, h) => [p[0] + x, p[1] + y, p[2] - h]; box(m, -.0075, .0075, -.010, .012, -.003, .008, COL.gold, 1); box(m, -.005, .005, -.040, -.006, .001, .006, '#e6bd66', 1); box(m, -.0022, .0022, -.034, -.022, .005, .0072, COL.goldD, 1); }
    // friso dourado nas bordas
    if (her) for (const s of [1, -1]) { const E = []; for (let y = K.hem[1]; y < K.neck; y += .02) E.push(tp(s * (opn(y) + .055), y, .0022)); tube(E, .0017, COL.gold, 1, 4); }
  }
  // ---- gola alta ----
  { const c = K.col, N = 40, zc = -.012, cv = (q, t) => { const o = c.o; return Array.from({ length: N + 1 }, (_, j) => { const a = o + (P2 - 2 * o) * j / N, k = Math.cos(a), r = q[2 + (k > 0 ? 0 : 1)], bk = Math.pow(Math.max(0, -k), 1.5) * c.back * t; return V(q[1] * pw(Math.sin(a)), q[0] + bk - .012 * t * Math.pow(Math.max(0, k), 2), k > 0 ? zc + (r - zc) * pw(k) : zc + (r - zc) * pw(-k)); }); };
    const b = cv(c.b, 0), m = cv(c.m, .5), t = cv(c.t, 1), pt = (j, k, h) => { const p = k < .5 ? b[j].clone().lerp(m[j], k * 2) : m[j].clone().lerp(t[j], k * 2 - 1), d = V(p.x, 0, p.z - zc).normalize(); p.addScaledVector(d, h + Math.sin(k * PI) * .003); return p.toArray(); };
    W = p => blend(two('chest', 'neck', .18)(), wJ(p), sm(K.neck + .03, K.neck - .01, p[1])); const ks = [0, .15, .35, .55, .75, .9, 1];
    grid(ks.map(k => Array.from({ length: N + 1 }, (_, j) => pt(j, k, .004))), her ? '#e4e8f0' : '#dde2ec', 0); grid(ks.map(k => Array.from({ length: N + 1 }, (_, j) => { const p = pt(j, k, -.004); p.uv = uvOf('C', j / N, 1 - k); return p; })), '#ffffff', 0);
    const rim = Array.from({ length: N + 1 }, (_, j) => pt(j, 1, 0)); tube(rim, .0048, COL.gold, 1, 6); for (const j of [0, N]) tube(ks.map(k => pt(j, k, 0)), .0046, COL.gold, 1, 6); tube(Array.from({ length: N + 1 }, (_, j) => pt(j, .04, .005)), .0028, '#8a93a8', 0, 5);
    for (const s of [1, -1]) { const j = s > 0 ? 4 : N - 4, p = V(...pt(j, .62, .006)), d = V(p.x, 0, p.z - zc).normalize(), u = V(-d.z, 0, d.x); box((x, y, h) => p.clone().addScaledVector(u, x).add(V(0, y, 0)).addScaledVector(d, h).toArray(), -.007, .007, -.010, .010, -.003, .004, COL.gold, 1); } }

  // ================= mangas, bolsas do braço e punhos =================
  const armR = {};
  for (const q of ['r', 'l']) { const s = q === 'r' ? 1 : -1, A = Hd('uparm_' + q), E = Hd('farm_' + q), Hn = Hd('hand_' + q), d1 = E.clone().sub(A).normalize(), d2 = Hn.clone().sub(E).normalize();
    const c0 = t => { const w = .055, k = cl((t - L1 + w) / (2 * w), 0, 1), a = A.clone().addScaledVector(d1, Math.min(t, L1 - w)); if (t <= L1 - w) return A.clone().addScaledVector(d1, t); if (t >= L1 + w) return E.clone().addScaledVector(d2, t - L1); const p0 = a, p2 = E.clone().addScaledVector(d2, w); return p0.multiplyScalar((1 - k) * (1 - k)).addScaledVector(E, 2 * k * (1 - k)).addScaledVector(p2, k * k); }, dr = t => d1.clone().lerp(d2, cl((t - L1 + .055) / .11, 0, 1)).normalize();
    const fr = t => { const d = dr(t), u = V(s, .25, 0); u.addScaledVector(d, -u.dot(d)).normalize(); return [d, u, V(0, 0, 0).crossVectors(u, d).multiplyScalar(s)]; };
    // medida do braço em volta do eixo
    const ok = is(new RegExp('^(uparm|farm)_' + q)), bin = new Float32Array(60); for (let v = 0; v < nv; v++) if (ok(v)) { const p = V(X[v * 3], X[v * 3 + 1], X[v * 3 + 2]), t = p.clone().sub(A).dot(d1) < L1 ? p.clone().sub(A).dot(d1) : L1 + p.clone().sub(E).dot(d2), i = Math.round((t + .05) / .01); if (i < 0 || i > 59) continue; const r = p.distanceTo(c0(t)); if (r < .12) for (let e = -1; e <= 1; e++) if (i + e >= 0 && i + e < 60) bin[i + e] = Math.max(bin[i + e], r); }
    const kx = Lc / K.armN, rad = t => { const r = tab(K.arm, t / kx)[1], b = bin[cl(Math.round((t + .05) / .01), 0, 59)]; return t > .06 ? Math.max(r, b + .008) : r; }, Pm = (t, a, h) => { const [, u, v] = fr(t); return c0(t).addScaledVector(u, Math.cos(a) * (rad(t) + h)).addScaledVector(v, Math.sin(a) * (rad(t) + h)).toArray(); };
    armR[q] = { Pm, fr, c0, rad }; const wA = near(new RegExp('^(chest|clav|uparm_' + q + '|farm_' + q + '|hand_' + q + ')')); W = wA; const N = 24, ts = []; for (let t = -.05 * kx; t < Lc - .030; t += .0125) ts.push(t); ts.push(Lc - .028);
    grid([Array.from({ length: N + 1 }, () => { const p = c0(-.056 * kx).toArray(); p.uv = uvOf('S', .5, 0); return p; }), ...ts.map(t => Array.from({ length: N + 1 }, (_, j) => { const a = -PI + j / N * P2, el = Math.exp(-(((t - L1) / .065) ** 2)), lo = sm(Lc * .6, Lc * .92, t), am = (.0018 + .0062 * el + .0068 * lo) * sm(.02, .12, t) * sm(Lc - .026, Lc - .05, t); const p = Pm(t, a, Math.max(-.003, fold(a + s, t * 9, 3 + s) * am) + .001); p.uv = uvOf('S', .5 + a / P2, t / Lc); return p; }))], '#ffffff', 0, { wrap: true });
    // punho canelado
    const n = 44; grid([[Lc - .032, -.012], [Lc - .027, -.006], [Lc - .020, -.005], [Lc - .006, -.007], [Lc + .010, -.010], [Lc + .018, -.013], [Lc + .019, -.020]].map(([t, h]) => Array.from({ length: n + 1 }, (_, j) => { const a = j % n / n * P2, [, u, v] = fr(t), r = Math.max(rad(Lc - .030) + h, bin[cl(Math.round((t + .05) / .01), 0, 59)] + .004) + (j % 2 ? .001 : -.001), p = c0(t).addScaledVector(u, Math.cos(a) * r).addScaledVector(v, Math.sin(a) * r).toArray(); p.c = j % 2 ? '#2b4c94' : '#162a58'; return p; })), '#ffffff', 0, { wrap: true });
    // tira do braço com bolsa
    { const t0 = her ? .118 : .112, g = (x, y, h) => Pm(-y, x / .062, h), L = []; for (let i = 0; i <= 28; i++) L.push([(-PI + i / 28 * P2) * .062, -t0]); strap(g, L, .0095, .006, COL.dark, { edge: '#0e0f13' }); W = rigid(wA, Pm(t0, 0, 0)); const m = plane(g, 0, -t0 + .004); if (her) pouch((x, y, h) => m(x, y, h + .008), .022, .030, .022); else { const f = (x, y, h) => m(x, y, h + .006); box(f, -.028, .028, -.036, .030, -.004, .020, '#223f7e', 0, .14); box(f, -.030, .030, .000, .036, -.006, .0255, '#2b4c94', 0, .16); tube([f(-.029, .001, .023), f(.029, .001, .023)], .0018, COL.gold, 1, 4); box(f, -.006, .006, -.004, .010, .022, .0295, COL.gold, 1); }
      if (!her) { W = near(new RegExp('^(farm_' + q + ')')); const tw = Lc - .004, L2_ = []; for (let i = 0; i <= 24; i++) L2_.push([(-PI + i / 24 * P2) * .062, -tw]); strap((x, y, h) => { const p = Pm(-y, x / .062, h - .004); return p; }, L2_, .0065, .000, '#24262e', { edge: '#101116' }); buckle(plane((x, y, h) => Pm(-y, x / .062, h - .004), .2 * .062, -tw), 0, 0, .008, .0085, .004, COL.gold, .0022, .004); } }
  }

  // ================= alças do arnês =================
  { const y = her ? 0 : .062, x = her ? 0 : .02; W = wJ; for (const s of [1, -1]) { const m = (a, yy, h) => tp0(s > 0 ? a / .17 : P2 - a / .17, yy, Math.max(h, 0) + .0), g = (a, yy, h) => { const p = tp(s > 0 ? a / .17 : P2 - a / .17, yy, h); return p; };
      const L = [[1.72, 1.205], [1.45, 1.215], [1.22, 1.245], [1.02, 1.290], [.90, 1.340], [.86, 1.385], [.92, 1.418], [1.10, 1.442], [1.38, 1.455], [1.70, 1.457], [2.02, 1.450], [2.28, 1.430], [2.44, 1.395], [2.52, 1.355]].map(([a, b]) => [a * .17, b + y, b > 1.4 ? .004 : 0]); const C = curve(L.map(p => [p[0], p[1], p[2]]), 44); strap(g, C, .0135, .0105, COL.dark, { edge: '#0d0e12', th: .007 });
      const B2 = [[1.72, 1.205], [2.05, 1.215], [2.32, 1.250], [2.50, 1.300], [2.55, 1.345]].map(([a, b]) => [a * .17, b + y]); strap(g, curve(B2.map(p => [p[0], p[1], 0]), 18), .0115, .0098, COL.dark2, { edge: '#0d0e12', th: .007 });
      for (const [a, b, r] of [[.875, 1.378, .1], [.955, 1.312, .35]]) { const q = plane(g, a * .17, b + y, r); W = rigid(wJ, g(a * .17, b + y, 0)); buckle(q, 0, 0, .0125, .0125, .010, her ? '#8f95a3' : COL.gold, .0028, .006); W = wJ; } } }

  // ================= luvas sem dedos =================
  for (const q of ['r', 'l']) { const re = is(new RegExp('^(hand_' + q + '|f\\d1_' + q + ')')), Hn = Hd('hand_' + q), E = Hd('farm_' + q), d = Hn.clone().sub(E).normalize(), fa = is(new RegExp('^farm_' + q)), tw = v => (X[v * 3] - Hn.x) * d.x + (X[v * 3 + 1] - Hn.y) * d.y + (X[v * 3 + 2] - Hn.z) * d.z; shell(v => re(v) || fa(v) && tw(v) > -.040, .0030, v => fa(v) ? '#101218' : '#262932', null, 2);
    for (let f = 2; f <= 5; f++) { const k = 'f' + f + '1_' + q, k2 = 'f' + f + '2_' + q, a = Hd(k), b = Hd(k2), ax = b.clone().sub(a).normalize(), hb = new RegExp('^f' + f + '1_' + q); W = one(k);
      // anel no fim da luva e tacha na junta
      const R = is(hb); let rr = 0, n = 0; for (let v = 0; v < nv; v++) if (R(v)) { const p = V(X[v * 3], X[v * 3 + 1], X[v * 3 + 2]).sub(a), t = p.dot(ax), l = b.distanceTo(a); if (t > l * .5 && t < l * 1.1) { rr += p.addScaledVector(ax, -t).length(); n++; } } rr = n ? rr / n : .009; const o = a.clone().lerp(b, .86), u = V(0, 1, 0).addScaledVector(ax, -ax.y).normalize(), v2 = V(0, 0, 0).crossVectors(ax, u); ring(Array.from({ length: 12 }, (_, i) => o.clone().addScaledVector(u, Math.cos(i / 12 * P2) * (rr + .0012)).addScaledVector(v2, Math.sin(i / 12 * P2) * (rr + .0012)).toArray()), .0016, '#0d0e12', 2, 5);
      if (f < 5 || !her) { W = one('hand_' + q); const out = a.clone().sub(Hn).normalize(), side = V(q === 'r' ? 1 : -1, .35, 0); side.addScaledVector(ax, -side.dot(ax)).normalize(); let best = null, bd = 0; for (let v = 0; v < nv; v++) if (re(v)) { const p = V(X[v * 3], X[v * 3 + 1], X[v * 3 + 2]).sub(a); if (Math.abs(p.dot(ax)) < .008 && Math.abs(p.dot(V(0, 0, 0).crossVectors(ax, side))) < .006) { const h = p.dot(side); if (h > bd) { bd = h; best = p; } } } if (best) { const c = a.clone().addScaledVector(side, bd + .002), w = V(0, 0, 0).crossVectors(ax, side); box((x, y, h) => c.clone().addScaledVector(ax, x).addScaledVector(w, y).addScaledVector(side, h).toArray(), -.0052, .0052, -.0045, .0045, -.003, .0042, COL.gold, 1, .3); } } } }

  // ================= tênis de cano alto com sola acesa =================
  for (const q of ['r', 'l']) { const s = q === 'r' ? 1 : -1, A = Hd('foot_' + q), F = Tl('toe_' + q), dx = F.x - A.x, dz = F.z - A.z, l = Math.hypot(dx, dz), fx = dx / l, fz = dz / l, ok = is(new RegExp('^(foot|toe)_' + q)), Nk = 24; const lat = (x, z) => ((x - A.x) * -fz + (z - A.z) * fx) * s, lon = (x, z) => (x - A.x) * fx + (z - A.z) * fz; let k0 = 9, k1 = -9; for (let v = 0; v < nv; v++) if (ok(v)) { const u = lon(X[v * 3], X[v * 3 + 2]); k0 = Math.min(k0, u); k1 = Math.max(k1, u); } k0 -= .010; k1 += .012;
    const wo = new Float32Array(Nk + 1), wi = new Float32Array(Nk + 1), tY = new Float32Array(Nk + 1); for (let v = 0; v < nv; v++) if (ok(v)) { const x = X[v * 3], y = X[v * 3 + 1], z = X[v * 3 + 2], i = Math.round((lon(x, z) - k0) / (k1 - k0) * Nk), a = lat(x, z); for (let e = -1; e <= 1; e++) { const j = cl(i + e, 0, Nk); wo[j] = Math.max(wo[j], a); wi[j] = Math.max(wi[j], -a); if (Math.abs(a) < .03) tY[j] = Math.max(tY[j], y); } }
    const smo = (a, i) => (a[cl(i - 1, 0, Nk)] + 2 * a[i] + a[cl(i + 1, 0, Nk)]) / 4, at = (a, k) => { const x = k * Nk, i = Math.min(Nk - 1, x | 0); return mix(smo(a, i), smo(a, i + 1), x - i); }, cap = k => Math.sqrt(Math.max(.0, 1 - Math.pow(cl((k - .84) / .16, 0, 1), 2.4))) * Math.sqrt(Math.max(0, 1 - Math.pow(cl((.10 - k) / .10, 0, 1), 2.4))), wd = k => { const c = cap(k); return [Math.max(.004, (at(wo, cl(k, .06, .9)) + .0075) * c), Math.max(.004, (at(wi, cl(k, .06, .9)) + .0075) * c)]; };
    const P = (k, x, y) => { const u = mix(k0, k1, k); return [A.x + fx * u - fz * x * s, y, A.z + fz * u + fx * x * s]; }, ft = bi['foot_' + q], to = bi['toe_' + q], sh = bi['shin_' + q]; W = p => { const t = cl((lon(p[0], p[2]) - l + .060) / .035, 0, 1), k = sm(.110, .165, p[1]) * .55; return pack([[ft, (1 - t) * (1 - k)], [to, t], [sh, (1 - t) * k]].filter(x => x[1] > 0)); };
    const ks = [0, .012, .03, .06, .10, .16, .23, .31, .39, .47, .55, .63, .71, .78, .84, .89, .93, .96, .982, .994, 1], loop = (f, up) => { const o = []; for (const k of ks) o.push(P(k, wd(k)[0] * f, up(k))); for (let i = ks.length - 1; i >= 0; i--) o.push(P(ks[i], -wd(ks[i])[1] * f, up(ks[i]))); o.push(o[0].slice()); return o; }, sp = k => k > .74 ? .016 * Math.pow((k - .74) / .26, 2) : k < .06 ? .004 * (1 - k / .06) : 0, mid = k => .034 + .006 * Math.pow(1 - k, 2) + sp(k) * .8;
    // sola: borracha acesa em duas camadas e fio branco
    grid([loop(.86, k => sp(k) + .001), loop(1.02, k => sp(k) + .001)], '#1aa6d8', 4); grid([loop(1.02, k => sp(k) + .001), loop(1.075, k => .006 + sp(k)), loop(1.095, k => .010 + sp(k)), loop(1.06, k => .0125 + sp(k)), loop(1.095, k => .015 + sp(k)), loop(1.09, k => .020 + sp(k)), loop(1.05, k => .024 + sp(k))].map((r, i) => r.map(p => { p.c = ['#148fc0', '#1fb4e4', '#2fd0f8', '#0f7fb0', '#2fd0f8', '#5fe2ff', '#8ceeff'][i]; return p; })), '#ffffff', 4, { wrap: true }); grid([loop(1.05, k => .024 + sp(k)), loop(1.075, k => .028 + sp(k) * .9), loop(1.02, k => mid(k) + .002)], '#dfe5ee', 0, { wrap: true });
    { const c = loop(.86, k => sp(k) + .001), n = ks.length; for (let i = 0; i < n - 1; i++) grid([[c[i].slice(), c[2 * n - 1 - i].slice()], [c[i + 1].slice(), c[2 * n - 2 - i].slice()]], '#1487b8', 4); }
    // cabedal: arcos de um lado ao outro; atrás abre em cano alto
    const top = her ? .176 : .184, ky = k => Math.max(at(tY, k) + .010, mid(k) + .006), n = 22, kk = [0, .02, .05, .09, .14, .20, .26, .32, .38, .43, .48, .54, .60, .66, .72, .78, .84, .89, .93, .96, .985, 1], kO = .40;
    const sec = (k, j) => { const [a, b] = wd(k), t = j / n * PI, c = Math.cos(t), sn = Math.sin(t), y0 = mid(k), y1 = ky(k); return P(k, (c > 0 ? a : b) * Math.sign(c) * Math.pow(Math.abs(c), .62) * .98, y0 + (Math.max(y1, y0 + .002) - y0) * Math.pow(sn, .60)); };
    const suv = p => uvOf('K', (lon(p[0], p[2]) - k0) / (k1 - k0), (.21 - p[1]) / .21), fr_ = kk.filter(k => k >= kO - .03), RU = fr_.map(k => Array.from({ length: n + 1 }, (_, j) => { const p = sec(k, j); p.uv = suv(p); return p; })); RU.push(Array.from({ length: n + 1 }, () => { const p = P(1.004, 0, mid(1) + .001); p.uv = suv(p); return p; }));
    grid(RU, '#ffffff', 2.5);
    // cano: anéis em volta do tornozelo
    const cz = V(...P(.215, 0, 0)), ang = 34, legR = y => { const g = dn(K.LG, .2); return 0; }; const baseP = t => { const c = Math.cos(t), k = .215 + (c > 0 ? c * .235 : c * .215), [a, b] = wd(cl(k, .0, 1)); return [k, (Math.sin(t) > 0 ? a : b) * Math.sin(t)]; };
    const ringAt = (y, f) => Array.from({ length: ang + 1 }, (_, i) => { const t = i % ang / ang * P2, c = Math.cos(t), sn = Math.sin(t), kF = mix(.215, .455, 1), up = sm(mid(.2), top, y); const rf = mix(.245, .150, Math.pow(up, .8)), rb = mix(.212, .150, Math.pow(sm(.03, .10, y), .8)) + .012 * sm(.13, top, y), k = .215 + (c > 0 ? c * rf : c * rb) * f, [a, b] = wd(.26), ww = mix(1, .86, up) * f; const x = (sn > 0 ? a : b) * Math.sign(sn) * Math.pow(Math.abs(sn), .82) * ww; const yy = y + (y > .15 ? .010 * Math.max(0, -c) - .004 * Math.max(0, c) : 0); const p = P(k, x, yy); return p; });
    const hs = [.036, .050, .068, .086, .104, .122, .140, .156, top - .008, top]; grid(hs.map((y, i) => ringAt(y, 1 + (i === hs.length - 1 ? .02 : i > 5 ? .035 : 0)).map(p => { p.uv = suv(p); return p; })), '#ffffff', 2.5, { wrap: true });
    grid([ringAt(top, 1.02), ringAt(top + .003, .95), ringAt(top - .006, .86), ringAt(.10, .80)].map(r => r.map(p => p.slice(0, 3))), '#1b2c58', 0, { wrap: true }); ring(ringAt(top - .001, 1.03).slice(0, -1).map(p => p.slice(0, 3)), .0036, '#c3cad8', 0, 5);
    // língua, cadarço e tira com etiqueta acesa
    { const mT = (x, y, h) => { const t = cl((y - .085) / (top + .018 - .085), 0, 1), k = mix(.475, .372, t); const p = P(k, x, y); p[0] += fx * h; p[2] += fz * h; p[1] += h * .35; return p; }; grid(Array.from({ length: 11 }, (_, a) => { const y = mix(.080, top + .022, a / 10), w = .0225 * (a > 8 ? [1, .93, .72][a - 8] : 1); return [[-1, -.010], [-1, -.003], [-.7, .0025], [0, .0045], [.7, .0025], [1, -.003], [1, -.010]].map(([x, h]) => mT(x * w, y, h)); }), '#dde2eb', 0); box(mT, -.0105, .0105, top - .002, top + .012, .002, .0068, '#22c3f0', 4, .25);
      for (let i = 0; i < 5; i++) { const k = .47 + i * .052, y = ky(k) + .003; tube([P(k, -.028, y - .012), P(k + .010, -.010, y + .0015), P(k + .010, .010, y + .0015), P(k, .028, y - .012)], .0029, i % 2 ? '#2b4c94' : '#e8ecf3', 0, 5); }
      const st = y => Array.from({ length: 19 }, (_, i) => { const t = -1.95 + i / 18 * 3.9, rr = ringAt(y, 1.075), f = ((t + P2) % P2) / P2 * ang, j = f | 0, k = f - j, a = rr[j], b = rr[(j + 1) % ang]; const p = a.map((v, z) => mix(v, b[z], k)); p[0] += fx * .006 * Math.max(0, Math.cos(t)); p[2] += fz * .006 * Math.max(0, Math.cos(t)); return p; }); grid([st(.119), st(.121), st(.142), st(.144)], '#eef1f6', 0); grid([st(.1175), st(.119)], '#8a93a8', 0); }
    // puxador do calcanhar e friso
    tube([P(.030, 0, .128), P(.010, 0, .142), P(.012, 0, top - .014), P(.048, 0, top + .002)], .0040, her ? COL.gold : '#2b4c94', her ? 1 : 0, 6);
  }

  // ================= asas de cristal com arco dourado =================
  const [wy, wz] = K.wing, zb = her ? .098 : .050 + wz;
  const spec = [ // base (x, y), ponta (x, y), largura
    [[.292, 1.508], [.545, 1.735], .036], [[.270, 1.480], [.545, 1.628], .040], [[.246, 1.448], [.522, 1.532], .041], [[.222, 1.418], [.480, 1.446], .040], [[.198, 1.392], [.424, 1.372], .038], [[.172, 1.366], [.352, 1.312], .035], [[.146, 1.342], [.272, 1.268], .031]];
  const spec2 = [[[.262, 1.520], [.418, 1.638], .026], [[.240, 1.488], [.408, 1.556], .028], [[.216, 1.454], [.378, 1.482], .029], [[.192, 1.420], [.334, 1.414], .028], [[.166, 1.386], [.284, 1.354], .026], [[.140, 1.358], [.226, 1.304], .023]];
  const sweep = x => zb + .012 + Math.pow(Math.max(0, x - .06), 1.15) * .62;
  for (const s of [1, -1]) { W = one('chest'); B = G; const wp = (x, y, h) => { const p = [s * x, y + wy, sweep(x) + h]; p.fl = s * (1 + cl((x - .06) / .5, 0, 1)); return p; };
    // penas: lâmina facetada com nervura no meio e fio claro na borda
    const blade = ([a, b, w], h, al, c0, c1, c2) => { const dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy), nx = -dy / L, ny = dx / L, pr = [[0, .30], [.12, .62], [.30, .90], [.50, 1], [.68, .90], [.84, .60], [.94, .28], [1, 0]], q = (t, k, z) => { const bend = Math.sin(t * PI) * -.012, x = a[0] + dx * t + nx * (w * .5 * k + bend), y = a[1] + dy * t + ny * (w * .5 * k + bend); return wp(x, y, h + z); };
      const cc = t => t < .5 ? new T.Color(c0).lerp(new T.Color(c1), t * 2) : new T.Color(c1).lerp(new T.Color(c2), t * 2 - 1), row = (t, r) => [[-1, 0, .30], [-.80, .003, 0], [0, .0085, -.06], [.72, .003, .06], [1, 0, .42]].map(([k, z, lum]) => { const p = q(t, k * r, z * (1 - t * .6)); p.c = '#' + cc(t).lerp(new T.Color(lum > 0 ? '#e9ffff' : '#0a78b8'), Math.abs(lum)).getHexString(); p.al = al; return p; });
      const R = pr.map(([t, r]) => row(t, r)); for (let j = 0; j < 4; j++) grid(R.map(r => [r[j], r[j + 1]].map(p => Object.assign(p.slice(), { c: p.c, al: p.al, fl: p.fl }))), '#fff', 6); grid(R.map(r => [r[4], r[0]].map(p => Object.assign([p[0], p[1], p[2] - .004], { c: '#' + new T.Color(p.c).lerp(new T.Color('#3cc4f2'), .45).getHexString(), al: p.al, fl: p.fl }))), '#fff', 6); };
    spec.forEach((f, i) => blade(f, -.006 * i, .93, '#1597d6', '#3ccfff', '#b8f6ff')); spec2.forEach((f, i) => blade(f, .014 - .004 * i, .96, '#2fc0f2', '#7ce8ff', '#e2feff'));
    // brilho atrás das penas
    { const c = [.33, 1.475], R = [0, .5, 1].map((r, i) => Array.from({ length: 17 }, (_, j) => { const a = j / 16 * P2, p = wp(Math.max(.05, c[0] + Math.cos(a) * r * .30), c[1] + Math.sin(a) * r * .30, -.030); p.c = '#39cfff'; p.al = [.30, .13, 0][i]; return p; })); grid(R, '#fff', 8); }
    // arco dourado: curva em S com gancho na ponta
    B = S; const C = curve([[.070, 1.292, 0], [.098, 1.322, 0], [.128, 1.362, 0], [.148, 1.412, 0], [.178, 1.462, 0], [.226, 1.500, 0], [.276, 1.532, 0], [.306, 1.572, 0], [.322, 1.622, 0]], 26);
    const R = C.map((p, i) => { const t = i / 26, a = C[Math.max(0, i - 1)], b = C[Math.min(26, i + 1)], dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1, nx = -dy / l, ny = dx / l, r = .0165 * Math.pow(Math.sin(cl(t * .86 + .12, 0, 1) * PI), .55) * (1 - .25 * t) + .001; return [[1, 0], [.62, .8], [-.1, 1], [-.8, .7], [-1, 0], [-.6, -.7], [.5, -.7], [1, 0]].map(([k, z]) => { const q = wp(p[0] + nx * k * r, p[1] + ny * k * r, .016 + z * r * .85); return q; }); });
    for (let j = 0; j < 7; j++) grid(R.map(r => [r[j], r[j + 1]].map(p => Object.assign(p.slice(), { fl: p.fl }))), j === 1 || j === 2 ? '#e8bf69' : j === 0 || j === 3 ? '#d3a045' : '#9a6d28', 1);
    { const o = wp(.082, 1.305, .022), m = (x, y, h) => Object.assign([o[0] + x, o[1] + y, o[2] + h], { fl: o.fl }); box(m, -.020, .020, -.026, .024, -.040, .004, '#c08f3a', 1, .3); box(m, -.010, .010, -.014, .014, .002, .010, '#46dcff', 4, .35); } }
  // base do arnês nas costas, onde as asas prendem
  { W = one('chest'); const bz = y => tp(PI, y, 0)[2]; const y0 = 1.305 + wy, m = (x, y, h) => [x, y0 + y, Math.max(bz(y0 + y), bz(y0)) + h]; for (const s of [1, -1]) box((x, y, h) => m(s * .088 + x, y, h), -.021, .021, -.040, .040, -.006, .020, '#22252e', 2, .2); }

  // ================= auréola =================
  { B = G; W = one('head'); const c = her ? [0, 1.850, -.030] : [0, 1.945, -.030], n = 40, tilt = .10, rg = (r, y) => Array.from({ length: n + 1 }, (_, j) => { const a = j % n / n * P2, x = Math.sin(a) * r, z = Math.cos(a) * r, p = [c[0] + x, c[1] + y + z * tilt, c[2] + z]; p.fl = 5; return p; }), pr = [[.086, .0045], [.092, .0060], [.098, .0045], [.100, 0], [.098, -.0045], [.092, -.0060], [.086, -.0045], [.0845, 0], [.086, .0045]], cc = ['#ffe9ae', '#ffd777', '#e8b04a', '#c98f34', '#a87222', '#3fd6ff', '#8ff0ff', '#c8faff']; for (let i = 0; i < 8; i++) grid([rg(...pr[i]), rg(...pr[i + 1])], cc[i], 7);
    grid([rg(.066, 0), rg(.084, 0)].map((r, i) => r.map(p => { p.al = i ? .34 : 0; p.c = '#6fe6ff'; return p; })), '#fff', 8); grid([rg(.099, 0), rg(.126, 0)].map((r, i) => r.map(p => { p.al = i ? 0 : .34; p.c = her ? '#7fe4ff' : '#ffc860'; return p; })), '#fff', 8); B = S; }

  hair(); if (her) headset(); else katana();

  // ================= cabelo =================
  function hair() { W = one('head'); const h = K.head, cen = V(...h), ok = is(/^head/); // crânio medido
    const nT = 40, nP = 24, R = new Float32Array(nT * nP); for (let v = 0; v < nv; v++) if (ok(v)) { const p = V(X[v * 3], X[v * 3 + 1], X[v * 3 + 2]).sub(cen), r = p.length(), t = Math.round((Math.atan2(p.x, -p.z) + P2) % P2 / P2 * nT) % nT, f = Math.round(Math.acos(cl(p.y / r, -1, 1)) / PI * (nP - 1)); for (let e = -1; e <= 1; e++) for (let g = -1; g <= 1; g++) { const i = cl(f + g, 0, nP - 1) * nT + (t + e + nT) % nT; if (R[i] < r) R[i] = r; } }
    const sk = (t, f, o) => { const x = ((t % P2) + P2) % P2 / P2 * nT, y = cl(f, 0, PI) / PI * (nP - 1), i = x | 0, j = Math.min(nP - 2, y | 0), g = (a, b) => R[b * nT + a % nT] || .1, r = mix(mix(g(i, j), g(i + 1, j), x - i), mix(g(i, j + 1), g(i + 1, j + 1), x - i), y - j) + o; return V(Math.sin(t) * Math.sin(f) * r, Math.cos(f) * r, -Math.cos(t) * Math.sin(f) * r).add(cen); };
    // linha do cabelo: ângulo máximo (a partir do topo) para cada direção; 0 = testa, PI = nuca
    const HL = her ? [[0, .86], [.45, .90], [.80, 1.06], [1.05, 1.42], [1.25, 1.60], [1.45, 1.52], [1.75, 1.62], [2.1, 1.98], [2.6, 2.18], [PI, 2.22]] : [[0, .90], [.35, .90], [.65, .98], [.90, 1.12], [1.08, 1.45], [1.25, 1.62], [1.45, 1.50], [1.75, 1.62], [2.1, 1.95], [2.6, 2.12], [PI, 2.16]], hl = t => { const a = Math.abs(U(t)); return tab(HL, a)[1]; }; function U(t) { t = ((t % P2) + P2) % P2; return t > PI ? t - P2 : t; }
    const huv = (u, v) => uvOf('H', .06 + .88 * Math.abs((((u + 1) % 2) + 2) % 2 - 1), .02 + .96 * v), N = 56, M_ = 14;
    if (!her) { // penteado para trás, preso em coque
      const bun = V(0, h[1] + .118, h[2] + .040), bd = V(0, .92, .40).normalize();
      grid(Array.from({ length: M_ + 1 }, (_, i) => Array.from({ length: N + 1 }, (_, j) => { const t = j % N / N * P2, e = sk(t, hl(t), .0012), k = i / M_, f0 = hl(t), top = bun.clone().addScaledVector(bd, -.012), p = e.clone().lerp(top, k), d = p.clone().sub(cen), l = d.length(), f = Math.acos(cl(d.y / l, -1, 1)), tt = Math.atan2(d.x, -d.z), sf = sk(tt, f, .0015 + .0095 * Math.pow(sm(0, .30, k), .8) + (j % 2 ? .0011 : -.0011) * sm(0, .2, k) * (1 - k)), o = (k > .9 ? sf.lerp(top, (k - .9) * 6) : sf).toArray(); o.uv = huv(j / N * 4, k); return o; })), '#ffffff', 3, { wrap: true });
      const u = V(1, 0, 0), v = V(0, 0, 0).crossVectors(bd, u); const c = bun.clone().addScaledVector(bd, .024); grid(Array.from({ length: 13 }, (_, i) => Array.from({ length: 41 }, (_, j) => { const f = i / 12, e = -1.35 + f * 2.85, a = j % 40 / 40 * P2 + f * 1.6, g = Math.abs(Math.sin(j % 40 / 40 * PI * 5)), r = .0290 * (1 + .16 * (Math.pow(g, .6) - .5)), p = c.clone().addScaledVector(bd, Math.sin(e) * r * .92).addScaledVector(u, Math.cos(a) * Math.cos(e) * r).addScaledVector(v, Math.sin(a) * Math.cos(e) * r).toArray(); p.uv = huv(j / 40 * 3, f); p.c = g < .3 ? '#8c8c8c' : '#ffffff'; return p; })), '#ffffff', 3, { wrap: true });
      ring(Array.from({ length: 18 }, (_, i) => bun.clone().addScaledVector(bd, .001).addScaledVector(u, Math.cos(i / 18 * P2) * .0185).addScaledVector(v, Math.sin(i / 18 * P2) * .0185).toArray()), .0052, COL.gold, 1, 7);
      for (let i = 0; i < 7; i++) { const a = i / 7 * P2 + .3, o = c.clone().addScaledVector(u, Math.cos(a) * .020).addScaledVector(v, Math.sin(a) * .020).addScaledVector(bd, .012); lock([o, o.clone().addScaledVector(u, Math.cos(a) * .010).addScaledVector(v, Math.sin(a) * .010).addScaledVector(bd, .008), o.clone().addScaledVector(u, Math.cos(a + .4) * .018).addScaledVector(v, Math.sin(a + .4) * .018).addScaledVector(bd, .006 + (i % 3) * .005)], .0062, .0030); }
      // fios soltos na testa e nas têmporas
      for (const s of [1, -1]) { lock([sk(s * .34, .74, .010), sk(s * .42, .92, .013), sk(s * .50, 1.12, .012), sk(s * .56, 1.30, .007)], .0052, .0018); }
    } else { // curto, repicado, com franja para o lado
      grid(Array.from({ length: M_ + 1 }, (_, i) => Array.from({ length: N + 1 }, (_, j) => { const t = j % N / N * P2, k = i / M_, f = hl(t) * (1 - k), o = sk(t, f, .0015 + .013 * Math.pow(sm(0, .5, k), .8) * (Math.abs(U(t)) > 1.0 && k < .45 ? .55 : 1) + (j % 2 ? .001 : -.001) * (1 - k)).toArray(); o.uv = huv(j / N * 4, k); return o; })), '#ffffff', 3, { wrap: true });
      const crown = [2.7, .42], pt = (t, f, o) => sk(t, f, o); let n = 0;
      // camadas: cada mecha sai do redemoinho e acompanha a cabeça até a sua ponta
      const strand = (t, f0, f1, w, lift, tw = 0, c) => { const P = []; for (let i = 0; i <= 5; i++) { const k = i / 5; P.push(pt(t + tw * k, mix(f0, f1, k), lift * (.55 + .8 * Math.sin(k * PI * .85)) + (k > .9 ? lift * .25 : 0))); } lock(P, w, w * .27, c); };
      for (const [f0, len, cnt, w, lf] of [[1.55, .62, 17, .0185, .011], [1.18, .74, 21, .0195, .015], [.78, .78, 19, .0205, .019], [.38, .78, 15, .0215, .023], [.06, .70, 10, .0210, .026]]) for (let i = 0; i < cnt; i++) { const t = i / cnt * P2 + rnd() * .22 + n * .37, a = Math.abs(U(t)); n++; if (a < .95 && f0 > .5) continue; const lim = hl(t), e = Math.min(f0 + len * (.8 + rnd() * .4), lim + (a > 2 ? .10 : .02)); if (e - f0 < .22) continue; strand(t, f0, e, w * (.8 + rnd() * .4), lf * (a > 1 && a < 1.9 && f0 > 1 ? .5 : 1), (rnd() - .5) * .25, rnd() < .10 ? '#6fb9e8' : null); }
      // franja: parte da direita dela e cai para a esquerda
      for (let i = 0; i < 15; i++) { const k = i / 14, t0 = mix(.62, -.62, k), t1 = t0 - mix(.55, .34, k) - rnd() * .08, f1 = mix(1.02, 1.36, Math.pow(k, .8)) + rnd() * .07; const P = [pt(t0 + .10, .30, .020), pt(t0, .62, .027), pt(mix(t0, t1, .35), .86, .028), pt(mix(t0, t1, .7), mix(.95, f1, .55), .022), pt(t1, f1, .013)]; lock(P, .0135 * (.85 + rnd() * .3), .0055, i === 11 || i === 4 ? '#6fb9e8' : null); }
      for (const [t, f, c] of [[-1.02, 1.62, 0], [-.94, 1.50, '#6fb9e8'], [1.02, 1.56, 0], [-1.12, 1.70, 0], [1.12, 1.66, 0]]) lock([pt(t, .95, .015), pt(t, 1.18, .016), pt(t * 1.01, 1.42, .010), pt(t * 1.02, f + .10, .006)], .0085, .0035, c || null);
      for (let i = 0; i < 11; i++) { const t = PI + (i - 5) * .17, l = 2.10 + (i % 2) * .08; lock([pt(t, 1.60, .012), pt(t, 1.85, .012), pt(t + .03, l + .10, .008), pt(t + .05, l + .24, .010)], .0100, .0038); }
    }
    // mecha: gomo achatado que afina na ponta
    function lock(P, w, h, c) { const Q = new T.CatmullRomCurve3(P.map(p => p.clone ? p.clone() : V(...p))).getPoints(6), n = Q.length - 1, off = rnd(); grid(Q.map((p, i) => { const t = i / n, d = Q[Math.min(n, i + 1)].clone().sub(Q[Math.max(0, i - 1)]).normalize(), o = p.clone().sub(cen); o.addScaledVector(d, -o.dot(d)).normalize(); const x = V(0, 0, 0).crossVectors(d, o), k = (t < .25 ? mix(.45, 1, t * 4) : Math.pow(1 - (t - .25) / .75, .72)) + .02; return [[1, -.25], [.55, .75], [0, 1], [-.55, .75], [-1, -.25], [0, -.7], [1, -.25]].map(([a, b], j) => { const q = p.clone().addScaledVector(x, a * w * k).addScaledVector(o, b * h * k).toArray(); q.uv = huv(off + j * .035, t); q.c = c ? c : j === 2 ? '#ffffff' : j === 0 || j === 4 ? '#9c9c9c' : '#d8d8d8'; return q; }); }), '#ffffff', c ? 9 : 3, { wrap: true }); }
  }

  // ================= visor e fone (Thay) =================
  function headset() { W = one('head'); const ye = 1.640, gl = (y, o, z = 0) => Array.from({ length: 33 }, (_, j) => { const a = -1.16 + 2.32 * j / 32, x = Math.sin(a) * .0955, ns = Math.max(0, 1 - Math.abs(x) / .020); return [x, y + o * ns, -.036 - .134 * Math.pow(Math.max(0, Math.cos(a)), .72) - z]; });
    B = G; { const L = [[ye + .022, 0, .50, '#e6ffff'], [ye + .018, 0, .30, '#8ff0ff'], [ye + .004, 0, .20, '#46d4ff'], [ye - .010, .004, .24, '#46d4ff'], [ye - .020, .013, .34, '#8ff0ff'], [ye - .0245, .018, .60, '#e6ffff']]; grid(L.map(([y, o, al, c]) => gl(y, o).map((p, j) => { p.al = al + (Math.abs(j / 32 - .30) < .04 || Math.abs(j / 32 - .40) < .02 ? .16 : 0); p.c = c; return p; })), '#fff', 9); }
    B = S; tube(gl(ye + .0235, 0, .0005), .0020, '#3f5f86', 2, 5); tube(gl(ye - .0255, .0185, .0005), .0016, '#5fdcff', 4, 5);
    for (const s of [1, -1]) { const e = gl(ye, 0)[s > 0 ? 32 : 0]; tube(curve([[e[0], ye + .002, e[2]], [s * .0905, ye + .004, -.062], [s * .0935, ye - .004, -.030]], 6), .0045, '#2a2d36', 2, 6);
      // concha: almofada, disco dourado e anel aceso
      const c = V(s * .088, 1.622, -.022), ax = V(s, .06, .02).normalize(), u = V(0, 1, 0).addScaledVector(ax, -ax.y).normalize(), v = V(0, 0, 0).crossVectors(ax, u), pr = (L, cc, kd) => grid(L.map(([h, r]) => Array.from({ length: 29 }, (_, j) => { const t = j % 28 / 28 * P2; return c.clone().addScaledVector(ax, h).addScaledVector(u, Math.cos(t) * r * 1.12).addScaledVector(v, Math.sin(t) * r).toArray(); })), cc, kd, { wrap: true });
      pr([[-.012, .022], [-.010, .030], [.000, .0335], [.008, .032], [.010, .028]], '#1d2028', 2); pr([[.009, .0295], [.015, .0285], [.019, .025], [.0195, .021]], COL.gold, 1); pr([[.0190, .0212], [.0212, .0195], [.0190, .0172]], '#55e0ff', 4); pr([[.0188, .0174], [.0215, .0140], [.0225, .0070], [.0225, .0004]], '#d9b15e', 1); pr([[.0224, .0062], [.0245, .0046], [.0245, .0003]], '#55e0ff', 4); }
    // arco por cima do cabelo
    { const P = Array.from({ length: 21 }, (_, i) => { const a = -1.36 + 2.72 * i / 20; return [Math.sin(a) * .1010, 1.646 + Math.cos(a) * .1330, -.018 + .004 * Math.cos(a)]; }); for (const [r, w, c, k] of [[0, .0105, '#262932', 2], [.0042, .0052, COL.gold, 1]]) grid(P.map((p, i) => { const a = -1.36 + 2.72 * i / 20, n = [Math.sin(a), Math.cos(a)]; return [[-w, -.003], [-w, .002], [w, .002], [w, -.003], [-w, -.003]].map(([z, h]) => [p[0] + n[0] * (h + r), p[1] + n[1] * (h + r), p[2] + z]); }), c, k); }
    // microfone, do lado esquerdo dela
    { const L = curve([[-.100, 1.606, -.034], [-.098, 1.584, -.066], [-.082, 1.566, -.108], [-.056, 1.560, -.146]], 12); tube(L, .0021, '#22252e', 2, 5); const e = L[12]; tube([[e[0] - .004, e[1], e[2] + .004], [e[0] + .012, e[1] + .001, e[2] - .008]], .0052, '#15171d', 2, 7); tube([[e[0] + .006, e[1] + .0055, e[2] - .003], [e[0] + .009, e[1] + .0057, e[2] - .005]], .0014, '#55e0ff', 4, 4); } }

  // ================= espada na cintura (Mayk) =================
  function katana() { W = one('hips'); const c = V(-.222, .992, -.050), d = V(-.20, -.50, .80).normalize(), up = V(-.50, .72, .30); up.addScaledVector(d, -up.dot(d)).normalize(); const sd_ = V(0, 0, 0).crossVectors(d, up), bend = t => .020 * Math.pow(Math.max(0, t) / .60, 2), pt = (t, a, b) => c.clone().addScaledVector(d, t).addScaledVector(up, a + bend(t)).addScaledVector(sd_, b).toArray(), tb = (L, n, col_, kd, ex) => grid(L.map(([t, w, h]) => Array.from({ length: n + 1 }, (_, j) => { const a = j % n / n * P2; const p = pt(t, Math.sign(Math.cos(a)) * Math.pow(Math.abs(Math.cos(a)), .8) * w, Math.sign(Math.sin(a)) * Math.pow(Math.abs(Math.sin(a)), .8) * h); if (ex) ex(p, t, j / n); return p; })), col_, kd, { wrap: true });
    // bainha com linha de luz
    tb([[-.030, .0175, .0125], [.05, .0175, .0125], [.15, .0172, .0122], [.25, .0168, .0118], [.35, .0162, .0114], [.44, .0156, .0110], [.52, .0150, .0104], [.575, .0142, .0098]], 14, '#1a1d27', 2); for (const e of [1, -1]) { const P = [.16, .24, .30, .318, .336, .42, .50, .566].map((t, i) => pt(t, i === 3 ? .006 : i === 4 ? -.004 : -.002, e * .0118)); tube(P, .0021, '#4fdfff', 4, 5); }
    tb([[.555, .0165, .0120], [.560, .0185, .0138], [.600, .0175, .0128], [.618, .0120, .0088], [.620, .0010, .0010]], 12, COL.gold, 1); for (const t of [.028, .075, .122]) tb([[t - .007, .0185, .0132], [t - .005, .0212, .0156], [t + .005, .0212, .0156], [t + .007, .0185, .0132]], 12, t === .075 ? '#e8bf69' : COL.gold, 1);
    // guarda, gola e cristal
    tb([[-.050, .0120, .0090], [-.049, .0400, .0310], [-.043, .0420, .0330], [-.037, .0400, .0310], [-.036, .0120, .0090]], 8, COL.gold, 1); tb([[-.036, .0215, .0160], [-.012, .0205, .0150], [-.011, .0180, .0130]], 12, '#e8bf69', 1); for (const e of [1, -1]) { const m = (x, y, h) => pt(-.043 + x * .3, y, e * (.0300 + h)); box(m, -.012, .012, -.0075, .0075, .000, .0060, '#55e0ff', 4, .3); }
    // cabo trançado
    tb([[-.052, .0162, .0128], [-.12, .0150, .0118], [-.20, .0148, .0116], [-.262, .0156, .0124]], 12, '#0f3a4c', 4.4); for (let i = 0; i < 11; i++) for (const e of [1, -1]) { const t = -.060 - i * .0186, P = Array.from({ length: 9 }, (_, j) => { const a = e * (j / 8 * PI) + (e > 0 ? 0 : 0), k = t - .0186 * j / 8; return pt(k, Math.cos(a) * .0172, Math.sin(a) * .0136); }); tube(P, .0031, '#1b2434', 2, 4); const P2_ = P.map((p, j) => { const a = e * (j / 8 * PI), k = t - .0186 * (1 - j / 8); return pt(k, Math.cos(a) * .0170, Math.sin(a) * .0134); }); tube(P2_, .0031, '#232e42', 2, 4); }
    tb([[-.258, .0178, .0142], [-.266, .0192, .0156], [-.286, .0190, .0154], [-.292, .0140, .0110], [-.293, .0005, .0005]], 10, COL.gold, 1);
    // suporte dourado e tiras presas no cinto
    { const m = (x, y, h) => pt(.040 + x, y - .004, h); for (const t of [.012, .064]) { const P = Array.from({ length: 13 }, (_, j) => { const a = j / 12 * P2; return pt(t, Math.cos(a) * .0225, Math.sin(a) * .0170); }); tube(P, .0045, '#24262e', 2, 6, false); } W = wHip; const a = pt(.038, .012, .016); const L = curve([pt(.012, .004, -.018), HP((P2 - 1.10) * .16, K.belt - .052, .012), HP((P2 - .72) * .16, K.belt - .030, .010)], 8), L2_ = curve([pt(.064, .010, .010), HP((P2 - 1.75) * .16, K.belt - .040, .014), HP((P2 - 2.15) * .16, K.belt - .020, .010)], 8); for (const q of [L, L2_]) grid(q.map((p, i) => { const f = frame(q, i), n = V(p[0], 0, p[2] + .02).normalize(), u = V(0, 0, 0).crossVectors(f[0], n).normalize(); return [[-1, -.002], [-1, .002], [1, .002], [1, -.002], [-1, -.002]].map(([x, h]) => V(...p).addScaledVector(u, x * .011).addScaledVector(n, h).toArray()); }), COL.gold, 1); } }

  // ================= corpo que aparece =================
  const leg = is(/^(hips|thigh|shin|foot|toe)/), foot = is(/^(foot|toe)/), arm = is(/^(uparm|farm)/), hd = is(/^head/), wr = {}; for (const q of ['l', 'r']) { const h = Hd('hand_' + q), e = Hd('farm_' + q); wr[q] = { h, d: h.clone().sub(e).normalize() }; } const tw = v => { const w = wr[X[v * 3] < 0 ? 'l' : 'r']; return (X[v * 3] - w.h.x) * w.d.x + (X[v * 3 + 1] - w.h.y) * w.d.y + (X[v * 3 + 2] - w.h.z) * w.d.z; };
  const hid = v => { const x = X[v * 3], y = X[v * 3 + 1], z = X[v * 3 + 2]; if (foot(v)) return y < .125; if (leg(v) || tor(v) && y < K.top - .03) return y < K.top - .025 && !(y > .125 && y < .222); if (arm(v)) return tw(v) < -.055 && (y < K.neck || Math.abs(x) > .15); if (!her && tor(v)) return y < 1.60 && !nk(v) || nk(v) && y < 1.58; if (tor(v)) return y > 1.185 && y < 1.44 && !(z < -.02 && Math.abs(x) < .02 && 0); return false; };
  const keep = []; for (let f = 0; f < D.idx.length; f += 3) { const a = D.idx[f], b = D.idx[f + 1], c = D.idx[f + 2]; if (!(hid(a) && hid(b) && hid(c))) keep.push(a, b, c); }

  const geo = b => { const g = new T.BufferGeometry(), n = b.p.length / 3, N = new Int8Array(n * 3); for (let i = 0; i < n; i++) { const l = Math.hypot(b.n[i * 3], b.n[i * 3 + 1], b.n[i * 3 + 2]) || 1; for (let k = 0; k < 3; k++) N[i * 3 + k] = b.n[i * 3 + k] / l * 127; } g.setAttribute('position', new T.BufferAttribute(new Float32Array(b.p), 3)); g.setAttribute('normal', new T.BufferAttribute(N, 3, true)); g.setAttribute('uv', new T.BufferAttribute(new Float32Array(b.u), 2)); g.setAttribute('color', new T.BufferAttribute(new Float32Array(b.c), 4)); g.setAttribute('kd', new T.BufferAttribute(new Float32Array(b.k), 2)); g.setAttribute('skinIndex', new T.BufferAttribute(new Uint8Array(b.i), 4)); g.setAttribute('skinWeight', new T.BufferAttribute(new Uint8Array(b.w), 4, true)); g.setIndex(new T.BufferAttribute(n > 65535 ? new Uint32Array(b.t) : new Uint16Array(b.t), 1)); g.computeBoundingSphere(); return g; };
  return { solid: geo(S), glow: geo(G), keep, paint, hem: her ? 1.158 : -9 };
}

// =====================================================================================
// Materiais (a cor da textura também diz o que acende e o que é ouro: sem texturas extras)
// =====================================================================================
const FLAP = `if(abs(kd.y)>.5&&abs(kd.y)<3.){float s=sign(kd.y),k=abs(kd.y)-1.;float a=(sin(uKt*1.7)*.10+sin(uKt*.83+1.)*.05)*s*(.35+.65*k),c=cos(a),d=sin(a);vec2 q=vec2(transformed.x-s*.08,transformed.z-uRz);transformed.x=s*.08+q.x*c-q.y*d;transformed.z=uRz+q.x*d+q.y*c;}else if(kd.y>4.){transformed.y+=sin(uKt*1.9)*.006;}`;
function solidMat(T, map, hem, rz) {
  const m = new T.MeshStandardMaterial({ map, vertexColors: true, roughness: .8, metalness: 0, side: T.DoubleSide }); m.extensions = { derivatives: true };
  m.onBeforeCompile = sh => { sh.uniforms.uKt = TIME; sh.uniforms.uHem = { value: hem }; sh.uniforms.uRz = { value: rz };
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec2 kd;varying float vKd;varying vec3 vRp;uniform float uKt,uRz;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvKd=kd.x;vRp=position;' + FLAP);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
varying float vKd;varying vec3 vRp;uniform float uKt,uHem;
float kH(vec3 p){p=fract(p*.3183099+.1);p*=17.;return fract(p.x*p.y*p.z*(p.x+p.y+p.z));}
float kN(vec3 x){vec3 i=floor(x),f=fract(x);f=f*f*(3.-2.*f);return mix(mix(mix(kH(i),kH(i+vec3(1,0,0)),f.x),mix(kH(i+vec3(0,1,0)),kH(i+vec3(1,1,0)),f.x),f.y),mix(mix(kH(i+vec3(0,0,1)),kH(i+vec3(1,0,1)),f.x),mix(kH(i+vec3(0,1,1)),kH(i+vec3(1,1,1)),f.x),f.y),f.z);}`)
      .replace('#include <map_fragment>', '#include <map_fragment>\nif(vKd>4.8&&vKd<5.2&&vRp.y<uHem)discard;')
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
{vec3 c=diffuseColor.rgb;float px=length(fwidth(vRp)),fine=smoothstep(.0030,.0008,px),bp=0.;vec3 V=normalize(vViewPosition);
 float neon=step(3.9,vKd)*step(vKd,4.6);bool hr=vKd>2.8&&vKd<3.2||vKd>8.8,mt=vKd>.8&&vKd<1.2,lt=vKd>1.8&&vKd<2.2;
 float gl=smoothstep(.22,.42,min(c.g,c.b)-c.r);if(vKd>2.8)gl=0.;
 float gd=mt?1.:lt||hr?0.:smoothstep(.10,.26,c.r-c.b)*step(vKd,2.7);
 if(!hr&&neon<.5&&gd<.5){float w=kN(vRp*vec3(24.,34.,24.));if(lt){bp+=(kN(vRp*620.)-.5)*.00022*fine;roughnessFactor=.50;c*=.90+.2*w;}else if(vKd<2.7&&vKd>2.3){bp+=(kN(vRp*900.)-.5)*.00010*fine;roughnessFactor=.46;}
  else{bp+=(sin(vRp.x*2500.+vRp.z*2500.)*sin(vRp.y*2500.))*.00003*fine+(kN(vRp*vec3(26.,40.,26.))-.5)*.0009;roughnessFactor=.80;c*=.965+.07*w;}}
 if(gd>.01){float ny=normal.y*.75+normal.x*.35,b=smoothstep(-.7,.9,ny);vec3 g=c*(.34+.95*b)+vec3(1.,.86,.55)*.42*smoothstep(.055,.0,abs(ny-.42))+vec3(1.,.8,.5)*.16*smoothstep(.10,.0,abs(ny+.15));c=mix(c,g,gd);roughnessFactor=mix(roughnessFactor,.30,gd);metalnessFactor=mix(metalnessFactor,.30,gd);totalEmissiveRadiance+=c*.10*gd;}
 if(hr){roughnessFactor=.68;float k=kN(vRp*vec3(420.,24.,420.));c*=1.0+.7*k;totalEmissiveRadiance+=vec3(.060,.056,.066)*smoothstep(.20,.0,abs(normal.y-.42))*(.25+k);}
 if(neon>.5){float p=.86+.14*sin(uKt*2.4);totalEmissiveRadiance+=c*(vKd>4.2?.35:.62)*p;c*=.42;roughnessFactor=.35;}
 if(gl>.01){float p=.88+.12*sin(uKt*2.+vRp.y*7.);totalEmissiveRadiance+=c*.62*gl*p;c*=1.-.45*gl;roughnessFactor=mix(roughnessFactor,.4,gl);}
 if(bp!=0.){vec3 dx=dFdx(-vViewPosition),dy=dFdy(-vViewPosition),r1=cross(dy,normal),r2=cross(normal,dx);float dt=dot(dx,r1);dt*=(float(gl_FrontFacing)*2.-1.);vec3 gr=sign(dt)*(dFdx(bp)*r1+dFdy(bp)*r2);normal=normalize(abs(dt)*normal-gr);}
 float rim=pow(1.-saturate(dot(normal,V)),3.);totalEmissiveRadiance+=vec3(.10,.17,.26)*rim*.55;diffuseColor.rgb=c;}`); };
  return m;
}
function glowMat(T, rz) {
  const m = new T.MeshBasicMaterial({ vertexColors: true, transparent: true, side: T.DoubleSide, depthWrite: true });
  m.onBeforeCompile = sh => { sh.uniforms.uKt = TIME; sh.uniforms.uRz = { value: rz };
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec2 kd;varying float vKd;varying vec3 vRp,vNn,vVv;uniform float uKt,uRz;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvKd=kd.x;vRp=position;' + FLAP).replace('#include <project_vertex>', '#include <project_vertex>\n{vec3 on=normal;\n#ifdef USE_SKINNING\nvNn=transformedNormal;\n#else\nvNn=normalMatrix*on;\n#endif\nvVv=-mvPosition.xyz;}');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vKd;varying vec3 vRp,vNn,vVv;uniform float uKt;').replace('#include <color_fragment>', `#include <color_fragment>
{float f=1.-abs(dot(normalize(vNn),normalize(vVv)));vec3 c=diffuseColor.rgb;float a=diffuseColor.a;
 if(vKd<6.5){c*=.72+.55*f;float s=fract(vRp.x*sign(vRp.x)*1.1+vRp.y*.6-uKt*.22);c+=vec3(.55,.9,1.)*.38*smoothstep(.06,.0,abs(s-.5));c*=.94+.06*sin(uKt*2.);}
 else if(vKd<7.5){c*=.85+.35*f;}
 else if(vKd<8.5){a*=.85+.15*sin(uKt*2.);}
 else{a=min(1.,a+.45*f*f);c*=.9;}
 if(a<.004)discard;diffuseColor=vec4(c,a);}`); };
  return m;
}

const cache = {};
function dress(R, D, who, skin) {
  const T = root.THREE; let C = cache[who];
  if (!C) { const g = build(D, who), map = new T.CanvasTexture(sheet(who, g.paint)); map.encoding = T.sRGBEncoding; map.anisotropy = 4; const rz = who === 'thaylla' ? .11 : .135; C = cache[who] = { g, map, m: solidMat(T, map, g.hem, rz), gm: glowMat(T, rz) };
    const bg = R.mesh.geometry, b = C.body = new T.BufferGeometry(); for (const k in bg.attributes) b.setAttribute(k, bg.attributes[k]); b.morphAttributes = bg.morphAttributes; b.morphTargetsRelative = true; b.setIndex(new T.BufferAttribute(new Uint16Array(g.keep), 1)); b.boundingSphere = bg.boundingSphere;
    if (skin) { C.sk = new T.MeshStandardMaterial({ map: skin, roughness: .56, metalness: 0 }); C.sk.onBeforeCompile = sh => { sh.fragmentShader = sh.fragmentShader.replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\n{float rim=pow(1.-saturate(dot(normal,normalize(vViewPosition))),3.);reflectedLight.indirectDiffuse+=diffuseColor.rgb*vec3(.42,.18,.12)*(.12+rim*.5);}'); }; } }
  const mk = (g, m, o) => { const s = new T.SkinnedMesh(g, m); s.bind(R.skel, new T.Matrix4()); s.frustumCulled = false; s.castShadow = false; s.receiveShadow = !o; s.renderOrder = o ? 1 : 0; if (o) s.userData.noHol = true; return s; };
  R.mesh.geometry = C.body; if (C.sk) R.mesh.material = C.sk; R.band.visible = false; return [mk(C.g.solid, C.m), mk(C.g.glow, C.gm, 1)];
}
// =====================================================================================
// Prancha: x = largura, z = comprimento (bico em -z), y = altura; o convés fica em y = .04
// =====================================================================================
let BD = null;
function boardBuild() {
  const T = root.THREE, ZN = -1.20, ZT = 1.02, cols = {}, col = c => cols[c] || (cols[c] = new T.Color(c).convertSRGBToLinear()), V = (...p) => new T.Vector3(...p);
  const c = document.createElement('canvas'); c.width = 512; c.height = 2048; const g = c.getContext('2d');
  // ---- desenho do convés em metros (o mesmo traço das roupas) ----
  { const X0 = -.29, W = .58, H = ZT - ZN; g.fillStyle = '#e4e8f0'; g.fillRect(0, 0, 512, 2048); g.setTransform(512 / W, 0, 0, 2048 / H, -X0 * 512 / W, -ZN * 2048 / H);
    const G = g.createLinearGradient(0, ZN, 0, ZT); G.addColorStop(0, '#2d4f98'); G.addColorStop(.5, '#243f7d'); G.addColorStop(1, '#1b3060'); g.fillStyle = G; g.fillRect(X0, ZN, W, H);
    const sym = f => { f(1); f(-1); }, gold = (P, w = .010) => { line(g, P, w * 1.7, 'rgba(10,18,44,.7)'); line(g, P, w, COL.gold); line(g, P, w * .3, '#f6dfa0'); };
    // painéis mais escuros
    sym(s => { fill(g, [[s * .06, -.62], [s * .20, -.40], [s * .20, -.05], [s * .10, .05], [s * .10, .30], [s * .20, .40], [s * .20, .62], [0, .62], [0, -.62]], 'rgba(9,22,64,.30)'); });
    sym(s => { gold([[s * .015, -1.02], [s * .060, -.86], [s * .150, -.66], [s * .188, -.50]]); gold([[s * .20, -.30], [s * .13, -.22], [s * .095, -.10], [s * .095, -.04]], .007); gold([[s * .235, .02], [s * .135, .12], [s * .135, .30], [s * .225, .44]], .009); gold([[s * .225, .52], [s * .130, .60], [s * .130, .74], [s * .18, .82], [s * .18, 1.0]]); gold([[s * .05, .86], [s * .05, .98]], .006);
      const pl = (P, n, len, w, a0, a1, b) => wingArt(g, P, n, len, w, a0, a1, b, { lw: .005, st: '#0b2f66' });
      // asas do bico, do meio e linhas de luz (y do desenho cresce para trás)
      pl([[s * .026, -.80], [s * .040, -.72], [s * .056, -.64], [s * .070, -.56]], 7, t => .075 + .055 * t, .034, s > 0 ? .25 : PI - .25, s > 0 ? -.75 : PI + .75, -.10 * s);
      pl([[s * .120, -.34], [s * .108, -.40], [s * .108, -.46], [s * .118, -.52]], 6, t => .070 + .050 * t, .034, s > 0 ? .55 : PI - .55, s > 0 ? -.35 : PI + .35, .08 * s); pl([[s * .070, .57], [s * .086, .52], [s * .110, .47], [s * .140, .43]], 6, t => .060 + .045 * t, .030, s > 0 ? .5 : PI - .5, s > 0 ? -.5 : PI + .5, .08 * s);
      line(g, [[s * .034, -.97], [s * .088, -.80]], .007, '#5fe4ff'); line(g, [[s * .20, .16], [s * .20, .30]], .009, '#5fe4ff'); line(g, [[0, .33], [s * .055, .39], [s * .055, .47], [s * .10, .53]], .011, '#46dcff');
      line(g, [[s * .02, .66], [s * .06, .71], [s * .06, .76], [s * .02, .81]], .008, '#46dcff'); });
    star4(g, 0, -.80, .040, .085); star4(g, 0, .735, .026, .050); fill(g, [[-.028, .455], [.028, .455], [.040, .50], [0, .54], [-.040, .50]], '#2a344f'); line(g, [[-.028, .455], [.028, .455], [.040, .50], [0, .54], [-.040, .50]], .004, '#7f8ba6', 1); g.setTransform(1, 0, 0, 1, 0, 0); g.fillStyle = '#fff'; g.fillRect(0, 0, 14, 14); }
  const WH = [6 / 512, 1 - 6 / 2048], uv = (x, z) => [(x + .29) / .58, 1 - (z - ZN) / (ZT - ZN)];
  const mk = () => ({ p: [], n: [], c: [], u: [], k: [], t: [] }), S = mk(), L = mk(); let B = S;
  const grid = (R, cc, kd) => { const I = R.map(r => r.map(p => { const i = B.p.length / 3, q = col(p.c || cc); B.p.push(p[0], p[1], p[2]); B.n.push(0, 0, 0); B.c.push(q.r, q.g, q.b, p.al === undefined ? 1 : p.al); B.u.push(...(p.uv || WH)); B.k.push(kd, 0); return i; })); const P = B.p, N = B.n, f = (a, b, d) => { const e = V(P[b * 3] - P[a * 3], P[b * 3 + 1] - P[a * 3 + 1], P[b * 3 + 2] - P[a * 3 + 2]).cross(V(P[d * 3] - P[a * 3], P[d * 3 + 1] - P[a * 3 + 1], P[d * 3 + 2] - P[a * 3 + 2])); if (e.lengthSq() < 1e-16) return; B.t.push(a, b, d); for (const i of [a, b, d]) { N[i * 3] += e.x; N[i * 3 + 1] += e.y; N[i * 3 + 2] += e.z; } }; for (let i = 0; i < I.length - 1; i++) for (let j = 0; j < I[i].length - 1; j++) { f(I[i][j], I[i][j + 1], I[i + 1][j + 1]); f(I[i][j], I[i + 1][j + 1], I[i + 1][j]); } };
  const cp = R => R.map(p => p.slice(0, 3)), flat = (R, cc, kd) => { for (let i = 0; i < R.length - 1; i++) for (let j = 0; j < R[i].length - 1; j++) grid([[R[i][j], R[i][j + 1]].map(p => p.slice(0, 3)), [R[i + 1][j], R[i + 1][j + 1]].map(p => p.slice(0, 3))], cc, kd); };
  // placa com chanfro: contorno P (pontos 3D), normal n, meia espessura h; frente e verso
  const slab = (P, n, h, cc, kd, ins = .010, inC) => { const o = P.reduce((s, p) => s.add(V(...p)), V(0, 0, 0)).multiplyScalar(1 / P.length), nn = V(...n).normalize(), ed = (k, z) => { const r = P.map(p => { const v = V(...p), d = o.clone().sub(v), l = d.length(); return v.addScaledVector(d, Math.min(.9, k / l)).addScaledVector(nn, z).toArray(); }); return [...r, r[0].slice()]; }; flat([ed(ins * .5, -h), ed(0, -h * .4), ed(0, h * .4), ed(ins * .5, h)], cc, kd); for (const s of [1, -1]) { const a = ed(ins * .5, h * s), b = ed(ins, h * s * 1.0), m = o.clone().addScaledVector(nn, h * s * 1.12).toArray(); flat([a, b], cc, kd); grid([b.map(p => p.slice()), b.map(() => m.slice())], inC || cc, inC ? 2.5 : kd); } };
  // ---- casco ----
  const WT = [[-1.20, .003], [-1.12, .040], [-1.0, .082], [-.85, .132], [-.65, .185], [-.42, .224], [-.15, .246], [.15, .254], [.42, .252], [.56, .240], [.70, .222], [.86, .212], [1.02, .200]], lift = z => .15 * Math.pow(cl((-z - .35) / .85, 0, 1), 2.1), thk = z => sm(-1.22, -.80, z) * (1 - .25 * sm(.75, 1.02, z)), zs = []; for (let z = ZN; z < ZT - .001; z += .037) zs.push(z); zs.push(ZT);
  const sec = [[.0, .040], [.40, .041], [.80, .040], [.84, .050], [.93, .050], [1.0, .034], [1.0, .012], [.93, -.010], [.88, -.014], [.80, -.040], [.45, -.064], [0, -.070]], at = (z, i, s) => { const w = tab(WT, z)[1], q = sec[i], t = mix(.35, 1, thk(z)); return [s * q[0] * w, .040 + (q[1] - .040) * t + lift(z), z]; }, isG = z => z < -.985;
  for (const s of [1, -1]) { const band = (a, b, cc, kd, f) => { const P = []; let run = []; const flush = () => { if (run.length > 1) grid(run, cc, kd); run = []; }; for (const z of zs) { const r = []; for (let i = a; i <= b; i++) { const p = at(z, i, s); if (f) p.uv = f(p); r.push(p); } run.push(r); } flush(); };
    const part = (a, b, cc, kd, z0, z1, f) => { const R = zs.filter(z => z >= z0 - 1e-6 && z <= z1 + 1e-6).map(z => { const r = []; for (let i = a; i <= b; i++) { const p = at(z, i, s); if (f) p.uv = f(p); r.push(p); } return r; }); grid(R, cc, kd); }, zg = zs.find(z => z > -.99);
    part(0, 2, '#ffffff', 2.5, zg, ZT, p => uv(p[0], p[2])); part(2, 5, '#e2e7f0', 2.5, zg, ZT); part(5, 7, '#cfd6e3', 2.5, zg, ZT); part(7, 9, '#2c4f9a', 2.5, zg, ZT); part(9, 11, '#1c2b52', 2.5, zg, ZT); for (const [a, b] of [[0, 2], [2, 3], [3, 5], [5, 7], [7, 9], [9, 11]]) part(a, b, '#d3a045', 1, ZN, zg);
    // friso dourado entre o convés e a borda, e faixas de luz no lado
    const tubeZ = (z0, z1, i, dx, dy, r, cc, kd) => { const R = []; for (let z = z0; z <= z1 + 1e-6; z += .037) { const p = at(z, i, s); R.push(Array.from({ length: 6 }, (_, j) => { const a = j / 5 * P2; return [p[0] + s * dx + Math.cos(a) * r, p[1] + dy + Math.sin(a) * r, z]; })); } grid(R, cc, kd); };
    tubeZ(-.96, 1.0, 2, .002, .004, .0052, COL.gold, 1); for (const [a, b] of [[-.80, -.52], [.02, .22], [.62, .80]]) tubeZ(a, b, 8, .004, -.003, .0088, '#4fdfff', 4);
    // aletas da frente, base da asa e leme de trás
    const w1 = tab(WT, -.42)[1], w2 = tab(WT, .20)[1], w3 = tab(WT, .78)[1];
    slab([[s * (w1 - .020), .010, -.56], [s * (w1 + .125), -.020, -.36], [s * (w1 + .135), -.020, -.27], [s * (w1 - .015), .010, -.30]], [s * .2, 1, 0], .011, COL.gold, 1, .024, '#e6ebf3'); 
    slab([[s * (w2 - .025), .022, -.02], [s * (w2 + .100), .050, .16], [s * (w2 + .120), .058, .36], [s * (w2 - .020), .022, .42]], [-s * .22, 1, 0], .016, COL.gold, 1, .022, '#e6ebf3');
    slab([[s * (w3 - .020), .000, .66], [s * (w3 + .110), -.030, .84], [s * (w3 + .115), -.030, .96], [s * (w3 - .020), .000, .92]], [s * .22, 1, 0], .010, COL.gold, 1, .020, '#e6ebf3');
    slab([[s * .165, .045, .60], [s * .215, .255, .86], [s * .218, .258, .93], [s * .172, .045, .86]], [1, -s * .22, 0], .010, COL.gold, 1, .022, '#e6ebf3');
    slab([[s * .183, .080, .72], [s * .206, .190, .865], [s * .185, .080, .83]], [1, -s * .22, 0], .0122, '#4fdfff', 4, .006);
    // motor
    const cy = (P, cc, kd, n = 16) => grid(P.map(([z, r]) => Array.from({ length: n + 1 }, (_, j) => { const a = j / n * P2; return [s * .115 + Math.cos(a) * r, -.012 + Math.sin(a) * r, z]; })), cc, kd); cy([[.60, .010], [.66, .046], [.80, .056], [1.0, .054]], '#2c4f9a', 2.5); cy([[.99, .056], [1.0, .062], [1.02, .062], [1.025, .057]], COL.gold, 1); cy([[1.02, .055], [1.05, .053], [1.055, .060], [1.085, .058], [1.095, .050]], '#c08f3a', 1); cy([[1.095, .050], [1.06, .040], [1.03, .0004]], '#7cecff', 4);
    B = L; cy([[1.07, .046], [1.16, .052], [1.34, .034], [1.62, .003]].map(q => q), '#7fe9ff', 8); B.c.splice(-4 * 17 * 4); for (let i = 0; i < 4; i++) for (let j = 0; j < 17; j++) { const q = col(['#eaffff', '#9df2ff', '#45cdfb', '#2a9fe8'][i]); B.c.push(q.r, q.g, q.b, [.85, .62, .30, 0][i]); }
    // asa de cristal
    const bl = (a, b, w, up) => { const A = V(...a), D = V(...b).sub(A), l = D.length(), d = D.clone().normalize(), nx = V(...up).cross(d).normalize(), ny = V(0, 0, 0).crossVectors(d, nx); const R = [[0, .35], [.15, .75], [.38, 1], [.62, .92], [.84, .55], [1, .01]].map(([t, k]) => [[-1, 0, .25], [-.75, .004, 0], [0, .011, -.1], [.75, .004, .05], [1, 0, .4]].map(([x, z, lum]) => { const p = A.clone().addScaledVector(d, t * l).addScaledVector(nx, x * k * w).addScaledVector(ny, z * (1 - t * .6)).toArray(); p.c = '#' + new T.Color('#1f9edb').lerp(new T.Color('#b6f5ff'), t).lerp(new T.Color(lum > 0 ? '#eaffff' : '#0a78b8'), Math.abs(lum)).getHexString(); p.al = .90; return p; })); for (let j = 0; j < 4; j++) grid(R.map(r => [r[j], r[j + 1]].map(p => Object.assign(p.slice(), { c: p.c, al: p.al }))), '#fff', 6); grid(R.map(r => [r[4], r[0]].map(p => Object.assign(p.slice(), { c: p.c, al: p.al }))), '#fff', 6); };
    const x0 = w2 + .035; [[.00, .18, .25, .330, .30, .058], [.02, .220, .36, .285, .44, .064], [.03, .260, .43, .210, .56, .064], [.03, .300, .43, .125, .64, .058], [.02, .335, .34, .055, .64, .048]].forEach(([dx, z0, tx, ty, tz, w], i) => bl([s * (x0 + dx), .052 + i * .002, z0], [s * (x0 + tx), .052 + ty, z0 + tz - i * .04], w, [-s * .55, 1, 0])); [[.01, .21, .15, .220, .22, .042], [.02, .25, .23, .165, .30, .044], [.02, .29, .24, .095, .35, .040]].forEach(([dx, z0, tx, ty, tz, w], i) => bl([s * (x0 + dx), .066, z0], [s * (x0 + tx), .070 + ty, z0 + tz - i * .05], w, [-s * .55, 1, 0]));
    B = S; }
  // tampa de trás e luz de baixo
  { const e = [1, -1].map(s => sec.map((_, i) => at(ZT, i, s))); for (const r of e) grid([r.map(p => p.slice()), r.map(() => [0, 0, ZT])], '#3a4152', 2.5); B = L; for (const z of [-.42, .55]) grid([0, .5, 1].map((r, i) => Array.from({ length: 13 }, (_, j) => { const a = j / 12 * P2, p = [Math.cos(a) * r * .13, -.075 - .17 * r * 0 + (1 - r) * .012, z + Math.sin(a) * r * .20]; p.al = [.75, .30, 0][i]; return p; })), '#5fe0ff', 8); B = S; }
  // apoios dos pés, atravessados no convés, exatamente embaixo dos dois tênis na pose de surfista
  const p0 = B.p.length; for (const zc of [-.100, .108]) { const oc = (w, l, y, k = .6) => { const P = []; for (let j = 0; j <= 32; j++) { const a = j / 32 * P2, x = Math.cos(a), z = Math.sin(a), wa = 1 - .30 * Math.pow(1 - Math.abs(x), 1.6); P.push([Math.sign(x) * Math.pow(Math.abs(x), k) * l, y, zc + Math.sign(z) * Math.pow(Math.abs(z), k) * w * wa]); } return P; };
    grid([oc(.066, .168, .038), oc(.066, .168, .047), oc(.061, .163, .0505), oc(.052, .154, .0505), oc(.049, .151, .046)], '#dfe4ed', 2.5); grid([oc(.049, .151, .046), oc(.0001, .0001, .046)], '#2b303c', 2); for (const s of [1, -1]) { const m = (x, z) => [s * x, .0475, zc + z]; grid([[m(.062, -.030), m(.062, .030)], [m(.074, -.036), m(.074, .036)]], COL.gold, 1); slab([[s * .150, .049, zc - .040], [s * .170, .049, zc - .030], [s * .170, .049, zc + .030], [s * .150, .049, zc + .040]], [0, 1, 0], .005, COL.gold, 1, .005); } grid([[[-.058, .0476, zc - .028], [.058, .0476, zc - .028]], [[-.058, .0476, zc + .028], [.058, .0476, zc + .028]]], '#cfd6e3', 2.5); }
  for (let i = p0; i < B.p.length; i += 3) B.p[i] = B.p[i] * .92 - .045;
  const geo = b => { const g_ = new T.BufferGeometry(), n = b.p.length / 3, N = new Float32Array(b.n); for (let i = 0; i < n; i++) { const l = Math.hypot(N[i * 3], N[i * 3 + 1], N[i * 3 + 2]) || 1; for (let k = 0; k < 3; k++) N[i * 3 + k] /= l; } g_.setAttribute('position', new T.BufferAttribute(new Float32Array(b.p), 3)); g_.setAttribute('normal', new T.BufferAttribute(N, 3)); g_.setAttribute('uv', new T.BufferAttribute(new Float32Array(b.u), 2)); g_.setAttribute('color', new T.BufferAttribute(new Float32Array(b.c), 4)); g_.setAttribute('kd', new T.BufferAttribute(new Float32Array(b.k), 2)); g_.setIndex(new T.BufferAttribute(new Uint16Array(b.t), 1)); g_.computeBoundingSphere(); return g_; };
  const map = new T.CanvasTexture(c); map.encoding = T.sRGBEncoding; map.anisotropy = 4; const pc = document.createElement('canvas'); pc.width = pc.height = 64; { const x = pc.getContext('2d'), G = x.createRadialGradient(32, 32, 0, 32, 32, 32); G.addColorStop(0, 'rgba(255,255,255,1)'); G.addColorStop(.35, 'rgba(110,225,255,.55)'); G.addColorStop(1, 'rgba(60,160,255,0)'); x.fillStyle = G; x.fillRect(0, 0, 64, 64); }
  // rastro duplo
  const tr = new T.PlaneGeometry(.15, 3.2, 1, 6); tr.rotateX(-PI / 2); tr.translate(0, 0, 1.6); { const n = tr.attributes.position.count, C = new Float32Array(n * 4), q = col('#48d2ff'); for (let i = 0; i < n; i++) C.set([q.r, q.g, q.b, .5 * Math.pow(1 - tr.attributes.position.getZ(i) / 3.2, 2)], i * 4); tr.setAttribute('color', new T.BufferAttribute(C, 4)); }
  return { solid: geo(S), glow: geo(L), m: solidMat(T, map, -9, 0), gm: glowMat(T, 0), tr, tm: new T.MeshBasicMaterial({ vertexColors: true, transparent: true, blending: T.AdditiveBlending, depthWrite: false, side: T.DoubleSide }), jm: new T.SpriteMaterial({ map: new T.CanvasTexture(pc), color: '#7fe6ff', transparent: true, blending: T.AdditiveBlending, depthWrite: false }) };
}
// mesmo formato da prancha antiga: { tilt, tr, jet, t } para a pose de surfista continuar igual
function board() {
  const T = root.THREE, b = BD || (BD = boardBuild()), g = new T.Group(), tilt = new T.Group(), tr = new T.Group(), jet = new T.Group(); g.add(tilt);
  const a = new T.Mesh(b.solid, b.m); a.castShadow = true; const l = new T.Mesh(b.glow, b.gm); l.renderOrder = 1; tilt.add(a, l, tr, jet); tr.position.set(0, -.012, 1.15); jet.position.set(0, -.012, 1.10);
  for (const s of [1, -1]) { const m = new T.Mesh(b.tr, b.tm); m.position.x = s * .115; tr.add(m); const j = new T.Sprite(b.jm); j.position.x = s * .115 / .5; j.scale.set(.52, .52, 1); jet.add(j); }
  jet.scale.setScalar(.5); g.position.y = -.056; g.userData = { tilt, tr, jet, t: Math.random() * 9, arc: true }; return g;
}

root.KitArcanjo = { dress, board, build, sheet, tick(dt) { TIME.value = (TIME.value + Math.min(dt, .1)) % 6283; }, TIME };
})(typeof window !== 'undefined' ? window : globalThis);
