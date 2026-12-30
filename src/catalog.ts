import type { CarShape, CarSpec, DealerMake, SaveData } from './types';

const { sin, floor, round, min, max } = Math;
const mod = (v: number, n: number) => ((v % n) + n) % n;
const clamp = (v: number, l: number, h: number) => max(l, min(h, v));

function spectrum(h: number, s: number, l: number): string {
  const a = s * min(l, 1 - l);
  return (
    '#' +
    [0, 8, 4]
      .map((n) => {
        const k = mod(n + h / 30, 12);
        return round(255 * (l - a * max(-1, min(k - 3, 9 - k, 1))))
          .toString(16)
          .padStart(2, '0');
      })
      .join('')
  );
}

const makeDefs: Array<[string, string, boolean]> = [
  ['Solara', '#ff9945', true], ['Kaido', '#38e8ff', true], ['Meridian', '#e588ff', true],
  ['Orion', '#62ffad', true], ['Veloce', '#ff4747', true], ['Nord', '#78b6ff', true], ['Atlas', '#ffe159', true],
  ['Corsa', '#ff756b', false], ['Rivet', '#59ffc7', false], ['Mako', '#24a5ff', false], ['Eon', '#52e6ef', false],
  ['Strata', '#ffd966', false], ['Kestrel', '#a094ff', false], ['Caldera', '#ff6b91', false],
  ['Kumo', '#64a5ff', false], ['Zenith', '#5fffe8', false], ['Comet', '#ffe040', false],
  ['Brava', '#f066ff', false], ['Marlin', '#47ffa4', false],
];

const chassis: Array<[string, CarShape, string, number, number, number, number]> = [
  ['Luna', 'hatch', 'Micro hatch', 1.77, 3.68, 1.53, 154],
  ['Mirage', 'sport', 'GT coupe', 2.08, 4.56, 1.32, 235],
  ['Terra', 'offroad', 'Trail 4×4', 2.13, 4.51, 2.1, 176],
  ['Linea', 'sedan', 'Fastback', 2.06, 4.91, 1.46, 211],
  ['Rocket', 'muscle', 'V8 muscle', 2.16, 5.01, 1.37, 246],
  ['Drift', 'open', 'Roadster', 1.93, 4.19, 1.23, 225],
  ['Dune', 'pickup', 'Sport pickup', 2.24, 5.54, 1.93, 184],
  ['Tonic', 'ev', 'Electric SUV', 2.08, 4.63, 1.62, 225],
  ['Cove', 'wagon', 'Sport wagon', 2.05, 4.96, 1.54, 207],
  ['Crown', 'classic', 'Vintage saloon', 2.08, 5.2, 1.57, 178],
  ['Raze', 'exotic', 'Supercar', 2.2, 4.68, 1.13, 305],
  ['Peak', 'suv', 'Full-size SUV', 2.24, 5.13, 1.93, 194],
  ['Zip', 'van', 'Panel van', 2.17, 5.34, 2.29, 149],
  ['Pulse', 'hatch', 'Hot hatch', 1.93, 4.14, 1.45, 201],
  ['Arrow', 'sport', 'Track special', 2.18, 4.73, 1.22, 269],
  ['Haven', 'bus', 'Tour bus', 2.48, 7.14, 2.72, 138],
  ['Longtail', 'sedan', 'Limousine', 2.17, 6.29, 1.56, 191],
  ['Scout', 'box', 'Delivery truck', 2.42, 6.18, 2.74, 143],
  ['Oasis', 'open', 'Open cruiser', 2.13, 5.07, 1.37, 194],
  ['Sierra', 'pickup', 'Crew cab', 2.33, 5.97, 2.08, 165],
];

const heroDefs: Array<[string, string, string, number, string, number, number, number, number, number, number, CarShape, number]> = [
  ['gt', 'Apex GT', 'Street coupe', 0, '#f32e25', 193, 7.6, 2.07, 4.58, 1.36, 2.04, 'sport', 0],
  ['sedan', 'Compact Sedan', 'FWD daily', 0, '#c5d2df', 166, 5.9, 2.0, 4.6, 1.52, 1.95, 'sedan', 2],
  ['hatch', 'City Hatch', 'Agile compact', 0, '#3970ed', 159, 6.6, 1.94, 4.05, 1.57, 2.35, 'hatch', 1],
  ['suv', 'Family SUV', 'AWD crossover', 0, '#faf5e8', 155, 5.5, 2.2, 4.82, 1.84, 1.85, 'suv', 5],
  ['pickup', 'Utility Pickup', '4×4 truck', 0, '#e39642', 152, 5.4, 2.22, 5.35, 1.92, 1.79, 'pickup', 6],
  ['taxi', 'Metro Taxi', 'City cruiser', 0, '#ffbd16', 173, 6.2, 2.04, 4.7, 1.53, 2.09, 'sedan', 0],
  ['wagon', 'Touring Wagon', 'Estate AWD', 45, '#16aa8a', 180, 7.2, 2.04, 4.89, 1.56, 2.07, 'wagon', 5],
  ['van', 'Cargo Van', 'Utility van', 65, '#bde8ff', 148, 5.3, 2.2, 5.26, 2.18, 1.74, 'van', 6],
  ['coupe', 'Everyday Coupe', 'RWD sport', 110, '#e8298c', 210, 8.8, 2.06, 4.5, 1.32, 2.24, 'sport', 4],
  ['ev', 'Volt Crossover', 'Electric AWD', 150, '#00c4ff', 216, 10.4, 2.14, 4.76, 1.72, 2.2, 'ev', 3],
  ['exec', 'Executive Sedan', 'V6 touring', 210, '#393654', 234, 9.3, 2.13, 5.1, 1.49, 2.14, 'sedan', 2],
  ['rally', 'Kite RS', 'Turbo hatch', 85, '#276bed', 202, 8.5, 1.91, 3.96, 1.46, 2.48, 'hatch', 1],
  ['roadster', 'Mistral S', 'Open roadster', 130, '#ffc740', 218, 8.7, 1.94, 4.17, 1.2, 2.42, 'open', 4],
  ['classic', 'Monarch 68', 'Classic sedan', 90, '#639ba4', 168, 5.6, 2.09, 5.01, 1.54, 1.8, 'classic', 2],
  ['muscle', 'Vandal V8', 'Muscle car', 250, '#ef662a', 246, 10.0, 2.18, 4.99, 1.37, 1.96, 'muscle', 0],
  ['drift', 'Apex GT-R', 'Drift coupe', 340, '#b05dfa', 262, 11.3, 2.14, 4.52, 1.31, 2.38, 'sport', 1],
  ['exotic', 'Vela X', 'Supercar', 890, '#24dfbe', 311, 13.7, 2.23, 4.69, 1.12, 2.17, 'exotic', 4],
  ['lux', 'Summit XL', 'Luxury SUV', 285, '#33415c', 219, 8.9, 2.29, 5.43, 2.01, 1.79, 'suv', 3],
  ['trail', 'Ridge 4×4', 'Off-road SUV', 165, '#69964c', 179, 7.4, 2.14, 4.35, 2.07, 1.97, 'offroad', 6],
  ['crew', 'Atlas Crew', 'Double cab', 195, '#b64832', 184, 7.9, 2.35, 5.94, 2.04, 1.71, 'pickup', 6],
  ['shuttle', 'Bay Shuttle', 'Minibus', 160, '#6eb8d3', 143, 5.2, 2.29, 6.12, 2.46, 1.56, 'bus', 2],
  ['box', 'Cargo Max', 'Box truck', 175, '#ec9857', 139, 4.8, 2.43, 6.25, 2.76, 1.51, 'box', 6],
  ['etaxi', 'Volt Cab', 'Electric taxi', 220, '#f7c92f', 206, 9.8, 2.17, 4.88, 1.73, 2.14, 'ev', 3],
  ['fast', 'Ion GT', 'Electric fastback', 440, '#387eff', 269, 12.6, 2.13, 4.91, 1.42, 2.22, 'sport', 3],
  ['coach', 'CityLink', 'City bus', 325, '#fa6745', 128, 4.4, 2.5, 7.3, 2.78, 1.39, 'bus', 2],
  ['unit1', 'Metro Patrol', 'Police sedan', 0, '#eff5ff', 224, 9.3, 2.11, 4.85, 1.54, 2.1, 'sedan', 0],
  ['unit2', 'Ranger K9', 'Police SUV', 350, '#253655', 235, 10.3, 2.27, 5.17, 1.99, 1.9, 'suv', 3],
  ['unit3', 'V8 Pursuit', 'Police muscle', 650, '#243659', 256, 11.6, 2.18, 4.96, 1.36, 2.04, 'muscle', 4],
  ['unit4', 'Volt Response', 'Police EV', 950, '#dfebff', 283, 13.2, 2.16, 4.85, 1.43, 2.24, 'sport', 3],
  ['unit5', 'Vela Interceptor', 'Police supercar', 1450, '#1e2747', 324, 14.8, 2.22, 4.74, 1.19, 2.31, 'exotic', 4],
];

function groupFor(shape: CarShape, unit: number, taxi: boolean): string {
  if (unit) return 'Police';
  if (taxi) return 'Taxi';
  if (['pickup', 'bus', 'box', 'van'].includes(shape)) return 'Utility';
  if (['suv', 'offroad', 'ev'].includes(shape)) return 'SUVs';
  if (['sport', 'open', 'exotic', 'muscle'].includes(shape)) return 'Sport';
  return 'City';
}

export function buildCatalog(): { cars: CarSpec[]; makes: DealerMake[] } {
  const makes: DealerMake[] = makeDefs.map(([name, tint, major], id) => ({
    id, name, tint, major, x: 0, z: 0, stock: [],
  }));

  const cars: CarSpec[] = heroDefs.map(([id, name, type, price, color, top, acc, w, l, h, turn, shape, make], i) => {
    const unit = id.startsWith('unit') ? Number(id.slice(-1)) : 0;
    const taxi = id === 'taxi' || id === 'etaxi';
    const tall = ['van', 'suv', 'hatch', 'wagon', 'ev', 'offroad', 'bus', 'box', 'pickup'].includes(shape);
    return {
      i, id, name, make, type, group: groupFor(shape, unit, taxi), shape, price, color,
      top, acc, w, l, h, turn, wheelRadius: 0.36 + (tall ? 0.065 : 0), unit, taxi,
    };
  });

  // Procedural 920 dealership vehicles scaled cleanly above hero models.
  let serial = 0;
  for (const brand of makes) {
    const id = brand.id;
    const count = brand.major ? 80 : 30;
    for (let n = 0; n < count; n++) {
      const trim = n % (brand.major ? 4 : 2);
      const body = mod(floor(n / (brand.major ? 4 : 2)) + (brand.major ? 0 : id * 7), 20);
      const [family, shape, type, w, l, h, base] = chassis[body];
      const i = cars.length;
      const hash = (j: number) => mod(sin((i * 37 + j * 967 + 1) * 31.117) * 52143, 1);
      const top = round(base * (0.93 + trim * 0.055 + hash(4) * 0.087));
      const short = body === 0 || body === 13;
      const name = `${family} ${['LX', 'RS', 'GT', 'XR'][trim]} ${String(id + 1).padStart(2, '0')}`;
      const rawSpeed = top / 100;
      const price = round(max(65, 110 + (top - 130) * 5.2 + trim * 130 + (base > 265 ? 480 : 0) + rawSpeed ** 3 * 16 + hash(8) * 95));
      const tall = ['van', 'suv', 'hatch', 'wagon', 'ev', 'offroad', 'bus', 'box', 'pickup'].includes(shape);
      cars.push({
        i, id: `neon${serial++}`, name, make: id, type, group: groupFor(shape, 0, false), shape,
        price, color: spectrum(mod(i * 137.508, 360), 0.65 + hash(11) * 0.3, 0.48 + hash(12) * 0.18),
        w: +(w * (0.96 + hash(13) * 0.08)).toFixed(3),
        l: +(l * (0.96 + hash(14) * 0.09)).toFixed(3),
        h: +(h * (0.95 + hash(15) * 0.10)).toFixed(3),
        top,
        acc: +(top / 24 + trim * 0.52 - 0.95 + hash(16)).toFixed(1),
        turn: +clamp(3.45 - l * 0.3 + (short ? 0.11 : 0) + hash(17) * 0.22, 1.32, 2.54).toFixed(2),
        wheelRadius: 0.35 + (tall ? 0.065 : 0),
        unit: 0,
        taxi: false,
      });
    }
  }

  for (const m of makes) m.stock = cars.filter((c) => c.make === m.id);
  return { cars, makes };
}

export function tunedSpec(spec: CarSpec, save: SaveData) {
  const t = save.tunes[spec.id] || {};
  return {
    top: round(spec.top * (1 + (t.eng || 0) * 0.055)),
    acc: +(spec.acc * (1 + (t.eng || 0) * 0.085)).toFixed(1),
    turn: +(spec.turn * (1 + (t.han || 0) * 0.07)).toFixed(2),
    grip: 1 + (t.brk || 0) * 0.09,
  };
}

export function isOwned(c: CarSpec, save: SaveData): boolean {
  return !c.price || save.owned.includes(c.id);
}

export function carColor(c: CarSpec, save: SaveData): string {
  return save.paintById[c.id] || c.color;
}
