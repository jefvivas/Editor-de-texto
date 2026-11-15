// Análises do livro: nomes escritos errado, palavras e expressões mais usadas,
// tempo de leitura e páginas do livro impresso.
import { h, htmlToText, wordsIn, fmtNum, STOPWORDS } from './util.js';
import { S, on, emit, getDoc, walkGen, findNode, nodeWords, bookWords, markBook, allFichas, fichaNames, nodePath } from './store.js';
import { modal, popover, closePopover, icon, toast } from './ui.js';
import { renderDialogTab, renderSpeakersTab } from './dialogos.js';

const lower = (s) => s.toLocaleLowerCase('pt-BR');
const plain = (s) => s.normalize('NFD').replace(/\p{M}/gu, '');

// =================== tempo de leitura e páginas ===================

export const FORMATOS_PAGINA = {
  '14x21': { nome: '14 × 21 cm (romance)', ppp: 280 },
  '16x23': { nome: '16 × 23 cm', ppp: 360 },
  a5: { nome: 'A5 (14,8 × 21 cm)', ppp: 300 },
  bolso: { nome: 'Bolso (11 × 18 cm)', ppp: 200 },
  manuscrito: { nome: 'Manuscrito (espaço duplo)', ppp: 250 },
};
const PALAVRAS_POR_MINUTO = 230;

export function fmtDuracao(min) {
  min = Math.max(1, Math.round(min));
  if (min < 60) return `${min} min`;
  const hh = Math.floor(min / 60);
  const mm = min % 60;
  return mm ? `${hh} h ${String(mm).padStart(2, '0')} min` : `${hh} h`;
}

/** Tempo de leitura e páginas de um trecho com `words` palavras. */
export function readingInfo(words) {
  const fmt = FORMATOS_PAGINA[S.book?.config.formatoPagina] || FORMATOS_PAGINA['14x21'];
  return {
    tempo: fmtDuracao(words / PALAVRAS_POR_MINUTO),
    paginas: Math.max(words ? 1 : 0, Math.round(words / fmt.ppp)),
  };
}

/** Páginas do livro impresso: cada capítulo começa numa página nova, e há folhas de rosto e sumário. */
export function bookPages() {
  const fmt = FORMATOS_PAGINA[S.book.config.formatoPagina] || FORMATOS_PAGINA['14x21'];
  let pages = 4; // falso rosto, rosto, créditos, sumário
  let loose = 0;
  const visit = (list) => {
    for (const n of list) {
      if (n.exportar === false) continue;
      if (n.tipo === 'parte') { pages += 2; loose += wordsOwn(n); visit(n.filhos || []); }
      else if (n.tipo === 'capitulo') { const w = nodeWords(n); if (w) pages += Math.ceil(w / fmt.ppp + 0.35); }
      else loose += nodeWords(n);
    }
  };
  visit(S.book.manuscrito);
  if (loose) pages += Math.ceil(loose / fmt.ppp);
  return { paginas: pages, formato: fmt.nome, tempo: fmtDuracao(bookWords() / PALAVRAS_POR_MINUTO) };
}
function wordsOwn(n) { return nodeWords({ id: n.id, filhos: [] }); }

// =================== nomes escritos errado ===================

let idx = null;
const cache = new Map();
const lowerSets = new Map(); // id -> { html, set } palavras que aparecem em minúscula no texto

function buildIndex() {
  const tokens = new Map();
  const exact = new Set();
  for (const f of allFichas()) {
    const termo = f._cat === 'termos';
    for (const nome of fichaNames(f)) {
      for (const t of nome.split(/\s+/)) {
        exact.add(lower(t));
        // nomes próprios: só os que começam com maiúscula; termos do glossário: qualquer um com 4+ letras
        if (termo ? t.length < 4 : (t.length < 3 || !/^\p{Lu}/u.test(t))) continue;
        tokens.set(lower(t), { tok: t, lower: lower(t), plain: plain(lower(t)), ficha: f.id, termo });
      }
    }
  }
  idx = {
    tokens: [...tokens.values()],
    termos: [...tokens.values()].filter((t) => t.termo),
    exact,
    ignorados: new Set((S.book.config.nomesIgnorados || []).map(lower)),
  };
  cache.clear();
}

/** Quantas vezes a palavra aparece no livro, exatamente assim (maiúsculas contam). */
function lowerCount(lw) {
  let n = 0;
  for (const { node } of [...walkGen(S.book.manuscrito), ...walkGen(S.book.notas)]) {
    const html = getDoc(node.id);
    let c = lowerSets.get(node.id);
    if (!c || c.html !== html) {
      const set = new Set();
      const counts = new Map();
      for (const m of wordsIn(htmlToText(html))) {
        counts.set(m[0], (counts.get(m[0]) || 0) + 1);
        if (/^\p{Ll}/u.test(m[0])) set.add(m[0]);
      }
      c = { html, set, counts };
      lowerSets.set(node.id, c);
    }
    n += c.counts.get(lw) || 0;
  }
  return n;
}
on('fichas-changed', () => { idx = null; cache.clear(); });
on('doc-changed', () => cache.clear());
on('revisao-changed', () => { idx = null; cache.clear(); });

/** A palavra aparece em minúscula em algum texto? Então é palavra comum, não nome. */
function isCommonWord(lw) {
  return lowerCount(lw) > 0;
}

function lev(a, b, max) {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let best = i;
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) cur[j] = Math.min(cur[j], prev[j - 2] + 1); // letras trocadas
      best = Math.min(best, cur[j]);
    }
    if (best > max) return max + 1;
    prev = cur;
  }
  return prev[b.length];
}

/**
 * Se `word` parece um nome de ficha escrito diferente, devolve o nome certo.
 * Ex.: "Tomaz" ou "Tomas" quando existe "Tomás".
 */
export function typoFor(word) {
  if (!S.book || word.length < 3) return null;
  const maiuscula = /^\p{Lu}/u.test(word);
  if (cache.has(word)) return cache.get(word);
  if (!idx) buildIndex();
  if (!maiuscula && (!idx.termos.length || word.length < 4)) return null;
  let res = null;
  const lw = lower(word);
  if (idx.tokens.length && !idx.exact.has(lw) && !idx.ignorados.has(lw)) {
    const pw = plain(lw);
    let bestD = 99;
    for (const t of maiuscula ? idx.tokens : idx.termos) {
      if (Math.abs(t.lower.length - lw.length) > 2) continue;
      let d;
      if (t.plain === pw) d = 0.5; // só o acento é diferente
      else {
        const max = t.plain.length >= 7 ? 2 : t.plain.length >= 4 ? 1 : 0;
        if (!max) continue;
        if (t.plain[0] !== pw[0]) continue;
        d = lev(pw, t.plain, max);
        if (d > max) continue;
      }
      if (d < bestD) { bestD = d; res = t.tok; }
    }
    if (res && maiuscula && bestD >= 1 && isCommonWord(lw)) res = null;
    // Nome curto (Luke/Lake, Anna/Anne): se a outra forma aparece várias vezes, é outro nome de propósito, não erro.
    if (res && maiuscula && bestD >= 1 && plain(lower(res)).length <= 5 && lowerCount(word) > 2) res = null;
    // em minúscula, uma palavra que aparece muitas vezes é palavra da língua, não erro de digitação
    if (res && !maiuscula && lowerCount(lw) >= 3) res = null;
  }
  cache.set(word, res);
  return res;
}

function ignoreName(word) {
  const list = S.book.config.nomesIgnorados ||= [];
  if (!list.includes(word)) list.push(word);
  markBook();
  emit('revisao-changed');
}

function fixEverywhere(word, sug) {
  emit('run-macro', {
    macro: { nome: `“${word}” → “${sug}”`, passos: [{ buscar: word, substituir: sug, modo: 'texto', maiusculas: true, palavraInteira: true }] },
    escopo: 'livro',
  });
}

/** Janelinha ao clicar num nome sublinhado em vermelho. */
export function typoPopover({ word, sug, range, editor, anchor, cleanup }) {
  const content = h('div.typo-pop',
    h('div', 'Você quis dizer ', h('b', sug), '?'),
    h('div.small.muted', `“${word}” é parecido com um nome das suas fichas.`),
    h('div.typo-btns',
      h('button.btn.small.primary', {
        onclick: () => {
          closePopover();
          editor.page.focus();
          const sel = getSelection();
          sel.removeAllRanges();
          sel.addRange(range);
          document.execCommand('insertText', false, sug);
          editor.save();
        },
      }, 'Trocar aqui'),
      h('button.btn.small', { onclick: () => { closePopover(); fixEverywhere(word, sug); } }, 'Trocar no livro todo'),
      h('button.btn.small.ghost', { onclick: () => { closePopover(); ignoreName(word); toast(`“${word}” não será mais marcado.`); } }, 'Não é erro'),
    ),
  );
  popover(anchor, content, { onClose: cleanup });
}

// =================== janela "Revisão do livro" ===================

let estado = { aba: 'palavras', escopo: 'livro', comuns: false, nomes: false };

function scopeIds(currentId) {
  const ms = [...walkGen(S.book.manuscrito)].map((x) => x.node);
  if (estado.escopo === 'texto' && currentId) return [currentId];
  if (estado.escopo === 'capitulo' && currentId) {
    const f = findNode(currentId);
    let n = f?.node;
    let p = f?.parent;
    while (n && n.tipo === 'cena' && p) { n = p; p = findNode(p.id)?.parent; }
    return n ? [...walkGen([n])].map((x) => x.node.id) : [];
  }
  return ms.filter((n) => n.exportar !== false).map((n) => n.id);
}

function nameTokens() {
  const s = new Set();
  for (const f of allFichas()) for (const n of fichaNames(f)) for (const t of n.split(/\s+/)) s.add(lower(t));
  return s;
}

export function wordFrequency(ids, { comuns = false, nomes = false } = {}) {
  const ign = new Set((S.book.config.palavrasIgnoradas || []).map(lower));
  const names = nomes ? null : nameTokens();
  const counts = new Map();
  let total = 0;
  for (const id of ids) {
    for (const m of wordsIn(htmlToText(getDoc(id)))) {
      total++;
      const w = lower(m[0]);
      if (/^\d+$/.test(w) || w.length < 2) continue;
      if (!comuns && (STOPWORDS.has(w) || w.length < 3)) continue;
      if (names?.has(w) || ign.has(w)) continue;
      counts.set(w, (counts.get(w) || 0) + 1);
    }
  }
  return { total, lista: [...counts].map(([w, n]) => ({ w, n })).sort((a, b) => b.n - a.n || a.w.localeCompare(b.w)).slice(0, 150) };
}

const ARTIGOS = new Set(['o', 'a', 'os', 'as', 'um', 'uma', 'uns', 'umas', 'do', 'da', 'no', 'na', 'ao', 'pelo', 'pela']);

export function phraseFrequency(ids) {
  const ign = new Set((S.book.config.palavrasIgnoradas || []).map(lower));
  const counts = new Map();
  let total = 0;
  for (const id of ids) {
    for (const clause of htmlToText(getDoc(id)).split(/[.!?…;:,()\n"“”«»—–]+/)) {
      const t = wordsIn(clause).map((m) => lower(m[0]));
      total += t.length;
      for (const n of [3, 2]) {
        for (let i = 0; i + n <= t.length; i++) {
          const g = t.slice(i, i + n);
          const fortes = g.filter((w) => w.length > 2 && !STOPWORDS.has(w));
          if (!fortes.length) continue; // só palavras comuns ("que ele", "de um")
          if (n === 2 && (STOPWORDS.has(g[1]) || g[1].length < 3)) continue; // termina pendurado ("deu de")
          if (n === 2 && ARTIGOS.has(g[0])) continue; // "o mar" já aparece na lista de palavras
          const k = g.join(' ');
          if (ign.has(k)) continue;
          counts.set(k, (counts.get(k) || 0) + 1);
        }
      }
    }
  }
  let lista = [...counts].filter(([, n]) => n >= 2).map(([w, n]) => ({ w, n }));
  // tira pares que só existem dentro de um trio com a mesma contagem ("deu de" dentro de "deu de ombros")
  const trios = lista.filter((x) => x.w.split(' ').length === 3);
  lista = lista.filter((x) => x.w.split(' ').length === 3 || !trios.some((t) => t.n === x.n && (` ${t.w} `).includes(` ${x.w} `)));
  lista.sort((a, b) => b.n - a.n || b.w.length - a.w.length);
  return { total, lista: lista.slice(0, 120) };
}

export function bookTypos() {
  const found = new Map();
  for (const { node } of walkGen(S.book.manuscrito)) {
    for (const m of wordsIn(htmlToText(getDoc(node.id)))) {
      const sug = typoFor(m[0]);
      if (!sug) continue;
      const it = found.get(m[0]) || { word: m[0], sug, n: 0, docs: new Map() };
      it.n++;
      it.docs.set(node.id, (it.docs.get(node.id) || 0) + 1);
      found.set(m[0], it);
    }
  }
  return [...found.values()].sort((a, b) => b.n - a.n);
}

export function openBookReview(currentId, aba) {
  if (aba) estado.aba = aba;
  modal({
    titulo: 'Revisão do livro',
    largura: 760,
    corpo: (body, close) => {
      const draw = () => {
        const tabs = h('div.seg', [['palavras', 'Palavras mais usadas'], ['expressoes', 'Expressões repetidas'], ['nomes', 'Nomes escritos diferente'], ['dialogos', 'Diálogos'], ['falas', 'Quem fala']].map(([k, l]) => h('button', {
          class: estado.aba === k ? 'on' : '', onclick: () => { estado.aba = k; draw(); },
        }, l)));
        const content = h('div.rv-content');
        const tools = h('div.rv-tools', tabs);
        if (estado.aba !== 'nomes' && estado.aba !== 'dialogos') {
          tools.append(h('select.input.small', { onchange: (e) => { estado.escopo = e.target.value; draw(); } },
            [['livro', 'Livro todo'], ['capitulo', 'Capítulo aberto'], ['texto', 'Texto aberto']].map(([k, l]) => h('option', { value: k, selected: estado.escopo === k, disabled: k !== 'livro' && !currentId }, l))));
        }
        const ids = scopeIds(currentId);

        if (estado.aba === 'palavras') {
          const { total, lista } = wordFrequency(ids, estado);
          content.append(h('div.rv-opts',
            h('label.check', h('input', { type: 'checkbox', checked: estado.comuns, onchange: (e) => { estado.comuns = e.target.checked; draw(); } }), 'Mostrar palavras comuns (que, de, para…)'),
            h('label.check', h('input', { type: 'checkbox', checked: estado.nomes, onchange: (e) => { estado.nomes = e.target.checked; draw(); } }), 'Mostrar nomes das fichas'),
          ));
          content.append(freqTable(lista, total, close, 'Escreva mais um pouco para ver quais palavras você mais usa.'));
        } else if (estado.aba === 'expressoes') {
          const { total, lista } = phraseFrequency(ids);
          content.append(h('p.muted.small', 'Grupos de 2 ou 3 palavras que aparecem mais de uma vez. Bom para achar cacoetes como “deu de ombros” ou “de repente”.'));
          content.append(freqTable(lista, total, close, 'Nenhuma expressão se repete por enquanto.', 'Expressão'));
        } else if (estado.aba === 'falas') {
          renderSpeakersTab(content, ids, close);
        } else if (estado.aba === 'dialogos') {
          renderDialogTab(content, close);
        } else {
          const lista = bookTypos();
          content.append(h('p.muted.small', 'Palavras com letra maiúscula muito parecidas com um nome das fichas, mas escritas de outro jeito. No texto elas ficam sublinhadas em vermelho.'));
          if (!allFichas().length) content.append(h('div.empty-state', h('p', 'Crie fichas de personagens, lugares ou objetos para o programa saber os nomes certos.')));
          else if (!lista.length) content.append(h('div.empty-state', icon('check', 28), h('p', 'Nenhum nome escrito diferente no livro.')));
          else {
            content.append(h('div.rv-list', lista.map((t) => h('div.rv-typo',
              h('div.rv-typo-main',
                h('span.rv-wrong', t.word), h('span.muted', '→'), h('b', t.sug),
                h('span.muted.small', `${t.n}×`),
                h('span.grow'),
                h('button.btn.small.primary', { onclick: () => { fixEverywhere(t.word, t.sug); setTimeout(draw, 50); } }, 'Trocar todas'),
                h('button.btn.small.ghost', { onclick: () => { ignoreName(t.word); draw(); } }, 'Não é erro'),
              ),
              h('div.tags', [...t.docs].map(([id, n]) => h('button.tag', { onclick: () => { close(); emit('find-word', { buscar: t.word, id }); } }, `${nodePath(id).join(' › ')} · ${n}×`))),
            ))));
          }
        }
        body.replaceChildren(tools, content);
      };
      draw();
    },
  });
}

function freqTable(lista, total, close, vazio, rotulo = 'Palavra') {
  if (!lista.length) return h('div.empty-state', h('p', vazio));
  const max = lista[0].n;
  const ign = S.book.config.palavrasIgnoradas ||= [];
  const rows = lista.map((x, i) => h('div.rv-row',
    h('span.rv-rank', String(i + 1)),
    h('button.rv-word', { title: 'Procurar no livro', onclick: () => { close(); emit('find-word', { buscar: x.w }); } }, x.w),
    h('div.rv-bar', h('span', { style: { width: (x.n / max) * 100 + '%' } })),
    h('span.rv-n', fmtNum(x.n)),
    h('span.rv-per', total ? `${((x.n / total) * 1000).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} ‰` : ''),
    h('button.icon-btn.small', {
      title: 'Esconder da lista',
      onclick: (e) => { ign.push(x.w); markBook(); e.currentTarget.closest('.rv-row').remove(); },
    }, icon('x', 12)),
  ));
  return h('div',
    h('div.rv-head', h('span'), h('span', rotulo), h('span'), h('span', 'Vezes'), h('span', { title: 'A cada mil palavras do texto' }, 'Por mil'), h('span')),
    h('div.rv-list', rows),
    ign.length ? h('div.small.muted', { style: { marginTop: '8px' } }, `${ign.length} escondida(s). `,
      h('button.link', { onclick: (e) => { ign.length = 0; markBook(); e.currentTarget.parentElement.textContent = 'Lista de escondidas apagada. Abra de novo para ver todas.'; } }, 'Mostrar todas de novo')) : null,
  );
}

// =================== nomes sem ficha ===================

const NAO_NOMES = new Set(['deus', 'seu', 'sua', 'dona', 'senhor', 'senhora', 'doutor', 'doutora', 'dr', 'dra', 'sr', 'sra', 'srta', 'rua', 'avenida', 'santo', 'santa', 'são', 'nossa', 'mãe', 'pai', 'tia', 'tio', 'vó', 'vô', 'capítulo', 'parte']);

/**
 * Nomes próprios do texto que ainda não têm ficha: palavras com maiúscula no meio da frase,
 * que aparecem algumas vezes e nunca em minúscula.
 */
export function nomesSemFicha(min = 3) {
  const conhecidos = new Set();
  for (const f of allFichas()) for (const n of fichaNames(f)) for (const t of n.split(/\s+/)) conhecidos.add(lower(t));
  for (const n of S.book.config.nomesIgnorados || []) conhecidos.add(lower(n));
  const vezes = new Map();
  for (const { node } of walkGen(S.book.manuscrito)) {
    for (const line of htmlToText(getDoc(node.id)).split('\n')) {
      for (const m of wordsIn(line)) {
        const w = m[0];
        if (w.length < 3 || !/^\p{Lu}\p{Ll}/u.test(w)) continue;
        if (/(^|[.!?…:;—–"“«]\s*)$/u.test(line.slice(0, m.index))) continue; // começo de frase ou de fala
        const lw = lower(w);
        if (conhecidos.has(lw) || STOPWORDS.has(lw) || NAO_NOMES.has(lw)) continue;
        vezes.set(w, (vezes.get(w) || 0) + 1);
      }
    }
  }
  return [...vezes].filter(([w, n]) => n >= min && lowerCount(lower(w)) === 0)
    .map(([nome, n]) => ({ nome, n })).sort((a, b) => b.n - a.n).slice(0, 30);
}
