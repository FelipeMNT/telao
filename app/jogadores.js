// Quem pode jogar de longe. Regra: ninguém controla nada até o dono do PC liberar, um por um.
// Sem Electron aqui dentro, para dar para testar com `node app/jogadores.teste.mjs`.
const MAXIMO = 4;          // controles que o XInput aceita
const SUMIU_MS = 6000;     // a página se apresenta a cada 1,5 s
const CHAVE = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

// mandar(linha): comando para o telao-audio --controles. responder(conexao, msg): volta para a página.
// mudou(lista): atualiza a tela. pediu(nome): alguém novo quer jogar.
function criarJogadores({ mandar, responder, mudou, pediu, agora = Date.now }) {
  const jogadores = new Map(); // chave -> { nome, conexao, visto, slot }
  const liberados = new Set(); // continua valendo se a conexão da pessoa cair e voltar

  const avisar = () => mudou([...jogadores].map(([chave, j]) => ({ chave, nome: j.nome, liberado: j.slot != null, numero: j.slot == null ? null : j.slot + 1 })));
  const contar = (j, h) => responder(j.conexao, { t: 'estado', liberado: j.slot != null, h });
  function ligar(j) {
    const usados = new Set([...jogadores.values()].map((x) => x.slot));
    const livre = [...Array(MAXIMO).keys()].find((n) => !usados.has(n));
    if (livre == null) return false;
    j.slot = livre;
    mandar(`+ ${livre}`);
    return true;
  }
  function desligar(j) {
    if (j.slot == null) return;
    mandar(`- ${j.slot}`);
    j.slot = null;
  }

  // tudo aqui veio da internet: confere cada campo
  function receber(conexao, m) {
    if (!m || typeof m !== 'object' || typeof m.k !== 'string' || !CHAVE.test(m.k)) return;
    let j = jogadores.get(m.k);
    if (m.t === 'oi') {
      const nome = String(m.nome ?? '').replace(/[\p{C}]/gu, '').trim().slice(0, 20) || 'Sem nome';
      const novo = !j;
      if (novo) {
        if (jogadores.size >= 20) return;
        jogadores.set(m.k, j = { slot: null });
      }
      const mudouNome = j.nome !== nome;
      Object.assign(j, { nome, conexao, visto: agora() });
      const voltou = j.slot == null && liberados.has(m.k) && ligar(j);
      if (novo && !voltou) pediu(nome);
      if (novo || mudouNome || voltou) avisar();
      contar(j, typeof m.h === 'number' ? m.h : undefined);
    } else if (!j || j.conexao !== conexao) {
      return;
    } else if (m.t === 'e') {
      if (j.slot == null || !Array.isArray(m.e) || m.e.length !== 7 || !m.e.every((x) => Number.isInteger(x) && Math.abs(x) <= 65535)) return;
      mandar(`${j.slot} ${m.e.join(' ')}`);
    } else if (m.t === 'tchau') {
      desligar(j);
      liberados.delete(m.k);
      jogadores.delete(m.k);
      avisar();
    }
  }

  return {
    receber,
    liberar(chave) {
      const j = jogadores.get(chave);
      if (!j || j.slot != null) return;
      if (!ligar(j)) return 'Já tem 4 controles jogando. Tire um antes.';
      liberados.add(chave);
      contar(j);
      avisar();
    },
    tirar(chave) {
      const j = jogadores.get(chave);
      liberados.delete(chave);
      if (!j) return;
      desligar(j);
      contar(j);
      avisar();
    },
    tirarTodos() {
      liberados.clear();
      for (const j of jogadores.values()) { desligar(j); contar(j); }
      avisar();
    },
    // de tempos em tempos: quem sumiu larga o controle
    varrer() {
      let mexeu = false;
      for (const [chave, j] of jogadores) {
        if (agora() - j.visto <= SUMIU_MS) continue;
        desligar(j);
        jogadores.delete(chave);
        mexeu = true;
      }
      if (mexeu) avisar();
    },
    fim() {
      for (const j of jogadores.values()) desligar(j);
      jogadores.clear();
      liberados.clear();
      avisar();
    },
  };
}

module.exports = { criarJogadores };
