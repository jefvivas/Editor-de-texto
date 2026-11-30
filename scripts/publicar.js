// Publica uma versão nova no GitHub Releases (a atualização automática busca lá).
// Uso: aumente "version" no package.json, faça o commit e rode: npm run publicar
// Usa o acesso ao GitHub já salvo no Git deste computador; a senha não é mostrada.
const { execSync, spawnSync } = require('child_process');
const { version } = require('../package.json');

const sh = (cmd) => execSync(cmd, { encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] }).trim();
const tag = `v${version}`;

if (sh('git status --porcelain')) { console.error('Há mudanças sem commit. Faça o commit antes de publicar.'); process.exit(1); }
const tags = sh('git tag --list').split('\n');
if (!tags.includes(tag)) { sh(`git tag -a ${tag} -m "Escrivaninha ${version}"`); console.log(`tag ${tag} criada`); }
console.log(sh('git push origin HEAD') || 'código enviado');
try { sh(`git push origin ${tag}`); console.log(`tag ${tag} enviada`); } catch { console.log(`tag ${tag} já estava no GitHub`); }

const cred = execSync('git credential fill', { input: 'protocol=https\nhost=github.com\n\n', encoding: 'utf8', env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } });
const token = (cred.match(/^password=(.*)$/m) || [])[1];
if (!token) { console.error('Não encontrei o acesso ao GitHub salvo no Git.'); process.exit(1); }

// Cria a release antes do envio: se o electron-builder criar sozinho, os dois envios
// em paralelo (instalador e blockmap) podem criar duas releases com a mesma tag.
(async () => {
  const api = 'https://api.github.com/repos/jefvivas/Editor-de-texto/releases';
  const headers = { Authorization: `token ${token}`, 'User-Agent': 'escrivaninha-publicar', Accept: 'application/vnd.github+json' };
  const existe = await fetch(`${api}/tags/${tag}`, { headers });
  if (existe.status === 404) {
    const r = await fetch(api, { method: 'POST', headers, body: JSON.stringify({ tag_name: tag, name: version, draft: false, prerelease: false }) });
    console.log(r.ok ? `release ${tag} criada` : `não consegui criar a release (${r.status})`);
  } else console.log(`release ${tag} já existe`);
  publicar();
})();

function publicar() {
const env = { ...process.env, GH_TOKEN: token };
delete env.ELECTRON_RUN_AS_NODE;
const r = spawnSync('npx', ['electron-builder', '--win', 'nsis', '--publish', 'always'], { env, stdio: 'inherit', shell: true });
process.exit(r.status ?? 1);
}
