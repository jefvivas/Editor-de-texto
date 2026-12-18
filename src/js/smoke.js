// Teste automático (só roda com ESCRIVANINHA_SMOKE definido). Usa o programa como uma pessoa usaria.
import { S, createProject, addNode, findNode, getDoc, flush, markFichas, markTempo, setDoc, allNodes } from './store.js';
import { revisao, editors } from './editor.js';
import { runMacro, openFind, closeFind, runSearch } from './find.js';
import { doExport, setExportOptions } from './export.js';
import { openHistory } from './history.js';
import { uid, htmlToText } from './util.js';

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
function check(name, ok, extra = '') { results.push(`${ok ? 'OK  ' : 'FALHOU'} ${name} ${extra}`); console.log(`${ok ? 'OK' : 'FALHOU'}: ${name} ${extra}`); }

export async function runSmoke(app) {
  const out = window.__SMOKE__;
  // sem animações no teste: as capturas de tela não pegam nada no meio de uma transição
  const semAnim = document.createElement('style');
  semAnim.textContent = '*, *::before, *::after { transition: none !important; animation: none !important; }';
  document.head.append(semAnim);
  try {
    await createProject(out, 'O Farol de Vidro', 'Maria Teste');
    app.startApp();
    await wait(300);
    const ed = app.mainEd();
    check('abre a primeira cena', !!ed.docId);

    // fichas
    S.fichas.personagens.push(
      { id: 'f-ana', nome: 'Ana Duarte', apelidos: 'Ana, Aninha', papel: 'Protagonista', nascimento: 1990, aparencia: 'Cabelo curto, cicatriz no queixo.', personalidade: 'Teimosa e curiosa.', posses: [{ tipo: 'Item', item: 'Chave do farol', nota: 'herdou do avô' }, { tipo: 'Segredo', item: 'Sabe quem apagou a luz', nota: '' }], relacoes: [{ com: 'f-tom', tipo: 'irmão' }] },
      { id: 'f-tom', nome: 'Tomás', apelidos: 'Tom', papel: 'Coadjuvante', nascimento: 1994, morte: 2021, posses: [], relacoes: [] },
    );
    S.fichas.lugares.push({ id: 'f-farol', nome: 'Farol', descricao: 'Um farol de vidro no fim da praia.' });
    S.fichas.objetos.push({ id: 'f-chave', nome: 'chave de bronze', dono: 'f-ana', descricao: 'Pesada, esverdeada.' });
    markFichas();

    // texto
    ed.page.focus();
    const txt = [
      '- Você viu o Farol esta noite? - perguntou Ana, com a voz baixa...',
      'Tom não respondeu.  Ele olhava para o mar, para o mar escuro, e o mar devolvia o olhar como se o mar soubesse de alguma coisa que ninguém mais sabia naquela cidade pequena e cansada onde as pessoas acordavam cedo e dormiam tarde e nunca diziam o que realmente pensavam sobre nada.',
      'Aninha guardou a chave de bronze no bolso. "Amanhã", pensou. Lentamente, voltou para casa. Tomaz ainda dormia, e Duartte era só um nome na porta.',
    ];
    ed.page.innerHTML = txt.map((t) => `<p>${t}</p>`).join('');
    ed.page.dispatchEvent(new Event('input'));
    ed.save();
    await wait(600);
    check('conta palavras', ed.docId && htmlToText(getDoc(ed.docId)).length > 100);

    // gravação contínua: digitando sem parar, grava pelo menos a cada 5 segundos
    ed._ultimaGravacao = Date.now() - 6000;
    const fimP = document.createRange(); fimP.selectNodeContents(ed.page.lastElementChild); fimP.collapse(false);
    getSelection().removeAllRanges(); getSelection().addRange(fimP);
    document.execCommand('insertText', false, ' Fim.');
    check('gravação: digitando sem parar, grava em até 5 segundos', getDoc(ed.docId).includes('Fim.'));

    // backup ligado por padrão (no teste, numa pasta Documentos do próprio teste)
    const destBackup = await api.backup.run('teste');
    check('backup: ligado por padrão, na pasta Documentos', !!destBackup && destBackup.includes('Documentos') && destBackup.includes('Escrivaninha - Backups'), String(destBackup));
    await wait(300);
    check('backup: barra de baixo não diz desligado', !document.getElementById('st-backup').textContent.includes('desligado'), document.getElementById('st-backup').textContent);
    app.openSettings();
    await wait(200);
    const botaoBk = [...document.querySelectorAll('.path-row .btn')].find((b) => b.textContent === 'Desligar');
    botaoBk?.click();
    await wait(300);
    check('backup: desligar pelas configurações', S.book.config.backupDesligado === true && document.getElementById('st-backup').textContent.includes('desligado') && !(await api.backup.run('teste')));
    [...document.querySelectorAll('.path-row .btn')].find((b) => b.textContent === 'Ligar de novo')?.click();
    await wait(300);
    check('backup: ligar de novo', S.book.config.backupDesligado === false && !document.getElementById('st-backup').textContent.includes('desligado'));
    document.querySelector('.modal-head .icon-btn').click();

    // estrutura: mais cenas e capítulo
    const cap1 = S.book.manuscrito[0];
    const c2 = addNode('manuscrito', 'cena', 'A chave', { parentId: cap1.id });
    setDoc(c2.id, '<p>No dia seguinte, Ana subiu os degraus do Farol.</p><hr><p>Lá em cima, o vento.</p>');
    c2.sinopse = 'Ana sobe o farol pela primeira vez desde a morte do irmão.';
    c2.status = 'revisado';
    c2.pov = 'f-ana';
    cap1.filhos[0].sinopse = 'Ana e Tom discutem na praia.';
    cap1.filhos[0].pov = 'f-ana';
    const cap2 = addNode('manuscrito', 'capitulo', 'Capítulo 2');
    const c3 = addNode('manuscrito', 'cena', 'Tempestade', { parentId: cap2.id });
    setDoc(c3.id, '<p>A tempestade chegou de madrugada. Tom acordou com o barulho.</p>');
    c3.status = 'ideia';
    S.book.metas.diaria = 500;
    S.book.dias['2026-11-10'] = { inicio: 0, fim: 620 };
    S.book.dias['2026-11-12'] = { inicio: 620, fim: 980 };
    S.book.dias['2026-11-13'] = { inicio: 980, fim: 1600 };
    S.book.dias['2026-11-14'] = { inicio: 1600, fim: 2150 };

    // linha do tempo
    S.tempo.push(
      { id: uid('e'), ano: '1990', quando: 'março', titulo: 'Ana nasce', personagens: ['f-ana'], cor: '#3d8a55' },
      { id: uid('e'), ano: '2021', quando: 'inverno', titulo: 'O farol se apaga', descricao: 'Tomás desaparece na noite em que a luz do farol se apaga.', personagens: ['f-ana', 'f-tom'], cena: c2.id, cor: '#b3542e' },
      { id: uid('e'), ano: '2019', quando: '', titulo: 'Evento fora de ordem', personagens: ['f-tom'] },
      { id: uid('e'), ano: '2024', quando: '3 anos depois', titulo: 'Ana volta para a cidade', personagens: ['f-ana', 'f-tom'] },
    );
    markTempo();
    await flush();

    // revisão
    app.setView('escrever');
    ed.open(cap1.filhos[0].id);
    revisao.repeticao = true; revisao.longa = true; revisao.adverbio = true;
    for (const b of document.querySelectorAll('[data-rev]')) b.classList.toggle('on', !!revisao[b.dataset.rev]);
    ed.analyze.now();
    check('destaca nomes', (ed.nameRanges || []).length >= 3, `(${(ed.nameRanges || []).length})`);
    check('acha repetições', ed.stats.repeticao > 0, `(${ed.stats.repeticao})`);
    check('acha frase longa', ed.stats.longa > 0);
    check('acha advérbio', ed.stats.adverbio > 0);

    // nomes escritos diferente
    const typos = (ed.typoRanges || []).map((t) => `${t.word}>${t.sug}`);
    check('marca “Tomaz” → Tomás', typos.includes('Tomaz>Tomás'), JSON.stringify(typos));
    check('marca “Duartte” → Duarte', typos.includes('Duartte>Duarte'));
    check('não marca nomes certos nem palavras comuns', typos.length === 2);
    const an = await import('./analise.js');
    check('lista de nomes no livro', an.bookTypos().length === 2);

    // palavras e expressões mais usadas, leitura e páginas
    const ids = [ed.docId];
    const wf = an.wordFrequency(ids);
    check('palavra mais usada é “mar”', wf.lista[0]?.w === 'mar', JSON.stringify(wf.lista.slice(0, 4)));
    check('esconde palavras comuns', !wf.lista.some((x) => x.w === 'que' || x.w === 'para'));
    check('esconde nomes das fichas', !wf.lista.some((x) => x.w === 'ana' || x.w === 'tom'));
    const pf = an.phraseFrequency(ids);
    check('acha expressão “para o mar”', pf.lista.some((x) => x.w === 'para o mar' && x.n === 2), JSON.stringify(pf.lista.slice(0, 5)));
    check('tempo de leitura', an.readingInfo(230).tempo === '1 min' && an.fmtDuracao(200) === '3 h 20 min');
    check('páginas do livro', an.bookPages().paginas >= 5, String(an.bookPages().paginas));

    // comentário
    const p2 = ed.page.children[1];
    const r = document.createRange();
    r.setStart(p2.firstChild, 0); r.setEnd(p2.firstChild, 17);
    getSelection().removeAllRanges(); getSelection().addRange(r);
    ed.addComment();
    await wait(100);
    const ta = ed.rail.querySelector('textarea');
    ta.value = 'Será que o Tom sabe? Deixar mais ambíguo.';
    ta.dispatchEvent(new Event('input'));
    check('comentário criado', !!ed.page.querySelector('.cmt') && Object.keys(S.book.comentarios).length === 1);
    await wait(200);
    await api.smoke.shot('01-escrever-revisao');

    // cartão da ficha ao clicar no nome
    const nr = ed.nameRanges.find((x) => x.id === 'f-ana');
    const rect = nr.r.getBoundingClientRect();
    ed.page.dispatchEvent(new MouseEvent('click', { clientX: rect.left + 4, clientY: rect.top + rect.height / 2, bubbles: true }));
    await wait(200);
    check('cartão de ficha abre', !!document.querySelector('.ficha-card'));
    await api.smoke.shot('02-cartao-ficha');
    document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));

    // clicar no nome errado e trocar
    const tr = ed.typoRanges.find((t) => t.word === 'Tomaz').r.getBoundingClientRect();
    ed.page.dispatchEvent(new MouseEvent('click', { clientX: tr.left + 4, clientY: tr.top + tr.height / 2, bubbles: true }));
    await wait(200);
    check('janela de nome errado abre', !!document.querySelector('.typo-pop'));
    await api.smoke.shot('02b-nome-errado');
    document.querySelector('.typo-pop .btn.primary').click();
    await wait(100);
    check('troca o nome errado', htmlToText(getDoc(ed.docId)).includes('Tomás ainda dormia'));
    ed.analyze.now();

    // janela de revisão do livro
    an.openBookReview(ed.docId, 'palavras');
    await wait(200);
    await api.smoke.shot('02c-palavras-mais-usadas');
    [...document.querySelectorAll('.rv-tools .seg button')][1].click();
    await wait(100);
    await api.smoke.shot('02d-expressoes');
    [...document.querySelectorAll('.rv-tools .seg button')][2].click();
    await wait(100);
    check('aba de nomes mostra “Duartte”', document.querySelector('.rv-content')?.textContent.includes('Duartte'));
    await api.smoke.shot('02e-nomes');
    document.querySelector('.modal-head .icon-btn').click();

    // macro
    revisao.repeticao = false; revisao.longa = false; revisao.adverbio = false;
    await runMacro(S.book.macros[0], 'texto');
    const after = htmlToText(getDoc(ed.docId));
    check('macro: travessão', after.startsWith('— Você'), JSON.stringify(after.slice(0, 20)));
    check('macro: reticências', after.includes('baixa…'));
    check('macro: aspas curvas', after.includes('“Amanhã”'));
    check('macro: espaço duplo', !after.includes('  '));
    check('macro mantém comentário', getDoc(ed.docId).includes('class="cmt"'));

    // macro com formatação (itálico)
    const mItal = { id: 'mt', nome: 'Itálico em estrangeirismos', passos: [{ buscar: 'bronze', substituir: '', modo: 'texto', palavraInteira: true, formato: 'i' }] };
    await runMacro(mItal, 'livro');
    check('macro: aplica itálico', getDoc(ed.docId).includes('<i>bronze</i>'));

    // procurar e substituir
    openFind();
    const inp = document.getElementById('f-buscar');
    inp.value = 'mar'; inp.dispatchEvent(new Event('input'));
    document.querySelector('#find-panel input[type=checkbox]:nth-of-type(1)');
    await wait(400);
    runSearch();
    const n = document.querySelectorAll('.fr-item').length;
    check('procurar acha ocorrências', n >= 4, `(${n})`);
    await api.smoke.shot('03-procurar');
    closeFind();

    // curingas
    const { buildRegex, replaceInHtml } = await import('./util.js');
    const re = buildRegex({ buscar: 'T?m', modo: 'curinga', palavraInteira: true });
    check('curinga ? funciona', [...'Tom e Tim e Tam'.matchAll(re)].length === 3);
    const re2 = buildRegex({ buscar: 'a*o', modo: 'curinga' });
    check('curinga * funciona', re2.test('abacaxio'));
    const rr = replaceInHtml('<p>O <b>gato</b> preto</p>', buildRegex({ buscar: 'gato preto', modo: 'texto' }), 'cão branco', 'texto');
    check('substitui atravessando formatação', htmlToText(rr.html).trim() === 'O cão branco', rr.html);

    // ---------- diálogos ----------
    const dl = await import('./dialogos.js');
    const c4 = addNode('manuscrito', 'cena', 'Discussão', { parentId: cap2.id });
    setDoc(c4.id, '<p>— Olá. — disse ela.</p><p>-Vamos — respondeu Tom — antes que chova.</p><p>“Não vou”, pensou ela.</p><p>— Ninguém viu — disse Ana –, eu juro.</p><p>Ele disse “sim e saiu.</p><p>A chuva caiu a noite inteira sobre o telhado.</p>');
    const tipos = (t) => dl.analyzePara(t).prob.map((p) => p.tipo);
    check('diálogo: ponto antes do narrador', tipos('— Olá. — disse ela.').includes('pontuacao'));
    check('diálogo: certo não gera aviso', tipos('— Olá — disse ela. — Tudo bem?').length === 0, JSON.stringify(tipos('— Olá — disse ela. — Tudo bem?')));
    check('diálogo: hífen no começo', tipos('-Vamos — respondeu Tom.').includes('hifen'));
    check('diálogo: meia-risca do narrador', tipos('— Ninguém viu — disse Ana –, eu juro.').includes('hifen'));
    check('diálogo: aspas sem fechar', tipos('Ele disse “sim e saiu.').includes('aspas'));
    check('diálogo: narração com maiúscula depois do ponto é válida', tipos('— Olá. — Ela saiu.').length === 0);
    check('diálogo: fala depois da narração', dl.analyzePara('Ana sorriu. — Ótimo.').fala.length === 1 && dl.analyzePara('Ana sorriu. Era tarde.').fala.length === 0);
    const ds = dl.dialogStats([c4.id]);
    check('diálogo: porcentagem', ds.pct > 0.3 && ds.pct < 0.9, `${Math.round(ds.pct * 100)}%`);
    app.setView('escrever');
    ed.open(c4.id);
    revisao.dialogo = true;
    document.querySelector('[data-rev="dialogo"]').classList.add('on');
    ed.analyze.now();
    check('diálogo: avisos no editor', ed.dialogProbs.length >= 4, String(ed.dialogProbs.length));
    const pr = ed.dialogProbs.find((x) => x.p.tipo === 'pontuacao').r.getBoundingClientRect();
    ed.page.dispatchEvent(new MouseEvent('click', { clientX: pr.left + 1, clientY: pr.top + pr.height / 2, bubbles: true }));
    await wait(200);
    await api.smoke.shot('14-dialogos-editor');
    document.querySelector('.typo-pop .btn.primary')?.click();
    await wait(100);
    check('diálogo: corrigir tira o ponto', htmlToText(getDoc(c4.id)).startsWith('— Olá — disse ela.'), JSON.stringify(htmlToText(getDoc(c4.id)).slice(0, 25)));
    const an2 = await import('./analise.js');
    an2.openBookReview(ed.docId, 'dialogos');
    await wait(200);
    check('aba de diálogos', document.querySelector('.dlg-summary')?.textContent.includes('% do livro é diálogo'));
    await api.smoke.shot('15-dialogos-aba');
    document.querySelector('.modal-head .icon-btn').click();
    revisao.dialogo = false;

    // ---------- subtramas ----------
    const trm = await import('./tramas.js');
    const tRom = trm.newTrama('Romance');
    const tMis = trm.newTrama('Mistério do farol');
    cap1.filhos[0].tramas = [tRom.id, tMis.id];
    c2.tramas = [tMis.id];
    c3.tramas = [tMis.id];
    c4.tramas = [tMis.id];
    markFichas();
    ed.open(cap1.filhos[0].id);
    await wait(100);
    check('subtramas no cabeçalho da cena', ed.head.querySelectorAll('.trama').length === 2);

    // ---------- mapa ----------
    const mp = await import('./mapa.js');
    const m1 = mp.buildMap({ tipo: 'subtramas', porCena: true, limite: 2 });
    check('mapa: subtrama abandonada', m1.alertas.some((a) => a.c.nome === 'Romance' && a.tipo === 'fim'), JSON.stringify(m1.alertas.map((a) => a.texto)));
    const m2 = mp.buildMap({ tipo: 'personagens', porCena: true, limite: 2 });
    const linhaCena1 = m2.data.find((r) => r.node.id === cap1.filhos[0].id);
    check('mapa: ponto de vista marcado', linhaCena1.cells['f-ana'].pov === true);
    check('mapa: conta menções', linhaCena1.cells['f-ana'].n >= 2, String(linhaCena1.cells['f-ana'].n));
    app.setView('mapa');
    await wait(200);
    check('mapa: tabela aparece', document.querySelectorAll('table.map td.cell').length > 0);
    const selLim = document.querySelector('#view-mapa select'); selLim.value = '2'; selLim.dispatchEvent(new Event('change'));
    await wait(150);
    await api.smoke.shot('16-mapa-personagens');
    [...document.querySelectorAll('#view-mapa .seg')[0].children][3].click();
    await wait(100);
    [...document.querySelectorAll('#view-mapa .seg')[1].children][1].click();
    await wait(150);
    await api.smoke.shot('17-mapa-subtramas');

    // ---------- quem está na cena ----------
    c2.presentes = ['f-tom']; // Tomás está em "A chave", mas o nome não aparece no texto
    markFichas();
    const m3 = mp.buildMap({ tipo: 'personagens', porCena: true, limite: 2 });
    const cellTom = m3.data.find((r) => r.node.id === c2.id).cells['f-tom'];
    check('presentes: conta no mapa sem o nome no texto', cellTom.on && cellTom.marcado && cellTom.n === 0);
    const fx = await import('./fichas.js');
    check('presentes: ficha mostra a cena marcada', fx.mentions(S.fichas.personagens.find((p) => p.id === 'f-tom')).some((x) => x.node.id === c2.id && x.marcado));
    const pz = await import('./presentes.js');
    check('presentes: detecta quem aparece no texto', pz.mencionados(cap1.filhos[0]).includes('f-ana'));
    app.setView('escrever');
    ed.open(cap1.filhos[0].id);
    await wait(100);
    const chipNaCena = [...ed.head.querySelectorAll('.chip')].find((b) => b.title === 'Quem está na cena');
    chipNaCena.click();
    await wait(150);
    check('presentes: janela abre com aviso “no texto”', document.querySelector('.present-pick')?.textContent.includes('no texto'));
    await api.smoke.shot('18-quem-esta-na-cena');
    [...document.querySelectorAll('.present-pick .btn')].find((b) => b.textContent.startsWith('Marcar os'))?.click();
    await wait(50);
    check('presentes: marcar os que aparecem no texto', (cap1.filhos[0].presentes || []).includes('f-ana'));
    document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));

    // ---------- ler em voz alta ----------
    const lt = await import('./leitura.js');
    const vz = lt.vozes();
    console.log(`vozes instaladas: ${vz.all.length} (português: ${vz.pt.map((v) => v.name).join(', ') || 'nenhuma'})`);
    check('leitura: falado tira travessões', lt.falado('— Olá — disse ela. — Vem?') === 'Olá, disse ela., Vem?' || lt.falado('— Olá — disse ela.') === 'Olá, disse ela.', lt.falado('— Olá — disse ela.'));
    const frases = lt.coletar(ed);
    check('leitura: separa as frases', frases.length >= 6, String(frases.length));
    check('leitura: fala + narrador numa frase só', frases[0].texto.includes('perguntou Ana'), frases[0].texto);
    lt.estadoLeitura().volume = 0; // teste sem som
    const sel0 = getSelection(); const t0 = document.createTreeWalker(ed.page.children[1], NodeFilter.SHOW_TEXT).nextNode(); const r0 = document.createRange(); r0.setStart(t0, 2); sel0.removeAllRanges(); sel0.addRange(r0);
    lt.abrirLeitura();
    await wait(300);
    check('leitura: começa na frase do cursor', lt.estadoLeitura().idx >= 1, String(lt.estadoLeitura().idx));
    check('leitura: destaca a frase', CSS.highlights.has('leitura'));
    await wait(2500);
    await api.smoke.shot('19-ouvir');
    console.log(`leitura avançou até a frase ${lt.estadoLeitura().idx + 1}`);
    lt.fecharLeitura();
    check('leitura: fechar tira o destaque', !CSS.highlights.has('leitura'));
    check('leitura: horas viram palavras', lt.falado('Sexta-feira, 9h15') === 'Sexta-feira, 9 e 15' && lt.falado('às 7h') === 'às 7 horas', lt.falado('Sexta-feira, 9h15'));

    // voz natural (Piper), se o teste trouxe uma voz instalada
    const vs = await api.voz.status();
    const jeff = vs.vozes.find((v) => v.id === 'pt_BR-jeff-medium');
    if (jeff?.instalada) {
      const wav = await api.voz.falar('pt_BR-jeff-medium', 'Teste da voz natural.');
      check('voz natural: gera áudio', wav?.byteLength > 1000, String(wav?.byteLength));
      const est = lt.estadoLeitura();
      est.piper = vs;
      est.escolha = 'piper:pt_BR-jeff-medium';
      const r1 = document.createRange(); r1.setStart(ed.page.firstElementChild, 0); getSelection().removeAllRanges(); getSelection().addRange(r1);
      lt.abrirLeitura();
      await wait(5000);
      check('voz natural: lê e avança as frases', est.idx >= 1 && est.escolha === 'piper:pt_BR-jeff-medium', `frase ${est.idx + 1}, voz ${est.escolha}`);
      await api.smoke.shot('19b-voz-natural');
      lt.fecharLeitura();
      lt.gerenciarVozes();
      await wait(400);
      const txtVozes = document.querySelector('.modal-body')?.textContent || '';
      check('voz natural: janela de vozes', txtVozes.includes('Faber') && txtVozes.includes('em uso') && txtVozes.includes('sem internet'));
      await api.smoke.shot('19c-vozes');
      document.querySelector('.modal-head .icon-btn').click();
    } else {
      console.log('voz natural não instalada neste teste: pulando');
    }

    // ---------- glossário ----------
    S.fichas.termos.push({ id: 'f-aeth', nome: 'aetherita', apelidos: 'aetheritas', tipo: 'Magia', definicao: 'Pedra que guarda a luz do farol.' });
    markFichas();
    setDoc(c3.id, '<p>A tempestade chegou de madrugada. Tom acordou com o barulho.</p><p>A aeterita brilhava na mesa, e a aetherita também.</p>');
    check('glossário: termo errado em minúscula', an.typoFor('aeterita') === 'aetherita', String(an.typoFor('aeterita')));
    check('glossário: termo certo não é marcado', an.typoFor('aetherita') === null && an.typoFor('aetheritas') === null);
    check('glossário: palavra comum não é marcada', an.typoFor('tempestade') === null && an.typoFor('mesa') === null);
    app.setView('fichas');
    fx.showFicha('f-aeth');
    await wait(200);
    check('glossário: aba nas fichas', document.querySelector('.f-cat')?.textContent === 'Termo');
    await api.smoke.shot('22-glossario');

    // ---------- lugar e momento da cena ----------
    const ci = await import('./cenainfo.js');
    app.setView('escrever');
    ed.open(c3.id);
    await wait(100);
    [...ed.head.querySelectorAll('.chip')].find((b) => b.textContent === 'Lugar').click();
    await wait(100);
    [...document.querySelectorAll('.trama-pick .tp-row')].find((b) => b.textContent.includes('Farol')).click();
    await wait(100);
    check('lugar: escolher lugar da cena', c3.lugar === 'f-farol');
    [...ed.head.querySelectorAll('.chip')].find((b) => b.textContent === 'Momento').click();
    await wait(100);
    [...document.querySelectorAll('.momento-pick .tp-row')].find((b) => b.textContent.includes('Ana volta')).click();
    await wait(100);
    check('momento: ligar à linha do tempo', ci.momentoDe(c3)?.titulo === 'Ana volta para a cidade' && S.tempo.find((e) => e.titulo === 'Ana volta para a cidade').cena === c3.id);
    check('momento: chip mostra o ano', [...ed.head.querySelectorAll('.chip')].some((b) => b.textContent.includes('2024')));
    const m4 = mp.buildMap({ tipo: 'lugares', porCena: true, limite: 2 });
    check('lugar: conta no mapa de lugares', m4.data.find((r) => r.node.id === c3.id).cells['f-farol'].marcado === true);

    // ---------- lista de revisão ----------
    check('revisão: capítulo da cena', ci.capituloDe(c3.id)?.id === cap2.id);
    [...ed.head.querySelectorAll('.chip')].find((b) => b.textContent.startsWith('Revisão')).click();
    await wait(100);
    document.querySelector('.trama-pick input[type=checkbox]').click();
    await wait(100);
    check('revisão: marcar item do capítulo', cap2.checks?.['k-voz'] === true && ci.progresso(cap2).feitos === 1);
    await api.smoke.shot('23-cabecalho-cena');
    document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));

    // ---------- quem fala ----------
    const c5 = addNode('manuscrito', 'cena', 'Conversa', { parentId: cap2.id });
    setDoc(c5.id, '<p>— Você vem? — perguntou Ana.</p><p>— Não sei — respondeu Tomás.</p><p>— Vem, sim — disse ela.</p><p>— Está bem.</p><p>Ana sorriu. — Ótimo.</p>');
    const sp = dl.speakerStats([c5.id]);
    const falasDe = (id) => sp.lista.find((s) => s.ficha.id === id)?.falas || 0;
    check('quem fala: Ana tem 3 falas', falasDe('f-ana') === 3, JSON.stringify(sp.lista.map((s) => [s.ficha.nome, s.falas, s.inferidas])));
    check('quem fala: Tomás tem 2 (1 deduzida)', falasDe('f-tom') === 2 && sp.lista.find((s) => s.ficha.id === 'f-tom').inferidas === 1);
    check('quem fala: nenhuma sem dono', sp.sem.falas === 0);
    an.openBookReview(c5.id, 'falas');
    await wait(200);
    check('quem fala: aba aparece', document.querySelectorAll('.sp-row:not(.head)').length >= 2);
    await api.smoke.shot('24-quem-fala');
    document.querySelector('.modal-head .icon-btn').click();

    // ---------- ver como impresso ----------
    const ex = await import('./export.js');
    const prev = await ex.previewPrint({ fecharEm: 1500 });
    check('prévia impressa: abre com páginas', prev?.paginas >= 3, String(prev?.paginas));
    await wait(1800);

    // metas com a lista de revisão
    app.setView('metas');
    await wait(200);
    check('metas: tabela da lista de revisão', document.querySelectorAll('table.chk tbody tr').length >= 2);
    const chkScroll = document.querySelector('.chk-scroll'); chkScroll?.scrollIntoView();
    await wait(100);
    await api.smoke.shot('25-metas-revisao');

    // quadro
    app.setView('quadro');
    await wait(200);
    check('quadro mostra cartões', document.querySelectorAll('.card').length >= 3);
    await api.smoke.shot('04-quadro');

    app.setView('fichas');
    const { showFicha } = await import('./fichas.js');
    showFicha('f-ana');
    await wait(300);
    check('ficha mostra onde aparece', document.querySelector('.f-detail')?.textContent.includes('Aparece em'));
    await api.smoke.shot('05-fichas');

    app.setView('tempo');
    await wait(200);
    check('linha do tempo calcula idade', document.querySelector('.tl')?.textContent.includes('31 anos'));
    check('linha do tempo avisa morte', document.querySelector('.tl')?.textContent.includes('já morreu'));
    await api.smoke.shot('06-linha-do-tempo');

    app.setView('metas');
    await wait(200);
    await api.smoke.shot('07-metas');

    // tela dividida com ficha
    app.setView('escrever');
    app.openSide({ tipo: 'ficha', id: 'f-ana' });
    await wait(300);
    await api.smoke.shot('08-tela-dividida');
    app.openSide({ tipo: 'doc', id: S.book.notas[0].id });
    await wait(200);
    check('nota abre ao lado', app.sideEd().docId === S.book.notas[0].id);
    document.querySelector('#side-pick .icon-btn').click();

    // histórico
    await flush();
    const hs = await import('./history.js');
    const dv = hs.diffView('<p>O gato preto dormia no sofá.</p><p>Este parágrafo vai sumir de vez.</p><p>Igual.</p>', '<p>O gato branco dormia no sofá.</p><p>Igual.</p><p>Um parágrafo totalmente novo.</p>');
    check('comparar: parágrafo alterado mostra só as palavras', dv.mod === 1 && dv.el.innerHTML.includes('<del>preto</del>') && dv.el.innerHTML.includes('<ins>branco</ins>'), dv.el.innerHTML);
    check('comparar: parágrafos novo e removido', dv.add === 1 && dv.del === 1, JSON.stringify({ add: dv.add, del: dv.del, mod: dv.mod }));
    const { saveVersion: sv } = await import('./store.js');
    await sv(c2.id, '<p>No dia seguinte, Ana subiu os degraus do farol.</p><p>Fazia frio.</p>', 'primeiro rascunho');
    await wait(10);
    await sv(c2.id, '<p>Na manhã seguinte, Ana subiu os degraus do Farol.</p><p>Lá em cima, o vento.</p><p>Fazia frio.</p>', 'segundo rascunho');
    await openHistory(c2.id);
    await wait(500);
    const items = [...document.querySelectorAll('.hv-item')];
    check('histórico tem versões', items.length >= 3, `(${items.length})`);
    items.find((x) => x.textContent.includes('primeiro rascunho')).click();
    await wait(300);
    [...document.querySelectorAll('.hv-item')].find((x) => x.textContent.includes('segundo rascunho')).dispatchEvent(new MouseEvent('click', { shiftKey: true, bubbles: true }));
    await wait(400);
    const resumo = document.querySelector('.hv-resumo')?.textContent || '';
    check('comparar: duas versões quaisquer', resumo.includes('1 parágrafo alterado') && resumo.includes('1 novo'), resumo);
    check('comparar: palavras trocadas juntas', document.querySelector('.hv-preview .diff-mod del')?.textContent === 'No dia' && document.querySelector('.hv-preview .diff-mod ins')?.textContent === 'Na manhã', document.querySelector('.hv-preview .diff-mod')?.innerHTML);
    check('comparar: selecionado e comparado marcados na lista', !!document.querySelector('.hv-item.sel') && !!document.querySelector('.hv-item.cmp'));
    check('comparar: conta só as mudanças do texto', document.querySelector('.hv-pos')?.textContent === '2 mudanças', document.querySelector('.hv-pos')?.textContent);
    document.querySelector('.hv-nav .icon-btn:nth-child(2)')?.click();
    await wait(300);
    await api.smoke.shot('09-historico');
    document.querySelector('.modal-head .icon-btn').click();

    // exportações
    for (const [formato, ext] of [['docx-ms', 'docx'], ['docx', 'docx'], ['pdf', 'pdf'], ['epub', 'epub'], ['html', 'html'], ['md', 'md'], ['txt', 'txt'], ['json', 'json']]) {
      setExportOptions({ formato, rosto: true });
      const file = await doExport(`${out}\\export-${formato}.${ext}`);
      check(`exporta ${formato}`, !!file);
    }

    // ---------- exportar só alguns capítulos ----------
    setExportOptions({ formato: 'txt', rosto: false, selecao: [cap2.id] });
    await doExport(`${S.dir}\\so-cap2.txt`);
    const soCap2 = await api.fs.read('so-cap2.txt') || '';
    check('exportar capítulos: só o escolhido entra', soCap2.includes('CAPÍTULO 2') && soCap2.includes('tempestade') && !soCap2.includes('Farol esta noite'), soCap2.slice(0, 80));
    setExportOptions({ selecao: null, rosto: true });
    const { openExport } = await import('./export.js');
    openExport(c2.id);
    await wait(200);
    [...document.querySelectorAll('.exp-escolha .seg button')].find((b) => b.textContent === 'Escolher capítulos').click();
    await wait(150);
    const caixas = [...document.querySelectorAll('.exp-cap input')];
    check('exportar capítulos: lista com caixas, capítulo aberto já marcado', caixas.length === 2 && caixas[0].checked && !caixas[1].checked, `${caixas.length} caixas`);
    caixas[1].click();
    await wait(100);
    check('exportar capítulos: contador', document.querySelector('.exp-caps-head')?.textContent.includes('2 de 2'));
    await api.smoke.shot('26-exportar-capitulos');
    document.querySelector('.modal-head .icon-btn').click();
    setExportOptions({ selecao: null });

    // ---------- modo foco imersivo ----------
    app.setView('escrever');
    ed.open(cap1.filhos[0].id);
    app.toggleFocus(true);
    await wait(1200);
    check('foco: tela cheia', (await api.win.estado()).telaCheia === true);
    check('foco: fundo com imagem', document.getElementById('foco-bg').style.backgroundImage.includes('fundos/'));
    document.getElementById('foco-fundo').click();
    await wait(200);
    const itBib = [...document.querySelectorAll('.fundo-item')].find((b) => b.title === 'Biblioteca');
    check('foco: escolha de fundos (12 imagens)', document.querySelectorAll('.fundo-item').length === 14);
    itBib.click();
    await wait(300);
    check('foco: trocar o fundo', document.getElementById('foco-bg').style.backgroundImage.includes('biblioteca'));
    await api.smoke.shot('27-foco-escolher-fundo');
    document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    await wait(100);
    const barraTopo = document.querySelector('#foco-topo .foco-barra');
    check('foco: barras escondidas sem o mouse', getComputedStyle(barraTopo).opacity === '0' && !document.getElementById('foco-topo').hidden);
    document.getElementById('foco-topo').classList.add('fixa');
    document.getElementById('foco-base').classList.add('fixa');
    await wait(300);
    const rTopo = barraTopo.getBoundingClientRect();
    const noTopo = document.elementFromPoint(rTopo.right - 20, rTopo.top + rTopo.height / 2);
    check('foco: barra de cima aparece por cima de tudo, com fechar', getComputedStyle(barraTopo).opacity === '1' && !!noTopo?.closest('#foco-topo'), noTopo?.id || noTopo?.className);
    await api.smoke.shot('28-foco-barras');
    document.getElementById('foco-topo').classList.remove('fixa');
    document.getElementById('foco-base').classList.remove('fixa');
    await wait(300);
    await api.smoke.shot('29-foco-limpo');

    // linha no meio da tela ao dar Enter no fim de um texto longo, e F1 = travessão
    const c6 = addNode('manuscrito', 'cena', 'Texto longo', { parentId: cap2.id });
    setDoc(c6.id, Array.from({ length: 45 }, (_, i) => `<p>Parágrafo de teste número ${i + 1}, com palavras suficientes para ocupar a linha inteira.</p>`).join(''));
    ed.open(c6.id);
    ed.page.focus();
    const fimTxt = document.createRange();
    fimTxt.selectNodeContents(ed.page.lastElementChild);
    fimTxt.collapse(false);
    getSelection().removeAllRanges();
    getSelection().addRange(fimTxt);
    for (let i = 0; i < 3; i++) document.execCommand('insertParagraph');
    await wait(150);
    const sr = ed.scroller.getBoundingClientRect();
    const linha = ed.currentBlock().getBoundingClientRect();
    const posicao = (linha.top - sr.top) / sr.height;
    check('foco: linha nova fica perto do meio da tela', posicao > 0.3 && posicao < 0.6, `${Math.round(posicao * 100)}% da altura`);
    const tecla = () => ed.page.dispatchEvent(new KeyboardEvent('keydown', { key: 'F1', bubbles: true, cancelable: true }));
    tecla();
    document.execCommand('insertText', false, 'Olá');
    tecla();
    document.execCommand('insertText', false, 'disse ela.');
    const falaF1 = ed.currentBlock().textContent.replace(/\u00a0/g, ' ');
    check('F1: travessão no começo e no meio da fala', falaF1 === '— Olá — disse ela.', JSON.stringify(falaF1));
    await api.smoke.shot('29b-foco-linha-no-meio');
    app.toggleFocus(false);
    await wait(1000);
    check('foco: sair volta da tela cheia', (await api.win.estado()).telaCheia === false);

    // configurações e temas
    app.openSettings();
    await wait(200);
    const progTxt = document.getElementById('sec-programa')?.textContent || '';
    check('configurações: versão e procurar atualizações', progTxt.includes('versão ' + await api.versao()) && progTxt.includes('Procurar atualizações'), progTxt.slice(0, 80));
    await api.smoke.shot('10-configuracoes');
    document.querySelector('.modal-head .icon-btn').click();

    document.documentElement.dataset.theme = 'escuro';
    app.setView('escrever');
    ed.open(c2.id);
    await wait(200);
    await api.smoke.shot('11-escuro');
    app.setView('quadro');
    await wait(150);
    await api.smoke.shot('12-quadro-escuro');
    document.documentElement.dataset.theme = 'sepia';
    app.setView('escrever');
    ed.open(cap1.filhos[0].id);
    app.toggleFocus(true);
    revisao.maquina = true;
    const pLast = ed.page.lastElementChild;
    const rr2 = document.createRange(); rr2.setStart(pLast, 0); getSelection().removeAllRanges(); getSelection().addRange(rr2);
    ed.updateFocusDim();
    await wait(300);
    await api.smoke.shot('13-foco-sepia');
    app.toggleFocus(false);
    document.documentElement.dataset.theme = 'claro';

    // persistência: o arquivo no disco tem o texto
    await flush();
    const disk = await api.fs.read(`textos/${c2.id}.html`);
    check('texto gravado no disco', disk && disk.includes('degraus'));
    const livro = JSON.parse(await api.fs.read('livro.json'));
    check('livro.json gravado', livro.manuscrito.length === 2);

    // ---------- importar do Word ----------
    const im = await import('./importar.js');
    const r1 = await api.importar(`${out}\\titulos.docx`);
    const b1 = im.blocosDoHtml(r1.html);
    const d1 = im.detectar(b1);
    check('importar: detecta títulos do Word', d1.sugestao === 'titulos' && d1.temPartes, JSON.stringify(d1));
    const s1 = im.separar(b1, { modo: 'titulos', usarPartes: true, det: d1 });
    check('importar: 3 capítulos em 2 partes', s1.capitulos.length === 3 && s1.capitulos[0].parte === 'Parte Um' && s1.capitulos[2].parte === 'Parte Dois', JSON.stringify(s1.capitulos.map((c) => [c.parte, c.titulo])));
    check('importar: dedicatória fica antes do 1º capítulo', s1.antes.some((b) => b.texto === 'Para minha avó.'));
    const r2 = await api.importar(`${out}\\capitulos.docx`);
    const b2 = im.blocosDoHtml(r2.html);
    const d2 = im.detectar(b2);
    check('importar: detecta “Capítulo…” digitado', d2.sugestao === 'capitulo' && d2.caps === 3, JSON.stringify(d2));
    check('importar: detecta quebras de página', d2.paginas === 2);
    const s2p = im.separar(b2, { modo: 'pagina', det: d2 });
    check('importar: separar por página usa a 1ª linha como título', s2p.capitulos.length === 2 && s2p.capitulos[0].titulo === 'CAPÍTULO DOIS', JSON.stringify(s2p.capitulos.map((c) => c.titulo)));
    const r3 = await api.importar(`${out}\\texto.md`);
    check('importar: markdown', im.detectar(im.blocosDoHtml(r3.html)).niveis[1] === 2 && r3.html.includes('<i>uma</i>'));

    // importação completa pela janela
    const antesN = S.book.manuscrito.length;
    const pImp = im.importarArquivo(`${out}\\titulos.docx`);
    await wait(400);
    check('importar: janela de prévia', document.querySelector('.imp-list')?.querySelectorAll('.imp-cap').length === 3);
    await api.smoke.shot('20-importar');
    [...document.querySelectorAll('.modal-foot .btn')].find((b) => b.textContent === 'Importar').click();
    await pImp;
    await wait(300);
    const partes = S.book.manuscrito.slice(antesN);
    check('importar: cria partes, capítulos e cenas', partes.length === 2 && partes[0].tipo === 'parte' && partes[0].filhos[0].filhos.length === 2, JSON.stringify(partes.map((p) => [p.titulo, p.filhos.map((c) => [c.titulo, c.filhos.length])])));
    const cena1 = getDoc(partes[0].filhos[0].filhos[0].id);
    check('importar: mantém itálico', cena1.includes('<i>Diário de Bordo</i>'), cena1);
    check('importar: dedicatória vai para Notas', S.book.notas.some((n) => n.titulo.includes('titulos')));
    await api.smoke.shot('21-importado');
  } catch (e) {
    check('sem exceções', false, e.stack);
  }
  console.log('RESULTADO\n' + results.join('\n'));
  await api.smoke.done();
}

/** Teste só da atualização (ESCRIVANINHA_UPDATE_URL aponta para um servidor local com uma versão nova). */
export async function testeAtualizacao() {
  const versao = await api.versao();
  console.log(`ATU versão instalada: ${versao}`);
  const fim = Date.now() + 120000;
  let ultimo = '';
  for (;;) {
    const a = await api.atualizacao.estado();
    const txt = JSON.stringify(a);
    if (txt !== ultimo) { console.log('ATU', txt); ultimo = txt; }
    if (a.estado === 'pronta' || a.estado === 'erro' || a.estado === 'em-dia' || Date.now() > fim) break;
    await new Promise((r) => setTimeout(r, 500));
  }
  const btn = document.getElementById('st-atualizacao');
  console.log(`ATU botão na barra: ${btn && !btn.hidden ? btn.textContent : '(escondido)'}`);
  await api.smoke.shot('atualizacao-pronta');
  await api.smoke.done();
}
