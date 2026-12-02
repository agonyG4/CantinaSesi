#!/usr/bin/env bash
# Sobe o CantinaSesi acessível por qualquer PC da rede local.
#
# Uso:
#   ./scripts/serve-lan.sh start    # compila (se preciso) e inicia backend + frontend
#   ./scripts/serve-lan.sh stop     # para os processos iniciados por este script
#   ./scripts/serve-lan.sh status   # mostra processos, portas e URL de acesso
#   ./scripts/serve-lan.sh restart
#
# Variáveis opcionais:
#   API_PORT (padrão 8080), FRONTEND_PORT (padrão 4173),
#   HOST (padrão: IP da LAN detectado; use 0.0.0.0 para todas as interfaces).

set -euo pipefail

repo_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

# Carrega a configuração privada (admin, código de cadastro, diretório de dados)
# antes de subir os processos, para que a conta administrativa do .env valha
# tanto neste script quanto em um start manual.
if [[ -f "$repo_root/.env" ]]; then
  set -a
  # shellcheck disable=SC1091
  source "$repo_root/.env"
  set +a
fi

run_dir="$repo_root/.run"
log_dir="$run_dir/logs"
backend_pid_file="$run_dir/backend.pid"
frontend_pid_file="$run_dir/frontend.pid"
api_port="${API_PORT:-8080}"
frontend_port="${FRONTEND_PORT:-4173}"

mkdir -p "$log_dir"

detect_lan_ip() {
  ip -4 route get 1.1.1.1 2>/dev/null | awk '{for (i = 1; i <= NF; i++) if ($i == "src") { print $(i + 1); exit }}'
}

ufw_is_enabled() {
  [[ -r /etc/ufw/ufw.conf ]] && grep -qi '^ENABLED=yes' /etc/ufw/ufw.conf
}

warn_firewall() {
  if ufw_is_enabled; then
    echo "AVISO: UFW está ativo. Se outro PC não conectar, libere as portas:"
    echo "  ./scripts/open-firewall.sh"
    echo "  (ou: sudo ufw allow $frontend_port/tcp && sudo ufw allow $api_port/tcp)"
  fi
}

lan_ip="$(detect_lan_ip || true)"
lan_ip="${lan_ip:-127.0.0.1}"
host="${HOST:-$lan_ip}"

is_running() {
  local pid_file="$1"
  [[ -f "$pid_file" ]] && kill -0 "$(cat "$pid_file")" 2>/dev/null
}

stop_one() {
  local name="$1" pid_file="$2"
  if is_running "$pid_file"; then
    local pid
    pid="$(cat "$pid_file")"
    kill "$pid" 2>/dev/null || true
    for _ in {1..20}; do
      kill -0 "$pid" 2>/dev/null || break
      sleep 0.1
    done
    kill -9 "$pid" 2>/dev/null || true
    echo "  $name parado (pid $pid)"
  else
    echo "  $name não estava rodando"
  fi
  rm -f "$pid_file"
}

start() {
  if is_running "$backend_pid_file" || is_running "$frontend_pid_file"; then
    echo "Já existe uma instância rodando. Use '$0 restart' ou '$0 stop'."
    status
    return 1
  fi

  echo "Compilando backend (release)..."
  cargo build --workspace --release --manifest-path "$repo_root/Cargo.toml"

  echo "Iniciando backend em 0.0.0.0:$api_port ..."
  (
    cd "$repo_root"
    CANTINA_BIND_ADDRESS="0.0.0.0:$api_port" \
    CANTINA_API_URL="http://127.0.0.1:$api_port" \
      nohup "$repo_root/target/release/cantina-api" \
      > "$log_dir/backend.log" 2>&1 &
    echo $! > "$backend_pid_file"
  )

  echo "Iniciando frontend em 0.0.0.0:$frontend_port ..."
  (
    cd "$repo_root/frontend"
    CANTINA_API_URL="http://127.0.0.1:$api_port" \
    PORT="$frontend_port" \
      nohup node server.mjs \
      > "$log_dir/frontend.log" 2>&1 &
    echo $! > "$frontend_pid_file"
  )

  for _ in {1..50}; do
    if curl -fsS "http://127.0.0.1:$frontend_port/api/v1/health" >/dev/null 2>&1; then
      break
    fi
    sleep 0.2
  done

  status
}

status() {
  local ok=0
  if is_running "$backend_pid_file"; then
    echo "Backend:  rodando (pid $(cat "$backend_pid_file")) em 0.0.0.0:$api_port"
  else
    echo "Backend:  parado"
    ok=1
  fi
  if is_running "$frontend_pid_file"; then
    echo "Frontend: rodando (pid $(cat "$frontend_pid_file")) em 0.0.0.0:$frontend_port"
  else
    echo "Frontend: parado"
    ok=1
  fi
  echo
  echo "Acesse de qualquer PC da rede:"
  echo "  http://$host:$frontend_port"
  echo "  API direta: http://$host:$api_port/health"
  if [[ -n "${CANTINA_ADMIN_EMAIL:-}" ]]; then
    echo "Admin: $CANTINA_ADMIN_EMAIL (senha em $repo_root/.env)"
  else
    echo "Admin: contas de demonstração (admin@example.com)"
  fi
  echo "Logs: $log_dir"
  warn_firewall
  return "$ok"
}

case "${1:-start}" in
  start) start ;;
  stop)
    stop_one "Backend" "$backend_pid_file"
    stop_one "Frontend" "$frontend_pid_file"
    ;;
  restart)
    stop_one "Backend" "$backend_pid_file"
    stop_one "Frontend" "$frontend_pid_file"
    start
    ;;
  status) status ;;
  *)
    echo "Uso: $0 {start|stop|restart|status}" >&2
    exit 2
    ;;
esac
