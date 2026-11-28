@echo off
rem Double-click to put the AI key in a free Cloudflare Worker, so no browser ever holds it.
rem Needs Node.js (free, nodejs.org, the LTS version). A browser window opens for the Cloudflare sign-in.
rem The key is typed into this window only; it is stored encrypted at Cloudflare and never in the project's files.
chcp 65001 >nul
cd /d "%~dp0worker"

where npx >nul 2>nul
if not %errorlevel%==0 (
    echo.
    echo Node.js was not found.
    echo 1. Install the LTS version from https://nodejs.org
    echo 2. Double-click this file again.
    echo.
    start https://nodejs.org
    goto end
)

echo.
echo Step 1 of 3: sign in to Cloudflare. A browser window opens; press "Allow" there.
call npx --yes wrangler login
if not %errorlevel%==0 goto failed

echo.
echo Step 2 of 3: publishing the Worker.
call npx --yes wrangler deploy
if not %errorlevel%==0 goto failed

echo.
echo Step 3 of 3: the AI key. Paste the Gemini key and press Enter.
echo (It is not shown while you paste. It is stored encrypted at Cloudflare.)
call npx --yes wrangler secret put GEMINI_KEY
if not %errorlevel%==0 goto failed

echo.
echo Done. One thing left:
echo Copy the address printed in step 2 (https://smartclass-ai. ... .workers.dev)
echo into the file web\js\ai-config.js, between the quotes of AI_PROXY, and publish the site.
goto end

:failed
echo.
echo A step did not finish. Take a picture of this window and send it to us.

:end
echo.
pause
