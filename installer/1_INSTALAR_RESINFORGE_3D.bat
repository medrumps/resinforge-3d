@echo off
chcp 65001 >nul
title Instalador — ResinForge 3D v2.0 (360° Real + Relevo)
color 0A

echo.
echo  ============================================================
echo          INSTALADOR RAPIDO — RESINFORGE 3D v2.0
echo        (Estátuas 360° Reais + Alto-Relevo / Litofania)
echo  ============================================================
echo.
echo   Tudo automatico! Nao precisa instalar nada por fora nem
echo   ter senha de administrador. O instalador vai detectar sua
echo   placa de video e configurar a IA ideal para o seu PC.
echo.

set "SRC=%~dp0"
set "DEST=%LOCALAPPDATA%\ResinForge3D"

if not exist "%SRC%app\dist\index.html" (
    color 0C
    echo  [ERRO] Nao encontrei a pasta 'app' junto com este instalador!
    echo.
    echo  IMPORTANTE: Primeiro EXTRAIA o arquivo .zip para uma pasta
    echo  (clique com botao direito no ZIP ^> "Extrair Tudo...")
    echo  e so depois clique neste instalador.
    echo.
    pause
    exit /b 1
)

mkdir "%DEST%" >nul 2>&1

echo   [1/4] Copiando interface e arquivos do ResinForge 3D v2.0...
xcopy "%SRC%app\*" "%DEST%\" /E /I /Y /Q >nul
if exist "%SRC%2_COMO_USAR_GUIA_VISUAL.html" (
    copy /Y "%SRC%2_COMO_USAR_GUIA_VISUAL.html" "%DEST%\Guia_Visual_Como_Usar.html" >nul
)

echo   [2/4] Detectando sua placa de video e instalando Motor IA 360°...
echo         (Na primeira vez pode levar de 3 a 6 minutos baixando o PyTorch)
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%DEST%\instalar_motor_360.ps1"
if %errorlevel% neq 0 (
    echo.
    echo  [AVISO] O Motor 360° nao terminou de instalar agora (talvez sem internet).
    echo          O modo Relevo/Medalhao ja funciona normalmente e voce pode rodar
    echo          este instalador novamente depois para ativar o 360° Real.
    echo.
)

echo   [3/4] Criando atalho na Area de Trabalho e Menu Iniciar...
powershell.exe -NoProfile -ExecutionPolicy Bypass -Command ^
  "$sh = New-Object -ComObject WScript.Shell; " ^
  "$desk = [Environment]::GetFolderPath('Desktop'); " ^
  "$s1 = $sh.CreateShortcut((Join-Path $desk 'ResinForge 3D.lnk')); " ^
  "$s1.TargetPath = '%DEST%\Abrir_ResinForge_3D.bat'; " ^
  "$s1.WorkingDirectory = '%DEST%'; " ^
  "$s1.IconLocation = 'shell32.dll,23'; " ^
  "$s1.Description = 'Abrir ResinForge 3D v2.0 (Gerador 3D 360° Local)'; " ^
  "$s1.Save(); " ^
  "$sm = Join-Path ([Environment]::GetFolderPath('Programs')) 'ResinForge 3D'; " ^
  "New-Item -ItemType Directory -Force -Path $sm | Out-Null; " ^
  "$s2 = $sh.CreateShortcut((Join-Path $sm 'ResinForge 3D.lnk')); " ^
  "$s2.TargetPath = '%DEST%\Abrir_ResinForge_3D.bat'; " ^
  "$s2.WorkingDirectory = '%DEST%'; " ^
  "$s2.IconLocation = 'shell32.dll,23'; " ^
  "$s2.Save(); " ^
  "$s3 = $sh.CreateShortcut((Join-Path $sm 'Guia Visual - Como Usar.lnk')); " ^
  "$s3.TargetPath = '%DEST%\Guia_Visual_Como_Usar.html'; " ^
  "$s3.Save(); " ^
  "$s4 = $sh.CreateShortcut((Join-Path $sm 'Desinstalar ResinForge 3D.lnk')); " ^
  "$s4.TargetPath = '%DEST%\Desinstalar_ResinForge_3D.bat'; " ^
  "$s4.Save();"

echo   [4/4] Instalacao concluida com sucesso!
echo.
echo  ============================================================
echo   PRONTO! O icone "ResinForge 3D" ja esta na sua Area de
echo   Trabalho. Estamos abrindo o programa pra voce agora!
echo  ============================================================
echo.
timeout /t 2 >nul
start "" "%DEST%\Abrir_ResinForge_3D.bat"
exit
