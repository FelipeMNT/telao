# Telão

Transmite **uma janela** (Stremio, VLC, Opera...) com **o som só daquele programa**
para os amigos, pelo VDO.Ninja. O som do Discord e do resto do PC fica de fora.
Quem assiste só abre um link no navegador.

## Usar

1. Dê dois cliques em `Telao.cmd`. Na primeira vez ele demora um pouco preparando tudo.
2. Abra o filme no programa de sempre.
3. No Telão, clique em **Atualizar lista**, escolha a janela do filme e clique em **Transmitir**.
4. Clique em **Copiar link** e mande para os amigos.
5. Para encerrar, clique em **Parar** (ou feche a janela "transmitindo").

O nome da sala fica salvo, então o link dos amigos é sempre o mesmo.
A senha é opcional: se usar, ela já vai dentro do link.

## Dicas

- A janela "transmitindo" pode ficar minimizada, mas **não feche**.
- Se o filme estiver no navegador, o som que vai é o do navegador inteiro.
  Deixe só a aba do filme tocando som.
- Upload: conte uns 6 Mbps por amigo.
- Se o vídeo ficar preto: alguns serviços de streaming bloqueiam captura (DRM).

## Como funciona

- `audio/`: programa .NET que captura o som de um processo (e dos filhos dele)
  pelo loopback por processo do Windows 10 2004+ e escreve PCM 48 kHz estéreo no stdout.
  `node audio/teste.mjs` prova o isolamento: toca 440 Hz e 880 Hz em dois processos
  e confere que cada captura só tem o próprio tom.
- `app/`: Electron. Lista as janelas, abre o VDO.Ninja já compartilhando a janela
  escolhida e troca o áudio da captura pelo som vindo do `telao-audio.exe`.

Testado em 07/11/2026 neste PC: quem assiste recebeu o tom da janela escolhida
nos dois canais e o som de outro processo ficou no ruído de fundo (80 dB abaixo).
Ainda falta o teste com um amigo em outra rede.
