import type { SaveData } from './types';

export class AudioEngine {
  private ac: AudioContext | null = null;
  private master: GainNode | null = null;
  private eng: OscillatorNode | null = null;
  private eng2: OscillatorNode | null = null;
  private motor: GainNode | null = null;
  private motor2: GainNode | null = null;
  private siren: OscillatorNode | null = null;
  private wail: GainNode | null = null;
  private hiss: GainNode | null = null;
  private lastGear = '';

  init(save: SaveData): void {
    try {
      if (this.ac) {
        if (this.ac.state === 'suspended') this.ac.resume();
        return;
      }
      const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ac = new Ctx();
      this.master = this.ac.createGain();
      this.master.gain.value = save.muted ? 0 : 0.34 * save.vol.master;
      this.master.connect(this.ac.destination);

      const channel = (type: OscillatorType | 'noise', hz: number): [AudioNode, GainNode] => {
        const ac = this.ac!;
        const vol = ac.createGain();
        const filter = ac.createBiquadFilter();
        vol.gain.value = 0;
        filter.frequency.value = hz;
        let src: AudioScheduledSourceNode;
        if (type === 'noise') {
          const bSrc = ac.createBufferSource();
          const buf = ac.createBuffer(1, ac.sampleRate, ac.sampleRate);
          const arr = buf.getChannelData(0);
          for (let i = 0; i < arr.length; i++) arr[i] = Math.random() * 2 - 1;
          bSrc.buffer = buf;
          bSrc.loop = true;
          src = bSrc;
        } else {
          const osc = ac.createOscillator();
          osc.type = type;
          src = osc;
        }
        src.connect(filter);
        filter.connect(vol);
        vol.connect(this.master!);
        src.start();
        return [src, vol];
      };

      const [e1, m1] = channel('sawtooth', 340);
      const [e2, m2] = channel('triangle', 680);
      const [s1, w1] = channel('triangle', 1100);
      const [, h1] = channel('noise', 2500);
      this.eng = e1 as OscillatorNode;
      this.eng2 = e2 as OscillatorNode;
      this.motor = m1;
      this.motor2 = m2;
      this.siren = s1 as OscillatorNode;
      this.wail = w1;
      this.hiss = h1;
    } catch {
      this.ac = null;
    }
  }

  mix(save: SaveData, playing: boolean, km: number, gear: string, isEV: boolean, slip: boolean, rain: boolean, heat: number, nearestCop: number, clock: number): void {
    if (!this.ac || !this.master || !this.eng || !this.eng2 || !this.motor || !this.motor2 || !this.siren || !this.wail || !this.hiss) return;
    const t = this.ac.currentTime;
    const to = (p: AudioParam, v: number, tc = 0.045) => p.setTargetAtTime(v, t, tc);
    const shiftDip = gear !== this.lastGear && km > 20 ? 0.74 : 1;
    this.lastGear = gear;
    to(this.master.gain, save.muted ? 0 : 0.34 * save.vol.master);
    const ev = save.vol.engine, sv = save.vol.sfx;
    to(this.motor.gain, playing ? (isEV ? 0.018 : 0.068 + km * 0.00048) * ev * shiftDip : 0, 0.04);
    to(this.motor2.gain, playing ? (isEV ? 0.046 + km * 0.00038 : 0.028 + km * 0.00024) * ev * shiftDip : 0, 0.04);
    to(this.eng.frequency, (isEV ? 140 + km * 2.6 : 44 + km * 0.32 + (km % 35) * 1.55) * shiftDip, 0.05);
    to(this.eng2.frequency, (isEV ? 280 + km * 5.2 : 88 + km * 0.64 + (km % 35) * 3.1) * shiftDip, 0.05);
    to(this.siren.frequency, 710 + Math.sin(clock * 6) * 220);
    to(this.wail.gain, playing && heat ? 0.18 * sv * Math.max(0, 1 - nearestCop / 145) : 0);
    to(this.hiss.gain, playing ? ((rain ? 0.11 : 0) + (slip ? 0.24 : 0) + km * 0.00026) * sv : 0);
  }

  fx(save: SaveData, kind: 'cash' | 'radar' | 'crash' | 'horn' | 'ball' | 'drift', intensity = 1): void {
    if (!this.ac || !this.master || save.muted) return;
    const tbl: Record<string, [number, number, number, OscillatorType, number]> = {
      cash: [680, 1220, 0.18, 'sine', 0.18],
      radar: [1300, 460, 0.22, 'sine', 0.18],
      crash: [110 + intensity * 45, 26, 0.18 + intensity * 0.22, 'sawtooth', 0.16 + intensity * 0.32],
      horn: [335, 330, 0.42, 'square', 0.14],
      ball: [260, 580, 0.14, 'sine', 0.2],
      drift: [180, 240, 0.12, 'triangle', 0.1],
    };
    const [f0, f1, dur, type, gv] = tbl[kind];
    const t = this.ac.currentTime;
    const o = this.ac.createOscillator();
    const vol = this.ac.createGain();
    o.type = type;
    o.frequency.value = f0;
    o.frequency.exponentialRampToValueAtTime(f1, t + dur);
    vol.gain.value = gv * save.vol.sfx;
    vol.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(vol);
    vol.connect(this.master);
    o.start();
    o.stop(t + dur);
  }
}
