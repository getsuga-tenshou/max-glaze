import { $, $$ } from './util';

/** Generic liquid tab list: buttons with role=tab, panels located by the supplied selectors. */
function wireTabs(list: HTMLElement, panelFor: (btn: HTMLElement) => HTMLElement | null, scope: ParentNode, panelSel: string, onShow?: (btn: HTMLElement, panel: HTMLElement | null) => void): void {
  const tabs = $$('[role="tab"]', list);
  const pill = $('.liquid__pill', list);
  const vertical = () => getComputedStyle(list).flexDirection === 'column';
  const place = () => {
    list.setAttribute('aria-orientation', vertical() ? 'vertical' : 'horizontal');
    const cur = tabs.find((t) => t.getAttribute('aria-selected') === 'true');
    if (!cur || !pill) return;
    if (vertical()) {
      pill.style.setProperty('--y', cur.offsetTop + 'px');
      pill.style.setProperty('--h', cur.offsetHeight + 'px');
    } else {
      pill.style.setProperty('--x', cur.offsetLeft + 'px');
      pill.style.setProperty('--w', cur.offsetWidth + 'px');
    }
  };
  const select = (btn: HTMLElement, focus = false) => {
    tabs.forEach((t) => { const on = t === btn; t.setAttribute('aria-selected', String(on)); t.tabIndex = on ? 0 : -1; });
    $$(panelSel, scope).forEach((p) => { if (p.parentElement === (panelFor(btn)?.parentElement ?? null)) p.hidden = true; });
    const panel = panelFor(btn);
    if (panel) panel.hidden = false;
    place();
    if (focus) btn.focus();
    btn.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
    onShow?.(btn, panel);
  };
  tabs.forEach((t, i) => {
    t.addEventListener('click', () => select(t));
    t.addEventListener('keydown', (e) => {
      const k = (e as KeyboardEvent).key;
      const next = k === 'ArrowRight' || k === 'ArrowDown' ? 1 : k === 'ArrowLeft' || k === 'ArrowUp' ? -1 : 0;
      if (k === 'Home') { e.preventDefault(); select(tabs[0], true); }
      else if (k === 'End') { e.preventDefault(); select(tabs[tabs.length - 1], true); }
      else if (next) { e.preventDefault(); select(tabs[(i + next + tabs.length) % tabs.length], true); }
    });
  });
  place();
  window.addEventListener('resize', place);
  new ResizeObserver(place).observe(list);
  if ('fonts' in document) void document.fonts.ready.then(place);
}

export function initLibrary(): void {
  const doc = document.getElementById('doc');
  if (!doc) return;
  const reveal = (panel: HTMLElement | null) => {
    if (!panel) return;
    panel.classList.remove('vis');
    requestAnimationFrame(() => requestAnimationFrame(() => panel.classList.add('vis')));
  };
  const main = $('.doc__tabs', doc)!;
  wireTabs(main, (b) => document.getElementById(`pane-${b.dataset.tab}`), doc, '.pane', (_, p) => {
    const header = document.getElementById('site-header');
    const offset = header?.offsetHeight ?? 0;
    // A sticky tab can be selected from deep inside a long rankings panel.
    if (doc.getBoundingClientRect().top < offset) window.scrollBy(0, doc.getBoundingClientRect().top - offset);
    reveal(p);
  });
  reveal(document.getElementById('pane-intro'));

  $$('[data-subtabs]', doc).forEach((list) => {
    const pane = list.parentElement as HTMLElement;
    wireTabs(list, (b) => $(`[data-spanel="${b.dataset.stab}"]`, pane), pane, '[data-spanel]', (_b, p) => { reveal(p); });
  });

  // Replay bar animations whenever the section scrolls into view
  const lib = document.getElementById('library');
  if (lib) {
    const io = new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) { $$('.pane', doc).filter((p) => !p.hidden).forEach(reveal); io.disconnect(); } }), { threshold: 0.15 });
    io.observe(lib);
  }
}
