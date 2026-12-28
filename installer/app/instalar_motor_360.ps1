# Instalador Automatico do Motor 360° Real (ResinForge 3D v2.0)
# Detecta automaticamente a GPU (inclui GTX 1060 Pascal 6GB/3GB, RTX e CPU-only)
# e instala Python 3.11 portatil + PyTorch + TripoSR (+ Hunyuan3D-2-mini se GPU >= 6GB)
# ZERO dependencias manuais e ZERO compilador C++!

$ErrorActionPreference = "Stop"
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

$appDir   = $PSScriptRoot
$pyDir    = Join-Path $appDir "python"
$pyExe    = Join-Path $pyDir "python.exe"
$vendorDir = Join-Path $appDir "engine3d\vendor"
New-Item -ItemType Directory -Force -Path $pyDir, $vendorDir | Out-Null

Write-Host ""
Write-Host "  [Motor 360] 1/4 Detectando placa de video do computador..." -ForegroundColor Cyan

$gpuName = "CPU (Sem GPU NVIDIA)"
$vramMB = 0
$useCuda = $false
$installHunyuan = $false

try {
    $smi = & nvidia-smi --query-gpu=name,memory.total --format=csv,noheader,nounits 2>$null
    if ($LASTEXITCODE -eq 0 -and $smi) {
        $parts = ($smi -split "`n")[0] -split ","
        $gpuName = $parts[0].Trim()
        $vramMB  = [int][double]($parts[1].Trim())
        if ($vramMB -ge 3500) {
            $useCuda = $true
        }
        if ($vramMB -ge 5500) {
            $installHunyuan = $true
        }
    }
} catch {}

Write-Host "    -> Hardware detectado: $gpuName ($vramMB MB VRAM)" -ForegroundColor Green
if ($installHunyuan) {
    Write-Host "    -> Perfil escolhido: GPU CUDA (Hunyuan3D-2-mini + TripoSR)" -ForegroundColor Green
} elseif ($useCuda) {
    Write-Host "    -> Perfil escolhido: GPU CUDA Leve (TripoSR)" -ForegroundColor Yellow
} else {
    Write-Host "    -> Perfil escolhido: Modo Seguro CPU (TripoSR)" -ForegroundColor Yellow
}

# 2. Baixar Python 3.11.9 Embeddable (portatil, 10 MB, nao mexe no Windows)
if (-not (Test-Path $pyExe)) {
    Write-Host ""
    Write-Host "  [Motor 360] 2/4 Baixando Python 3.11 portatil (~10 MB)..." -ForegroundColor Cyan
    $pyZip = Join-Path $env:TEMP "python-3.11.9-embed-amd64.zip"
    Invoke-WebRequest -Uri "https://www.python.org/ftp/python/3.11.9/python-3.11.9-embed-amd64.zip" -OutFile $pyZip -UseBasicParsing
    Expand-Archive -Path $pyZip -DestinationPath $pyDir -Force
    Remove-Item -Force $pyZip -ErrorAction SilentlyContinue

    # Habilita site-packages no python311._pth
    $pth = Join-Path $pyDir "python311._pth"
    $pthContent = Get-Content $pth -Raw
    $pthContent = $pthContent -replace "#import site", "import site"
    Set-Content -Path $pth -Value $pthContent -Encoding ASCII

    # Instala pip
    $getPip = Join-Path $env:TEMP "get-pip.py"
    Invoke-WebRequest -Uri "https://bootstrap.pypa.io/get-pip.py" -OutFile $getPip -UseBasicParsing
    & $pyExe $getPip --no-warn-script-location | Out-Null
    Remove-Item -Force $getPip -ErrorAction SilentlyContinue
}

# 3. Instalar PyTorch (cu121 suporta GTX 1060 Pascal SM 6.1 ate RTX 40xx!) + pacotes pure-wheel
Write-Host ""
Write-Host "  [Motor 360] 3/4 Instalando PyTorch e bibliotecas 3D (pode levar 2-5 min)..." -ForegroundColor Cyan
if ($useCuda) {
    & $pyExe -m pip install --no-warn-script-location torch==2.5.1 torchvision==0.20.1 --index-url https://download.pytorch.org/whl/cu121
} else {
    & $pyExe -m pip install --no-warn-script-location torch==2.5.1 torchvision==0.20.1 --index-url https://download.pytorch.org/whl/cpu
}

& $pyExe -m pip install --no-warn-script-location trimesh pillow numpy scipy scikit-image einops omegaconf transformers diffusers accelerate safetensors huggingface-hub rembg onnxruntime

# 4. Baixar codigo pure-Python do TripoSR (e Hunyuan3D-2 shape-only se >= 6GB VRAM)
Write-Host ""
Write-Host "  [Motor 360] 4/4 Baixando modulos dos modelos 360° (TripoSR / Hunyuan3D)..." -ForegroundColor Cyan

if (-not (Test-Path (Join-Path $vendorDir "tsr"))) {
    $tsrZip = Join-Path $env:TEMP "triposr_src.zip"
    $tsrTmp = Join-Path $env:TEMP "triposr_extract"
    Remove-Item -Recurse -Force $tsrTmp -ErrorAction SilentlyContinue
    Invoke-WebRequest -Uri "https://github.com/VAST-AI-Research/TripoSR/archive/refs/heads/main.zip" -OutFile $tsrZip -UseBasicParsing
    Expand-Archive -Path $tsrZip -DestinationPath $tsrTmp -Force
    Copy-Item -Recurse -Force (Join-Path $tsrTmp "TripoSR-main\tsr") (Join-Path $vendorDir "tsr")
    Remove-Item -Recurse -Force $tsrTmp, $tsrZip -ErrorAction SilentlyContinue
}

if ($installHunyuan -and -not (Test-Path (Join-Path $vendorDir "hy3dgen"))) {
    $hyZip = Join-Path $env:TEMP "hunyuan_src.zip"
    $hyTmp = Join-Path $env:TEMP "hunyuan_extract"
    Remove-Item -Recurse -Force $hyTmp -ErrorAction SilentlyContinue
    Invoke-WebRequest -Uri "https://github.com/Tencent/Hunyuan3D-2/archive/refs/heads/main.zip" -OutFile $hyZip -UseBasicParsing
    Expand-Archive -Path $hyZip -DestinationPath $hyTmp -Force
    Copy-Item -Recurse -Force (Join-Path $hyTmp "Hunyuan3D-2-main\hy3dgen") (Join-Path $vendorDir "hy3dgen")
    Remove-Item -Recurse -Force $hyTmp, $hyZip -ErrorAction SilentlyContinue
}

Write-Host ""
Write-Host "  [Motor 360] Instalacao do Motor 360° Real concluida com sucesso!" -ForegroundColor Green
