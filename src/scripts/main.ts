import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import Lenis from 'lenis';
import { $, $$, reduced, rollTo } from './util';
import { initTheme } from './theme';
import { initEngine } from './engine';
import { initDonut } from './donut';
import { initChat } from './chat';
import { initLibrary } from './library';
import { initRecords } from './records';

gsap.registerPlugin(ScrollTrigger);
const root = document.documentElement;
const noMotion = reduced();
let lenis: Lenis | null = null;

/* ---------- Smooth scroll ---------- */
function initScroll(): void {
  if (noMotion) return;
  lenis = new Lenis({ lerp: 0.1, wheelMultiplier: 1 });
  lenis.on('scroll', (l: Lenis) => {
    ScrollTrigger.update();
    window.dispatchEvent(new CustomEvent('maxglaze:velocity', { detail: l.velocity }));
  });
  gsap.ticker.add((t) => lenis?.raf(t * 1000));
  gsap.ticker.lagSmoothing(0);
  (window as unknown as { __lenis?: Lenis }).__lenis = lenis;
}
const scrollToEl = (el: Element | null, offset = 0) => {
  if (!el) return;
  if (lenis) lenis.scrollTo(el as HTMLElement, { offset, duration: 1.4 });
  else (el as HTMLElement).scrollIntoView({ behavior: 'auto' });
};
function initAnchors(): void {
  document.addEventListener('click', (e) => {
    const a = (e.target as HTMLElement).closest<HTMLAnchorElement>('a[href*="#"]');
    if (!a) return;
    const url = new URL(a.href, location.href);
    if (url.pathname !== location.pathname || !url.hash) return;
    const target = document.querySelector(url.hash);
    if (!target) return;
    e.preventDefault();
    scrollToEl(target, url.hash === '#top' ? 0 : 0);
    history.replaceState(null, '', url.hash);
    closeMenu();
  });
}

/* ---------- Mobile menu ---------- */
function closeMenu(): void {
  const btn = document.getElementById('menu-toggle');
  const menu = document.getElementById('mobile-menu');
  if (!btn || !menu || menu.hidden) return;
  menu.hidden = true; btn.setAttribute('aria-expanded', 'false'); lenis?.start(); document.body.style.overflow = '';
}
function initMenu(): void {
  const btn = document.getElementById('menu-toggle');
  const menu = document.getElementById('mobile-menu');
  btn?.addEventListener('click', () => {
    if (!menu) return;
    const open = menu.hidden;
    menu.hidden = !open; btn.setAttribute('aria-expanded', String(open));
    if (open) { lenis?.stop(); document.body.style.overflow = 'hidden'; } else { lenis?.start(); document.body.style.overflow = ''; }
  });
  window.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeMenu(); });
}

/* ---------- Loader curtain with rolling number ---------- */
function initLoader(): Promise<void> {
  return new Promise((resolve) => {
    const loader = document.getElementById('loader');
    const num = document.getElementById('loader-num');
    if (!loader || !num) { root.classList.add('loaded', 'done'); return resolve(); }
    const total = Number(loader.dataset.total ?? 0);
    const finish = () => {
      if (root.classList.contains('loaded')) return;
      root.classList.add('loaded');
      window.setTimeout(() => root.classList.add('done'), 1300);
      resolve();
    };
    if (noMotion) { num.textContent = String(total); finish(); return; }
    const o = { v: 0 };
    let ready = document.readyState === 'complete';
    let counted = false;
    const go = () => { if (ready && counted) finish(); };
    window.addEventListener('load', () => { ready = true; go(); });
    gsap.to(o, { v: total, duration: 1.5, ease: 'power3.inOut', onUpdate: () => { num.textContent = String(Math.round(o.v)); }, onComplete: () => { counted = true; window.setTimeout(go, 250); } });
    window.setTimeout(finish, 4500);
  });
}

/* ---------- Header ink follows the surface beneath it ---------- */
function initInk(): void {
  const set = (dark: boolean) => { if (dark) root.setAttribute('data-ink', 'dark'); else root.removeAttribute('data-ink'); };
  const secs = $$('[data-surface]');
  const update = () => {
    const y = 40;
    let cur: HTMLElement | null = null;
    for (const s of secs) { const r = s.getBoundingClientRect(); if (r.top <= y && r.bottom > y) cur = s; }
    const surf = cur?.dataset.surface;
    set(surf === 'light' || surf === 'warm');
  };
  window.addEventListener('scroll', update, { passive: true });
  window.addEventListener('resize', update);
  update();
}

/* ---------- Panels, parallax, hero ---------- */
function initPanels(): void {
  const hero = $('.hero');
  const onScroll = () => root.classList.toggle('hero-gone', window.scrollY > window.innerHeight * 1.02);
  window.addEventListener('scroll', onScroll, { passive: true });
  onScroll();
  if (noMotion) return;

  const car = document.getElementById('bg-car');
  if (car) gsap.fromTo(car, { yPercent: -5 }, { yPercent: 5, ease: 'none', scrollTrigger: { trigger: document.body, start: 'top top', end: 'bottom bottom', scrub: 1.2 } });

  if (hero) {
    const img = $('.hero__img', hero);
    if (img) gsap.to(img, { scale: 1.16, yPercent: 6, ease: 'none', scrollTrigger: { trigger: document.body, start: 'top top', end: '+=900', scrub: true } });
    const content = $('.hero__content', hero);
    if (content) gsap.to(content, { yPercent: -12, opacity: 0.2, ease: 'none', scrollTrigger: { trigger: document.body, start: 'top top', end: '+=700', scrub: true } });
  }

  // Each rising panel settles the one before it
  $$('[data-sube]').forEach((el) => {
    const prev = el.previousElementSibling as HTMLElement | null;
    const target = prev && prev.matches('section') && !prev.classList.contains('hero') && !prev.classList.contains('seasons') ? $('.wrap', prev) : null;
    if (!target) return;
    gsap.to(target, { scale: 0.965, opacity: 0.5, transformOrigin: '50% 100%', ease: 'none', scrollTrigger: { trigger: el, start: 'top bottom', end: 'top 15%', scrub: true } });
  });
}

/* ---------- Seasons: pinned browser-frame showcase ---------- */
function initSeasons(): void {
  const section = document.getElementById('seasons');
  const viewport = document.getElementById('frame-viewport');
  const track = document.getElementById('frame-track');
  if (!section || !viewport || !track) return;
  const slides = $$('.slide', track);
  const btns = $$('#seasons-index button');
  const yearEl = document.getElementById('frame-year');
  let active = -1;
  const activate = (n: number) => {
    if (n === active || !slides[n]) return;
    active = n;
    btns.forEach((b, k) => b.classList.toggle('on', k === n));
    if (yearEl) yearEl.textContent = slides[n].dataset.season ?? '';
    $$('[data-roll]', slides[n]).forEach((el) => rollTo(el, Number(el.dataset.roll ?? 0), 1.0));
  };
  activate(0);
  if (slides.length < 2) return;

  if (noMotion) {
    btns.forEach((b, k) => b.addEventListener('click', () => { viewport.scrollTo({ top: slides[k].offsetTop, behavior: 'auto' }); activate(k); }));
    viewport.addEventListener('scroll', () => activate(Math.round(viewport.scrollTop / Math.max(1, slides[0].offsetHeight))), { passive: true });
    return;
  }
  section.classList.add('pinned');
  const stepVh = 0.7;
  const setH = () => { section.style.setProperty('--pin-h', `${Math.round(window.innerHeight * (1 + slides.length * stepVh))}px`); };
  setH();
  window.addEventListener('resize', () => { setH(); ScrollTrigger.refresh(); });
  const st = ScrollTrigger.create({
    trigger: section, start: 'top top', end: 'bottom bottom', scrub: true,
    onUpdate: (self) => {
      const h = slides[0].offsetHeight;
      const p = self.progress;
      const f = Math.min(slides.length - 1, p * slides.length * 1.0);
      const idx = Math.min(slides.length - 1, Math.floor(f + 0.0001));
      // ease between slides: hold at each slide, then move
      const frac = f - Math.floor(f);
      const eased = frac < 0.55 ? 0 : (frac - 0.55) / 0.45;
      const pos = Math.min(slides.length - 1, idx + (idx < slides.length - 1 ? eased * eased * (3 - 2 * eased) : 0));
      gsap.set(track, { y: -pos * h });
      activate(Math.min(slides.length - 1, Math.round(pos)));
    },
  });
  btns.forEach((b, k) => b.addEventListener('click', () => {
    const top = st.start + ((st.end - st.start) * (k + 0.2)) / slides.length;
    if (lenis) lenis.scrollTo(top, { duration: 1.2 }); else window.scrollTo(0, top);
  }));
}

/* ---------- Reveal on scroll ---------- */
function initReveal(): void {
  const els = $$('[data-reveal]');
  if (noMotion || !('IntersectionObserver' in window)) { els.forEach((e) => e.classList.add('in')); return; }
  const io = new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); } }), { threshold: 0.12, rootMargin: '0px 0px -6% 0px' });
  els.forEach((e) => io.observe(e));
}

/* ---------- Rotating statement ---------- */
function initRotator(): void {
  const rot = document.getElementById('rotator');
  if (!rot) return;
  const pairs = $$('.rot__pair', rot);
  const dots = $$('.statement__dots i');
  if (noMotion) { rot.classList.add('static'); return; }
  let i = 0;
  window.setInterval(() => {
    if (document.hidden) return;
    pairs[i].classList.remove('on'); dots[i]?.classList.remove('on');
    i = (i + 1) % pairs.length;
    pairs[i].classList.add('on'); dots[i]?.classList.add('on');
  }, 3800);
}

/* ---------- Hero intro ---------- */
function heroIntro(): void {
  if (noMotion) return;
  const items = $$('.hero__kicker, .hero h1, .hero .lead, .hero__cta, .hero__chip, .donut');
  gsap.from(items, { y: 40, opacity: 0, duration: 1.1, ease: 'expo.out', stagger: 0.08, delay: 0.15 });
}

initTheme();
initEngine();
initScroll();
initAnchors();
initMenu();
initInk();
initPanels();
initSeasons();
initReveal();
initRotator();
initLibrary();
initRecords();
initChat();
initDonut();
void initLoader().then(() => { heroIntro(); ScrollTrigger.refresh(); });
window.addEventListener('load', () => ScrollTrigger.refresh());
