// node app/jogadores.teste.mjs
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const { criarJogadores } = createRequire(import.meta.url)('./jogadores.js');

const K = (n) => `00000000-0000-4000-8000-00000000000${n}`;
const E = [0x1000, 0, 0, 0, 0, 0, 0];
let relogio = 0, comandos = [], respostas = [], lista = [], pedidos = [];
const j = criarJogadores({
  mandar: (l) => comandos.push(l), responder: (c, m) => respostas.push([c, m.liberado]),
  mudou: (l) => { lista = l; }, pediu: (n) => pedidos.push(n), agora: () => relogio,
});
const comandosDe = (f) => { comandos = []; f(); return comandos; };
const oi = (n, conexao = n) => j.receber(conexao, { t: 'oi', k: K(n), nome: `p${n}` });
const aperta = (n, conexao = n, e = E) => comandosDe(() => j.receber(conexao, { t: 'e', k: K(n), e }));

// sem liberar, nada chega ao PC
assert.deepEqual(aperta(1), []);
oi(1);
assert.deepEqual(pedidos, ['p1']);
assert.deepEqual(aperta(1), []);
assert.deepEqual(respostas.at(-1), [1, false]);

// liberado: liga o controle e passa os comandos
assert.deepEqual(comandosDe(() => j.liberar(K(1))), ['+ 0']);
assert.deepEqual(respostas.at(-1), [1, true]);
assert.deepEqual(aperta(1), ['0 4096 0 0 0 0 0 0']);
assert.deepEqual(aperta(1, 99), [], 'outra conexão não pode usar a chave');

// lixo da internet não vira comando
for (const e of [null, 'x', [], [1, 2], ['1\n+ 3', 0, 0, 0, 0, 0, 0], [1.5, 0, 0, 0, 0, 0, 0], [1e9, 0, 0, 0, 0, 0, 0]]) assert.deepEqual(aperta(1, 1, e), []);
for (const m of [null, 5, {}, { t: 'oi', k: 'abc' }, { t: 'oi', k: 5 }]) j.receber(1, m);
assert.equal(lista.length, 1);

// cada um no seu controle; o quinto não cabe
for (const n of [2, 3, 4, 5]) { oi(n); }
assert.deepEqual(comandosDe(() => [2, 3, 4].forEach((n) => j.liberar(K(n)))), ['+ 1', '+ 2', '+ 3']);
assert.match(j.liberar(K(5)), /4 controles/);
assert.deepEqual(aperta(5), []);

// tirar um solta só o dele
assert.deepEqual(comandosDe(() => j.tirar(K(2))), ['- 1']);
assert.deepEqual(aperta(2), []);
assert.equal(aperta(3).length, 1);

// caiu e voltou (conexão nova): recupera sem pedir de novo
relogio = 7000;
for (const n of [3, 4, 5]) oi(n);
assert.deepEqual(comandosDe(() => j.varrer()), ['- 0']);
pedidos = [];
assert.deepEqual(comandosDe(() => oi(1, 50)), ['+ 0']);
assert.deepEqual(pedidos, []);
assert.equal(aperta(1, 50).length, 1);

// pânico: corta todos, e voltar não devolve o controle
assert.deepEqual(comandosDe(() => j.tirarTodos()), ['- 2', '- 3', '- 0']);
assert.deepEqual(comandosDe(() => { for (const n of [1, 3, 4]) oi(n); }), []);
assert.deepEqual(aperta(1), []);

// saiu por conta própria
j.liberar(K(1));
assert.deepEqual(comandosDe(() => j.receber(1, { t: 'tchau', k: K(1) })), ['- 0']);
assert.deepEqual(comandosDe(() => oi(1)), []);

// acabou a transmissão
j.liberar(K(1));
assert.deepEqual(comandosDe(() => j.fim()), ['- 0']);
assert.deepEqual(lista, []);
console.log('ok jogadores');
