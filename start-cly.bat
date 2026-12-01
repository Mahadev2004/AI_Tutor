@echo off
setlocal
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Install Node.js 24 LTS from https://nodejs.org/ and try again.
  pause
  exit /b 1
)
node -e "process.exit(Number(process.versions.node.split('.')[0]) >= 24 ? 0 : 1)"
if errorlevel 1 (
  echo Cly requires Node.js 24 or newer. Update Node.js and try again.
  pause
  exit /b 1
)
if not exist node_modules\ws\package.json (
  call npm ci --no-audit --no-fund
  if errorlevel 1 goto failed
)
if not exist dist\index.html (
  call npm run build
  if errorlevel 1 goto failed
)
node server\index.mjs %*
if errorlevel 1 goto failed
exit /b 0
:failed
echo Cly did not start. Read the message above. No API key was printed.
pause
exit /b 1
