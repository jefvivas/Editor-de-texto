// Importar do Word (.docx), texto (.txt) ou Markdown (.md), separando capítulos e cenas.
import { h, parseHtml, sanitizeHtml, countWords, fmtNum } from './util.js';
import { S, emit, newNode, markBook, bookWords, setDoc, walk, flush } from './store.js';
import { modal, toast } from './ui.js';

const RE_CAPITULO = /^\s*(cap[íi]tulo|cap\.)\s+([0-9]+|[ivxlcdm]+|[a-zà-úç-]+)\b.{0,60}$/i;
const RE_PARTE = /^\s*parte\s+([0-9]+|[ivxlcdm]+|[a-zà-úç-]+)\b.{0,60}$/i;
const RE_NUMERO = /^\s*([0-9]{1,3}|[IVXLC]{1,7})\s*\.?\s*$/;
const RE_QUEBRA = /^\s*((\*\s*){1,5}|#|(~\s*){3}|(-\s*){3}|(•\s*){3}|◆|❧|§)\s*$/;

/**
 * Transforma o HTML do arquivo numa lista simples de blocos:
 *   { el, nivel (0 = parágrafo, 1-3 = título), texto } ou { pagina: true }
 */
export function blocosDoHtml(html) {
  const root = parseHtml(html);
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
function htmlDe(blocos) {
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

const palavras = (blocos) => blocos.reduce((a, b) => a + (b.el ? countWords(b.texto) : 0), 0);

/** Abre o arquivo e mostra a prévia da importação. */
export async function importarArquivo(arquivo) { // caminho do arquivo, ou o resultado de api.importar já lido
  const r = arquivo?.html != null ? arquivo : await api.importar(typeof arquivo === 'string' ? arquivo : undefined);
  if (!r) return false;
  const blocos = blocosDoHtml(r.html);
  if (!blocos.some((b) => b.el)) { toast('O arquivo está vazio ou não tem texto.', { tipo: 'err' }); return false; }
  const det = detectar(blocos);
  const op = { modo: det.sugestao, usarPartes: det.temPartes || det.partes >= 2, separarCenas: true };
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
          const preview = h('div.imp-list');
          capitulos.slice(0, 200).forEach((c, i) => {
            const cenas = cenasDe(c.blocos, op.separarCenas);
            preview.append(h('div.imp-row',
              c.parte && (i === 0 || capitulos[i - 1].parte !== c.parte) ? h('div.imp-parte', c.parte) : null,
              h('div.imp-cap', h('span.imp-n', String(i + 1)), h('span.grow', c.titulo || (op.modo === 'nada' ? r.nome : `Capítulo ${i + 1}`)),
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
  let parteNode = null;
  let parteNome = null;
  let primeiro = null;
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
    cenasDe(c.blocos, op.separarCenas).forEach((cena, j, todas) => {
      const n = newNode('cena', todas.length > 1 ? `Cena ${j + 1}` : 'Cena 1');
      setDoc(n.id, htmlDe(cena), { silent: true });
      cap.filhos.push(n);
      primeiro ||= n;
    });
    (parteNode ? parteNode.filhos : S.book.manuscrito).push(cap);
  });
  if (palavras(antes)) {
    const nota = newNode('nota', `Início de “${r.nome}” (importado)`);
    setDoc(nota.id, htmlDe(antes.filter((b) => b.el)), { silent: true });
    S.book.notas.push(nota);
  }
  markBook();
  await flush();
  emit('tree-changed');
  if (primeiro) emit('open-doc', primeiro.id);
  const total = capitulos.reduce((a, c) => a + palavras(c.blocos), 0);
  toast(`Importados ${capitulos.length} ${capitulos.length === 1 ? 'capítulo' : 'capítulos'} com ${fmtNum(total)} palavras.`, { tempo: 6000 });
}

