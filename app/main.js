// Telao: transmite UMA janela + o som SO daquele programa pelo VDO.Ninja,
// ou a tela inteira com o som do PC menos o Discord.
const { app, BrowserWindow, clipboard, desktopCapturer, ipcMain, session } = require('electron');
const { execFile, spawn } = require('node:child_process');
const { promisify } = require('node:util');
const path = require('node:path');
const executar = promisify(execFile);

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

// um Telão só: abrir de novo traz a janela para a frente (e, pela tecla, transmite se tinha parado)
if (!app.requestSingleInstanceLock()) { app.quit(); return; } // return no topo: módulo CommonJS
app.on('second-instance', (_e, argv) => {
  if (!escolher) return;
  if (escolher.isMinimized()) escolher.restore();
  escolher.focus();
  if (argv.includes(TELA_CHEIA)) escolher.webContents.send('tela-cheia');
});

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
const BITRATE = { 30: 8000, 60: 12000 };
let fps = 30;
ipcMain.on('fps', (e) => { e.returnValue = fps; }); // o preload da transmissão pergunta ao abrir

ipcMain.handle('iniciar', async (e, { id, sala, senha, fps: pedido }) => {
  if (e.sender !== escolher.webContents) return { erro: 'origem inválida' };
  // janela recém-restaurada pode ainda não estar na última lista: busca de novo
  const fonte = fontes.find((f) => f.id === id)
    ?? (await desktopCapturer.getSources({ types: ['window'] })).find((f) => f.id === id);
  if (!fonte) return { erro: 'Essa janela fechou. Atualize a lista.' };
  if (!/^[A-Za-z0-9]{4,40}$/.test(sala)) return { erro: 'Nome da sala: 4 a 40 letras ou números.' };
  if (!/^[A-Za-z0-9]{0,49}$/.test(senha)) return { erro: 'Senha: só letras e números.' };
  if (!BITRATE[pedido]) return { erro: 'Escolha 30 ou 60 fps.' };
  parar();
  fps = pedido;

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
  const envio = `https://vdo.ninja/?push=${sala}&ss&quality=0&proaudio=1&autostart${hash}`;
  const assistir = `https://vdo.ninja/?view=${sala}&proaudio=1&videobitrate=${BITRATE[fps]}&scale=100&codec=h264&buffer=500${hash}`;
  // buffer=500: segura meio segundo para entregar os quadros no compasso (a rede entrega irregular)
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
  return { assistir };
});

ipcMain.handle('parar', () => parar());

ipcMain.on('status', (e, lista) => {
  if (e.sender !== transmissao?.webContents) return;
  if (process.env.TELAO_LOG) console.log('[status]', JSON.stringify(lista));
  escolher?.webContents.send('status', lista);
});

function parar() {
  captura?.kill();
  captura = null;
  if (transmissao && !transmissao.isDestroyed()) transmissao.close();
}
