const ORDER = ['soft', 'medium', 'inter', 'wet'] as const;
const NAMES: Record<string, string> = { soft: 'Soft', medium: 'Medium', inter: 'Intermediate', wet: 'Wet' };
const THEME_COLOR: Record<string, string> = { soft: '#10162f', medium: '#10162f', inter: '#0f2419', wet: '#14213d' };

export function initTheme(): void {
  const root = document.documentElement;
  const btn = document.getElementById('compound-toggle');
  const label = document.getElementById('compound-name');
  const apply = (c: string, persist = true) => {
    root.setAttribute('data-compound', c);
    if (label) label.textContent = NAMES[c];
    btn?.setAttribute('aria-label', `Tyre compound theme: ${NAMES[c]}. Click to change.`);
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', THEME_COLOR[c]);
    if (persist) { try { localStorage.setItem('mg-compound', c); } catch { /* storage unavailable */ } }
  };
  apply(root.getAttribute('data-compound') || 'soft', false);
  btn?.addEventListener('click', () => {
    const cur = root.getAttribute('data-compound') || 'soft';
    apply(ORDER[(ORDER.indexOf(cur as (typeof ORDER)[number]) + 1) % ORDER.length]);
  });
}
