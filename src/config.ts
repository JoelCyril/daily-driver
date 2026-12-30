import type { SkyIndex } from './types';

export const CFG = {
  patrolPay: 350,
  cleanDist: 400,
  cleanPay: 25,
  radarCleanPay: 15,
  radarFineBase: 50,
  radarFinePerKm: 5,
  repairMaxCost: 150,
  testDriveSecs: 30,
  tunePrices: [120, 240, 420] as const,
};

export const PAINTS = [
  '#f32e25', '#ff7b1e', '#ffcb2c', '#18d49c',
  '#2693ff', '#9c5cff', '#faf2e6', '#28263d',
] as const;

export const WEATHER_NAMES = [
  'Golden dusk', 'Clear day', 'Overcast rain', 'Night storm', 'Desert haze', 'Midnight',
] as const;

export const SEASON_NAMES = ['Summer', 'Autumn', 'Winter', 'Spring'] as const;

export const GANG_NAMES = ['Velvet Club', 'Night Owls', 'Iron Coast'] as const;
export const CREW_COLORS = ['#ff3b84', '#6088ff', '#ff8c3a'] as const;

export interface SkyPalette {
  zenith: string;
  mid: string;
  horizon: string;
  sun: string;
  sunStripe: boolean;
  cloudLit: string;
  cloudShadow: string;
  sunLight: string;
  sunIntensity: number;
  hemiSky: string;
  hemiGround: string;
  hemiIntensity: number;
  fog: string;
  fogNear: number;
  fogFar: number;
  asphalt: string;
  sidewalk: string;
  grass: string;
  waterShallow: string;
  waterDeep: string;
  ink: string;
  night: boolean;
  rain: boolean;
  sunPos: [number, number, number]; // Three.js coords (+X east, +Y up, -Z north)
}

export const SKY_PALETTES: Record<SkyIndex, SkyPalette> = {
  0: {
    zenith: '#2c1f63', mid: '#c63d7f', horizon: '#ff8a45', sun: '#ffe888', sunStripe: true,
    cloudLit: '#ffd4a3', cloudShadow: '#6b336b',
    sunLight: '#ffcf8f', sunIntensity: 2.15, hemiSky: '#cf6ea8', hemiGround: '#2f1f42', hemiIntensity: 1.05,
    fog: '#df6c6f', fogNear: 120, fogFar: 590,
    asphalt: '#463d66', sidewalk: '#a87d99', grass: '#3e7a5f',
    waterShallow: '#39c2d4', waterDeep: '#203b7a', ink: '#140c24',
    night: false, rain: false, sunPos: [140, 52, -260],
  },
  1: {
    zenith: '#1872e8', mid: '#4eb3ff', horizon: '#c8f0ff', sun: '#fff8c4', sunStripe: false,
    cloudLit: '#ffffff', cloudShadow: '#7ba7e0',
    sunLight: '#fff6da', sunIntensity: 2.25, hemiSky: '#9ed2ff', hemiGround: '#4e5d52', hemiIntensity: 1.15,
    fog: '#a5dbff', fogNear: 160, fogFar: 700,
    asphalt: '#4e526b', sidewalk: '#c2b6bb', grass: '#47b05f',
    waterShallow: '#2ad6dc', waterDeep: '#105ca6', ink: '#171a2b',
    night: false, rain: false, sunPos: [120, 210, -180],
  },
  2: {
    zenith: '#33425f', mid: '#637896', horizon: '#aab9c9', sun: '#d4e2f0', sunStripe: false,
    cloudLit: '#cedae8', cloudShadow: '#46546e',
    sunLight: '#d0def0', sunIntensity: 1.25, hemiSky: '#8fa4bf', hemiGround: '#2b3344', hemiIntensity: 1.05,
    fog: '#8fa2b8', fogNear: 80, fogFar: 430,
    asphalt: '#394359', sidewalk: '#758296', grass: '#336658',
    waterShallow: '#2a7f96', waterDeep: '#162d47', ink: '#101421',
    night: false, rain: true, sunPos: [80, 140, -160],
  },
  3: {
    zenith: '#0a0b24', mid: '#261f5e', horizon: '#5a368a', sun: '#b5ceff', sunStripe: false,
    cloudLit: '#5b569e', cloudShadow: '#16133a',
    sunLight: '#9cbaff', sunIntensity: 1.05, hemiSky: '#4e539c', hemiGround: '#15142e', hemiIntensity: 0.92,
    fog: '#292154', fogNear: 75, fogFar: 380,
    asphalt: '#2d2d4f', sidewalk: '#4c4770', grass: '#23454a',
    waterShallow: '#1b6d8c', waterDeep: '#0c1636', ink: '#060512',
    night: true, rain: true, sunPos: [110, 130, -210],
  },
  4: {
    zenith: '#6d4468', mid: '#d17854', horizon: '#ffd085', sun: '#fff1b5', sunStripe: true,
    cloudLit: '#ffe2ad', cloudShadow: '#8c4c52',
    sunLight: '#ffd994', sunIntensity: 2.05, hemiSky: '#e8a27c', hemiGround: '#4a3234', hemiIntensity: 1.05,
    fog: '#e5a36e', fogNear: 90, fogFar: 460,
    asphalt: '#544559', sidewalk: '#bd9280', grass: '#78874b',
    waterShallow: '#42adab', waterDeep: '#284c66', ink: '#1f121e',
    night: false, rain: false, sunPos: [-160, 80, -220],
  },
  5: {
    zenith: '#07081c', mid: '#1f1a54', horizon: '#94358c', sun: '#f5e8ff', sunStripe: false,
    cloudLit: '#7049a6', cloudShadow: '#130e36',
    sunLight: '#a9bfff', sunIntensity: 1.15, hemiSky: '#5844a6', hemiGround: '#161233', hemiIntensity: 0.95,
    fog: '#2c1c4d', fogNear: 95, fogFar: 480,
    asphalt: '#2b254a', sidewalk: '#4c3e6b', grass: '#24474e',
    waterShallow: '#2178a8', waterDeep: '#0b1438', ink: '#050412',
    night: true, rain: false, sunPos: [100, 150, -220],
  },
};

export const TOWER_PALETTES = ['#4e5999', '#795ca6', '#3d82a3', '#a65c8c', '#5b6bc0'];
export const OLD_PALETTES = ['#eb8d73', '#f2be8f', '#d97b93', '#f5a57a'];
export const HARBOR_PALETTES = ['#526073', '#6b5a55', '#426e75'];
