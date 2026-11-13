' Abre o Telao sem janela de terminal (usado pela tecla do Ulanzi).
' Prefere a versao instalada no SSD (C:\Telao, via instalar.ps1); sem ela, abre a de desenvolvimento.
Set sh = CreateObject("WScript.Shell")
Set fs = CreateObject("Scripting.FileSystemObject")
If fs.FileExists("C:\Telao\Telao.exe") Then
  sh.CurrentDirectory = "C:\Telao"
  sh.Run """C:\Telao\Telao.exe""", 1, False
Else
  sh.CurrentDirectory = fs.GetParentFolderName(WScript.ScriptFullName)
  sh.Run "cmd /c npm --prefix app start", 0, False
End If
