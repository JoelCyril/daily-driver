import './styles.css';
import { AudioEngine } from './audio';
import { buildCatalog } from './catalog';
import { ComicRenderer } from './renderer';
import { loadSave } from './save';
import { GameSim } from './sim';
import { GameUI } from './ui';
import { buildWorld } from './world';

const { cars, makes } = buildCatalog();
const save = loadSave(cars);
const world = buildWorld(makes);
const audio = new AudioEngine();
const sim = new GameSim(world, cars, makes, save, audio);

const glCanvas = document.getElementById('gl') as HTMLCanvasElement;
const ovCanvas = document.getElementById('overlay2d') as HTMLCanvasElement;
const renderer = new ComicRenderer(sim, glCanvas, ovCanvas);
const ui = new GameUI(sim, renderer);

let last = performance.now();
let bank = 0;
let nextHud = 0;

function loop(now: number): void {
  requestAnimationFrame(loop);
  if (sim.mode === 'playing') {
    const dt = Math.min(0.1, Math.max(0, (now - last) / 1000));
    last = now;
    bank += dt;
    while (bank >= 1 / 90 && sim.mode === 'playing') {
      sim.tick(1 / 90);
      bank -= 1 / 90;
    }
    if (now >= nextHud) {
      ui.updateHud();
      const isEV = ['ev', 'fast', 'etaxi', 'unit4'].includes(sim.car.id) || sim.car.shape === 'ev';
      audio.mix(sim.save, true, sim.speed(), sim.gear(), isEV, sim.P.slip, sim.rain(), sim.heat, sim.nearestCop, sim.clock);
      nextHud = now + 45;
    }
  } else {
    last = now;
    audio.mix(sim.save, false, 0, 'D1', false, false, false, 0, Infinity, sim.clock);
  }
  renderer.render();
}

ui.showScreen('home');
requestAnimationFrame(loop);
