@echo off
color 0B
echo ==========================================================
echo    ACTUALIZANDO SERVIDOR LINUX DESDE GITHUB
echo ==========================================================
echo.
echo La contrasena del servidor es: Automatizador2026*
echo (Copia la contrasena antes de continuar)
echo.
echo Conectando a cimi@192.168.8.164 (con respaldo por dominio)...
echo.

ssh -t cimi@192.168.8.164 "cd ~/aescimi && bash ACTUALIZAR_DESDE_GITHUB_LINUX.sh"

if %ERRORLEVEL% NEQ 0 (
    echo.
    echo Intentando con dominio publico aescimi.web-virtual.com...
    ssh -t cimi@aescimi.web-virtual.com "cd ~/aescimi && bash ACTUALIZAR_DESDE_GITHUB_LINUX.sh"
)

echo.
echo ==========================================================
echo PROCESO FINALIZADO
echo ==========================================================
pause
