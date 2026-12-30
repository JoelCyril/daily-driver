import { carColor, isOwned, tunedSpec } from './catalog';
import { CFG, CREW_COLORS, PAINTS, SEASON_NAMES, WEATHER_NAMES } from './config';
import type { ComicRenderer } from './renderer';
import { persistSave } from './save';
import type { CarSpec, SkyIndex } from './types';
import type { GameSim } from './sim';
import { coastX, LAGOON, ROUNDABOUT } from './world';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

export class GameUI {
  private sim: GameSim;
  private renderer: ComicRenderer;
  private page = '';
  private choiceId = 'gt';
  private choiceColor = '#f32e25';
  private dealer = -1;
  private brandFilter = -1;
  private catFilter = 'All';
  private sortMode = 'default';
  private searchTerm = '';
  private garageAngle = -0.7;
  private mapCache: HTMLCanvasElement | null = null;
  private rafPreview = 0;

  constructor(sim: GameSim, renderer: ComicRenderer) {
    this.sim = sim;
    this.renderer = renderer;
    this.sim.setPanelHandler((name) => this.openPanel(name));
    this.bindEvents();
    this.syncHome();
  }

  private filteredCars(): CarSpec[] {
    const q = this.searchTerm.toLowerCase().trim();
    const list = this.sim.cars.filter((c) => {
      if (this.dealer >= 0 && c.make !== this.dealer) return false;
      if (this.brandFilter >= 0 && c.make !== this.brandFilter) return false;
      if (this.catFilter === 'Owned' && !isOwned(c, this.sim.save)) return false;
      if (this.catFilter === 'Favorites' && !this.sim.save.favorites.includes(c.id)) return false;
      if (!['All', 'Owned', 'Favorites'].includes(this.catFilter) && c.group !== this.catFilter) return false;
      if (q && !`${this.sim.makes[c.make].name} ${c.name} ${c.type}`.toLowerCase().includes(q)) return false;
      return true;
    });
    if (this.sortMode === 'priceAsc') list.sort((a, b) => a.price - b.price);
    else if (this.sortMode === 'priceDesc') list.sort((a, b) => b.price - a.price);
    else if (this.sortMode === 'speedDesc') list.sort((a, b) => b.top - a.top);
    else if (this.sortMode === 'fav') list.sort((a, b) => Number(this.sim.save.favorites.includes(b.id)) - Number(this.sim.save.favorites.includes(a.id)));
    return list;
  }

  syncHome(): void {
    $('homeCar').textContent = this.sim.car.name;
    $('homeWeather').textContent = WEATHER_NAMES[this.sim.save.sky];
    $('soundBtn').textContent = this.sim.save.muted ? '🔇' : '🔊';
    document.body.classList.toggle('touchOn', this.sim.save.touch);
    document.body.classList.toggle('sliderOn', this.sim.save.sliderSteer);
  }

  showScreen(next: 'home' | 'playing' | 'panel'): void {
    this.sim.mode = next;
    $('home').hidden = next !== 'home';
    $('hud').hidden = next !== 'playing';
    $('modal').hidden = next !== 'panel';
    if (next !== 'panel') cancelAnimationFrame(this.rafPreview);
    this.syncHome();
  }

  closePanel(): void {
    if (this.page === 'busted') return;
    if (this.page === 'result') { this.sim.run = null; this.sim.duelist = null; }
    this.page = '';
    this.showScreen('playing');
  }

  openPanel(name: string, keepScroll = false): void {
    const sim = this.sim;
    this.page = name;
    this.showScreen('panel');
    const panel = $('panel');
    const closeHtml = name === 'busted' ? '' : `<button class="closeBtn" data-do="close">✕</button>`;
    let title = '', body = '';

    if (name === 'garage') {
      if (!keepScroll) {
        this.choiceId = sim.car.id;
        this.choiceColor = carColor(sim.car, sim.save);
        this.dealer = -1; this.brandFilter = -1; this.catFilter = 'All'; this.searchTerm = '';
      }
      const list = this.filteredCars();
      let spec = list.find((c) => c.id === this.choiceId) || list[0] || sim.car;
      this.choiceId = spec.id;
      const owned = isOwned(spec, sim.save);
      const fav = sim.save.favorites.includes(spec.id);
      const ts = tunedSpec(spec, sim.save);
      const dmgCost = spec.id === sim.car.id && sim.P.damage > 0.02 ? Math.round(sim.P.damage * CFG.repairMaxCost) : 0;
      const effRep = sim.save.cash >= dmgCost ? dmgCost : 0;
      const tuneBtn = (k: 'eng' | 'brk' | 'han', lbl: string) => {
        const lv = (sim.save.tunes[spec.id] || {})[k] || 0;
        const nextP = lv < 3 ? CFG.tunePrices[lv] : 0;
        return `<button class="comicBtn" data-do="tune_${k}" ${!owned || lv >= 3 ? 'disabled' : ''}>${lbl}<br><small>${'●'.repeat(lv)}${'○'.repeat(3 - lv)} ${!owned ? 'LOCK' : lv >= 3 ? 'MAX' : '$' + nextP}</small></button>`;
      };
      title = this.dealer < 0 ? 'Garage' : sim.makes[this.dealer].name;
      body = `
        <div class="filters">
          <select id="fBrand"><option value="-1">All makes</option>${sim.makes.map((m) => `<option value="${m.id}" ${m.id === this.brandFilter ? 'selected' : ''}>${m.name}</option>`).join('')}</select>
          <select id="fCat">${['All', 'Favorites', 'Owned', 'City', 'Sport', 'SUVs', 'Utility', 'Taxi', 'Police'].map((k) => `<option ${k === this.catFilter ? 'selected' : ''}>${k}</option>`).join('')}</select>
          <select id="fSort"><option value="default" ${this.sortMode === 'default' ? 'selected' : ''}>Default</option><option value="fav" ${this.sortMode === 'fav' ? 'selected' : ''}>Favorites</option><option value="priceAsc" ${this.sortMode === 'priceAsc' ? 'selected' : ''}>Price ↑</option><option value="priceDesc" ${this.sortMode === 'priceDesc' ? 'selected' : ''}>Price ↓</option><option value="speedDesc" ${this.sortMode === 'speedDesc' ? 'selected' : ''}>Top Speed</option></select>
          <input id="fSearch" type="search" placeholder="Search..." value="${this.searchTerm}" />
        </div>
        <select id="fModel">${list.map((c) => `<option value="${c.id}" ${c.id === spec.id ? 'selected' : ''}>${sim.save.favorites.includes(c.id) ? '★ ' : ''}${sim.makes[c.make].name} ${c.name} · ${isOwned(c, sim.save) ? 'Owned' : '$' + c.price}</option>`).join('')}</select>
        <canvas id="garageCanvas" width="820" height="365"></canvas>
        <div class="row">
          <button class="comicBtn" data-do="prevCar">◀</button>
          <div class="row"><strong style="font:italic 900 22px Impact,sans-serif">${spec.name}</strong><button class="favBtn ${fav ? 'on' : ''}" data-do="fav">${fav ? '★' : '☆'}</button></div>
          <button class="comicBtn" data-do="nextCar">▶</button>
        </div>
        <div id="swatches">${PAINTS.map((c) => `<button style="background:${c}" class="${c === this.choiceColor ? 'sel' : ''}" data-paint="${c}"></button>`).join('')}</div>
        <div class="specs">
          <div><b>${ts.top}</b><small>km/h top</small></div>
          <div><b>${ts.acc}</b><small>m/s² acc</small></div>
          <div><b>${Math.round(ts.turn * 40)}%</b><small>handling</small></div>
        </div>
        ${owned ? `<div class="grid3">${tuneBtn('eng', 'Engine')}${tuneBtn('brk', 'Grip')}${tuneBtn('han', 'Steer')}</div>` : ''}
        <div class="row" style="margin-top:8px"><small>${list.findIndex((c) => c.id === spec.id) + 1} / ${list.length} • ${spec.type}</small><b style="color:var(--gold);font-size:18px">$${sim.save.cash}</b></div>
        ${owned
          ? `<button class="comicBtn primary" data-do="equip">${dmgCost > 0 ? `Paint & Repair ($${effRep})` : 'Select & Drive'}</button>`
          : sim.save.cash >= spec.price
            ? `<button class="comicBtn primary" data-do="equip">Buy for $${spec.price} & Drive</button>`
            : `<p style="text-align:center;margin-top:8px">Need $${spec.price - sim.save.cash} more to buy.</p>`}
        ${!owned ? `<div class="grid2"><button class="comicBtn" data-do="testDrive">Test Drive (${CFG.testDriveSecs}s)</button><button class="comicBtn" data-do="events">Events</button></div>` : ''}`;
    } else if (name === 'settings') {
      title = 'Settings';
      body = `
        <div class="grid2">
          <button class="comicBtn ${!sim.save.muted ? 'active' : ''}" data-do="mute">${sim.save.muted ? 'Sound OFF' : 'Sound ON'}</button>
          <button class="comicBtn ${sim.save.outlines ? 'active' : ''}" data-do="outlines">Ink Outlines ${sim.save.outlines ? 'ON' : 'OFF'}</button>
          <button class="comicBtn ${sim.save.halftone ? 'active' : ''}" data-do="halftone">Halftone Dots ${sim.save.halftone ? 'ON' : 'OFF'}</button>
          <button class="comicBtn" data-do="quality">Quality: ${sim.save.quality.toUpperCase()}</button>
          <button class="comicBtn ${sim.save.chaos ? 'active' : ''}" data-do="chaos">Chaos Mode ${sim.save.chaos ? 'ON' : 'OFF'}</button>
          <button class="comicBtn" data-do="weather">Sky: ${WEATHER_NAMES[sim.save.sky]}</button>
          <button class="comicBtn" data-do="touch">Touch UI ${sim.save.touch ? 'ON' : 'OFF'}</button>
          <button class="comicBtn" data-do="sliderSteer">Steer Slider ${sim.save.sliderSteer ? 'ON' : 'OFF'}</button>
          <button class="comicBtn" data-do="autoGas">Auto Gas ${sim.save.autoGas ? 'ON' : 'OFF'}</button>
          <button class="comicBtn" data-do="season">${SEASON_NAMES[sim.save.season]}</button>
        </div>
        <div class="sliders">
          <label>Master<input type="range" min="0" max="100" value="${Math.round(sim.save.vol.master * 100)}" data-vol="master"><span>${Math.round(sim.save.vol.master * 100)}%</span></label>
          <label>Engine<input type="range" min="0" max="100" value="${Math.round(sim.save.vol.engine * 100)}" data-vol="engine"><span>${Math.round(sim.save.vol.engine * 100)}%</span></label>
          <label>SFX<input type="range" min="0" max="100" value="${Math.round(sim.save.vol.sfx * 100)}" data-vol="sfx"><span>${Math.round(sim.save.vol.sfx * 100)}%</span></label>
        </div>
        <button class="comicBtn primary" data-do="close">Done</button>`;
    } else if (name === 'weather') {
      title = 'Sky & Weather';
      body = `<div class="grid2">${WEATHER_NAMES.map((w, i) => `<button class="comicBtn ${sim.save.sky === i ? 'active' : ''}" data-sky="${i}">${w}</button>`).join('')}</div>
        <div class="grid2"><button class="comicBtn" data-do="season">${SEASON_NAMES[sim.save.season]}</button><button class="comicBtn ${sim.save.autoWeather ? 'active' : ''}" data-do="autoWeather">Auto Weather</button></div>
        <button class="comicBtn primary" data-do="close">Done</button>`;
    } else if (name === 'events') {
      title = 'Events';
      body = sim.world.events.map((e, i) => `
        <div class="card"><h3>${e.name}</h3><p>${e.desc} • ${e.time}s</p>
        <div class="grid2"><button class="comicBtn" data-race="${i}">Solo • $${e.pay}</button><button class="comicBtn active" data-duel="${i}">Duel • $${e.pay * 2}</button></div></div>`).join('');
    } else if (name === 'jobs') {
      const fare = sim.world.trips[sim.save.trips % sim.world.trips.length];
      title = 'Driving Jobs';
      body = `
        <div class="card"><h3>Taxi Shift • $${fare.pay}</h3><p>${fare.person}: ${fare.from} → ${fare.to}</p><button class="comicBtn primary" data-do="taxi">Take Fare</button></div>
        <div class="card"><h3>Police Patrol • $${CFG.patrolPay}</h3><p>Track a speeding rival within 28 m for 2 seconds.</p><button class="comicBtn primary" data-do="patrol">Start Patrol</button></div>
        <div class="card"><h3>Crew Contracts (${Object.keys(sim.save.contracts).length}/12)</h3><p>Story missions across Velvet Club, Night Owls & Iron Coast.</p><button class="comicBtn primary" data-do="missions">Open Contracts</button></div>`;
    } else if (name === 'missions') {
      title = 'Crew Contracts';
      body = sim.world.contracts.map((c) => `
        <div class="card"><h3>${sim.save.contracts[c.i] ? '✓ ' : ''}${c.title} • $${c.pay}</h3>
        <p>${c.gang} • ${c.name} • ${c.task} (${c.time}s)</p><p>${c.info}</p>
        <button class="comicBtn primary" data-contract="${c.i}">Start Contract</button></div>`).join('');
    } else if (name === 'map') {
      title = 'City Map';
      body = `<canvas id="bigmap" width="650" height="650"></canvas>
        <div class="grid2"><button class="comicBtn" data-do="goCorniche">Solara Corniche</button><button class="comicBtn" data-do="goDowntown">Downtown</button><button class="comicBtn" data-do="goJail">City Jail</button><button class="comicBtn" data-do="goRoundabout">Grand Roundabout</button></div>
        <button class="comicBtn primary" data-do="close">Resume</button>`;
    } else if (name === 'pause') {
      title = 'Paused';
      body = `<div class="specs"><div><b>${sim.save.peak}</b><small>km/h best</small></div><div><b>$${sim.save.cash}</b><small>cash</small></div><div><b>$${sim.save.fines}</b><small>fines</small></div></div>
        <button class="comicBtn primary" data-do="close">Resume Drive</button>
        <div class="grid2"><button class="comicBtn" data-do="garage">Garage</button><button class="comicBtn" data-do="events">Events</button><button class="comicBtn" data-do="jobs">Jobs</button><button class="comicBtn" data-do="map">Map</button><button class="comicBtn" data-do="weather">Sky</button><button class="comicBtn" data-do="settings">Settings</button><button class="comicBtn" data-do="help">Controls</button><button class="comicBtn" data-do="home">Main Menu</button></div>`;
    } else if (name === 'help') {
      title = 'Controls';
      body = `<div class="guide">
        <kbd>W A S D / Arrows</kbd><span>Drive, brake & reverse</span>
        <kbd>Space / Shift</kbd><span>Drift / Boost</span>
        <kbd>C / H</kbd><span>Camera / Horn</span>
        <kbd>E / Tab</kbd><span>Garage / City Map</span>
        <kbd>T / G / J</kbd><span>Weather / Events / Jobs</span>
        <kbd>P / Esc</kbd><span>Pause / Resume</span>
      </div><p style="font-size:13px">Full Gamepad API support included. Toggle Comic Outlines, Halftone Dots, and Chaos Mode in Settings.</p>
      <button class="comicBtn primary" data-do="close">Got it!</button>`;
    } else if (name === 'result' && sim.run) {
      title = sim.run.result || 'Done';
      body = `<div class="card"><h3>${sim.world.events[sim.run.i].name}</h3><p>Time: ${sim.run.t.toFixed(2)}s ${sim.run.record ? '• NEW BEST!' : ''}</p><h2 style="margin:8px 0">+$${sim.run.pay || 0}</h2></div>
        <button class="comicBtn primary" data-do="close">Free Drive</button>`;
    } else if (name === 'receipt' && sim.receipt) {
      title = sim.receipt.title;
      body = `<div class="card"><h3>${sim.receipt.detail}</h3><h2 style="margin:8px 0">+$${sim.receipt.pay}</h2></div>
        <button class="comicBtn primary" data-do="close">Continue</button>`;
    } else if (name === 'busted') {
      title = 'BUSTED!';
      body = `<p>Booked at City Jail. Your cash and cars are safe!</p><button class="comicBtn primary" data-do="goJail">Release at Jail</button>`;
    }

    panel.innerHTML = `<h2>${title}</h2>${closeHtml}${body}`;
    if (!keepScroll) panel.scrollTop = 0;

    if (name === 'garage') {
      this.wireGarage();
      const cv = $('garageCanvas') as HTMLCanvasElement;
      const spec = sim.cars.find((c) => c.id === this.choiceId) || sim.car;
      let drag: number | null = null;
      cv.onpointerdown = (e) => { cv.setPointerCapture(e.pointerId); drag = e.clientX; };
      cv.onpointermove = (e) => { if (drag !== null) { this.garageAngle += (e.clientX - drag) * 0.014; drag = e.clientX; } };
      cv.onlostpointercapture = () => { drag = null; };
      const spin = () => {
        if (this.page !== 'garage') return;
        if (drag === null) this.garageAngle += 0.008;
        this.renderer.renderGaragePreview(cv, spec, this.choiceColor, this.garageAngle);
        this.rafPreview = requestAnimationFrame(spin);
      };
      spin();
    }
    if (name === 'settings') {
      panel.querySelectorAll<HTMLInputElement>('[data-vol]').forEach((inp) => {
        inp.oninput = () => {
          const k = inp.dataset.vol as 'master' | 'engine' | 'sfx';
          sim.save.vol[k] = Number(inp.value) / 100;
          inp.nextElementSibling!.textContent = `${inp.value}%`;
          persistSave(sim.save);
        };
      });
    }
    if (name === 'map') this.drawMap(true);
  }

  private wireGarage(): void {
    const refresh = () => this.openPanel('garage', true);
    ($('fBrand') as HTMLSelectElement).onchange = (e) => { this.brandFilter = Number((e.target as HTMLSelectElement).value); refresh(); };
    ($('fCat') as HTMLSelectElement).onchange = (e) => { this.catFilter = (e.target as HTMLSelectElement).value; refresh(); };
    ($('fSort') as HTMLSelectElement).onchange = (e) => { this.sortMode = (e.target as HTMLSelectElement).value; refresh(); };
    ($('fModel') as HTMLSelectElement).onchange = (e) => {
      this.choiceId = (e.target as HTMLSelectElement).value;
      const c = this.sim.cars.find((m) => m.id === this.choiceId);
      if (c) this.choiceColor = carColor(c, this.sim.save);
      refresh();
    };
    const fs = $('fSearch') as HTMLInputElement;
    fs.oninput = () => {
      const pos = fs.selectionStart ?? fs.value.length;
      this.searchTerm = fs.value;
      refresh();
      const n = $('fSearch') as HTMLInputElement | null;
      if (n) { n.focus(); n.setSelectionRange(pos, pos); }
    };
  }

  private getMapCache(): HTMLCanvasElement {
    if (this.mapCache) return this.mapCache;
    const sz = 720, c = document.createElement('canvas');
    c.width = c.height = sz;
    const mc = c.getContext('2d')!, cr = sz / 2, ck = cr / 675;
    mc.fillStyle = '#12335c'; mc.fillRect(0, 0, sz, sz);
    mc.save(); mc.translate(cr, cr); mc.scale(ck, -ck);
    // Landmass + curved east beach border
    mc.beginPath(); mc.moveTo(-660, -560);
    for (let z = -560; z <= 560; z += 24) mc.lineTo(coastX(z), z);
    mc.lineTo(-660, 560); mc.closePath();
    mc.fillStyle = '#251e3d'; mc.fill();
    mc.beginPath();
    for (let z = -560; z <= 560; z += 24) { const x = coastX(z); if (z === -560) mc.moveTo(x, z); else mc.lineTo(x, z); }
    mc.lineWidth = 18; mc.strokeStyle = '#f2cc80'; mc.stroke();
    // Lagoon
    mc.fillStyle = '#22a3bf'; mc.beginPath(); mc.ellipse(LAGOON.x, LAGOON.z, LAGOON.rx, LAGOON.rz, 0, 0, Math.PI * 2); mc.fill();
    // Roads
    mc.lineCap = 'round'; mc.lineJoin = 'round';
    for (const e of this.sim.world.roadSegs) {
      mc.beginPath(); mc.moveTo(e.pts[0].x, e.pts[0].z);
      for (let s = 1; s < e.pts.length; s++) mc.lineTo(e.pts[s].x, e.pts[s].z);
      mc.strokeStyle = e.kind === 'hwy' ? '#8c94bf' : e.kind === 'diag' ? '#ff9945' : '#58527d';
      mc.lineWidth = e.hw * 2; mc.stroke();
    }
    mc.fillStyle = '#36a868'; mc.beginPath(); mc.arc(ROUNDABOUT.x, ROUNDABOUT.z, ROUNDABOUT.inner - 2, 0, Math.PI * 2); mc.fill();
    mc.fillStyle = '#ff4757'; mc.fillRect(this.sim.world.jailPos.x - 19, this.sim.world.jailPos.z - 15, 38, 30);
    mc.fillStyle = '#ffe866'; mc.beginPath(); mc.arc(this.sim.world.lighthousePos.x, this.sim.world.lighthousePos.z, 14, 0, Math.PI * 2); mc.fill();
    for (const b of this.sim.makes) {
      mc.fillStyle = b.major ? '#ffcb2c' : '#29d8ff';
      mc.fillRect(b.x - 11, b.z - 11, 22, 22);
    }
    mc.restore();
    this.mapCache = c;
    return c;
  }

  drawMap(big: boolean): void {
    const el = $(big ? 'bigmap' : 'mini') as HTMLCanvasElement | null;
    if (!el) return;
    const m = el.getContext('2d')!, r = el.width / 2, k = big ? r / 675 : r / 205;
    const st = this.getMapCache(), sc = st.width / 2, sk = sc / 675;
    m.save();
    m.fillStyle = '#12335c'; m.fillRect(0, 0, r * 2, r * 2);
    m.translate(r, r);
    if (big) m.drawImage(st, -r, -r, r * 2, r * 2);
    else {
      m.save(); m.scale(k, -k); m.rotate(this.sim.P.a); m.translate(-this.sim.P.x, -this.sim.P.z);
      m.scale(1 / sk, -1 / sk); m.drawImage(st, -sc, -sc); m.restore();
    }
    m.scale(k, -k);
    if (!big) { m.rotate(this.sim.P.a); m.translate(-this.sim.P.x, -this.sim.P.z); }
    const dot = (x: number, z: number, col: string, rad: number) => {
      m.fillStyle = col; m.beginPath(); m.arc(x, z, rad / k, 0, Math.PI * 2); m.fill();
    };
    for (const t of this.sim.traffic) dot(t.x, t.z, '#e8e4f5', 2.5);
    for (const c of this.sim.police) dot(c.x, c.z, c.sees ? '#ff3847' : c.active ? '#ffcb2c' : '#29aaff', c.active ? 6.5 : 4.5);
    for (const rv of this.sim.rivals) dot(rv.x, rv.z, '#ff66e7', 5.5);
    for (const mb of this.sim.mob) dot(mb.x, mb.z, CREW_COLORS[mb.gang || 0], 4.5);
    const tgt = this.sim.target();
    if (tgt) {
      m.strokeStyle = '#ffcb2c'; m.lineWidth = 4 / k; m.setLineDash([8 / k, 6 / k]);
      m.beginPath(); m.moveTo(this.sim.P.x, this.sim.P.z); m.lineTo(tgt[0], tgt[1]); m.stroke(); m.setLineDash([]);
      dot(tgt[0], tgt[1], '#ffcb2c', 9);
    }
    // Player arrow
    m.translate(this.sim.P.x, this.sim.P.z); m.rotate(-this.sim.P.a); m.scale(1 / k, 1 / k);
    m.beginPath(); m.moveTo(0, 18); m.lineTo(-12, -12); m.lineTo(0, -6); m.lineTo(12, -12); m.closePath();
    m.fillStyle = '#fff'; m.fill(); m.strokeStyle = '#140c24'; m.lineWidth = 3; m.stroke();
    m.restore();
  }

  updateHud(): void {
    const sim = this.sim;
    const [limit, zName] = sim.world.zone(sim.P.x, sim.P.z);
    $('zoneLbl').textContent = zName;
    $('limitSign').textContent = String(limit);
    $('funds').textContent = `$${sim.save.cash}`;
    $('km').textContent = String(sim.speed());
    $('km').style.color = !sim.run && !sim.job && sim.speed() > limit ? '#ff4757' : '#fff';
    $('gear').textContent = sim.gear();
    $('rpmBar').style.width = `${14 + Math.min(86, (sim.speed() % 35) * 2.3 + sim.speed() * 0.08)}%`;
    $('clockLbl').textContent = `${String(Math.floor(sim.hour)).padStart(2, '0')}:${String(Math.floor((sim.hour % 1) * 60)).padStart(2, '0')} • ${WEATHER_NAMES[sim.save.sky]}`;
    $('taskText').textContent = sim.run
      ? `${sim.world.events[sim.run.i].name} • ${sim.run.n}/${sim.world.events[sim.run.i].points.length}`
      : sim.job
        ? (sim.job.title || (sim.job.type === 'taxi' ? `Taxi: ${sim.job.person}` : 'Police Patrol'))
        : 'Events';

    $('heatBox').hidden = !sim.heat;
    if (sim.heat) {
      $('stars').textContent = '★'.repeat(sim.heat) + '☆'.repeat(5 - sim.heat);
      $('pursuitTxt').textContent = sim.bust > 0 ? 'BUSTING!' : `${sim.dispatch.phase || 'PURSUIT'} • ${Math.ceil(sim.escapeDelay() - sim.escapeTime)}s`;
      $('escapeBar').style.width = `${100 * (sim.bust > 0 ? sim.bust / 3 : sim.escapeTime / sim.escapeDelay())}%`;
    }

    const dmg = Math.round(sim.P.damage * 100);
    $('dmgChip').hidden = dmg < 5;
    if (dmg >= 5) { $('dmgPct').textContent = `${dmg}%`; $('dmgBar').style.width = `${dmg}%`; }

    $('testPill').hidden = !sim.testDrive;
    if (sim.testDrive) $('testPill').textContent = `Test Drive • ${Math.ceil(sim.testDrive.left)}s`;

    const near = sim.nearestDealer();
    $('nearBtn').hidden = !!sim.run || !!sim.job || !!sim.heat || !near;
    if (near) $('nearBtn').textContent = `Enter ${near.name} Showroom`;

    $('notice').textContent = sim.news;
    $('notice').style.opacity = sim.clock < sim.newsUntil ? '1' : '0';
    this.drawMap(false);
  }

  private act(id: string): void {
    const sim = this.sim;
    sim.audio.init(sim.save);
    if (id === 'drive') { this.showScreen('playing'); sim.notify('WASD / Arrows to drive • Tab for map', 3); return; }
    if (id === 'close') { this.closePanel(); return; }
    if (id === 'home') { this.page = ''; this.showScreen('home'); return; }
    if (['garage', 'settings', 'weather', 'events', 'jobs', 'missions', 'map', 'pause', 'help'].includes(id)) {
      this.openPanel(id); return;
    }
    if (id === 'mute') { sim.save.muted = !sim.save.muted; persistSave(sim.save); this.syncHome(); if (this.page) this.openPanel(this.page, true); return; }
    if (id === 'outlines') { sim.save.outlines = !sim.save.outlines; persistSave(sim.save); this.openPanel('settings', true); return; }
    if (id === 'halftone') { sim.save.halftone = !sim.save.halftone; persistSave(sim.save); this.openPanel('settings', true); return; }
    if (id === 'chaos') { sim.save.chaos = !sim.save.chaos; persistSave(sim.save); this.openPanel('settings', true); return; }
    if (id === 'quality') {
      const qs: Array<'ultra' | 'high' | 'balanced'> = ['ultra', 'high', 'balanced'];
      sim.save.quality = qs[(qs.indexOf(sim.save.quality) + 1) % qs.length];
      persistSave(sim.save); this.renderer.resize(); this.openPanel('settings', true); return;
    }
    if (id === 'touch') { sim.save.touch = !sim.save.touch; persistSave(sim.save); this.syncHome(); this.openPanel('settings', true); return; }
    if (id === 'sliderSteer') { sim.save.sliderSteer = !sim.save.sliderSteer; persistSave(sim.save); this.syncHome(); this.openPanel('settings', true); return; }
    if (id === 'autoGas') { sim.save.autoGas = !sim.save.autoGas; persistSave(sim.save); this.openPanel('settings', true); return; }
    if (id === 'autoWeather') { sim.save.autoWeather = !sim.save.autoWeather; persistSave(sim.save); this.openPanel('weather', true); return; }
    if (id === 'season') { sim.save.season = (sim.save.season + 1) % 4; persistSave(sim.save); this.openPanel(this.page, true); return; }
    if (id === 'camera') { sim.cam = (sim.cam + 1) % 4; sim.notify(['Chase', 'Wide', 'Hood', 'Cockpit'][sim.cam], 1.1); return; }
    if (id === 'taxi' || id === 'patrol') { sim.beginDuty(id); this.showScreen('playing'); return; }
    if (id === 'goCorniche') { const n = sim.world.nodeById['c2']; sim.warp(n.x, n.z, 0); this.closePanel(); return; }
    if (id === 'goDowntown') { const n = sim.world.nodeById['d0']; sim.warp(n.x, n.z, 0); this.closePanel(); return; }
    if (id === 'goJail') { sim.warp(sim.world.jailPos.x, sim.world.jailPos.z - 26, Math.PI / 2); this.page = ''; this.showScreen('playing'); return; }
    if (id === 'goRoundabout') { const n = sim.world.nodeById['rS']; sim.warp(n.x, n.z, 0); this.closePanel(); return; }
    if (id === 'prevCar' || id === 'nextCar') {
      const list = this.filteredCars();
      if (!list.length) return;
      const idx = list.findIndex((c) => c.id === this.choiceId);
      const nxt = list[(idx + (id === 'nextCar' ? 1 : -1) + list.length) % list.length];
      this.choiceId = nxt.id; this.choiceColor = carColor(nxt, sim.save);
      this.openPanel('garage', true); return;
    }
    if (id === 'fav') {
      const i = sim.save.favorites.indexOf(this.choiceId);
      if (i >= 0) sim.save.favorites.splice(i, 1); else sim.save.favorites.push(this.choiceId);
      persistSave(sim.save); this.openPanel('garage', true); return;
    }
    if (id.startsWith('tune_')) {
      const k = id.slice(5) as 'eng' | 'brk' | 'han';
      const cur = (sim.save.tunes[this.choiceId] || {})[k] || 0;
      const cost = CFG.tunePrices[cur];
      if (cur < 3 && sim.save.cash >= cost) {
        sim.save.cash -= cost;
        sim.save.tunes[this.choiceId] = { ...(sim.save.tunes[this.choiceId] || {}), [k]: cur + 1 };
        persistSave(sim.save); sim.audio.fx(sim.save, 'cash');
        this.openPanel('garage', true);
      }
      return;
    }
    if (id === 'testDrive') {
      const spec = sim.cars.find((c) => c.id === this.choiceId);
      if (!spec) return;
      sim.testDrive = { prevId: sim.save.carId, left: CFG.testDriveSecs };
      sim.equip(spec.id, true); this.closePanel(); sim.notify(`Test driving ${spec.name}!`, 2.5); return;
    }
    if (id === 'equip') {
      const spec = sim.cars.find((c) => c.id === this.choiceId);
      if (!spec) return;
      if (!isOwned(spec, sim.save)) {
        if (sim.save.cash < spec.price) return;
        sim.save.cash -= spec.price; sim.save.owned.push(spec.id); sim.audio.fx(sim.save, 'cash');
      } else if (spec.id === sim.car.id && sim.P.damage > 0.02) {
        const cost = Math.round(sim.P.damage * CFG.repairMaxCost);
        if (sim.save.cash >= cost) sim.save.cash -= cost;
        sim.P.damage = 0;
      }
      sim.save.paintById[spec.id] = this.choiceColor;
      sim.testDrive = null; sim.equip(spec.id, false); persistSave(sim.save); this.closePanel();
    }
  }

  private bindEvents(): void {
    document.addEventListener('click', (e) => {
      const t = (e.target as HTMLElement).closest('button');
      if (!t) { if (e.target === $('modal')) this.closePanel(); return; }
      if (t.dataset.do) this.act(t.dataset.do);
      else if (t.dataset.sky != null) { this.sim.setSky(Number(t.dataset.sky) as SkyIndex); this.openPanel('weather', true); }
      else if (t.dataset.paint) { this.choiceColor = t.dataset.paint; this.openPanel('garage', true); }
      else if (t.dataset.race != null) { this.sim.startEvent(Number(t.dataset.race), false); this.showScreen('playing'); }
      else if (t.dataset.duel != null) { this.sim.startEvent(Number(t.dataset.duel), true); this.showScreen('playing'); }
      else if (t.dataset.contract != null) { this.sim.beginContract(Number(t.dataset.contract)); this.showScreen('playing'); }
    });

    addEventListener('keydown', (e) => {
      if (e.altKey || e.ctrlKey || e.metaKey) return;
      const k = e.code;
      if (this.sim.mode === 'panel') {
        if (k === 'Escape' || k === 'KeyP' || (k === 'Tab' && this.page === 'map')) { e.preventDefault(); this.closePanel(); }
        return;
      }
      if (this.sim.mode === 'playing' && ['Tab', 'Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(k)) e.preventDefault();
      if (e.repeat) return;
      this.sim.keys[k] = true;
      if (this.sim.mode === 'home') {
        if (k === 'Enter') this.act('drive');
        return;
      }
      const cmd: Record<string, string> = {
        KeyP: 'pause', Escape: 'pause', Tab: 'map', KeyE: 'garage', KeyG: 'events', KeyJ: 'jobs',
        KeyC: 'camera', KeyM: 'mute',
      };
      if (cmd[k]) this.act(cmd[k]);
      else if (k === 'KeyT') { this.sim.setSky(((this.sim.save.sky + 1) % 6) as SkyIndex); this.sim.notify(WEATHER_NAMES[this.sim.save.sky]); }
      else if (k === 'KeyH') this.sim.horn();
      else if (k === 'KeyL') this.sim.lightsManual = !this.sim.lights();
    });
    addEventListener('keyup', (e) => { delete this.sim.keys[e.code]; });
    addEventListener('blur', () => { this.sim.keys = {}; this.sim.touches.clear(); });

    // Touch buttons
    document.querySelectorAll<HTMLElement>('[data-key]').forEach((b) => {
      b.onpointerdown = (e) => { e.preventDefault(); this.sim.audio.init(this.sim.save); b.setPointerCapture(e.pointerId); this.sim.touches.set(e.pointerId, b.dataset.key!); b.classList.add('pressed'); };
      b.onpointerup = b.onpointercancel = b.onlostpointercapture = (e) => { this.sim.touches.delete(e.pointerId); b.classList.remove('pressed'); };
    });

    // Touch steering slider
    const sl = $('steerSlider'), knob = $('steerKnob');
    let activeId: number | null = null;
    const setKnob = (e: PointerEvent) => {
      const r = sl.getBoundingClientRect();
      const u = Math.max(-1, Math.min(1, ((e.clientX - r.left) / r.width) * 2 - 1));
      this.sim.steerSlider = Math.abs(u) < 0.08 ? 0 : u;
      knob.style.left = `${50 + u * 36}%`;
    };
    sl.onpointerdown = (e) => { e.preventDefault(); this.sim.audio.init(this.sim.save); activeId = e.pointerId; sl.setPointerCapture(e.pointerId); setKnob(e); };
    sl.onpointermove = (e) => { if (e.pointerId === activeId) setKnob(e); };
    sl.onpointerup = sl.onpointercancel = sl.onlostpointercapture = (e) => { if (e.pointerId === activeId) { activeId = null; this.sim.steerSlider = 0; knob.style.left = '50%'; } };

    addEventListener('resize', () => this.renderer.resize());
  }
}
