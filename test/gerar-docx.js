// Gera os arquivos de teste do importar (usados pelo teste automático).
// Uso: node test/gerar-docx.js <pasta>
const { Document, Packer, Paragraph, TextRun, HeadingLevel, PageBreak } = require('docx');
const fs = require('fs');
const path = require('path');

const out = process.argv[2];
const p = (t, o = {}) => new Paragraph({ children: [new TextRun({ text: t, ...o })] });
const it = (a, b, c) => new Paragraph({ children: [new TextRun(a), new TextRun({ text: b, italics: true }), new TextRun(c)] });

// 1) estilos de título, partes, quebra de cena, quebra de página
const d1 = new Document({ sections: [{ children: [
  new Paragraph({ heading: HeadingLevel.TITLE, children: [new TextRun('O Farol de Vidro')] }),
  p('Para minha avó.'),
  new Paragraph({ heading: HeadingLevel.HEADING_1, children: [new TextRun('Parte Um')] }),
  new Paragraph({ heading: HeadingLevel.HEADING_2, children: [new TextRun('A chegada')] }),
  p('— Você viu o farol? — perguntou Ana.'),
  it('Ela leu o ', 'Diário de Bordo', ' até tarde.'),
  p('* * *'),
  p('No dia seguinte, choveu.'),
  new Paragraph({ children: [new PageBreak()] }),
  new Paragraph({ heading: HeadingLevel.HEADING_2, children: [new TextRun('O farol')] }),
  p('Tomás subiu os degraus.'),
  new Paragraph({ heading: HeadingLevel.HEADING_1, children: [new TextRun('Parte Dois')] }),
  new Paragraph({ heading: HeadingLevel.HEADING_2, children: [new TextRun('A tempestade')] }),
  p('A tempestade chegou de madrugada.'),
] }] });

// 2) sem estilos: "Capítulo N" digitado à mão e quebras de página
const d2 = new Document({ sections: [{ children: [
  p('MEU LIVRO'),
  p('Capítulo 1'), p('Era uma vez uma casa.'), p('Tinha muitas janelas.'),
  new Paragraph({ children: [new PageBreak()] }),
  p('CAPÍTULO DOIS'), p('A casa ficou vazia.'), p('***'), p('Anos depois, alguém voltou.'),
  new Paragraph({ children: [new PageBreak()] }),
  p('Capítulo 3 — O retorno'), p('E a casa se lembrou.'),
] }] });

(async () => {
  fs.mkdirSync(out, { recursive: true });
  fs.writeFileSync(path.join(out, 'titulos.docx'), await Packer.toBuffer(d1));
  fs.writeFileSync(path.join(out, 'capitulos.docx'), await Packer.toBuffer(d2));
  fs.writeFileSync(path.join(out, 'texto.md'), '# Capítulo 1\n\nEra *uma* vez.\n\n# Capítulo 2\n\nFim **mesmo**.\n');
  console.log('arquivos de teste criados em', out);
})();
