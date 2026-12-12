import { $$ } from './util';

const RATIOS = ['545/610', '545/515', '545/420', '545/420', '545/515', '545/610'];

export function initRecords(): void {
  const list = document.getElementById('rec-list');
  if (!list) return;
  const rows = $$('.rrow', list);
  const btn = document.getElementById('rec-fbtn') as HTMLButtonElement | null;
  const menu = document.getElementById('rec-menu');
  const label = document.getElementById('rec-flabel');
  const more = document.getElementById('rec-more') as HTMLButtonElement | null;
  const empty = document.getElementById('rec-empty');
  let min = 3, limit = 9;

  const apply = () => {
    const match = rows.filter((r) => Number(r.dataset.imp) >= min);
    rows.forEach((r) => { r.hidden = true; });
    match.forEach((r, i) => {
      r.hidden = i >= limit;
      const media = r.querySelector<HTMLElement>('.rrow__media');
      if (media) media.style.setProperty('--ar', RATIOS[i % 6]);
    });
    if (more) more.hidden = limit >= match.length;
    if (empty) empty.hidden = match.length > 0;
  };

  const setOpen = (open: boolean) => {
    if (!btn || !menu) return;
    btn.setAttribute('aria-expanded', String(open));
    menu.hidden = !open;
  };

  if (btn && menu) {
    btn.addEventListener('click', () => setOpen(btn.getAttribute('aria-expanded') !== 'true'));
    document.addEventListener('click', (ev) => {
      if (btn.getAttribute('aria-expanded') !== 'true') return;
      const t = ev.target as Node;
      if (!menu.contains(t) && !btn.contains(t)) setOpen(false);
    });
    document.addEventListener('keydown', (ev) => {
      if (ev.key === 'Escape' && btn.getAttribute('aria-expanded') === 'true') { setOpen(false); btn.focus(); }
    });
    const opts = $$('button[data-min]', menu) as HTMLButtonElement[];
    opts.forEach((o) => o.addEventListener('click', () => {
      min = Number(o.dataset.min);
      limit = 9;
      opts.forEach((x) => x.setAttribute('aria-pressed', String(x === o)));
      if (label) label.textContent = o.textContent;
      setOpen(false);
      btn.focus();
      apply();
    }));
  }
  more?.addEventListener('click', () => { limit += 6; apply(); });
  apply();

  // Next race countdown
  const cd = document.getElementById('countdown');
  const next = document.querySelector<HTMLElement>('.rec__next .next');
  if (cd && next?.dataset.date) {
    const target = new Date(next.dataset.date).getTime();
    const upd = () => {
      const ms = target - Date.now();
      if (Number.isNaN(ms)) { cd.textContent = ''; return; }
      if (ms <= 0) { next.closest<HTMLElement>('.rec__next')!.hidden = true; return; }
      const dd = Math.floor(ms / 864e5), hh = Math.floor((ms % 864e5) / 36e5), mm = Math.floor((ms % 36e5) / 6e4);
      cd.textContent = `${dd}d ${String(hh).padStart(2, '0')}h ${String(mm).padStart(2, '0')}m`;
    };
    upd();
    window.setInterval(upd, 30000);
  }
}
