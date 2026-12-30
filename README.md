# Telão

Transmite **uma janela** (Stremio, VLC, Opera...) com **o som só daquele programa**
para os amigos, pelo VDO.Ninja. O som do Discord e do resto do PC fica de fora.
Quem assiste só abre um link no navegador.

## Usar

1. Dê dois cliques em `Telao.cmd`. Na primeira vez ele demora um pouco preparando tudo.
2. Abra o filme no programa de sempre.
3. No Telão, clique em **Atualizar lista**, escolha a janela do filme e clique em **Transmitir**.
   - Janela minimizada aparece como "Minimizada: clique para abrir". Um clique restaura e já escolhe.
   - **Tela cheia** (primeira da lista) manda a tela toda com o som do PC inteiro, **menos o Discord**.
4. Clique em **Copiar link** e mande para os amigos.
5. Para encerrar, clique em **Parar** (ou feche a janela "transmitindo").

Sala, senha e qualidade ficam salvas, então o link dos amigos é sempre o mesmo.
A senha é opcional: se usar, ela já vai dentro do link. Ao transmitir, o link já vai para a área de transferência.

**Atalho direto:** `Telao.exe --tela-cheia` abre e já transmite a tela cheia com as últimas
configurações; com o Telão já transmitindo, o mesmo comando para. Só abre um Telão por vez:
abrir de novo traz a janela para a frente.

**Tecla do Ulanzi:** plugin `Pessoal/ulanzi-claude/com.ulanzi.telao.ulanziPlugin` (ação "Transmitir tela
cheia"). Ela chama `abrir-telao.vbs` e fica com a bolinha vermelha enquanto transmite: o Telão grava o
PID dele em `%TEMP%\telao-ao-vivo.txt` ao começar e apaga ao parar.

## Jogar de longe (modo Jogo)

No modo **Jogo**, o link abre a nossa página (`docs/index.html`, no GitHub Pages) com o mesmo vídeo e o botão
**Quero jogar**. O pedido aparece no Telão e só depois de **Liberar controle** o PC ganha um controle de Xbox
virtual para aquela pessoa (até 4 ao mesmo tempo). Tirar: botão na lista ou **Ctrl+Shift+F12**, que corta todos.

- Quem transmite precisa do driver [ViGEmBus](https://github.com/nefarius/ViGEmBus/releases/latest) (instala uma vez).
- Quem joga usa Chrome ou Edge no PC, com a página em primeiro plano. Se a Steam dele mexer no mouse com o controle,
  feche a Steam ou desligue o "layout da área de trabalho".
- Só controle, por enquanto. Teclado e mouse ficam para depois.
- Evite jogos com anti-cheat: alguns não aceitam controle virtual.

Caminho: página → canal de dados do VDO.Ninja (direto entre os PCs) → `preload-vdo.js` → `jogadores.js` (permissões)
→ `telao-audio --controles` (ViGEm). Sem notícia por 0,7 s o controle solta tudo; por 6 s, some. Quem já foi liberado
e caiu volta sozinho até o fim da transmissão.

Testes: `node app/jogadores.teste.mjs` (permissões) e `audio/teste-controles.ps1` (controle virtual lido pelo XInput).
`TELAO_PAGINA=http://127.0.0.1:porta/` troca a página por uma local.

## Dicas

- A janela "transmitindo" pode ficar minimizada, mas **não feche**.
- Se o filme estiver no navegador, o som que vai é o do navegador inteiro.
  Deixe só a aba do filme tocando som.
- Modos: **Filme** (captura até 120 fps, regulador de cadência, 0,25 s de folga em quem assiste, até 8 Mbps),
  **Jogo** (60 fps, sem folga, até 12 Mbps) e **Leve** (30 fps, até 8 Mbps). O WebRTC desce sozinho se não der.
  Modos, regulador e "destravar" vieram do amigo em 13/11: ver `NOTAS-AMIGO-2026-11-13.md` (medições e pontos em aberto).
- Para sair em 1920x1080, deixe o player em **tela cheia**. Janela menor sai no tamanho dela
  (ampliar só gastaria internet sem ganhar nitidez).
- Em 60 fps, num monitor de 144 Hz, o teste deu 48 fps (provavelmente 144 ÷ 3). Para filme (24 fps)
  isso é ótimo: cada quadro sai exatamente duas vezes. 30 fps entregou 30.
- Na tela "Transmitindo", cada amigo aparece com kbps, resolução, fps, codec, tipo de conexão
  e o que está segurando a qualidade (internet ou processador). Se ficar ruim, comece por aí.
- Apps da Loja (Reprodutor de Mídia, Filmes e TV) funcionam: o Telão acha o player dentro da moldura da janela.
- Se o vídeo ficar preto: alguns serviços de streaming bloqueiam captura (DRM).

## Instalar neste PC (no SSD)

Depois do `empacotar.ps1`, rode `powershell -ExecutionPolicy Bypass -File instalar.ps1`:
copia para `C:\Telao` e cria o atalho "Telao" na Área de Trabalho e no Menu Iniciar.
Rodar de novo atualiza (feche o Telão antes). O D: é HD mecânico: abrir de lá leva ~10 s a frio.

## Mandar para outra pessoa

`powershell -ExecutionPolicy Bypass -File empacotar.ps1` gera `dist\Telao.zip` (~180 MB):
`Telao.exe`, o programa de áudio com o .NET embutido e o `LEIA-ME.txt`. Quem recebe só
descompacta e abre o `Telao.exe` (Windows 10 2004+ ou 11). Sem assinatura digital, o
Windows avisa na primeira vez ("Mais informações" > "Executar assim mesmo").

## Como funciona

- `audio/`: programa .NET que captura o som de um processo (e dos filhos dele)
  pelo loopback por processo do Windows 10 2004+ e escreve PCM 48 kHz estéreo no stdout.
  `node audio/teste.mjs` prova o isolamento: toca 440 Hz e 880 Hz em dois processos
  e confere que cada captura só tem o próprio tom, e que `--tudo-menos` tira só o excluído.
  Na tela cheia, o excluído é o processo principal do Discord (pai de todos, inclusive o das vozes).
- `app/`: Electron. Lista as janelas, abre o VDO.Ninja já compartilhando a janela
  escolhida e troca o áudio da captura pelo som vindo do `telao-audio.exe`.

Testado em 07/11/2026 neste PC: quem assiste recebeu o tom da janela escolhida
nos dois canais e o som de outro processo ficou no ruído de fundo (80 dB abaixo).
Desde então, usado com amigos em outras redes (assistindo e transmitindo).
