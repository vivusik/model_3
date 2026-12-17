@echo off
chcp 65001 > nul
title Запуск метеостанции

pushd "%~dp0"

if exist "venv\Scripts\activate.bat" (
    call "venv\Scripts\activate.bat"
) else if exist ".venv\Scripts\activate.bat" (
    call ".venv\Scripts\activate.bat"
)

echo Запуск сервера метеостанции...
start "" cmd /c "timeout /t 2 /nobreak > nul && start http://127.0.0.1:5000"

python app.py

popd
pause


