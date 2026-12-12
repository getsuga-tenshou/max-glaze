interface Faq { q: string; a: string; tags: string[] }

const STOP = new Set(['the', 'a', 'an', 'is', 'are', 'was', 'of', 'in', 'on', 'to', 'for', 'and', 'or', 'how', 'what', 'when', 'where', 'who', 'does', 'did', 'do', 'has', 'have', 'he', 'his', 'max', 'many', 'much', 'me', 'give', 'tell', 'about', 'with', 'vs', 'versus']);
const tok = (s: string) => s.toLowerCase().replace(/[^a-z0-9\s-]/g, ' ').split(/\s+/).filter((t) => t && !STOP.has(t));

function answer(faq: Faq[], q: string): Faq | null {
  const qt = tok(q);
  if (!qt.length) return null;
  let best: Faq | null = null, bestScore = 0;
  for (const f of faq) {
    const ft = new Set(tok(f.q));
    const tags = f.tags.flatMap((t) => tok(t));
    let sc = 0;
    for (const t of qt) {
      if (ft.has(t)) sc += 2;
      if (tags.includes(t)) sc += 2.5;
      else if ([...ft].some((x) => x.startsWith(t) || t.startsWith(x)) && t.length > 3) sc += 1;
    }
    sc /= Math.sqrt(ft.size + 2);
    if (sc > bestScore) { bestScore = sc; best = f; }
  }
  return bestScore >= 0.8 ? best : null;
}

export function initChat(): void {
  const raw = document.getElementById('faq-data')?.textContent;
  const faq: Faq[] = raw ? JSON.parse(raw) : [];
  const roots = Array.from(document.querySelectorAll<HTMLElement>('[data-chat]'));

  const add = (log: HTMLElement, kind: 'user' | 'max', text: string) => {
    const m = document.createElement('div');
    m.className = `msg msg--${kind}`;
    const av = document.createElement('span');
    av.className = `av av--${kind === 'user' ? 'u' : 'm'}`;
    av.setAttribute('aria-hidden', 'true');
    av.textContent = kind === 'user' ? 'Y' : 'M';
    const p = document.createElement('p');
    p.textContent = text;
    m.append(av, p);
    log.appendChild(m);
    log.scrollTo({ top: log.scrollHeight, behavior: 'smooth' });
    return m;
  };

  const ask = (log: HTMLElement, q: string) => {
    add(log, 'user', q);
    const typing = add(log, 'max', '...');
    typing.classList.add('msg--typing');
    window.setTimeout(() => {
      typing.remove();
      const hit = answer(faq, q);
      if (hit) add(log, 'max', hit.a);
      else {
        const picks = faq.slice(0, 3).map((f) => `"${f.q}"`).join(', ');
        add(log, 'max', faq.length ? `I only know what is in the record book. Try one of these: ${picks}.` : 'No data loaded yet.');
      }
    }, 450);
  };

  roots.forEach((root) => {
    const log = root.querySelector<HTMLElement>('.chat__log')!;
    const form = root.querySelector<HTMLFormElement>('form')!;
    const input = form.querySelector<HTMLInputElement>('input')!;
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const q = input.value.trim();
      if (!q) return;
      input.value = '';
      ask(log, q);
    });
  });

  const inline = document.querySelector<HTMLElement>('#chat-inline .chat__log');
  document.querySelectorAll<HTMLButtonElement>('#tag-cloud [data-tag]').forEach((b) =>
    b.addEventListener('click', () => {
      const tag = b.dataset.tag ?? '';
      const f = faq.find((x) => x.tags.includes(tag));
      if (inline) ask(inline, f ? f.q : tag);
    }),
  );

  // Floating panel
  const fab = document.getElementById('chat-fab') as HTMLButtonElement | null;
  const panel = document.getElementById('chat-float');
  const close = document.getElementById('chat-close');
  const faqSection = document.getElementById('faq');
  const toggle = (open: boolean) => {
    if (!panel || !fab) return;
    panel.hidden = !open;
    fab.setAttribute('aria-expanded', String(open));
    if (open) panel.querySelector<HTMLInputElement>('input')?.focus();
  };
  fab?.addEventListener('click', () => toggle(panel ? panel.hidden === true : true));
  close?.addEventListener('click', () => { toggle(false); fab?.focus(); });
  panel?.addEventListener('keydown', (e) => { if ((e as KeyboardEvent).key === 'Escape') { toggle(false); fab?.focus(); } });
  // Show the floating button after the hero, hide while the inline chat is on screen
  const update = () => {
    if (!fab) return;
    const past = (document.getElementById('top')?.getBoundingClientRect().bottom ?? 1) <= 0;
    let overlap = false;
    if (faqSection) { const r = faqSection.getBoundingClientRect(); overlap = r.top < window.innerHeight * 0.5 && r.bottom > window.innerHeight * 0.3; }
    fab.hidden = !past || overlap;
    if (fab.hidden && panel && !panel.hidden) toggle(false);
  };
  window.addEventListener('scroll', update, { passive: true });
  update();
}
