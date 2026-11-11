' Abre o Telão sem deixar a janela preta do terminal na tela (para a tecla do Ulanzi).
Set sh = CreateObject("WScript.Shell")
pasta = CreateObject("Scripting.FileSystemObject").GetParentFolderName(WScript.ScriptFullName)
sh.CurrentDirectory = pasta
sh.Run "cmd /c npm --prefix app start", 0, False
