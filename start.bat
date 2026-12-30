@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo [파주 복지비서] 서버를 시작합니다. 잠시 후 브라우저가 열립니다.
echo 종료하려면 이 창을 닫으세요.
start "" http://localhost:5173/
call npm.cmd run dev -- --host --port 5173 --strictPort
pause
