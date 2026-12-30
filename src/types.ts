export type SkyIndex = 0 | 1 | 2 | 3 | 4 | 5;
export type ComicQuality = 'ultra' | 'high' | 'balanced';
export type CarShape = 'sport' | 'sedan' | 'hatch' | 'suv' | 'pickup' | 'wagon' | 'van' | 'ev' | 'offroad' | 'muscle' | 'classic' | 'exotic' | 'open' | 'bus' | 'box';
export type District = 'downtown' | 'old' | 'marina' | 'harbor' | 'park';
export type BuildingTier = 'spire' | 'stepped' | 'podium' | 'gable' | 'warehouse' | 'showroom' | 'jail';

export interface CarSpec {
  i: number;
  id: string;
  name: string;
  make: number;
  type: string;
  group: string;
  shape: CarShape;
  price: number;
  color: string;
  top: number;   // km/h
  acc: number;   // m/s^2
  w: number;
  l: number;
  h: number;
  turn: number;
  wheelRadius: number;
  unit: number;  // police tier 0..5
  taxi: boolean;
}

export interface DealerMake {
  id: number;
  name: string;
  x: number;
  z: number;
  tint: string;
  major: boolean;
  stock: CarSpec[];
}

export interface RoadNode {
  id: number;
  key: string;
  x: number;
  z: number;
  district: District;
  edges: Array<{ to: number; seg: RoadSeg; dir: 1 | -1 }>;
}

export interface Vec2 { x: number; z: number }

export interface RoadSeg {
  id: number;
  a: number;
  b: number;
  x0: number; z0: number;
  x1: number; z1: number;
  cx: number; cz: number;
  hw: number;
  limit: number;
  name: string;
  kind: 'hwy' | 'ave' | 'st' | 'diag' | 'round';
  len: number;
  pts: Vec2[];
}

export interface Building {
  x: number; z: number;
  w: number; l: number; h: number;
  style: number;
  tier: BuildingTier;
  district: District;
  dealerId?: number;
  seed?: number;
}

export interface Palm { x: number; z: number; h: number; seed: number }
export interface Lamp { x: number; z: number; nx: number; nz: number }
export interface Signal { x: number; z: number; id: number }
export interface Radar { x: number; z: number; tx: number; tz: number; hw: number; limit: number; last: number }
export interface Ball { x: number; z: number; phase: number; boost: number; vx: number; vz: number }
export interface Person { x: number; z: number; sx: number; sz: number; tx: number; tz: number; phase: number; clothes: string; skin: string; out: number; knock: number; kvx: number; kvz: number; ky: number; kvy: number }

export interface VehicleEntity {
  x: number; z: number;
  a: number;
  v: number;
  steer: number;
  spin: number;
  index: number;
  col: string;
  brake?: boolean;
  plate?: string;
  // AI fields
  path?: Vec2[];
  n?: number;
  target?: number;
  pace?: number;
  outer?: boolean;
  stuck?: number;
  // Police fields
  id?: number;
  cop?: boolean;
  tier?: number;
  active?: boolean;
  sees?: boolean;
  state?: 'patrol' | 'chase' | 'intercept' | 'search';
  route?: Vec2[];
  goal?: Vec2 | null;
  next?: RoadNode | null;
  planAt?: number;
  slot?: number;
  // Rival / mob
  name?: string;
  racer?: boolean;
  gang?: number;
  held?: number;
}

export interface PlayerState {
  x: number; z: number;
  a: number;
  v: number;
  vx: number; vz: number;
  steer: number;
  slip: boolean;
  spin: number;
  sport: boolean;
  brake: boolean;
  damage: number;
}

export interface RaceEvent {
  name: string;
  desc: string;
  pay: number;
  time: number;
  start: [number, number, number];
  points: Array<[number, number]>;
}

export interface Trip {
  person: string;
  start: [number, number, number];
  pickup: [number, number];
  dest: [number, number];
  via: Array<[number, number]>;
  from: string;
  to: string;
  pay: number;
}

export interface Contract {
  i: number;
  k: number;
  task: string;
  name: string;
  gang: string;
  pay: number;
  title: string;
  info: string;
  time: number;
  start: [number, number, number];
  route: Array<[number, number]>;
}

export interface ActiveJob {
  type: 'taxi' | 'patrol' | 'contract';
  title?: string;
  pay: number;
  stage?: 'pickup' | 'drop';
  person?: string;
  from?: string;
  to?: string;
  route: Array<[number, number]>;
  via?: Array<[number, number]>;
  dest?: [number, number];
  hold: number;
  focus?: VehicleEntity;
  mark?: VehicleEntity | null;
  started: boolean;
  time?: number;
  k?: number;
  i?: number;
  gang?: string;
  name?: string;
}

export interface ActiveRun {
  i: number;
  n: number;
  t: number;
  moving: boolean;
  duel?: boolean;
  result?: string;
  pay?: number;
  opponent?: string;
  record?: boolean;
}

export interface ComicPopup {
  x: number; y: number; z: number;
  text: string;
  color: string;
  life: number;
  max: number;
  rot: number;
}

export interface Particle {
  kind: 'puff' | 'spark';
  x: number; y: number; z: number;
  vx: number; vy: number; vz: number;
  r: number;
  life: number;
  max: number;
  color: string;
}

export interface TuneState { eng?: number; brk?: number; han?: number }

export interface SaveData {
  cash: number;
  fines: number;
  coins: number;
  trips: number;
  catches: number;
  wins: number;
  arrests: number;
  peak: number;
  sky: SkyIndex;
  season: number;
  carId: string;
  owned: string[];
  favorites: string[];
  tunes: Record<string, TuneState>;
  paintById: Record<string, string>;
  contracts: Record<number, boolean>;
  best: Record<string, number>;
  quality: ComicQuality;
  chaos: boolean;
  outlines: boolean;
  halftone: boolean;
  autoWeather: boolean;
  muted: boolean;
  touch: boolean;
  sliderSteer: boolean;
  autoGas: boolean;
  vol: { master: number; engine: number; sfx: number };
}
