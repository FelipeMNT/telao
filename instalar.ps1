# Copia o Telao empacotado (dist\Telao-win32-x64) para C:\Telao, que fica no SSD,
# e cria atalhos na Area de Trabalho e no Menu Iniciar. Rodar de novo atualiza.
# Uso: powershell -ExecutionPolicy Bypass -File instalar.ps1   (depois do empacotar.ps1)
$ErrorActionPreference = 'Stop'
$origem = Join-Path $PSScriptRoot 'dist\Telao-win32-x64'
$destino = 'C:\Telao'
if (-not (Test-Path "$origem\Telao.exe")) { throw 'Rode o empacotar.ps1 antes.' }
if (Get-Process Telao -ErrorAction SilentlyContinue) { throw 'Feche o Telao antes de instalar.' }

robocopy $origem $destino /MIR /NFL /NDL /NJH /NJS /NP | Out-Null
if ($LASTEXITCODE -ge 8) { throw "falhou a copia (robocopy $LASTEXITCODE)" }

$shell = New-Object -ComObject WScript.Shell
$menu = Join-Path ([Environment]::GetFolderPath('Programs')) 'Telao.lnk'
foreach ($lnk in (Join-Path ([Environment]::GetFolderPath('Desktop')) 'Telao.lnk'), $menu) {
  $a = $shell.CreateShortcut($lnk)
  $a.TargetPath = "$destino\Telao.exe"
  $a.WorkingDirectory = $destino
  $a.IconLocation = "$destino\Telao.exe,0"
  $a.Save()
}
"instalado em $destino (atalhos na Area de Trabalho e no Menu Iniciar)"
