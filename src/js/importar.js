// Importar do Word (.docx), texto (.txt) ou Markdown (.md), separando capítulos e cenas.
import { h, parseHtml, sanitizeHtml, countWords, fmtNum, uid, today } from './util.js';
import { S, emit, newNode, markBook, markFichas, markTempo, bookWords, setDoc, walk, flush, fichaNames } from './store.js';
import { modal, toast } from './ui.js';

const RE_CAPITULO = /^\s*(cap[íi]tulo|cap\.)\s+([0-9]+|[ivxlcdm]+|[a-zà-úç-]+)\b.{0,60}$/i;
const RE_PARTE = /^\s*parte\s+([0-9]+|[ivxlcdm]+|[a-zà-úç-]+)\b.{0,60}$/i;
const RE_NUMERO = /^\s*([0-9]{1,3}|[IVXLC]{1,7})\s*\.?\s*$/;
// Linhas que separam cenas ou capítulos: "* * *", "#", "———————", "~~~"…
const RE_QUEBRA = /^\s*((\*\s*){1,5}|#|(~\s*){3,}|([—–_=-]\s*){3,}|(•\s*){3}|◆|❧|§)\s*$/;
// "Capítulo 3 - Marina": o nome no título costuma ser o ponto de vista
const RE_TITULO_NOME = /^\s*(?:[Cc]ap[íi]tulo|CAP[ÍI]TULO|[Cc]ap\.|CAP\.)\s+\S+\s*[-–—:]\s*(\p{Lu}[\p{L}'’-]+(?:\s+\p{Lu}[\p{L}'’-]+){0,2})\s*$/u;
// "Sexta-feira, 9h15", "12 de março", "Dia 3": linha de data/hora logo depois do título
export const RE_DATA = /^(?=.{3,45}$)(?:.*\b(?:segunda|terça|quarta|quinta|sexta|sábado|domingo)(?:-feira)?(?![\p{L}]).*|.*\b\d{1,2}h\d{0,2}\b.*|.*\b\d{1,2}:\d{2}\b.*|.*\b\d{1,2}º?\s+de\s+\p{L}+.*|\s*(?:dia|ano)\s+\d+.*)$/iu;

/**
 * Transforma o HTML do arquivo numa lista simples de blocos:
 *   { el, nivel (0 = parágrafo, 1-3 = título), texto } ou { pagina: true }
 */
export function blocosDoHtml(html, alinhados = {}) {
  const root = parseHtml(html);
  // devolve o alinhamento (centralizado / à direita) que o Word tinha
  const centro = new Set(alinhados.center || []);
  const direita = new Set(alinhados.right || []);
  if (centro.size || direita.size) {
    for (const p of root.querySelectorAll('p, h1, h2, h3')) {
      const t = p.textContent.replace(/\s+/g, ' ').trim();
      if (centro.has(t)) p.style.textAlign = 'center';
      else if (direita.has(t)) p.style.textAlign = 'right';
    }
  }
  const out = [];
  const push = (el) => {
    const texto = el.textContent.replace(/\s+/g, ' ').trim();
    const nivel = /^H[1-6]$/.test(el.tagName) ? Math.min(3, Number(el.tagName[1])) : 0;
    if (!texto && el.tagName !== 'HR') return;
    if (el.tagName === 'HR') { out.push({ quebra: true }); return; }
    out.push({ el, nivel, texto, tituloDoc: el.classList?.contains('titulo-doc') || el.classList?.contains('subtitulo-doc') });
  };
  for (const el of [...root.children]) {
    if (el.matches('hr.pagina')) { out.push({ pagina: true }); continue; }
    const hrs = [...el.querySelectorAll('hr.pagina')];
    if (!hrs.length) {
      push(el);
      continue;
    }
    // quebra de página dentro do parágrafo: antes ou depois dele, conforme onde está o texto
    const antes = (() => { const r = el.ownerDocument.createRange(); r.setStartBefore(el.firstChild); r.setEndBefore(hrs[0]); return r.toString().trim(); })();
    hrs.forEach((x) => x.remove());
    if (!antes) { out.push({ pagina: true }); push(el); } else { push(el); out.push({ pagina: true }); }
  }
  return out;
}

/** Conta o que existe no arquivo para sugerir o melhor jeito de separar. */
export function detectar(blocos) {
  const niveis = { 1: 0, 2: 0, 3: 0 };
  let caps = 0; let paginas = 0; let partes = 0;
  for (const b of blocos) {
    if (b.pagina) { paginas++; continue; }
    if (!b.el) continue;
    if (b.nivel) niveis[b.nivel]++;
    if (b.texto.length <= 80 && (RE_CAPITULO.test(b.texto) || (RE_NUMERO.test(b.texto) && !b.nivel))) caps++;
    if (b.texto.length <= 80 && RE_PARTE.test(b.texto)) partes++;
  }
  const nivelCap = niveis[1] >= 2 ? 1 : niveis[2] >= 2 ? 2 : niveis[3] >= 2 ? 3 : niveis[1] ? 1 : 0;
  const temPartes = nivelCap === 1 && niveis[2] >= 2;
  const sugestao = nivelCap && (niveis[nivelCap] >= 2) ? 'titulos' : caps >= 2 ? 'capitulo' : paginas >= 2 ? 'pagina' : nivelCap ? 'titulos' : 'nada';
  return { niveis, nivelCap, temPartes, caps, partes, paginas, sugestao };
}

const isTitle = (b) => b.el && b.texto.length <= 70 && !/[.,;:]$/.test(b.texto);

/**
 * Separa os blocos em capítulos.
 * Retorna { antes: [blocos antes do primeiro capítulo], capitulos: [{ titulo, parte, blocos }] }
 */
export function separar(blocos, { modo, usarPartes, det }) {
  const capitulos = [];
  const antes = [];
  let atual = null;
  let parteAtual = null;
  const novo = (titulo) => { atual = { titulo, parte: parteAtual, blocos: [] }; capitulos.push(atual); };
  const add = (b) => { if (atual) atual.blocos.push(b); else antes.push(b); };

  if (modo === 'nada') {
    novo(null);
    for (const b of blocos) if (!b.pagina && !b.tituloDoc) atual.blocos.push(b);
    return { antes, capitulos };
  }
  let esperaTitulo = false;
  for (const b of blocos) {
    if (modo === 'titulos') {
      if (b.el && b.nivel) {
        const nivelParte = usarPartes && det.temPartes ? det.nivelCap : 0;
        const nivelCap = usarPartes && det.temPartes ? det.nivelCap + 1 : det.nivelCap;
        if (b.nivel === nivelParte) { parteAtual = b.texto; atual = null; continue; }
        if (b.nivel === nivelCap) { novo(b.texto); continue; }
      }
      if (!b.pagina) add(b);
    } else if (modo === 'capitulo') {
      if (b.el && b.texto.length <= 80 && RE_PARTE.test(b.texto) && usarPartes) { parteAtual = b.texto; atual = null; continue; }
      if (b.el && b.texto.length <= 80 && (RE_CAPITULO.test(b.texto) || (RE_NUMERO.test(b.texto) && !b.nivel))) { novo(b.texto); continue; }
      if (!b.pagina) add(b);
    } else if (modo === 'pagina') {
      if (b.pagina) { novo(null); esperaTitulo = true; continue; }
      if (esperaTitulo && atual && !atual.blocos.length && !atual.titulo && isTitle(b)) { atual.titulo = b.texto; esperaTitulo = false; continue; }
      esperaTitulo = false;
      add(b);
    }
  }
  // capítulos de página vazios (quebras seguidas) saem
  return { antes, capitulos: capitulos.filter((c) => c.blocos.some((b) => b.el) || c.titulo) };
}

/** HTML de um conjunto de blocos; quebras de cena viram <hr>. */
const ehQuebra = (b) => b.quebra || (b.el && !b.nivel && RE_QUEBRA.test(b.texto));

function htmlDe(blocos) {
  // separadores no começo ou no fim do texto não servem para nada
  let a = 0;
  let z = blocos.length;
  while (a < z && (ehQuebra(blocos[a]) || blocos[a].pagina)) a++;
  while (z > a && (ehQuebra(blocos[z - 1]) || blocos[z - 1].pagina)) z--;
  blocos = blocos.slice(a, z);
  return sanitizeHtml(blocos.map((b) => {
    if (b.quebra) return '<hr>';
    if (!b.el) return '';
    if (!b.nivel && RE_QUEBRA.test(b.texto)) return '<hr>';
    return b.el.outerHTML;
  }).join('')) || '<p></p>';
}

function cenasDe(blocos, separarCenas) {
  if (!separarCenas) return [blocos];
  const cenas = [[]];
  for (const b of blocos) {
    if (b.quebra || (b.el && !b.nivel && RE_QUEBRA.test(b.texto))) { if (cenas.at(-1).length) cenas.push([]); continue; }
    cenas.at(-1).push(b);
  }
  return cenas.filter((c) => c.some((b) => b.el));
}

const palavras = (blocos) => blocos.reduce((a, b) => a + (b.el && !ehQuebra(b) ? countWords(b.texto) : 0), 0);

/** Nome de ponto de vista no título ("Capítulo 3 - Marina") e data/hora na linha seguinte. */
export function extrasDe(capitulos) {
  const povs = capitulos.map((c) => (c.titulo || '').match(RE_TITULO_NOME)?.[1] || null);
  const datas = capitulos.map((c) => {
    const b = c.blocos.find((x) => x.el && !ehQuebra(x));
    return b && RE_DATA.test(b.texto) ? b.texto : null;
  });
  return { povs, nomes: [...new Set(povs.filter(Boolean))], datas, nPovs: povs.filter(Boolean).length, nDatas: datas.filter(Boolean).length };
}

/** Abre o arquivo e mostra a prévia da importação. */
export async function importarArquivo(arquivo) { // caminho do arquivo, ou o resultado de api.importar já lido
  const r = arquivo?.html != null ? arquivo : await api.importar(typeof arquivo === 'string' ? arquivo : undefined);
  if (!r) return false;
  const blocos = blocosDoHtml(r.html, r.alinhados);
  if (!blocos.some((b) => b.el)) { toast('O arquivo está vazio ou não tem texto.', { tipo: 'err' }); return false; }
  const det = detectar(blocos);
  const op = { modo: det.sugestao, usarPartes: det.temPartes || det.partes >= 2, separarCenas: true };
  const ex0 = extrasDe(separar(blocos, { ...op, det }).capitulos);
  op.povDoTitulo = ex0.nPovs >= 2;
  op.datasNaLinha = ex0.nDatas >= 2;
  const vazio = bookWords() === 0;

  return new Promise((resolve) => {
    modal({
      titulo: `Importar “${r.nome}”`,
      largura: 760,
      corpo: (body) => {
        const draw = () => {
          const { antes, capitulos } = separar(blocos, { ...op, det });
          const total = palavras(blocos);
          const opcao = (k, label, n, desc) => h('label.imp-opt', { class: 'imp-opt' + (op.modo === k ? ' on' : '') },
            h('input', { type: 'radio', name: 'imp-modo', checked: op.modo === k, onchange: () => { op.modo = k; draw(); } }),
            h('span', h('b', label), n != null ? h('span.muted', ` · ${n} ${n === 1 ? 'encontrado' : 'encontrados'}`) : null, h('small', desc)));
          const modos = h('div.imp-modos',
            opcao('titulos', 'Pelos títulos do Word', det.nivelCap ? det.niveis[det.nivelCap] + (det.temPartes ? det.niveis[det.nivelCap + 1] : 0) : 0, 'Parágrafos com estilo Título 1, Título 2…'),
            opcao('capitulo', 'Pelas linhas “Capítulo…”', det.caps, 'Linhas como “Capítulo 1”, “CAPÍTULO DOIS” ou só “XII”'),
            opcao('pagina', 'Pelas quebras de página', det.paginas, 'Cada quebra de página começa um capítulo'),
            opcao('nada', 'Não separar', null, 'Tudo entra num capítulo só'),
          );
          const ex = extrasDe(capitulos);
          const preview = h('div.imp-list');
          capitulos.slice(0, 200).forEach((c, i) => {
            const cenas = cenasDe(c.blocos, op.separarCenas);
            preview.append(h('div.imp-row',
              c.parte && (i === 0 || capitulos[i - 1].parte !== c.parte) ? h('div.imp-parte', c.parte) : null,
              h('div.imp-cap', h('span.imp-n', String(i + 1)), h('span.grow', c.titulo || (op.modo === 'nada' ? r.nome : `Capítulo ${i + 1}`)),
                op.povDoTitulo && ex.povs[i] ? h('span.tp-tag', { title: 'Ponto de vista' }, 'PDV: ' + ex.povs[i]) : null,
                op.datasNaLinha && ex.datas[i] ? h('span.tp-tag', { title: 'Vai para a linha do tempo' }, ex.datas[i]) : null,
                h('span.muted.small', `${fmtNum(palavras(c.blocos))} palavras${cenas.length > 1 ? ` · ${cenas.length} cenas` : ''}`)),
            ));
          });
          const antesWords = palavras(antes);
          body.replaceChildren(
            h('p.small.muted', `${fmtNum(total)} palavras no arquivo.${r.avisos ? ' Alguns recursos do Word (imagens, notas de rodapé, tabelas) não entram.' : ''}`),
            h('div.lbl', 'Como separar os capítulos'),
            modos,
            h('div.checks',
              (det.temPartes && op.modo === 'titulos') || (det.partes >= 2 && op.modo === 'capitulo')
                ? h('label.check', h('input', { type: 'checkbox', checked: op.usarPartes, onchange: (e) => { op.usarPartes = e.target.checked; draw(); } }),
                  op.modo === 'titulos' ? 'Título 1 vira Parte e Título 2 vira Capítulo' : 'Linhas “Parte…” viram Partes') : null,
              h('label.check', h('input', { type: 'checkbox', checked: op.separarCenas, onchange: (e) => { op.separarCenas = e.target.checked; draw(); } }), 'Separar cenas nas quebras “* * *”'),
              ex.nPovs >= 2 ? h('label.check', h('input', { type: 'checkbox', checked: op.povDoTitulo, onchange: (e) => { op.povDoTitulo = e.target.checked; draw(); } }),
                `O nome no título é o ponto de vista (cria as fichas de ${ex.nomes.slice(0, 6).join(', ')}${ex.nomes.length > 6 ? '…' : ''})`) : null,
              ex.nDatas >= 2 ? h('label.check', h('input', { type: 'checkbox', checked: op.datasNaLinha, onchange: (e) => { op.datasNaLinha = e.target.checked; draw(); } }),
                'A linha de data/hora depois do título vai para a linha do tempo') : null,
            ),
            h('div.lbl', `Prévia: ${capitulos.length} ${capitulos.length === 1 ? 'capítulo' : 'capítulos'}`),
            preview,
            antesWords ? h('p.small.muted', { style: { marginTop: '8px' } }, `O texto antes do primeiro capítulo (${fmtNum(antesWords)} palavras — folha de rosto, dedicatória…) vai para Notas.`) : null,
            vazio ? h('p.small.muted', 'O manuscrito atual está vazio: ele será substituído pelo texto importado.') : h('p.small.muted', 'Os capítulos entram no fim do manuscrito. Nada do que já existe é apagado.'),
          );
        };
        draw();
      },
      botoes: [
        { texto: 'Cancelar', valor: null },
        { texto: 'Importar', primario: true, onclick: (close) => { close(); aplicar(r, blocos, { ...op, det }, vazio).then(() => resolve(true)); } },
      ],
      onClose: (v) => { if (v === null) resolve(false); },
    });
  });
}

async function aplicar(r, blocos, op, vazio) {
  const { antes, capitulos } = separar(blocos, op);
  if (vazio) {
    for (const n of walk(S.book.manuscrito)) S.docs.delete(n.id);
    S.book.manuscrito = [];
  }
  const totalAntes = bookWords();
  let parteNode = null;
  let parteNome = null;
  let primeiro = null;
  const ex = extrasDe(capitulos);
  // fichas para os nomes de ponto de vista (reaproveita as que já existem)
  const fichaDe = new Map();
  if (op.povDoTitulo) {
    for (const nome of ex.nomes) {
      const low = nome.toLocaleLowerCase('pt-BR');
      let f = S.fichas.personagens.find((p) => fichaNames(p).some((n) => n.toLocaleLowerCase('pt-BR') === low));
      if (!f) { f = { id: uid('f'), nome, papel: '', posses: [], relacoes: [], criado: Date.now() }; S.fichas.personagens.push(f); }
      fichaDe.set(nome, f.id);
    }
    if (ex.nomes.length) markFichas();
  }
  let eventos = 0;
  capitulos.forEach((c, i) => {
    if (c.parte && c.parte !== parteNome) {
      parteNome = c.parte;
      parteNode = newNode('parte', c.parte);
      S.docs.set(parteNode.id, '<p></p>');
      S.dirtyDocs.add(parteNode.id);
      S.book.manuscrito.push(parteNode);
    } else if (!c.parte) { parteNode = null; parteNome = null; }
    const cap = newNode('capitulo', c.titulo || (op.modo === 'nada' ? r.nome : `Capítulo ${i + 1}`));
    S.docs.set(cap.id, '<p></p>');
    S.dirtyDocs.add(cap.id);
    const pov = op.povDoTitulo && ex.povs[i] ? fichaDe.get(ex.povs[i]) : '';
    const cenas = cenasDe(c.blocos, op.separarCenas);
    if (cenas.length <= 1) {
      // capítulo sem quebras de cena: o texto fica no próprio capítulo (sem uma "Cena 1" a mais)
      if (pov) cap.pov = pov;
      setDoc(cap.id, htmlDe(cenas[0] || []), { silent: true });
      primeiro ||= cap;
    } else {
      cenas.forEach((cena, j) => {
        const n = newNode('cena', `Cena ${j + 1}`);
        if (pov) n.pov = pov;
        setDoc(n.id, htmlDe(cena), { silent: true });
        cap.filhos.push(n);
        primeiro ||= n;
      });
    }
    if (op.datasNaLinha && ex.datas[i]) {
      S.tempo.push({ id: uid('e'), ano: '', quando: ex.datas[i], titulo: cap.titulo, descricao: '', personagens: pov ? [pov] : [], cena: (cap.filhos[0] || cap).id, cor: '' });
      eventos++;
    }
    (parteNode ? parteNode.filhos : S.book.manuscrito).push(cap);
  });
  if (eventos) markTempo();
  if (palavras(antes)) {
    const nota = newNode('nota', `Início de “${r.nome}” (importado)`);
    setDoc(nota.id, htmlDe(antes.filter((b) => b.el)), { silent: true });
    S.book.notas.push(nota);
  }
  // texto importado não conta como escrito hoje
  const importadas = bookWords() - totalAntes;
  const dia = (S.book.dias[today()] ||= { inicio: totalAntes, fim: totalAntes });
  dia.inicio += importadas;
  S.sessionStartWords += importadas;
  markBook();
  await flush();
  emit('tree-changed');
  if (primeiro) emit('open-doc', primeiro.id);
  const total = capitulos.reduce((a, c) => a + palavras(c.blocos), 0);
  const extras = [fichaDe.size ? `${fichaDe.size} fichas de ponto de vista` : '', eventos ? `${eventos} eventos na linha do tempo` : ''].filter(Boolean).join(' e ');
  toast(`Importados ${capitulos.length} ${capitulos.length === 1 ? 'capítulo' : 'capítulos'} com ${fmtNum(total)} palavras${extras ? `, ${extras}` : ''}.`, { tempo: 7000 });
}

