import type { CarSpec, ComicQuality, SaveData, SkyIndex } from './types';

const SAVE_KEY = 'dd_solara_ts_v1';
const LEGACY_KEY = 'dd_solara';

export function defaultSave(): SaveData {
  return {
    cash: 0,
    fines: 0,
    coins: 0,
    trips: 0,
    catches: 0,
    wins: 0,
    arrests: 0,
    peak: 0,
    sky: 0,
    season: 0,
    carId: 'gt',
    owned: [],
    favorites: [],
    tunes: {},
    paintById: {},
    contracts: {},
    best: {},
    quality: 'high',
    chaos: false,
    outlines: true,
    halftone: true,
    autoWeather: false,
    muted: false,
    touch: false,
    sliderSteer: false,
    autoGas: false,
    vol: { master: 0.85, engine: 0.72, sfx: 0.85 },
  };
}

export function loadSave(cars: CarSpec[]): SaveData {
  const s = defaultSave();
  try {
    const rawStr = localStorage.getItem(SAVE_KEY) || localStorage.getItem(LEGACY_KEY);
    if (!rawStr) return s;
    const raw = JSON.parse(rawStr);
    if (!raw || typeof raw !== 'object') return s;
    const num = (v: unknown, d = 0, lo = 0, hi = 1e9) =>
      typeof v === 'number' && Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : d;

    s.cash = Math.round(num(raw.cash));
    s.fines = Math.round(num(raw.fines));
    s.coins = Math.round(num(raw.coins));
    s.trips = Math.round(num(raw.trips));
    s.catches = Math.round(num(raw.catches));
    s.wins = Math.round(num(raw.wins));
    s.arrests = Math.round(num(raw.arrests));
    s.peak = Math.round(num(raw.peak, 0, 0, 999));
    s.sky = Math.round(num(raw.sky, 0, 0, 5)) as SkyIndex;
    s.season = Math.round(num(raw.season, 0, 0, 3));
    s.chaos = !!raw.chaos;
    s.outlines = raw.outlines !== false;
    s.halftone = raw.halftone !== false;
    s.autoWeather = !!raw.autoWeather;
    s.muted = !!raw.muted;
    s.touch = !!raw.touch;
    s.sliderSteer = !!raw.sliderSteer;
    s.autoGas = !!raw.autoGas;
    if (['ultra', 'high', 'balanced'].includes(raw.quality)) s.quality = raw.quality as ComicQuality;
    if (Array.isArray(raw.owned)) s.owned = raw.owned.filter((x: unknown): x is string => typeof x === 'string');
    if (Array.isArray(raw.favorites)) s.favorites = raw.favorites.filter((x: unknown): x is string => typeof x === 'string');
    if (raw.tunes && typeof raw.tunes === 'object') s.tunes = raw.tunes;
    if (raw.paintById && typeof raw.paintById === 'object') s.paintById = raw.paintById;
    if (raw.contracts && typeof raw.contracts === 'object') s.contracts = raw.contracts;
    if (raw.best && typeof raw.best === 'object') s.best = raw.best;
    if (raw.vol && typeof raw.vol === 'object') {
      s.vol.master = num(raw.vol.master, 0.85, 0, 1);
      s.vol.engine = num(raw.vol.engine, 0.72, 0, 1);
      s.vol.sfx = num(raw.vol.sfx, 0.85, 0, 1);
    }
    const found = typeof raw.carId === 'string' ? cars.find((c) => c.id === raw.carId) : undefined;
    if (found && (!found.price || s.owned.includes(found.id))) s.carId = found.id;
  } catch {
    // ignore corrupt storage
  }
  return s;
}

export function persistSave(s: SaveData): void {
  try {
    localStorage.setItem(SAVE_KEY, JSON.stringify(s));
  } catch {
    // ignore quota errors
  }
}
