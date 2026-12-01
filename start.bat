@echo off
setlocal EnableExtensions DisableDelayedExpansion
if "%~1"=="--open-browser" goto :openBrowser

title LittleSlime Characters
echo.
echo Welcome to LittleSlime Characters
echo ---------------------------------
echo This window helps you set up and open the app.
echo If it asks a question, press Y for Yes or N for No. You do not need to press Enter.
echo.

pushd "%~dp0" 2>nul || goto :openFolderError
if not exist "package.json" goto :incompleteFolder
if not exist "package-lock.json" goto :incompleteFolder
if not exist "server.mjs" goto :incompleteFolder

set "startingPath=%PATH%"
call :findNode
if not errorlevel 1 goto :nodeReady

echo Step 1: Install Node.js
echo Node.js is the program that runs LittleSlime. The app needs version 22 or newer and npm.
echo Windows Package Manager will download and install Node.js and npm for you.
choice.exe /C YN /N /M "Download and install Node.js now?  [Y] Yes  [N] No"
if errorlevel 3 goto :choiceError
if errorlevel 2 goto :cancelled
if not errorlevel 1 goto :choiceError

where.exe winget.exe >nul 2>&1 || goto :missingWinGet
echo.
echo Installing Node.js. This can take a few minutes.
echo If Windows asks whether the Node.js installer can make changes, choose Yes.
winget.exe install --id OpenJS.NodeJS.LTS --exact --source winget --accept-package-agreements --accept-source-agreements
if errorlevel 1 goto :nodeInstallError
call :findNode
if errorlevel 1 goto :reopenLauncher

:nodeReady
echo Step 1 complete: Node.js and npm are ready.
if not defined PORT set "PORT=3000"
set "appPort="
for /f "delims=" %%P in ('node.exe -p "const p = Number(process.env.PORT); [Number.isInteger(p), p === Math.min(65535,Math.max(1,p))].every(Boolean) ? p : 0"') do set "appPort=%%P"
if not defined appPort goto :invalidPort
if "%appPort%"=="0" goto :invalidPort
set "LITTLESLIME_START_URL=http://127.0.0.1:%appPort%"

set "packageMode=--include=dev"
if not exist "app\root.tsx" set "packageMode=--omit=dev"
if "%packageMode%"=="--omit=dev" if not exist "build\server\index.js" goto :incompleteFolder
if "%packageMode%"=="--omit=dev" if not exist "build\client\assets\" goto :incompleteFolder
call npm.cmd ls %packageMode% --depth=0 >nul 2>&1
if not errorlevel 1 goto :buildApp

echo.
echo Step 2: Download the files LittleSlime needs
echo This setup step needs an internet connection and can take a few minutes.
choice.exe /C YN /N /M "Download and install the app files now?  [Y] Yes  [N] No"
if errorlevel 3 goto :choiceError
if errorlevel 2 goto :cancelled
if not errorlevel 1 goto :choiceError

echo.
echo Downloading app files. Leave this window open.
call npm.cmd ci %packageMode% --no-audit --no-fund
if errorlevel 1 goto :packageInstallError

:buildApp
if "%packageMode%"=="--omit=dev" goto :startApp
echo.
echo Preparing LittleSlime for this computer. Please wait.
call npm.cmd run build
if errorlevel 1 goto :buildError

:startApp
echo Step 2 complete: The app files are ready.
echo.
echo Step 3: Open LittleSlime
echo Your browser will open when LittleSlime is ready.
echo If it does not open, type this address in your browser: %LITTLESLIME_START_URL%
echo Keep this window open while you use the app. Close it when you are finished.
echo.
start "" /b "%ComSpec%" /d /s /c ""%~f0" --open-browser"
call npm.cmd start
if errorlevel 1 goto :serverError
popd
exit /b 0

:findNode
call :checkNode
if not errorlevel 1 exit /b 0
if defined ProgramW6432 call :tryNodeFolder "%ProgramW6432%\nodejs"
if not errorlevel 1 exit /b 0
if defined ProgramFiles call :tryNodeFolder "%ProgramFiles%\nodejs"
if not errorlevel 1 exit /b 0
if defined LOCALAPPDATA call :tryNodeFolder "%LOCALAPPDATA%\Programs\nodejs"
exit /b %errorlevel%

:tryNodeFolder
if not exist "%~1\node.exe" exit /b 1
if not exist "%~1\npm.cmd" exit /b 1
set "PATH=%~1;%startingPath%"
call :checkNode
if not errorlevel 1 exit /b 0
set "PATH=%startingPath%"
exit /b 1

:checkNode
where.exe node.exe >nul 2>&1 || exit /b 1
where.exe npm.cmd >nul 2>&1 || exit /b 1
node.exe -e "process.exit(Number(process.versions.node.split('.')[0]) >= 22 ? 0 : 1)" >nul 2>&1 || exit /b 1
call npm.cmd --version >nul 2>&1
exit /b %errorlevel%

:openBrowser
if not defined LITTLESLIME_START_URL exit /b 1
node.exe -e "async function wait(){ for(let i=0;i<60;i++){ try { const r=await fetch(process.env.LITTLESLIME_START_URL,{signal:AbortSignal.timeout(1000),redirect:'error'}); if(r.ok){ const body=await r.text(); if(body.includes('LittleSlime')) return; } } catch {} await new Promise(resolve=>setTimeout(resolve,500)); } process.exitCode=1; } wait();" >nul 2>&1
if not errorlevel 1 start "" "%LITTLESLIME_START_URL%"
exit /b 0

:cancelled
echo.
echo Setup stopped at your request. Double-click start.bat whenever you are ready to try again.
echo Press any key to close this window.
pause >nul
popd
exit /b 0

:incompleteFolder
echo.
echo Some LittleSlime files are missing from this folder.
echo 1. Right-click the LittleSlime ZIP file and choose Extract All.
echo 2. Open the extracted LittleSlime folder.
echo 3. Double-click start.bat in that folder.
goto :failed

:missingWinGet
echo.
echo Windows Package Manager was not found.
echo 1. Open Microsoft Store from the Start menu.
echo 2. Search for App Installer by Microsoft and choose Get or Update.
echo 3. When it finishes, open this folder and double-click start.bat again.
echo If you cannot use Microsoft Store, go to https://nodejs.org and download the LTS Windows installer.
goto :failed

:nodeInstallError
echo.
echo Windows Package Manager could not finish installing Node.js.
echo Check your internet connection and double-click start.bat again.
echo You can also go to https://nodejs.org and download the LTS Windows installer.
goto :failed

:reopenLauncher
echo.
echo Node.js finished installing. Windows needs a new window to find it.
echo Close this window and double-click start.bat again.
echo If you see this message again, restart your computer and try once more.
goto :failed

:choiceError
echo.
echo Windows could not read your answer. Close this window and double-click start.bat again.
goto :failed

:invalidPort
echo.
echo Windows has a PORT setting that the app cannot use.
echo Set PORT to a number between 1 and 65535, or clear that setting and try again.
goto :failed

:packageInstallError
echo.
echo The app files could not be downloaded or installed.
echo Check your internet connection and double-click start.bat again.
goto :failed

:buildError
echo.
echo LittleSlime could not finish preparing the app.
echo Take a photo of this window if you need help. Double-click start.bat to try again.
goto :failed

:serverError
echo.
echo LittleSlime could not start.
echo Close any other LittleSlime windows and double-click start.bat again.
echo If the problem continues, take a photo of this window so someone can help.
goto :failed

:failed
echo Press any key to close this window.
pause >nul
popd
exit /b 1

:openFolderError
echo.
echo Windows could not open this folder. Extract the ZIP file into Documents and run start.bat from there.
echo Press any key to close this window.
pause >nul
exit /b 1
