# ResinForge 3D - Servidor Local Embutido (Zero Dependencias - Windows PowerShell 5.1+)
param([switch]$NoBrowser)
$ErrorActionPreference = "Stop"

$distDir = Join-Path $PSScriptRoot "dist"
if (-not (Test-Path (Join-Path $distDir "index.html"))) {
    Write-Host "ERRO: Pasta 'dist' nao encontrada em $distDir" -ForegroundColor Red
    Read-Host "Pressione Enter para sair"
    exit 1
}

# Verifica rapidamente (100ms) se ja existe uma instancia rodando na porta 5178
try {
    $tcp = New-Object System.Net.Sockets.TcpClient
    $iar = $tcp.BeginConnect("127.0.0.1", 5178, $null, $null)
    if ($iar.AsyncWaitHandle.WaitOne(120, $false) -and $tcp.Connected) {
        $tcp.Close()
        $resp = Invoke-WebRequest -Uri "http://127.0.0.1:5178/__resinforge_ping" -UseBasicParsing -TimeoutSec 2 -ErrorAction Stop
        if ($resp.Content -eq "RESINFORGE_OK") {
            Write-Host "ResinForge 3D ja esta aberto! Abrindo no navegador..." -ForegroundColor Green
            if (-not $NoBrowser) { Start-Process "http://127.0.0.1:5178/" }
            exit 0
        }
    } else {
        $tcp.Close()
    }
} catch {}

# Escolhe a primeira porta livre entre 5178 e 5190
$listener = $null
$port = 5178
foreach ($p in 5178..5190) {
    $l = New-Object System.Net.HttpListener
    $l.Prefixes.Add("http://127.0.0.1:$p/")
    try {
        $l.Start()
        $listener = $l
        $port = $p
        break
    } catch {
        try { $l.Close() } catch {}
    }
}

if ($null -eq $listener) {
    Write-Host "Nao foi possivel abrir uma porta local (5178-5190). Feche outros programas e tente novamente." -ForegroundColor Red
    Read-Host "Pressione Enter para sair"
    exit 1
}

$url = "http://127.0.0.1:$port/"

$mimeTypes = @{
    ".html" = "text/html; charset=utf-8"
    ".js"   = "application/javascript; charset=utf-8"
    ".mjs"  = "application/javascript; charset=utf-8"
    ".css"  = "text/css; charset=utf-8"
    ".wasm" = "application/wasm"
    ".json" = "application/json; charset=utf-8"
    ".svg"  = "image/svg+xml"
    ".png"  = "image/png"
    ".jpg"  = "image/jpeg"
    ".jpeg" = "image/jpeg"
    ".webp" = "image/webp"
    ".ico"  = "image/x-icon"
}

Clear-Host
Write-Host "============================================================" -ForegroundColor Cyan
Write-Host "                  RESINFORGE 3D - ATIVO!" -ForegroundColor Green
Write-Host "============================================================" -ForegroundColor Cyan
Write-Host ""
Write-Host "  Endereco local: $url" -ForegroundColor White
Write-Host ""
Write-Host "  O programa esta abrindo no seu navegador agora." -ForegroundColor Gray
Write-Host "  Voce pode MINIMIZAR esta janela enquanto usa o programa." -ForegroundColor Yellow
Write-Host "  Quando terminar de usar, e so fechar esta janela." -ForegroundColor Gray
Write-Host ""
Write-Host "============================================================" -ForegroundColor Cyan

# Abre automaticamente no navegador padrao
if (-not $NoBrowser) {
    Start-Process $url
}

$fullDist = [System.IO.Path]::GetFullPath($distDir)

try {
    while ($listener.IsListening) {
        $ctx = $listener.GetContext()
        $req = $ctx.Request
        $res = $ctx.Response

        try {
            $relPath = [System.Uri]::UnescapeDataString($req.Url.AbsolutePath)

            if ($relPath -eq "/__resinforge_ping") {
                $buf = [System.Text.Encoding]::UTF8.GetBytes("RESINFORGE_OK")
                $res.StatusCode = 200
                $res.ContentType = "text/plain"
                $res.ContentLength64 = $buf.Length
                $res.OutputStream.Write($buf, 0, $buf.Length)
                $res.OutputStream.Close()
                continue
            }

            if ($relPath -eq "/" -or [string]::IsNullOrWhiteSpace($relPath)) {
                $relPath = "/index.html"
            }

            $cleanRel = $relPath.TrimStart('/').Replace('/', '\')
            $filePath = [System.IO.Path]::GetFullPath((Join-Path $fullDist $cleanRel))

            # Protecao contra path traversal
            if (-not $filePath.StartsWith($fullDist, [System.StringComparison]::OrdinalIgnoreCase) -or -not (Test-Path $filePath -PathType Leaf)) {
                $filePath = Join-Path $fullDist "index.html"
            }

            $ext = [System.IO.Path]::GetExtension($filePath).ToLowerInvariant()
            $contentType = if ($mimeTypes.ContainsKey($ext)) { $mimeTypes[$ext] } else { "application/octet-stream" }

            $bytes = [System.IO.File]::ReadAllBytes($filePath)
            $res.StatusCode = 200
            $res.ContentType = $contentType
            $res.Headers.Add("Cache-Control", "no-cache")
            $res.ContentLength64 = $bytes.Length
            if ($req.HttpMethod -ne "HEAD") {
                $res.OutputStream.Write($bytes, 0, $bytes.Length)
            }
            $res.OutputStream.Close()
        } catch {
            try {
                $res.StatusCode = 500
                $res.OutputStream.Close()
            } catch {}
        }
    }
} finally {
    $listener.Stop()
    $listener.Close()
}
