// Histórico de versões de um texto: ver, comparar duas versões quaisquer e restaurar.
import { h, fmtDateTime, htmlToText, countWords, fmtNum, sanitizeHtml, parseHtml } from './util.js';
import { S, findNode, getDoc, setDoc, listVersions, readVersion, saveVersion } from './store.js';
import { modal, ask, toast, icon } from './ui.js';
import { editors } from './editor.js';

const AGORA = 'agora';

export async function openHistory(id) {
  const f = findNode(id);
  if (!f) return;
  for (const e of editors) if (e.docId === id) e.save();
  let versions = await listVersions(id);
  let selected = versions[0]?.file || AGORA; // versão que estou vendo
  let contra = AGORA; // com o que comparar ('' = não comparar)
  let mudancas = [];
  let atual = -1;

  modal({
    titulo: `Histórico — ${f.node.titulo}`,
    largura: 1060,
    corpo: (body, close) => {
      const list = h('div.hv-list');
      const preview = h('div.hv-preview');
      const scroll = h('div.hv-scroll', preview);
      const top = h('div.hv-top');
      const actions = h('div.hv-actions');

      const info = (key) => (key === AGORA
        ? { key, ts: Infinity, nome: 'Texto atual', curto: 'agora' }
        : (() => { const v = versions.find((x) => x.file === key); return v ? { key, ts: v.ts, nome: `${fmtDateTime(v.ts)}${v.rotulo !== 'auto' ? ` — ${v.rotulo}` : ''}`, curto: fmtDateTime(v.ts) } : null; })());
      const ler = async (key) => (key === AGORA ? getDoc(id) : (await readVersion(id, key)) || '');

      const drawList = () => {
        const item = (key, titulo, sub) => h('div.hv-item', {
          class: 'hv-item' + (selected === key ? ' sel' : '') + (contra === key && selected !== key ? ' cmp' : ''),
          title: 'Clique para ver. Shift+clique para comparar com a versão que está aberta.',
          onclick: (e) => {
            if (e.shiftKey && key !== selected) contra = key;
            else { selected = key; if (contra === key) contra = key === AGORA ? '' : AGORA; }
            drawList();
            show();
          },
        }, h('b', titulo), h('small', sub, contra === key && selected !== key ? h('span.hv-tag', ' · comparando') : null));
        list.replaceChildren(
          h('button.btn.small', {
            onclick: async () => {
              const nome = await ask('Salvar versão', { label: 'Dê um nome para lembrar (ex.: “antes da revisão”)', valor: 'versão ' + new Date().toLocaleDateString('pt-BR') });
              if (nome == null) return;
              await saveVersion(id, getDoc(id), nome || 'manual');
              versions = await listVersions(id);
              drawList();
              toast('Versão salva.');
            },
          }, icon('save', 14), 'Salvar versão agora'),
          item(AGORA, 'Agora', `${fmtNum(countWords(htmlToText(getDoc(id))))} palavras`),
          ...versions.map((v) => item(v.file, fmtDateTime(v.ts), v.rotulo === 'auto' ? 'automática' : v.rotulo)),
          !versions.length ? h('p.muted.small', `Ainda não há versões. Elas são criadas sozinhas enquanto você escreve (a cada ${S.book.config.versaoMinutos || 15} minutos de trabalho).`) : null,
          versions.length ? h('p.muted.small.hv-hint', 'Dica: Shift+clique numa versão para compará-la com a que está aberta.') : null,
        );
      };

      const irPara = (k) => {
        if (!mudancas.length) return;
        atual = (k + mudancas.length) % mudancas.length;
        mudancas.forEach((el, i) => el.classList.toggle('diff-cur', i === atual));
        const el = mudancas[atual];
        scroll.scrollTo({ top: el.offsetTop - scroll.clientHeight / 3, behavior: 'smooth' });
        const pos = actions.querySelector('.hv-pos');
        if (pos) pos.textContent = `${atual + 1} de ${mudancas.length}`;
      };

      const show = async () => {
        const a = info(selected);
        if (!a) { selected = AGORA; return show(); }
        const htmlA = await ler(selected);
        const opcoes = [['', 'Não comparar'], [AGORA, 'Texto atual'], ...versions.map((v) => [v.file, fmtDateTime(v.ts) + (v.rotulo !== 'auto' ? ` — ${v.rotulo}` : '')])].filter(([k]) => k !== selected);
        if (!opcoes.some(([k]) => k === contra)) contra = '';
        top.replaceChildren(
          h('div.hv-title', h('b', a.nome), ` · ${fmtNum(countWords(htmlToText(htmlA)))} palavras`),
          h('label.hv-cmp', 'Comparar com ',
            h('select.input.small', { onchange: (e) => { contra = e.target.value; drawList(); show(); } },
              opcoes.map(([k, l]) => h('option', { value: k, selected: contra === k }, l)))),
        );

        mudancas = [];
        atual = -1;
        let resumo = null;
        if (contra) {
          const b = info(contra);
          const htmlB = await ler(contra);
          // sempre do mais antigo para o mais novo
          const [velho, novo, de, para] = a.ts <= b.ts ? [htmlA, htmlB, a, b] : [htmlB, htmlA, b, a];
          const r = diffView(velho, novo);
          preview.replaceChildren(r.el);
          mudancas = [...r.el.children].filter((x) => x.matches('.diff-del, .diff-add, .diff-mod'));
          const d = countWords(htmlToText(novo)) - countWords(htmlToText(velho));
          resumo = h('div.hv-resumo',
            h('span', 'De ', h('b', de.curto), ' para ', h('b', para.curto), ': '),
            r.total ? h('span', [
              r.mod ? `${r.mod} ${r.mod === 1 ? 'parágrafo alterado' : 'parágrafos alterados'}` : null,
              r.add ? `${r.add} ${r.add === 1 ? 'novo' : 'novos'}` : null,
              r.del ? `${r.del} ${r.del === 1 ? 'removido' : 'removidos'}` : null,
            ].filter(Boolean).join(', ')) : h('span', 'nenhuma diferença'),
            h('span', { class: d > 0 ? 'pos' : d < 0 ? 'neg' : 'muted' }, ` (${d > 0 ? '+' : ''}${fmtNum(d)} palavras)`),
          );
        } else {
          preview.innerHTML = sanitizeHtml(htmlA);
        }
        top.append(resumo);

        actions.replaceChildren(
          mudancas.length ? h('div.hv-nav',
            h('button.icon-btn', { title: 'Mudança anterior', onclick: () => irPara(atual - 1) }, icon('up', 15)),
            h('button.icon-btn', { title: 'Próxima mudança', onclick: () => irPara(atual + 1) }, icon('down', 15)),
            h('span.hv-pos.muted.small', `${mudancas.length} ${mudancas.length === 1 ? 'mudança' : 'mudanças'}`)) : null,
          h('span.grow'),
          h('button.btn', { onclick: async () => { await navigator.clipboard.writeText(htmlToText(htmlA)); toast('Texto copiado.'); } }, icon('copy', 14), 'Copiar este texto'),
          selected !== AGORA ? h('button.btn.primary', {
            onclick: async () => {
              await saveVersion(id, getDoc(id), 'antes de restaurar');
              setDoc(id, htmlA);
              toast('Versão restaurada. O texto que estava antes foi guardado no histórico.');
              close();
            },
          }, 'Restaurar esta versão') : null,
        );
        scroll.scrollTop = 0;
      };

      body.append(h('div.hv-layout', list, h('div.hv-main', top, scroll, actions)));
      drawList();
      show();
    },
  });
}

// =================== comparação ===================

function lcsTable(a, b, eq) {
  const n = a.length;
  const m = b.length;
  const dp = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) dp[i][j] = eq(a[i], b[j]) ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
  return dp;
}

/** Sequência de operações: ['=', a, b] | ['-', a] | ['+', b] */
function diffOps(a, b, eq) {
  const dp = lcsTable(a, b, eq);
  const ops = [];
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    if (eq(a[i], b[j])) { ops.push(['=', a[i], b[j]]); i++; j++; } else if (dp[i + 1][j] >= dp[i][j + 1]) ops.push(['-', a[i++]]); else ops.push(['+', b[j++]]);
  }
  while (i < a.length) ops.push(['-', a[i++]]);
  while (j < b.length) ops.push(['+', b[j++]]);
  return ops;
}

const tokens = (t) => t.match(/\s+|[\p{L}\p{N}]+(?:[-'’][\p{L}\p{N}]+)*|[^\s\p{L}\p{N}]/gu) || [];

/** Quanto dois parágrafos se parecem (0 a 1), pelas palavras. */
function parecido(t1, t2) {
  const a = tokens(t1).filter((x) => x.trim());
  const b = tokens(t2).filter((x) => x.trim());
  if (!a.length || !b.length) return 0;
  if (a.length * b.length > 250000) return 0;
  const dp = lcsTable(a, b, (x, y) => x === y);
  return (2 * dp[0][0]) / (a.length + b.length);
}

/** Parágrafo alterado: mostra só as palavras que saíram (riscadas) e as que entraram. */
function inlineDiff(velho, novo) {
  const el = novo.el.cloneNode(false);
  el.classList.add('diff-mod');
  const a = tokens(velho.key);
  const b = tokens(novo.key);
  const ops = diffOps(a, b, (p, q) => p === q);
  // Junta trocas vizinhas: "No dia" → "Na manhã" vira <del>No dia</del><ins>Na manhã</ins>.
  let sai = '';
  let entra = '';
  const despeja = () => {
    if (sai) el.append(h('del', sai));
    if (entra) el.append(h('ins', entra));
    sai = '';
    entra = '';
  };
  ops.forEach(([op, x, y], k) => {
    if (op === '=') {
      const espaco = !y.trim();
      const proxMuda = ops[k + 1] && ops[k + 1][0] !== '=';
      if (espaco && (sai || entra) && proxMuda) { sai += x; entra += y; return; }
      despeja();
      el.append(y);
    } else if (op === '-') sai += x;
    else entra += x;
  });
  despeja();
  return el;
}

function diffView(oldHtml, newHtml) {
  const paras = (html) => [...parseHtml(sanitizeHtml(html)).children].map((el) => ({ el, key: el.textContent.replace(/\s+/g, ' ').trim() }));
  const ops = diffOps(paras(oldHtml), paras(newHtml), (x, y) => x.key === y.key);
  const out = h('div');
  const cont = { mod: 0, add: 0, del: 0 };
  const whole = (p, cls) => { const el = p.el.cloneNode(true); el.classList.add(cls); out.append(el); };
  let k = 0;
  while (k < ops.length) {
    if (ops[k][0] === '=') { out.append(ops[k][2].el.cloneNode(true)); k++; continue; }
    // um bloco de mudanças entre dois trechos iguais
    const dels = [];
    const adds = [];
    while (k < ops.length && ops[k][0] !== '=') { (ops[k][0] === '-' ? dels : adds).push(ops[k][1]); k++; }
    // emparelha parágrafos parecidos como "alterados"
    const usados = new Set();
    for (const d of dels) {
      let melhor = -1;
      let nota = 0.45;
      adds.forEach((a, i) => { if (usados.has(i)) return; const s = parecido(d.key, a.key); if (s > nota) { nota = s; melhor = i; } });
      d.par = melhor;
      if (melhor >= 0) usados.add(melhor);
    }
    let ai = 0;
    for (const d of dels) {
      if (d.par < 0) { whole(d, 'diff-del'); cont.del++; continue; }
      while (ai < d.par) { if (!usados.has(ai)) { whole(adds[ai], 'diff-add'); cont.add++; } ai++; }
      out.append(inlineDiff(d, adds[d.par]));
      cont.mod++;
      ai = Math.max(ai, d.par + 1);
    }
    for (; ai < adds.length; ai++) if (!usados.has(ai)) { whole(adds[ai], 'diff-add'); cont.add++; }
  }
  const total = cont.mod + cont.add + cont.del;
  out.prepend(h('div.diff-legend', total
    ? [h('span', h('del', 'riscado'), ' saiu'), h('span', h('ins', 'verde'), ' entrou'), h('span.diff-del', 'parágrafo removido'), h('span.diff-add', 'parágrafo novo')]
    : 'Os dois textos são iguais.'));
  return { el: out, total, ...cont };
}

export { diffView };
