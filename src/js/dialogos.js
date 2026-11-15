// Diálogos: quanto do texto é fala e avisos de pontuação de diálogo.
//
// Regras (padrão brasileiro):
//   — Vamos embora — disse ela. — Já está tarde.
//   · a fala começa com travessão (—), não com hífen (-) nem meia-risca (–);
//   · antes do travessão do narrador não vai ponto nem vírgula ("— Vamos. — disse" está errado);
//   · o livro deve usar um só estilo: travessão OU aspas; com OU sem espaço depois do travessão;
//   · aspas abertas precisam ser fechadas.
import { h, htmlToText, countWords, fmtNum } from './util.js';
import { S, on, emit, getDoc, walkGen, bookRows, nodePath } from './store.js';
import { fichaRegex, avatar, sugestoesFichas } from './fichas.js';
import { icon, popover, closePopover } from './ui.js';

let styleCache = null;
on('doc-changed', () => { styleCache = null; });

const startsDash = (t) => t[0] === '—' || t[0] === '–' || (t[0] === '-' && /^-\s*\p{L}/u.test(t));

/** Estilo que a maior parte do livro usa nas falas. */
export function bookStyle() {
  if (styleCache) return styleCache;
  let trav = 0; let aspas = 0; let comEsp = 0; let semEsp = 0;
  for (const { node } of walkGen(S.book.manuscrito)) {
    for (const line of htmlToText(getDoc(node.id)).split('\n')) {
      const t = line.trimStart();
      if (!t) continue;
      if (startsDash(t)) { trav++; if (/\s/.test(t[1] || '')) comEsp++; else semEsp++; } else if ('“"«'.includes(t[0])) aspas++;
    }
  }
  styleCache = { trav, aspas, comEsp, semEsp, espaco: comEsp >= semEsp };
  return styleCache;
}

const minoria = (parte, total) => total >= 4 && parte / total <= 0.3;

/** Analisa um parágrafo. Posições relativas ao texto do parágrafo. */
export function analyzePara(text, style = bookStyle()) {
  const fala = [];
  const prob = [];
  const lead = text.length - text.trimStart().length;
  const rest = text.slice(lead);
  // linha decorativa ("———————", "- - -") não é fala
  if (/^\s*([—–_=~*-]\s*){3,}$/.test(text)) return { fala: [], prob: [], falaWords: 0, words: 0 };

  // Onde a fala começa: no início do parágrafo ("— Vamos") ou depois da narração ("Ana sorriu. — Vamos").
  const comeca = rest && startsDash(rest);
  let inicio = comeca ? lead : -1;
  if (!comeca) {
    const meio = /[.!?…:]\s+([—–])\s?(?=\S)/u.exec(text);
    if (meio) inicio = meio.index + meio[0].indexOf(meio[1]);
  }

  if (comeca) {
    const temEsp = /\s/.test(text[lead + 1] || '');
    if (rest[0] !== '—') {
      prob.push({ s: lead, e: lead + 1, tipo: 'hifen', msg: 'A fala começa com hífen (-) ou meia-risca (–). O certo é o travessão (—).', fix: '—' });
    } else {
      const tot = style.comEsp + style.semEsp;
      if (style.espaco && !temEsp && minoria(style.semEsp, tot)) prob.push({ s: lead, e: lead + 1, tipo: 'espaco', msg: 'No resto do livro há um espaço depois do travessão que abre a fala; aqui não.', fix: '— ' });
      if (!style.espaco && temEsp && minoria(style.comEsp, tot)) prob.push({ s: lead, e: lead + 2, tipo: 'espaco', msg: 'No resto do livro não há espaço depois do travessão que abre a fala; aqui há.', fix: '—' });
    }
    if (minoria(style.trav, style.trav + style.aspas)) {
      prob.push({ s: lead, e: lead + 1, tipo: 'estilo', msg: 'A maior parte do livro usa aspas nas falas; aqui foi usado travessão.', fix: null });
    }
  }
  if (inicio >= 0) {
    // Alterna fala / narrador a cada travessão cercado de espaço.
    let isFala = true;
    let segStart = inicio + 1;
    const re = /\s([—–]|-(?=\s))\s?/g;
    re.lastIndex = inicio + 1;
    let m;
    while ((m = re.exec(text))) {
      const dash = m.index + m[0].indexOf(m[1]);
      if (isFala) {
        fala.push([segStart, m.index]);
        const before = text.slice(segStart, m.index).trimEnd();
        const last = before.at(-1);
        const after = text.slice(m.index + m[0].length);
        // reticências ("Seu Daniel... — disse ela") estão certas; só o ponto simples e a vírgula são erro
        if ((last === ',' || (last === '.' && !before.endsWith('..'))) && /^\p{Ll}/u.test(after)) {
          const p = segStart + before.length - 1;
          prob.push({
            s: p, e: p + 1, tipo: 'pontuacao', fix: '',
            msg: last === '.'
              ? 'Antes do comentário do narrador não vai ponto. O certo é: “— Vamos — disse ela.”'
              : 'Antes do travessão do narrador não vai vírgula. O certo é: “— Vamos — disse ela.”',
          });
        }
      }
      if (m[1] !== '—') prob.push({ s: dash, e: dash + 1, tipo: 'hifen', msg: 'O travessão do narrador foi escrito com hífen ou meia-risca. O certo é “—”.', fix: '—' });
      isFala = !isFala;
      segStart = m.index + m[0].length;
    }
    if (isFala) fala.push([segStart, text.length]);
  } else if (rest && '“"«'.includes(rest[0]) && minoria(style.aspas, style.trav + style.aspas)) {
    prob.push({ s: lead, e: lead + 1, tipo: 'estilo', msg: 'O livro usa travessão na maior parte das falas; aqui a fala está entre aspas.', fix: null });
  }

  // Falas e pensamentos entre aspas, em qualquer parágrafo.
  for (const m of text.matchAll(/“[^”]*”|«[^»]*»|"[^"]*"/g)) fala.push([m.index + 1, m.index + m[0].length - 1]);

  // Aspas sem par.
  const abre = [...text.matchAll(/“/g)].map((m) => m.index);
  const fecha = [...text.matchAll(/”/g)].map((m) => m.index);
  if (abre.length > fecha.length) prob.push({ s: abre.at(-1), e: abre.at(-1) + 1, tipo: 'aspas', msg: 'Aspas abertas (“) que não foram fechadas neste parágrafo.', fix: null });
  else if (fecha.length > abre.length) prob.push({ s: fecha[0], e: fecha[0] + 1, tipo: 'aspas', msg: 'Aspas fechadas (”) sem ter sido abertas neste parágrafo.', fix: null });
  const retas = [...text.matchAll(/"/g)].map((m) => m.index);
  if (retas.length % 2) prob.push({ s: retas.at(-1), e: retas.at(-1) + 1, tipo: 'aspas', msg: 'Aspas retas (") sem par neste parágrafo.', fix: null });

  // junta trechos de fala que se sobrepõem
  fala.sort((a, b) => a[0] - b[0]);
  const merged = [];
  for (const f of fala) {
    if (f[1] <= f[0]) continue;
    const last = merged.at(-1);
    if (last && f[0] <= last[1]) last[1] = Math.max(last[1], f[1]); else merged.push([...f]);
  }
  const falaWords = merged.reduce((a, [s, e]) => a + countWords(text.slice(s, e)), 0);
  return { fala: merged, prob, falaWords, words: countWords(text) };
}

/** Totais de um conjunto de textos. */
export function dialogStats(ids) {
  const style = bookStyle();
  let words = 0; let falaWords = 0; let falas = 0;
  const probs = [];
  for (const id of ids) {
    for (const line of htmlToText(getDoc(id)).split('\n')) {
      if (!line.trim()) continue;
      const r = analyzePara(line, style);
      words += r.words;
      falaWords += r.falaWords;
      if (r.fala.length) falas++;
      for (const p of r.prob) probs.push({ ...p, id, trecho: line.trim() });
    }
  }
  return { words, falaWords, falas, pct: words ? falaWords / words : 0, probs };
}

/** Janelinha ao clicar num aviso de diálogo no texto. */
export function dialogPopover({ p, range, editor, anchor, cleanup }) {
  const content = h('div.typo-pop',
    h('div', p.msg),
    p.fix != null ? h('div.typo-btns',
      h('button.btn.small.primary', {
        onclick: () => {
          closePopover();
          editor.page.focus();
          const sel = getSelection();
          sel.removeAllRanges();
          sel.addRange(range);
          if (p.fix) document.execCommand('insertText', false, p.fix); else document.execCommand('delete');
          editor.save();
        },
      }, p.fix ? `Corrigir para “${p.fix.trim()}”` : 'Corrigir (apagar)'),
    ) : null,
  );
  popover(anchor, content, { onClose: cleanup });
}

const TIPOS = { hifen: 'Hífen no lugar de travessão', pontuacao: 'Ponto ou vírgula antes do narrador', espaco: 'Espaço depois do travessão diferente do resto', estilo: 'Estilo diferente (travessão × aspas)', aspas: 'Aspas sem par' };

/** Aba "Diálogos" da janela de revisão do livro. */
export function renderDialogTab(container, close) {
  const style = bookStyle();
  const rows = bookRows(false);
  const totalStyle = style.trav + style.aspas;
  const estilo = !totalStyle ? 'ainda sem falas suficientes para saber'
    : style.trav >= style.aspas ? `travessão${style.comEsp + style.semEsp ? (style.espaco ? ' com espaço depois (“— Olá”)' : ' sem espaço depois (“—Olá”)') : ''}` : 'aspas';
  const all = dialogStats(rows.filter((r) => !r.header).flatMap((r) => r.ids));
  container.append(h('div.dlg-summary',
    h('div', h('b.dlg-pct', `${Math.round(all.pct * 100)}%`), h('span.muted.small', ' do livro é diálogo')),
    h('div.small', 'Estilo das falas: ', h('b', estilo)),
    h('div.small', all.probs.length ? h('span', { style: { color: 'var(--warn)' } }, `${all.probs.length} ${all.probs.length === 1 ? 'aviso' : 'avisos'}`) : h('span', { style: { color: 'var(--ok)' } }, 'nenhum aviso')),
  ));

  const table = h('div.dlg-table', h('div.dlg-row.head', h('span', 'Capítulo'), h('span', 'Diálogo'), h('span'), h('span', 'Avisos')));
  for (const r of rows) {
    if (r.header) { table.append(h('div.dlg-group', { style: { paddingLeft: r.depth * 14 + 'px' } }, r.titulo)); continue; }
    const st = dialogStats(r.ids);
    table.append(h('div.dlg-row',
      h('button.rv-word', { style: { paddingLeft: r.depth * 14 + 'px' }, onclick: () => { close(); emit('open-doc', r.ids[0]); emit('set-revisao', { k: 'dialogo', v: true }); } }, r.titulo),
      h('div.rv-bar', h('span', { style: { width: Math.round(st.pct * 100) + '%', background: '#3b6fb6' } })),
      h('span.rv-n', st.words ? `${Math.round(st.pct * 100)}%` : '—'),
      h('span.rv-n', { style: { color: st.probs.length ? 'var(--warn)' : 'var(--muted)' } }, st.probs.length ? String(st.probs.length) : '·'),
    ));
  }
  container.append(table);

  if (all.probs.length) {
    const byTipo = {};
    for (const p of all.probs) (byTipo[p.tipo] ||= []).push(p);
    container.append(h('h4.dlg-h', 'Avisos'));
    for (const [tipo, list] of Object.entries(byTipo)) {
      container.append(h('details.dlg-det', { open: Object.keys(byTipo).length === 1 },
        h('summary', `${TIPOS[tipo] || tipo} · ${list.length}`),
        ...list.slice(0, 60).map((p) => h('button.dlg-item', {
          onclick: () => { close(); emit('open-doc', p.id); emit('set-revisao', { k: 'dialogo', v: true }); },
        }, h('span.muted.small', nodePath(p.id).join(' › ')), h('span.dlg-snip', snippet(p.trecho, p.s)))),
      ));
    }
  }
}

function snippet(t, s) {
  const a = Math.max(0, s - 40);
  return (a ? '…' : '') + t.slice(a, s + 60) + (t.length > s + 60 ? '…' : '');
}


// =================== quem fala ===================

const VERBOS = 'disse|diz|perguntou|pergunta|respondeu|responde|gritou|grita|sussurrou|sussurra|falou|fala|murmurou|murmura|exclamou|retrucou|retruca|completou|continuou|explicou|insistiu|comentou|declarou|berrou|afirmou|indagou|questionou|repetiu|concordou|protestou|resmungou|riu|suspirou|interrompeu|chamou|avisou|lembrou|emendou|acrescentou|ordenou|implorou|confessou|admitiu';
const RE_VERBO = new RegExp(`(?<![\p{L}])(?:${VERBOS})\s+(?:(?:o|a)\s+)?([\p{L}]+)`, 'giu');
const PRONOMES = new Set(['ela', 'ele', 'elas', 'eles', 'você', 'eu', 'nós']);

/**
 * Atribui cada fala a um personagem.
 * 1) nome logo depois do verbo do narrador ("— Vamos — disse Ana");
 * 2) senão, o primeiro nome de personagem fora das falas ("Ana olhou. — Vamos?");
 * 3) senão, numa conversa a dois, alterna com quem falou antes ("disse ela").
 */
export function speakerStats(ids) {
  const style = bookStyle();
  const people = S.fichas.personagens.map((p) => ({ p, re: fichaRegex(p) })).filter((x) => x.re);
  const byName = (word) => people.find(({ re }) => { re.lastIndex = 0; const m = re.exec(word); return m && m.index === 0; })?.p.id || null;
  const st = new Map(people.map(({ p }) => [p.id, { ficha: p, palavras: 0, falas: 0, inferidas: 0 }]));
  const sem = { palavras: 0, falas: 0 };
  let total = 0;
  for (const id of ids) {
    let prev = [];
    for (const line of htmlToText(getDoc(id)).split('\n')) {
      if (!line.trim()) continue;
      const r = analyzePara(line, style);
      if (!r.fala.length || !r.falaWords) { prev = []; continue; }
      const inFala = (i) => r.fala.some(([s, e]) => i >= s && i < e);
      let quem = null;
      let pronome = false;
      RE_VERBO.lastIndex = 0;
      for (const m of line.matchAll(RE_VERBO)) {
        if (inFala(m.index)) continue;
        const depois = line.slice(m.index + m[0].length - m[1].length);
        if (PRONOMES.has(m[1].toLocaleLowerCase('pt-BR'))) { pronome = true; break; }
        quem = byName(depois);
        if (quem) break;
      }
      if (!quem && !pronome) {
        let pos = Infinity;
        for (const { p, re } of people) {
          re.lastIndex = 0;
          let m;
          while ((m = re.exec(line))) { if (!inFala(m.index)) { if (m.index < pos) { pos = m.index; quem = p.id; } break; } }
        }
      }
      let inferida = false;
      if (!quem && prev.length >= 2 && prev.at(-1) && prev.at(-2) && prev.at(-1) !== prev.at(-2)) { quem = prev.at(-2); inferida = true; }
      total += r.falaWords;
      if (quem && st.has(quem)) {
        const s = st.get(quem);
        s.palavras += r.falaWords; s.falas++; if (inferida) s.inferidas++;
      } else { sem.palavras += r.falaWords; sem.falas++; }
      prev.push(quem);
    }
  }
  return { lista: [...st.values()].filter((s) => s.falas).sort((a, b) => b.palavras - a.palavras), sem, total };
}

export function renderSpeakersTab(container, ids, close) {
  if (!S.fichas.personagens.length) {
    container.append(h('div.empty-state', h('p', 'Crie fichas de personagens para o programa saber quem está falando.')));
    return;
  }
  const { lista, sem, total } = speakerStats(ids);
  container.append(h('p.muted.small', 'Quem fala cada fala é deduzido pelo comentário do narrador (“— Vamos — disse Ana”), pelo nome perto da fala e, em conversas a dois, pela alternância. É uma estimativa.'));
  if (!total) { container.append(h('div.empty-state', h('p', 'Nenhuma fala encontrada neste trecho.'))); return; }
  const max = Math.max(1, ...lista.map((s) => s.palavras));
  const rows = lista.map((s) => h('div.sp-row',
    avatar(s.ficha, 24),
    h('button.rv-word', { onclick: () => { close(); emit('open-ficha', s.ficha.id); } }, s.ficha.nome),
    h('div.rv-bar', h('span', { style: { width: (s.palavras / max) * 100 + '%', background: s.ficha.cor || 'var(--accent)' } })),
    h('span.rv-n', fmtNum(s.palavras)),
    h('span.rv-n', { title: s.inferidas ? `${s.inferidas} deduzidas pela alternância da conversa` : '' }, `${s.falas}`),
    h('span.rv-per', `${Math.round((s.palavras / total) * 100)}%`),
  ));
  const calados = S.fichas.personagens.filter((p) => !lista.some((s) => s.ficha.id === p.id));
  container.append(...[
    h('div.sp-row.head', h('span'), h('span', 'Personagem'), h('span'), h('span', 'Palavras'), h('span', 'Falas'), h('span', 'do diálogo')),
    h('div.rv-list', rows),
    sem.falas ? h('p.small.muted', { style: { marginTop: '10px' } }, `Sem identificar: ${sem.falas} ${sem.falas === 1 ? 'fala' : 'falas'} (${fmtNum(sem.palavras)} palavras). Acontece quando a fala não tem nome perto, como “— disse ela”, fora de uma conversa a dois.`) : null,
    calados.length ? h('p.small.muted', `Não falam neste trecho: ${calados.map((p) => p.nome).join(', ')}.`) : null,
    sugestoesFichas({ onCriar: () => { container.replaceChildren(); renderSpeakersTab(container, ids, close); } }),
  ].filter(Boolean));
}
