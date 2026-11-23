/** Engine On/Off: a synthesised hybrid-V6 hum using WebAudio only (no audio files). Off by default. */
let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let oscs: OscillatorNode[] = [];
let lfo: OscillatorNode | null = null;
let filter: BiquadFilterNode | null = null;
let on = false;

function build(): void {
  const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  ctx = new AC();
  master = ctx.createGain();
  master.gain.value = 0;
  filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.value = 520;
  filter.Q.value = 3;
  // V6 firing note at idle is ~ 3 pulses per revolution. Stack saw/square partials around that.
  const base = 62;
  const layers: [OscillatorType, number, number][] = [['sawtooth', 1, 0.5], ['sawtooth', 2.01, 0.28], ['square', 3.02, 0.12], ['triangle', 0.5, 0.4]];
  oscs = layers.map(([type, mult, g]) => {
    const o = ctx!.createOscillator();
    o.type = type;
    o.frequency.value = base * mult;
    const gain = ctx!.createGain();
    gain.gain.value = g;
    o.connect(gain).connect(filter!);
    o.start();
    return o;
  });
  // Cylinder roughness: slow LFO on the filter
  lfo = ctx.createOscillator();
  lfo.frequency.value = 9;
  const lfoGain = ctx.createGain();
  lfoGain.gain.value = 90;
  lfo.connect(lfoGain).connect(filter.frequency);
  lfo.start();
  filter.connect(master).connect(ctx.destination);
}

/** Rev with scroll speed (0..1). */
export function rev(amount: number): void {
  if (!on || !ctx || !filter) return;
  const a = Math.max(0, Math.min(1, amount));
  const t = ctx.currentTime;
  oscs.forEach((o, i) => o.frequency.setTargetAtTime(62 * [1, 2.01, 3.02, 0.5][i] * (1 + a * 1.8), t, 0.12));
  filter.frequency.setTargetAtTime(520 + a * 1400, t, 0.12);
  if (lfo) lfo.frequency.setTargetAtTime(9 + a * 30, t, 0.12);
}

export function initEngine(): void {
  const btn = document.getElementById('engine-toggle');
  const state = document.getElementById('engine-state');
  if (!btn) return;
  btn.addEventListener('click', async () => {
    on = !on;
    btn.setAttribute('aria-pressed', String(on));
    if (state) state.textContent = on ? 'On' : 'Off';
    if (on) {
      if (!ctx) build();
      await ctx!.resume();
      master!.gain.cancelScheduledValues(ctx!.currentTime);
      master!.gain.setTargetAtTime(0.16, ctx!.currentTime, 0.35);
    } else if (ctx && master) {
      master.gain.setTargetAtTime(0, ctx.currentTime, 0.2);
      window.setTimeout(() => { if (!on && ctx) void ctx.suspend(); }, 700);
    }
  });
  window.addEventListener('maxglaze:velocity', ((e: CustomEvent<number>) => rev(Math.min(1, Math.abs(e.detail) / 60))) as EventListener);
}
