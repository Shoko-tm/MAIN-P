<#
.SYNOPSIS
Starts the EGE-2026 FIPI Prep Platform on a single port (default :8000)
and exposes a public HTTPS link via Cloudflare Tunnel for classroom QR sharing.

.EXAMPLE
.\start-demo.ps1              # Start FastAPI + public HTTPS Cloudflare Tunnel
.\start-demo.ps1 -Offline     # Start 100% offline local + LAN server (no internet needed)
.\start-demo.ps1 -Rebuild     # Rebuild frontend/dist before starting
#>

param(
    [int]$Port = 8000,
    [switch]$Offline,
    [switch]$Rebuild,
    [ValidateSet("auto", "quic", "http2")]
    [string]$Protocol = "auto"
)

$ErrorActionPreference = "Stop"
$RootDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$BackendDir = Join-Path $RootDir "backend"
$FrontendDir = Join-Path $RootDir "frontend"
$DistIndex = Join-Path $FrontendDir "dist\index.html"
$UvicornExe = Join-Path $BackendDir ".venv\Scripts\uvicorn.exe"

if (-not (Test-Path $UvicornExe)) {
    throw "Backend virtualenv not found at $UvicornExe. Run backend setup first."
}

if ($Rebuild -or -not (Test-Path $DistIndex)) {
    Write-Host "[1/3] Building frontend production bundle (offline KaTeX)..." -ForegroundColor Cyan
    Push-Location $FrontendDir
    try {
        npm run build
        if ($LASTEXITCODE -ne 0) {
            throw "Frontend build failed with exit code $LASTEXITCODE"
        }
    } finally {
        Pop-Location
    }
}

$StartedServer = $null
$ExistingListener = Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue

if ($ExistingListener) {
    Write-Host "[2/3] FastAPI server is already running on port $Port." -ForegroundColor Yellow
} else {
    Write-Host "[2/3] Starting unified FastAPI server on port $Port..." -ForegroundColor Cyan
    $StartedServer = Start-Process -FilePath $UvicornExe `
        -ArgumentList "app.main:app", "--host", "0.0.0.0", "--port", "$Port" `
        -WorkingDirectory $BackendDir `
        -PassThru `
        -NoNewWindow

    $Ready = $false
    for ($i = 0; $i -lt 30; $i++) {
        Start-Sleep -Milliseconds 500
        try {
            $resp = Invoke-WebRequest -Uri "http://127.0.0.1:$Port/api/v1/subjects" -UseBasicParsing -TimeoutSec 2
            if ($resp.StatusCode -eq 200) {
                $Ready = $true
                break
            }
        } catch {
            # still starting
        }
    }
    if (-not $Ready) {
        if ($StartedServer -and -not $StartedServer.HasExited) {
            Stop-Process -Id $StartedServer.Id -Force -ErrorAction SilentlyContinue
        }
        throw "FastAPI server did not become ready on http://127.0.0.1:$Port within 15s."
    }
}

$LanIp = (Get-NetIPAddress -AddressFamily IPv4 -ErrorAction SilentlyContinue |
    Where-Object {
        $_.IPAddress -notlike "127.*" -and
        $_.IPAddress -notlike "169.254.*" -and
        $_.IPAddress -notlike "198.18.*" -and
        $_.PrefixOrigin -ne "WellKnown" -and
        $_.InterfaceAlias -notmatch "Radmin|Hamachi|Tailscale|ZeroTier|WireGuard|OpenVPN|tun|TAP|WSL|Hyper-V|vEthernet|VMware|VirtualBox|Loopback"
    } |
    Select-Object -First 1 -ExpandProperty IPAddress)

Write-Host ""
Write-Host "==========================================================" -ForegroundColor Green
Write-Host "  Local URL  : http://127.0.0.1:$Port" -ForegroundColor Green
if ($LanIp) {
    Write-Host "  Wi-Fi LAN  : http://${LanIp}:$Port" -ForegroundColor Green
}
Write-Host "  Swagger    : http://127.0.0.1:$Port/docs" -ForegroundColor Green
Write-Host "  Admin      : http://127.0.0.1:$Port/admin (admin@example.com / admin123)" -ForegroundColor Green
Write-Host "==========================================================" -ForegroundColor Green

try {
    if ($Offline) {
        Write-Host ""
        Write-Host "Running in 100% OFFLINE mode. Press Ctrl+C to stop." -ForegroundColor Cyan
        while ($true) {
            Start-Sleep -Seconds 2
            if ($StartedServer -and $StartedServer.HasExited) {
                Write-Host "FastAPI server exited unexpectedly." -ForegroundColor Red
                break
            }
        }
    } else {
        $Cloudflared = (Get-Command cloudflared -ErrorAction SilentlyContinue | Select-Object -ExpandProperty Source)
        if (-not $Cloudflared) {
            foreach ($cand in @(
                "C:\Program Files (x86)\cloudflared\cloudflared.exe",
                "C:\Program Files\cloudflared\cloudflared.exe",
                "$env:LOCALAPPDATA\Microsoft\WinGet\Links\cloudflared.exe"
            )) {
                if (Test-Path $cand) {
                    $Cloudflared = $cand
                    break
                }
            }
        }

        if (-not $Cloudflared) {
            Write-Host ""
            Write-Host "[!] cloudflared is not installed. Install it once with:" -ForegroundColor Red
            Write-Host "    winget install --id Cloudflare.cloudflared -e" -ForegroundColor Yellow
            Write-Host "    Or run offline mode: .\start-demo.ps1 -Offline" -ForegroundColor Yellow
            exit 1
        }

        Write-Host ""
        Write-Host "[3/3] Opening public HTTPS Cloudflare Tunnel (protocol: $Protocol)..." -ForegroundColor Cyan
        Write-Host "TIP: Open the https://*.trycloudflare.com link below in your browser so" -ForegroundColor Yellow
        Write-Host "     Variant QR codes automatically use the public HTTPS URL!" -ForegroundColor Yellow
        Write-Host "     Press Ctrl+C to stop the tunnel and server." -ForegroundColor DarkGray
        Write-Host ""

        & $Cloudflared tunnel --url "http://127.0.0.1:$Port" --protocol $Protocol --no-autoupdate
    }
} finally {
    if ($StartedServer -and -not $StartedServer.HasExited) {
        Write-Host "`nStopping FastAPI server (PID $($StartedServer.Id))..." -ForegroundColor Yellow
        Stop-Process -Id $StartedServer.Id -Force -ErrorAction SilentlyContinue
    }
}
