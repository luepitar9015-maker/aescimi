#!/usr/bin/env bash
# ==============================================================================
# Hardening de Infraestructura — Automatizador SENA (Linux 192.168.8.164)
# Fase 5 del Plan de Seguridad (idempotente, con respaldo automático y --dry-run)
#
# Arquitectura real:
#   - sena-backend (PM2 como usuario cimi) escucha en PORT=80
#   - Nginx Proxy Manager (Podman) en red interna 10.89.0.0/24 (10.89.0.2)
#   - Estaciones administrativas en 192.168.8.0/24 y 10.2.0.0/24
#
# Uso:
#   sudo bash scripts/harden_server_linux.sh --dry-run
#   sudo bash scripts/harden_server_linux.sh
#   sudo bash scripts/harden_server_linux.sh --apply-ufw
#   sudo bash scripts/harden_server_linux.sh --bind-localhost
# ==============================================================================
set -euo pipefail

APP_DIR="${APP_DIR:-/home/cimi/aescimi}"
APP_USER="${APP_USER:-cimi}"
ENV_FILE="${APP_DIR}/backend/.env"
KEYS_FILE="${APP_DIR}/backend/.security_keys.json"
LEGACY_JWT_SECRET='Aut0m4t1z4d0r2026%*SecretKeySuperSeguraSena2026!#'
WHITELIST_CIDR="${WHITELIST_CIDR:-192.168.8.0/24,10.2.0.0/24,10.89.0.0/24}"
WHITELIST_SPACED="$(echo "${WHITELIST_CIDR}" | tr ',' ' ' | xargs)"
DRY_RUN=0
APPLY_UFW=0
BIND_LOCALHOST=0

for arg in "$@"; do
  case "$arg" in
    --dry-run) DRY_RUN=1 ;;
    --apply-ufw) APPLY_UFW=1 ;;
    --bind-localhost) BIND_LOCALHOST=1 ;;
  esac
done

log() { echo "[HARDEN] $*"; }
run_cmd() {
  if [[ "$DRY_RUN" -eq 1 ]]; then
    echo "  [DRY-RUN] $*"
  else
    eval "$@"
  fi
}

STAMP="$(date +%Y%m%d_%H%M%S)"
BACKUP_DIR="/root/sena_harden_backup_${STAMP}"
log "Modo DRY_RUN=${DRY_RUN} | APPLY_UFW=${APPLY_UFW} | BIND_LOCALHOST=${BIND_LOCALHOST} | WHITELIST=${WHITELIST_CIDR}"
run_cmd "mkdir -p '${BACKUP_DIR}'"

# 1. Endurecer backend/.env (preservar clave de bóveda existente, rotar JWT legacy, whitelist, permisos 600)
if [[ -f "$ENV_FILE" ]]; then
  log "1/4 Respaldando y endureciendo ${ENV_FILE}..."
  run_cmd "cp '${ENV_FILE}' '${BACKUP_DIR}/backend.env.bak'"
  if [[ "$DRY_RUN" -eq 0 ]]; then
    # Solo forzar HOST=127.0.0.1 si se solicita explícitamente (en 192.168.8.164 sena-backend escucha en PORT=80)
    if [[ "$BIND_LOCALHOST" -eq 1 ]]; then
      if grep -q '^HOST=' "$ENV_FILE"; then
        sed -i 's/^HOST=.*/HOST=127.0.0.1/' "$ENV_FILE"
      else
        echo "HOST=127.0.0.1" >> "$ENV_FILE"
      fi
      log "HOST fijado a 127.0.0.1 (--bind-localhost)."
    else
      log "HOST sin cambios (sena-backend atiende PORT=80 para LAN y NPM Podman)."
    fi

    # Rotar JWT_SECRET si falta o si sigue usando el valor legacy expuesto en Git
    CURRENT_JWT="$(grep -E '^JWT_SECRET=' "$ENV_FILE" | head -n1 | cut -d'=' -f2- || true)"
    if [[ -z "$CURRENT_JWT" || "$CURRENT_JWT" == "$LEGACY_JWT_SECRET" ]]; then
      NEW_JWT="$(openssl rand -hex 48)"
      if grep -q '^JWT_SECRET=' "$ENV_FILE"; then
        sed -i "s|^JWT_SECRET=.*|JWT_SECRET=${NEW_JWT}|" "$ENV_FILE"
      else
        echo "JWT_SECRET=${NEW_JWT}" >> "$ENV_FILE"
      fi
      log "JWT_SECRET rotado a valor aleatorio de 96 caracteres hex."
    else
      log "JWT_SECRET personalizado ya presente; se conserva."
    fi

    # Persistir SECRETS_ENCRYPTION_KEY preservando la clave de .security_keys.json (no romper secretos cifrados)
    if ! grep -q '^SECRETS_ENCRYPTION_KEY=' "$ENV_FILE"; then
      EXISTING_VAULT_KEY=""
      if [[ -f "$KEYS_FILE" ]] && command -v node >/dev/null 2>&1; then
        EXISTING_VAULT_KEY="$(node -e "try{const d=JSON.parse(require('fs').readFileSync(process.argv[1],'utf8'));if(d&&typeof d.encryptionKeyHex==='string'&&d.encryptionKeyHex.length>=64)process.stdout.write(d.encryptionKeyHex);}catch(_){}" "$KEYS_FILE" || true)"
      fi
      if [[ -n "$EXISTING_VAULT_KEY" ]]; then
        echo "SECRETS_ENCRYPTION_KEY=${EXISTING_VAULT_KEY}" >> "$ENV_FILE"
        log "SECRETS_ENCRYPTION_KEY sincronizada desde .security_keys.json (bóveda existente preservada)."
      else
        echo "SECRETS_ENCRYPTION_KEY=$(openssl rand -hex 32)" >> "$ENV_FILE"
        log "SECRETS_ENCRYPTION_KEY generada (no existía .security_keys.json)."
      fi
    else
      log "SECRETS_ENCRYPTION_KEY ya presente en .env; se conserva."
    fi

    # Actualizar SECURITY_IP_WHITELIST
    if grep -q '^SECURITY_IP_WHITELIST=' "$ENV_FILE"; then
      sed -i "s|^SECURITY_IP_WHITELIST=.*|SECURITY_IP_WHITELIST=${WHITELIST_CIDR}|" "$ENV_FILE"
    else
      echo "SECURITY_IP_WHITELIST=${WHITELIST_CIDR}" >> "$ENV_FILE"
    fi
    log "SECURITY_IP_WHITELIST configurada: ${WHITELIST_CIDR}"

    # Permisos estrictos 600 y propietario APP_USER para que PM2 pueda leer .env y .security_keys.json
    chmod 600 "$ENV_FILE"
    if id "$APP_USER" >/dev/null 2>&1; then
      chown "${APP_USER}:${APP_USER}" "$ENV_FILE"
    fi
    if [[ -f "$KEYS_FILE" ]]; then
      chmod 600 "$KEYS_FILE"
      if id "$APP_USER" >/dev/null 2>&1; then
        chown "${APP_USER}:${APP_USER}" "$KEYS_FILE"
      fi
    fi
    log "Permisos 600 y propietario ${APP_USER} aplicados a .env y .security_keys.json."
  else
    echo "  [DRY-RUN] Rotar JWT_SECRET legacy, preservar SECRETS_ENCRYPTION_KEY desde .security_keys.json, fijar SECURITY_IP_WHITELIST=${WHITELIST_CIDR}, chmod 600 + chown ${APP_USER}:${APP_USER}"
  fi
else
  log "AVISO: No se encontró ${ENV_FILE}. Omitiendo paso 1."
fi

# 2. Snippet de seguridad para Nginx nativo (solo si /etc/nginx existe)
log "2/4 Snippet de hardening Nginx (/etc/nginx/snippets/sena-security-hardening.conf)..."
if [[ "$DRY_RUN" -eq 0 ]]; then
  if [[ -d /etc/nginx ]]; then
    mkdir -p /etc/nginx/snippets
    cat > /etc/nginx/snippets/sena-security-hardening.conf <<'EOF'
server_tokens off;
client_max_body_size 100M;
client_body_timeout 30s;
client_header_timeout 30s;
send_timeout 60s;

add_header X-Content-Type-Options "nosniff" always;
add_header X-Frame-Options "SAMEORIGIN" always;
add_header Referrer-Policy "strict-origin-when-cross-origin" always;

# Bloquear archivos ocultos (.env, .git, .security_keys.json, etc.)
location ~ /\.(?!well-known) {
    deny all;
    access_log off;
    log_not_found off;
}

# Bloquear sondas comunes de bots
location ~* /(wp-admin|wp-login\.php|xmlrpc\.php|phpmyadmin|adminer|\.env) {
    return 403;
}
EOF
    if command -v nginx >/dev/null 2>&1; then
      nginx -t >/dev/null 2>&1 && log "Snippet Nginx creado y nginx -t OK." || log "AVISO: nginx -t devolvió advertencia (NPM en contenedor gestiona el tráfico)."
    else
      log "Snippet Nginx creado (binario nginx no instalado en host)."
    fi
  else
    log "OMITIDO: /etc/nginx no existe (Nginx Proxy Manager corre en contenedor)."
  fi
else
  echo "  [DRY-RUN] Escribir /etc/nginx/snippets/sena-security-hardening.conf si existe /etc/nginx"
fi

# 3. Fail2Ban (SSH + abusos)
log "3/4 Configurando Fail2Ban (ignoreip incluye ${WHITELIST_SPACED})..."
if [[ "$DRY_RUN" -eq 0 ]]; then
  if command -v fail2ban-client >/dev/null 2>&1; then
    mkdir -p /etc/fail2ban/jail.d
    cat > /etc/fail2ban/jail.d/sena-automatizador.conf <<EOF
[DEFAULT]
ignoreip = 127.0.0.1/8 ::1 ${WHITELIST_SPACED}
bantime  = 1h
findtime = 10m
maxretry = 6

[sshd]
enabled = true
maxretry = 5
bantime = 2h
EOF
    systemctl restart fail2ban || true
    log "Fail2Ban configurado y reiniciado."
  else
    log "AVISO: fail2ban no está instalado. Instálelo manualmente si lo desea: sudo apt install -y fail2ban (o dnf install -y fail2ban)"
  fi
else
  echo "  [DRY-RUN] Crear /etc/fail2ban/jail.d/sena-automatizador.conf y reiniciar fail2ban"
fi

# 4. Firewall UFW seguro (no bloquea SSH, PostgreSQL, NPM Admin ni Presentación en redes confiables)
log "4/4 Reglas UFW recomendadas:"
cat <<EOF
  ufw default deny incoming
  ufw default allow outgoing
EOF
for cidr in $WHITELIST_SPACED; do
  cat <<EOF
  ufw allow from ${cidr} to any port 22 proto tcp
  ufw allow from ${cidr} to any port 5432 proto tcp
  ufw allow from ${cidr} to any port 81 proto tcp
  ufw allow from ${cidr} to any port 3005 proto tcp
EOF
done
cat <<EOF
  ufw allow 80/tcp
  ufw allow 443/tcp
EOF

if [[ "$APPLY_UFW" -eq 1 ]]; then
  if command -v ufw >/dev/null 2>&1; then
    run_cmd "ufw default deny incoming"
    run_cmd "ufw default allow outgoing"
    for cidr in $WHITELIST_SPACED; do
      run_cmd "ufw allow from ${cidr} to any port 22 proto tcp"
      run_cmd "ufw allow from ${cidr} to any port 5432 proto tcp"
      run_cmd "ufw allow from ${cidr} to any port 81 proto tcp"
      run_cmd "ufw allow from ${cidr} to any port 3005 proto tcp"
    done
    run_cmd "ufw allow 80/tcp"
    run_cmd "ufw allow 443/tcp"
    run_cmd "ufw --force enable"
  else
    log "AVISO: ufw no está instalado en este host (puede estar usando firewalld). Omitiendo UFW."
  fi
else
  log "Pase --apply-ufw manualmente vía SSH si desea activar UFW (no se activa automáticamente desde CI)."
fi

log "Respaldo guardado en: ${BACKUP_DIR}"
log "Tras aplicar manualmente, reinicie la app con: pm2 reload ecosystem.config.js --update-env"
