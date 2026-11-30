#!/usr/bin/env bash
# Libera no UFW as portas do frontend e da API para acesso pela rede local.
# Pede a senha do sudo no terminal, se necessário.
#
# Uso: ./scripts/open-firewall.sh

set -euo pipefail

frontend_port="${FRONTEND_PORT:-4173}"
api_port="${API_PORT:-8080}"

if [[ "${EUID}" -ne 0 ]]; then
  exec sudo -- "$0" "$@"
fi

if ! command -v ufw >/dev/null 2>&1; then
  echo "UFW não está instalado; nada a fazer." >&2
  exit 1
fi

ufw allow "$frontend_port/tcp" comment 'CantinaSesi frontend'
ufw allow "$api_port/tcp" comment 'CantinaSesi API'
ufw reload >/dev/null
echo
ufw status verbose
