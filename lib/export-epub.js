// Gera um ePub 3 simples e válido a partir dos capítulos em XHTML.
const JSZip = require('jszip');
const crypto = require('crypto');

const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const CSS = `
body { font-family: Georgia, serif; line-height: 1.5; margin: 0 5%; }
h1, h2 { text-align: center; font-weight: normal; margin: 3em 0 1.5em; page-break-before: always; }
h1 { font-size: 1.6em; } h2 { font-size: 1.35em; }
h3 { font-size: 1.1em; margin: 1.5em 0 .8em; }
p { margin: 0; text-indent: 1.4em; text-align: justify; }
p.first, h1 + p, h2 + p, h3 + p, .quebra + p, blockquote p { text-indent: 0; }
p.c { text-align: center; text-indent: 0; }
p.r { text-align: right; }
.quebra { text-align: center; margin: 1.2em 0; text-indent: 0; }
blockquote { margin: 1em 2em; font-style: italic; }
.titulo { text-align: center; margin-top: 30%; }
.titulo h1 { page-break-before: avoid; font-size: 2em; margin-bottom: .5em; }
.titulo p { text-align: center; text-indent: 0; font-size: 1.2em; }
`;

function xhtml(title, body, lang) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" xml:lang="${lang}" lang="${lang}">
<head><meta charset="UTF-8"/><title>${esc(title)}</title><link rel="stylesheet" type="text/css" href="estilo.css"/></head>
<body>
${body}
</body>
</html>`;
}

async function buildEpub({ titulo, autor, capitulos, idioma = 'pt-BR' }) {
  const zip = new JSZip();
  const uid = 'urn:uuid:' + crypto.randomUUID();
  const modified = new Date().toISOString().replace(/\.\d+Z$/, 'Z');

  zip.file('mimetype', 'application/epub+zip', { compression: 'STORE' });
  zip.file('META-INF/container.xml', `<?xml version="1.0" encoding="UTF-8"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
  <rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles>
</container>`);
  zip.file('OEBPS/estilo.css', CSS);

  const files = [];
  zip.file('OEBPS/titulo.xhtml', xhtml(titulo,
    `<section class="titulo" epub:type="titlepage"><h1>${esc(titulo)}</h1>${autor ? `<p>${esc(autor)}</p>` : ''}</section>`, idioma));
  files.push({ id: 'titulo', href: 'titulo.xhtml', title: titulo, toc: false });

  capitulos.forEach((c, i) => {
    const id = 'cap' + String(i + 1).padStart(3, '0');
    zip.file(`OEBPS/${id}.xhtml`, xhtml(c.titulo, c.corpo, idioma));
    files.push({ id, href: id + '.xhtml', title: c.titulo, toc: true, nivel: c.nivel || 1 });
  });

  // Sumário (nav) com suporte a partes > capítulos.
  let nav = '<ol>';
  let openPart = false;
  for (const f of files.filter((x) => x.toc)) {
    if (f.nivel === 0) {
      if (openPart) nav += '</ol></li>';
      nav += `<li><a href="${f.href}">${esc(f.title)}</a><ol>`;
      openPart = true;
    } else {
      nav += `<li><a href="${f.href}">${esc(f.title)}</a></li>`;
    }
  }
  if (openPart) nav += '</ol></li>';
  nav += '</ol>';
  nav = nav.replace(/<ol><\/ol>/g, '');
  zip.file('OEBPS/nav.xhtml', xhtml('Sumário', `<nav epub:type="toc" id="toc"><h1>Sumário</h1>${nav}</nav>`, idioma));

  const ncxPoints = files.filter((x) => x.toc).map((f, i) =>
    `<navPoint id="np${i + 1}" playOrder="${i + 1}"><navLabel><text>${esc(f.title)}</text></navLabel><content src="${f.href}"/></navPoint>`).join('\n');
  zip.file('OEBPS/toc.ncx', `<?xml version="1.0" encoding="UTF-8"?>
<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1">
<head><meta name="dtb:uid" content="${uid}"/></head>
<docTitle><text>${esc(titulo)}</text></docTitle>
<navMap>${ncxPoints}</navMap>
</ncx>`);

  const manifest = [
    '<item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>',
    '<item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>',
    '<item id="css" href="estilo.css" media-type="text/css"/>',
    ...files.map((f) => `<item id="${f.id}" href="${f.href}" media-type="application/xhtml+xml"/>`),
  ].join('\n    ');
  const spine = files.map((f) => `<itemref idref="${f.id}"/>`).join('\n    ');

  zip.file('OEBPS/content.opf', `<?xml version="1.0" encoding="UTF-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="bookid" xml:lang="${idioma}">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
    <dc:identifier id="bookid">${uid}</dc:identifier>
    <dc:title>${esc(titulo)}</dc:title>
    <dc:creator>${esc(autor || '')}</dc:creator>
    <dc:language>${idioma}</dc:language>
    <meta property="dcterms:modified">${modified}</meta>
  </metadata>
  <manifest>
    ${manifest}
  </manifest>
  <spine toc="ncx">
    ${spine}
  </spine>
</package>`);

  return zip.generateAsync({ type: 'nodebuffer', mimeType: 'application/epub+zip', compression: 'DEFLATE' });
}

module.exports = { buildEpub };
