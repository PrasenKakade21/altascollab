Set fso = CreateObject("Scripting.FileSystemObject")
trayDir = fso.GetParentFolderName(WScript.ScriptFullName)
psScript = trayDir & "\relaygrid-tray.ps1"
Set shell = CreateObject("WScript.Shell")
shell.Run "powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File """ & psScript & """", 0, False
