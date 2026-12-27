# Plan de Implementación — Sistema de Seguridad del Automatizador SENA

> **Estado:** Guardado · Pendiente de autorización para ejecutar
> **Fecha de auditoría:** 2026-12-24
> **Proyecto:** `f:\SENA V2\INSTALADOR_SENA` (producción: `192.168.8.164`)

---

## 1. Diagnóstico de Vulnerabilidades Reales Detectadas

| Severidad | Vulnerabilidad detectada | Ubicación exacta |
|---|---|---|
| **CRÍTICA** | **Inyección SQL (SQLi):** `req.query.status` se concatena directo en SQL (`WHERE d.status = '${status}'`). | `backend/routes/ades.js` (L523–L526) |
| **CRÍTICA** | **Rutas administrativas y de datos SIN autenticación:** cualquiera sin login puede leer/modificar/borrar dependencias (y ver contraseñas OnBase en texto plano), cambiar permisos TRD, subir/modificar TRD, consultar expedientes, descargar PDFs, cambiar estados ADES o leer logs PM2. | `backend/routes/organization.js` (L6–L105), `backend/routes/trd_permissions.js`, `backend/routes/trd_new.js`, `backend/routes/expedientes.js`, `backend/routes/documents.js`, `backend/routes/ades.js` (L589–L650), `backend/routes/automation.js` (L19) |
| **CRÍTICA** | **Endpoint temporal abierto `/api/settings/fix-aes`** (sin login sobrescribe credenciales AES) y **`/api/settings/all`** expone secretos (SMTP, AES, API keys) a cualquier usuario no-admin. | `backend/routes/settings.js` (L24–L48) |
| **CRÍTICA** | **Clave `JWT_SECRET` quemada en el código** (y subida a Git): permite falsificar tokens de `superadmin` y tomar control total del sistema. | `backend/server.js` (L87), `backend/middleware/authMiddleware.js` (L6), `backend/routes/auth.js` (L10) |
| **ALTA** | **CORS abierto a todo internet (`origin: true`)** anulando `allowedOrigins` + **sin cabeceras de seguridad HTTP (`helmet`)**. | `backend/server.js` (L102–L114) |
| **ALTA** | **Archivos estáticos `/uploads` y `/mnt/almacen/deserciones_uploads` públicos sin autenticación**, y archivo huérfano `backend/routes/files.js` con lectura/escritura arbitraria de rutas. | `backend/server.js` (L369–L390), `backend/routes/files.js` |
| **ALTA** | **Fuerza bruta y enumeración de usuarios** en login (`"Usuario no encontrado"` vs `"Contraseña incorrecta"`), sin bloqueo progresivo por cuenta/IP ni rate limit global. | `backend/routes/auth.js` (L32–L74) |
| **ALTA** | **SSRF / inyección HTML en Puppeteer** al generar cartas desde Excel (`page.setContent` sin sanitizar HTML ni bloquear peticiones salientes). | `backend/server.js` (L540–L635) |
| **MEDIA** | **Secretos en texto plano en BD** (`onbase_pass`, `smtp_pass`, etc.) y **puerto `3000` expuesto en `0.0.0.0`** en lugar de `127.0.0.1` detrás de Nginx. | `backend/server.js` (L774), `backend/routes/organization.js`, `backend/routes/trd_new.js` |

> **Nota adicional de auditoría:** Revisar también `backend/routes/superuserSuite.js` (L192) y `backend/routes/system.js` (L41) que usan `process.env.DB_PASSWORD || 'root'` como fallback, y asegurar que `superuserSuite.js` cuente con `requireAuth, requireSuperAdmin` si está montado.

---

## 2. Plan de Implementación en 5 Fases

### Fase 1 — Cierre Inmediato de Brechas Críticas (Autenticación, Roles y SQLi)
1. **Corregir SQLi en `backend/routes/ades.js`:** parametrizar completamente `status` con lista blanca (`Pendiente`, `Cargado`, `Todos`) y placeholders `$1/$2` (o `?` según wrapper).
2. **Exigir `requireAuth` global por defecto en `/api/*`** en `backend/server.js` con lista blanca mínima explícita de rutas públicas (`/api/auth/login`, `/api/license/status`, `/api/license/activate`).
3. **Blindar roles por ruta (`requireAdmin` / `requireSuperAdmin`):**
   - `organization.js`: `GET` autenticado **sin devolver `onbase_pass`/`onbase_password`** (solo `has_onbase_pass: true`); `POST/PUT/DELETE` solo `requireAdmin`.
   - `trd_permissions.js` y escritura de `trd_new.js`: solo `requireAdmin`.
   - `automation.js`: proteger `GET /pm2-logs` con `requireAuth, requireAdmin`.
   - `settings.js`: **eliminar** `GET /fix-aes`; restringir `GET /all` y claves sensibles (`*password*`, `*pass*`, `*secret*`, `*key*`, `*token*`) a `requireAdmin` y enmascarar valores sensibles en respuestas.
   - `documents.js`, `expedientes.js`, `ades.js`: exigir `requireAuth` en todas las descargas/vistas (`/file/:id`, `/preview/:id`, `/view/:id`) y eliminar rutas temporales (`/video-player`, `/api/video/fecha`) y el archivo huérfano `backend/routes/files.js`.
   - Proteger `/uploads` y `/mnt/almacen/deserciones_uploads` exigiendo sesión válida (cookie HttpOnly firmada o token), bloqueando descarga anónima directa.

---

### Fase 2 — Identidad, JWT Fuerte y Cifrado de Secretos en Reposo
1. **Eliminar el `JWT_SECRET` quemado del código:** centralizarlo en `backend/utils/securityConfig.js`; en producción exigir `process.env.JWT_SECRET` (mínimo 64 caracteres aleatorios en el `.env` del servidor, nunca en Git) y rotar la llave actual para invalidar cualquier token viejo.
2. **Protección anti-fuerza bruta y anti-enumeración en `backend/routes/auth.js`:**
   - Unificar error de login (`"Credenciales inválidas"`), sin revelar si la cédula o correo existe.
   - Bloqueo progresivo por **cuenta + IP** (ej. 5 fallos → bloqueo 15 min; 10 fallos → bloqueo 1 hora + alerta en panel de seguridad).
   - Política mínima de contraseñas fuertes al cambiar/crear contraseña + soporte de **revocación inmediata de sesiones** (`token_version` en tabla `users` para cerrar sesión globalmente al suspender o cambiar contraseña).
3. **Cifrado AES-256-GCM en reposo (`backend/utils/cryptoVault.js`):** cifrar `onbase_pass`, `smtp_pass` y credenciales en `system_settings` / `organization_structure` / `trd_series` antes de guardarlas en PostgreSQL, con compatibilidad transparente para migrar valores existentes.

---

### Fase 3 — Escudo Activo de Aplicación (WAF Ligero, Anti-DoS y Cabeceras)
1. **Middleware `backend/middleware/securityShield.js`:**
   - **Cabeceras de seguridad (`helmet` o equivalentes estrictos):** `X-Content-Type-Options: nosniff`, `X-Frame-Options: SAMEORIGIN`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy`, `Strict-Transport-Security` (HSTS), `Content-Security-Policy` compatible con React/Vite, y `app.disable('x-powered-by')`.
   - **CORS estricto:** activar realmente `allowedOrigins` (red institucional SENA + dominio oficial HTTPS + localhost en dev) y rechazar orígenes externos no autorizados.
   - **Rate Limiting escalonado (anti-DoS / anti-scraping):**
     - Global `/api/*`: `300 req/min` por IP (sin afectar uso normal ni polling del robot).
     - Login `/api/auth/login`: `10 intentos / 15 min` por IP + bloqueo por usuario.
     - Endpoints pesados (`/api/generate-letters`, `/api/ai/*`, `/api/sharepoint-*`, cargas masivas): cuota dedicada por usuario.
     - Reducir límite global JSON de `50mb` a `2mb` y habilitar límites grandes únicamente en rutas que realmente reciben archivos/lotes.
   - **Detección activa de ataques (WAF interno + Auto-Ban temporal):**
     - Detectar patrones de escaneo/ataque: intentos de acceso a `/.env`, `/.git`, `/wp-admin`, `/phpmyadmin`, `../` (Path Traversal), firmas SQLi (`UNION SELECT`, `OR 1=1`, `pg_sleep`), XSS (`<script>`, `onerror=`) y bots escáneres (`sqlmap`, `nikto`, `nmap`).
     - Acumular puntuación de amenaza por IP → **bloqueo automático (403/429)** configurable (ej. 30 min / 24 h) persistido en tabla `security_blocked_ips` + registro detallado en tabla `security_events`.
     - Soportar **whitelist de IPs de confianza** (ej. red interna CIMI `192.168.8.0/24`) que nunca sean auto-bloqueadas.
2. **Sanitización en generador de cartas Puppeteer (`backend/server.js`):** escapar HTML en valores provenientes de Excel, sanitizar `filename` en `Content-Disposition` y bloquear peticiones de red salientes en la página Puppeteer (`setRequestInterception`) para eliminar SSRF.

---

### Fase 4 — Panel de Seguridad y Alertas en Tiempo Real (Frontend + API)
1. **Nuevas tablas en PostgreSQL:**
   - `security_events` (tipo de ataque, severidad, IP, usuario, ruta, payload resumido, acción tomada, `created_at`).
   - `security_blocked_ips` (IP, motivo, fecha bloqueo, expiración, desbloqueo manual).
2. **Rutas `backend/routes/security.js` (solo `admin`/`superadmin`):**
   - Dashboard de seguridad (intentos fallidos, ataques bloqueados, IPs baneadas, cuentas bloqueadas, estado de salud de seguridad).
   - Bloquear / desbloquear IPs manualmente, desbloquear cuentas y cerrar sesiones activas de un usuario.
   - Alertas por correo al administrador ante ataques críticos repetidos (reutilizando el módulo SMTP existente).
3. **Vista en el panel de Administración/Superusuario (`frontend/src/pages/SecurityCenter.jsx`):** monitoreo en vivo de intentos de ataque, lista negra de IPs, historial de alertas y botón de "Cerrar todas las sesiones" en emergencia.

---

### Fase 5 — Hardening de Infraestructura del Servidor (`192.168.8.164`)
*(Se entregará script listo `scripts/harden_server_linux.sh` y guía de aplicación segura sin cortar acceso)*
1. **Node.js ligado a `127.0.0.1:3000`** (solo accesible desde OpenResty/Nginx local, bloqueando bypass directo al puerto 3000).
2. **Nginx/OpenResty:** `server_tokens off`, `limit_req_zone` a nivel proxy, TLS 1.2/1.3, HSTS, bloqueo de archivos ocultos (`/\.`), límites de tamaño de body y timeouts anti-Slowloris.
3. **Firewall UFW + PostgreSQL + Fail2Ban:**
   - UFW: permitir solo `443/tcp` (y `80/tcp` redirigido a HTTPS), restringir `22/tcp` (SSH) y `5432/tcp` (PostgreSQL) exclusivamente a las IPs de administración autorizadas.
   - `fail2ban`: jail para SSH y jail leyendo logs de `401/403` de Nginx/Automatizador para bloquear atacantes directamente en `iptables`.
   - Rotación de contraseñas expuestas (`DB_PASSWORD`, `JWT_SECRET`, `SECRETS_ENCRYPTION_KEY`) exclusivamente en el `.env` del servidor.

---

## 3. Opciones de Ejecución (cuando decidas iniciarlo)

1. **Opción 1 (Recomendada):** Implementar **Fases 1, 2, 3 y 4 completas** + script de hardening de Fase 5 listo para aplicar en el servidor.
2. **Opción 2:** Empezar solo por **Fases 1–3** (blindaje backend inmediato y despliegue al servidor, dejando el panel visual `SecurityCenter.jsx` de Fase 4 para después).

**Pregunta pendiente antes de ejecutar:** ¿Qué rango de IPs de confianza (whitelist) debe quedar excluido del auto-ban? (por ejemplo: red interna del CIMI `192.168.8.0/24`).
