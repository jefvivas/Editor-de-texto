// Modo foco imersivo (estilo FocusWriter): tela cheia, só o texto sobre um fundo,
// barras que aparecem quando o mouse chega na borda de cima ou de baixo.
import { h } from './util.js';
import { icon, popover, closePopover, modal } from './ui.js';

const PADRAO = { fundo: 'neblina', proprio: '', papel: 0.9, desfoque: 6, escurecer: 0.15, telaCheia: true, centralizar: true };
let cfg = { ...PADRAO };
let fundos = []; // [{ id, nome, arquivo, autor, licenca, fonte, titulo }]
let entrouEmTelaCheia = false;
let relogio = null;
let acoes = {};

export async function initFoco(a) {
  acoes = a;
  const prefs = await api.prefs.get();
  cfg = { ...PADRAO, ...(prefs.foco || {}) };
  try { fundos = await (await fetch('fundos/creditos.json')).json(); } catch { fundos = []; }

  document.getElementById('foco-sair').addEventListener('click', () => acoes.sair());
  document.getElementById('foco-fundo').addEventListener('click', (e) => abrirEscolha(e.currentTarget));
  document.getElementById('foco-ouvir').addEventListener('click', () => acoes.ouvir());
  document.getElementById('foco-min').addEventListener('click', () => api.win.minimizar());
  document.getElementById('foco-fechar').addEventListener('click', () => api.win.fechar());

  // o cursor do mouse some enquanto você digita e volta quando mexe o mouse
  document.addEventListener('keydown', (e) => {
    if (document.body.classList.contains('focus') && !e.ctrlKey && !e.altKey && e.key.length === 1) document.body.classList.add('digitando');
  });
  document.addEventListener('mousemove', () => document.body.classList.remove('digitando'));
}

function salvar() { api.prefs.set({ foco: cfg }); }

/** Aplica fundo, papel e desfoque nas variáveis de CSS. */
export async function aplicarFundo() {
  const bg = document.getElementById('foco-bg');
  const st = document.body.style;
  let url = '';
  if (cfg.fundo === 'proprio' && cfg.proprio) url = await api.fundo.ler(cfg.proprio) || '';
  else if (cfg.fundo && cfg.fundo !== 'nenhum') url = `fundos/${cfg.fundo}.jpg`;
  bg.style.backgroundImage = url ? `url("${url}")` : 'none';
  bg.classList.toggle('sem-imagem', !url);
  st.setProperty('--papel-op', String(cfg.papel));
  st.setProperty('--papel-blur', `${cfg.desfoque}px`);
  st.setProperty('--fundo-escuro', String(cfg.escurecer));
}

export async function entrar() {
  await aplicarFundo();
  document.getElementById('foco-topo').hidden = false;
  document.getElementById('foco-base').hidden = false;
  if (cfg.telaCheia) {
    const { telaCheia } = await api.win.estado();
    if (!telaCheia) { await api.win.fullscreen(true); entrouEmTelaCheia = true; }
  }
  tic();
  relogio = setInterval(tic, 15000);
}

export async function sair() {
  document.getElementById('foco-topo').hidden = true;
  document.getElementById('foco-base').hidden = true;
  document.body.classList.remove('digitando');
  clearInterval(relogio);
  closePopover();
  if (entrouEmTelaCheia) { await api.win.fullscreen(false); entrouEmTelaCheia = false; }
}

function tic() {
  const el = document.getElementById('foco-relogio');
  if (el) el.textContent = new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
}

// ---------- escolher o fundo ----------
function abrirEscolha(anchor) {
  const topo = document.getElementById('foco-topo');
  topo.classList.add('fixa'); // a barra não some enquanto a janela de escolha está aberta
  const box = h('div.fundo-pick');
  const draw = () => {
    const item = (id, nome, estilo, extra) => h('button.fundo-item', {
      class: 'fundo-item' + (cfg.fundo === id ? ' on' : ''),
      title: nome,
      onclick: async () => {
        if (id === 'proprio') {
          const arq = await api.fundo.escolher();
          if (!arq) return;
          cfg.proprio = arq;
        }
        cfg.fundo = id;
        salvar();
        await aplicarFundo();
        draw();
      },
    }, h('span.fundo-thumb', { style: estilo }, extra), h('span.fundo-nome', nome));
    const slider = (rotulo, chave, min, max, passo, fmt) => h('label.fundo-slider', h('span', rotulo),
      h('input', {
        type: 'range', min, max, step: passo, value: cfg[chave],
        oninput: (e) => { cfg[chave] = Number(e.target.value); e.target.nextSibling.textContent = fmt(cfg[chave]); aplicarFundo(); },
        onchange: salvar,
      }), h('small', fmt(cfg[chave])));
    box.replaceChildren(
      h('div.mm-title', 'Fundo do modo foco'),
      h('div.fundo-grid',
        item('nenhum', 'Só a cor do tema', { background: 'var(--paper)' }),
        ...fundos.map((f) => item(f.id, f.nome, { backgroundImage: `url("fundos/mini/${f.id}.jpg")` })),
        item('proprio', cfg.proprio ? 'Sua imagem' : 'Escolher imagem…', cfg.proprio ? { background: 'var(--hover)' } : { background: 'var(--hover)' }, icon('image', 22)),
      ),
      slider('Papel', 'papel', 0, 1, 0.05, (v) => `${Math.round(v * 100)}%`),
      slider('Desfoque do fundo atrás do papel', 'desfoque', 0, 20, 1, (v) => `${v}px`),
      slider('Escurecer o fundo', 'escurecer', 0, 0.7, 0.05, (v) => `${Math.round(v * 100)}%`),
      h('label.check', h('input', { type: 'checkbox', checked: cfg.centralizar, onchange: (e) => { cfg.centralizar = e.target.checked; salvar(); } }), 'Manter a linha em que escrevo no meio da tela'),
      h('label.check', h('input', { type: 'checkbox', checked: cfg.telaCheia, onchange: (e) => { cfg.telaCheia = e.target.checked; salvar(); } }), 'Entrar em tela cheia (cobre a barra do Windows)'),
      h('button.link.small', { onclick: () => { closePopover(); creditos(); } }, 'Créditos das imagens'),
    );
  };
  draw();
  popover(anchor, box, { onClose: () => topo.classList.remove('fixa') });
}

function creditos() {
  modal({
    titulo: 'Créditos das imagens de fundo',
    largura: 640,
    corpo: h('div',
      h('p.small.muted', 'Fotos do Wikimedia Commons, escolhidas entre as “imagens destacadas”. Podem ser usadas livremente com os créditos abaixo.'),
      h('div.list', fundos.map((f) => h('div.list-row',
        h('span.fundo-mini', { style: { backgroundImage: `url("fundos/mini/${f.id}.jpg")` } }),
        h('span.grow', h('b', f.nome), h('br'), h('small.muted', `${f.autor} · ${f.licenca}`)),
        h('button.link.small', { onclick: () => window.open(f.fonte) }, 'Ver original'),
      ))),
    ),
    botoes: [{ texto: 'Fechar', primario: true, valor: true }],
  });
}

export function configFoco() { return cfg; }
