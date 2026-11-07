@echo off
rem Abre o Telao. Na primeira vez compila a captura de audio e instala o Electron.
cd /d "%~dp0"
if not exist bin-audio\telao-audio.exe (
  echo Preparando a captura de audio...
  dotnet build audio -c Release -o bin-audio || goto erro
)
if not exist app\node_modules\electron (
  echo Instalando o Electron...
  call npm --prefix app install || goto erro
)
start "" /b cmd /c "npm --prefix app start"
exit /b 0
:erro
echo.
echo Deu erro na preparacao. Confira se o .NET 9 SDK e o Node estao instalados.
pause
