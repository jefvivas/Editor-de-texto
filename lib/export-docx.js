// Gera .docx a partir da estrutura de blocos montada pelo editor.
const {
  Document, Packer, Paragraph, TextRun, AlignmentType, HeadingLevel, Header, PageNumber, PageBreak,
} = require('docx');

const CM = 567; // twips por centímetro

function runsOf(runs, extra = {}) {
  return (runs || []).map((r) => {
    if (r.br) return new TextRun({ break: 1 });
    return new TextRun({
      text: r.x,
      bold: !!r.b || extra.bold,
      italics: !!r.i,
      underline: r.u ? {} : undefined,
      size: extra.size,
    });
  });
}

const ALIGN = {
  center: AlignmentType.CENTER, right: AlignmentType.RIGHT, justify: AlignmentType.JUSTIFIED, left: AlignmentType.LEFT,
};

async function buildDocx(opts) {
  const manuscrito = !!opts.manuscrito;
  const fonte = manuscrito ? 'Times New Roman' : (opts.fonte || 'Georgia');
  const line = manuscrito ? 480 : 360; // duplo / 1,5
  const recuo = opts.recuo !== false;
  const children = [];
  let afterHeading = true;

  for (const b of opts.blocos) {
    switch (b.t) {
      case 'titulo': {
        if (manuscrito) {
          children.push(new Paragraph({ spacing: { line: 240 }, children: [new TextRun(b.autor || '')] }));
          children.push(new Paragraph({
            alignment: AlignmentType.RIGHT, spacing: { line: 240 },
            children: [new TextRun(`aprox. ${b.palavras.toLocaleString('pt-BR')} palavras`)],
          }));
          for (let i = 0; i < 12; i++) children.push(new Paragraph({ children: [] }));
        } else {
          for (let i = 0; i < 8; i++) children.push(new Paragraph({ children: [] }));
        }
        children.push(new Paragraph({
          alignment: AlignmentType.CENTER, spacing: { after: 240 },
          children: [new TextRun({ text: b.titulo, bold: !manuscrito, size: manuscrito ? 24 : 52 })],
        }));
        if (b.autor) {
          children.push(new Paragraph({
            alignment: AlignmentType.CENTER,
            children: [new TextRun({ text: (manuscrito ? 'por ' : '') + b.autor, size: manuscrito ? 24 : 28 })],
          }));
        }
        afterHeading = true;
        break;
      }
      case 'parte':
        children.push(new Paragraph({
          pageBreakBefore: true, heading: HeadingLevel.HEADING_1, alignment: AlignmentType.CENTER,
          spacing: { before: 3000, after: 600 },
          children: [new TextRun({ text: b.texto, bold: true, size: 36, font: fonte, color: '000000' })],
        }));
        afterHeading = true;
        break;
      case 'capitulo':
        children.push(new Paragraph({
          pageBreakBefore: true, heading: HeadingLevel.HEADING_2, alignment: AlignmentType.CENTER,
          spacing: { before: manuscrito ? 2400 : 1800, after: 720 },
          children: [new TextRun({ text: b.texto, bold: !manuscrito, size: manuscrito ? 24 : 32, font: fonte, color: '000000' })],
        }));
        afterHeading = true;
        break;
      case 'cena-titulo':
        children.push(new Paragraph({
          heading: HeadingLevel.HEADING_3, spacing: { before: 360, after: 240 },
          children: [new TextRun({ text: b.texto, bold: true, size: 24, font: fonte, color: '000000' })],
        }));
        afterHeading = true;
        break;
      case 'quebra':
        children.push(new Paragraph({
          alignment: AlignmentType.CENTER, spacing: { before: 240, after: 240 },
          children: [new TextRun(manuscrito ? '#' : (opts.separador || '* * *'))],
        }));
        afterHeading = true;
        break;
      case 'h':
        children.push(new Paragraph({
          heading: b.nivel === 1 ? HeadingLevel.HEADING_2 : HeadingLevel.HEADING_3,
          alignment: ALIGN[b.align] || AlignmentType.LEFT,
          spacing: { before: 360, after: 200 },
          children: runsOf(b.runs, { bold: true, size: b.nivel === 1 ? 30 : 26 }),
        }));
        afterHeading = true;
        break;
      case 'citacao':
        children.push(new Paragraph({
          indent: { left: 1.5 * CM, right: 1.5 * CM }, spacing: { before: 120, after: 120 },
          children: runsOf(b.runs),
        }));
        break;
      case 'li':
        children.push(new Paragraph({
          bullet: { level: 0 },
          children: runsOf(b.runs),
        }));
        break;
      case 'quebra-pagina':
        children.push(new Paragraph({ children: [new PageBreak()] }));
        afterHeading = true;
        break;
      default: { // parágrafo
        const centered = b.align === 'center' || b.align === 'right';
        children.push(new Paragraph({
          alignment: ALIGN[b.align] || (manuscrito ? AlignmentType.LEFT : AlignmentType.JUSTIFIED),
          indent: recuo && !afterHeading && !centered ? { firstLine: manuscrito ? 1.27 * CM : 0.75 * CM } : undefined,
          spacing: { line, after: recuo ? 0 : 160 },
          children: runsOf(b.runs),
        }));
        afterHeading = false;
      }
    }
  }

  const headers = manuscrito ? {
    default: new Header({
      children: [new Paragraph({
        alignment: AlignmentType.RIGHT,
        children: [
          new TextRun(`${(opts.autor || '').split(' ').slice(-1)[0]} / ${opts.titulo} / `),
          new TextRun({ children: [PageNumber.CURRENT] }),
        ],
      })],
    }),
  } : undefined;

  const doc = new Document({
    creator: opts.autor || 'Escrivaninha',
    title: opts.titulo,
    styles: {
      default: {
        document: { run: { font: fonte, size: 24 }, paragraph: { spacing: { line } } },
      },
    },
    sections: [{
      properties: {
        page: { margin: { top: 2.5 * CM, bottom: 2.5 * CM, left: 2.5 * CM, right: 2.5 * CM } },
        titlePage: true,
      },
      headers,
      children,
    }],
  });
  return Packer.toBuffer(doc);
}

module.exports = { buildDocx };
