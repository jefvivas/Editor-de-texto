// Gera .docx a partir da estrutura de blocos montada pelo editor.
const {
  Document, Packer, Paragraph, TextRun, AlignmentType, HeadingLevel, Header, Footer, PageNumber, PageBreak,
} = require('docx');
const JSZip = require('jszip');

const CM = 567; // twips por centímetro
const pt = (n) => n * 20; // pontos → twips

// Formatação de livro igual à da macro FormatarLivroYA do Word.
// O app manda os mesmos valores em opts.estilo (src/js/export.js); estes são só o padrão.
const ESTILO_PADRAO = {
  fonte: 'Garamond', corpo: 12, entrelinha: 1.2, recuoCm: 0.6,
  pagina: { larguraCm: 14.8, alturaCm: 21, topoCm: 2, baseCm: 2, internaCm: 2.2, externaCm: 1.8, cabecalhoCm: 1, rodapeCm: 1 },
  ornamento: '———————————————', tituloCapitulo: 20, dataCapitulo: 11, numeroPagina: 10,
};

function runsOf(runs, extra = {}) {
  return (runs || []).map((r) => {
    if (r.br) return new TextRun({ break: 1 });
    return new TextRun({
      text: r.x,
      bold: !!r.b || extra.bold,
      italics: !!r.i || extra.italics,
      underline: r.u ? {} : undefined,
      size: extra.size,
    });
  });
}

const ALIGN = {
  center: AlignmentType.CENTER, right: AlignmentType.RIGHT, justify: AlignmentType.JUSTIFIED, left: AlignmentType.LEFT,
};

/** Liga as margens espelhadas (Layout → Margens → Espelhadas), que a biblioteca docx não escreve. */
async function espelharMargens(buf) {
  const zip = await JSZip.loadAsync(buf);
  const xml = await zip.file('word/settings.xml').async('string');
  if (xml.includes('<w:mirrorMargins')) return buf;
  // no esquema do Word, mirrorMargins vem antes de defaultTabStop
  const novo = xml.includes('<w:defaultTabStop')
    ? xml.replace('<w:defaultTabStop', '<w:mirrorMargins/><w:defaultTabStop')
    : xml.replace('</w:settings>', '<w:mirrorMargins/></w:settings>');
  zip.file('word/settings.xml', novo);
  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}

async function buildDocx(opts) {
  const manuscrito = !!opts.manuscrito;
  const E = { ...ESTILO_PADRAO, ...(opts.estilo || {}), pagina: { ...ESTILO_PADRAO.pagina, ...(opts.estilo?.pagina || {}) } };
  const fonte = manuscrito ? 'Times New Roman' : E.fonte;
  const line = manuscrito ? 480 : Math.round(240 * E.entrelinha); // duplo / entrelinha do livro
  const recuo = opts.recuo !== false;
  const ornamento = manuscrito ? '' : String(E.ornamento ?? '').trim();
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
        if (manuscrito) {
          children.push(new Paragraph({
            pageBreakBefore: true, heading: HeadingLevel.HEADING_2, alignment: AlignmentType.CENTER,
            spacing: { before: 2400, after: 720 },
            children: [new TextRun({ text: b.texto, size: 24, font: fonte, color: '000000' })],
          }));
        } else {
          // como na macro: a linha "———" em cinza abre a página, depois o título em negrito
          if (ornamento) {
            children.push(new Paragraph({
              pageBreakBefore: true, alignment: AlignmentType.CENTER, keepNext: true,
              spacing: { before: 0, after: pt(36), line: 240 },
              children: [new TextRun({ text: ornamento, size: 20, color: '808080' })],
            }));
          }
          children.push(new Paragraph({
            pageBreakBefore: !ornamento, heading: HeadingLevel.HEADING_2, alignment: AlignmentType.CENTER, keepNext: true,
            spacing: { before: ornamento ? 0 : pt(72), after: pt(8), line: 240 },
            children: [new TextRun({ text: b.texto, bold: true, size: E.tituloCapitulo * 2, font: fonte, color: '000000' })],
          }));
        }
        afterHeading = true;
        break;
      case 'data-cap': // "Terça-feira, 6h02" logo abaixo do título do capítulo
        children.push(new Paragraph({
          alignment: AlignmentType.CENTER, keepNext: true,
          spacing: { before: 0, after: manuscrito ? 480 : pt(36), line: manuscrito ? line : 240 },
          children: runsOf(b.runs, { italics: true, size: manuscrito ? undefined : E.dataCapitulo * 2 }),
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
          indent: recuo && !afterHeading && !centered ? { firstLine: Math.round((manuscrito ? 1.27 : E.recuoCm) * CM) } : undefined,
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
  // livro: número da página centralizado no rodapé (a folha de rosto fica sem número)
  const footers = manuscrito ? undefined : {
    default: new Footer({
      children: [new Paragraph({
        alignment: AlignmentType.CENTER,
        children: [new TextRun({ children: [PageNumber.CURRENT], font: fonte, size: E.numeroPagina * 2 })],
      })],
    }),
  };
  const P = E.pagina;
  const page = manuscrito
    ? { margin: { top: 2.5 * CM, bottom: 2.5 * CM, left: 2.5 * CM, right: 2.5 * CM } }
    : {
      size: { width: Math.round(P.larguraCm * CM), height: Math.round(P.alturaCm * CM) },
      margin: {
        top: Math.round(P.topoCm * CM), bottom: Math.round(P.baseCm * CM),
        left: Math.round(P.internaCm * CM), right: Math.round(P.externaCm * CM),
        header: Math.round(P.cabecalhoCm * CM), footer: Math.round(P.rodapeCm * CM),
      },
    };

  const doc = new Document({
    creator: opts.autor || 'Escrivaninha',
    title: opts.titulo,
    styles: {
      default: {
        document: {
          run: { font: fonte, size: manuscrito ? 24 : E.corpo * 2, language: { value: 'pt-BR' } },
          paragraph: { spacing: { line }, widowControl: true },
        },
      },
    },
    hyphenation: manuscrito ? undefined : { autoHyphenation: true, consecutiveHyphenLimit: 2, doNotHyphenateCaps: true },
    sections: [{
      properties: { page, titlePage: opts.rosto !== false },
      headers,
      footers,
      children,
    }],
  });
  const buf = await Packer.toBuffer(doc);
  return manuscrito ? buf : espelharMargens(buf);
}

module.exports = { buildDocx, ESTILO_PADRAO };
