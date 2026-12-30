// Telao: transmite UMA janela + o som SO daquele programa pelo VDO.Ninja,
// ou a tela inteira com o som do PC menos o Discord.
const { app, BrowserWindow, clipboard, desktopCapturer, globalShortcut, ipcMain, Notification, session, shell } = require('electron');
const { execFile, spawn } = require('node:child_process');
const { promisify } = require('node:util');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { criarJogadores } = require('./jogadores.js');
const executar = promisify(execFile);

// Com um jogo em primeiro plano o Chromium trata o Telão como "em segundo plano" e baixa a
// prioridade dele: a captura e o codificador ficam sem vez e a transmissão engasga. (ideia do amigo, 13/11)
app.commandLine.appendSwitch('disable-renderer-backgrounding');
app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');
app.commandLine.appendSwitch('disable-background-timer-throttling');
app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');

// Prioridade "acima do normal" em todos os processos do Telão (captura, GPU, rede) e no áudio, e fora da
// economia de energia do Windows 11 (com a janela escondida o relógio da captura caía em passos de 15,6 ms).
function priorizar() {
  const pids = app.getAppMetrics().map((p) => p.pid);
  if (captura?.pid) pids.push(captura.pid);
  for (const pid of pids) {
    try { os.setPriority(pid, os.constants.priority.PRIORITY_ABOVE_NORMAL); } catch {}
  }
  execFile(AUDIO_EXE, ['--destravar', ...pids.map(String)], (err) => { if (err) console.log('[destravar]', err.message); });
}

// empacotado (Telao.exe): o programa de áudio vai em resources/; em desenvolvimento, em ../bin-audio
const AUDIO_EXE = app.isPackaged
  ? path.join(process.resourcesPath, 'telao-audio.exe')
  : path.join(__dirname, '..', 'bin-audio', 'telao-audio.exe');
let escolher, transmissao, captura, fontes = [];

// ícone próprio nas janelas e na barra de tarefas (sem isto aparece o átomo do Electron).
// O id de app separa o Telão dos outros apps Electron na barra de tarefas.
const ICONE = path.join(__dirname, 'icone.ico');
app.setAppUserModelId('Telao');

// --tela-cheia (tecla do deck): já começa a transmitir a tela inteira com a última sala/senha/qualidade
const TELA_CHEIA = '--tela-cheia';
ipcMain.on('auto', (e) => { e.returnValue = process.argv.includes(TELA_CHEIA); });

// um Telão só: abrir de novo traz a janela para a frente. Pela tecla (--tela-cheia) liga/desliga:
// transmitindo, para; parado, transmite a tela cheia.
if (!app.requestSingleInstanceLock()) { app.quit(); return; } // return no topo: módulo CommonJS
app.on('second-instance', (_e, argv) => {
  if (!escolher) return;
  if (escolher.isMinimized()) escolher.restore();
  escolher.focus();
  if (!argv.includes(TELA_CHEIA)) return;
  if (transmissao) parar();
  else escolher.webContents.send('tela-cheia');
});

// enquanto transmite, este arquivo guarda o PID do Telão: a tecla do Ulanzi lê para pintar "ao vivo"
const AO_VIVO = path.join(app.getPath('temp'), 'telao-ao-vivo.txt');

app.whenReady().then(() => {
  escolher = new BrowserWindow({
    width: 960, height: 720, title: 'Telão', autoHideMenuBar: true, icon: ICONE,
    webPreferences: { preload: path.join(__dirname, 'preload-escolher.js') },
  });
  // as janelas do Telão não aparecem em captura de tela (WDA_EXCLUDEFROMCAPTURE): na Tela cheia
  // a prévia da transmissão se filmava (espelho infinito), pesava o app e o amigo via o Telão
  escolher.setContentProtection(true);
  escolher.loadFile('escolher.html');
  escolher.on('closed', () => { parar(); app.quit(); });
});

ipcMain.handle('janelas', async () => {
  const nossas = BrowserWindow.getAllWindows().map((w) => w.getMediaSourceId());
  const [capturaveis, { stdout }] = await Promise.all([
    desktopCapturer.getSources({ types: ['screen', 'window'], thumbnailSize: { width: 320, height: 180 } }),
    executar(AUDIO_EXE, ['--minimizadas'], { encoding: 'utf8' }),
  ]);
  fontes = capturaveis.filter((f) => !nossas.includes(f.id));
  const lista = fontes.map((f) => ({
    id: f.id,
    nome: f.id.startsWith('screen:') ? `${f.name} (som do PC sem o Discord)` : f.name,
    imagem: f.thumbnail.toDataURL(),
  }));
  // o Chromium esconde janelas minimizadas (elas não desenham nada): lista à parte e restaura ao clicar
  for (const linha of stdout.split(/\r?\n/).filter(Boolean)) {
    const [hwnd, nome] = linha.split('\t');
    lista.push({ id: `min:${hwnd}`, nome, imagem: null, minimizada: true });
  }
  return lista;
});

ipcMain.handle('restaurar', async (e, id) => {
  if (e.sender !== escolher.webContents || !/^min:\d+$/.test(id)) return;
  await executar(AUDIO_EXE, ['--restaurar', id.slice(4)]).catch(() => {});
  escolher.focus(); // a janela restaurada volta por cima; o Telão continua na frente
  return `window:${id.slice(4)}:0`;
});

// kbps por amigo (teto: o WebRTC desce sozinho se a internet não der). Com 6000 o teste
// com movimento encostava em ~5500, ou seja, o teto é que segurava.
// Modos (do amigo, medidos com um filme de 24 qps: o ideal é um quadro a cada 41,7 ms):
// filme: teto de captura 120. A captura só manda quadro quando a imagem muda (o filme continua ~24 qps),
//        mas olhando 120x por segundo o instante de cada quadro erra até 8 ms, em vez de 17 a 60.
//        Com o regulador de cadência (preload-vdo.js) os quadros saíram a 41-43 ms, em vez de 30-60.
//        folga: 250 ms no player de quem assiste.
// jogo:  60 fps, mais bitrate e sem folga (atraso mínimo). leve: 30 fps para PC ou internet fracos.
const MODOS = {
  filme: { fps: 120, kbps: 8000, folga: 250, cadencia: true },
  jogo: { fps: 60, kbps: 12000, folga: 0, jogar: true },
  leve: { fps: 30, kbps: 8000, folga: 0 },
};
// Página de quem assiste no modo Jogo: o mesmo vídeo, mais o botão "Quero jogar" (docs/index.html no GitHub Pages)
const PAGINA = process.env.TELAO_PAGINA ?? 'https://felipemnt.github.io/telao/';
let fps = 60;
let cadencia = false;
let jogando = false; // só o modo Jogo aceita pedido de controle
ipcMain.on('fps', (e) => { e.returnValue = fps; }); // o preload da transmissão pergunta ao abrir
ipcMain.on('cadencia', (e) => { e.returnValue = cadencia; });

ipcMain.handle('iniciar', async (e, { id, sala, senha, modo: pedido }) => {
  if (e.sender !== escolher.webContents) return { erro: 'origem inválida' };
  // janela recém-restaurada pode ainda não estar na última lista: busca de novo
  const fonte = fontes.find((f) => f.id === id)
    ?? (await desktopCapturer.getSources({ types: ['window'] })).find((f) => f.id === id);
  if (!fonte) return { erro: 'Essa janela fechou. Atualize a lista.' };
  if (!/^[A-Za-z0-9]{4,40}$/.test(sala)) return { erro: 'Nome da sala: 4 a 40 letras ou números.' };
  if (!/^[A-Za-z0-9]{0,49}$/.test(senha)) return { erro: 'Senha: só letras e números.' };
  const modo = MODOS[pedido];
  if (!modo) return { erro: 'Escolha o tipo de transmissão.' };
  parar();
  fps = modo.fps;
  cadencia = !!modo.cadencia;
  jogando = !!modo.jogar;

  // id do desktopCapturer = "window:<HWND>:0"; o HWND diz de qual programa pegar o som.
  // Tela inteira ("screen:..."): o som do PC todo, menos o Discord (as vozes da call).
  captura = spawn(AUDIO_EXE, id.startsWith('screen:') ? ['--tudo-menos', 'Discord'] : ['--hwnd', id.split(':')[1]]);
  captura.stderr.on('data', (d) => console.log('[audio]', String(d).trim()));
  captura.on('error', (err) => console.log('[audio] não abriu:', err.message));
  let resto = Buffer.alloc(0);
  captura.stdout.on('data', (c) => {
    const b = resto.length ? Buffer.concat([resto, c]) : c;
    const n = b.length - (b.length % 4); // só manda quadros inteiros (2 canais x 16 bits)
    resto = b.subarray(n);
    if (n) transmissao?.webContents.send('pcm', b.subarray(0, n));
  });

  session.defaultSession.setDisplayMediaRequestHandler((_req, cb) => cb({ video: fonte }));
  const hash = senha ? `#p=${senha}` : '';
  const envio = `https://vdo.ninja/?push=${sala}&ss&quality=0&proaudio=1&contenthint=motion&autostart${hash}`;
  const assistir = modo.jogar
    ? `${PAGINA}#sala=${sala}&kbps=${modo.kbps}${senha ? `&p=${senha}` : ''}`
    : `https://vdo.ninja/?view=${sala}&proaudio=1&videobitrate=${modo.kbps}&scale=100&codec=h264${modo.folga ? `&buffer=${modo.folga}&sync=0` : ''}${hash}`;
  // buffer: folga em ms no player de quem assiste (a rede entrega irregular); sync=0 mantém o som junto da imagem.
  // scale=100: não reduz para o tamanho da janela de quem vê.
  // codec=h264: codifica na placa de vídeo; o padrão (VP8) usa o processador e começou em 480p a 1 fps.

  transmissao = new BrowserWindow({
    width: 1100, height: 760, title: 'Telão: transmitindo', autoHideMenuBar: true, icon: ICONE,
    show: false, // aparece sem roubar o foco (do filme ou de um jogo aberto)
    webPreferences: {
      preload: path.join(__dirname, 'preload-vdo.js'),
      autoplayPolicy: 'no-user-gesture-required',
      backgroundThrottling: false, // minimizada continua transmitindo
    },
  });
  // o VDO.Ninja trata Electron como o app dele e desvia do getDisplayMedia: se apresentar como Chrome
  transmissao.webContents.userAgent = transmissao.webContents.userAgent.replace(/ (telao|Electron)\/\S+/g, '');
  transmissao.webContents.on('console-message', (ev) => console.log('[vdo]', ev.message));
  // o VDO.Ninja segura o fechamento ("tem certeza que quer sair?"): sem isto a janela antiga
  // continuava transmitindo e o X não fechava
  transmissao.webContents.on('will-prevent-unload', (ev) => ev.preventDefault());
  const esta = transmissao;
  transmissao.on('closed', () => {
    if (transmissao !== esta) return; // já foi trocada por uma transmissão nova
    transmissao = null;
    parar();
    escolher?.webContents.send('parou');
  });
  transmissao.setContentProtection(true);
  transmissao.once('ready-to-show', () => transmissao.showInactive());
  transmissao.loadURL(envio);
  clipboard.writeText(assistir); // já fica pronto para colar no Discord
  fs.writeFileSync(AO_VIVO, String(process.pid));
  priorizar();
  // os processos de captura e de codificação nascem depois: repete algumas vezes
  for (const ms of [3000, 10000, 30000]) setTimeout(() => { if (transmissao === esta) priorizar(); }, ms);
  return { assistir };
});

ipcMain.handle('parar', () => parar());

ipcMain.on('status', (e, lista) => {
  if (e.sender !== transmissao?.webContents) return;
  if (process.env.TELAO_LOG) console.log('[status]', JSON.stringify(lista));
  escolher?.webContents.send('status', lista);
});

// --- jogar de longe: quem pediu, quem foi liberado e os controles virtuais ---
const PANICO = 'Control+Shift+F12';
let controles, aviso = null; // aviso: 'driver', 'panico' ou 'controle'
let lista = [];
const mostrarJogadores = () => { if (escolher && !escolher.isDestroyed()) escolher.webContents.send('jogadores', { lista, aviso }); };

const jogadores = criarJogadores({
  mandar(linha) {
    if (!controles) abrirControles();
    controles.stdin.write(`${linha}\n`);
  },
  responder: (conexao, msg) => { if (transmissao && !transmissao.isDestroyed()) transmissao.webContents.send('responder', conexao, msg); },
  mudou(nova) {
    lista = nova;
    const alguem = lista.some((j) => j.liberado);
    // a tecla só existe enquanto alguém controla, para não roubar o atalho de outro programa à toa
    if (!alguem) globalShortcut.unregister(PANICO);
    else if (!globalShortcut.isRegistered(PANICO) && !globalShortcut.register(PANICO, () => jogadores.tirarTodos())) aviso = 'panico';
    mostrarJogadores();
  },
  pediu(nome) {
    const n = new Notification({ title: `${nome} quer jogar`, body: 'Abra o Telão para liberar o controle.', icon: ICONE });
    n.on('click', () => { escolher?.restore(); escolher?.focus(); });
    n.show();
  },
});
setInterval(() => jogadores.varrer(), 2000);

function abrirControles() {
  const este = controles = spawn(AUDIO_EXE, ['--controles']);
  aviso = null;
  este.stdin.on('error', () => {}); // fechou no meio de uma escrita: o 'exit' abaixo cuida
  este.on('error', (err) => console.log('[controles] não abriu:', err.message));
  este.stdout.on('data', (d) => {
    const texto = String(d);
    if (texto.includes('sem-driver')) aviso = 'driver';
    else if (texto.includes('erro')) { aviso = 'controle'; console.log('[controles]', texto.trim()); mostrarJogadores(); }
  });
  este.on('close', () => {
    if (controles !== este) return;
    controles = null;
    if (!lista.some((j) => j.liberado)) return;
    const motivo = aviso ?? 'controle';
    // o programa morreu e levou os controles: tira todo mundo sem mandar comando para ele (abriria de novo)
    controles = { stdin: { write() {} }, kill() {} };
    jogadores.tirarTodos();
    controles = null;
    aviso = motivo;
    mostrarJogadores();
  });
}

ipcMain.on('jogador', (e, conexao, msg) => { if (e.sender === transmissao?.webContents && jogando) jogadores.receber(conexao, msg); });
ipcMain.handle('liberar', (e, chave) => { if (e.sender === escolher.webContents) return jogadores.liberar(chave); });
ipcMain.handle('tirar', (e, chave) => { if (e.sender === escolher.webContents) jogadores.tirar(chave); });
ipcMain.handle('baixar-driver', () => shell.openExternal('https://github.com/nefarius/ViGEmBus/releases/latest'));

function parar() {
  jogadores.fim();
  controles?.kill();
  controles = null;
  fs.rmSync(AO_VIVO, { force: true });
  captura?.kill();
  captura = null;
  if (transmissao && !transmissao.isDestroyed()) transmissao.close();
}
