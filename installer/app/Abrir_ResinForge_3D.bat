@echo off
title ResinForge 3D v2.0
cd /d "%~dp0"

:: Inicia o Motor 360 Real em segundo plano se o Python portatil estiver instalado
if exist "%~dp0python\python.exe" (
    start "ResinForge 3D - Motor IA 360" /min "%~dp0python\python.exe" "%~dp0engine3d\server_360.py"
)

:: Inicia a interface web local e abre o navegador
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0servidor_local.ps1"
