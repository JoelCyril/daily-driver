import { AudioEngine } from './audio';
import { carColor, isOwned, tunedSpec } from './catalog';
import { CFG, CREW_COLORS, GANG_NAMES, SKY_PALETTES, WEATHER_NAMES } from './config';
import { persistSave } from './save';
import type {
  ActiveJob, ActiveRun, CarSpec, ComicPopup, DealerMake, Particle,
  PlayerState, SaveData, SkyIndex, VehicleEntity,
} from './types';
import { coastX, inLagoon, isWater, type WorldData } from './world';

const { sin, cos, hypot, abs, min, max, round, floor, atan2, PI } = Math;
const TAU = 2 * PI;
const clamp = (v: number, l: number, h: number) => max(l, min(h, v));
const mod = (v: number, n: number) => ((v % n) + n) % n;
const delta = (a: number, b: number) => mod(b - a + PI, TAU) - PI;
const ease = (a: number, b: number, k: number, dt: number) => a + (b - a) * (1 - Math.exp(-dt * k));
const dist2 = (a: { x: number; z: number }, b: { x: number; z: number }) => hypot(a.x - b.x, a.z - b.z);

export class GameSim {
  readonly world: WorldData;
  readonly cars: CarSpec[];
  readonly makes: DealerMake[];
  readonly save: SaveData;
  readonly audio: AudioEngine;

  mode: 'home' | 'playing' | 'panel' = 'home';
  car: CarSpec;
  clock = 0;
  hour = 18.4;
  cam = 0;
  camYaw = 0;
  autoTime = 0;

  P: PlayerState = {
    x: -30, z: -455, a: 0, v: 0, vx: 0, vz: 0, steer: 0,
    slip: false, spin: 0, sport: false, brake: false, damage: 0,
  };

  traffic: VehicleEntity[] = [];
  police: VehicleEntity[] = [];
  rivals: VehicleEntity[] = [];
  mob: VehicleEntity[] = [];
  duelist: VehicleEntity | null = null;
  particles: Particle[] = [];
  popups: ComicPopup[] = [];
  tracks: Array<{ x: number; z: number; a: number; time: number }> = [];

  heat = 0;
  bust = 0;
  escapeTime = 0;
  nearestCop = Infinity;
  dispatch = {
    sighted: false, seenAt: -100, report: null as { x: number; z: number; vx: number; vz: number } | null,
    phase: '', scan: 0, tip: 0, sweepAt: 0, sector: null as { x: number; z: number } | null,
  };

  impact = 0;
  flash = 0;
  shake = 0;
  clean = 0;
  news = '';
  newsUntil = 0;

  run: ActiveRun | null = null;
  job: ActiveJob | null = null;
  lock: VehicleEntity | null = null;
  lockTime = 0;
  waypoint: Array<[number, number]> | null = null;
  testDrive: { prevId: string; left: number } | null = null;
  receipt: { title: string; detail: string; pay: number; type: string } | null = null;

  keys: Record<string, boolean> = {};
  touches = new Map<number, string>();
  steerSlider = 0;
  lightsManual: boolean | null = null;

  private gridMap = new Map<number, Array<VehicleEntity | PlayerState>>();
  private driftPopupCd = 0;
  private onPanel?: (name: string) => void;
  private gpPrev: Record<number, boolean> = {};

  constructor(world: WorldData, cars: CarSpec[], makes: DealerMake[], save: SaveData, audio: AudioEngine) {
    this.world = world;
    this.cars = cars;
    this.makes = makes;
    this.save = save;
    this.audio = audio;
    this.car = cars.find((c) => c.id === save.carId) || cars[0];
    this.hour = [18.4, 10.5, 15, 23, 16, 0][save.sky];
    const start = world.nodeById['d0'];
    this.P.x = start.x;
    this.P.z = start.z;
    this.spawnTraffic();
    this.spawnPolice();
    this.resetRivals();
    this.spawnMob();
  }

  setPanelHandler(fn: (name: string) => void): void {
    this.onPanel = fn;
  }

  rain(): boolean { return SKY_PALETTES[this.save.sky].rain; }
  night(): boolean { return SKY_PALETTES[this.save.sky].night; }
  lights(): boolean { return this.lightsManual ?? (this.save.sky !== 1); }
  isPatrol(): boolean { return !!this.car.unit && !this.run && !this.heat; }
  speed(): number { return round(abs(this.P.v) * 3.6); }
  gear(): string { return this.P.v < -0.2 ? 'R' : (this.P.sport ? 'S' : 'D') + min(6, 1 + floor(this.speed() / 35)); }
  escapeDelay(): number { return [0, 8, 10, 15, 19, 26][this.heat]; }
  signalState(x: number, z: number, horiz: boolean): number {
    const t = mod(this.clock + 8 + (x + z) / 96 + (horiz ? 8 : 0), 16);
    return t < 6.5 ? 0 : t < 7.6 ? 1 : 2;
  }

  notify(msg: string, seconds = 2.2): void {
    this.news = msg;
    this.newsUntil = this.clock + seconds;
  }

  addPopup(x: number, y: number, z: number, text: string, color: string, maxLife = 0.85): void {
    if (this.popups.length > 12) this.popups.shift();
    this.popups.push({ x, y, z, text, color, life: 0, max: maxLife, rot: (Math.random() - 0.5) * 0.35 });
  }

  spawnPuff(x: number, y: number, z: number, color: string, count = 1, size = 1): void {
    if (this.particles.length > 120) return;
    for (let i = 0; i < count; i++) {
      this.particles.push({
        kind: 'puff', x: x + (Math.random() - 0.5) * 0.8, y, z: z + (Math.random() - 0.5) * 0.8,
        vx: (Math.random() - 0.5) * 1.8, vy: 1 + Math.random() * 1.8, vz: (Math.random() - 0.5) * 1.8,
        r: (0.45 + Math.random() * 0.35) * size, life: 0, max: 0.5 + Math.random() * 0.4, color,
      });
    }
  }

  spawnSparks(x: number, y: number, z: number, count = 8, spd = 12): void {
    if (this.particles.length > 150) return;
    for (let i = 0; i < count; i++) {
      const a = Math.random() * TAU, s = 3 + Math.random() * min(12, spd * 0.65);
      this.particles.push({
        kind: 'spark', x, y, z, vx: cos(a) * s, vy: 2.5 + Math.random() * 6, vz: sin(a) * s,
        r: 0.22, life: 0, max: 0.28 + Math.random() * 0.25, color: i % 2 ? '#ffe954' : '#ff6b2b',
      });
    }
  }

  setSky(i: SkyIndex): void {
    this.save.sky = i;
    this.hour = [18.4, 10.5, 15, 23, 16, 0][i];
    this.autoTime = 0;
    this.lightsManual = null;
    persistSave(this.save);
  }

  equip(carId: string, repair = false): void {
    const c = this.cars.find((m) => m.id === carId);
    if (!c) return;
    if (!isOwned(c, this.save) && !this.testDrive) return;
    this.car = c;
    if (!this.testDrive) { this.save.carId = c.id; persistSave(this.save); }
    if (repair) this.P.damage = 0;
  }

  nearestDealer(): DealerMake | undefined {
    return this.makes.find((b) => hypot(this.P.x - b.x, this.P.z - b.z + 24) < 26);
  }

  dealerRoute(b: DealerMake): Array<[number, number]> {
    const a = this.world.crossroad(this.P.x, this.P.z);
    const d = this.world.crossroad(b.x, b.z);
    const pts = this.world.findNodePath(a.id, d.id).map((n): [number, number] => [n.x, n.z]);
    pts.push([b.x, b.z - 22]);
    return pts;
  }

  private spawnTraffic(): void {
    const cols = ['#f2eef7', '#3a86ff', '#ffbe0b', '#2ec4b6', '#8338ec', '#ff6b6b', '#fb5607'];
    for (let i = 0; i < 68; i++) {
      const lp = this.world.trafficLoops[i % this.world.trafficLoops.length];
      const keys = i % 2 === 1 ? lp.slice().reverse() : lp;
      const path = this.world.buildNodeRoute(keys, 3.0);
      const n = max(1, floor(Math.random() * (path.length - 1)));
      const p = path[n - 1], q = path[n];
      const ci = i < 20 ? 1 + (i % 15) : 30 + ((i * 113) % (this.cars.length - 30));
      const m = this.cars[ci];
      this.traffic.push({
        x: p.x, z: p.z, path, n, a: atan2(q.x - p.x, q.z - p.z),
        v: 11, target: i < 16 ? 20 + Math.random() * 8 : 11 + Math.random() * 5,
        outer: i < 16, index: m.i, col: i < 20 ? cols[i % cols.length] : m.color,
        steer: 0, spin: 0, plate: `SB ${210 + i * 7}`,
      });
    }
  }

  private spawnPolice(): void {
    const tiers = [1, 2, 1, 3, 1, 2, 4, 1, 3, 5, 2, 1, 1, 3, 2, 4, 5];
    for (let id = 0; id < 22; id++) {
      const e = this.world.roadSegs[(id * 3) % this.world.roadSegs.length];
      const t = 0.25 + 0.5 * mod(id * 0.381966, 1);
      const p = this.world.evalEdge(e, t), tg = this.world.evalEdgeTangent(e, t);
      const nx = tg.z, nz = -tg.x, sign = id % 2 ? 1 : -1;
      const tier = tiers[id % tiers.length];
      const m = this.cars.find((c) => c.unit === tier) || this.cars[25];
      this.police.push({
        id, cop: true, tier, index: m.i, col: m.color,
        x: p.x + nx * sign * 2.4, z: p.z + nz * sign * 2.4,
        a: atan2(tg.x * sign, tg.z * sign), v: 11, steer: 0, spin: 0,
        state: 'patrol', active: false, sees: false, route: [], goal: null,
        next: this.world.nodes[sign > 0 ? e.b : e.a], planAt: 0, slot: 0,
      });
    }
  }

  resetRivals(): void {
    const defs = [
      { name: 'Nova', index: 15, col: '#b042ff', pace: 28 },
      { name: 'Rex', index: 14, col: '#ff5d2e', pace: 32 },
      { name: 'Echo', index: 23, col: '#24c8ff', pace: 35 },
      { name: 'Viper', index: 16, col: '#2bf0bd', pace: 41 },
    ];
    this.rivals = defs.map((d, i) => {
      const path = this.world.buildNodeRoute(this.world.rivalLoops[i], 3.5);
      const n = min(path.length - 1, 1 + i);
      const a = path[max(0, n - 1)], b = path[n];
      return { ...d, racer: true, n, path, x: a.x, z: a.z, a: atan2(b.x - a.x, b.z - a.z), v: d.pace, steer: 0, spin: 0, plate: d.name.toUpperCase() };
    });
  }

  private spawnMob(): void {
    const aliases = ['Silk','Ruby','Ghost','Ace','Shade','Hex','Crow','Jinx','Bolt','Knox','Rook','Diesel'];
    this.mob = aliases.map((name, i) => {
      const gang = floor(i / 4), u = i % 4;
      const path = this.world.buildNodeRoute(this.world.mobLoops[i % this.world.mobLoops.length], 3.4);
      const n = min(path.length - 1, 1), p = path[0], q = path[n];
      const m = this.cars[30 + 80 * (i % 7) + [16, 36, 40, 56][u]];
      return {
        name, gang, index: m.i, col: CREW_COLORS[gang], path, n,
        x: p.x, z: p.z, a: atan2(q.x - p.x, q.z - p.z), v: 14, pace: 19 + u * 2.3,
        steer: 0, spin: 0, plate: name.toUpperCase(),
      };
    });
  }

  resetDispatch(): void {
    this.heat = this.escapeTime = this.bust = 0;
    this.nearestCop = Infinity;
    this.dispatch = { sighted: false, seenAt: -100, report: null, phase: '', scan: 0, tip: 0, sweepAt: 0, sector: null };
    for (const c of this.police) { c.sees = c.active = false; c.state = 'patrol'; c.route = []; c.goal = null; }
  }

  alertCops(n: number, offence = false): void {
    if (this.isPatrol() || this.run || (this.job && !offence)) return;
    const was = this.heat;
    this.heat = min(5, this.heat + n);
    this.escapeTime = 0;
    this.dispatch.scan = 0;
    if (!was || this.heat >= 4 || this.heat < 3) {
      this.dispatch.report = { x: this.P.x, z: this.P.z, vx: 0, vz: 0 };
      this.dispatch.sector = this.world.crossroad(this.P.x, this.P.z);
      this.dispatch.tip = this.clock + 7;
      this.dispatch.sweepAt = this.clock;
    }
  }

  warp(x: number, z: number, a: number): void {
    this.job = this.lock = this.duelist = null;
    this.lockTime = 0;
    Object.assign(this.P, { x, z, a, v: 0, vx: 0, vz: 0, steer: 0, damage: 0, slip: false, brake: false });
    this.camYaw = a;
    this.tracks = [];
    this.resetDispatch();
    this.clean = this.shake = this.flash = this.impact = 0;
    for (const t of this.traffic) {
      if (t.path && dist2(t, this.P) < 14) {
        const n2 = mod((t.n || 0) + floor(t.path.length / 2), t.path.length);
        t.x = t.path[n2].x; t.z = t.path[n2].z; t.n = n2;
      }
    }
  }

  target(): [number, number] | undefined {
    if (this.run) return this.world.events[this.run.i].points[this.run.n];
    if (this.job?.type === 'taxi') return this.job.route[0];
    if (this.job?.mark) return [this.job.mark.x, this.job.mark.z];
    if (this.job?.type === 'contract') return this.job.route[0];
    if (this.job?.focus) return [this.job.focus.x, this.job.focus.z];
    return this.waypoint?.[0];
  }

  startEvent(i: number, duel = false): void {
    if (this.heat) return;
    const e = this.world.events[i];
    this.run = { i, n: 0, t: 0, moving: false, duel };
    this.waypoint = null;
    this.warp(...e.start);
    if (duel) {
      const r = this.rivals[[0, 1, 3, 2][i]];
      const a = e.start[2];
      this.duelist = {
        ...r, x: this.P.x - 4 * cos(a), z: this.P.z + 4 * sin(a), a, v: 0, n: 0,
        path: e.points.map(([x, z]) => ({ x: x + 3, z: z - 2 })), pace: [42, 34, 48, 50][i],
      };
      this.notify(`Duel vs ${r.name}! Beat them to the last gate`, 3);
    } else {
      this.duelist = null;
      this.notify('Accelerate to start • Follow the gold gates', 3);
    }
    this.addPopup(this.P.x, 3.2, this.P.z, 'GO!', '#ffe84a', 1.1);
    this.mode = 'playing';
  }

  finishRun(won: boolean): void {
    if (!this.run) return;
    const e = this.world.events[this.run.i];
    const key = this.run.duel ? `duel${this.run.i}` : String(this.run.i);
    const record = won && (!this.save.best[key] || this.run.t < this.save.best[key]);
    this.run.pay = won ? e.pay * (this.run.duel ? 2 : 1) : 0;
    this.run.opponent = this.duelist?.name;
    this.run.record = record;
    this.run.result = won ? (this.run.duel ? 'Race Won!' : 'Finished!') : this.duelist ? 'Rival Won' : 'Time Up';
    if (won) {
      this.save.cash += this.run.pay;
      if (this.run.duel) this.save.wins++;
      if (record) this.save.best[key] = this.run.t;
      persistSave(this.save);
      this.audio.fx(this.save, 'cash');
      this.addPopup(this.P.x, 3.6, this.P.z, 'WIN!!', '#38ffb3', 1.2);
    }
    this.onPanel?.('result');
  }

  beginDuty(type: 'taxi' | 'patrol'): void {
    if (this.heat || this.run) return;
    if (type === 'taxi' && !this.car.taxi) this.equip('taxi');
    if (type === 'patrol' && !this.car.unit) this.equip('unit1');
    this.waypoint = null;
    this.cam = 0;
    this.resetRivals();
    if (type === 'taxi') {
      const trip = this.world.trips[this.save.trips % this.world.trips.length];
      this.warp(...trip.start);
      this.job = { type: 'taxi', pay: trip.pay, stage: 'pickup', person: trip.person, from: trip.from, to: trip.to, via: trip.via, dest: trip.dest, route: [trip.pickup], hold: 0, started: true };
      this.notify(`Pick up ${trip.person} in the gold zone`, 3);
    } else {
      const s0 = this.world.nodeById['d0'], s1 = this.world.nodeById['d1'];
      const ang = atan2(s1.x - s0.x, s1.z - s0.z);
      this.warp(s0.x, s0.z, ang);
      const t = this.rivals[this.save.catches % this.rivals.length];
      const path = this.world.buildNodeRoute(this.world.rivalLoops[0], 3.5);
      Object.assign(t, { path, x: s0.x + sin(ang) * 55, z: s0.z + cos(ang) * 55, n: min(path.length - 1, 2), a: ang, v: t.pace || 28 });
      this.job = { type: 'patrol', pay: CFG.patrolPay, focus: t, route: [], hold: 0, started: false };
      this.notify(`Track ${t.name} within 28 m for 2 seconds!`, 3);
    }
    this.mode = 'playing';
  }

  beginContract(i: number): void {
    if (this.run || this.heat) return;
    const c = this.world.contracts[i];
    const t = this.mob[i];
    this.waypoint = null;
    this.cam = 0;
    if (c.k === 3 && t?.path?.length) {
      const p = t.path[0], q = t.path[min(1, t.path.length - 1)];
      const a = atan2(q.x - p.x, q.z - p.z);
      Object.assign(t, { x: p.x + sin(a) * 28, z: p.z + cos(a) * 28, a, n: min(1, t.path.length - 1), v: 14 });
      this.warp(t.x - 28 * sin(a), t.z - 28 * cos(a), a);
    } else {
      this.warp(...c.start);
    }
    this.job = {
      type: 'contract', i: c.i, k: c.k, title: c.title, gang: c.gang, name: c.name, pay: c.pay,
      mark: c.k === 3 ? t : null, route: c.route.slice(), hold: 0, started: false, time: c.time,
    };
    this.notify(c.info, 3.5);
    this.mode = 'playing';
  }

  horn(): void {
    this.audio.fx(this.save, 'horn');
    this.addPopup(this.P.x, 3.0, this.P.z, 'BEEP!', '#38e8ff', 0.7);
    for (const b of this.world.balls) if (dist2(b, this.P) < 25) b.boost = 1.2;
  }

  private down(...codes: string[]): boolean {
    if (codes.some((c) => this.keys[c])) return true;
    for (const v of this.touches.values()) if (codes.includes(v)) return true;
    return false;
  }

  private violation(stars: number, pay: number, msg: string): void {
    this.alertCops(max(0, stars - this.heat), true);
    if (this.save.chaos) {
      this.save.coins += pay;
      this.save.cash += pay;
      this.audio.fx(this.save, 'cash');
      this.notify(`${msg} • ${stars}★ +$${pay} (Chaos)`, 2.8);
      this.addPopup(this.P.x, 3.2, this.P.z, `+$${pay}!`, '#ffe84a');
    } else {
      this.save.fines += pay;
      this.save.cash = max(0, this.save.cash - pay);
      this.audio.fx(this.save, 'radar');
      this.notify(`${msg} • ${stars}★ -$${pay} fine`, 2.8);
      this.addPopup(this.P.x, 3.2, this.P.z, `-$${pay}`, '#ff4757');
    }
    persistSave(this.save);
  }

  private carExtents(m: CarSpec, a: number): [number, number] {
    const hw = m.w * 0.5, hl = m.l * 0.5, c = abs(cos(a)), s = abs(sin(a));
    return [hw * c + hl * s, hw * s + hl * c];
  }

  private walls(o: { x: number; z: number }, rx: number, rz = rx): boolean {
    let hit = false;
    for (const b of this.world.buildings) {
      const dx = o.x - b.x, dz = o.z - b.z;
      const px = b.w / 2 + rx - abs(dx), pz = b.l / 2 + rz - abs(dz);
      if (px > 0 && pz > 0) {
        if (px < pz) o.x += Math.sign(dx || 1) * px;
        else o.z += Math.sign(dz || 1) * pz;
        hit = true;
      }
    }
    if (o.x < -625 + rx) { o.x = -625 + rx; hit = true; }
    if (o.z < -545 + rz) { o.z = -545 + rz; hit = true; }
    if (o.z > 535 - rz) { o.z = 535 - rz; hit = true; }
    const cxMax = coastX(o.z) - 6 - rx;
    if (o.x > cxMax) { o.x = cxMax; hit = true; }
    if (inLagoon(o.x, o.z)) {
      const dx = o.x - -125, dz = o.z - 330, l = hypot(dx, dz) || 1;
      o.x += (dx / l) * 2; o.z += (dz / l) * 2; hit = true;
    }
    return hit;
  }

  private crash(v: number, px = this.P.x, pz = this.P.z): void {
    if (this.impact > 0 || v < 2.8) return;
    this.impact = 0.55;
    this.shake = min(1, v / 20);
    this.clean = 0;
    this.P.damage = min(1, this.P.damage + v * 0.0075);
    this.spawnSparks(px, 0.8, pz, round(clamp(v * 0.7, 5, 16)), v);
    this.spawnPuff(px, 0.7, pz, '#fff1d6', 3, 1.3);
    this.audio.fx(this.save, 'crash', clamp(v / 22, 0.25, 1));
    this.addPopup(px, 2.8, pz, v > 15 ? 'WHAM!' : 'POW!', v > 15 ? '#ff3b5c' : '#ffbe0b', 0.75);
  }

  private collideCar(t: VehicleEntity, movable = true): void {
    const m = this.cars[t.index];
    const dx = this.P.x - t.x, dz = this.P.z - t.z, d = hypot(dx, dz) || 0.01;
    const nx = dx / d, nz = dz / d;
    const reach =
      (this.car.w + m.w) / 2 +
      abs(nx * sin(t.a) + nz * cos(t.a)) * (m.l - m.w) * 0.46 +
      abs(nx * sin(this.P.a) + nz * cos(this.P.a)) * (this.car.l - this.car.w) * 0.46;
    if (d >= reach) return;
    const overlap = reach - d;
    const mP = this.car.w * this.car.l * this.car.h;
    const mT = m.w * m.l * m.h;
    const invP = 1 / mP, invT = movable ? 1 / mT : 0, tot = invP + invT;
    this.P.x += nx * overlap * (invP / tot);
    this.P.z += nz * overlap * (invP / tot);
    if (movable) { t.x -= nx * overlap * (invT / tot); t.z -= nz * overlap * (invT / tot); }
    const tvx = sin(t.a) * (t.v || 0), tvz = cos(t.a) * (t.v || 0);
    const closing = (tvx - this.P.vx) * nx + (tvz - this.P.vz) * nz;
    if (closing > 0) {
      const j = (closing * 1.18) / tot;
      this.P.vx += nx * j * invP;
      this.P.vz += nz * j * invP;
      this.P.v = this.P.vx * sin(this.P.a) + this.P.vz * cos(this.P.a);
      const cross = nx * cos(this.P.a) - nz * sin(this.P.a);
      this.P.a -= clamp(cross * closing * 0.0055, -0.14, 0.14);
      if (movable) t.v = max(-8, (tvx - nx * j * invT) * sin(t.a) + (tvz - nz * j * invT) * cos(t.a));
    }
    const relV = max(0, closing);
    if (relV > 10 && !t.cop && this.impact <= 0 && !this.run) this.alertCops(1);
    if (t.cop && relV > 8 && this.impact <= 0 && !this.run) this.alertCops(2);
    if (relV > 2.8 && this.impact <= 0) this.crash(relV, (this.P.x + t.x) * 0.5, (this.P.z + t.z) * 0.5);
  }

  private buildGrid(): void {
    this.gridMap.clear();
    const gs = 64;
    const add = (u: VehicleEntity | PlayerState) => {
      const k = ((floor(u.x / gs) + 20) << 6) | (floor(u.z / gs) + 20);
      const arr = this.gridMap.get(k);
      if (arr) arr.push(u);
      else this.gridMap.set(k, [u]);
    };
    add(this.P);
    for (const u of this.traffic) add(u);
    for (const u of this.police) add(u);
    if (!this.run) { for (const u of this.mob) add(u); for (const u of this.rivals) add(u); }
  }

  private driveTraffic(dt: number): void {
    this.buildGrid();
    const gs = 64;
    for (const t of this.traffic) {
      if (!t.path?.length) continue;
      let n = t.n || 0;
      let q = t.path[n];
      const d = dist2(t, q);
      if (d < 2.6) { n = (n + 1) % t.path.length; t.n = n; q = t.path[n]; }
      const a = atan2(q.x - t.x, q.z - t.z), sx = sin(a), sz = cos(a);
      let goal = t.target || 14;
      if (abs(delta(t.a, a)) > 0.25) goal *= 0.65;
      let gap = 45, waitingLight = false;
      for (const s of this.world.signals) {
        const dx = s.x - t.x, dz = s.z - t.z, f = dx * sx + dz * sz;
        if (abs(dx * sz - dz * sx) < 6 && f > 11 && f < 36 && this.signalState(s.x, s.z, abs(sx) > 0.7)) {
          gap = min(gap, f - 11);
          if (f < 18) waitingLight = true;
        }
      }
      const gx = floor(t.x / gs) + 20, gz = floor(t.z / gs) + 20;
      const tl = this.cars[t.index].l;
      for (let ox = -1; ox <= 1; ox++) {
        for (let oz = -1; oz <= 1; oz++) {
          const bucket = this.gridMap.get(((gx + ox) << 6) | (gz + oz));
          if (!bucket) continue;
          for (const u of bucket) {
            if (u === t) continue;
            const dx = u.x - t.x, dz = u.z - t.z;
            if (abs(dx) > 38 || abs(dz) > 38) continue;
            const f = dx * sx + dz * sz;
            const um = u === this.P ? this.car : this.cars[(u as VehicleEntity).index];
            if (f > 0 && abs(dx * sz - dz * sx) < 2.2 && (u === this.P || cos(t.a - u.a) > 0.15)) {
              gap = min(gap, f - (tl + um.l) * 0.5 - 1.1);
            }
          }
        }
      }
      if (t.v < 0.4 && !waitingLight && dist2(this.P, t) > 12) {
        t.stuck = (t.stuck || 0) + dt;
        if (t.stuck > 6) { t.stuck = 0; t.n = (n + 1) % t.path.length; }
      } else t.stuck = 0;
      goal = min(goal, max(0, gap * 1.4));
      t.brake = goal < t.v - 1;
      t.v += clamp(goal - t.v, -16 * dt, 4 * dt);
      t.a += delta(t.a, a) * min(1, 9 * dt);
      const step = min(t.v * dt, max(0, gap));
      t.x += sx * step; t.z += sz * step;
      t.spin += step / this.cars[t.index].wheelRadius;
      t.steer = clamp(delta(t.a, a) * 2, -1, 1);
      if (dist2(this.P, t) < 9) this.collideCar(t);
    }
  }

  private driveLoopCar(t: VehicleEntity, dt: number): void {
    if (!t.path?.length || t.held) { t.v = 0; t.brake = true; return; }
    let n = t.n || 0;
    let q = t.path[n];
    if (dist2(t, q) < 2.5) {
      if (t === this.duelist && n === t.path.length - 1) { this.finishRun(false); return; }
      n = (n + 1) % t.path.length; t.n = n; q = t.path[n];
    }
    const a = atan2(q.x - t.x, q.z - t.z);
    const goal = t.pace || 24;
    t.a += delta(t.a, a) * min(1, 10 * dt);
    t.v += clamp(goal - t.v, -18 * dt, 9 * dt);
    const step = min(dist2(t, q), t.v * dt);
    t.x += sin(a) * step; t.z += cos(a) * step;
    t.spin += step / this.cars[t.index].wheelRadius;
  }

  private updatePolice(dt: number): void {
    const d = this.dispatch;
    let seen = false, detain = false;
    this.nearestCop = Infinity;
    if (this.heat && this.clock >= d.scan) {
      d.scan = this.clock + 0.16;
      const eligible = [...this.police];
      for (const c of this.police) {
        const gap = dist2(c, this.P);
        const range = [0, 82, 105, 145, 165, 190][this.heat];
        c.sees = this.heat > 0 && gap < range;
        if (c.sees) seen = true;
      }
      if (seen) { d.seenAt = this.clock; d.report = { x: this.P.x, z: this.P.z, vx: this.P.vx, vz: this.P.vz }; d.sector = this.world.crossroad(this.P.x, this.P.z); }
      if (this.heat === 5 && this.clock >= d.tip) { d.tip = this.clock + 7; d.sector = this.world.crossroad(this.P.x, this.P.z); d.report = { ...d.sector, vx: 0, vz: 0 }; }
      const slots = [0, 1, 2, 3, 4, 6][this.heat];
      eligible.sort((a, b) => dist2(a, d.report || this.P) - dist2(b, d.report || this.P));
      const activeSet = new Set(eligible.slice(0, slots));
      for (const c of this.police) {
        if (activeSet.has(c)) {
          c.active = true; c.state = c.sees ? 'chase' : 'intercept';
          const dest = c.sees ? this.P : (d.report || this.P);
          if (!c.route?.length || this.clock >= (c.planAt || 0)) {
            const sN = this.world.crossroad(c.x, c.z), gN = this.world.crossroad(dest.x, dest.z);
            c.route = this.world.findNodePath(sN.id, gN.id).map((n) => ({ x: n.x, z: n.z }));
            c.route.push({ x: dest.x, z: dest.z });
            c.planAt = this.clock + 1.1;
          }
        } else { c.active = false; c.state = 'patrol'; c.route = []; }
      }
      d.phase = seen ? 'PURSUIT' : this.heat === 5 ? 'MANHUNT' : 'SEARCHING';
    }

    for (const c of this.police) {
      let targetPt: { x: number; z: number } | undefined;
      if (c.active && c.route?.length) {
        while (c.route.length > 1 && dist2(c, c.route[0]) < 12) c.route.shift();
        targetPt = c.route[0];
      } else {
        if (!c.next) c.next = this.world.crossroad(c.x, c.z);
        if (dist2(c, c.next) < 10) {
          const eds = c.next.edges;
          c.next = this.world.nodes[eds[floor(Math.random() * eds.length)].to];
        }
        targetPt = c.next;
      }
      if (targetPt) {
        const a = atan2(targetPt.x - c.x, targetPt.z - c.z);
        const goal = c.active ? min(36 + (c.tier || 1) * 4, c.sees && dist2(c, this.P) < 9 ? 6 : 48) : 13;
        c.a += delta(c.a, a) * min(1, (c.active ? 7 : 5) * dt);
        c.v += clamp(goal - c.v, -18 * dt, (c.active ? 12 : 5) * dt);
        c.x += sin(c.a) * c.v * dt;
        c.z += cos(c.a) * c.v * dt;
        c.spin += (c.v * dt) / this.cars[c.index].wheelRadius;
      }
      const gap = dist2(c, this.P);
      if (c.active) {
        this.nearestCop = min(this.nearestCop, gap);
        if (c.sees) { seen = true; if (gap < 9.5 && abs(this.P.v) < 4.5) detain = true; }
      }
      if (gap < 6 && !this.run) this.collideCar(c);
    }

    if (!this.heat) return;
    this.escapeTime = seen ? 0 : this.escapeTime + dt;
    this.bust = detain ? this.bust + dt : max(0, this.bust - 2 * dt);
    if (this.escapeTime >= this.escapeDelay()) {
      this.resetDispatch();
      this.notify('Pursuit evaded! All clear');
      this.addPopup(this.P.x, 3.4, this.P.z, 'ESCAPED!', '#38ffb3', 1.1);
      this.audio.fx(this.save, 'cash');
    }
    if (this.bust >= 3) {
      this.save.arrests++;
      this.resetDispatch();
      this.run = this.job = this.waypoint = null;
      persistSave(this.save);
      this.addPopup(this.P.x, 3.5, this.P.z, 'BUSTED!', '#ff3b5c', 1.2);
      this.onPanel?.('busted');
    }
  }

  tick(dt: number): void {
    // Poll Gamepad
    let gpGas = 0, gpBrake = 0, gpSteer = 0, gpHand = false, gpSport = false;
    const gp = navigator.getGamepads?.()?.find(Boolean);
    if (gp) {
      gpSteer = abs(gp.axes[0] || 0) > 0.12 ? gp.axes[0] : 0;
      gpGas = gp.buttons[7]?.value || 0;
      gpBrake = gp.buttons[6]?.value || 0;
      gpHand = !!gp.buttons[0]?.pressed;
      gpSport = !!gp.buttons[5]?.pressed;
      const edge = (i: number, fn: () => void) => {
        const on = !!gp.buttons[i]?.pressed;
        if (on && !this.gpPrev[i]) fn();
        this.gpPrev[i] = on;
      };
      edge(1, () => this.horn());
      edge(2, () => { this.lightsManual = !this.lights(); });
      edge(3, () => { this.cam = mod(this.cam + 1, 4); });
    }

    this.clock += dt;
    this.hour = mod(this.hour + dt / 150, 24);
    this.impact = max(0, this.impact - dt);
    this.shake = max(0, this.shake - dt * 2.8);
    this.flash = max(0, this.flash - dt * 4);
    this.driftPopupCd = max(0, this.driftPopupCd - dt);

    if (this.testDrive) {
      this.testDrive.left -= dt;
      if (this.testDrive.left <= 0) {
        const prev = this.testDrive.prevId;
        this.testDrive = null;
        this.equip(prev);
        this.notify('Test drive ended — visit Garage to buy', 3);
      }
    }
    if (this.save.autoWeather && (this.autoTime += dt) > 85) {
      this.setSky(((this.save.sky + 1) % 6) as SkyIndex);
      this.notify(WEATHER_NAMES[this.save.sky]);
    }

    const gas = this.down('KeyW', 'ArrowUp') || gpGas > 0.15 || (this.save.autoGas && !this.down('KeyS', 'ArrowDown') && gpBrake < 0.15);
    const brake = this.down('KeyS', 'ArrowDown') || gpBrake > 0.15;
    const hand = this.down('Space') || gpHand;
    const kbSteer = (this.down('KeyD', 'ArrowRight') ? 1 : 0) - (this.down('KeyA', 'ArrowLeft') ? 1 : 0);
    const steer = abs(this.steerSlider) > 0.02 ? this.steerSlider : abs(gpSteer) > 0.02 ? gpSteer : kbSteer;
    this.P.sport = this.down('ShiftLeft', 'ShiftRight') || gpSport;
    this.P.brake = brake || hand;

    const spec = tunedSpec(this.car, this.save);
    const dmgMult = 1 - 0.18 * this.P.damage;
    const [limit, ] = this.world.zone(this.P.x, this.P.z);
    const off = limit === 40;
    const grip = (this.rain() ? 0.74 : this.save.sky === 4 ? 0.86 : 1) * [1, 0.96, 0.84, 1][this.save.season] * (off ? 0.72 : 1) * spec.grip;
    const v = abs(this.P.v);
    const cap = (spec.top / 3.6) * (this.P.sport ? 1.14 : 1) * dmgMult;
    const force = spec.acc * (this.P.sport ? 1.25 : 1) * dmgMult * (1.1 - 0.86 * min(1, v / cap));

    if (brake && this.P.v > 0) this.P.v = max(0, this.P.v - dt * 18 * grip);
    else if (gas && this.P.v < 0) this.P.v = min(0, this.P.v + dt * 16);
    else if (gas && !brake) this.P.v += force * dt;
    else if (brake && !gas) this.P.v -= 4.8 * dt;
    else this.P.v = Math.sign(this.P.v) * max(0, v - (1.4 + 0.055 * v + 0.0006 * v * v) * dt);

    if (this.P.v > cap) this.P.v = max(cap, this.P.v - 5 * dt);
    this.P.v = max(-12, this.P.v);
    if (off) this.P.v *= Math.exp(-dt * (this.car.shape === 'offroad' ? 0.28 : 0.85));
    if (hand) this.P.v *= Math.exp(-dt * 1.0);

    this.P.steer = ease(this.P.steer, steer, abs(steer) > 0.05 ? 6.8 : 11, dt);
    this.P.a += this.P.steer * spec.turn * min(1, v / 6) * (1 - 0.64 * min(1, v / 47)) * Math.sign(this.P.v) * (hand ? 1.55 : 1) * dt;
    const sx = sin(this.P.a), sz = cos(this.P.a);
    const k = grip * (hand ? 2.5 : 11.7);
    this.P.vx = ease(this.P.vx, sx * this.P.v, k, dt);
    this.P.vz = ease(this.P.vz, sz * this.P.v, k, dt);
    this.P.slip = v > 6.5 && (hand || abs(this.P.vx * sz - this.P.vz * sx) > 4.6);

    const ox = this.P.x, oz = this.P.z;
    this.P.x += this.P.vx * dt;
    this.P.z += this.P.vz * dt;
    this.P.spin += (this.P.v * dt) / this.car.wheelRadius;

    const [rx, rz] = this.carExtents(this.car, this.P.a);
    if (this.walls(this.P, rx, rz)) {
      this.crash(v);
      this.P.v *= -0.18; this.P.vx = this.P.v * sx; this.P.vz = this.P.v * sz;
    }

    // Tire smoke & comic SKRRT! popup
    if (this.P.slip) {
      if (Math.random() < 0.7) {
        for (const side of [-0.75, 0.75]) {
          this.spawnPuff(this.P.x + cos(this.P.a) * side - sx * this.car.l * 0.36, 0.25, this.P.z - sin(this.P.a) * side - sz * this.car.l * 0.36, '#faf2e8', 1, 0.95);
        }
      }
      if (this.driftPopupCd <= 0 && v > 12) {
        this.driftPopupCd = 1.6;
        this.addPopup(this.P.x, 2.5, this.P.z, 'SKRRT!', '#38e8ff', 0.65);
      }
      if (!this.tracks.length || dist2(this.P, this.tracks[this.tracks.length - 1]) > 0.6) {
        this.tracks.push({ x: this.P.x, z: this.P.z, a: this.P.a, time: this.clock });
      }
    }
    while (this.tracks.length && (this.tracks.length > 90 || this.clock - this.tracks[0].time > 7)) this.tracks.shift();
    if (this.P.damage > 0.4 && Math.random() < this.P.damage * 0.22) {
      this.spawnPuff(this.P.x + sx * this.car.l * 0.38, this.car.h * 0.72, this.P.z + sz * this.car.l * 0.38, this.P.damage > 0.72 ? '#292433' : '#b8b4c4', 1, 1.25);
    }

    // Update particles & popups
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life += dt;
      if (p.life >= p.max) { this.particles.splice(i, 1); continue; }
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      if (p.kind === 'spark') { p.vy -= 16 * dt; if (p.y < 0.05) { p.y = 0.05; p.vy *= -0.4; } }
      else p.r += dt * 0.9;
    }
    for (let i = this.popups.length - 1; i >= 0; i--) {
      const pp = this.popups[i];
      pp.life += dt; pp.y += dt * 1.9;
      if (pp.life >= pp.max) this.popups.splice(i, 1);
    }

    this.camYaw += delta(this.camYaw, this.P.a) * (1 - Math.exp(-dt * (this.P.slip ? 5 : 10)));
    this.driveTraffic(dt);
    this.walls(this.P, rx, rz);
    for (const r of (this.run ? (this.duelist ? [this.duelist] : []) : this.rivals)) {
      if (this.job?.focus === r && !this.job.started) continue;
      this.driveLoopCar(r, dt);
      if (dist2(this.P, r) < 4.5 && !this.isPatrol()) this.collideCar(r);
    }
    if (!this.run) {
      for (const m of this.mob) {
        if (this.job?.mark === m && !this.job.started) continue;
        this.driveLoopCar(m, dt);
        if (!this.job && dist2(this.P, m) < 5) this.collideCar(m);
      }
    }
    this.save.peak = max(this.save.peak, this.speed());

    // Beach ball playful bounce (ZERO stars/fines!)
    for (const b of this.world.balls) {
      b.boost = max(0, b.boost - dt);
      if (b.vx || b.vz) {
        b.x += b.vx * dt; b.z += b.vz * dt;
        b.vx *= Math.exp(-dt * 2.4); b.vz *= Math.exp(-dt * 2.4);
        if (abs(b.vx) < 0.1 && abs(b.vz) < 0.1) b.vx = b.vz = 0;
        this.walls(b, 0.7);
      }
      if (dist2(b, this.P) < 2.2 && b.boost <= 0) {
        const dx = b.x - this.P.x, dz = b.z - this.P.z, d = hypot(dx, dz) || 1, kick = max(4.5, v * 1.15);
        b.vx = (dx / d) * kick; b.vz = (dz / d) * kick; b.boost = 1.1;
        this.spawnPuff(b.x, 0.8, b.z, '#fff3c4', 4, 0.85);
        this.addPopup(b.x, 2.0, b.z, 'BOING!', '#ff9f1c', 0.65);
        this.audio.fx(this.save, 'ball');
      }
    }

    // Pedestrians
    const free = !this.run && !this.isPatrol();
    for (const p of this.world.people) {
      if (p.knock > 0) {
        p.knock = max(0, p.knock - dt);
        p.x += p.kvx * dt; p.z += p.kvz * dt;
        p.ky = max(0, p.ky + p.kvy * dt); p.kvy -= 14 * dt;
        continue;
      }
      if (p.out > this.clock) continue;
      p.ky = 0;
      const offW = 18 * sin(this.clock * 0.12 + p.phase);
      p.x = p.sx + p.tx * offW; p.z = p.sz + p.tz * offW;
      if (!free || abs(this.P.v) < 1.1 || abs(p.x - this.P.x) > 10 || abs(p.z - this.P.z) > 10) continue;
      const dx = p.x - this.P.x, dz = p.z - this.P.z;
      if (abs(dx * cos(this.P.a) - dz * sin(this.P.a)) < this.car.w * 0.5 + 0.19 && abs(dx * sin(this.P.a) + dz * cos(this.P.a)) < this.car.l * 0.5) {
        const d = hypot(dx, dz) || 1, spd = min(16, abs(this.P.v) * 0.6 + 4);
        p.kvx = (dx / d) * spd + sin(this.P.a) * 2; p.kvz = (dz / d) * spd + cos(this.P.a) * 2;
        p.kvy = 5.5; p.ky = 0.2; p.knock = 0.85; p.out = this.clock + 22;
        this.violation(5, 300, 'Pedestrian hit');
      }
    }

    // Speed cameras (disabled during pursuits)
    for (const r of this.world.radars) {
      if (this.heat || this.run || this.job || this.isPatrol() || this.clock - r.last < 5 || this.speed() < 12) continue;
      const dx = this.P.x - r.x, dz = this.P.z - r.z;
      const odx = ox - r.x, odz = oz - r.z;
      const passed = (dx * r.tx + dz * r.tz) * (odx * r.tx + odz * r.tz) <= 0;
      const across = abs(dx * r.tz - dz * r.tx);
      if (!passed || across > r.hw + 2) continue;
      r.last = this.clock;
      const over = this.speed() - r.limit;
      if (over > 0) {
        this.flash = 0.45; this.clean = 0;
        this.alertCops(over > 35 ? 2 : 1);
        const fine = CFG.radarFineBase + CFG.radarFinePerKm * over;
        if (this.save.chaos) {
          const pay = round(over * 0.5);
          this.save.cash += pay; this.audio.fx(this.save, 'cash');
          this.notify(`Radar ${this.speed()}/${r.limit} km/h • +$${pay} (Chaos)`);
        } else {
          this.save.fines += fine; this.save.cash = max(0, this.save.cash - fine);
          this.audio.fx(this.save, 'radar');
          this.notify(`Radar ${this.speed()}/${r.limit} km/h • -$${fine} fine`);
        }
        persistSave(this.save);
      } else {
        this.save.cash += CFG.radarCleanPay; persistSave(this.save);
        this.audio.fx(this.save, 'cash');
        this.notify(`Clean pass +$${CFG.radarCleanPay}`);
      }
    }

    // Clean driving bonus
    if (!this.run && !this.job && !this.isPatrol() && !this.heat && !off && this.speed() <= limit) {
      this.clean += hypot(this.P.x - ox, this.P.z - oz);
      if (this.clean >= CFG.cleanDist) {
        this.clean -= CFG.cleanDist; this.save.cash += CFG.cleanPay; persistSave(this.save);
        this.audio.fx(this.save, 'cash'); this.notify(`${CFG.cleanDist} m clean drive +$${CFG.cleanPay}`);
      }
    } else this.clean = 0;

    this.updatePolice(dt);
    if (this.mode !== 'playing') return;

    // Jobs & Events
    if (this.job?.type === 'patrol' && this.job.focus) {
      if (!this.job.started) this.job.started = gas || abs(this.P.v) > 1;
      const t = this.job.focus;
      if (dist2(this.P, t) < 28 && this.P.v > 8 && cos(this.P.a - t.a) > 0.72) {
        this.lock = t; this.lockTime += dt;
        if (this.lockTime >= 2) {
          this.save.catches++; this.save.cash += CFG.patrolPay; persistSave(this.save);
          this.receipt = { title: 'Rival Caught!', detail: `${t.name} pulled over`, pay: CFG.patrolPay, type: 'patrol' };
          this.job = this.lock = null; this.lockTime = 0;
          this.audio.fx(this.save, 'cash'); this.onPanel?.('receipt');
        }
      } else { this.lock = null; this.lockTime = 0; }
      return;
    }

    if (this.job?.type === 'taxi') {
      const q = this.job.route[0], d = hypot(q[0] - this.P.x, q[1] - this.P.z);
      if (this.job.route.length > 1) { if (d < 18) this.job.route.shift(); return; }
      this.job.hold = d < 12 && abs(this.P.v) < 0.9 ? this.job.hold + dt : 0;
      if (this.job.hold >= 1) {
        this.job.hold = 0; this.audio.fx(this.save, 'cash');
        if (this.job.stage === 'pickup') {
          this.job.stage = 'drop';
          this.job.route = [...(this.job.via || []), this.job.dest!];
          this.notify(`${this.job.person} aboard • Head to ${this.job.to}`, 3);
        } else {
          this.save.trips++; this.save.cash += this.job.pay; persistSave(this.save);
          this.receipt = { title: 'Fare Complete!', detail: `${this.job.person} • ${this.job.from} → ${this.job.to}`, pay: this.job.pay, type: 'taxi' };
          this.job = null; this.onPanel?.('receipt');
        }
      }
      return;
    }

    if (this.job?.type === 'contract') {
      const j = this.job;
      if (!j.started) j.started = abs(this.P.v) > 0.25;
      if (!j.started) return;
      j.time = (j.time || 0) - dt;
      const failed = j.time <= 0 ? 'Time up' : j.k === 2 && this.P.damage >= 0.15 ? 'Cargo damaged' : '';
      let done = false;
      if (j.mark) {
        const g = dist2(this.P, j.mark);
        if (g < 48 && g > 8 && cos(this.P.a - j.mark.a) > 0.5) j.hold += dt;
        done = j.hold >= 15;
      } else {
        const [x, z] = j.route[0], d = hypot(x - this.P.x, z - this.P.z);
        if (j.k === 1 && j.route.length === 1) { j.hold = d < 14 && abs(this.P.v) < 0.8 ? j.hold + dt : 0; done = j.hold >= 1; }
        else if (d < 18) { if (j.route.length === 1) done = true; else { j.route.shift(); this.audio.fx(this.save, 'cash'); } }
      }
      if (failed || done) {
        const pay = failed ? 0 : j.pay;
        if (pay && j.i != null) { this.save.contracts[j.i] = true; this.save.cash += pay; persistSave(this.save); this.audio.fx(this.save, 'cash'); }
        this.receipt = { title: failed || 'Contract Complete!', detail: `${j.title} • ${j.gang}`, pay, type: `contract${j.i}` };
        this.job = null; this.onPanel?.('receipt');
      }
      return;
    }

    if (this.run) {
      if (gas || brake) this.run.moving = true;
      if (this.run.moving) this.run.t += dt;
      const ev = this.world.events[this.run.i];
      if (this.run.t >= ev.time) { this.finishRun(false); return; }
      const g = ev.points[this.run.n];
      if (hypot(this.P.x - g[0], this.P.z - g[1]) < 20) {
        this.run.n++;
        if (this.run.n >= ev.points.length) { this.finishRun(true); return; }
        this.audio.fx(this.save, 'cash');
        this.addPopup(this.P.x, 3.0, this.P.z, `GATE ${this.run.n}!`, '#ffe84a', 0.7);
      }
    } else if (this.waypoint?.length) {
      const g = this.waypoint[0];
      if (hypot(this.P.x - g[0], this.P.z - g[1]) < 16) {
        this.waypoint.shift();
        if (!this.waypoint.length) { this.waypoint = null; this.notify('Destination reached!'); this.audio.fx(this.save, 'cash'); }
      }
    }
  }
}
