# Plan y Guía de Protección de Código Fuente — SENA Vault Runtime

Este documento describe la arquitectura desplegada para que **el código fuente legible exista únicamente en tu equipo personal (`f:\SENA V2\INSTALADOR_SENA`)**, impidiendo lectura, modificación o clonación en el servidor de producción (`192.168.8.164`).

> **¡ACCIÓN URGENTE REQUERIDA EN GITHUB!**
> El repositorio `https://github.com/luepitar9015-maker/aescimi` debe estar en modo **Privado** para que nadie en Internet pueda ver el código fuente:
> 1. Abre `https://github.com/luepitar9015-maker/aescimi/settings`
> 2. Baja hasta **Danger Zone → Change repository visibility → Make private**.
> 3. Activa **2FA obligatorio** en tu cuenta de GitHub (`Settings → Password and authentication`).
> 4. Rota la contraseña del usuario `cimi` en el servidor y migra los secretos de `deploy.yml` a *GitHub Secrets*.

---

## Cómo funciona la protección en producción (`192.168.8.164`)

1. **Cero código fuente en el servidor:**
   - En `/home/cimi/aescimi` se eliminan `.git/`, `frontend/src/`, `backend/routes/`, `backend/controllers/`, `backend/middleware/`, `backend/utils/`, `backend/data/`, `backend/scripts/` y todos los archivos `.js`/`.py` sueltos.
   - Solo quedan los binarios protegidos en `backend/dist_vault/` (`chmod 555` directorio, `chmod 444` archivos) y el frontend minificado sin sourcemaps (`frontend/dist/`).

2. **Bóveda cifrada AES-256-GCM en disco + ejecución 100% en RAM (`app.sena`):**
   - Los 47 módulos runtime del backend se comprimen y cifran en `backend/dist_vault/app.sena`.
   - En el servidor, `seal_on_server.js` re-cifra `app.sena` combinando:
     - Una llave aleatoria fuera del proyecto (`/etc/sena-vault.key`, permisos `600`, dueño `cimi:cimi`).
     - La **huella física de hardware** del servidor (`/etc/machine-id` + DMI UUID).
   - Al arrancar, `app.sena` se descifra únicamente en memoria RAM (preservando `Function.prototype.toString()`, por lo que los robots **Puppeteer** de OnBase, Deserciones, SharePoint y Correo funcionan al 100%).

3. **Cargadores compilados a bytecode nativo V8 (`.jsc`) con `bytenode`:**
   - `runtime_boot.jsc` y `presentacion_boot.jsc` son archivos binarios compilados específicamente para el motor Node.js del servidor.
   - Los archivos fuente `runtime_boot.js`, `presentacion_boot.js` y `seal_on_server.js` se destruyen automáticamente tras sellar.

4. **Defensas activas en tiempo de ejecución:**
   - **Anti-Debugger (`exit 88`):** bloquea arranque con `--inspect`, `--inspect-brk`, `--require`, `-r`, `--import`, `--eval` o `NODE_OPTIONS` maliciosos.
   - **Anti-Tamper (`exit 89` + watchdog cada 60 s):** verifica SHA-256 de `app.sena`, `frontend/dist/index.html` y `ecosystem.config.js`. Si alguien altera 1 solo byte en caliente, el sistema bloquea toda la API con **`HTTP 423`** y registra un evento **`CRITICAL` (`RUNTIME_TAMPER_DETECTED`)** en `security_events`.
   - **Anti-Clonación (`exit 90`):** si alguien copia `/home/cimi/aescimi` (o clona el disco) a otro equipo, la huella física de hardware y `/etc/sena-vault.key` no coinciden y el sistema se niega a descifrar ni arrancar.

---

## Cómo actualizar el sistema en el futuro (SOLO desde este equipo)

Cada vez que hagas cambios al código fuente en `f:\SENA V2\INSTALADOR_SENA`:

```powershell
# 1. Compilar frontend sin sourcemaps
cd "f:\SENA V2\INSTALADOR_SENA\frontend"
npm run build

# 2. Empaquetar y cifrar la nueva release del backend
cd "f:\SENA V2\INSTALADOR_SENA"
node scripts/build_protected_release.js

# 3. Subir para despliegue automático blindado (con smoke test obligatorio en puerto 3099)
git add .
git commit -m "feat: descripcion de tu cambio"
git push origin main
```

---

## Protección de tu equipo personal (fuente local)

Para blindar la única copia fuente en `f:\SENA V2`:
1. Crea un contenedor cifrado AES-256 con **VeraCrypt** (o habilita **BitLocker** en la unidad `F:`) con contraseña larga y archivo llave (*keyfile*) en una USB que solo tú guardes.
2. Mueve `f:\SENA V2` dentro de ese volumen cifrado cuando no estés desarrollando.
3. Guarda copia offline cifrada de tu **Clave Maestra Ed25519** (para emitir/renovar licencias) y de `backend/.security_keys.json`.
