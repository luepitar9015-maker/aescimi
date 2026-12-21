@echo off
chcp 65001 >nul
color 0B
echo ======================================================================
echo   MONITOR Y PARCHE AUTOMATICO ANTI-504 (SERVIDOR 192.168.8.164)
echo ======================================================================
echo.
echo Este asistente vigilara cada 30 segundos el servidor 192.168.8.164.
echo Apenas Sistemas/TI reinicie la maquina virtual (o el kernel libere RAM),
echo subira automaticamente la correccion, limpiara /tmp y dejara activo
echo https://aescimi.web-virtual.com/cargue-aes
echo.
python "%~dp0backend\aplicar_parche_anti_504.py" --wait
echo.
pause
