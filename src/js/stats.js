// Metas e progresso: total, meta diária, prazo, sequência de dias e palavras por capítulo.
import { h, fmtNum, today } from './util.js';
import { S, on, markBook, bookWords, todayWords, nodeWords, STATUS, walkGen } from './store.js';
import { bookPages, readingInfo, FORMATOS_PAGINA } from './analise.js';

let viewEl;
export function initStats(el) {
  viewEl = el;
}

function dayKey(d) { return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; }
function written(k) { const d = S.book.dias[k]; return d ? Math.max(0, (d.fim ?? d.inicio) - d.inicio) : 0; }

export function render() {
  if (!S.book) return;
  const m = S.book.metas;
  const total = bookWords();
  const hoje = todayWords();
  const meta = Number(m.livro) || 0;
  const diaria = Number(m.diaria) || 0;
  const bp = bookPages();

  // prazo
  let prazoTxt = 'Sem prazo definido';
  let porDia = null;
  if (m.prazo) {
    const dias = Math.ceil((new Date(m.prazo + 'T23:59:59') - new Date()) / 86400000);
    const falta = Math.max(0, meta - total);
    if (dias > 0) { porDia = Math.ceil(falta / dias); prazoTxt = `${dias} ${dias === 1 ? 'dia' : 'dias'} até ${new Date(m.prazo + 'T12:00').toLocaleDateString('pt-BR')}`; } else prazoTxt = 'O prazo passou';
  }

  // sequência de dias batendo a meta
  let seq = 0;
  const d = new Date();
  if (written(dayKey(d)) < (diaria || 1)) d.setDate(d.getDate() - 1);
  while (written(dayKey(d)) >= (diaria || 1)) { seq++; d.setDate(d.getDate() - 1); }

  // últimos 30 dias
  const days = [];
  for (let i = 29; i >= 0; i--) {
    const x = new Date();
    x.setDate(x.getDate() - i);
    days.push({ k: dayKey(x), d: x, n: written(dayKey(x)) });
  }
  const max = Math.max(diaria, ...days.map((x) => x.n), 1);
  const sum30 = days.reduce((a, x) => a + x.n, 0);
  const active = days.filter((x) => x.n > 0).length;

  const input = (label, key, type = 'number', ph = '') => h('label.field', h('span.lbl', label), h('input.input', {
    type, value: m[key] || '', placeholder: ph,
    onchange: (e) => { m[key] = type === 'number' ? Math.max(0, parseInt(e.target.value, 10) || 0) : e.target.value; markBook(); render(); },
  }));

  const kpi = (label, value, sub, pct) => h('div.kpi', h('span.kpi-l', label), h('b.kpi-v', value), sub ? h('span.kpi-s', sub) : null,
    pct != null ? h('div.bar', h('span', { style: { width: Math.min(100, pct) + '%' } })) : null);

  const chart = h('div.chart', days.map((x) => h('div.col', { title: `${x.d.toLocaleDateString('pt-BR')}: ${fmtNum(x.n)} palavras` },
    h('div.colbar', { class: 'colbar' + (diaria && x.n >= diaria ? ' hit' : '') + (x.k === today() ? ' today' : ''), style: { height: (x.n / max) * 100 + '%' } }),
    h('span.collbl', x.d.getDate() === 1 || x.k === today() || days.indexOf(x) % 5 === 0 ? String(x.d.getDate()) : ''),
  )));
  // a área das barras tem 160px de altura, com 18px de legenda embaixo
  if (diaria) chart.append(h('div.goal-line', { style: { bottom: `${18 + (diaria / max) * 160}px` }, title: `Meta diária: ${fmtNum(diaria)}` }));

  // por capítulo
  const rows = [];
  for (const { node, depth } of walkGen(S.book.manuscrito)) {
    if (node.tipo === 'cena' && depth > 0) continue;
    rows.push({ node, depth, words: nodeWords(node) });
  }
  const maxCh = Math.max(1, ...rows.map((r) => r.words));
  const statusCount = {};
  for (const { node } of walkGen(S.book.manuscrito)) if (node.tipo === 'cena' || !node.filhos?.length) statusCount[node.status] = (statusCount[node.status] || 0) + 1;
  const totalItems = Object.values(statusCount).reduce((a, b) => a + b, 0) || 1;

  viewEl.replaceChildren(h('div.stats-scroll', h('div.stats',
    h('div.view-toolbar.flat', h('h2', 'Metas e progresso')),
    h('div.kpis',
      kpi('Palavras no livro', fmtNum(total), meta ? `de ${fmtNum(meta)} (${Math.round((total / meta) * 100)}%)` : 'defina uma meta abaixo', meta ? (total / meta) * 100 : null),
      kpi('Hoje', fmtNum(hoje), diaria ? (hoje >= diaria ? 'meta do dia batida' : `faltam ${fmtNum(diaria - hoje)} para a meta`) : 'sem meta diária', diaria ? (hoje / diaria) * 100 : null),
      kpi('Sequência', `${seq} ${seq === 1 ? 'dia' : 'dias'}`, diaria ? 'seguidos batendo a meta diária' : 'seguidos escrevendo'),
      kpi('Prazo', porDia != null ? `${fmtNum(porDia)}/dia` : '—', prazoTxt),
      kpi('Livro impresso', `≈ ${fmtNum(bp.paginas)} páginas`, `≈ ${bp.tempo} de leitura · ${bp.formato}`),
    ),
    h('div.card-box',
      h('div.box-head', h('h3', 'Últimos 30 dias'), h('span.muted.small', `${fmtNum(sum30)} palavras · ${active} ${active === 1 ? 'dia' : 'dias'} com escrita · média de ${fmtNum(Math.round(sum30 / Math.max(1, active)))} por dia escrito`)),
      chart,
    ),
    h('div.two-col',
      h('div.card-box',
        h('div.box-head', h('h3', 'Palavras por capítulo')),
        h('div.ch-rows', rows.map((r) => h('div.ch-row', { style: { paddingLeft: r.depth * 16 + 'px' }, title: r.words ? `≈ ${readingInfo(r.words).tempo} de leitura · ≈ ${readingInfo(r.words).paginas} pág.` : '' },
          h('span.ch-name', r.node.titulo),
          h('div.ch-bar', h('span', { style: { width: (r.words / maxCh) * 100 + '%', background: STATUS[r.node.status]?.cor } })),
          h('span.ch-n', fmtNum(r.words)))),
        ),
      ),
      h('div.stack',
        h('div.card-box',
          h('div.box-head', h('h3', 'Situação das cenas')),
          h('div.status-bar', Object.entries(STATUS).map(([k, v]) => statusCount[k] ? h('span', { style: { width: (statusCount[k] / totalItems) * 100 + '%', background: v.cor }, title: `${v.nome}: ${statusCount[k]}` }) : null)),
          h('div.status-legend', Object.entries(STATUS).map(([k, v]) => h('span', h('i', { style: { background: v.cor } }), `${v.nome} `, h('b', String(statusCount[k] || 0))))),
        ),
        h('div.card-box',
          h('div.box-head', h('h3', 'Suas metas')),
          h('div.goal-form',
            input('Meta do livro (palavras)', 'livro', 'number', '80000'),
            input('Meta diária (palavras)', 'diaria', 'number', '1000'),
            input('Prazo para terminar', 'prazo', 'date'),
            h('label.field', h('span.lbl', 'Formato para estimar páginas'), h('select.input', { onchange: (e) => { S.book.config.formatoPagina = e.target.value; markBook(); render(); } },
              Object.entries(FORMATOS_PAGINA).map(([k, f]) => h('option', { value: k, selected: (S.book.config.formatoPagina || '14x21') === k }, `${f.nome} — ~${f.ppp} palavras/página`)))),
          ),
          h('p.muted.small', 'Romances costumam ter entre 60 e 100 mil palavras. A contagem do dia começa quando você abre o programa pela primeira vez no dia.'),
        ),
      ),
    ),
  )));
}
