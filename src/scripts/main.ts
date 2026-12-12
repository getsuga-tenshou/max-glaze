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
    closeMenu();
    scrollToEl(target);
    history.replaceState(null, '', url.hash);
  });
}

/* ---------- Mobile menu ---------- */
function closeMenu(): void {
  const btn = document.getElementById('menu-toggle');
  const menu = document.getElementById('mobile-menu');
  if (!btn || !menu || menu.hidden) return;
  for (const el of $$('main, footer, #chat-fab, #chat-float')) el.inert = false;
  menu.hidden = true; btn.setAttribute('aria-expanded', 'false'); lenis?.start(); document.body.style.overflow = '';
}
function initMenu(): void {
  const btn = document.getElementById('menu-toggle');
  const menu = document.getElementById('mobile-menu');
  btn?.addEventListener('click', () => {
    if (!menu) return;
    if (!menu.hidden) return closeMenu();
    menu.hidden = false;
    btn.setAttribute('aria-expanded', 'true');
    lenis?.stop();
    document.body.style.overflow = 'hidden';
    for (const el of $$('main, footer, #chat-fab, #chat-float')) el.inert = true;
  });
  window.matchMedia('(min-width: 64em)').addEventListener('change', closeMenu);
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && menu && !menu.hidden) { closeMenu(); btn?.focus(); }
  });
}

function initOverview(): void {
  const photos = $$('.shot');
  const counter = $('#current-photo');
  const controls = $('.gallery-controls');
  let current = 0;
  $$('[data-step]').forEach((button) => button.addEventListener('click', () => {
    current = (current + Number(button.dataset.step) + photos.length) % photos.length;
    photos.forEach((photo, i) => photo.setAttribute('aria-hidden', String(i !== current)));
    if (counter) counter.textContent = String(current + 1).padStart(2, '0');
    controls?.style.setProperty('--progress', current * 100 + '%');
  }));

  const links = $$<HTMLAnchorElement>('.nav a');
  const sections = links.map(link => $(link.hash));
  const boundary = () => Math.round(innerHeight * .35);
  const highlight = () => {
    let active = -1;
    sections.forEach((section, i) => {
      if (section && section.getBoundingClientRect().top <= boundary()) active = i;
    });
    links.forEach((link, i) => {
      if (i === active) link.setAttribute('aria-current', 'location');
      else link.removeAttribute('aria-current');
    });
  };
  let observer: IntersectionObserver;
  const watch = () => {
    observer?.disconnect();
    observer = new IntersectionObserver(highlight, { rootMargin: '0px 0px -' + (innerHeight - boundary()) + 'px 0px' });
    sections.forEach(section => section && observer.observe(section));
    highlight();
  };
  window.addEventListener('resize', watch);
  watch();
}

/* Pin the title years only when there is room for a complete season card. */
function initSeasons(): void {
  const section = $('#seasons');
  if (!section) return;
  const slides = $$('.slide', section);
  const buttons = $$('#seasons-index button', section);
  let active = 0;
  function activate(index: number) {
    if (active === index || !slides[index]) return;
    active = index;
    buttons.forEach((button, i) => button.setAttribute('aria-pressed', String(i === index)));
    slides.forEach((slide, i) => slide.hidden = i !== index);
    $$('[data-roll]', slides[index]).forEach(el => rollTo(el, Number(el.dataset.roll), .65));
  }
  if (slides.length < 2) return;
  let pin: ScrollTrigger | undefined;
  if (!noMotion) {
    gsap.matchMedia().add('(min-width: 64em) and (min-height: 44em)', () => {
      section.style.setProperty('--pin-h', (100 + (slides.length - 1) * 54) + 'svh');
      section.classList.add('pinned');
      pin = ScrollTrigger.create({
        trigger: section, start: 'top top', end: 'bottom bottom',
        onUpdate: self => activate(Math.round(self.progress * (slides.length - 1))),
      });
      return () => { section.classList.remove('pinned'); pin = undefined; };
    });
  }
  buttons.forEach((button, i) => button.addEventListener('click', () => {
    if (!pin || !lenis) return activate(i);
    const top = pin.start + (pin.end - pin.start) * i / (slides.length - 1);
    lenis.scrollTo(top, { duration: .75 });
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
  const buttons = $$('.statement__dots button');
  let current = 0;
  const show = (index: number) => {
    pairs.forEach((pair, i) => pair.classList.toggle('on', index === i));
    buttons.forEach((button, i) => button.setAttribute('aria-pressed', String(index === i)));
    current = index;
  };
  let autoplay = !noMotion;
  buttons.forEach((button, i) => button.addEventListener('click', () => {
    autoplay = false;
    show(i);
  }));
  if (noMotion) return;
  const section = $('#statement')!;
  gsap.fromTo('.statement__bg', { yPercent: -10 }, {
    yPercent: 10, ease: 'none',
    scrollTrigger: { trigger: section, start: 'top bottom', end: 'bottom top', scrub: true },
  });
  window.setInterval(() => {
    if (!autoplay || document.hidden || section.matches(':hover, :focus-within')) return;
    show((current + 1) % pairs.length);
  }, 4500);
}

initTheme();
initEngine();
initScroll();
initAnchors();
initMenu();
initOverview();
initSeasons();
initReveal();
initRotator();
initLibrary();
initRecords();
initChat();
initDonut();
window.addEventListener('load', () => ScrollTrigger.refresh());
