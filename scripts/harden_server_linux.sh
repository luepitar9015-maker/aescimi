#!/usr/bin/env bash
# ==============================================================================
# Hardening de Infraestructura — Automatizador SENA (Ubuntu / Linux 192.168.8.164)
# Fase 5 del Plan de Seguridad (idempotente, con respaldo automático y --dry-run)
#
# Uso:
#   sudo bash scripts/harden_server_linux.sh --dry-run
#   sudo bash scripts/harden_server_linux.sh
#   sudo bash scripts/harden_server_linux.sh --apply-ufw
# ==============================================================================
set -euo pipefail

APP_DIR="${APP_DIR:-/home/cimi/aescimi}"
ENV_FILE="${APP_DIR}/backend/.env"
WHITELIST_CIDR="${WHITELIST_CIDR:-192.168.8.0/24}"
DRY_RUN=0
APPLY_UFW=0

for arg in "$@"; do
  case "$arg" in
    --dry-run) DRY_RUN=1 ;;
    --apply-ufw) APPLY_UFW=1 ;;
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
log "Modo DRY_RUN=${DRY_RUN} | APPLY_UFW=${APPLY_UFW} | WHITELIST=${WHITELIST_CIDR}"
run_cmd "mkdir -p '${BACKUP_DIR}'"

# 1. Endurecer backend/.env (HOST=127.0.0.1, JWT_SECRET 96 hex, SECRETS_ENCRYPTION_KEY 64 hex)
if [[ -f "$ENV_FILE" ]]; then
  log "1/4 Respaldando y endureciendo ${ENV_FILE}..."
  run_cmd "cp '${ENV_FILE}' '${BACKUP_DIR}/backend.env.bak'"
  if [[ "$DRY_RUN" -eq 0 ]]; then
    if ! grep -q '^HOST=' "$ENV_FILE"; then
      echo "HOST=127.0.0.1" >> "$ENV_FILE"
    else
      sed -i 's/^HOST=.*/HOST=127.0.0.1/' "$ENV_FILE"
    fi
    if ! grep -q '^JWT_SECRET=' "$ENV_FILE"; then
      echo "JWT_SECRET=$(openssl rand -hex 48)" >> "$ENV_FILE"
    fi
    if ! grep -q '^SECRETS_ENCRYPTION_KEY=' "$ENV_FILE"; then
      echo "SECRETS_ENCRYPTION_KEY=$(openssl rand -hex 32)" >> "$ENV_FILE"
    fi
    if ! grep -q '^SECURITY_IP_WHITELIST=' "$ENV_FILE"; then
      echo "SECURITY_IP_WHITELIST=${WHITELIST_CIDR}" >> "$ENV_FILE"
    fi
    chmod 600 "$ENV_FILE"
  else
    echo "  [DRY-RUN] Configurar HOST=127.0.0.1, JWT_SECRET, SECRETS_ENCRYPTION_KEY y SECURITY_IP_WHITELIST=${WHITELIST_CIDR}"
  fi
else
  log "AVISO: No se encontró ${ENV_FILE}. Omitiendo paso 1."
fi

# 2. Snippet de seguridad para Nginx / OpenResty
log "2/4 Creando snippet de hardening Nginx (/etc/nginx/snippets/sena-security-hardening.conf)..."
if [[ "$DRY_RUN" -eq 0 ]]; then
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
else
  echo "  [DRY-RUN] Escribir /etc/nginx/snippets/sena-security-hardening.conf"
fi

# 3. Fail2Ban (SSH + abusos HTTP 401/403)
log "3/4 Configurando Fail2Ban (ignoreip incluye ${WHITELIST_CIDR})..."
if [[ "$DRY_RUN" -eq 0 ]]; then
  if command -v fail2ban-client >/dev/null 2>&1; then
    mkdir -p /etc/fail2ban/jail.d
    cat > /etc/fail2ban/jail.d/sena-automatizador.conf <<EOF
[DEFAULT]
ignoreip = 127.0.0.1/8 ::1 ${WHITELIST_CIDR}
bantime  = 1h
findtime = 10m
maxretry = 6

[sshd]
enabled = true
maxretry = 5
bantime = 2h
EOF
    systemctl restart fail2ban || true
  else
    log "AVISO: fail2ban no está instalado. Instálelo con: sudo apt install -y fail2ban"
  fi
else
  echo "  [DRY-RUN] Crear /etc/fail2ban/jail.d/sena-automatizador.conf y reiniciar fail2ban"
fi

# 4. Firewall UFW seguro (no bloquea SSH desde la LAN institucional)
log "4/4 Reglas UFW recomendadas:"
cat <<EOF
  ufw default deny incoming
  ufw default allow outgoing
  ufw allow from ${WHITELIST_CIDR} to any port 22 proto tcp
  ufw allow from ${WHITELIST_CIDR} to any port 5432 proto tcp
  ufw allow 80/tcp
  ufw allow 443/tcp
  ufw deny 3000/tcp
EOF

if [[ "$APPLY_UFW" -eq 1 ]]; then
  if command -v ufw >/dev/null 2>&1; then
    run_cmd "ufw default deny incoming"
    run_cmd "ufw default allow outgoing"
    run_cmd "ufw allow from ${WHITELIST_CIDR} to any port 22 proto tcp"
    run_cmd "ufw allow from ${WHITELIST_CIDR} to any port 5432 proto tcp"
    run_cmd "ufw allow 80/tcp"
    run_cmd "ufw allow 443/tcp"
    run_cmd "ufw deny 3000/tcp"
    run_cmd "ufw --force enable"
  else
    log "AVISO: ufw no está instalado. Instálelo con: sudo apt install -y ufw"
  fi
else
  log "Pase --apply-ufw para aplicar automáticamente las reglas de firewall."
fi

log "Respaldo guardado en: ${BACKUP_DIR}"
log "Tras aplicar, reinicie la app con: pm2 restart all --update-env"
