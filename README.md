# Escrivaninha

Programa de desktop para escrever e organizar um livro.

## Instalar

Rode `dist\Escrivaninha Setup 1.0.0.exe`. Como o instalador não tem assinatura digital, o Windows pode mostrar "O Windows protegeu o computador". Clique em **Mais informações → Executar assim mesmo**.

Para gerar o instalador de novo depois de mudar o código: `npm run dist`.
Para abrir sem instalar (modo de desenvolvimento): `npm start`.

## Onde fica o livro

Cada livro é uma pasta comum, que você escolhe ao criar:

```
Meu Livro/
  livro.json            estrutura (partes, capítulos, cenas, notas), metas, macros, configurações
  textos/<id>.html      o texto de cada cena, capítulo ou nota (abre em qualquer navegador)
  fichas.json           personagens, lugares e objetos
  linha-do-tempo.json   eventos da história
  versoes/<id>/         histórico de versões de cada texto
  imagens/              fotos das fichas
```

Nada fica preso ao programa: a pasta inteira pode ser copiada, guardada no Google Drive/OneDrive/Dropbox ou aberta em outro computador.

## Segurança do texto

- Salva sozinho menos de 1 segundo depois que você para de digitar (e pelo menos a cada 5 segundos, se você digitar sem parar), e de novo ao fechar.
- Guarda uma versão de cada texto a cada 15 minutos de trabalho (dá para ver, comparar e restaurar em 🕘 Histórico).
- **Backup automático** (ligado desde o início): o programa copia o livro inteiro para `Documentos\Escrivaninha - Backups` ao abrir, a cada 30 minutos e ao fechar, e guarda os últimos 20 backups. Em Configurações → Segurança do texto dá para escolher outra pasta (de preferência dentro do Google Drive ou OneDrive, para ficar também na nuvem) ou desligar.

## Atalhos

| Atalho | O que faz |
|---|---|
| Ctrl+N / Ctrl+Shift+N | Nova cena / novo capítulo |
| Ctrl+P | Ir para qualquer texto ou ficha |
| Ctrl+F / Ctrl+H | Procurar / substituir |
| Ctrl+1, 2, 3 / Ctrl+0 | Título 1, 2, 3 / texto normal |
| F1 | Travessão (— no começo da fala, " — " no meio da frase) |
| Ctrl+Shift+Enter | Quebra de cena |
| Ctrl+Alt+M | Comentar trecho |
| Ctrl+Alt+1…9 | Rodar macro |
| Ctrl+Shift+F / F11 | Modo foco / tela cheia |
| Ctrl+Shift+L | Ouvir / pausar a leitura em voz alta |
| Ctrl+S / Ctrl+Shift+S | Salvar agora / salvar versão com nome |
| Alt+1…6 | Escrever, Quadro, Mapa, Fichas, Linha do tempo, Metas |
| Ctrl+clique num nome | Abre a ficha do personagem |
| Botão direito numa palavra | Corretor ortográfico e "Criar ficha para…" |
| Clique num nome sublinhado em vermelho | Corrigir nome escrito diferente da ficha |

## Revisão do livro

O botão **Revisão** (na barra acima do texto) mostra as palavras e as expressões que você mais usa e os nomes escritos diferente das fichas (ex.: "Tomaz" quando o personagem é "Tomás"). Em **Metas** aparecem as páginas aproximadas do livro impresso e o tempo de leitura (230 palavras por minuto); o formato da página escolhe-se lá também.

## Para quem for mexer no código

- `main.js`: janela, acesso aos arquivos, backup e exportação (Word com `docx`, ePub com `jszip`, PDF pelo próprio Chromium).
- `src/js/`: interface (sem framework). `store.js` guarda o estado e grava os arquivos; `editor.js` é o editor; os outros arquivos têm o nome de cada tela.
- Teste automático: defina `ESCRIVANINHA_SMOKE=<pasta vazia>` e rode o programa. Ele cria um livro de exemplo, usa as funções principais, salva prints das telas e as exportações nessa pasta, e escreve OK/FALHOU no terminal.

## Mapa, subtramas e diálogos

- **Mapa** (aba no topo): tabela de capítulos ou cenas × personagens, lugares, objetos ou subtramas. Marca quem aparece onde (bolinha maior = mais vezes), quem é o ponto de vista (bolinha com anel) e avisa ausências longas, como "Tomás some por 8 capítulos" ou "a subtrama Romance para no capítulo 5 e não volta". O limite do aviso é escolhido no topo.
- **Subtramas**: etiquetas coloridas nas cenas (botão "Subtrama" no cabeçalho da cena ou o ícone de etiqueta nos cartões do Quadro). O Quadro filtra por subtrama.
- **Diálogos** (botão na barra acima do texto): destaca as falas e marca em laranja diálogo com hífen, ponto ou vírgula antes do narrador ("— Olá. — disse ela"), aspas sem par e estilo misturado (travessão × aspas, com × sem espaço). Clique no aviso para corrigir. Em **Revisão → Diálogos** está a porcentagem de diálogo de cada capítulo e a lista de avisos do livro todo.

## Quem está na cena e leitura em voz alta

- **Na cena** (cabeçalho de cada cena): marque os personagens presentes, inclusive os que não são chamados pelo nome ("ela", "o irmão"). Quem aparece no texto vem indicado, com um botão para marcar todos de uma vez. O Mapa, a ficha ("Aparece em") e os cartões do Quadro contam essa presença.
- **Ouvir** (barra acima do texto, ou Ctrl+Shift+L): lê o texto a partir do cursor, frase por frase, destacando a frase atual. Clique numa frase para pular para ela. Dá para escolher a voz e a velocidade e continuar sozinho para o próximo texto do manuscrito. As vozes são as do Windows; para instalar mais, vá em Configurações do Windows → Hora e idioma → Fala → Adicionar vozes.
- **Máquina de escrever** agora fica em Configurações → Página de escrita.

## Importar, glossário, lugar e momento, revisão por capítulo, quem fala, prévia

- **Importar do Word**: barra lateral → "+" do Manuscrito → *Importar do Word…* (ou, na tela inicial, *Criar a partir do Word…*). Aceita .docx, .txt e .md. Mostra uma prévia e deixa escolher como separar os capítulos: pelos estilos de título do Word, pelas linhas "Capítulo…", pelas quebras de página ou sem separar. As quebras "* * *" viram cenas; itálico e negrito são mantidos; o que vem antes do primeiro capítulo vai para Notas. Imagens, notas de rodapé e tabelas não entram.
- **Glossário** (Fichas → Glossário): palavras inventadas do seu mundo. Ficam sublinhadas no texto, e as escritas diferente ("aeterita" no lugar de "aetherita") ficam em vermelho, como os nomes.
- **Lugar e momento**: no cabeçalho da cena, escolha o lugar (ficha de lugar) e o momento (evento da linha do tempo). Aparecem nos cartões do Quadro, que filtra por lugar, e o Mapa de lugares conta a cena.
- **Lista de revisão**: no cabeçalho da cena, "Revisão 0/5" marca os passos do capítulo. Em Metas há a tabela de todos os capítulos. Os itens são editáveis.
- **Quem fala**: Revisão → Quem fala. Palavras e falas de cada personagem, deduzidas pelo comentário do narrador, pelo nome perto da fala e pela alternância numa conversa a dois.
- **Ver como impresso**: ícone de livro no topo, ou Metas → *Ver como impresso*. Abre o livro paginado no formato escolhido em Metas. Os capítulos começam numa página nova, mas não necessariamente na da direita.

## Formatação de livro (igual à macro FormatarLivroYA)

O **Livro (Word)**, o **PDF** e o **Ver como impresso** usam a mesma formatação da macro do Word: página 14,8 × 21 cm com margens espelhadas (2,2 cm na lombada, 1,8 cm fora, 2 cm em cima e embaixo), Garamond 12, entrelinha 1,2, justificado com hifenização, recuo de 0,6 cm e número de página centralizado no rodapé. Cada capítulo abre página nova com a linha "———" em cinza, o título em negrito 20 e, se houver, a linha de dia e hora ("Sexta-feira, 9h15") centralizada em itálico; o primeiro parágrafo fica sem recuo. A linha acima do capítulo pode ser trocada ou apagada na janela Exportar. Os valores ficam em `ESTILO_LIVRO` (`src/js/export.js`).

## Voz natural (offline)

No tocador do **Ouvir**, escolha *Baixar voz natural…* (ou o botão ✨ Voz natural). O programa baixa uma vez o Piper (programa de voz neural de código aberto, 22 MB) e a voz escolhida (63 MB): Faber, Cadu ou Jeff, todas masculinas, em português do Brasil e de domínio público. Depois disso a leitura funciona **sem internet**. Os arquivos ficam em `%APPDATA%\Escrivaninha\voz-natural` e podem ser apagados pela mesma janela. As vozes do Windows continuam disponíveis no mesmo menu.

## Modo foco imersivo e exportar capítulos

- **Foco** (barra acima do texto, ou Ctrl+Shift+F): tela cheia cobrindo tudo, até a barra do Windows; só o texto sobre um fundo. Leve o mouse até a **borda de cima** para ver Sair do foco, Fundo, Ouvir, o relógio, minimizar e fechar; até a **borda de baixo** para ver a meta do dia e as palavras. O cursor do mouse some enquanto você digita. Esc sai.
- **Fundo**: 12 fotos (Wikimedia Commons, créditos dentro do programa) ou uma imagem sua, com ajuste da transparência do papel, do desfoque e de quanto escurecer o fundo. A tela cheia pode ser desligada ali.
- **Exportar → O que exportar → Escolher capítulos**: marque só os capítulos que quer. O capítulo aberto já vem marcado e o nome do arquivo indica o que foi exportado.

## Atualização automática

O programa procura uma versão nova no GitHub Releases ao abrir e a cada 4 horas, baixa em segundo plano e mostra "Versão X pronta — reiniciar" na barra de baixo. Se você não reiniciar, ela é instalada quando o programa for fechado. O livro é salvo antes. Em Configurações → Programa aparecem a versão e o botão *Procurar atualizações*.

- Enquanto o repositório do GitHub for **privado**, a procura falha sem atrapalhar nada. Quando ele ficar público, passa a funcionar sozinha, sem reinstalar.
- A versão 1.0.0 não tem atualização automática: instale a versão mais nova (`dist/Escrivaninha-Setup-<versão>.exe`) uma vez; depois disso as próximas chegam sozinhas.
- Para publicar uma versão nova: aumente `version` no `package.json`, faça o commit e rode `npm run publicar`.
