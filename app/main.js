// Telao: transmite UMA janela + o som SO daquele programa pelo VDO.Ninja.
const { app, BrowserWindow, desktopCapturer, ipcMain, session } = require('electron');
const { spawn } = require('node:child_process');
const path = require('node:path');

const AUDIO_EXE = path.join(__dirname, '..', 'bin-audio', 'telao-audio.exe');
let escolher, transmissao, captura, fontes = [];

app.whenReady().then(() => {
  escolher = new BrowserWindow({
    width: 960, height: 720, title: 'Telão', autoHideMenuBar: true,
    webPreferences: { preload: path.join(__dirname, 'preload-escolher.js') },
  });
  escolher.loadFile('escolher.html');
  escolher.on('closed', () => { parar(); app.quit(); });
});

ipcMain.handle('janelas', async () => {
  const nossas = BrowserWindow.getAllWindows().map((w) => w.getMediaSourceId());
  fontes = (await desktopCapturer.getSources({ types: ['window'], thumbnailSize: { width: 320, height: 180 } }))
    .filter((f) => !nossas.includes(f.id));
  return fontes.map((f) => ({ id: f.id, nome: f.name, imagem: f.thumbnail.toDataURL() }));
});

ipcMain.handle('iniciar', (e, { id, sala, senha }) => {
  if (e.sender !== escolher.webContents) return { erro: 'origem inválida' };
  const fonte = fontes.find((f) => f.id === id);
  if (!fonte) return { erro: 'Essa janela fechou. Atualize a lista.' };
  if (!/^[A-Za-z0-9]{4,40}$/.test(sala)) return { erro: 'Nome da sala: 4 a 40 letras ou números.' };
  if (!/^[A-Za-z0-9]{0,49}$/.test(senha)) return { erro: 'Senha: só letras e números.' };
  parar();

  // id do desktopCapturer = "window:<HWND>:0"; o HWND diz de qual programa pegar o som
  captura = spawn(AUDIO_EXE, ['--hwnd', id.split(':')[1]]);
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
  const assistir = `https://vdo.ninja/?view=${sala}&proaudio=1&videobitrate=6000&scale=100${hash}`; // scale=100: não reduz para o tamanho da janela de quem vê

  transmissao = new BrowserWindow({
    width: 1100, height: 760, title: 'Telão: transmitindo', autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload-vdo.js'),
      autoplayPolicy: 'no-user-gesture-required',
      backgroundThrottling: false, // minimizada continua transmitindo
    },
  });
  // o VDO.Ninja trata Electron como o app dele e desvia do getDisplayMedia: se apresentar como Chrome
  transmissao.webContents.userAgent = transmissao.webContents.userAgent.replace(/ (telao|Electron)\/\S+/g, '');
  transmissao.webContents.on('console-message', (ev) => console.log('[vdo]', ev.message));
  transmissao.on('closed', () => { transmissao = null; parar(); escolher?.webContents.send('parou'); });
  transmissao.loadURL(envio);
  return { assistir };
});

ipcMain.handle('parar', () => parar());

function parar() {
  captura?.kill();
  captura = null;
  if (transmissao && !transmissao.isDestroyed()) transmissao.close();
}
