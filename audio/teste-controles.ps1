# Prova o controle virtual: liga um, manda um estado, le de volta pelo XInput (o que os jogos usam),
# confere que ele solta sozinho sem noticia e que some quando o programa fecha.
# Sem -Botoes usa so valores dentro da zona morta, que nao mexem em jogo aberto.
# Uso: powershell -ExecutionPolicy Bypass -File teste-controles.ps1 [-Botoes] [-Exe caminho]
param([switch]$Botoes, [string]$Exe = "$PSScriptRoot\..\bin-audio\telao-audio.exe")
$ErrorActionPreference = 'Stop'
Add-Type @'
using System.Runtime.InteropServices;
public static class X {
  public struct Estado { public uint Pacote; public ushort B; public byte LT, RT; public short LX, LY, RX, RY; }
  [DllImport("xinput1_4.dll")] public static extern int XInputGetState(int i, out Estado e);
  public static string Ler(int i) { Estado e; return XInputGetState(i, out e) != 0 ? "fora" :
    string.Join(" ", new object[] { e.B, e.LT, e.RT, e.LX, e.LY, e.RX, e.RY }); }
}
'@
function Assert-Igual($nome, $veio, $quero) { if ($veio -ne $quero) { throw "FALHOU ${nome}: veio '$veio', esperava '$quero'" }; "ok  $nome ($veio)" }
$antes = 0..3 | ForEach-Object { [X]::Ler($_) }
$i = New-Object Diagnostics.ProcessStartInfo $Exe, '--controles'
$i.UseShellExecute = $false; $i.RedirectStandardInput = $true; $i.RedirectStandardOutput = $true
$p = [Diagnostics.Process]::Start($i)
try {
  Assert-Igual 'abre' $p.StandardOutput.ReadLine() 'pronto'
  $p.StandardInput.WriteLine('') # o PowerShell 5 poe um BOM na primeira linha
  $p.StandardInput.WriteLine('+ 0')
  foreach ($t in 1..50) { # o Windows leva um tempo para reconhecer
    $slot = 0..3 | Where-Object { $antes[$_] -eq 'fora' -and [X]::Ler($_) -ne 'fora' } | Select-Object -First 1
    if ($null -ne $slot) { break }; Start-Sleep -Milliseconds 100
  }
  if ($null -eq $slot) { throw 'FALHOU: nenhum controle novo apareceu no XInput' }
  "ok  apareceu no slot $slot"
  Start-Sleep -Milliseconds 400
  Assert-Igual 'nasce parado' ([X]::Ler($slot)) '0 0 0 0 0 0 0'
  $b = if ($Botoes) { 0xF3FF } else { 0 }
  $p.StandardInput.WriteLine("0 $b 5 9 1000 -1100 1200 -1300"); Start-Sleep -Milliseconds 60
  Assert-Igual 'estado chega' ([X]::Ler($slot)) "$b 5 9 1000 -1100 1200 -1300"
  $p.StandardInput.WriteLine('0 lixo 1 2 3 4 5 6'); $p.StandardInput.WriteLine('9 1 1 1 1 1 1 1'); Start-Sleep -Milliseconds 60
  Assert-Igual 'ignora lixo' ([X]::Ler($slot)) "$b 5 9 1000 -1100 1200 -1300"
  Start-Sleep -Milliseconds 1000
  Assert-Igual 'solta sozinho' ([X]::Ler($slot)) '0 0 0 0 0 0 0'
  $p.StandardInput.Close(); [void]$p.WaitForExit(3000); Start-Sleep -Milliseconds 700
  Assert-Igual 'some ao fechar' ([X]::Ler($slot)) 'fora'
} finally { if (-not $p.HasExited) { $p.Kill() } }
