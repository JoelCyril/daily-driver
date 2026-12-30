import * as THREE from 'three';
import { carColor } from './catalog';
import { CREW_COLORS, HARBOR_PALETTES, OLD_PALETTES, SKY_PALETTES, TOWER_PALETTES, type SkyPalette } from './config';
import type { CarSpec, VehicleEntity } from './types';
import type { GameSim } from './sim';
import { coastX, inLagoon, LAGOON, ROUNDABOUT } from './world';

const { sin, cos, abs, min, max, hypot, atan2, PI } = Math;
const TAU = 2 * PI;

// Coordinate bridge: Game (+X east, +Y up, +Z north) -> Three.js (+X east, +Y up, -Z north)
// Guarantees +X east = screen-RIGHT, D steers RIGHT, ocean on RIGHT, standard BackSide outlines!
const toV = (x: number, y: number, z: number) => new THREE.Vector3(x, y, -z);

function makeToonGradient(): THREE.DataTexture {
  // Crisp 3-band comic cel-shading ramp: rich cool shadow -> punchy midtone -> bright lit highlight
  const data = new Uint8Array([128, 198, 255]);
  const tex = new THREE.DataTexture(data, 3, 1, THREE.RedFormat);
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}

function makeFacadeTexture(baseHex: string, kind: 'tower' | 'old' | 'harbor' | 'showroom', night: boolean, inkHex: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 256;
  const g = c.getContext('2d')!;
  g.fillStyle = baseHex;
  g.fillRect(0, 0, 256, 256);

  // Subtle comic halftone strip near bottom (ambient shadow feel)
  g.fillStyle = 'rgba(20,10,36,0.16)';
  for (let y = 180; y < 256; y += 12) {
    for (let x = ((y / 12) % 2) * 6; x < 256; x += 12) {
      g.beginPath(); g.arc(x, y, 2.2, 0, TAU); g.fill();
    }
  }

  const cols = kind === 'tower' ? 6 : kind === 'old' ? 4 : kind === 'showroom' ? 4 : 3;
  const rows = kind === 'tower' ? 6 : kind === 'old' ? 4 : 2;
  const cw = 256 / cols, rh = 256 / rows;

  let seed = baseHex.charCodeAt(1) * 97 + baseHex.charCodeAt(2) * 31;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };

  for (let r = 0; r < rows; r++) {
    for (let col = 0; col < cols; col++) {
      const px = col * cw + 6, py = r * rh + 6, pw = cw - 12, ph = rh - 12;
      if (kind === 'harbor') {
        g.fillStyle = '#333b4a'; g.fillRect(px, py, pw, ph);
        g.strokeStyle = inkHex; g.lineWidth = 3; g.strokeRect(px, py, pw, ph);
        for (let l = 10; l < ph; l += 12) { g.beginPath(); g.moveTo(px, py + l); g.lineTo(px + pw, py + l); g.stroke(); }
        continue;
      }
      const v = rnd();
      const lit = v > (night ? 0.45 : 0.72);
      const cyan = rnd() > 0.76;
      if (kind === 'showroom') {
        g.fillStyle = night ? '#3be6ff' : '#9eeeff';
      } else if (lit) {
        g.fillStyle = cyan ? '#48e1ff' : (night ? '#ffce5e' : '#ffe39e');
      } else {
        g.fillStyle = kind === 'tower' ? (night ? '#1c1f45' : '#2f3e6e') : (night ? '#281f38' : '#4a3d59');
      }
      g.fillRect(px, py, pw, ph);
      // Bold comic diagonal white glass shine streak!
      if (!lit || kind === 'showroom') {
        g.fillStyle = 'rgba(255,255,255,0.28)';
        g.beginPath();
        g.moveTo(px + 2, py + ph - 6);
        g.lineTo(px + pw * 0.48, py + 2);
        g.lineTo(px + pw * 0.68, py + 2);
        g.lineTo(px + 10, py + ph - 2);
        g.closePath();
        g.fill();
      }
      // Crisp black comic ink border around every window!
      g.strokeStyle = inkHex;
      g.lineWidth = 3.2;
      g.strokeRect(px, py, pw, ph);
    }
    // Bold horizontal floor cornice line
    g.fillStyle = inkHex;
    g.fillRect(0, r * rh, 256, 3);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function addOutline(parent: THREE.Object3D, geo: THREE.BufferGeometry, scale: number, inkMat: THREE.Material): THREE.Mesh {
  const m = new THREE.Mesh(geo, inkMat);
  m.scale.setScalar(scale);
  parent.add(m);
  return m;
}

export class ComicRenderer {
  private sim: GameSim;
  private glCanvas: HTMLCanvasElement;
  private ovCanvas: HTMLCanvasElement;
  private ov: CanvasRenderingContext2D;

  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera: THREE.PerspectiveCamera;
  private toonGrad: THREE.DataTexture;
  private inkMat: THREE.MeshBasicMaterial;
  private outlinesGroup: THREE.Object3D[] = [];

  private sunLight: THREE.DirectionalLight;
  private hemiLight: THREE.HemisphereLight;
  private skyMat!: THREE.ShaderMaterial;
  private skyDome!: THREE.Mesh;
  private waterMat!: THREE.ShaderMaterial;
  private cloudGroup = new THREE.Group();
  private lighthouseBeam!: THREE.Mesh;

  private staticMatRefs: {
    asphalt?: THREE.MeshToonMaterial;
    sidewalk?: THREE.MeshToonMaterial;
    grass?: THREE.MeshToonMaterial;
    towerMats: Array<{ mat: THREE.MeshToonMaterial; base: string; kind: 'tower' | 'old' | 'harbor' | 'showroom' }>;
  } = { towerMats: [] };

  private lastSky = -1;
  private playerMesh!: THREE.Group;
  private trafficMeshes: THREE.Group[] = [];
  private policeMeshes: Array<{ g: THREE.Group; red: THREE.MeshBasicMaterial; blue: THREE.MeshBasicMaterial }> = [];
  private rivalMeshes: THREE.Group[] = [];
  private mobMeshes: THREE.Group[] = [];
  private duelistMesh: THREE.Group | null = null;
  private ballMeshes: THREE.Mesh[] = [];
  private pedMeshes: THREE.Group[] = [];
  private signalMeshes: Array<{ ns: THREE.MeshBasicMaterial[]; ew: THREE.MeshBasicMaterial[]; x: number; z: number }> = [];
  private gateGroup = new THREE.Group();
  private particlePool: THREE.Mesh[] = [];
  private puffGeo = new THREE.IcosahedronGeometry(0.65, 0);
  private sparkGeo = new THREE.OctahedronGeometry(0.26, 0);
  private lastCarKey = '';

  // Garage 3D Preview Renderer
  private gRenderer: THREE.WebGLRenderer | null = null;
  private gScene = new THREE.Scene();
  private gCam = new THREE.PerspectiveCamera(34, 820 / 365, 0.1, 100);
  private gCar: THREE.Group | null = null;
  private gCarKey = '';

  constructor(sim: GameSim, glCanvas: HTMLCanvasElement, ovCanvas: HTMLCanvasElement) {
    this.sim = sim;
    this.glCanvas = glCanvas;
    this.ovCanvas = ovCanvas;
    this.ov = ovCanvas.getContext('2d')!;

    this.renderer = new THREE.WebGLRenderer({ canvas: glCanvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    // Keep exact vibrant comic cel-shaded palette colors without ACES desaturating magenta -> red
    this.renderer.toneMapping = THREE.NoToneMapping;

    this.camera = new THREE.PerspectiveCamera(56, innerWidth / innerHeight, 0.4, 1600);
    this.toonGrad = makeToonGradient();
    this.inkMat = new THREE.MeshBasicMaterial({ color: '#140c24', side: THREE.BackSide });

    this.hemiLight = new THREE.HemisphereLight('#cf6ea8', '#2f1f42', 1.05);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight('#ffcf8f', 2.1);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(2048, 2048);
    this.sunLight.shadow.camera.near = 10;
    this.sunLight.shadow.camera.far = 420;
    const sc = 135;
    this.sunLight.shadow.camera.left = -sc;
    this.sunLight.shadow.camera.right = sc;
    this.sunLight.shadow.camera.top = sc;
    this.sunLight.shadow.camera.bottom = -sc;
    this.sunLight.shadow.bias = -0.0006;
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);

    this.buildSky();
    this.buildWater();
    this.buildTerrainAndRoads();
    this.buildBuildings();
    this.buildProps();
    this.buildEntities();
    this.buildGarageScene();
    this.applySkyPalette(sim.save.sky);
    this.resize();
  }

  private toon(color: string, opts: Partial<THREE.MeshToonMaterialParameters> = {}): THREE.MeshToonMaterial {
    return new THREE.MeshToonMaterial({ color, gradientMap: this.toonGrad, ...opts });
  }

  private addComicBox(parent: THREE.Object3D, w: number, h: number, l: number, mat: THREE.Material, x: number, y: number, z: number, outThick = 1.045, cast = true, outPad = 0.24): THREE.Mesh {
    const geo = new THREE.BoxGeometry(w, h, l);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(x, y, -z);
    mesh.castShadow = cast;
    mesh.receiveShadow = true;
    parent.add(mesh);
    if (outThick > 1) {
      const om = addOutline(mesh, geo, outThick, this.inkMat);
      const px = Math.min(outPad, w * 0.16);
      const py = Math.min(outPad, h * 0.16);
      const pz = Math.min(outPad, l * 0.16);
      om.scale.set((w + px) / w, (h + py) / h, (l + pz) / l);
      this.outlinesGroup.push(om);
    }
    return mesh;
  }

  // -------------------- Comic Sky Dome + Striped Retro Sun + Outlined Clouds --------------------
  private buildSky(): void {
    this.skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: {
        uZenith: { value: new THREE.Color('#2c1f63') },
        uMid: { value: new THREE.Color('#c63d7f') },
        uHorizon: { value: new THREE.Color('#ff8a45') },
        uSunCol: { value: new THREE.Color('#ffe888') },
        uSunDir: { value: new THREE.Vector3(0.45, 0.18, -0.87).normalize() },
        uStripe: { value: 1.0 },
        uNight: { value: 0.0 },
        uTime: { value: 0.0 },
      },
      vertexShader: `
        varying vec3 vDir;
        void main() {
          vDir = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        varying vec3 vDir;
        uniform vec3 uZenith, uMid, uHorizon, uSunCol, uSunDir;
        uniform float uStripe, uNight, uTime;
        float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        void main() {
          vec3 d = normalize(vDir);
          float h = clamp(d.y, 0.0, 1.0);
          // Crisp comic posterized sky gradient bands
          float band = mix(h, floor(h * 11.0) / 11.0, 0.32);
          vec3 col = band < 0.36 ? mix(uHorizon, uMid, band / 0.36) : mix(uMid, uZenith, (band - 0.36) / 0.64);
          // Crisp comic stars at night
          if (uNight > 0.5 && d.y > 0.08) {
            vec2 sp = floor((d.xz / max(0.08, d.y)) * 72.0);
            float s = hash(sp);
            if (s > 0.9965) {
              float tw = 0.72 + 0.28 * sin(uTime * 3.0 + s * 200.0);
              col = mix(col, vec3(1.0, 0.97, 0.88), tw);
            }
          }
          // Iconic striped retro comic sun with crisp black-tinted horizon slice!
          float sd = dot(d, normalize(uSunDir));
          if (sd > 0.986) {
            float glow = smoothstep(0.986, 0.994, sd);
            col = mix(col, uSunCol, glow * 0.35);
          }
          float disc = step(0.9945, sd);
          if (disc > 0.5) {
            float stripe = 1.0;
            if (uStripe > 0.5 && d.y < uSunDir.y + 0.015) {
              float f = fract((d.y - uSunDir.y) * 58.0);
              stripe = step(0.28, f);
            }
            if (stripe > 0.5) {
              col = mix(vec3(1.0, 0.45, 0.25), uSunCol, smoothstep(-0.04, 0.14, d.y - uSunDir.y + 0.05));
            }
          }
          // Crisp dark ink ring around the comic sun
          float ring = step(0.9936, sd) * (1.0 - step(0.9945, sd));
          if (ring > 0.5 && uNight < 0.5) col = mix(col, vec3(0.14, 0.05, 0.2), 0.75);
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
    this.skyDome = new THREE.Mesh(new THREE.SphereGeometry(1250, 32, 20), this.skyMat);
    this.scene.add(this.skyDome);

    // Stylized puffy comic cumulus clouds with bold ink outlines!
    const puffGeo = new THREE.IcosahedronGeometry(14, 1);
    for (let i = 0; i < 20; i++) {
      const grp = new THREE.Group();
      const ang = (i / 20) * TAU;
      const dist = 460 + (i % 3) * 120;
      grp.position.set(cos(ang) * dist, 95 + (i % 4) * 26, sin(ang) * dist);
      const clMat = this.toon('#ffd4a3', { emissive: '#ff8a45', emissiveIntensity: 0.12 });
      for (let p = -1; p <= 1; p++) {
        const m = new THREE.Mesh(puffGeo, clMat);
        m.position.set(p * 18, p === 0 ? 7 : 0, 0);
        m.scale.set(p === 0 ? 1.55 : 1.05, p === 0 ? 0.95 : 0.72, 0.9);
        grp.add(m);
        const om = addOutline(m, puffGeo, 1.06, this.inkMat);
        this.outlinesGroup.push(om);
      }
      this.cloudGroup.add(grp);
    }
    this.scene.add(this.cloudGroup);
  }

  // -------------------- Stylized Comic Ocean Water + Foam Crests --------------------
  private buildWater(): void {
    this.waterMat = new THREE.ShaderMaterial({
      uniforms: {
        uShallow: { value: new THREE.Color('#39b8c9') },
        uDeep: { value: new THREE.Color('#203b75') },
        uFoam: { value: new THREE.Color('#fff9ee') },
        uTime: { value: 0 },
      },
      vertexShader: `
        varying vec3 vWp;
        uniform float uTime;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          wp.y += sin(wp.x * 0.08 + uTime * 2.0) * 0.22 + cos(wp.z * 0.07 - uTime * 1.6) * 0.18;
          vWp = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: `
        varying vec3 vWp;
        uniform vec3 uShallow, uDeep, uFoam;
        uniform float uTime;
        void main() {
          // Crisp cartoon stepped wave bands + sleek comic wave-crest ribbons (no giant pancakes!)
          float w = sin(vWp.x * 0.14 + uTime * 1.9 + sin(vWp.z * 0.06) * 2.0) * cos(vWp.z * 0.11 - uTime * 1.3);
          float band = step(-0.05, w);
          vec3 col = mix(uDeep, uShallow, band * 0.72 + 0.28 * smoothstep(950.0, 460.0, vWp.x));
          // Animated comic caustic glints
          float c = sin(vWp.x * 0.42 + uTime * 2.2) * sin(vWp.z * 0.42 - uTime * 1.8);
          if (c > 0.84) col = mix(col, uFoam, 0.45);
          // Thin crisp cartoon foam lines rolling near shoreline
          float shoreWave = sin((vWp.x - 465.0) * 0.48 - uTime * 2.8 + sin(vWp.z * 0.14) * 1.4);
          if (vWp.x < 535.0 && shoreWave > 0.86) col = mix(col, uFoam, 0.85);
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
    const ocean = new THREE.Mesh(new THREE.PlaneGeometry(1700, 1700, 40, 40), this.waterMat);
    ocean.rotation.x = -PI / 2;
    ocean.position.set(820, -0.5, 0);
    this.scene.add(ocean);

    // Park Lagoon
    const lagShape = new THREE.Shape();
    for (let i = 0; i <= 36; i++) {
      const a = (i / 36) * TAU;
      const r = 1 + 0.16 * sin(a * 3 + 0.7);
      const lx = LAGOON.x + cos(a) * LAGOON.rx * r;
      const lz = -(LAGOON.z + sin(a) * LAGOON.rz * r);
      if (i === 0) lagShape.moveTo(lx, -lz); else lagShape.lineTo(lx, -lz);
    }
    const lagGeo = new THREE.ShapeGeometry(lagShape);
    const lag = new THREE.Mesh(lagGeo, this.waterMat);
    lag.rotation.x = -PI / 2;
    lag.position.y = 0.08;
    this.scene.add(lag);
  }

  // -------------------- Asymmetric Landmass, Curved Beach, Roads & Grand Roundabout --------------------
  private buildTerrainAndRoads(): void {
    const landShape = new THREE.Shape();
    // Draw landmass in XY (later rotated -PI/2 around X so shape Y -> -ThreeZ = +GameZ!)
    landShape.moveTo(-690, -565);
    for (let z = -565; z <= 565; z += 22) landShape.lineTo(coastX(z), z);
    landShape.lineTo(-690, 565);
    landShape.closePath();

    // Golden beach base slab (wider by 18m around curved coast)
    const beachShape = new THREE.Shape();
    beachShape.moveTo(-700, -580);
    for (let z = -580; z <= 580; z += 22) beachShape.lineTo(coastX(z) + 14, z);
    beachShape.lineTo(-700, 580);
    beachShape.closePath();
    const beach = new THREE.Mesh(new THREE.ShapeGeometry(beachShape), this.toon('#f0cd8a'));
    beach.rotation.x = -PI / 2;
    beach.position.y = -0.15;
    beach.receiveShadow = true;
    this.scene.add(beach);

    // Main city ground
    const grassMat = this.toon('#3b6e58');
    const sidewalkMat = this.toon('#9b728c');
    const asphaltMat = this.toon('#28223d');
    this.staticMatRefs.grass = grassMat;
    this.staticMatRefs.sidewalk = sidewalkMat;
    this.staticMatRefs.asphalt = asphaltMat;

    const ground = new THREE.Mesh(new THREE.ShapeGeometry(landShape), grassMat);
    ground.rotation.x = -PI / 2;
    ground.position.y = 0.0;
    ground.receiveShadow = true;
    this.scene.add(ground);

    // Build curved & diagonal road strips with crisp ink curbs + comic amber/white markings!
    const yellowMat = new THREE.MeshBasicMaterial({ color: '#ffcb38' });
    const whiteMat = new THREE.MeshBasicMaterial({ color: '#fff8e8' });
    const blueStudMat = new THREE.MeshBasicMaterial({ color: '#2ee2ff' });
    const studGeo = new THREE.BoxGeometry(0.45, 0.14, 0.45);

    const addRibbon = (pts: Array<{ x: number; z: number }>, hw: number, y: number, mat: THREE.Material, cast = false) => {
      const pos: number[] = [];
      // Smooth vertex-averaged miter normals eliminate seams/cracks on curved roads
      const norms = pts.map((_, idx) => {
        const prv = pts[max(0, idx - 1)];
        const nxt = pts[min(pts.length - 1, idx + 1)];
        const dx = nxt.x - prv.x, dz = nxt.z - prv.z, l = hypot(dx, dz) || 1;
        return { nx: dz / l, nz: -dx / l };
      });
      for (let i = 0; i < pts.length - 1; i++) {
        const p = pts[i], q = pts[i + 1];
        const np = norms[i], nq = norms[i + 1];
        const p0 = [p.x - np.nx * hw, y, -(p.z - np.nz * hw)];
        const p1 = [p.x + np.nx * hw, y, -(p.z + np.nz * hw)];
        const q1 = [q.x + nq.nx * hw, y, -(q.z + nq.nz * hw)];
        const q0 = [q.x - nq.nx * hw, y, -(q.z - nq.nz * hw)];
        pos.push(...p0, ...p1, ...q1, ...p0, ...q1, ...q0);
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      geo.computeVertexNormals();
      const mesh = new THREE.Mesh(geo, mat);
      mesh.receiveShadow = true;
      mesh.castShadow = cast;
      this.scene.add(mesh);
    };

    for (const e of this.sim.world.roadSegs) {
      addRibbon(e.pts, e.hw + 3.4, 0.04, sidewalkMat);
      addRibbon(e.pts, e.hw, 0.14, asphaltMat);
      // Center double amber line
      const makeOff = (off: number) =>
        e.pts.map((p, idx) => {
          const nxt = e.pts[min(idx + 1, e.pts.length - 1)];
          const prv = e.pts[max(0, idx - 1)];
          const dx = nxt.x - prv.x, dz = nxt.z - prv.z, l = hypot(dx, dz) || 1;
          return { x: p.x + (dz / l) * off, z: p.z - (dx / l) * off };
        });
      addRibbon(makeOff(-0.26), 0.14, 0.19, yellowMat);
      addRibbon(makeOff(0.26), 0.14, 0.19, yellowMat);
      addRibbon(makeOff(e.hw - 0.55), 0.16, 0.19, whiteMat);
      addRibbon(makeOff(-(e.hw - 0.55)), 0.16, 0.19, whiteMat);
      // Electric blue reflector studs on Corniche & Diagonal!
      if (e.kind === 'hwy' || e.kind === 'diag') {
        for (let s = 1; s < e.pts.length - 1; s += 2) {
          const p = e.pts[s], q = e.pts[s + 1];
          const dx = q.x - p.x, dz = q.z - p.z, l = hypot(dx, dz) || 1;
          const nx = dz / l, nz = -dx / l;
          for (const side of [-1, 1]) {
            const st = new THREE.Mesh(studGeo, blueStudMat);
            st.position.set(p.x + nx * side * (e.hw - 1.1), 0.18, -(p.z + nz * side * (e.hw - 1.1)));
            this.scene.add(st);
          }
        }
      }
    }

    // Intersection asphalt discs
    for (const n of this.sim.world.nodes) {
      const disc = new THREE.Mesh(new THREE.CircleGeometry(11.8, 16), asphaltMat);
      disc.rotation.x = -PI / 2;
      disc.position.set(n.x, 0.155, -n.z);
      disc.receiveShadow = true;
      this.scene.add(disc);
    }

    // Grand Roundabout island + electric blue comic monument spire!
    const island = new THREE.Mesh(new THREE.CylinderGeometry(ROUNDABOUT.inner - 2, ROUNDABOUT.inner - 1.2, 0.5, 24), grassMat);
    island.position.set(ROUNDABOUT.x, 0.25, -ROUNDABOUT.z);
    island.receiveShadow = true;
    this.scene.add(island);
    const monMat = this.toon('#fff5e6');
    this.addComicBox(this.scene, 10, 4, 10, this.toon('#8f7b9e'), ROUNDABOUT.x, 2.2, ROUNDABOUT.z);
    this.addComicBox(this.scene, 4, 14, 4, monMat, ROUNDABOUT.x, 11, ROUNDABOUT.z);
    const orbGeo = new THREE.OctahedronGeometry(2.4, 0);
    const orb = new THREE.Mesh(orbGeo, new THREE.MeshBasicMaterial({ color: '#2ee2ff' }));
    orb.position.set(ROUNDABOUT.x, 20, -ROUNDABOUT.z);
    this.scene.add(orb);
    this.outlinesGroup.push(addOutline(orb, orbGeo, 1.14, this.inkMat));
  }

  // -------------------- Comic Ink-Outlined Multi-Tier Buildings --------------------
  private buildBuildings(): void {
    const night = this.sim.night();
    const inkHex = SKY_PALETTES[this.sim.save.sky].ink;
    const makeBldgMat = (base: string, kind: 'tower' | 'old' | 'harbor' | 'showroom') => {
      const tex = makeFacadeTexture(base, kind, night, inkHex);
      const mat = this.toon('#ffffff', { map: tex });
      this.staticMatRefs.towerMats.push({ mat, base, kind });
      return mat;
    };

    const tMats = TOWER_PALETTES.map((c) => makeBldgMat(c, 'tower'));
    const oMats = OLD_PALETTES.map((c) => makeBldgMat(c, 'old'));
    const hMats = HARBOR_PALETTES.map((c) => makeBldgMat(c, 'harbor'));
    const sMat = makeBldgMat('#2d315c', 'showroom');
    const jMat = makeBldgMat('#5f6582', 'harbor');
    const roofBlue = new THREE.MeshBasicMaterial({ color: '#29d8ff' });
    const beaconRed = new THREE.MeshBasicMaterial({ color: '#ff3657' });
    const terracotta = this.toon('#db563b');

    for (const b of this.sim.world.buildings) {
      const { x, z, w, l, h, style, tier, dealerId } = b;
      const mat =
        tier === 'showroom' ? sMat :
        tier === 'jail' ? jMat :
        tier === 'warehouse' ? hMats[style % hMats.length] :
        tier === 'gable' ? oMats[style % oMats.length] :
        tMats[style % tMats.length];

      if (tier === 'showroom') {
        const tint = dealerId != null ? this.sim.makes[dealerId].tint : '#29d8ff';
        this.addComicBox(this.scene, w, h, l, mat, x, h / 2, z);
        this.addComicBox(this.scene, w + 1.8, 1.1, l + 1.8, new THREE.MeshBasicMaterial({ color: tint }), x, h + 0.55, z, 1.03, false);
      } else if (tier === 'spire') {
        const pH = h * 0.22, mH = h * 0.60, cH = h * 0.18;
        this.addComicBox(this.scene, w, pH, l, mat, x, pH / 2, z);
        this.addComicBox(this.scene, w * 0.78, mH, l * 0.78, mat, x, pH + mH / 2, z);
        this.addComicBox(this.scene, w * 0.52, cH, l * 0.52, mat, x, pH + mH + cH / 2, z);
        this.addComicBox(this.scene, w * 0.82, 0.75, l * 0.82, roofBlue, x, pH + mH + 0.35, z, 1, false);
        this.addComicBox(this.scene, 0.9, 17, 0.9, this.toon('#f0ecf7'), x, h + 8.5, z);
        const bc = new THREE.Mesh(new THREE.SphereGeometry(0.9, 8, 8), beaconRed);
        bc.position.set(x, h + 17.5, -z);
        this.scene.add(bc);
      } else if (tier === 'stepped') {
        const pH = h * 0.34, tH = h * 0.66;
        this.addComicBox(this.scene, w, pH, l, mat, x, pH / 2, z);
        this.addComicBox(this.scene, w * 0.74, tH, l * 0.74, mat, x, pH + tH / 2, z);
        this.addComicBox(this.scene, w * 0.78, 0.6, l * 0.78, roofBlue, x, h + 0.3, z, 1, false);
      } else if (tier === 'gable') {
        this.addComicBox(this.scene, w, h, l, mat, x, h / 2, z);
        const rGeo = new THREE.ConeGeometry(Math.max(w, l) * 0.64, 5.2, 4);
        const roof = new THREE.Mesh(rGeo, terracotta);
        roof.position.set(x, h + 2.6, -z);
        roof.rotation.y = PI / 4;
        roof.castShadow = true;
        this.scene.add(roof);
        this.outlinesGroup.push(addOutline(roof, rGeo, 1.05, this.inkMat));
      } else {
        this.addComicBox(this.scene, w, h, l, mat, x, h / 2, z);
      }
    }
  }

  // -------------------- Palms, Lamps, Signals, Gantries, Lighthouse, Pier --------------------
  private buildProps(): void {
    // Palms
    const trunkMat = this.toon('#6e4838');
    const leafMat = this.toon('#28a85e');
    const leafGeo = new THREE.ConeGeometry(1.1, 4.4, 4);
    for (const p of this.sim.world.palms) {
      const grp = new THREE.Group();
      grp.position.set(p.x, 0, -p.z);
      const tGeo = new THREE.CylinderGeometry(0.28, 0.44, p.h, 6);
      const trunk = new THREE.Mesh(tGeo, trunkMat);
      trunk.position.y = p.h / 2;
      trunk.rotation.z = (p.seed - 5) * 0.025;
      trunk.castShadow = true;
      grp.add(trunk);
      this.outlinesGroup.push(addOutline(trunk, tGeo, 1.12, this.inkMat));
      const topX = sin(trunk.rotation.z) * p.h * 0.5;
      for (let f = 0; f < 7; f++) {
        const a = (f / 7) * TAU + p.seed;
        const leaf = new THREE.Mesh(leafGeo, leafMat);
        leaf.position.set(topX + cos(a) * 1.9, p.h - 0.15, sin(a) * 1.9);
        leaf.rotation.set(PI * 0.42, -a + PI / 2, 0);
        leaf.scale.set(0.85, 1, 0.35);
        leaf.castShadow = true;
        grp.add(leaf);
        this.outlinesGroup.push(addOutline(leaf, leafGeo, 1.09, this.inkMat));
      }
      this.scene.add(grp);
    }

    // Lamps
    const poleMat = this.toon('#2c2845');
    const bulbMat = new THREE.MeshBasicMaterial({ color: '#ffe388' });
    for (const l of this.sim.world.lamps) {
      this.addComicBox(this.scene, 0.28, 7.6, 0.28, poleMat, l.x, 3.8, l.z, 1, false);
      this.addComicBox(this.scene, 2.2, 0.26, 0.34, poleMat, l.x + l.nx * 1.0, 7.5, l.z + l.nz * 1.0, 1, false);
      this.addComicBox(this.scene, 0.85, 0.24, 0.45, bulbMat, l.x + l.nx * 1.9, 7.3, l.z + l.nz * 1.9, 1, false);
    }

    // Dual-axis Signals
    for (const sg of this.sim.world.signals) {
      const makePole = (ox: number, oz: number): THREE.MeshBasicMaterial[] => {
        this.addComicBox(this.scene, 0.3, 6.2, 0.3, poleMat, sg.x + ox, 3.1, sg.z + oz, 1, false);
        this.addComicBox(this.scene, 0.85, 2.2, 0.85, poleMat, sg.x + ox, 5.8, sg.z + oz, 1.08, false);
        const mats = ['#22ff99', '#ffc424', '#ff3847'].map(() => new THREE.MeshBasicMaterial({ color: '#333' }));
        for (let i = 0; i < 3; i++) {
          const b = new THREE.Mesh(new THREE.SphereGeometry(0.28, 8, 8), mats[i]);
          b.position.set(sg.x + ox, 6.4 - i * 0.6, -(sg.z + oz) + 0.46);
          this.scene.add(b);
        }
        return mats;
      };
      this.signalMeshes.push({ ns: makePole(11, -11), ew: makePole(-11, 11), x: sg.x, z: sg.z });
    }

    // Radar Gantries
    const signBlue = new THREE.MeshBasicMaterial({ color: '#29d8ff' });
    for (const r of this.sim.world.radars) {
      const yaw = atan2(r.tx, r.tz), hw = r.hw + 0.9, nx = r.tz, nz = -r.tx;
      this.addComicBox(this.scene, 0.5, 6.8, 0.5, poleMat, r.x + nx * hw, 3.4, r.z + nz * hw, 1.08, false);
      this.addComicBox(this.scene, 0.5, 6.8, 0.5, poleMat, r.x - nx * hw, 3.4, r.z - nz * hw, 1.08, false);
      const bar = new THREE.Mesh(new THREE.BoxGeometry(hw * 2.1, 0.9, 0.55), poleMat);
      bar.position.set(r.x, 6.5, -r.z);
      bar.rotation.y = -yaw;
      this.scene.add(bar);
      const accent = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.35, 0.72), signBlue);
      accent.position.set(r.x, 6.5, -r.z);
      accent.rotation.y = -yaw;
      this.scene.add(accent);
    }

    // Solara Lighthouse + Rotating Volumetric Beam!
    const lp = this.sim.world.lighthousePos;
    this.addComicBox(this.scene, 24, 2.2, 24, this.toon('#5d586e'), lp.x, 0.6, lp.z);
    for (let i = 0; i < 6; i++) {
      const s = 7.4 - i * 0.6;
      this.addComicBox(this.scene, s, 5.8, s, this.toon(i % 2 ? '#faf5eb' : '#e63344'), lp.x, 2 + i * 5.8 + 2.9, lp.z, 1.045);
    }
    this.addComicBox(this.scene, 4.6, 3.6, 4.6, new THREE.MeshBasicMaterial({ color: '#fff3a1' }), lp.x, 38.8, lp.z, 1, false);
    this.addComicBox(this.scene, 5.4, 1.6, 5.4, poleMat, lp.x, 41.8, lp.z, 1.05);
    const beamGeo = new THREE.ConeGeometry(16, 130, 12, 1, true);
    beamGeo.translate(0, -65, 0);
    beamGeo.rotateX(PI / 2);
    this.lighthouseBeam = new THREE.Mesh(beamGeo, new THREE.MeshBasicMaterial({ color: '#fff2a1', transparent: true, opacity: 0.16, side: THREE.DoubleSide, depthWrite: false }));
    this.lighthouseBeam.position.set(lp.x, 38.8, -lp.z);
    this.scene.add(this.lighthouseBeam);

    // Wooden Marina Pier with electric cyan comic bollards!
    const pz0 = -80, px0 = coastX(pz0) - 24;
    this.addComicBox(this.scene, 88, 0.9, 16, this.toon('#8f5d42'), px0 + 44, 0.85, pz0, 1.02);
    for (let px = px0 + 10; px <= px0 + 82; px += 18) {
      this.addComicBox(this.scene, 1.2, 4.4, 1.2, this.toon('#4f3326'), px, -1, pz0 - 6.5, 1, false);
      this.addComicBox(this.scene, 1.2, 4.4, 1.2, this.toon('#4f3326'), px, -1, pz0 + 6.5, 1, false);
      this.addComicBox(this.scene, 0.35, 3.6, 0.35, poleMat, px, 2.8, pz0 - 6.5, 1, false);
      this.addComicBox(this.scene, 0.72, 0.72, 0.72, signBlue, px, 4.6, pz0 - 6.5, 1.12, false);
    }

    // Gold Race / Mission Gate
    const gMat = new THREE.MeshBasicMaterial({ color: '#ffd43b' });
    const gGlow = new THREE.MeshBasicMaterial({ color: '#ffbe0b', transparent: true, opacity: 0.25, side: THREE.DoubleSide });
    this.addComicBox(this.gateGroup, 0.8, 10, 0.8, gMat, -9, 5, 0, 1.12, false);
    this.addComicBox(this.gateGroup, 0.8, 10, 0.8, gMat, 9, 5, 0, 1.12, false);
    this.addComicBox(this.gateGroup, 19, 0.9, 0.9, gMat, 0, 10, 0, 1.1, false);
    const panel = new THREE.Mesh(new THREE.PlaneGeometry(17.5, 9), gGlow);
    panel.position.set(0, 5, 0);
    this.gateGroup.add(panel);
    this.scene.add(this.gateGroup);
  }

  // -------------------- Sculpted Comic-Outlined 3D Car Builder --------------------
  private createComicCar(spec: CarSpec, hex: string, isPolice = false): { g: THREE.Group; red?: THREE.MeshBasicMaterial; blue?: THREE.MeshBasicMaterial } {
    const grp = new THREE.Group();
    const { w, l, h, shape } = spec;
    const isBoxy = shape === 'bus' || shape === 'box' || shape === 'van';
    const b = h * 0.54;
    const bodyMat = this.toon(hex);
    const darkMat = this.toon('#1c1830');
    const glassMat = this.toon('#4464ab');
    const chromeMat = this.toon('#e8ebf5');

    // Lower body + ink hull
    this.addComicBox(grp, w, b - 0.14, l * 0.96, bodyMat, 0, 0.34 + (b - 0.14) / 2, 0, 1.055);
    // Dark rear diffuser & bumper lip
    this.addComicBox(grp, w * 0.96, 0.24, l * 0.99, darkMat, 0, 0.25, 0, 1, false);

    // Tapered cabin / greenhouse (Three.js -Z = front, +Z = rear!)
    const cabL = isBoxy ? l * 0.9 : l * 0.5;
    const cabZ = shape === 'pickup' ? l * 0.08 : -l * 0.05;
    const ghH = h - b + 0.08;
    const ghY = b + (h - b) / 2 + 0.14;
    this.addComicBox(grp, w * 0.84, ghH, cabL, glassMat, 0, ghY, cabZ, 1.055);
    this.addComicBox(grp, w * 0.82, 0.12, cabL * 0.88, bodyMat, 0, h + 0.1, cabZ, 1.06);

    // Crisp parallel comic diagonal white glare stripes inside rear & front glass (never clipped!)
    const shineMat = new THREE.MeshBasicMaterial({ color: '#e8f7ff', transparent: true, opacity: 0.42 });
    const makeGlassShine = (zFace: number, flipY: boolean) => {
      const sGrp = new THREE.Group();
      sGrp.position.set(0, ghY + 0.02, zFace);
      if (flipY) sGrp.rotation.y = PI;
      const g1 = new THREE.Mesh(new THREE.PlaneGeometry(w * 0.1, ghH * 0.72), shineMat);
      g1.position.set(-w * 0.14, 0, 0);
      g1.rotation.z = -0.32;
      const g2 = new THREE.Mesh(new THREE.PlaneGeometry(w * 0.045, ghH * 0.68), shineMat);
      g2.position.set(w * 0.01, 0, 0);
      g2.rotation.z = -0.32;
      sGrp.add(g1, g2);
      grp.add(sGrp);
    };
    makeGlassShine(-(cabZ - cabL / 2 - 0.02), false); // rear window
    makeGlassShine(-(cabZ + cabL / 2 + 0.02), true);  // front windshield

    // Side mirrors
    for (const sx of [-1, 1]) {
      this.addComicBox(grp, 0.22, 0.14, 0.18, bodyMat, sx * (w * 0.5 + 0.1), b + 0.22, l * 0.14, 1.12, false);
    }

    // 4 wheels with bold rims & ink outlines
    const wGeo = new THREE.CylinderGeometry(0.36, 0.36, 0.28, 12);
    wGeo.rotateZ(PI / 2);
    const rimGeo = new THREE.CylinderGeometry(0.22, 0.22, 0.3, 8);
    rimGeo.rotateZ(PI / 2);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      const wh = new THREE.Mesh(wGeo, darkMat);
      wh.position.set(sx * (w * 0.49), 0.36, sz * (l * 0.3));
      wh.castShadow = true;
      grp.add(wh);
      this.outlinesGroup.push(addOutline(wh, wGeo, 1.12, this.inkMat));
      const rim = new THREE.Mesh(rimGeo, chromeMat);
      rim.position.copy(wh.position);
      grp.add(rim);
    }

    // Sport GT Spoiler
    if (['sport', 'exotic', 'muscle'].includes(shape)) {
      for (const sx of [-0.34, 0.34]) this.addComicBox(grp, 0.09, 0.36, 0.18, darkMat, sx * w, b + 0.34, -l * 0.42, 1.08, false);
      this.addComicBox(grp, w * 0.94, 0.09, 0.28, darkMat, 0, b + 0.52, -l * 0.42, 1.08, false);
    }

    // Twin chrome exhausts
    if (!['ev', 'fast', 'etaxi', 'unit4'].includes(spec.id)) {
      for (const sx of [-0.32, 0.32]) this.addComicBox(grp, 0.17, 0.15, 0.18, chromeMat, sx * w, 0.28, -l * 0.5, 1.1, false);
    }

    // Headlights (front = +gameZ = -ThreeZ) & Round Comic Taillights (rear = -gameZ = +ThreeZ)
    const hlMat = new THREE.MeshBasicMaterial({ color: '#fff7ba' });
    const tlMat = new THREE.MeshBasicMaterial({ color: '#ff2b45' });
    const tailGeo = new THREE.CylinderGeometry(0.14, 0.14, 0.12, 10);
    tailGeo.rotateX(PI / 2);
    for (const sx of [-1, 1]) {
      this.addComicBox(grp, w * 0.22, 0.15, 0.1, hlMat, sx * w * 0.34, b * 0.72 + 0.12, l * 0.49, 1, false);
      if (['sport', 'exotic', 'muscle'].includes(shape)) {
        for (const ox of [0.26, 0.41]) {
          const tl = new THREE.Mesh(tailGeo, tlMat);
          tl.position.set(sx * w * ox, b * 0.74 + 0.12, l * 0.49);
          grp.add(tl);
          this.outlinesGroup.push(addOutline(tl, tailGeo, 1.18, this.inkMat));
        }
      } else {
        this.addComicBox(grp, w * 0.24, 0.16, 0.1, tlMat, sx * w * 0.34, b * 0.72 + 0.12, -l * 0.49, 1, false);
      }
    }
    // Crisp white rear license plate
    this.addComicBox(grp, 0.58, 0.22, 0.08, new THREE.MeshBasicMaterial({ color: '#fff6de' }), 0, 0.52, -l * 0.49, 1.08, false);

    // Police lightbar
    let red: THREE.MeshBasicMaterial | undefined;
    let blue: THREE.MeshBasicMaterial | undefined;
    if (isPolice || spec.unit) {
      red = new THREE.MeshBasicMaterial({ color: '#ff243c' });
      blue = new THREE.MeshBasicMaterial({ color: '#299fff' });
      this.addComicBox(grp, 0.58, 0.2, 0.28, red, -0.32, h + 0.28, 0, 1.08, false);
      this.addComicBox(grp, 0.58, 0.2, 0.28, blue, 0.32, h + 0.28, 0, 1.08, false);
    } else if (spec.taxi) {
      this.addComicBox(grp, 0.72, 0.22, 0.32, new THREE.MeshBasicMaterial({ color: '#ffd43b' }), 0, h + 0.28, 0, 1.1, false);
    }

    return { g: grp, red, blue };
  }

  private buildEntities(): void {
    const pCol = carColor(this.sim.car, this.sim.save);
    this.lastCarKey = `${this.sim.car.id}:${pCol}`;
    this.playerMesh = this.createComicCar(this.sim.car, pCol, !!this.sim.car.unit).g;
    this.scene.add(this.playerMesh);

    this.trafficMeshes = this.sim.traffic.map((t) => {
      const m = this.createComicCar(this.sim.cars[t.index], t.col).g;
      this.scene.add(m); return m;
    });
    this.policeMeshes = this.sim.police.map((c) => {
      const o = this.createComicCar(this.sim.cars[c.index], c.col, true);
      this.scene.add(o.g); return { g: o.g, red: o.red!, blue: o.blue! };
    });
    this.rivalMeshes = this.sim.rivals.map((r) => {
      const m = this.createComicCar(this.sim.cars[r.index], r.col).g;
      this.scene.add(m); return m;
    });
    this.mobMeshes = this.sim.mob.map((r) => {
      const m = this.createComicCar(this.sim.cars[r.index], r.col).g;
      this.scene.add(m); return m;
    });

    // Showroom display cars on circular electric-blue plinths
    for (const b of this.sim.makes) {
      for (let i = 0; i < 3; i++) {
        const px = b.x + (i - 1) * 7.5, pz = b.z - 18;
        const plinth = new THREE.Mesh(new THREE.CylinderGeometry(3.2, 3.4, 0.25, 16), this.toon(b.tint));
        plinth.position.set(px, 0.14, -pz);
        this.scene.add(plinth);
        const sp = b.stock[([6, 17, 36][i] + b.id * 3) % b.stock.length];
        const carM = this.createComicCar(sp, sp.color).g;
        carM.position.set(px, 0.26, -pz);
        carM.rotation.y = i * 0.7;
        this.scene.add(carM);
      }
    }

    // Beach balls
    const bGeo = new THREE.SphereGeometry(0.68, 10, 8);
    for (const b of this.sim.world.balls) {
      const m = new THREE.Mesh(bGeo, this.toon(b.phase > 3 ? '#ff4757' : '#26d6ff'));
      m.position.set(b.x, 0.7, -b.z);
      m.castShadow = true;
      this.scene.add(m);
      this.outlinesGroup.push(addOutline(m, bGeo, 1.12, this.inkMat));
      this.ballMeshes.push(m);
    }

    // Pedestrians
    for (const p of this.sim.world.people) {
      const grp = new THREE.Group();
      this.addComicBox(grp, 0.48, 0.9, 0.34, this.toon(p.clothes), 0, 0.85, 0, 1.14, false);
      this.addComicBox(grp, 0.38, 0.38, 0.38, this.toon(p.skin), 0, 1.52, 0, 1.15, false);
      this.scene.add(grp);
      this.pedMeshes.push(grp);
    }

    // Particle pool
    for (let i = 0; i < 64; i++) {
      const m = new THREE.Mesh(this.puffGeo, new THREE.MeshBasicMaterial({ color: '#fff' }));
      m.visible = false;
      this.scene.add(m);
      this.particlePool.push(m);
    }
  }

  private buildGarageScene(): void {
    this.gScene.add(new THREE.HemisphereLight('#ffd4f0', '#2b1e4a', 1.25));
    const dl = new THREE.DirectionalLight('#fff5da', 2.0);
    dl.position.set(6, 10, 8);
    this.gScene.add(dl);
    const floor = new THREE.Mesh(new THREE.CylinderGeometry(4.2, 4.4, 0.25, 24), this.toon('#3d3266'));
    floor.position.y = -0.13;
    this.gScene.add(floor);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(4.2, 0.08, 8, 32), new THREE.MeshBasicMaterial({ color: '#29d8ff' }));
    ring.rotation.x = PI / 2;
    this.gScene.add(ring);
  }

  renderGaragePreview(canvas: HTMLCanvasElement, spec: CarSpec, hex: string, angle: number): void {
    if (!this.gRenderer || this.gRenderer.domElement !== canvas) {
      this.gRenderer?.dispose();
      this.gRenderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
      this.gRenderer.setPixelRatio(min(devicePixelRatio || 1, 2));
      this.gRenderer.setSize(canvas.width, canvas.height, false);
      this.gRenderer.outputColorSpace = THREE.SRGBColorSpace;
    }
    const key = `${spec.id}:${hex}`;
    if (this.gCarKey !== key) {
      if (this.gCar) this.gScene.remove(this.gCar);
      this.gCar = this.createComicCar(spec, hex, !!spec.unit).g;
      this.gScene.add(this.gCar);
      this.gCarKey = key;
    }
    const s = max(1, spec.l / 4.8, spec.h / 1.8);
    this.gCam.position.set(sin(angle) * 6.5 * s, 2.35 * s, cos(angle) * 6.5 * s);
    this.gCam.lookAt(0, spec.h * 0.45, 0);
    this.gRenderer.render(this.gScene, this.gCam);
  }

  applySkyPalette(skyIdx: number): void {
    const pal: SkyPalette = SKY_PALETTES[skyIdx as keyof typeof SKY_PALETTES];
    this.lastSky = skyIdx;
    this.skyMat.uniforms.uZenith.value.set(pal.zenith);
    this.skyMat.uniforms.uMid.value.set(pal.mid);
    this.skyMat.uniforms.uHorizon.value.set(pal.horizon);
    this.skyMat.uniforms.uSunCol.value.set(pal.sun);
    this.skyMat.uniforms.uSunDir.value.set(...pal.sunPos).normalize();
    this.skyMat.uniforms.uStripe.value = pal.sunStripe ? 1 : 0;
    this.skyMat.uniforms.uNight.value = pal.night ? 1 : 0;

    this.sunLight.color.set(pal.sunLight);
    this.sunLight.intensity = pal.sunIntensity;
    this.hemiLight.color.set(pal.hemiSky);
    this.hemiLight.groundColor.set(pal.hemiGround);
    this.hemiLight.intensity = pal.hemiIntensity;
    this.scene.fog = new THREE.Fog(pal.fog, pal.fogNear, pal.fogFar);
    this.inkMat.color.set(pal.ink);

    if (this.staticMatRefs.asphalt) this.staticMatRefs.asphalt.color.set(pal.asphalt);
    if (this.staticMatRefs.sidewalk) this.staticMatRefs.sidewalk.color.set(pal.sidewalk);
    if (this.staticMatRefs.grass) this.staticMatRefs.grass.color.set(pal.grass);
    this.waterMat.uniforms.uShallow.value.set(pal.waterShallow);
    this.waterMat.uniforms.uDeep.value.set(pal.waterDeep);
    this.waterMat.uniforms.uFoam.value.set(pal.night ? '#84c9ff' : '#fff9ee');

    // Refresh cloud tint
    this.cloudGroup.children.forEach((grp) => {
      grp.children.forEach((m) => {
        const mesh = m as THREE.Mesh;
        if (mesh.material !== this.inkMat && mesh.material instanceof THREE.MeshToonMaterial) {
          mesh.material.color.set(pal.cloudLit);
        }
      });
    });

    // Update building window textures for night vs day glow!
    for (const ref of this.staticMatRefs.towerMats) {
      ref.mat.map?.dispose();
      ref.mat.map = makeFacadeTexture(ref.base, ref.kind, pal.night, pal.ink);
      ref.mat.needsUpdate = true;
    }
  }

  resize(): void {
    const q = this.sim.save.quality;
    const dpr = min(devicePixelRatio || 1, q === 'ultra' ? 2 : q === 'high' ? 1.5 : 1);
    const w = innerWidth, h = innerHeight;
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(w, h, false);
    this.ovCanvas.width = Math.round(w * dpr);
    this.ovCanvas.height = Math.round(h * dpr);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  render(): void {
    const sim = this.sim;
    if (this.lastSky !== sim.save.sky) this.applySkyPalette(sim.save.sky);

    // Toggle comic ink outlines dynamically
    const showOut = sim.save.outlines;
    for (const o of this.outlinesGroup) o.visible = showOut;

    // Rebuild player car mesh if switched car or repainted!
    const pKey = `${sim.car.id}:${carColor(sim.car, sim.save)}`;
    if (pKey !== this.lastCarKey) {
      this.scene.remove(this.playerMesh);
      this.playerMesh = this.createComicCar(sim.car, carColor(sim.car, sim.save), !!sim.car.unit).g;
      this.scene.add(this.playerMesh);
      this.lastCarKey = pKey;
    }

    // Update animated shader uniforms & keep skyDome centered on player
    this.skyDome.position.set(sim.P.x, 0, -sim.P.z);
    this.skyMat.uniforms.uTime.value = sim.clock;
    this.waterMat.uniforms.uTime.value = sim.clock;
    this.cloudGroup.rotation.y = sim.clock * 0.008;
    this.lighthouseBeam.rotation.y = sim.clock * 0.7;
    this.lighthouseBeam.visible = sim.night() || sim.save.sky === 0 || sim.rain();

    // Update player & vehicle transforms (game +Z north -> Three.js -Z north, rotation.y = -a!)
    const placeCar = (obj: THREE.Object3D, v: { x: number; z: number; a: number; steer?: number }, isP = false) => {
      obj.position.set(v.x, 0, -v.z);
      obj.rotation.set(isP && sim.P.brake && sim.P.v > 2 ? 0.025 : 0, -v.a, isP ? sim.P.steer * 0.055 * min(1, abs(sim.P.v) / 20) : 0);
    };
    this.playerMesh.visible = sim.cam < 2;
    placeCar(this.playerMesh, sim.P, true);

    sim.traffic.forEach((t, i) => placeCar(this.trafficMeshes[i], t));
    sim.police.forEach((c, i) => {
      const pm = this.policeMeshes[i];
      placeCar(pm.g, c);
      const flash = c.active && sim.clock % 0.44 < 0.22;
      pm.red.color.set(c.active ? (flash ? '#ff243c' : '#551226') : '#8a1c2e');
      pm.blue.color.set(c.active ? (!flash ? '#29c4ff' : '#12296e') : '#1c428a');
    });
    sim.rivals.forEach((r, i) => { this.rivalMeshes[i].visible = !sim.run; placeCar(this.rivalMeshes[i], r); });
    sim.mob.forEach((m, i) => { this.mobMeshes[i].visible = !sim.run; placeCar(this.mobMeshes[i], m); });
    if (sim.duelist) {
      if (!this.duelistMesh) { this.duelistMesh = this.createComicCar(sim.cars[sim.duelist.index], sim.duelist.col).g; this.scene.add(this.duelistMesh); }
      this.duelistMesh.visible = true; placeCar(this.duelistMesh, sim.duelist);
    } else if (this.duelistMesh) this.duelistMesh.visible = false;

    // Signals
    const sigCols = ['#22ff99', '#ffc424', '#ff3847'];
    for (const s of this.signalMeshes) {
      const ns = sim.signalState(s.x, s.z, false), ew = sim.signalState(s.x, s.z, true);
      for (let i = 0; i < 3; i++) {
        s.ns[i].color.set(i === ns ? sigCols[i] : '#262336');
        s.ew[i].color.set(i === ew ? sigCols[i] : '#262336');
      }
    }

    // Beach balls & pedestrians
    sim.world.balls.forEach((b, i) => {
      const y = 0.68 + abs(sin(sim.clock * 3 + b.phase)) * (0.7 + b.boost * 3);
      this.ballMeshes[i].position.set(b.x, y, -b.z);
    });
    sim.world.people.forEach((p, i) => {
      const m = this.pedMeshes[i];
      m.visible = !(p.out > sim.clock) || p.knock > 0;
      m.position.set(p.x, p.ky, -p.z);
      m.rotation.z = p.knock > 0 ? (0.85 - p.knock) * 7 : 0;
    });

    // Gate marker
    const tgt = sim.target();
    if (tgt && !sim.job?.focus && !sim.job?.mark) {
      this.gateGroup.visible = true;
      this.gateGroup.position.set(tgt[0], 0, -tgt[1]);
      this.gateGroup.rotation.y = sim.clock * 0.4;
    } else this.gateGroup.visible = false;

    // Particles
    for (let i = 0; i < this.particlePool.length; i++) {
      const pm = this.particlePool[i];
      const p = sim.particles[i];
      if (!p) { pm.visible = false; continue; }
      pm.visible = true;
      pm.geometry = p.kind === 'spark' ? this.sparkGeo : this.puffGeo;
      pm.position.set(p.x, p.y, -p.z);
      const fade = 1 - p.life / p.max;
      pm.scale.setScalar(max(0.05, p.r * fade * 1.4));
      (pm.material as THREE.MeshBasicMaterial).color.set(p.color);
    }

    // Camera follow (clean Three.js orientation: +X east = screen-RIGHT, -Z north = forward!)
    const first = sim.cam >= 2;
    const a = first ? sim.P.a : sim.camYaw;
    const r = [8.4, 13.5, -0.5, 0.1][sim.cam];
    const h = [3.6, 6.2, sim.car.h * 0.96, sim.car.h * 0.9][sim.cam];
    const sx = sin(a), sz = cos(a);
    const shkX = sim.shake * 0.25 * sin(sim.clock * 85);
    const shkY = sim.shake * 0.22 * cos(sim.clock * 120);
    const camPos = toV(sim.P.x - sx * r + shkX, h + shkY, sim.P.z - sz * r);
    const lookAtPos = toV(sim.P.x + sx * (first ? 28 : 16), first ? h - 0.15 : 1.7, sim.P.z + sz * (first ? 28 : 16));
    this.camera.position.copy(camPos);
    this.camera.lookAt(lookAtPos);
    const targetFov = 55 + min(18, sim.speed() * 0.085) + (sim.P.sport ? 5 : 0);
    this.camera.fov += (targetFov - this.camera.fov) * 0.12;
    this.camera.updateProjectionMatrix();

    // Follow player with directional shadow camera
    const pal = SKY_PALETTES[sim.save.sky];
    this.sunLight.position.set(sim.P.x + pal.sunPos[0] * 0.45, max(55, pal.sunPos[1] * 0.55), -sim.P.z + pal.sunPos[2] * 0.45);
    this.sunLight.target.position.set(sim.P.x, 0, -sim.P.z);

    this.renderer.render(this.scene, this.camera);
    this.drawComicOverlay();
  }

  // -------------------- Crisp 2D Comic Book Action Overlay --------------------
  private drawComicOverlay(): void {
    const g = this.ov, W = this.ovCanvas.width, H = this.ovCanvas.height;
    const sim = this.sim;
    g.clearRect(0, 0, W, H);

    // Subtle comic Ben-Day halftone corner frame
    if (sim.save.halftone) {
      g.fillStyle = sim.night() ? 'rgba(6,4,18,0.28)' : 'rgba(20,10,36,0.16)';
      const step = max(14, Math.round(W / 90));
      for (let y = 0; y < H; y += step) {
        for (let x = 0; x < W; x += step) {
          const dx = (x / W - 0.5) * 2, dy = (y / H - 0.5) * 2;
          const d = hypot(dx, dy);
          if (d < 1.02) continue;
          const rad = min(step * 0.34, (d - 1.02) * step * 0.55);
          g.beginPath(); g.arc(x, y, rad, 0, TAU); g.fill();
        }
      }
    }

    // Comic radial ink speed lines above 125 km/h!
    const km = sim.speed();
    if (km > 125 && sim.mode === 'playing') {
      const a = min(0.75, (km - 125) / 110);
      g.save();
      g.strokeStyle = `rgba(255,250,235,${a * 0.7})`;
      g.lineWidth = max(2, W * 0.0022);
      g.beginPath();
      for (let i = 0; i < 22; i++) {
        const ang = ((i * 1.97 + sim.clock * 5.2) % TAU);
        const r0 = max(W, H) * (0.36 + ((i * 0.13) % 0.12));
        const r1 = max(W, H) * 0.65;
        g.moveTo(W / 2 + cos(ang) * r0, H / 2 + sin(ang) * r0);
        g.lineTo(W / 2 + cos(ang) * r1, H / 2 + sin(ang) * r1);
      }
      g.stroke();
      g.restore();
    }

    // Stylized comic rain streaks
    if (sim.rain()) {
      g.save();
      g.strokeStyle = 'rgba(210,235,255,0.48)';
      g.lineWidth = 2;
      g.beginPath();
      for (let i = 0; i < 150; i++) {
        const rx = ((879 * i + sim.clock * 120) % W + W) % W;
        const ry = ((sin(i * 322) * H + sim.clock * H * 1.55) % H + H) % H;
        g.moveTo(rx, ry); g.lineTo(rx - 5, ry + H * (0.018 + (i % 4) * 0.005));
      }
      g.stroke();
      g.restore();
    }

    // Cockpit steering wheel (cam === 3)
    if (sim.cam === 3) {
      g.fillStyle = '#141024';
      g.fillRect(0, H * 0.72, W, H * 0.28);
      g.strokeStyle = '#ff9f1c'; g.lineWidth = 4;
      g.beginPath(); g.moveTo(0, H * 0.72); g.lineTo(W, H * 0.72); g.stroke();
      const r = min(H * 0.22, W * 0.22), ux = W * 0.48, uy = H * 0.96;
      g.save(); g.translate(ux, uy); g.rotate(sim.P.steer * 1.4);
      g.strokeStyle = '#080712'; g.lineWidth = r * 0.16;
      g.beginPath(); g.arc(0, 0, r, 0, TAU); g.stroke();
      g.strokeStyle = '#393352'; g.lineWidth = r * 0.09;
      g.beginPath(); g.moveTo(-r, 0); g.lineTo(r, 0); g.stroke();
      g.fillStyle = '#ffbe0b'; g.fillRect(-r * 0.07, -r * 1.07, r * 0.14, r * 0.18);
      g.restore();
    }

    // Comic flash & pursuit border
    if (sim.flash > 0) {
      g.fillStyle = `rgba(255,250,235,${sim.flash})`;
      g.fillRect(0, 0, W, H);
    }
    if (sim.heat) {
      const col = sim.bust > 0 || sim.clock % 0.8 < 0.4 ? 'rgba(255,36,68,' : 'rgba(38,148,255,';
      const gr = g.createLinearGradient(0, 0, 0, H * 0.22);
      gr.addColorStop(0, col + '0.45)'); gr.addColorStop(1, col + '0)');
      g.fillStyle = gr; g.fillRect(0, 0, W, H * 0.22);
    }

    // Floating Comic Pop-Art Onomatopoeia ("POW!", "SKRRT!", "BEEP!", "BOING!")
    for (const pp of sim.popups) {
      const v = toV(pp.x, pp.y, pp.z).project(this.camera);
      if (v.z > 1) continue;
      const sx = (v.x * 0.5 + 0.5) * W, sy = (-v.y * 0.5 + 0.5) * H;
      const k = pp.life / pp.max;
      const sc = k < 0.2 ? 0.5 + k * 4.5 : 1.4 - (k - 0.2) * 0.45;
      const alpha = k > 0.65 ? 1 - (k - 0.65) / 0.35 : 1;
      g.save();
      g.translate(sx, sy); g.rotate(pp.rot); g.scale(sc, sc); g.globalAlpha = max(0, alpha);
      const fs = max(24, min(W, H) * 0.048);
      g.font = `italic 900 ${fs}px Impact, "Arial Black", sans-serif`;
      g.textAlign = 'center'; g.textBaseline = 'middle';
      g.lineWidth = fs * 0.22; g.strokeStyle = '#140c24'; g.lineJoin = 'round';
      g.strokeText(pp.text, 0, 0);
      g.fillStyle = pp.color; g.fillText(pp.text, 0, 0);
      g.restore();
    }

    // Target Waypoint Chevron
    const tgt = sim.target();
    if (tgt) {
      const da = ((atan2(tgt[0] - sim.P.x, tgt[1] - sim.P.z) - sim.P.a + 3 * PI) % TAU) - PI;
      const dx = max(0.1, min(0.9, 0.5 + da * 0.45)) * W;
      const dy = H * (W > H ? 0.2 : 0.26);
      const rr = min(W, H) * 0.025;
      g.save(); g.translate(dx, dy); g.rotate(da);
      g.fillStyle = '#ffcb2c'; g.strokeStyle = '#140c24'; g.lineWidth = 4;
      g.beginPath(); g.moveTo(0, -rr); g.lineTo(-rr, rr); g.lineTo(0, rr * 0.45); g.lineTo(rr, rr); g.closePath();
      g.fill(); g.stroke(); g.restore();
      const d = Math.round(hypot(sim.P.x - tgt[0], sim.P.z - tgt[1]));
      g.font = `italic 900 ${max(15, rr * 0.9)}px Impact, sans-serif`;
      g.textAlign = 'center'; g.strokeStyle = '#140c24'; g.lineWidth = 4;
      g.strokeText(`${d} m`, dx, dy + rr * 1.9);
      g.fillStyle = '#fff'; g.fillText(`${d} m`, dx, dy + rr * 1.9);
    }

    // Floating Comic Name Tags for visible rivals & mobsters
    const labels: VehicleEntity[] = sim.run ? (sim.duelist ? [sim.duelist] : []) : [...sim.rivals, ...sim.mob];
    for (const o of labels) {
      const d = hypot(o.x - sim.P.x, o.z - sim.P.z);
      if (d < 3 || d > 85 || !o.name) continue;
      const v = toV(o.x, (sim.cars[o.index]?.h || 1.4) + 1.1, o.z).project(this.camera);
      if (v.z > 1 || abs(v.x) > 1.05 || abs(v.y) > 1.05) continue;
      const sx = (v.x * 0.5 + 0.5) * W, sy = (-v.y * 0.5 + 0.5) * H;
      const fs = max(12, min(18, 220 / d));
      g.font = `italic 900 ${fs}px Impact, sans-serif`;
      const tw = g.measureText(o.name.toUpperCase()).width + 14;
      g.fillStyle = '#140c24'; g.fillRect(sx - tw / 2 + 2, sy - fs + 2, tw, fs * 1.35);
      g.fillStyle = o.gang != null ? CREW_COLORS[o.gang] : '#ff7ae6';
      g.fillRect(sx - tw / 2, sy - fs, tw, fs * 1.35);
      g.strokeStyle = '#140c24'; g.lineWidth = 2.5; g.strokeRect(sx - tw / 2, sy - fs, tw, fs * 1.35);
      g.fillStyle = '#140c24'; g.textAlign = 'center';
      g.fillText(o.name.toUpperCase(), sx, sy + 1);
    }
  }
}
