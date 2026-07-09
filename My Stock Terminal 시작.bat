@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo.
echo  ============================================
echo   My Stock Terminal 서버를 시작합니다.
echo   잠시 후 브라우저가 자동으로 열립니다.
echo.
echo   ※ 이 검은 창을 닫으면 서버가 꺼집니다.
echo      쓰는 동안은 최소화만 해두세요.
echo  ============================================
echo.
start "" cmd /c "timeout /t 7 >nul & start http://localhost:3000"
npm run dev
