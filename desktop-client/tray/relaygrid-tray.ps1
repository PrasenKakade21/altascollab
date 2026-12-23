# AltasCollab Bridge — Lightweight Native Windows System Tray App
# Zero external dependencies (built-in .NET Windows Forms + Drawing).

Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing

# Single-instance guard
$createdNew = $false
$mutex = New-Object System.Threading.Mutex($true, "Local\RelayGridBridgeTrayApp", [ref]$createdNew)
if (-not $createdNew) {
    exit 0
}

$TrayDir     = Split-Path -Parent $MyInvocation.MyCommand.Path
$ClientDir   = Split-Path -Parent $TrayDir
$ProjectDir  = Split-Path -Parent $ClientDir
$IconsDir    = Join-Path $TrayDir "icons"
$ConfigPath  = Join-Path $TrayDir "config.json"
$LogPath     = Join-Path $TrayDir "bridge.log"
$VbsPath     = Join-Path $TrayDir "RelayGridTray.vbs"
$StartupDir  = [Environment]::GetFolderPath("Startup")
$StartupLnk  = Join-Path $StartupDir "AltasCollab Bridge.lnk"

function Load-Config {
    if (-not (Test-Path $ConfigPath)) {
        $example = Join-Path $TrayDir "config.example.json"
        if (Test-Path $example) { Copy-Item $example $ConfigPath }
    }
    return (Get-Content $ConfigPath -Raw -Encoding UTF8 | ConvertFrom-Json)
}

function Save-Config($cfg) {
    # Windows PowerShell's "-Encoding UTF8" adds a BOM, which JSON.parse in wait-for-ping.ts rejects
    $json = $cfg | ConvertTo-Json -Depth 4
    [System.IO.File]::WriteAllText($ConfigPath, $json, (New-Object System.Text.UTF8Encoding($false)))
}

$script:Config = Load-Config
$script:BridgeProc = $null

function Write-TrayLog([string]$msg) {
    $ts = (Get-Date).ToString("yyyy-MM-dd HH:mm:ss")
    Add-Content -Path $LogPath -Value "[$ts] [tray] $msg" -ErrorAction SilentlyContinue
}

# Load real 32x32 .ico files (reliable on Windows 10/11 HiDPI, never GC-invalidated)
function Get-RelayGridIcon([string]$state) {
    $icoFile = Join-Path $IconsDir "relaygrid-$state.ico"
    if (Test-Path $icoFile) {
        return New-Object System.Drawing.Icon($icoFile)
    }
    $fallback = Join-Path $IconsDir "relaygrid.ico"
    if (Test-Path $fallback) {
        return New-Object System.Drawing.Icon($fallback)
    }
    return [System.Drawing.SystemIcons]::Application
}

$iconRunning = Get-RelayGridIcon "running"
$iconIdle    = Get-RelayGridIcon "idle"
$iconStopped = Get-RelayGridIcon "stopped"

# Create NotifyIcon
$notify = New-Object System.Windows.Forms.NotifyIcon
$notify.Icon = $iconIdle
$notify.Text = "AltasCollab Bridge — Starting..."
$notify.Visible = $true

function Show-Toast([string]$title, [string]$message, [System.Windows.Forms.ToolTipIcon]$icon = [System.Windows.Forms.ToolTipIcon]::Info) {
    $notify.BalloonTipTitle = $title
    $notify.BalloonTipText  = $message
    $notify.BalloonTipIcon  = $icon
    $notify.ShowBalloonTip(3000)
}

function Stop-Bridge {
    if ($script:BridgeProc -and -not $script:BridgeProc.HasExited) {
        try {
            Write-TrayLog "Stopping bridge PID $($script:BridgeProc.Id)"
            $script:BridgeProc.Kill()
            $script:BridgeProc.WaitForExit(2000) | Out-Null
        } catch {}
    }
    $script:BridgeProc = $null
}

function Start-Bridge {
    Stop-Bridge
    $script:Config = Load-Config

    $bunExe = $script:Config.bunPath
    if (-not $bunExe -or -not (Test-Path $bunExe)) {
        $cmd = Get-Command bun -ErrorAction SilentlyContinue
        if ($cmd) { $bunExe = $cmd.Source } else { $bunExe = "bun.exe" }
    }

    $bridgeScript = Join-Path $ClientDir "bridge\agent-bridge.ts"
    $psi = New-Object System.Diagnostics.ProcessStartInfo
    $psi.FileName = $bunExe
    $psi.Arguments = "run `"$bridgeScript`""
    $psi.WorkingDirectory = $ProjectDir
    $psi.UseShellExecute = $false
    $psi.CreateNoWindow = $true
    $psi.RedirectStandardOutput = $true
    $psi.RedirectStandardError = $true

    $psi.EnvironmentVariables["BRIDGE_PORT"] = [string]$script:Config.port
    $psi.EnvironmentVariables["BRIDGE_MODE"] = [string]$script:Config.bridgeMode
    $psi.EnvironmentVariables["RELAYGRID_WEBHOOK_SECRET"] = [string]$script:Config.webhookSecret
    $psi.EnvironmentVariables["RELAYGRID_API_KEY"] = [string]$script:Config.apiKey
    $psi.EnvironmentVariables["RELAYGRID_API_URL"] = [string]$script:Config.appUrl
    if ($script:Config.antigravityModel) {
        $psi.EnvironmentVariables["ANTIGRAVITY_MODEL"] = [string]$script:Config.antigravityModel
    }

    try {
        $proc = New-Object System.Diagnostics.Process
        $proc.StartInfo = $psi
        $proc.EnableRaisingEvents = $true

        $outHandler = {
            if ($EventArgs.Data) {
                Add-Content -Path $Event.MessageData -Value $EventArgs.Data -ErrorAction SilentlyContinue
            }
        }
        Register-ObjectEvent -InputObject $proc -EventName OutputDataReceived -Action $outHandler -MessageData $LogPath | Out-Null
        Register-ObjectEvent -InputObject $proc -EventName ErrorDataReceived  -Action $outHandler -MessageData $LogPath | Out-Null

        $proc.Start() | Out-Null
        $proc.BeginOutputReadLine()
        $proc.BeginErrorReadLine()
        $script:BridgeProc = $proc
        Write-TrayLog "Started bridge PID $($proc.Id) (mode: $($script:Config.bridgeMode), port: $($script:Config.port))"
    } catch {
        Write-TrayLog "Failed to start bridge: $($_.Exception.Message)"
        Show-Toast "AltasCollab Bridge Error" $_.Exception.Message ([System.Windows.Forms.ToolTipIcon]::Error)
    }
}

function Run-Tailscale([string]$arguments) {
    $tsExe = $script:Config.tailscalePath
    if (-not $tsExe -or -not (Test-Path $tsExe)) { $tsExe = "tailscale.exe" }
    $psi = New-Object System.Diagnostics.ProcessStartInfo
    $psi.FileName = $tsExe
    $psi.Arguments = $arguments
    $psi.UseShellExecute = $false
    $psi.CreateNoWindow = $true
    $psi.RedirectStandardOutput = $true
    $psi.RedirectStandardError = $true
    $p = [System.Diagnostics.Process]::Start($psi)
    $out = $p.StandardOutput.ReadToEnd() + $p.StandardError.ReadToEnd()
    $p.WaitForExit(8000) | Out-Null
    Write-TrayLog "tailscale $arguments -> $($out.Trim())"
    return $out.Trim()
}

function Set-StartupShortcut([bool]$enable) {
    if ($enable) {
        $wsh = New-Object -ComObject WScript.Shell
        $sc = $wsh.CreateShortcut($StartupLnk)
        $sc.TargetPath = "wscript.exe"
        $sc.Arguments = "`"$VbsPath`""
        $sc.WorkingDirectory = $ClientDir
        $sc.IconLocation = (Join-Path $IconsDir "relaygrid.ico")
        $sc.Description = "AltasCollab Local Agent Bridge"
        $sc.Save()
    } else {
        if (Test-Path $StartupLnk) { Remove-Item $StartupLnk -Force -ErrorAction SilentlyContinue }
    }
}

# Build Context Menu
$menu = New-Object System.Windows.Forms.ContextMenuStrip

$miStatus = New-Object System.Windows.Forms.ToolStripMenuItem("AltasCollab Bridge — Checking...")
$miStatus.Enabled = $false

$miOpen = New-Object System.Windows.Forms.ToolStripMenuItem("Open AltasCollab Web App")
$miOpen.Font = New-Object System.Drawing.Font($miOpen.Font, [System.Drawing.FontStyle]::Bold)
$miOpen.Add_Click({ Start-Process $script:Config.appUrl })

# Mode submenu
$miMode = New-Object System.Windows.Forms.ToolStripMenuItem("Bridge Mode")
$miModeQueue = New-Object System.Windows.Forms.ToolStripMenuItem("Queue (Single Persistent Agent)")
$miModeAuto  = New-Object System.Windows.Forms.ToolStripMenuItem("Auto (Reuse Listener, Else New Chat)")
$miModeNew   = New-Object System.Windows.Forms.ToolStripMenuItem("Always Spawn New Chat")

function Sync-ModeChecks {
    $m = [string]$script:Config.bridgeMode
    $miModeQueue.Checked = ($m -eq "queue")
    $miModeAuto.Checked  = ($m -eq "auto")
    $miModeNew.Checked   = ($m -eq "antigravity")
}

function Switch-Mode([string]$newMode) {
    $script:Config.bridgeMode = $newMode
    Save-Config $script:Config
    Sync-ModeChecks
    Start-Bridge
    Show-Toast "AltasCollab Mode Changed" "Bridge restarted in '$newMode' mode."
}

$miModeQueue.Add_Click({ Switch-Mode "queue" })
$miModeAuto.Add_Click({ Switch-Mode "auto" })
$miModeNew.Add_Click({ Switch-Mode "antigravity" })
$miMode.DropDownItems.AddRange(@($miModeQueue, $miModeAuto, $miModeNew))
Sync-ModeChecks

$miRestart = New-Object System.Windows.Forms.ToolStripMenuItem("Restart Bridge")
$miRestart.Add_Click({
    Start-Bridge
    Show-Toast "AltasCollab Bridge" "Bridge restarted on port $($script:Config.port)."
})

$miStop = New-Object System.Windows.Forms.ToolStripMenuItem("Stop Bridge")
$miStop.Add_Click({
    Stop-Bridge
    $notify.Icon = $iconStopped
    $notify.Text = "AltasCollab Bridge — Stopped"
    $miStatus.Text = "Bridge: Stopped"
    Show-Toast "AltasCollab Bridge" "Local bridge stopped."
})

# Tailscale Funnel submenu
$miFunnel = New-Object System.Windows.Forms.ToolStripMenuItem("Tailscale Funnel")
$miFunnelOn = New-Object System.Windows.Forms.ToolStripMenuItem("Enable Funnel (Port $($script:Config.port))")
$miFunnelOn.Add_Click({
    Run-Tailscale "funnel --bg http://127.0.0.1:$($script:Config.port)" | Out-Null
    Show-Toast "Tailscale Funnel Enabled" "Public HTTPS proxy active."
})
$miFunnelOff = New-Object System.Windows.Forms.ToolStripMenuItem("Disable Funnel")
$miFunnelOff.Add_Click({
    Run-Tailscale "funnel --https=443 off" | Out-Null
    Show-Toast "Tailscale Funnel Disabled" "Public HTTPS proxy turned off."
})
$miFunnel.DropDownItems.AddRange(@($miFunnelOn, $miFunnelOff))

$miCopyUrl = New-Object System.Windows.Forms.ToolStripMenuItem("Copy Webhook URL")
$miCopyUrl.Add_Click({
    [System.Windows.Forms.Clipboard]::SetText([string]$script:Config.webhookUrl)
    Show-Toast "Copied Webhook URL" $script:Config.webhookUrl
})

$miLog = New-Object System.Windows.Forms.ToolStripMenuItem("View Bridge Log")
$miLog.Add_Click({
    if (-not (Test-Path $LogPath)) { New-Item -ItemType File -Path $LogPath -Force | Out-Null }
    Start-Process notepad.exe $LogPath
})

$miConfig = New-Object System.Windows.Forms.ToolStripMenuItem("Edit Config (config.json)")
$miConfig.Add_Click({ Start-Process notepad.exe $ConfigPath })

$miStartup = New-Object System.Windows.Forms.ToolStripMenuItem("Start with Windows")
$miStartup.CheckOnClick = $true
$miStartup.Checked = (Test-Path $StartupLnk)
$miStartup.Add_Click({
    Set-StartupShortcut $miStartup.Checked
    if ($miStartup.Checked) {
        Show-Toast "Auto-Start Enabled" "AltasCollab Bridge will launch automatically when Windows starts."
    } else {
        Show-Toast "Auto-Start Disabled" "Removed from Windows Startup."
    }
})

$miExit = New-Object System.Windows.Forms.ToolStripMenuItem("Exit")
$miExit.Add_Click({
    $timer.Stop()
    Stop-Bridge
    $notify.Visible = $false
    $notify.Dispose()
    [System.Windows.Forms.Application]::Exit()
})

$menu.Items.Add($miStatus) | Out-Null
$menu.Items.Add((New-Object System.Windows.Forms.ToolStripSeparator)) | Out-Null
$menu.Items.Add($miOpen) | Out-Null
$menu.Items.Add($miCopyUrl) | Out-Null
$menu.Items.Add((New-Object System.Windows.Forms.ToolStripSeparator)) | Out-Null
$menu.Items.Add($miMode) | Out-Null
$menu.Items.Add($miRestart) | Out-Null
$menu.Items.Add($miStop) | Out-Null
$menu.Items.Add($miFunnel) | Out-Null
$menu.Items.Add((New-Object System.Windows.Forms.ToolStripSeparator)) | Out-Null
$menu.Items.Add($miLog) | Out-Null
$menu.Items.Add($miConfig) | Out-Null
$menu.Items.Add($miStartup) | Out-Null
$menu.Items.Add((New-Object System.Windows.Forms.ToolStripSeparator)) | Out-Null
$menu.Items.Add($miExit) | Out-Null

$notify.ContextMenuStrip = $menu
$notify.Add_DoubleClick({ Start-Process $script:Config.appUrl })

# Health check poller (every 5 seconds)
$timer = New-Object System.Windows.Forms.Timer
$timer.Interval = 5000
$timer.Add_Tick({
    try {
        $resp = Invoke-RestMethod -Uri "http://127.0.0.1:$($script:Config.port)/health" -TimeoutSec 2 -ErrorAction Stop
        $mode = if ($resp.mode) { $resp.mode } else { $script:Config.bridgeMode }
        $listeners = if ($null -ne $resp.listeners) { $resp.listeners } else { 0 }
        $queued = if ($null -ne $resp.queued) { $resp.queued } else { 0 }
        $miStatus.Text = "Bridge: Running ($mode | $listeners listener | $queued queued)"
        $tip = "AltasCollab Bridge: $mode ($listeners listener, $queued queued)"
        if ($tip.Length -gt 63) { $tip = $tip.Substring(0, 63) }
        $notify.Text = $tip
        $notify.Icon = if ($listeners -gt 0 -or $mode -ne "queue") { $iconRunning } else { $iconIdle }
    } catch {
        $miStatus.Text = "Bridge: Stopped"
        $notify.Text = "AltasCollab Bridge — Stopped"
        $notify.Icon = $iconStopped
    }
})

# Boot!
Write-TrayLog "AltasCollab Tray App starting..."
Start-Bridge
if ($script:Config.autoEnableFunnel) {
    Run-Tailscale "funnel --bg http://127.0.0.1:$($script:Config.port)" | Out-Null
}
$timer.Start()
Show-Toast "AltasCollab Bridge Ready" "Running in '$($script:Config.bridgeMode)' mode on port $($script:Config.port)."

[System.Windows.Forms.Application]::Run()
$mutex.ReleaseMutex()
$mutex.Dispose()
