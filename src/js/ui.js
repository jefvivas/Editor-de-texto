// Janelas, avisos, menus e ícones.
import { h } from './util.js';

const ICONS = {
  menu: '<path d="M4 6h16M4 12h16M4 18h16"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
  zap: '<path d="M13 2 4 14h7l-1 8 9-12h-7z"/>',
  download: '<path d="M12 3v12m0 0-4-4m4 4 4-4M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
  focus: '<path d="M3 8V5a2 2 0 0 1 2-2h3M16 3h3a2 2 0 0 1 2 2v3M21 16v3a2 2 0 0 1-2 2h-3M8 21H5a2 2 0 0 1-2-2v-3"/>',
  columns: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M12 4v16"/>',
  comment: '<path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  trash: '<path d="M4 7h16M10 11v6M14 11v6M5 7l1 12a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2l1-12M9 7V4h6v3"/>',
  folder: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
  file: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5M9 13h6M9 17h6"/>',
  book: '<path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20V3H6.5A2.5 2.5 0 0 0 4 5.5z"/><path d="M4 19.5A2.5 2.5 0 0 0 6.5 22H20v-5"/>',
  layers: '<path d="m12 3 9 5-9 5-9-5z"/><path d="m3 13 9 5 9-5"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
  pin: '<path d="M12 22s7-6.2 7-12a7 7 0 0 0-14 0c0 5.8 7 12 7 12z"/><circle cx="12" cy="10" r="2.5"/>',
  box: '<path d="m21 8-9-5-9 5 9 5z"/><path d="M3 8v8l9 5 9-5V8M12 13v8"/>',
  chevron: '<path d="m9 6 6 6-6 6"/>',
  x: '<path d="M6 6l12 12M18 6 6 18"/>',
  undo: '<path d="M9 14 4 9l5-5"/><path d="M4 9h11a5 5 0 0 1 0 10h-3"/>',
  redo: '<path d="m15 14 5-5-5-5"/><path d="M20 9H9a5 5 0 0 0 0 10h3"/>',
  quote: '<path d="M6 17h3l2-4V7H5v6h3zM14 17h3l2-4V7h-6v6h3z"/>',
  scene: '<path d="M5 12h.01M12 12h.01M19 12h.01"/>',
  align: '<path d="M4 6h16M7 12h10M5 18h14"/>',
  indent: '<path d="M9 6h11M9 12h11M4 18h16M4 9l3-1.5L4 6"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  moon: '<path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/>',
  grid: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
  timeline: '<path d="M12 3v18"/><circle cx="12" cy="7" r="2"/><circle cx="12" cy="17" r="2"/><path d="M14 7h6M4 17h6"/>',
  target: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1"/>',
  pen: '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>',
  check: '<path d="m5 12 5 5 9-10"/>',
  more: '<circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>',
  eye: '<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
  copy: '<rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1"/>',
  image: '<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-5-5L5 21"/>',
  save: '<path d="M5 3h11l5 5v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z"/><path d="M7 3v5h8M7 21v-7h10v7"/>',
  up: '<path d="m6 15 6-6 6 6"/>',
  down: '<path d="m6 9 6 6 6-6"/>',
  grip: '<circle cx="9" cy="6" r="1"/><circle cx="15" cy="6" r="1"/><circle cx="9" cy="12" r="1"/><circle cx="15" cy="12" r="1"/><circle cx="9" cy="18" r="1"/><circle cx="15" cy="18" r="1"/>',
  link: '<path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7"/><path d="M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7"/>',
  play: '<path d="M7 4.5v15l12-7.5z"/>',
  pause: '<path d="M8 5v14M16 5v14"/>',
  stop: '<rect x="6" y="6" width="12" height="12" rx="1.5"/>',
  prev: '<path d="M18 6 10 12l8 6zM6 6v12"/>',
  next: '<path d="m6 6 8 6-8 6zM18 6v12"/>',
  speaker: '<path d="M11 5 6 9H3v6h3l5 4z"/><path d="M15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13"/>',
  users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0"/><path d="M16 4.5a3.5 3.5 0 0 1 0 7M18 14a6 6 0 0 1 3.5 6"/>',
  table: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 10h18M9 4v16"/>',
  tag: '<path d="M20.6 13.4 13.4 20.6a2 2 0 0 1-2.8 0L3 13V3h10l7.6 7.6a2 2 0 0 1 0 2.8z"/><circle cx="7.5" cy="7.5" r="1.5"/>',
  chat: '<path d="M7 9h10M7 13h6"/><path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z"/>',
  warn: '<path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/><path d="M12 9v4M12 17h.01"/>',
};

export function icon(name, size = 16) {
  const span = document.createElement('span');
  span.className = 'ic';
  span.innerHTML = `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name] || ''}</svg>`;
  return span;
}

/** Substitui <i data-icon="nome"> no HTML estático pelos ícones. */
export function hydrateIcons(root = document) {
  for (const el of root.querySelectorAll('[data-icon]')) {
    el.replaceWith(icon(el.dataset.icon, Number(el.dataset.size) || 16));
  }
}

// ---------- avisos ----------
export function toast(msg, { acao, onAcao, tempo = 3500, tipo = '' } = {}) {
  const box = document.getElementById('toasts');
  const t = h('div.toast', { class: 'toast ' + tipo }, h('span', msg));
  if (acao) {
    t.append(h('button.link', { onclick: () => { onAcao(); t.remove(); } }, acao));
  }
  box.append(t);
  setTimeout(() => t.classList.add('out'), tempo);
  setTimeout(() => t.remove(), tempo + 400);
}

// ---------- janela modal ----------
export function modal({ titulo, corpo, botoes = [], largura = 520, onClose }) {
  const root = document.getElementById('modal-root');
  const prev = document.activeElement;
  const box = h('div.modal', { style: { width: largura + 'px' }, role: 'dialog', 'aria-modal': 'true' });
  const close = (val) => {
    overlay.remove();
    document.removeEventListener('keydown', onKey, true);
    onClose?.(val);
    prev?.focus?.();
  };
  const head = h('div.modal-head', h('h2', titulo), h('button.icon-btn', { title: 'Fechar (Esc)', onclick: () => close(null) }, icon('x')));
  const body = h('div.modal-body');
  if (typeof corpo === 'function') corpo(body, close); else if (corpo) body.append(corpo);
  const foot = h('div.modal-foot');
  for (const b of botoes) {
    foot.append(h('button', { class: b.primario ? 'btn primary' : b.perigo ? 'btn danger' : 'btn', onclick: () => b.onclick ? b.onclick(close) : close(b.valor) }, b.texto));
  }
  box.append(head, body);
  if (botoes.length) box.append(foot);
  const overlay = h('div.overlay', { onmousedown: (e) => { if (e.target === overlay) close(null); } }, box);
  root.append(overlay);
  function onKey(e) {
    if (e.key === 'Escape') { e.stopPropagation(); close(null); }
  }
  document.addEventListener('keydown', onKey, true);
  setTimeout(() => (box.querySelector('[autofocus]') || box.querySelector('input, textarea, select, button.primary'))?.focus(), 30);
  return { close, box, body };
}

export function ask(titulo, { valor = '', label = '', placeholder = '', okTexto = 'OK' } = {}) {
  return new Promise((resolve) => {
    let input;
    const m = modal({
      titulo,
      largura: 440,
      corpo: (b) => {
        input = h('input.input', { value: valor, placeholder, autofocus: true });
        input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); m.close(input.value); } });
        b.append(label ? h('label.field', h('span', label), input) : input);
        setTimeout(() => input.select(), 40);
      },
      botoes: [{ texto: 'Cancelar', valor: null }, { texto: okTexto, primario: true, onclick: (c) => c(input.value) }],
      onClose: (v) => resolve(v == null ? null : String(v)),
    });
  });
}

export function confirmar(titulo, texto, { okTexto = 'Confirmar', perigo = false } = {}) {
  return new Promise((resolve) => {
    modal({
      titulo, largura: 440,
      corpo: h('p', texto),
      botoes: [{ texto: 'Cancelar', valor: false }, { texto: okTexto, primario: !perigo, perigo, valor: true }],
      onClose: (v) => resolve(!!v),
    });
  });
}

// ---------- menu de contexto ----------
let openMenu = null;
export function contextMenu(x, y, items) {
  closeMenu();
  const m = h('div.ctxmenu', { role: 'menu' });
  for (const it of items) {
    if (it === '-') { m.append(h('div.sep')); continue; }
    if (!it) continue;
    m.append(h('button', {
      class: it.perigo ? 'danger' : '',
      disabled: it.disabled,
      onclick: () => { closeMenu(); it.onclick(); },
    }, it.icone ? icon(it.icone, 14) : h('span.ic-space'), h('span', it.texto), it.atalho ? h('kbd', it.atalho) : null));
  }
  document.body.append(m);
  const r = m.getBoundingClientRect();
  m.style.left = Math.min(x, innerWidth - r.width - 8) + 'px';
  m.style.top = Math.min(y, innerHeight - r.height - 8) + 'px';
  openMenu = m;
  setTimeout(() => document.addEventListener('mousedown', outside, true), 0);
  function outside(e) { if (!m.contains(e.target)) closeMenu(); }
  m._outside = outside;
}
export function closeMenu() {
  if (!openMenu) return;
  document.removeEventListener('mousedown', openMenu._outside, true);
  openMenu.remove();
  openMenu = null;
}
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeMenu(); });

/** Popover simples ancorado num elemento. */
export function popover(anchor, content, { onClose, align = 'left' } = {}) {
  closePopover();
  const p = h('div.popover', content);
  document.body.append(p);
  const r = anchor.getBoundingClientRect();
  const pr = p.getBoundingClientRect();
  let left = align === 'right' ? r.right - pr.width : r.left;
  left = Math.max(8, Math.min(left, innerWidth - pr.width - 8));
  let top = r.bottom + 6;
  if (top + pr.height > innerHeight - 8) top = Math.max(8, r.top - pr.height - 6);
  p.style.left = left + 'px';
  p.style.top = top + 'px';
  const outside = (e) => { if (!p.contains(e.target) && !anchor.contains(e.target)) closePopover(); };
  const key = (e) => { if (e.key === 'Escape') closePopover(); };
  setTimeout(() => { document.addEventListener('mousedown', outside, true); document.addEventListener('keydown', key); }, 0);
  current = { p, outside, key, onClose };
  return p;
}
let current = null;
export function closePopover() {
  if (!current) return;
  document.removeEventListener('mousedown', current.outside, true);
  document.removeEventListener('keydown', current.key);
  current.p.remove();
  current.onClose?.();
  current = null;
}
