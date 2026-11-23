export const reduced = (): boolean => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Count a number up in an element. Respects reduced motion (sets the final value immediately). */
export function rollTo(el: HTMLElement, to: number, dur = 1.1, decimals = 0): void {
  if (reduced()) { el.textContent = to.toLocaleString('en-US', { maximumFractionDigits: decimals }); return; }
  const start = performance.now();
  const from = 0;
  const step = (now: number) => {
    const t = Math.min(1, (now - start) / (dur * 1000));
    const e = 1 - Math.pow(1 - t, 4);
    el.textContent = (from + (to - from) * e).toLocaleString('en-US', { maximumFractionDigits: decimals, minimumFractionDigits: 0 });
    if (t < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

export const $ = <T extends HTMLElement = HTMLElement>(sel: string, root: ParentNode = document): T | null => root.querySelector<T>(sel);
export const $$ = <T extends HTMLElement = HTMLElement>(sel: string, root: ParentNode = document): T[] => Array.from(root.querySelectorAll<T>(sel));

export function inView(el: Element, cb: (visible: boolean) => void, threshold = 0.25): IntersectionObserver {
  const io = new IntersectionObserver((entries) => entries.forEach((e) => cb(e.isIntersecting)), { threshold });
  io.observe(el);
  return io;
}
