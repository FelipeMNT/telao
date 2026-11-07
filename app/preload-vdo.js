// Roda antes do VDO.Ninja: troca o getDisplayMedia para devolver a janela escolhida
// + uma trilha de áudio montada com o PCM que vem do telao-audio.exe.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.executeInMainWorld({
  func: instalar,
  args: [
    (cb) => ipcRenderer.on('pcm', (_e, u8) => cb(u8)),
    (lista) => ipcRenderer.send('status', lista),
    ipcRenderer.sendSync('fps'),
  ],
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
function instalar(aoChegarPcm, enviarStatus, fps) {
  // Guarda cada conexão (uma por amigo) para medir a qualidade a cada 2 s.
  const conexoes = new Set();
  const Original = window.RTCPeerConnection;
  window.RTCPeerConnection = class extends Original {
    constructor(...a) { super(...a); conexoes.add(this); }
  };
  window.__telaoConexoes = conexoes; // para diagnóstico
  const anterior = new WeakMap();
  setInterval(async () => {
    const lista = [];
    for (const pc of conexoes) {
      if (pc.connectionState === 'closed') { conexoes.delete(pc); continue; }
      if (pc.connectionState !== 'connected') continue;
      const s = new Map();
      (await pc.getStats()).forEach((x) => s.set(x.id, x));
      const todos = [...s.values()];
      const v = todos.filter((x) => x.type === 'outbound-rtp' && x.kind === 'video').sort((a, b) => b.bytesSent - a.bytesSent)[0];
      if (!v) continue;
      const transporte = todos.find((x) => x.type === 'transport');
      const par = s.get(transporte?.selectedCandidatePairId);
      const a = anterior.get(pc);
      anterior.set(pc, { bytes: v.bytesSent, t: v.timestamp });
      lista.push({
        kbps: a ? Math.round(((v.bytesSent - a.bytes) * 8) / (v.timestamp - a.t)) : null,
        resolucao: `${v.frameWidth ?? '?'}x${v.frameHeight ?? '?'}`,
        fps: Math.round(v.framesPerSecond ?? 0),
        codec: s.get(v.codecId)?.mimeType?.replace('video/', ''),
        encoder: v.encoderImplementation,
        limite: v.qualityLimitationReason,
        rota: [s.get(par?.localCandidateId)?.candidateType, s.get(par?.remoteCandidateId)?.candidateType].join('/'),
        disponivelKbps: par?.availableOutgoingBitrate ? Math.round(par.availableOutgoingBitrate / 1000) : null,
        rttMs: par?.currentRoundTripTime != null ? Math.round(par.currentRoundTripTime * 1000) : null,
      });
    }
    enviarStatus(lista);
  }, 2000);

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
    const video = typeof opcoes.video === 'object' ? opcoes.video : {};
    // teto 1080p (só reduz; janela menor sai no tamanho dela) e o fps escolhido no Telão
    const tela = await original({
      ...opcoes, audio: false,
      video: { ...video, width: { max: 1920 }, height: { max: 1080 }, frameRate: { ideal: fps, max: fps } },
    });
    for (const t of tela.getVideoTracks()) t.contentHint = 'motion'; // filme: prioriza fluidez
    tela.addTrack((await audio()).clone());
    return tela;
  };
}
