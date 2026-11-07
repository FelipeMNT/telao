// Roda antes do VDO.Ninja: troca o getDisplayMedia para devolver a janela escolhida
// + uma trilha de áudio montada com o PCM que vem do telao-audio.exe.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.executeInMainWorld({
  func: instalar,
  args: [(cb) => ipcRenderer.on('pcm', (_e, u8) => cb(u8))],
});

// Clica sozinho em "Select screen to share" (a janela já foi escolhida no Telão).
// ponytail: depende do atributo data-translate do VDO.Ninja; se mudar, o botão continua clicável à mão.
window.addEventListener('DOMContentLoaded', () => {
  const inicio = Date.now();
  const t = setInterval(() => {
    const b = document.querySelector('[data-translate="select-screen-to-share"]');
    if (b?.offsetParent) b.click();
    if (b?.offsetParent || Date.now() - inicio > 15000) clearInterval(t);
  }, 300);
});

// Serializada e executada no mundo da página: não pode usar nada de fora dela.
function instalar(aoChegarPcm) {
  const PROCESSADOR = `
    class Telao extends AudioWorkletProcessor {
      constructor() {
        super();
        this.tam = 48000; // 1 s de folga
        this.l = new Float32Array(this.tam); this.r = new Float32Array(this.tam);
        this.ler = 0; this.escrever = 0; this.tocando = false;
        this.port.onmessage = (e) => {
          const s = e.data; // Int16 intercalado: E, D, E, D...
          for (let i = 0; i + 1 < s.length; i += 2) {
            this.l[this.escrever] = s[i] / 32768;
            this.r[this.escrever] = s[i + 1] / 32768;
            this.escrever = (this.escrever + 1) % this.tam;
          }
        };
      }
      process(_entradas, saidas) {
        const [l, r] = saidas[0];
        let fila = (this.escrever - this.ler + this.tam) % this.tam;
        // atraso acumulou (> 200 ms): pula para 50 ms do fim
        if (fila > 9600) { this.ler = (this.escrever - 2400 + this.tam) % this.tam; fila = 2400; }
        if (!this.tocando && fila >= 2400) this.tocando = true; // junta 50 ms antes de tocar
        if (!this.tocando || fila < l.length) { this.tocando = false; return true; } // sem dados: silêncio
        for (let i = 0; i < l.length; i++) {
          l[i] = this.l[this.ler]; r[i] = this.r[this.ler];
          this.ler = (this.ler + 1) % this.tam;
        }
        return true;
      }
    }
    registerProcessor('telao', Telao);`;

  const md = navigator.mediaDevices;
  const original = md.getDisplayMedia.bind(md);
  let trilha;

  async function audio() {
    if (trilha) return trilha;
    const ctx = new AudioContext({ sampleRate: 48000, latencyHint: 'interactive' });
    await ctx.audioWorklet.addModule(URL.createObjectURL(new Blob([PROCESSADOR], { type: 'text/javascript' })));
    const no = new AudioWorkletNode(ctx, 'telao', { numberOfInputs: 0, outputChannelCount: [2] });
    const destino = ctx.createMediaStreamDestination();
    destino.channelCount = 2;
    no.connect(destino);
    aoChegarPcm((u8) => {
      const pcm = new Int16Array(u8.slice().buffer);
      no.port.postMessage(pcm, [pcm.buffer]);
    });
    await ctx.resume();
    window.__telao = { ctx, destino }; // para diagnóstico
    trilha = destino.stream.getAudioTracks()[0];
    return trilha;
  }

  md.getDisplayMedia = async (opcoes = {}) => {
    const tela = await original({ ...opcoes, audio: false });
    for (const t of tela.getVideoTracks()) t.contentHint = 'motion'; // filme: prioriza fluidez
    tela.addTrack((await audio()).clone());
    return tela;
  };
}
