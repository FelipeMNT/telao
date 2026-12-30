// Controles virtuais de Xbox (ViGEmBus) para quem joga de longe. Comandos no stdin, um por linha:
//   + N                        liga o controle N (0 a 3)
//   - N                        desliga
//   N botoes lt rt lx ly rx ry estado completo (botoes = bits do XInput; gatilhos 0..255; eixos -32768..32767)
// Responde no stdout: "pronto", "sem-driver" ou "erro N motivo".
// Fechou o stdin (Telao caiu ou parou): o processo termina e o Windows remove os controles.
using Nefarius.ViGEm.Client;
using Nefarius.ViGEm.Client.Exceptions;
using Nefarius.ViGEm.Client.Targets;

static class Controles
{
    const int Maximo = 4;       // limite do XInput
    const int SilencioMs = 700; // a página repete o estado a cada 200 ms; sem notícia, solta tudo

    sealed class Pad { public required IXbox360Controller Alvo; public long Ultimo, Nasceu = Environment.TickCount64; public int[] V = Zero; }
    static readonly int[] Zero = [0, 0, 0, 0, 0, 0, 0];

    public static int Rodar()
    {
        ViGEmClient vigem;
        try { vigem = new ViGEmClient(); }
        catch (Exception e) when (e is VigemBusNotFoundException or VigemBusVersionMismatchException or VigemBusAccessFailedException)
        {
            Console.WriteLine("sem-driver");
            return 4;
        }
        using (vigem)
        {
            var pads = new Pad?[Maximo];
            // a internet caiu com o direcional apertado: sem isto o personagem continuaria andando sozinho
            using var vigia = new Timer(_ =>
            {
                lock (pads)
                    foreach (var p in pads)
                    {
                        if (p is null) continue;
                        if (Environment.TickCount64 - p.Ultimo > SilencioMs && !p.V.All(x => x == 0)) Aplicar(p, Zero);
                        // o controle nasce com lixo no analogico (medido: LX = -3356) e o driver descarta estado
                        // repetido, entao mandar zero nao limpa: nos primeiros segundos muda 1 unidade e volta
                        if (Environment.TickCount64 - p.Nasceu < 3000)
                        {
                            var (v, ultimo) = (p.V, p.Ultimo);
                            Aplicar(p, [v[0], v[1], v[2], v[3] ^ 1, v[4], v[5], v[6]]);
                            Aplicar(p, v);
                            p.Ultimo = ultimo;
                        }
                    }
            }, null, 100, 100);

            Console.WriteLine("pronto");
            while (Console.ReadLine() is { } linha)
            {
                var c = linha.Split(' ', StringSplitOptions.RemoveEmptyEntries);
                lock (pads)
                {
                    if (c is ["+", var a] && Slot(a) is { } liga)
                    {
                        if (pads[liga] is not null) continue;
                        try
                        {
                            var alvo = vigem.CreateXbox360Controller();
                            alvo.AutoSubmitReport = false; // manda o estado inteiro de uma vez
                            alvo.Connect();
                            pads[liga] = new Pad { Alvo = alvo };
                        }
                        catch (Exception e) { Console.WriteLine($"erro {liga} {e.GetType().Name}"); }
                    }
                    else if (c is ["-", var b] && Slot(b) is { } desliga)
                    {
                        try { pads[desliga]?.Alvo.Disconnect(); } catch { }
                        pads[desliga] = null;
                    }
                    else if (c.Length == 8 && Slot(c[0]) is { } n && pads[n] is { } pad && Ler(c) is { } v) Aplicar(pad, v);
                }
            }
        }
        return 0;
    }

    static int? Slot(string s) => int.TryParse(s, out var n) && n is >= 0 and < Maximo ? n : null;

    static int[]? Ler(string[] c)
    {
        var v = new int[7];
        for (int i = 0; i < 7; i++) if (!int.TryParse(c[i + 1], out v[i])) return null;
        return v;
    }

    static void Aplicar(Pad p, int[] v)
    {
        static short Eixo(int x) => (short)Math.Clamp(x, short.MinValue, short.MaxValue);
        static byte Gatilho(int x) => (byte)Math.Clamp(x, 0, 255);
        p.Alvo.SetButtonsFull((ushort)v[0]);
        p.Alvo.LeftTrigger = Gatilho(v[1]); p.Alvo.RightTrigger = Gatilho(v[2]);
        p.Alvo.LeftThumbX = Eixo(v[3]); p.Alvo.LeftThumbY = Eixo(v[4]);
        p.Alvo.RightThumbX = Eixo(v[5]); p.Alvo.RightThumbY = Eixo(v[6]);
        try { p.Alvo.SubmitReport(); } catch { } // controle saindo do ar: o proximo comando resolve
        p.Ultimo = Environment.TickCount64;
        p.V = v;
    }
}
