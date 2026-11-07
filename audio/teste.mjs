// Prova que o telao-audio pega SO o programa escolhido, e que "--tudo-menos" tira so o excluido.
// Toca 440 Hz num processo e 880 Hz noutro (volume baixo, ~4 s, duas vezes) e captura.
// Uso: node teste.mjs   (depois de: dotnet build -c Release -o ..\bin-audio)
import { spawn } from 'node:child_process';
import { copyFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import assert from 'node:assert/strict';

const EXE = new URL('../bin-audio/telao-audio.exe', import.meta.url).pathname.slice(1);
const RATE = 48000;

function wav(freq, seconds) {
  const n = RATE * seconds, data = Buffer.alloc(n * 2);
  for (let i = 0; i < n; i++) data.writeInt16LE(Math.round(Math.sin(2 * Math.PI * freq * i / RATE) * 1600), i * 2);
  const h = Buffer.alloc(44);
  h.write('RIFF', 0); h.writeUInt32LE(36 + data.length, 4); h.write('WAVEfmt ', 8);
  h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22); h.writeUInt32LE(RATE, 24);
  h.writeUInt32LE(RATE * 2, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34);
  h.write('data', 36); h.writeUInt32LE(data.length, 40);
  const file = join(tmpdir(), `telao-${freq}.wav`);
  writeFileSync(file, Buffer.concat([h, data]));
  return file;
}

const play = (file, exe = 'powershell.exe') => spawn(exe, ['-NoProfile', '-Command', `(New-Object Media.SoundPlayer '${file}').PlaySync()`]);

function capture(args, ms) {
  return new Promise((resolve, reject) => {
    const p = spawn(EXE, args);
    const chunks = [];
    let err = '';
    p.stdout.on('data', (c) => chunks.push(c));
    p.stderr.on('data', (c) => (err += c));
    p.on('exit', (code) => (code ? reject(new Error(`telao-audio saiu com ${code}: ${err}`)) : null));
    setTimeout(() => { p.kill(); resolve(Buffer.concat(chunks)); }, ms);
  });
}

// Energia do sinal (canal esquerdo) numa frequencia, normalizada pelo numero de amostras.
function power(buf, freq) {
  const n = Math.floor(buf.length / 4), w = 2 * Math.PI * freq / RATE, k = 2 * Math.cos(w);
  let s1 = 0, s2 = 0;
  for (let i = 0; i < n; i++) { const s = buf.readInt16LE(i * 4) + k * s1 - s2; s2 = s1; s1 = s; }
  return (s1 * s1 + s2 * s2 - k * s1 * s2) / (n * n || 1);
}

const a = play(wav(440, 4)), b = play(wav(880, 4));
await new Promise((r) => setTimeout(r, 1500)); // espera o PowerShell subir e comecar a tocar
const [capA, capB] = await Promise.all([capture(['--pid', String(a.pid)], 1500), capture(['--pid', String(b.pid)], 1500)]);
a.kill(); b.kill();

for (const [nome, buf, quer, naoQuer] of [['A', capA, 440, 880], ['B', capB, 880, 440]]) {
  const sim = power(buf, quer), nao = power(buf, naoQuer);
  console.log(`processo ${nome}: ${buf.length} bytes, ${quer} Hz = ${sim.toFixed(0)}, ${naoQuer} Hz = ${nao.toFixed(0)}`);
  assert.ok(buf.length > RATE, `processo ${nome}: quase nada capturado`);
  assert.ok(sim > 1000, `processo ${nome}: o tom ${quer} Hz nao apareceu`);
  assert.ok(sim > nao * 100, `processo ${nome}: vazou o som do outro processo`);
}
console.log('OK: cada captura so tem o som do proprio processo');

// Tela inteira: o PC todo menos um programa. O 880 Hz toca numa copia do PowerShell
// chamada tomteste.exe (o papel do Discord); o 440 Hz num PowerShell normal.
const copia = join(tmpdir(), 'tomteste.exe');
copyFileSync('C:/Windows/System32/WindowsPowerShell/v1.0/powershell.exe', copia);
const fica = play(wav(440, 4)), sai = play(wav(880, 4), copia);
await new Promise((r) => setTimeout(r, 1500));
const [tudo, soExcluido] = await Promise.all([capture(['--tudo-menos', 'tomteste'], 1500), capture(['--pid', String(sai.pid)], 1500)]);
fica.kill(); sai.kill();
assert.ok(power(soExcluido, 880) > 1000, 'tudo-menos: o tomteste nem tocou, o teste nao provaria nada');
const p440 = power(tudo, 440), p880 = power(tudo, 880);
console.log(`tudo menos tomteste: 440 Hz = ${p440.toFixed(0)}, 880 Hz = ${p880.toFixed(0)}`);
assert.ok(p440 > 1000, 'tudo-menos: o som que devia ficar sumiu');
assert.ok(p440 > p880 * 100, 'tudo-menos: o programa excluido vazou');
console.log('OK: tudo-menos tira so o programa excluido');
