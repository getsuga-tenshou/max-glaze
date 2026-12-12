import { reduced, rollTo } from './util';

interface P { x: number; y: number; vx: number; vy: number; r: number; life: number; max: number; tone: number }
interface Pt { x: number; y: number }

/** "Do a donut": draw a full circle without releasing to trigger a tyre-smoke burst and the live win counter. */
export function initDonut(): void {
  const canvas = document.getElementById('donut-canvas') as HTMLCanvasElement | null;
  const zone = document.getElementById('donut-zone');
  const wrap = document.querySelector<HTMLDialogElement>('#donut');
  const skip = document.getElementById('donut-skip');
  const opener = document.getElementById('donut-open');
  const chipWins = document.getElementById('chip-wins');
  if (!canvas || !zone || !wrap || !opener) return;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const wins = Number(wrap.dataset.wins ?? 0);
  let w = 0, h = 0, dpr = 1;
  const resize = () => {
    const r = wrap.getBoundingClientRect();
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    w = r.width; h = r.height;
    canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  };
  opener.addEventListener('click', () => {
    wrap.showModal();
    resize();
    document.body.style.overflow = 'hidden';
  });
  document.getElementById('donut-close')?.addEventListener('click', () => wrap.close());
  wrap.addEventListener('close', () => {
    document.body.style.overflow = '';
    cancelAnimationFrame(raf);
    raf = 0;
    drawing = finished = false;
    particles = [];
    pts = [];
    wrap.classList.remove('done');
    zone.querySelector('.donut__result')?.remove();
    if (skip) skip.textContent = 'Show me the smoke';
  });
  window.addEventListener('resize', resize);

  let pts: Pt[] = [];
  let drawing = false;
  let finished = false;
  let particles: P[] = [];
  let trailAlpha = 1;
  let raf = 0;

  const rel = (e: PointerEvent): Pt => { const r = wrap.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };

  const render = () => {
    ctx.clearRect(0, 0, w, h);
    if (pts.length > 1) {
      ctx.save();
      ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      ctx.globalAlpha = trailAlpha;
      ctx.strokeStyle = 'rgba(20,20,26,0.55)'; ctx.lineWidth = 16;
      ctx.beginPath(); pts.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y))); ctx.stroke();
      ctx.strokeStyle = getComputedStyle(wrap).getPropertyValue('--accent'); ctx.lineWidth = 3;
      ctx.beginPath(); pts.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y))); ctx.stroke();
      ctx.restore();
    }
    for (const p of particles) {
      const t = p.life / p.max;
      ctx.beginPath();
      ctx.fillStyle = `rgba(${p.tone},${p.tone},${p.tone + 6},${(1 - t) * 0.5})`;
      ctx.arc(p.x, p.y, p.r * (0.6 + t * 2.2), 0, Math.PI * 2);
      ctx.fill();
    }
  };
  const tick = () => {
    particles.forEach((p) => { p.x += p.vx; p.y += p.vy; p.vx *= 0.985; p.vy = p.vy * 0.985 - 0.012; p.life++; });
    particles = particles.filter((p) => p.life < p.max);
    if (!drawing && pts.length && !finished) { trailAlpha -= 0.06; if (trailAlpha <= 0) { pts = []; trailAlpha = 1; } }
    if (finished && pts.length) { trailAlpha -= 0.012; if (trailAlpha <= 0) pts = []; }
    render();
    if (particles.length || pts.length) raf = requestAnimationFrame(tick); else raf = 0;
  };
  const kick = () => { if (!raf) raf = requestAnimationFrame(tick); };

  const burst = (cx: number, cy: number, spread: number) => {
    const n = reduced() ? 0 : 170;
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const d = Math.random() * spread * 0.5;
      const sp = 0.4 + Math.random() * 2.6;
      particles.push({ x: cx + Math.cos(a) * d, y: cy + Math.sin(a) * d, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 0.4, r: 8 + Math.random() * 22, life: 0, max: 70 + Math.random() * 70, tone: 190 + Math.floor(Math.random() * 60) });
    }
    kick();
  };

  const complete = (cx: number, cy: number, spread: number) => {
    if (finished) return;
    finished = true; drawing = false;
    burst(cx, cy, spread);
    wrap.classList.add('done');
    const msg = document.createElement('p');
    msg.className = 'donut__result';
    msg.innerHTML = `<span class="display">Smoke!</span><span class="label">${wins.toLocaleString('en-US')} career wins and counting</span>`;
    msg.style.cssText = 'position:absolute;inset:0;display:grid;place-content:center;text-align:center;gap:.3rem;pointer-events:none;color:#fff';
    zone.appendChild(msg);
    chipWins && rollTo(chipWins, wins, 1.4);
    if (skip) skip.textContent = 'Back to the stats';
    kick();
  };

  const check = (): boolean => {
    if (pts.length < 24) return false;
    const cx = pts.reduce((a, p) => a + p.x, 0) / pts.length;
    const cy = pts.reduce((a, p) => a + p.y, 0) / pts.length;
    let sum = 0, len = 0, rmin = Infinity, rmax = 0;
    let prev = Math.atan2(pts[0].y - cy, pts[0].x - cx);
    for (let i = 1; i < pts.length; i++) {
      const a = Math.atan2(pts[i].y - cy, pts[i].x - cx);
      let d = a - prev;
      if (d > Math.PI) d -= Math.PI * 2; else if (d < -Math.PI) d += Math.PI * 2;
      sum += d; prev = a;
      len += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
      const r = Math.hypot(pts[i].x - cx, pts[i].y - cy);
      rmin = Math.min(rmin, r); rmax = Math.max(rmax, r);
    }
    if (Math.abs(sum) >= Math.PI * 2 * 0.92 && len > 160 && rmin > rmax * 0.3 && rmax > 28) { complete(cx, cy, rmax); return true; }
    return false;
  };

  zone.addEventListener('pointerdown', (e) => {
    if (finished) return;
    drawing = true; trailAlpha = 1; pts = [rel(e)];
    zone.setPointerCapture(e.pointerId);
    kick();
  });
  zone.addEventListener('pointermove', (e) => {
    if (!drawing || finished) return;
    pts.push(rel(e));
    if (!check()) kick();
  });
  const up = () => { if (!finished) { drawing = false; kick(); } };
  zone.addEventListener('pointerup', up);
  zone.addEventListener('pointercancel', up);

  skip?.addEventListener('click', () => {
    if (finished) { wrap.close(); return; }
    const zr = zone.getBoundingClientRect(), hr = wrap.getBoundingClientRect();
    complete(zr.left - hr.left + zr.width / 2, zr.top - hr.top + zr.height / 2, Math.min(zr.width, zr.height) / 2);
  });
}
