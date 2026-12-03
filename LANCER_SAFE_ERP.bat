@echo off
chcp 65001 >nul
title SAFE ERP - Systeme d'Analyse Financiere des Entreprises
cd /d "%~dp0"
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0run-safe.ps1"
if errorlevel 1 (
    echo.
    pause
    exit /b 1
)
exit /b 0
