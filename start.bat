@echo off
chcp 65001 >nul
setlocal EnableExtensions DisableDelayedExpansion

title LittleSlime Characters
echo.
echo Добро пожаловать в LittleSlime Characters
echo ---------------------------------
echo Это окно поможет установить и открыть приложение.
echo Если появится вопрос, переключитесь на английскую раскладку и нажмите Y для ответа «Да» или N для ответа «Нет». Нажимать Enter не нужно.
echo.

pushd "%~dp0" 2>nul || goto :openFolderError
if not exist "package.json" goto :incompleteFolder
if not exist "package-lock.json" goto :incompleteFolder
if not exist "server.mjs" goto :incompleteFolder

set "startingPath=%PATH%"
call :findNode
if not errorlevel 1 goto :nodeReady

echo Шаг 1. Установите Node.js
echo Для запуска LittleSlime нужны Node.js версии 22 или новее и npm.
echo Диспетчер пакетов Windows скачает и установит Node.js и npm.
choice.exe /C YN /N /M "Скачать и установить Node.js сейчас?  [Y] Да  [N] Нет"
if errorlevel 3 goto :choiceError
if errorlevel 2 goto :cancelled
if not errorlevel 1 goto :choiceError

where.exe winget.exe >nul 2>&1 || goto :missingWinGet
echo.
echo Устанавливаем Node.js. Это может занять несколько минут.
echo Если Windows спросит, разрешить ли установщику Node.js внести изменения, выберите «Да».
winget.exe install --id OpenJS.NodeJS.LTS --exact --source winget --accept-package-agreements --accept-source-agreements
if errorlevel 1 goto :nodeInstallError
call :findNode
if errorlevel 1 goto :reopenLauncher

:nodeReady
echo Шаг 1 завершён. Node.js и npm готовы к работе.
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
echo Шаг 2. Скачайте файлы приложения
echo Для скачивания нужен интернет. Это может занять несколько минут.
choice.exe /C YN /N /M "Скачать и установить файлы приложения сейчас?  [Y] Да  [N] Нет"
if errorlevel 3 goto :choiceError
if errorlevel 2 goto :cancelled
if not errorlevel 1 goto :choiceError

echo.
echo Скачиваем файлы приложения. Оставьте это окно открытым.
call npm.cmd ci %packageMode% --no-audit --no-fund
if errorlevel 1 goto :packageInstallError

:buildApp
if "%packageMode%"=="--omit=dev" goto :startApp
echo.
echo Подготавливаем LittleSlime к запуску. Пожалуйста, подождите.
call npm.cmd run build
if errorlevel 1 goto :buildError

:startApp
echo Шаг 2 завершён. Файлы приложения готовы.
echo.
echo Шаг 3. Откройте LittleSlime
echo Когда LittleSlime будет готов, браузер откроется автоматически.
echo Если браузер не открылся, введите в его адресной строке: %LITTLESLIME_START_URL%
echo Оставьте это окно открытым, пока пользуетесь приложением. Когда закончите, закройте окно.
echo.
call :startBrowser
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

:startBrowser
rem Wait for the local app before asking Windows to open the default browser.
start "" /b node.exe -e "const url=process.env.LITTLESLIME_START_URL; async function wait(){ for(let i=0;i<60;i++){ try { const r=await fetch(url,{signal:AbortSignal.timeout(1000),redirect:'error'}); if(r.ok){ const body=await r.text(); if(body.includes('LittleSlime')){ require('node:child_process').exec('start '+String.fromCharCode(34,34)+' '+url,{windowsHide:true}); return; } } } catch {} await new Promise(resolve=>setTimeout(resolve,500)); } } wait();"
exit /b 0

:cancelled
echo.
echo Установка остановлена. Чтобы попробовать снова, дважды щёлкните по файлу start.bat.
echo Нажмите любую клавишу, чтобы закрыть это окно.
pause >nul
popd
exit /b 0

:incompleteFolder
echo.
echo В этой папке не хватает файлов LittleSlime.
echo 1. Щёлкните правой кнопкой мыши по ZIP-файлу LittleSlime и выберите «Извлечь всё».
echo 2. Откройте папку LittleSlime с извлечёнными файлами.
echo 3. Дважды щёлкните по файлу start.bat в этой папке.
goto :failed

:missingWinGet
echo.
echo Диспетчер пакетов Windows не найден.
echo 1. Откройте Microsoft Store через меню «Пуск».
echo 2. Найдите «Установщик приложений» (App Installer) от Microsoft и нажмите «Получить» или «Обновить».
echo 3. После установки откройте эту папку и снова дважды щёлкните по файлу start.bat.
echo Если Microsoft Store недоступен, откройте https://nodejs.org и скачайте установщик версии LTS для Windows.
goto :failed

:nodeInstallError
echo.
echo Диспетчер пакетов Windows не смог установить Node.js.
echo Проверьте подключение к интернету и снова дважды щёлкните по файлу start.bat.
echo Вы также можете открыть https://nodejs.org и скачать установщик версии LTS для Windows.
goto :failed

:reopenLauncher
echo.
echo Node.js установлен. Чтобы Windows его нашла, откройте новое окно запуска.
echo Закройте это окно и снова дважды щёлкните по файлу start.bat.
echo Если сообщение появится снова, перезагрузите компьютер и повторите запуск.
goto :failed

:choiceError
echo.
echo Windows не удалось прочитать ваш ответ. Закройте это окно и снова дважды щёлкните по файлу start.bat.
goto :failed

:invalidPort
echo.
echo В настройке PORT указано значение, с которым приложение не может запуститься.
echo Укажите в PORT число от 1 до 65535 или удалите эту настройку и повторите запуск.
goto :failed

:packageInstallError
echo.
echo Не удалось скачать или установить файлы приложения.
echo Проверьте подключение к интернету и снова дважды щёлкните по файлу start.bat.
goto :failed

:buildError
echo.
echo Не удалось подготовить LittleSlime к запуску.
echo Если нужна помощь, сфотографируйте это окно. Чтобы попробовать снова, дважды щёлкните по файлу start.bat.
goto :failed

:serverError
echo.
echo Не удалось запустить LittleSlime.
echo Закройте другие окна LittleSlime и снова дважды щёлкните по файлу start.bat.
echo Если проблема повторится, сфотографируйте это окно и покажите тому, кто может помочь.
goto :failed

:failed
echo Нажмите любую клавишу, чтобы закрыть это окно.
pause >nul
popd
exit /b 1

:openFolderError
echo.
echo Windows не удалось открыть эту папку. Извлеките файлы из ZIP в папку «Документы» и запустите start.bat оттуда.
echo Нажмите любую клавишу, чтобы закрыть это окно.
pause >nul
exit /b 1
