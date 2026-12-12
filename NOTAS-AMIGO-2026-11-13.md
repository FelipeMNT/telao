# Telão: alterações de 13/11/2026 (fluidez de filmes e travadas em jogos)

Resumo para quem mantém o código-fonte do Telão. As mudanças foram feitas direto no
`resources/app.asar` da build empacotada (Electron 45.2.3), sem acesso ao repositório
original. Elas precisam ser levadas para o código-fonte, senão a próxima build as perde.

## Arquivos nesta pasta

- `novo/` — `main.js`, `preload-vdo.js` e `escolher.html` como estão instalados hoje.
- `original/` — os mesmos três arquivos da build recebida (antes das mudanças).
- Na build: `resources/app.asar` é a versão nova; `resources/app.asar.original` é o backup.

Um `diff -u original/ novo/` mostra tudo. `preload-escolher.js`, `package.json` e
`telao-audio.exe` não foram alterados.

## Máquina onde foi medido

Windows 11, RTX 3070, Ryzen 7 5700X, monitor 1920x1080 a 164 Hz. Fontes: Stremio e VLC.

## Problema 1: filme sem fluidez (resolvido e medido)

Sintoma: sem atraso, mas o filme "não rodava os quadros de maneira fluida".

Como foi medido: um espectador de teste no mesmo PC abriu o link de assistir e leu os
quadros recebidos com `MediaStreamTrackProcessor`, comparando o `rtpTimestamp` de quadros
consecutivos. Para um filme de 24 quadros por segundo o intervalo ideal é 41,7 ms.

| Etapa | Intervalos entre quadros recebidos |
|---|---|
| Build original (captura a ~30 fps) | só 31 e 62 ms |
| Teto de 120 fps + Windows sem economia de energia | 30 a 60 ms |
| Com o regulador de cadência | 41 a 43 ms (desvio 0,5 ms) |

Causas encontradas e o que foi feito, em ordem:

1. **Captura a 30 fps amostrando um filme de 24.** O seletor tinha 30 fps como padrão.
   Criados três modos em `main.js` (`MODOS`): `filme` (teto de captura 120, 8000 kbps,
   `&buffer=250&sync=0` no link de assistir, regulador ligado), `jogo` (60 fps,
   12000 kbps, sem buffer) e `leve` (30 fps, 8000 kbps). O seletor em `escolher.html`
   envia `modo` em vez de `fps`.
   A captura do Chromium só entrega quadro quando a janela muda, então pedir teto de 120
   não aumenta os quadros enviados (continuam ~24); só reduz o erro do instante de cada um.

2. **O fps pedido não valia.** `preload-vdo.js` agora envolve
   `MediaStreamTrack.prototype.applyConstraints` para forçar o `frameRate` escolhido em
   trilhas de vídeo, e o link de envio ganhou `&contenthint=motion`. A hipótese era que o
   VDO.Ninja reaplica restrições e derruba o fps. **Isso não foi isolado**: as medições
   que motivaram a mudança foram feitas com o app em estado inválido (ver "Armadilha").
   O que se sabe é que, com essas mudanças, o status mostra "teto 120, motion".

3. **Windows 11 limitando processos com janela escondida.** Com o Telão atrás do filme,
   o relógio da captura caía em passos de 15,6 ms. `main.js` ganhou `destravar(pids)`,
   que roda um PowerShell (`-EncodedCommand`, com `Add-Type`) chamando
   `SetProcessInformation(ProcessPowerThrottling)` com `ControlMask = 0x5` e
   `StateMask = 0` para todos os processos do app e para o `telao-audio.exe`.
   Efeito medido ao aplicar ao vivo: intervalos passaram de 31/47/62 ms para 37/55 ms.
   É chamado dentro de `priorizar()`, no início da transmissão e de novo após 3, 10 e 30 s
   (os processos de captura e codificação nascem depois).

4. **Regulador de cadência** (`regular()` em `preload-vdo.js`, só no modo Filme).
   A trilha capturada passa por `MediaStreamTrackProcessor` → lógica → 
   `MediaStreamTrackGenerator`, e é essa trilha gerada que vai para o VDO.Ninja.
   - Trava quando os últimos 24 intervalos têm média entre 38 e 46 ms e nenhum foge de
     `média-16 .. média+22`.
   - Travado: mantém um instante ideal por quadro (PLL simples: fase +5% do erro,
     período +0,2% do erro) e emite cada quadro em `ideal + 30 ms`.
   - Solta (passa direto, sem atraso) se o erro de um quadro passar de 30 ms.
   - **Detalhe essencial:** `new VideoFrame(quadro, { timestamp })` não adianta. O envio
     usa o instante de captura embutido no quadro original; os intervalos no espectador
     não mudaram. Só funcionou redesenhando o quadro num `OffscreenCanvas` 2D e criando
     o `VideoFrame` a partir do canvas.
   - O `applyConstraints` envolvido devolve `Promise.resolve()` para a trilha gerada.

## Problema 2: travadas em jogos (mudanças aplicadas, NÃO medidas)

Nenhuma transmissão de jogo foi testada. O que foi feito, por raciocínio:

- Switches do Chromium no início de `main.js`: `disable-renderer-backgrounding`,
  `disable-backgrounding-occluded-windows`, `disable-background-timer-throttling`,
  `disable-features=CalculateNativeWinOcclusion`.
- `priorizar()`: `os.setPriority(pid, PRIORITY_ABOVE_NORMAL)` em todos os processos do
  app (`app.getAppMetrics()`) e no processo de áudio.
- `destravar()` (item 3 acima) também vale para o modo Jogo.
- O regulador de cadência fica fora do modo Jogo de propósito.

Recomendações ao usuário, não verificadas: limitar o fps do jogo para a placa não ficar
em 100% e usar janela sem bordas em vez de tela cheia exclusiva.

## Diagnóstico novo na tela

O status por espectador (`preload-vdo.js` → `escolher.html`) ganhou:
`captura N fps (teto N, contentHint)` e `cadência travada em N qps` / `cadência livre`.
Vêm de `media-source.framesPerSecond`, `track.getSettings().frameRate` e do estado do
regulador.

## Pontos em aberto

- **Uso do codificador subiu no modo Filme:** de 5–8% para 20–26% de "video encode" na
  RTX 3070. Havia dois espectadores nas medições altas, então não está separado quanto é
  do redesenho no canvas.
- **Qualidade de imagem não comparada.** O canvas 2D acrescenta uma conversão de cor
  (YUV → RGB → YUV).
- **Um quadro perdido** (intervalo de 83 ms) apareceu em uma medição de 25 s com o
  monitor em 144 Hz. Origem não identificada.
- **Regulador só trava em 23–26 quadros por segundo.** Conteúdo de 30/60 passa direto.
- **`MediaStreamTrackGenerator` é API antiga do Chromium.** Se sumir numa versão futura
  do Electron, `regular()` devolve a trilha original (sem regulagem) em vez de quebrar.
- **`destravar()` depende de `powershell.exe`** e compila C# a cada chamada (1–2 s).
  Um addon nativo ou o próprio `telao-audio.exe` fariam isso melhor.
- **Medições feitas só no mesmo PC**, sem passar pela internet. O efeito do
  `&buffer=250` para espectadores remotos não foi medido.
- **OBS:** avaliado e descartado por ora. A saída WHIP do OBS para o VDO.Ninja não
  atravessa NAT (segundo a documentação do VDO.Ninja), e a câmera virtual mantém a
  codificação no Chromium.

## Armadilha: nunca trocar o app.asar com o Telão aberto

O Electron guarda em cache o índice do `app.asar` ao abrir. Se o arquivo é substituído
com o app rodando, a próxima janela de transmissão carrega o `preload-vdo.js` com os
deslocamentos antigos e ele vem corrompido: sem som para quem assiste, sem status
("Ninguém conectado ainda." com gente conectada) e captura no padrão do navegador.
Isso aconteceu três vezes nesta sessão e invalidou medições. Fechar o app por completo
antes de trocar o arquivo.
