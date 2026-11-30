// Teste de desempenho com um arquivo .docx grande (ESCRIVANINHA_BENCH=<arquivo.docx>, ESCRIVANINHA_SMOKE=<pasta>).
// Importa o arquivo num livro de teste e mede o tempo das partes pesadas.
import { S, createProject, openProject, flush, bookWords, walkGen, getDoc, nodeWords } from './store.js';
import { revisao } from './editor.js';
import { htmlToText } from './util.js';

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (...a) => console.log('BENCH', ...a);

async function medir(nome, fn, vezes = 1) {
  const tempos = [];
  let r;
  for (let i = 0; i < vezes; i++) {
    const t0 = performance.now();
    r = await fn();
    tempos.push(performance.now() - t0);
  }
  tempos.sort((a, b) => a - b);
  const med = tempos[Math.floor(tempos.length / 2)];
  log(`tempo | ${nome}: ${med.toFixed(1)} ms${vezes > 1 ? ` (mediana de ${vezes}, pior ${tempos.at(-1).toFixed(1)} ms)` : ''}`);
  return r;
}

export async function runBench(app) {
  const out = window.__SMOKE__;
  const arquivo = window.__BENCH__;
  try {
    await createProject(out, 'Livro real (teste)', '');
    app.startApp();
    await wait(300);
    const im = await import('./importar.js');

    // ---------- importar ----------
    const r = await medir('ler o .docx', () => api.importar(arquivo));
    log(`alinhados no Word: ${r.alinhados?.center.length || 0} centralizados, ${r.alinhados?.right.length || 0} à direita`);
    const blocos = await medir('separar em blocos', () => im.blocosDoHtml(r.html, r.alinhados));
    const det = im.detectar(blocos);
    log('detecção', JSON.stringify({ sugestao: det.sugestao, capitulos: det.caps, paginas: det.paginas, titulos: det.niveis }));
    const sep = im.separar(blocos, { modo: det.sugestao, usarPartes: false, det });
    const ex = im.extrasDe(sep.capitulos);
    log(`antes do 1º capítulo: ${sep.antes.filter((b) => b.el).length} blocos`);
    sep.capitulos.forEach((c, i) => log(`cap ${i + 1} | ${c.titulo} | PDV=${ex.povs[i] || '-'} | data=${ex.datas[i] || '-'}`));

    const p = im.importarArquivo(arquivo);
    await wait(700);
    await api.smoke.shot('real-01-importar');
    const t0 = performance.now();
    [...document.querySelectorAll('.modal-foot .btn')].find((b) => b.textContent === 'Importar').click();
    await p;
    log(`tempo | importar (criar capítulos e gravar): ${(performance.now() - t0).toFixed(0)} ms`);
    await wait(500);

    const caps = S.book.manuscrito;
    const cenas = [...walkGen(caps)].map((x) => x.node).filter((n) => !n.filhos?.length);
    log(`resultado: ${caps.length} capítulos, ${cenas.length} cenas, ${bookWords()} palavras, ${S.fichas.personagens.length} fichas (${S.fichas.personagens.map((f) => f.nome).join(', ')}), ${S.tempo.length} eventos`);
    const todos = cenas.map((n) => getDoc(n.id)).join('');
    log(`centralizados no texto importado: ${(todos.match(/text-align: center/g) || []).length} | separadores “———” que sobraram: ${(htmlToText(todos).match(/^\s*—{3,}\s*$/gm) || []).length}`);
    const { todayWords } = await import('./store.js');
    log(`textos com PDV: ${cenas.filter((n) => n.pov).length} de ${cenas.length} | hoje conta: ${todayWords()} palavras`);

    // ---------- editor ----------
    const maior = cenas.reduce((a, b) => (nodeWords(b) > nodeWords(a) ? b : a));
    const ed = app.mainEd();
    log(`maior cena: ${nodeWords(maior)} palavras, ${(getDoc(maior.id).match(/<p/g) || []).length} parágrafos`);
    await medir('abrir a maior cena', () => { ed.open(maior.id); });
    Object.assign(revisao, { nomes: true, dialogo: true, repeticao: true, longa: true, adverbio: true });
    await medir('análise completa da cena (nomes, diálogos, repetições, frases, -mente)', () => ed._analyze(), 5);
    log(`avisos na maior cena: ${JSON.stringify(ed.stats)}`);
    // quais palavras mais disparam a repetição (só as palavras, sem o texto)
    const rep = {};
    for (const r of CSS.highlights.get('repeticao') || []) { const w = r.toString().toLocaleLowerCase('pt-BR'); rep[w] = (rep[w] || 0) + 1; }
    log('repetições mais marcadas:', Object.entries(rep).sort((a, b) => b[1] - a[1]).slice(0, 25).map(([w, n]) => `${w}:${n}`).join(' '));

    // digitação: o que roda a cada tecla e o que roda depois da pausa
    ed.page.focus();
    const sel = getSelection();
    const fim = document.createRange();
    fim.selectNodeContents(ed.page.lastElementChild);
    fim.collapse(false);
    sel.removeAllRanges();
    sel.addRange(fim);
    await medir('cada tecla (inserir uma letra)', () => { document.execCommand('insertText', false, 'a'); }, 30);
    await medir('salvar o texto depois da pausa', () => { ed.save(); }, 5);
    const { render: renderTree } = await import('./tree.js');
    await medir('redesenhar a barra lateral', () => renderTree(), 5);

    // ---------- livro todo ----------
    const an = await import('./analise.js');
    const dl = await import('./dialogos.js');
    const mp = await import('./mapa.js');
    const ids = cenas.map((n) => n.id);
    await medir('contar palavras do livro (sem cache)', () => { S.wordCache.clear(); return bookWords(); });
    await medir('páginas e tempo de leitura', () => an.bookPages(), 5);
    await medir('mapa de personagens por capítulo', () => mp.buildMap({ tipo: 'personagens', porCena: false, limite: 3 }));
    await medir('mapa de personagens por cena', () => mp.buildMap({ tipo: 'personagens', porCena: true, limite: 3 }));
    const m = mp.buildMap({ tipo: 'personagens', porCena: false, limite: 3 });
    m.alertas.forEach((a) => log('mapa aviso |', a.texto));
    await medir('palavras mais usadas', () => an.wordFrequency(ids));
    await medir('expressões repetidas', () => an.phraseFrequency(ids));
    const typos = await medir('nomes escritos diferente (livro todo)', () => an.bookTypos());
    log(`nomes diferentes: ${typos.map((t) => `${t.word}→${t.sug} (${t.n}×)`).join(', ') || 'nenhum'}`);
    const ds = await medir('diálogos do livro', () => dl.dialogStats(ids));
    const porTipo = {};
    for (const pr of ds.probs) porTipo[pr.tipo] = (porTipo[pr.tipo] || 0) + 1;
    log(`diálogo: ${Math.round(ds.pct * 100)}% do livro, ${ds.falas} parágrafos com fala, avisos ${JSON.stringify(porTipo)}`);
    log(`estilo: ${JSON.stringify(dl.bookStyle())}`);
    for (const pr of ds.probs) log(`aviso ${pr.tipo} | …${pr.trecho.slice(Math.max(0, pr.s - 30), pr.s)}⟦${pr.trecho.slice(pr.s, pr.e)}⟧${pr.trecho.slice(pr.e, pr.e + 25)}…`);
    const sp = await medir('quem fala', () => dl.speakerStats(ids));
    log(`quem fala: ${sp.lista.map((s) => `${s.ficha.nome} ${s.falas} falas/${s.palavras} palavras (${s.inferidas} deduzidas)`).join('; ')} | sem dono: ${sp.sem.falas} falas`);

    const sug = await medir('nomes sem ficha', () => an.nomesSemFicha());
    log('nomes sem ficha:', sug.map((x) => `${x.nome} ${x.n}×`).join(', '));
    app.setView('fichas');
    await wait(300);
    await api.smoke.shot('real-06-fichas-sugestoes');
    const { markFichas } = await import('./store.js');
    for (const x of sug) S.fichas.personagens.push({ id: 'sug-' + x.nome, nome: x.nome, posses: [], relacoes: [] });
    markFichas();
    const sp2 = dl.speakerStats(ids);
    log(`quem fala com as fichas sugeridas: ${sp2.lista.map((s) => `${s.ficha.nome} ${s.falas}`).join('; ')} | sem dono: ${sp2.sem.falas} de ${sp2.sem.falas + sp2.lista.reduce((a, s) => a + s.falas, 0)}`);
    app.setView('escrever');
    ed.open(maior.id);
    ed._analyze();
    log(`depois das fichas, avisos na maior cena: ${JSON.stringify(ed.stats)}`);

    const { openFindWith, closeFind } = await import('./find.js');
    await medir('procurar “que” no livro todo', () => openFindWith({ buscar: 'que' }));
    log(`ocorrências de “que”: ${document.querySelectorAll('.fr-item').length}+`);
    closeFind();

    // ---------- telas ----------
    ed.open(maior.id);
    await wait(300);
    await api.smoke.shot('real-02-editor');
    app.setView('mapa');
    await wait(300);
    await api.smoke.shot('real-03-mapa');
    app.setView('tempo');
    await wait(300);
    await api.smoke.shot('real-04-linha-do-tempo');
    app.setView('quadro');
    await wait(300);
    await api.smoke.shot('real-05-quadro');
    app.setView('escrever');

    // ---------- gravar, reabrir e exportar ----------
    await medir('gravar tudo', () => flush());
    const dir = S.dir;
    await medir('reabrir o livro', () => openProject(dir));
    const ex2 = await import('./export.js');
    for (const [formato, ext] of [['docx-ms', 'docx'], ['pdf', 'pdf'], ['epub', 'epub']]) {
      ex2.setExportOptions({ formato, rosto: true, escopo: '' });
      await medir(`exportar ${formato}`, () => ex2.doExport(`${out}\\real.${ext}`));
    }
    const prev = await medir('prévia impressa', () => ex2.previewPrint({ fecharEm: 1500 }));
    log(`prévia: ${prev?.paginas} páginas`);
    await wait(1800);
  } catch (e) {
    log('ERRO', e.stack);
  }
  log('FIM');
  await api.smoke.done();
}

