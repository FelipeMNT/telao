// Captura som e escreve no stdout PCM 48 kHz, estereo, 16 bits (estado e erros no stderr).
//   --pid N | --hwnd N     so o som desse programa (e dos processos filhos dele)
//   --tudo-menos NOME      o som do PC inteiro, menos esse programa (ex.: Discord)
//   --minimizadas          lista as janelas minimizadas: "hwnd<TAB>titulo" por linha
//   --restaurar HWND       restaura uma janela minimizada
//   --destravar PID...     tira esses processos da economia de energia do Windows 11
//                          (EcoQoS e relógio arredondado em 15,6 ms quando a janela está escondida)
//   --controles             controles virtuais de Xbox comandados pelo stdin (ver Controles.cs)
// Requer Windows 10 2004+ (loopback por processo do WASAPI).
using System.Diagnostics;
using System.Runtime.InteropServices;

static class Program
{
    static int Main(string[] args)
    {
        if (args is ["--minimizadas"]) return ListarMinimizadas();
        if (args is ["--restaurar", var h] && long.TryParse(h, out var hr)) return Native.ShowWindow((IntPtr)hr, 9) ? 0 : 1;
        if (args is ["--tudo-menos", var nome]) return Capturar(RaizDe(nome) ?? (uint)Environment.ProcessId, excluir: true);
        if (args is ["--controles"]) return Controles.Rodar();
        if (args is ["--destravar", ..]) return Destravar(args[1..]);
        if (args.Length != 2 || !long.TryParse(args[1], out var id) || args[0] is not ("--pid" or "--hwnd"))
        {
            Console.Error.WriteLine("uso: telao-audio --pid N | --hwnd N | --tudo-menos NOME | --minimizadas | --restaurar HWND | --destravar PID... | --controles");
            return 2;
        }
        uint pid = (uint)id;
        // ponytail: usa o dono da janela como raiz da arvore; se algum app tocar som
        // num processo fora dessa arvore, subir ate o processo pai aqui.
        if (args[0] == "--hwnd")
        {
            if (Native.GetWindowThreadProcessId((IntPtr)id, out pid) == 0)
            {
                Console.Error.WriteLine("janela nao encontrada");
                return 3;
            }
            // Apps da Loja (Reprodutor de Midia, Filmes e TV...): a janela e da moldura
            // ApplicationFrameHost; o som sai do app que esta dentro dela.
            if (Process.GetProcessById((int)pid).ProcessName == "ApplicationFrameHost")
            {
                uint moldura = pid;
                Native.EnumChildWindows((IntPtr)id, (filho, _) =>
                {
                    Native.GetWindowThreadProcessId(filho, out var dono);
                    if (dono == moldura) return true;
                    pid = dono;
                    return false;
                }, IntPtr.Zero);
            }
        }
        return Capturar(pid, excluir: false);
    }

    // O processo mais antigo com esse nome: no Discord e o principal, pai de todos os outros
    // (inclusive o que toca as vozes). Sem Discord aberto, devolve null.
    static uint? RaizDe(string nome)
    {
        var p = Process.GetProcessesByName(nome).OrderBy(x => { try { return x.StartTime; } catch { return DateTime.MaxValue; } }).FirstOrDefault();
        return p is null ? null : (uint)p.Id;
    }

    // ideia e medição do amigo (13/11): escondido atrás do filme, o relógio da captura caía em passos de 15,6 ms
    static int Destravar(string[] pids)
    {
        int ok = 0;
        foreach (var p in pids)
        {
            if (!int.TryParse(p, out var pid)) continue;
            var h = Native.OpenProcess(0x0200, false, pid); // PROCESS_SET_INFORMATION
            if (h == IntPtr.Zero) continue;
            // ControlMask 0x5 = EXECUTION_SPEED | IGNORE_TIMER_RESOLUTION; StateMask 0 = nunca limitar
            var s = new Native.PowerThrottling { Version = 1, ControlMask = 0x5, StateMask = 0 };
            if (Native.SetProcessInformation(h, 4, ref s, Marshal.SizeOf<Native.PowerThrottling>())) ok++;
            Native.CloseHandle(h);
        }
        Console.Error.WriteLine($"destravados {ok} de {pids.Length}");
        return 0;
    }

    static int ListarMinimizadas()
    {
        Console.OutputEncoding = System.Text.Encoding.UTF8;
        Native.EnumWindows((h, _) =>
        {
            if (!Native.IsWindowVisible(h) || !Native.IsIconic(h) || Native.GetWindow(h, 4) != IntPtr.Zero) return true; // 4 = GW_OWNER
            if ((Native.GetWindowLongPtr(h, -20) & 0x80) != 0) return true; // WS_EX_TOOLWINDOW
            var titulo = new System.Text.StringBuilder(256);
            if (Native.GetWindowText(h, titulo, titulo.Capacity) > 0) Console.WriteLine($"{(long)h}\t{titulo}");
            return true;
        }, IntPtr.Zero);
        return 0;
    }

    static int Capturar(uint pid, bool excluir)
    {
        var client = Native.ActivateProcessLoopback(pid, excluir);
        var fmt = new WaveFormat { Tag = 1, Channels = 2, Rate = 48000, ByteRate = 48000 * 4, Align = 4, Bits = 16 };
        IntPtr pFmt = Marshal.AllocHGlobal(Marshal.SizeOf<WaveFormat>());
        Marshal.StructureToPtr(fmt, pFmt, false);
        const uint Loopback = 0x00020000, EventCallback = 0x00040000, AutoConvertPcm = 0x80000000;
        client.Initialize(0, Loopback | EventCallback | AutoConvertPcm, 2_000_000, 0, pFmt, IntPtr.Zero);

        using var ready = new AutoResetEvent(false);
        client.SetEventHandle(ready.SafeWaitHandle.DangerousGetHandle());
        client.GetService(typeof(IAudioCaptureClient).GUID, out var svc);
        var capture = (IAudioCaptureClient)svc;
        client.Start();
        Console.Error.WriteLine($"capturando {(excluir ? "tudo menos" : "so")} pid {pid} ({Process.GetProcessById((int)pid).ProcessName})");

        using var stdout = Console.OpenStandardOutput();
        var buf = Array.Empty<byte>();
        try
        {
            while (true)
            {
                ready.WaitOne(100);
                capture.GetNextPacketSize(out uint frames);
                while (frames > 0)
                {
                    capture.GetBuffer(out var data, out frames, out uint flags, out _, out _);
                    int bytes = (int)frames * 4;
                    if (buf.Length < bytes) buf = new byte[bytes];
                    if ((flags & 0x2) != 0) Array.Clear(buf, 0, bytes); // AUDCLNT_BUFFERFLAGS_SILENT
                    else Marshal.Copy(data, buf, 0, bytes);
                    capture.ReleaseBuffer(frames);
                    stdout.Write(buf, 0, bytes);
                    capture.GetNextPacketSize(out frames);
                }
                stdout.Flush();
            }
        }
        catch (IOException) { return 0; } // quem leu o stdout fechou: fim normal
    }
}

[StructLayout(LayoutKind.Sequential, Pack = 2)]
struct WaveFormat
{
    public ushort Tag, Channels;
    public uint Rate, ByteRate;
    public ushort Align, Bits, ExtraSize;
}

static class Native
{
    [DllImport("user32.dll")]
    public static extern uint GetWindowThreadProcessId(IntPtr hwnd, out uint pid);

    public delegate bool EnumProc(IntPtr hwnd, IntPtr param);
    [DllImport("user32.dll")]
    public static extern bool EnumChildWindows(IntPtr parent, EnumProc callback, IntPtr param);
    [DllImport("user32.dll")] public static extern bool EnumWindows(EnumProc callback, IntPtr param);
    [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
    [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h);
    [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int cmd);
    [DllImport("user32.dll")] public static extern IntPtr GetWindow(IntPtr h, uint cmd);
    [DllImport("user32.dll")] public static extern long GetWindowLongPtr(IntPtr h, int index);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetWindowText(IntPtr h, System.Text.StringBuilder s, int max);

    public struct PowerThrottling { public uint Version, ControlMask, StateMask; }
    [DllImport("kernel32.dll")] public static extern IntPtr OpenProcess(uint access, bool inherit, int pid);
    [DllImport("kernel32.dll")] public static extern bool SetProcessInformation(IntPtr h, int infoClass, ref PowerThrottling info, int size);
    [DllImport("kernel32.dll")] public static extern bool CloseHandle(IntPtr h);

    [DllImport("Mmdevapi.dll", ExactSpelling = true, PreserveSig = false)]
    static extern void ActivateAudioInterfaceAsync(
        [MarshalAs(UnmanagedType.LPWStr)] string path,
        [MarshalAs(UnmanagedType.LPStruct)] Guid riid,
        IntPtr activationParams,
        IActivateAudioInterfaceCompletionHandler handler,
        out IActivateAudioInterfaceAsyncOperation op);

    public static IAudioClient ActivateProcessLoopback(uint pid, bool excluir)
    {
        // AUDIOCLIENT_ACTIVATION_PARAMS: tipo PROCESS_LOOPBACK (1), pid,
        // modo INCLUDE_TARGET_PROCESS_TREE (0) ou EXCLUDE_TARGET_PROCESS_TREE (1)
        IntPtr p = Marshal.AllocHGlobal(12);
        Marshal.WriteInt32(p, 0, 1);
        Marshal.WriteInt32(p, 4, (int)pid);
        Marshal.WriteInt32(p, 8, excluir ? 1 : 0);
        // PROPVARIANT do tipo VT_BLOB (65) apontando para os parametros acima
        IntPtr pv = Marshal.AllocHGlobal(24);
        for (int i = 0; i < 24; i += 4) Marshal.WriteInt32(pv, i, 0);
        Marshal.WriteInt16(pv, 0, 65);
        Marshal.WriteInt32(pv, 8, 12);
        Marshal.WriteIntPtr(pv, 16, p);

        var done = new Completion();
        ActivateAudioInterfaceAsync(@"VAD\Process_Loopback", typeof(IAudioClient).GUID, pv, done, out var op);
        done.Signal.Wait();
        op.GetActivateResult(out int hr, out var iface);
        Marshal.ThrowExceptionForHR(hr);
        return (IAudioClient)iface;
    }

    [ComVisible(true)]
    sealed class Completion : IActivateAudioInterfaceCompletionHandler, IAgileObject
    {
        public readonly ManualResetEventSlim Signal = new();
        public void ActivateCompleted(IActivateAudioInterfaceAsyncOperation op) => Signal.Set();
    }
}

[ComImport, Guid("41D949AB-9862-444A-80F6-C261334DA5EB"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IActivateAudioInterfaceCompletionHandler
{
    void ActivateCompleted(IActivateAudioInterfaceAsyncOperation op);
}

[ComImport, Guid("72A22D78-CDE4-431D-B8CC-843A71199B6D"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IActivateAudioInterfaceAsyncOperation
{
    void GetActivateResult(out int hr, [MarshalAs(UnmanagedType.IUnknown)] out object iface);
}

[ComImport, Guid("94ea2b94-e9cc-49e0-c0ff-ee64ca8f5b90"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IAgileObject { }

[ComImport, Guid("1CB9AD4C-DBFA-4c32-B178-C2F568A703B2"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IAudioClient
{
    void Initialize(int shareMode, uint flags, long bufferDuration, long periodicity, IntPtr format, IntPtr sessionGuid);
    void GetBufferSize(out uint frames);
    void GetStreamLatency(out long latency);
    void GetCurrentPadding(out uint frames);
    [PreserveSig] int IsFormatSupported(int shareMode, IntPtr format, out IntPtr closest);
    void GetMixFormat(out IntPtr format);
    void GetDevicePeriod(out long defaultPeriod, out long minimumPeriod);
    void Start();
    void Stop();
    void Reset();
    void SetEventHandle(IntPtr handle);
    void GetService([MarshalAs(UnmanagedType.LPStruct)] Guid riid, [MarshalAs(UnmanagedType.IUnknown)] out object service);
}

[ComImport, Guid("C8ADBD64-E71E-48a0-A4DE-185C395CD317"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IAudioCaptureClient
{
    void GetBuffer(out IntPtr data, out uint frames, out uint flags, out ulong devicePosition, out ulong qpcPosition);
    void ReleaseBuffer(uint frames);
    void GetNextPacketSize(out uint frames);
}
