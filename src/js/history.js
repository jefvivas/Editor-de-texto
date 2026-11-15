// Histórico de versões de um texto: ver, comparar e restaurar.
import { h, fmtDateTime, htmlToText, countWords, fmtNum, sanitizeHtml, parseHtml } from './util.js';
import { S, findNode, getDoc, setDoc, listVersions, readVersion, saveVersion } from './store.js';
import { modal, ask, toast, icon } from './ui.js';
import { editors } from './editor.js';

export async function openHistory(id) {
  const f = findNode(id);
  if (!f) return;
  for (const e of editors) if (e.docId === id) e.save();
  let versions = await listVersions(id);
  let selected = null;
  let compare = true;

  modal({
    titulo: `Histórico — ${f.node.titulo}`,
    largura: 1000,
    corpo: (body, close) => {
      const list = h('div.hv-list');
      const preview = h('div.hv-preview');
      const info = h('div.hv-info');
      const actions = h('div.hv-actions');

      const drawList = () => {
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
          h('div.hv-now', { class: 'hv-item' + (selected == null ? ' sel' : ''), onclick: () => { selected = null; drawList(); show(); } },
            h('b', 'Agora'), h('small', `${fmtNum(countWords(htmlToText(getDoc(id))))} palavras`)),
          ...versions.map((v) => h('div.hv-item', {
            class: 'hv-item' + (selected?.file === v.file ? ' sel' : ''),
            onclick: () => { selected = v; drawList(); show(); },
          }, h('b', fmtDateTime(v.ts)), h('small', v.rotulo === 'auto' ? 'automática' : v.rotulo))),
        );
        if (!versions.length) list.append(h('p.muted.small', 'Ainda não há versões. Elas são criadas sozinhas enquanto você escreve (a cada ' + (S.book.config.versaoMinutos || 15) + ' minutos de trabalho).'));
      };

      const show = async () => {
        const now = getDoc(id);
        if (!selected) {
          preview.innerHTML = now;
          info.textContent = 'Texto atual';
          actions.replaceChildren();
          return;
        }
        const old = await readVersion(id, selected.file) || '';
        const wOld = countWords(htmlToText(old));
        const wNow = countWords(htmlToText(now));
        const d = wNow - wOld;
        info.replaceChildren(
          h('b', fmtDateTime(selected.ts)), ` · ${fmtNum(wOld)} palavras · `,
          h('span', { class: d > 0 ? 'pos' : d < 0 ? 'neg' : '' }, d === 0 ? 'mesmo tamanho de agora' : `${d > 0 ? '+' : ''}${fmtNum(d)} desde então`),
        );
        if (compare) preview.replaceChildren(diffView(old, now)); else preview.innerHTML = sanitizeHtml(old);
        actions.replaceChildren(
          h('label.check', h('input', { type: 'checkbox', checked: compare, onchange: (e) => { compare = e.target.checked; show(); } }), 'Mostrar o que mudou até agora'),
          h('span.grow'),
          h('button.btn', {
            onclick: async () => { await navigator.clipboard.writeText(htmlToText(old)); toast('Texto copiado.'); },
          }, icon('copy', 14), 'Copiar texto'),
          h('button.btn.primary', {
            onclick: async () => {
              await saveVersion(id, now, 'antes de restaurar');
              setDoc(id, old);
              toast('Versão restaurada. O texto que estava antes foi guardado no histórico.');
              close();
            },
          }, 'Restaurar esta versão'),
        );
      };

      body.append(h('div.hv-layout', list, h('div.hv-main', info, h('div.hv-scroll', preview), actions)));
      drawList();
      show();
    },
  });
}

/** Comparação por parágrafos: removidos em vermelho, novos em verde. */
function diffView(oldHtml, newHtml) {
  const paras = (html) => [...parseHtml(sanitizeHtml(html)).children].map((el) => ({ el, key: el.textContent.trim() }));
  const a = paras(oldHtml);
  const b = paras(newHtml);
  const n = a.length;
  const m = b.length;
  // LCS por parágrafos
  const dp = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) dp[i][j] = a[i].key === b[j].key ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
  const out = h('div');
  let i = 0;
  let j = 0;
  let changes = 0;
  const push = (p, cls) => { const el = p.el.cloneNode(true); if (cls) el.classList.add(cls); out.append(el); };
  while (i < n && j < m) {
    if (a[i].key === b[j].key) { push(a[i]); i++; j++; } else if (dp[i + 1][j] >= dp[i][j + 1]) { push(a[i], 'diff-del'); i++; changes++; } else { push(b[j], 'diff-add'); j++; changes++; }
  }
  while (i < n) { push(a[i++], 'diff-del'); changes++; }
  while (j < m) { push(b[j++], 'diff-add'); changes++; }
  out.prepend(h('div.diff-legend', changes ? [h('span.diff-del', 'Trecho da versão antiga que não existe mais'), h('span.diff-add', 'Trecho novo')] : 'Nenhuma diferença nos parágrafos.'));
  return out;
}
