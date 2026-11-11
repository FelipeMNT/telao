# Gera dist\Telao.zip para mandar a outra pessoa: Telao.exe + programa de audio com .NET embutido.
# Uso: powershell -ExecutionPolicy Bypass -File empacotar.ps1
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot

dotnet publish audio -c Release -r win-x64 --self-contained -p:PublishSingleFile=true `
  -p:EnableCompressionInSingleFile=true -p:DebugType=none -o dist\audio
if ($LASTEXITCODE) { throw 'falhou o dotnet publish' }

npm --prefix app install
npx --prefix app electron-packager app Telao --platform=win32 --arch=x64 --asar --overwrite --out=dist --icon=app\icone.ico `
  --extra-resource=dist\audio\telao-audio.exe --win32metadata.ProductName=Telao --win32metadata.FileDescription=Telao
if ($LASTEXITCODE) { throw 'falhou o electron-packager' }

Copy-Item LEIA-ME.txt dist\Telao-win32-x64\
Add-Type -AssemblyName System.IO.Compression.FileSystem
Remove-Item dist\Telao.zip -ErrorAction SilentlyContinue
[IO.Compression.ZipFile]::CreateFromDirectory("$PWD\dist\Telao-win32-x64", "$PWD\dist\Telao.zip", 'Optimal', $true)
'pronto: ' + (Resolve-Path dist\Telao.zip) + ('  ({0:N0} MB)' -f ((Get-Item dist\Telao.zip).Length / 1MB))
