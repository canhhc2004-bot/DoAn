@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo ============================================================
echo   RicePest AI - Giao dien nhan dien sau hai lua YOLO11n-EIoU
echo ============================================================
echo Dang khoi dong may chu tai http://127.0.0.1:5000 ...
start "" "http://127.0.0.1:5000"
python app.py
pause
