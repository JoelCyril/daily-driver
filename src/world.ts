import type {
  Ball, Building, BuildingTier, Contract, DealerMake, District, Lamp,
  Palm, Person, RaceEvent, Radar, RoadNode, RoadSeg, Signal, Trip, Vec2,
} from './types';

const { sin, cos, hypot, abs, min, max, round, floor, atan2, PI } = Math;
const TAU = 2 * PI;
const clamp = (v: number, l: number, h: number) => max(l, min(h, v));

export const WORLD_MIN_X = -650;
export const WORLD_MAX_X = 650;
export const WORLD_MIN_Z = -630;
export const WORLD_MAX_Z = 630;

export const LAGOON = { x: -125, z: 330, rx: 64, rz: 42 };
export const ROUNDABOUT = { x: 145, z: -55, r: 49, inner: 29 };

export function coastX(z: number): number {
  return (
    470 +
    68 * sin(z * 0.0053 + 0.4) +
    34 * cos(z * 0.0112 - 0.6) -
    (z > 320 ? (z - 320) * 0.34 : 0) -
    (z < -340 ? (-340 - z) * 0.25 : 0)
  );
}

export function isWater(x: number, z: number): boolean {
  if (x > coastX(z)) return true;
  if (z < -560 + 28 * sin(x * 0.009) && x > -220) return true;
  if (z > 555 - 24 * cos(x * 0.008) && x > -160) return true;
  return false;
}

export function inLagoon(x: number, z: number): boolean {
  const dx = (x - LAGOON.x) / LAGOON.rx;
  const dz = (z - LAGOON.z) / LAGOON.rz;
  const ang = atan2(dz, dx);
  return dx * dx + dz * dz < (1 + 0.16 * sin(ang * 3 + 0.7)) ** 2;
}

export function districtAt(x: number, z: number): District {
  if (x > 295 || (x > 130 && z < -320)) return 'marina';
  if (z > 195 && x < 210) return 'park';
  if (x < -430) return 'harbor';
  if (x < -110 && z < 110) return 'old';
  return 'downtown';
}

export interface WorldData {
  nodes: RoadNode[];
  nodeById: Record<string, RoadNode>;
  roadSegs: RoadSeg[];
  buildings: Building[];
  palms: Palm[];
  lamps: Lamp[];
  signals: Signal[];
  radars: Radar[];
  balls: Ball[];
  people: Person[];
  jailPos: Vec2;
  lighthousePos: Vec2;
  events: RaceEvent[];
  trips: Trip[];
  contracts: Contract[];
  trafficLoops: string[][];
  rivalLoops: string[][];
  mobLoops: string[][];
  nearestRoad: (x: number, z: number) => { d: number; seg: RoadSeg | null; px: number; pz: number; tx: number; tz: number };
  zone: (x: number, z: number) => [number, string];
  crossroad: (x: number, z: number) => RoadNode;
  findNodePath: (startId: number, goalId: number) => RoadNode[];
  buildNodeRoute: (keys: string[], laneOff?: number) => Vec2[];
  evalEdge: (e: RoadSeg, t: number) => Vec2;
  evalEdgeTangent: (e: RoadSeg, t: number) => Vec2;
}

export function buildWorld(makes: DealerMake[]): WorldData {
  let seed = 6281;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };

  const rawNodes: Array<[string, number, number, District]> = [
    ['w0', -545, -430, 'harbor'], ['w1', -585, -245, 'harbor'], ['w2', -570, -55, 'harbor'],
    ['w3', -535, 130, 'harbor'],  ['w4', -475, 315, 'park'],   ['w5', -390, 465, 'park'],
    ['o0', -365, -460, 'old'],    ['o1', -395, -275, 'old'],   ['o2', -355, -80, 'old'],
    ['o3', -315, 95, 'old'],      ['o4', -290, 275, 'park'],   ['o5', -220, 455, 'park'],
    ['m0', -195, -475, 'old'],    ['m1', -215, -295, 'old'],   ['m2', -185, -105, 'downtown'],
    ['m3', -160, 75, 'downtown'], ['m4', -55, 225, 'park'],    ['m5', -30, 440, 'park'],
    ['d0', -30, -455, 'downtown'],['d1', -45, -255, 'downtown'],['d2', -25, -45, 'downtown'],
    ['d3', 35, 125, 'downtown'],  ['d4', 125, 285, 'downtown'],['d5', 165, 450, 'marina'],
    ['rW', 96, -55, 'downtown'],  ['rN', 145, -6, 'downtown'], ['rE', 194, -55, 'downtown'], ['rS', 145, -104, 'downtown'],
    ['e0', 145, -430, 'marina'],  ['e1', 155, -255, 'downtown'],['e2', 240, 120, 'downtown'],['e3', 285, 295, 'marina'],
    ['c0', 310, -475, 'marina'],  ['c1', 355, -340, 'marina'], ['c2', 390, -175, 'marina'],
    ['c3', 375, -10, 'marina'],   ['c4', 425, 155, 'marina'],  ['c5', 435, 315, 'marina'], ['c6', 325, 445, 'marina'],
  ];

  const nodes: RoadNode[] = [];
  const nodeById: Record<string, RoadNode> = {};
  rawNodes.forEach(([key, x, z, district], id) => {
    const n: RoadNode = { id, key, x, z, district, edges: [] };
    nodes.push(n);
    nodeById[key] = n;
  });

  const rawEdges: Array<[string, string, number, number, string, RoadSeg['kind'], number]> = [
    ['w0','w1', 11, 110, 'Mesa Parkway', 'hwy', -22], ['w1','w2', 11, 110, 'Mesa Parkway', 'hwy', -18],
    ['w2','w3', 11, 110, 'Mesa Parkway', 'hwy', -14], ['w3','w4', 11, 110, 'Mesa Parkway', 'hwy', -20],
    ['w4','w5', 11, 110, 'Mesa Parkway', 'hwy', -26],
    ['w0','o0', 10, 90, 'Harbor Causeway', 'ave', -16], ['o0','m0', 9, 80, 'Old Harbor Rd', 'st', -8],
    ['m0','d0', 9, 80, 'South Quay', 'st', 0], ['d0','e0', 10, 80, 'South Quay', 'ave', -10],
    ['e0','c0', 10, 90, 'Lighthouse Rd', 'ave', -18],
    ['w5','o5', 10, 90, 'Hillcrest Way', 'ave', 16], ['o5','m5', 10, 80, 'Botanical Dr', 'ave', 18],
    ['m5','d5', 10, 80, 'Botanical Dr', 'ave', 8], ['d5','c6', 10, 90, 'North Cove Rd', 'ave', 14],
    ['c0','c1', 12, 120, 'Solara Corniche', 'hwy', 28], ['c1','c2', 12, 120, 'Solara Corniche', 'hwy', 34],
    ['c2','c3', 12, 120, 'Solara Corniche', 'hwy', 24], ['c3','c4', 12, 120, 'Solara Corniche', 'hwy', 30],
    ['c4','c5', 12, 120, 'Solara Corniche', 'hwy', 32], ['c5','c6', 12, 120, 'Solara Corniche', 'hwy', 24],
    ['o0','o1', 8.5, 60, 'Mercado St', 'st', 0], ['o1','o2', 8.5, 60, 'Mercado St', 'st', 10],
    ['o2','o3', 8.5, 60, 'Terracotta Ln', 'st', -8], ['o3','o4', 8.5, 70, 'Parkside Ter', 'st', 0],
    ['o4','o5', 8.5, 70, 'Parkside Ter', 'st', 14], ['w1','o1', 8.5, 60, 'Foundry Row', 'st', 0],
    ['w2','o2', 8.5, 60, 'Saffron St', 'st', 0], ['w3','o3', 8.5, 60, 'West Market', 'st', 0],
    ['w4','o4', 8.5, 70, 'Meadow Rd', 'st', 10],
    ['m0','m1', 9, 60, 'Bell Tower Ave', 'st', 0], ['m1','m2', 9, 60, 'Bell Tower Ave', 'st', 0],
    ['m2','m3', 9, 60, 'Civic Prom', 'ave', 0], ['m3','m4', 9, 70, 'Lagoon Way', 'ave', -16],
    ['m4','m5', 9, 70, 'Lagoon Way', 'ave', -14], ['o1','m1', 8.5, 60, 'Foundry Row', 'st', 6],
    ['o2','m2', 9, 60, 'Saffron St', 'st', 0], ['o3','m3', 9, 60, 'West Market', 'st', 0],
    ['o4','m4', 9, 70, 'Meadow Rd', 'st', 12],
    ['d0','d1', 10, 70, 'Solara Ave', 'ave', 0], ['d1','d2', 10, 70, 'Solara Ave', 'ave', 0],
    ['d2','d3', 10, 70, 'Solara Ave', 'ave', 0], ['d3','d4', 10, 80, 'Skyline Blvd', 'ave', 0],
    ['d4','d5', 10, 80, 'Skyline Blvd', 'ave', 0], ['m1','d1', 9, 60, 'Exchange St', 'st', 0],
    ['m2','d2', 10, 60, 'Central Plaza', 'ave', 0], ['m3','d3', 9, 60, 'Arcade St', 'st', 0],
    ['m4','d4', 9, 70, 'Parkview Blvd', 'ave', 0],
    ['w0','o1', 10.5, 85, 'Solara Diagonal', 'diag', 0], ['o1','m2', 10.5, 85, 'Solara Diagonal', 'diag', 0],
    ['m2','d2', 10.5, 85, 'Solara Diagonal', 'diag', 0], ['d2','rW', 10.5, 70, 'Solara Diagonal', 'diag', 0],
    ['rN','e2', 10.5, 85, 'Solara Diagonal', 'diag', 0], ['e2','e3', 10.5, 85, 'Solara Diagonal', 'diag', 0],
    ['e3','c6', 10.5, 95, 'Solara Diagonal', 'diag', 0],
    ['rW','rN', 10, 50, 'Grand Roundabout', 'round', -20], ['rN','rE', 10, 50, 'Grand Roundabout', 'round', -20],
    ['rE','rS', 10, 50, 'Grand Roundabout', 'round', -20], ['rS','rW', 10, 50, 'Grand Roundabout', 'round', -20],
    ['e0','e1', 9.5, 70, 'Marina Blvd', 'ave', 0], ['e1','rS', 9.5, 60, 'Marina Blvd', 'ave', 0],
    ['d1','e1', 9, 60, 'Coral Cross', 'st', 0], ['e1','c1', 9.5, 80, 'Yacht Club Rd', 'st', 0],
    ['e1','c2', 9.5, 80, 'Pier South Rd', 'st', 0], ['rE','c3', 10, 70, 'Ocean Pier Blvd', 'ave', 0],
    ['d3','e2', 9.5, 70, 'Arcade St', 'st', 0], ['e2','c4', 9.5, 80, 'Boardwalk Ave', 'st', 0],
    ['d4','e3', 9.5, 80, 'Palm Vista', 'st', 0], ['e3','c5', 9.5, 80, 'Bayshore Rd', 'st', 0],
  ];

  const evalEdge = (e: RoadSeg, t: number): Vec2 => {
    const u = 1 - t;
    return {
      x: u * u * e.x0 + 2 * u * t * e.cx + t * t * e.x1,
      z: u * u * e.z0 + 2 * u * t * e.cz + t * t * e.z1,
    };
  };
  const evalEdgeTangent = (e: RoadSeg, t: number): Vec2 => {
    const dx = 2 * (1 - t) * (e.cx - e.x0) + 2 * t * (e.x1 - e.cx);
    const dz = 2 * (1 - t) * (e.cz - e.z0) + 2 * t * (e.z1 - e.cz);
    const l = hypot(dx, dz) || 1;
    return { x: dx / l, z: dz / l };
  };

  const roadSegs: RoadSeg[] = [];
  rawEdges.forEach(([ak, bk, hw, limit, name, kind, bend], id) => {
    const A = nodeById[ak];
    const B = nodeById[bk];
    const mx = (A.x + B.x) * 0.5;
    const mz = (A.z + B.z) * 0.5;
    const dx = B.x - A.x;
    const dz = B.z - A.z;
    const len0 = hypot(dx, dz) || 1;
    const nx = dz / len0;
    const nz = -dx / len0;
    const seg: RoadSeg = {
      id, a: A.id, b: B.id, x0: A.x, z0: A.z, x1: B.x, z1: B.z,
      cx: mx + nx * bend, cz: mz + nz * bend, hw, limit, name, kind, len: len0, pts: [],
    };
    const steps = bend ? 14 : 6;
    let total = 0;
    for (let s = 0; s <= steps; s++) {
      const p = evalEdge(seg, s / steps);
      if (s > 0) total += hypot(p.x - seg.pts[s - 1].x, p.z - seg.pts[s - 1].z);
      seg.pts.push(p);
    }
    seg.len = total;
    roadSegs.push(seg);
    A.edges.push({ to: B.id, seg, dir: 1 });
    B.edges.push({ to: A.id, seg, dir: -1 });
  });

  const nearestRoad = (x: number, z: number) => {
    let bestD = Infinity;
    let bestSeg: RoadSeg | null = null;
    let bestPx = 0, bestPz = 0, bestTx = 0, bestTz = 1;
    for (const e of roadSegs) {
      const pts = e.pts;
      for (let s = 0; s < pts.length - 1; s++) {
        const ax = pts[s].x, az = pts[s].z, bx = pts[s + 1].x, bz = pts[s + 1].z;
        const vx = bx - ax, vz = bz - az;
        const l2 = vx * vx + vz * vz || 1;
        const t = clamp(((x - ax) * vx + (z - az) * vz) / l2, 0, 1);
        const px = ax + vx * t, pz = az + vz * t;
        const d = hypot(x - px, z - pz);
        if (d < bestD) {
          bestD = d; bestSeg = e; bestPx = px; bestPz = pz;
          const l = Math.sqrt(l2); bestTx = vx / l; bestTz = vz / l;
        }
      }
    }
    return { d: bestD, seg: bestSeg, px: bestPx, pz: bestPz, tx: bestTx, tz: bestTz };
  };

  const zone = (x: number, z: number): [number, string] => {
    if (isWater(x, z)) return [40, 'Solara Bay'];
    const nr = nearestRoad(x, z);
    if (nr.seg && nr.d <= nr.seg.hw + 1.2) return [nr.seg.limit, nr.seg.name];
    if (hypot(x - ROUNDABOUT.x, z - ROUNDABOUT.z) <= ROUNDABOUT.r + 11) return [50, 'Grand Roundabout'];
    return [40, 'Off road'];
  };

  const crossroad = (x: number, z: number): RoadNode => {
    let best = nodes[0], bd = Infinity;
    for (const n of nodes) {
      const d = hypot(x - n.x, z - n.z);
      if (d < bd) { bd = d; best = n; }
    }
    return best;
  };

  const findNodePath = (startId: number, goalId: number): RoadNode[] => {
    if (startId === goalId) return [nodes[startId]];
    const n = nodes.length;
    const dArr = new Float64Array(n).fill(Infinity);
    const prev = new Int32Array(n).fill(-1);
    const vis = new Uint8Array(n);
    dArr[startId] = 0;
    for (let it = 0; it < n; it++) {
      let u = -1, bd = Infinity;
      for (let i = 0; i < n; i++) if (!vis[i] && dArr[i] < bd) { bd = dArr[i]; u = i; }
      if (u < 0 || u === goalId) break;
      vis[u] = 1;
      for (const ed of nodes[u].edges) {
        const alt = bd + ed.seg.len;
        if (alt < dArr[ed.to]) { dArr[ed.to] = alt; prev[ed.to] = u; }
      }
    }
    const out: RoadNode[] = [];
    for (let cur = goalId; cur >= 0; cur = prev[cur]) out.push(nodes[cur]);
    out.reverse();
    return out.length ? out : [nodes[goalId]];
  };

  const buildNodeRoute = (keys: string[], laneOff = 3.2): Vec2[] => {
    const out: Vec2[] = [];
    for (let i = 0; i < keys.length - 1; i++) {
      const A = nodeById[keys[i]];
      const B = nodeById[keys[i + 1]];
      if (!A || !B) continue;
      const link = A.edges.find((ed) => ed.to === B.id);
      if (!link) { out.push({ x: A.x, z: A.z }); continue; }
      const pts = link.seg.pts, cnt = pts.length;
      for (let s = 0; s < cnt - 1; s++) {
        const p = pts[link.dir > 0 ? s : cnt - 1 - s];
        const q = pts[link.dir > 0 ? s + 1 : cnt - 2 - s];
        const dx = q.x - p.x, dz = q.z - p.z, l = hypot(dx, dz) || 1;
        out.push({ x: p.x + (dz / l) * laneOff, z: p.z - (dx / l) * laneOff });
      }
    }
    const lastN = nodeById[keys[keys.length - 1]];
    if (lastN) out.push({ x: lastN.x, z: lastN.z });
    return out;
  };

  const buildings: Building[] = [];
  const spotClear = (x: number, z: number, w: number, l: number, pad = 2.5): boolean => {
    const r = hypot(w, l) * 0.5 + pad;
    if (x - w / 2 < WORLD_MIN_X + 25 || x + w / 2 > WORLD_MAX_X - 40) return false;
    if (z - l / 2 < WORLD_MIN_Z + 45 || z + l / 2 > WORLD_MAX_Z - 45) return false;
    for (const dx of [-w / 2 - pad, 0, w / 2 + pad]) {
      for (const dz of [-l / 2 - pad, 0, l / 2 + pad]) {
        if (isWater(x + dx, z + dz) || inLagoon(x + dx, z + dz)) return false;
      }
    }
    if (hypot(x - ROUNDABOUT.x, z - ROUNDABOUT.z) < ROUNDABOUT.r + r * 0.72 + 12) return false;
    for (const e of roadSegs) {
      const pts = e.pts;
      for (let s = 0; s < pts.length - 1; s++) {
        const ax = pts[s].x, az = pts[s].z, bx = pts[s + 1].x, bz = pts[s + 1].z;
        const vx = bx - ax, vz = bz - az, l2 = vx * vx + vz * vz || 1;
        const t = clamp(((x - ax) * vx + (z - az) * vz) / l2, 0, 1);
        if (hypot(x - (ax + vx * t), z - (az + vz * t)) < e.hw + r * 0.78 + pad) return false;
      }
    }
    for (const b of buildings) {
      if (abs(x - b.x) < (w + b.w) * 0.5 + 3.5 && abs(z - b.z) < (l + b.l) * 0.5 + 3.5) return false;
    }
    return true;
  };

  // Jail
  const jailPos: Vec2 = { x: -465, z: -155 };
  for (const [jx, jz] of [[-295, -185], [-465, -155], [-290, 20]]) {
    if (spotClear(jx, jz, 38, 30, 5)) {
      buildings.push({ x: jx, z: jz, w: 38, l: 30, h: 19, style: 6, tier: 'jail', district: 'old' });
      jailPos.x = jx; jailPos.z = jz; break;
    }
  }

  // 19 Dealerships
  const dealerSpots: Array<[string, number, number]> = [
    ['d2', 18, -32], ['e1', -40, 26], ['m2', -38, 28], ['o2', 26, -34],
    ['c2', -44, 0],  ['d3', -38, -28], ['w2', 40, 0],  ['e2', -36, -24],
    ['o1', 36, -26], ['c3', -44, 24],  ['m1', -38, -22], ['d1', 38, 22],
    ['c4', -42, -20],['o3', 38, 22],   ['e0', -36, 30], ['m3', -36, -24],
    ['w3', 38, 12],  ['d4', -38, 20],  ['e3', -42, -16],
  ];
  makes.forEach((m, i) => {
    const [nk, ox, oz] = dealerSpots[i % dealerSpots.length];
    const n = nodeById[nk];
    let placed = false;
    for (let rad = 32; rad <= 120 && !placed; rad += 14) {
      for (let ang = 0; ang < TAU && !placed; ang += PI / 6) {
        const bx = round(n.x + ox * 0.3 + cos(ang) * rad);
        const bz = round(n.z + oz * 0.3 + sin(ang) * rad);
        if (spotClear(bx, bz, 34, 26, 4)) {
          m.x = bx; m.z = bz;
          buildings.push({ x: bx, z: bz, w: 34, l: 26, h: 11, style: 5, dealerId: m.id, tier: 'showroom', district: 'marina' });
          placed = true;
        }
      }
    }
    if (!placed) { m.x = n.x + ox; m.z = n.z + oz; }
  });

  // Irregular District Buildings
  for (let tries = 0; tries < 2400; tries++) {
    const x = -600 + rand() * 1080;
    const z = -540 + rand() * 1040;
    if (isWater(x, z) || inLagoon(x, z)) continue;
    const d = districtAt(x, z);
    if (d === 'park' && rand() < 0.88) continue;
    let w: number, l: number, h: number, style: number, tier: BuildingTier;
    if (d === 'downtown') {
      const core = clamp(1 - hypot(x - 65, z - 10) / 280, 0, 1);
      w = 19 + rand() * 18; l = 19 + rand() * 18;
      h = 26 + rand() ** 1.3 * (44 + core * 48);
      style = floor(rand() * 5);
      tier = h > 68 ? 'spire' : h > 42 ? 'stepped' : 'podium';
    } else if (d === 'old') {
      w = 16 + rand() * 15; l = 16 + rand() * 14;
      h = 10 + rand() * 17;
      style = floor(rand() * 4);
      tier = rand() < 0.65 ? 'gable' : 'podium';
    } else if (d === 'marina') {
      w = 17 + rand() * 16; l = 15 + rand() * 14;
      h = 9 + rand() * 18;
      style = floor(rand() * 4);
      tier = rand() < 0.45 ? 'stepped' : 'podium';
    } else if (d === 'harbor') {
      w = 24 + rand() * 20; l = 18 + rand() * 16;
      h = 9 + rand() * 11;
      style = floor(rand() * 3);
      tier = 'warehouse';
    } else {
      w = 16 + rand() * 12; l = 14 + rand() * 10;
      h = 7 + rand() * 9;
      style = 2;
      tier = 'podium';
    }
    if (spotClear(x, z, w, l, d === 'old' ? 2.5 : 3.5)) {
      buildings.push({ x, z, w, l, h, style, tier, district: d, seed: rand() });
    }
  }

  // Palms & Lamps
  const palms: Palm[] = [];
  const lamps: Lamp[] = [];
  for (const e of roadSegs) {
    const spacing = e.kind === 'hwy' ? 28 : 34;
    const count = max(1, floor(e.len / spacing));
    for (let i = 1; i < count; i++) {
      const t = i / count, p = evalEdge(e, t), tg = evalEdgeTangent(e, t);
      const nx = tg.z, nz = -tg.x;
      for (const side of [-1, 1]) {
        if (rand() < 0.35) continue;
        const px = p.x + nx * side * (e.hw + 4.8);
        const pz = p.z + nz * side * (e.hw + 4.8);
        if (isWater(px, pz) || inLagoon(px, pz)) continue;
        if (nearestRoad(px, pz).d < e.hw + 2.8) continue;
        if (buildings.some((b) => abs(px - b.x) < b.w / 2 + 1.5 && abs(pz - b.z) < b.l / 2 + 1.5)) continue;
        palms.push({ x: px, z: pz, h: 6.5 + rand() * 4.5, seed: rand() * 10 });
      }
      if (i % 2 === 0 || e.kind === 'hwy') {
        const side = i % 2 ? 1 : -1;
        const lx = p.x + nx * side * (e.hw + 1.6);
        const lz = p.z + nz * side * (e.hw + 1.6);
        if (!isWater(lx, lz)) lamps.push({ x: lx, z: lz, nx: -nx * side, nz: -nz * side });
      }
    }
  }
  for (let i = 0; i < 120; i++) {
    const px = -430 + rand() * 520, pz = 200 + rand() * 290;
    if (isWater(px, pz) || inLagoon(px, pz) || nearestRoad(px, pz).d < 13) continue;
    if (buildings.some((b) => abs(px - b.x) < b.w / 2 + 2 && abs(pz - b.z) < b.l / 2 + 2)) continue;
    palms.push({ x: px, z: pz, h: 7 + rand() * 5.5, seed: rand() * 10 });
  }
  for (let z = -430; z <= 420; z += 24) {
    const bx = coastX(z) - 10 - rand() * 14;
    if (nearestRoad(bx, z).d > 14 && !buildings.some((b) => abs(bx - b.x) < b.w / 2 + 2 && abs(z - b.z) < b.l / 2 + 2))
      palms.push({ x: bx, z, h: 7.5 + rand() * 4.5, seed: rand() * 10 });
  }

  // Signals & Radars
  const signals: Signal[] = [];
  for (const n of nodes) if (n.edges.length >= 4 && !n.key.startsWith('r')) signals.push({ x: n.x, z: n.z, id: n.id });

  const radars: Radar[] = [];
  const radarEdges: Array<[string, string]> = [
    ['w1','w2'], ['w3','w4'], ['c0','c1'], ['c2','c3'], ['c4','c5'],
    ['d1','d2'], ['d3','d4'], ['m2','d2'], ['e2','e3'], ['o0','m0'],
    ['m4','m5'], ['rE','c3'], ['o1','m2'], ['d0','e0'],
  ];
  for (const [ak, bk] of radarEdges) {
    const e = roadSegs.find((r) => (nodes[r.a].key === ak && nodes[r.b].key === bk) || (nodes[r.b].key === ak && nodes[r.a].key === bk));
    if (!e) continue;
    const p = evalEdge(e, 0.5), tg = evalEdgeTangent(e, 0.5);
    radars.push({ x: p.x, z: p.z, tx: tg.x, tz: tg.z, hw: e.hw, limit: e.limit, last: -10 });
  }

  // Beach balls (unique spots)
  const balls: Ball[] = [];
  const used = new Set<string>();
  for (let tries = 0; balls.length < 44 && tries < 1000; tries++) {
    const bx = -520 + rand() * 880, bz = -440 + rand() * 860;
    if (isWater(bx, bz) || inLagoon(bx, bz) || nearestRoad(bx, bz).d < 12) continue;
    if (buildings.some((b) => abs(bx - b.x) < b.w / 2 + 2 && abs(bz - b.z) < b.l / 2 + 2)) continue;
    const key = `${round(bx / 12)},${round(bz / 12)}`;
    if (used.has(key)) continue;
    used.add(key);
    balls.push({ x: bx, z: bz, phase: rand() * 6, boost: 0, vx: 0, vz: 0 });
  }

  // Pedestrians
  const people: Person[] = [];
  for (let i = 0; i < 140; i++) {
    const seg = roadSegs[i % roadSegs.length];
    const t = 0.18 + rand() * 0.64, p = evalEdge(seg, t), tg = evalEdgeTangent(seg, t);
    const nx = tg.z, nz = -tg.x, side = i % 2 ? 1 : -1;
    const sx = p.x + nx * side * (seg.hw + 1.8);
    const sz = p.z + nz * side * (seg.hw + 1.8);
    if (isWater(sx, sz)) continue;
    people.push({
      x: sx, z: sz, sx, sz, tx: tg.x, tz: tg.z, phase: rand() * TAU,
      clothes: ['#ff5e62', '#26d6b8', '#ffe966', '#9d6dff', '#ffa83d', '#3fb3ff'][i % 6],
      skin: ['#e8a678', '#b06d52', '#ffd5b0', '#824f47'][i % 4],
      out: 0, knock: 0, kvx: 0, kvz: 0, ky: 0, kvy: 0,
    });
  }

  // Loops
  const trafficLoops = [
    ['w0','w1','w2','w3','w4','w5','o5','m5','d5','c6','c5','c4','c3','c2','c1','c0','e0','d0','m0','o0','w0'],
    ['c0','c1','c2','c3','c4','c5','c6','d5','m5','o5','w5','w4','w3','w2','w1','w0','o0','m0','d0','e0','c0'],
    ['d0','d1','d2','d3','d4','d5','e3','e2','rN','rE','rS','e1','d1','d0'],
    ['o0','o1','o2','o3','o4','o5','m5','m4','m3','m2','m1','m0','o0'],
    ['w1','o1','m2','d2','rW','rN','e2','c4','c3','rE','rS','e1','d1','m1','o1','w1'],
    ['d2','rW','rS','rE','rN','d2'],
    ['c1','c2','c3','rE','rS','e1','c1'],
    ['o2','m2','m3','o3','o2'],
    ['d3','e2','e3','d4','d3'],
    ['w2','o2','o3','w3','w2'],
  ];
  const rivalLoops = [
    ['d0','d1','d2','d3','d4','d5','c6','c5','c4','c3','c2','c1','c0','e0','d0'],
    ['o1','m1','d1','e1','rS','rW','d2','m2','o2','o1'],
    ['w0','w1','w2','w3','w4','w5','o5','m5','d5','c6','e3','e2','rN','rW','d2','m2','o1','w0'],
    ['c0','c1','c2','c3','c4','c5','c6','d5','m5','o5','w5','w4','w3','w2','w1','w0','o0','m0','d0','e0','c0'],
  ];
  const mobLoops = [
    ['o0','o1','m1','m0','o0'], ['m0','m1','d1','d0','m0'], ['d0','d1','e1','e0','d0'], ['o1','o2','m2','m1','o1'],
    ['m1','m2','d2','d1','m1'], ['d1','d2','rW','rS','e1','d1'], ['o2','o3','m3','m2','o2'], ['m2','m3','m4','d4','d3','d2','m2'],
    ['d3','e2','c4','c3','rE','rN','d3'], ['e1','c1','c2','c3','rE','rS','e1'], ['o3','o4','m4','m3','o3'], ['d4','e3','c5','c6','d5','d4'],
  ];

  // Events
  const evDefs: Array<[string, string, number, number, string[]]> = [
    ['Diagonal Dash', 'Blast down Solara Diagonal through the Roundabout', 140, 36, ['w0','o1','m2','d2','rW','rN','e2']],
    ['Corniche Run', 'High-speed sweep along the curved ocean highway', 230, 44, ['c0','c1','c2','c3','c4','c5','c6']],
    ['Solara Grand Prix', 'Full coastal loop around the city & bay', 460, 115, ['d0','e0','c0','c2','c4','c6','d5','m5','o5','w5','w3','w1','w0','o0','d0']],
    ['Old Town Sprint', 'Tight turns from Harbor Gate into Downtown', 175, 32, ['o0','o1','m2','d2','d3','e2']],
  ];
  const events: RaceEvent[] = evDefs.map(([name, desc, pay, time, ks]) => {
    const ns = ks.map((k) => nodeById[k]);
    return {
      name, desc, pay, time,
      start: [ns[0].x, ns[0].z, atan2(ns[1].x - ns[0].x, ns[1].z - ns[0].z)],
      points: ns.slice(1).map((n) => [n.x, n.z]),
    };
  });

  // Taxi trips
  const tripDefs: Array<[string, string, string, string, string[], string, string, number]> = [
    ['Maya','d0','d1','d5',['d2','d3','d4'],'Solara Ave','Skyline North',175],
    ['Leo','c0','c1','c5',['c2','c3','c4'],'Lighthouse Cove','Marina North',245],
    ['Amal','o0','o1','e2',['m2','d2','rW','rN'],'Mercado','Arcade Plaza',270],
    ['Noor','w0','w1','c4',['o1','m2','d2','rW','rE','c3'],'Harbor Gate','Boardwalk',380],
    ['Max','o2','o3','d5',['o4','m4','d4'],'Old Town','North Cove',320],
    ['Ana','c2','c3','w3',['rE','rW','d2','m2','o2','w2'],'Ocean Pier','Industrial Row',410],
    ['Kai','m0','m1','m5',['m2','m3','m4'],'Bell Tower','Bayfront Park',235],
    ['Sana','c6','e3','w0',['e2','rN','rW','d2','m2','o1'],'Point Vista','Harbor Causeway',540],
  ];
  const trips: Trip[] = tripDefs.map(([person, st, pk, ds, via, from, to, pay]) => {
    const s = nodeById[st], p = nodeById[pk], d = nodeById[ds];
    return {
      person, start: [s.x, s.z, atan2(p.x - s.x, p.z - s.z)],
      pickup: [p.x, p.z], dest: [d.x, d.z], via: via.map((k) => [nodeById[k].x, nodeById[k].z]),
      from, to, pay,
    };
  });

  // Crew Contracts
  const aliases = ['Silk','Ruby','Ghost','Ace','Shade','Hex','Crow','Jinx','Bolt','Knox','Rook','Diesel'];
  const gangs = ['Velvet Club','Night Owls','Iron Coast'];
  const titles = ['Velvet Run','After Hours','No Scratches','Silk Road','Blue Streak','Night Freight','Fragile Cargo','Shadow Play','Breakwater','Port Express','Chrome Finish','Last Look'];
  const contractNodeSets = [
    [['o0','o1','m2','d2','rW','rN','e2','c4','c5'],['w1','o1','m1','d1','e1','c1'],['d0','d1','d2','d3','d4','d5'],['d1','d2']],
    [['w0','w1','w2','w3','o3','m3','d3'],['o2','m2','d2','rW','rN','e2','c4'],['c0','c1','c2','c3','c4','c5','c6'],['d2','d3']],
    [['c6','e3','e2','rN','rW','d2','m2','o1'],['w2','w3','w4','o4','m4','d4','e3','c5'],['e0','d0','m0','o0','w0','w1','w2'],['m2','d2']],
  ];
  const contracts: Contract[] = aliases.map((name, i) => {
    const group = floor(i / 4), k = i % 4;
    const keys = contractNodeSets[group][k];
    const ns = keys.map((ky) => nodeById[ky]);
    const s0 = ns[0], s1 = ns[1] || ns[0];
    return {
      i, k, task: ['Sprint','Courier','Clean run','Tail'][k], name, gang: gangs[group],
      pay: [280, 360, 460, 620][k] + group * 120, title: titles[i],
      time: [82, 102, 118, 75][k] - group * 5,
      start: [s0.x, s0.z, atan2(s1.x - s0.x, s1.z - s0.z)],
      route: k === 3 ? [] : ns.slice(1).map((n) => [n.x, n.z]),
      info: [
        'Beat the clock through the gold gates.',
        'Collect the parcel at the first gate and stop at the last gate for 1s.',
        'Finish the route with less than 15% damage.',
        `Follow ${name} within 48 m for 15 seconds total. Keep at least 8 m away.`,
      ][k],
    };
  });

  return {
    nodes, nodeById, roadSegs, buildings, palms, lamps, signals, radars, balls, people,
    jailPos, lighthousePos: { x: coastX(-340) + 12, z: -340 },
    events, trips, contracts, trafficLoops, rivalLoops, mobLoops,
    nearestRoad, zone, crossroad, findNodePath, buildNodeRoute, evalEdge, evalEdgeTangent,
  };
}
