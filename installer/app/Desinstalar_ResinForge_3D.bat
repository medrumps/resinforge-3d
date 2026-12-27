@echo off
title Desinstalar ResinForge 3D
echo.
echo Removendo atalhos e arquivos do ResinForge 3D...
powershell.exe -NoProfile -ExecutionPolicy Bypass -Command "Remove-Item -Force -ErrorAction SilentlyContinue ([Environment]::GetFolderPath('Desktop') + '\ResinForge 3D.lnk'); Remove-Item -Recurse -Force -ErrorAction SilentlyContinue ([Environment]::GetFolderPath('Programs') + '\ResinForge 3D')"
echo.
echo Atalhos removidos! Para concluir, a pasta do programa sera apagada agora.
timeout /t 2 >nul
start "" cmd /c "ping 127.0.0.1 -n 3 >nul & rmdir /s /q \"%LOCALAPPDATA%\ResinForge3D\""
exit
