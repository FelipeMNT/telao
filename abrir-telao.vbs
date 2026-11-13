' Tecla do Ulanzi: abre o Telao sem janela de terminal e ja transmite a tela cheia
' (mesma sala, senha e qualidade da ultima vez; o link vai para a area de transferencia).
' Prefere a versao instalada no SSD (C:\Telao, via instalar.ps1); sem ela, abre a de desenvolvimento.
Set sh = CreateObject("WScript.Shell")
Set fs = CreateObject("Scripting.FileSystemObject")
If fs.FileExists("C:\Telao\Telao.exe") Then
  sh.CurrentDirectory = "C:\Telao"
  sh.Run """C:\Telao\Telao.exe"" --tela-cheia", 1, False
Else
  sh.CurrentDirectory = fs.GetParentFolderName(WScript.ScriptFullName)
  sh.Run "cmd /c npm --prefix app start -- --tela-cheia", 0, False
End If
