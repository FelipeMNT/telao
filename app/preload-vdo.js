// Roda antes do VDO.Ninja: troca o getDisplayMedia para devolver a janela escolhida
// + uma trilha de áudio montada com o PCM que vem do telao-audio.exe.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.executeInMainWorld({
  func: instalar,
  args: [
    (cb) => ipcRenderer.on('pcm', (_e, u8) => cb(u8)),
    (lista) => ipcRenderer.send('status', lista),
    ipcRenderer.sendSync('fps'),
    ipcRenderer.sendSync('cadencia'),
    (conexao, msg) => ipcRenderer.send('jogador', conexao, msg),
    (cb) => ipcRenderer.on('responder', (_e, conexao, msg) => cb(conexao, msg)),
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
function instalar(aoChegarPcm, enviarStatus, fps, cadencia, enviarJogador, aoResponder) {
  // Guarda cada conexão (uma por amigo) para medir a qualidade a cada 2 s.
  const conexoes = new Set();
  let trilhaVideo; // a trilha da captura, para mostrar o fps que ela realmente está usando
  // O VDO.Ninja reaplica restrições na trilha depois de capturar e derrubava a captura para ~30 fps
  // (medido: quadros do filme chegando em intervalos de 31 e 62 ms). Aqui o fps escolhido no Telão manda.
  const aplicarOriginal = MediaStreamTrack.prototype.applyConstraints;
  MediaStreamTrack.prototype.applyConstraints = function (c = {}) {
    if (this === saidaRegulada) return Promise.resolve(); // trilha gerada: não tem câmera para restringir
    if (this.kind !== 'video') return aplicarOriginal.call(this, c);
    return aplicarOriginal.call(this, { ...c, frameRate: { ideal: fps, max: fps } });
  };
  const Original = window.RTCPeerConnection;
  window.RTCPeerConnection = class extends Original {
    constructor(...a) { super(...a); conexoes.add(this); }
    createDataChannel(nome, opcoes) {
      const canal = super.createDataChannel(nome, opcoes);
      if (nome === 'sendChannel') ouvirJogador(canal);
      return canal;
    }
  };

  // Quem joga de longe: a página dele (docs/index.html) manda o controle pelo canal de dados que o VDO.Ninja
  // já abre com cada amigo, direto de um PC para o outro. As respostas voltam pelo mesmo canal.
  const canais = new Map();
  let proximo = 1;
  function ouvirJogador(canal) {
    const conexao = proximo++;
    canais.set(conexao, canal);
    canal.addEventListener('close', () => canais.delete(conexao));
    canal.addEventListener('message', (e) => {
      if (typeof e.data !== 'string' || e.data.length > 500 || !e.data.startsWith('{"pipe":{"telao":')) return;
      try { enviarJogador(conexao, JSON.parse(e.data).pipe.telao); } catch {}
    });
  }
  aoResponder((conexao, msg) => {
    const canal = canais.get(conexao);
    if (canal?.readyState === 'open') canal.send(JSON.stringify({ pipe: { telao: msg } }));
  });
  window.__telaoConexoes = conexoes; // para diagnóstico

  // Regulador de cadência (modo Filme). A captura enxerga cada quadro do filme com até ~17 ms de erro
  // (medido: intervalos de 32 a 58 ms para um filme de 24 qps, que deveria dar 41,7 ms sempre).
  // Quando os quadros chegam em ritmo de filme (23 a 26 por segundo, sem buraco nem repetição), cada
  // quadro é segurado ~30 ms e reemitido no instante ideal, com o carimbo de tempo já corrigido.
  // Fora desse ritmo (pausa, menu, vídeo de 30/60 qps) os quadros passam direto, sem atraso.
  let saidaRegulada;
  const ritmo = { ativo: false, travado: false, periodo: 0 };
  function regular(trilha) {
    if (!window.MediaStreamTrackProcessor || !window.MediaStreamTrackGenerator) return trilha;
    const leitor = new MediaStreamTrackProcessor({ track: trilha, maxBufferSize: 6 }).readable.getReader();
    const saida = new MediaStreamTrackGenerator({ kind: 'video' });
    const escritor = saida.writable.getWriter();
    saidaRegulada = saida;
    ritmo.ativo = true;
    const N = 24, ATRASO = 30;
    let intervalos = [], anterior = null, ideal = 0, desvio = Infinity, ultimoCarimbo = -Infinity, ultimaSaida = 0;
    const soltar = () => { ritmo.travado = false; intervalos = []; };
    const emitir = (quadro) => escritor.write(quadro).catch(() => {}).then(() => { try { quadro.close(); } catch {} });
    // Medido: trocar só o carimbo do quadro não muda nada, porque o envio usa o instante de captura que
    // vem escondido no quadro original. Redesenhar o quadro numa tela gera um quadro novo, sem essa marca:
    // o envio passa a valer o instante em que ele é emitido aqui (regular) e o carimbo corrigido.
    const tela2d = new OffscreenCanvas(16, 16);
    const pincel = tela2d.getContext('2d', { alpha: false });
    const emitirRegulado = (quadro, carimbo) => {
      let novo = quadro;
      try {
        if (tela2d.width !== quadro.displayWidth || tela2d.height !== quadro.displayHeight) {
          tela2d.width = quadro.displayWidth; tela2d.height = quadro.displayHeight;
        }
        pincel.drawImage(quadro, 0, 0);
        novo = new VideoFrame(tela2d, { timestamp: Math.round(carimbo * 1000) });
        quadro.close();
      } catch { novo = quadro; }
      emitir(novo);
    };
    (async () => {
      for (;;) {
        const { value: quadro, done } = await leitor.read().catch(() => ({ done: true }));
        if (done) { saida.stop(); return; }
        if (saida.readyState === 'ended') { quadro.close(); trilha.stop(); return; }
        const agora = performance.now();
        const s = quadro.timestamp / 1000; // instante da captura, em ms
        desvio = Math.min(desvio, agora - s); // relógio da captura -> relógio daqui
        const d = anterior == null ? null : s - anterior;
        anterior = s;
        let carimbo = s, quando = agora, regulado = false;
        if (ritmo.travado) {
          ideal += ritmo.periodo;
          const erro = s - ideal;
          if (Math.abs(erro) > 30) soltar(); // pulou ou repetiu quadro: deixou de ser ritmo de filme
          else {
            ideal += 0.05 * erro; // acompanha devagar a fase e a velocidade reais do filme
            ritmo.periodo += 0.002 * erro;
            regulado = true;
            carimbo = ideal + ATRASO;
            quando = ideal + ATRASO + desvio;
          }
        }
        if (!ritmo.travado && d != null) {
          intervalos.push(d);
          if (intervalos.length > N) intervalos.shift();
          const media = intervalos.reduce((a, b) => a + b, 0) / intervalos.length;
          if (intervalos.length === N && media > 38 && media < 46 && intervalos.every((x) => x > media - 16 && x < media + 22)) {
            ritmo.travado = true; ritmo.periodo = media; ideal = s; // os próximos quadros já saem regulados
          }
        }
        carimbo = Math.max(carimbo, ultimoCarimbo + 1); // carimbos e saídas sempre em ordem
        ultimoCarimbo = carimbo;
        quando = Math.max(quando, ultimaSaida + 1);
        ultimaSaida = quando;
        const espera = quando - performance.now();
        if (regulado) { if (espera > 1) setTimeout(emitirRegulado, espera, quadro, carimbo); else emitirRegulado(quadro, carimbo); }
        else if (espera > 1) setTimeout(emitir, espera, quadro); else emitir(quadro);
      }
    })();
    return saida;
  }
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
      const fonte = todos.find((x) => x.type === 'media-source' && x.kind === 'video');
      const transporte = todos.find((x) => x.type === 'transport');
      const par = s.get(transporte?.selectedCandidatePairId);
      const a = anterior.get(pc);
      anterior.set(pc, { bytes: v.bytesSent, t: v.timestamp });
      lista.push({
        kbps: a ? Math.round(((v.bytesSent - a.bytes) * 8) / (v.timestamp - a.t)) : null,
        resolucao: `${v.frameWidth ?? '?'}x${v.frameHeight ?? '?'}`,
        fps: Math.round(v.framesPerSecond ?? 0),
        fonteFps: Math.round(fonte?.framesPerSecond ?? 0),
        capturaMax: Math.round(trilhaVideo?.getSettings().frameRate ?? 0),
        hint: trilhaVideo?.contentHint,
        cadencia: !ritmo.ativo ? null : ritmo.travado ? ritmo.periodo : 0,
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
    for (const t of tela.getVideoTracks()) {
      t.contentHint = 'motion'; trilhaVideo = t; // filme: prioriza fluidez
      if (!cadencia) continue;
      const r = regular(t);
      if (r !== t) { r.contentHint = 'motion'; tela.removeTrack(t); tela.addTrack(r); }
    }
    tela.addTrack((await audio()).clone());
    return tela;
  };
}
