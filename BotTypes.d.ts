/* Tipos da IA dos bots (só para o editor e o verificador; o jogo não carrega este arquivo). */
type EntId = string;
type BotState = 'PATROL_LOOT' | 'ROTATE_ZONE' | 'ENGAGE_FLANK' | 'PEEK_SHOOT' | 'HEAL_REPOSITION' | 'THIRD_PARTY';
type SoundKind = 'shot' | 'boom' | 'vehicle' | 'step';
type Stance = 'stand' | 'crouch' | 'prone';

interface Pt { x: number; z: number; }
interface Pt3 extends Pt { y: number; }

/** Retrato de quem está vivo na partida, montado pelo jogo a cada quadro. */
interface Ent extends Pt3 {
  id: EntId; ref: any; human: boolean; sq: number;
  vx: number; vz: number; yaw: number; stance: Stance;
  hp: number;            // 0 a 1
  shield: number;        // 0 a 1
  fighting: EntId | null;// em quem está atirando
  busy: boolean;         // curando ou recarregando
  shotT: number; veh: any;
}
interface Contact extends Pt3 {
  id: EntId; vx: number; vz: number;
  aware: number;         // 0 a 1: quanto já "notou"
  los: boolean;          // linha livre no último raio
  vis: boolean;          // notou e está vendo
  seenT: number; knowT: number; src: 'eye' | 'ear' | 'pain' | 'mate';
}
interface SoundEv extends Pt { r: number; t: number; life: number; kind: SoundKind; id: EntId; sq: number; n: number; }
interface Fight extends Pt { a: EntId; b: EntId; t0: number; t: number; }
interface Cover extends Pt { px: number; pz: number; over: boolean; until: number; }

/** Campos do bot do jogo que a IA lê. Ela nunca escreve em posição, vida ou munição. */
interface BotBody {
  pos: { x: number; y: number; z: number }; vel: { x: number; y: number; z: number };
  yaw: number; hp: number; maxHp: number; meds: number; gloo: number; ammo: number; reloadT: number; healT: number;
  armed?: boolean; stance: Stance; hspeed: number; onGround: boolean; wk: number;
}
interface World {
  now: number; ents: Ent[]; byId: Map<EntId, Ent>; rays: number;
  zone: { on: boolean; cx: number; cz: number; r: number; nx: number; nz: number; nr: number; t: number; closing: boolean; end: boolean };
  covers: Pt[];
  los(b: BotBody, e: Ent): boolean;                       // olho do bot até o peito do alvo
  losPt(x: number, y: number, z: number, x2: number, y2: number, z2: number): boolean;
  blocked(x: number, z: number): boolean; line(x0: number, z0: number, x1: number, z1: number): boolean;
  ground(x: number, z: number): number;
  navDir(b: BotBody, x: number, z: number, dt: number): number[];
  gun(b: BotBody): Pt | null; weapon(b: BotBody): { int: number; spread: number; mag: number };
}
interface Order {
  gx: number; gz: number; go: boolean; spd: number; stance: Stance; face: number | null;
  shoot: boolean; suppress: boolean; heal: boolean; wall: boolean; strafe: boolean;
}
interface Brain {
  id: EntId; sq: number; lod: 0 | 1 | 2; nextT: number; lastT: number; humD: number;
  state: BotState; stateT: number; reason: string; scores: Record<string, number>;
  contacts: Contact[]; tgt: Contact | null; tgtT: number; hearN: number; heard: (Pt & { t: number; kind: SoundKind; id: EntId }) | null;
  hurtT: number; hurtBy: EntId | null; cover: Cover | null; coverTry: number; phase: 'hide' | 'peek'; phaseT: number;
  flank: (Pt & { side: number; until: number }) | null; flankDoneT: number; side: number; role: 'solo' | 'hold' | 'flank';
  goal: (Pt & { until: number }) | null; wallT: number; dodge: number; dodgeT: number; crouchT: number; farT: number;
  order: Order; aim: Aim; log: string[];
}
interface Aim {
  id: EntId | null; react: number; sig: number; ex: number; ey: number; pvx: number; pvz: number; on: number;
  burst: number; pause: number; lastShot: number; yaw: number; pitch: number; fire: boolean; x: number; y: number; z: number;
}
