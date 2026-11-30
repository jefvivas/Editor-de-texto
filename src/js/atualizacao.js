// Atualização automática: aviso na barra de status e seção "Programa" nas configurações.
import { h } from './util.js';
import { toast, icon } from './ui.js';

let estado = { estado: 'parado' };
let versao = '';
let salvarTudo = async () => {};
let avisouPronta = false;
let secaoAberta = null; // elemento da seção nas configurações, para atualizar ao vivo

export async function initAtualizacao({ salvar }) {
  salvarTudo = salvar;
  versao = await api.versao();
  estado = await api.atualizacao.estado();
  api.atualizacao.onMudou((a) => { estado = a; mostrar(); });
  mostrar();
}

export async function reiniciarEAtualizar() {
  if (estado.estado !== 'pronta') return;
  toast('Salvando o livro e instalando a atualização…', { tempo: 4000 });
  await salvarTudo();
  await api.atualizacao.instalar();
}

function textoEstado() {
  switch (estado.estado) {
    case 'procurando': return 'Procurando atualização…';
    case 'baixando': return `Baixando a versão ${estado.versao || 'nova'}… ${estado.pct || 0}%`;
    case 'pronta': return `A versão ${estado.versao} está pronta para instalar.`;
    case 'em-dia': return 'Você está com a versão mais recente.';
    case 'desativado': return 'A atualização automática só funciona no programa instalado.';
    case 'erro':
      if (estado.motivo === 'privado') return 'Não foi possível procurar: o repositório do programa no GitHub ainda é privado.';
      if (estado.motivo === 'sem-internet') return 'Sem internet agora. O programa tenta de novo mais tarde.';
      return 'Não foi possível procurar atualização agora.';
    default: return 'A procura acontece sozinha ao abrir o programa e a cada 4 horas.';
  }
}

function mostrar() {
  const btn = document.getElementById('st-atualizacao');
  if (btn) {
    const visivel = estado.estado === 'baixando' || estado.estado === 'pronta';
    btn.hidden = !visivel;
    btn.classList.toggle('pronta', estado.estado === 'pronta');
    btn.textContent = estado.estado === 'pronta' ? `Versão ${estado.versao} pronta — reiniciar` : `Baixando atualização ${estado.pct || 0}%`;
    btn.onclick = estado.estado === 'pronta' ? reiniciarEAtualizar : null;
  }
  if (estado.estado === 'pronta' && !avisouPronta) {
    avisouPronta = true;
    toast(`Versão ${estado.versao} baixada. Ela será instalada quando você fechar o programa.`, { acao: 'Reiniciar agora', onAcao: reiniciarEAtualizar, tempo: 12000 });
  }
  if (secaoAberta && document.body.contains(secaoAberta)) desenharSecao(secaoAberta);
}

function desenharSecao(el) {
  el.replaceChildren(
    h('h3', 'Programa'),
    h('div.atu-linha',
      h('span', 'Escrivaninha ', h('b', `versão ${versao}`)),
      h('span.grow'),
      estado.estado === 'pronta'
        ? h('button.btn.small.primary', { onclick: reiniciarEAtualizar }, `Reiniciar e instalar a ${estado.versao}`)
        : h('button.btn.small', {
          disabled: estado.estado === 'procurando' || estado.estado === 'baixando',
          onclick: async () => { estado = await api.atualizacao.verificar(); mostrar(); },
        }, icon('download', 14), 'Procurar atualizações')),
    h('p.small.muted', textoEstado()),
  );
}

/** Seção "Programa" para a janela de configurações. */
export function secaoPrograma() {
  const el = h('section#sec-programa');
  secaoAberta = el;
  desenharSecao(el);
  return el;
}
