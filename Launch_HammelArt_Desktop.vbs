Set fso = CreateObject("Scripting.FileSystemObject")
Set sh = CreateObject("WScript.Shell")
appDir = fso.GetParentFolderName(WScript.ScriptFullName)
sh.CurrentDirectory = appDir
pyw = fso.BuildPath(appDir, "python_runtime\pythonw.exe")
bootPs = fso.BuildPath(appDir, "scripts\bootstrap_runtime.ps1")
appPy = fso.BuildPath(appDir, "app_desktop.py")
setupBat = fso.BuildPath(appDir, "Setup_HammelArt.bat")
needsSetup = Not fso.FileExists(pyw)
If Not needsSetup And fso.FileExists(bootPs) Then
    chk = sh.Run("powershell -NoProfile -ExecutionPolicy Bypass -File """ & bootPs & """ -CheckOnly", 0, True)
    If chk <> 0 Then needsSetup = True
End If
If needsSetup Then
    rc = sh.Run("""" & setupBat & """ --no-pause", 1, True)
    If rc = 0 Then
        sh.Run """" & pyw & """ """ & appPy & """", 1, False
    End If
Else
    sh.Run """" & pyw & """ """ & appPy & """", 1, False
End If
