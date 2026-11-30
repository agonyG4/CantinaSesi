#!/usr/bin/env bash
# Monitora a rede local e a saúde do CantinaSesi.
#
# - Registra toda troca de IP da LAN em .run/logs/monitor.log.
# - Como backend e frontend escutam em 0.0.0.0, trocar de IP não exige
#   reinício: o monitor apenas informa a nova URL de acesso.
# - Se um serviço que estava rodando morrer inesperadamente (PID file ainda
#   existe), tenta reiniciar via scripts/serve-lan.sh restart.
#
# Uso:
#   ./scripts/net-monitor.sh start
#   ./scripts/net-monitor.sh stop
#   ./scripts/net-monitor.sh status
#   ./scripts/net-monitor.sh log
#
# Variáveis: POLL_SECONDS (padrão 5), RESTART_COOLDOWN_SECONDS (padrão 60).

set -euo pipefail

repo_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
run_dir="$repo_root/.run"
log_dir="$run_dir/logs"
pid_file="$run_dir/monitor.pid"
log_file="$log_dir/monitor.log"
backend_pid_file="$run_dir/backend.pid"
frontend_pid_file="$run_dir/frontend.pid"
poll_seconds="${POLL_SECONDS:-5}"
cooldown_seconds="${RESTART_COOLDOWN_SECONDS:-60}"

mkdir -p "$log_dir"

log() {
  printf '%s %s\n' "$(date '+%Y-%m-%d %H:%M:%S')" "$*" >> "$log_file"
}

detect_lan_ip() {
  ip -4 route get 1.1.1.1 2>/dev/null | awk '{for (i = 1; i <= NF; i++) if ($i == "src") { print $(i + 1); exit }}'
}

pid_alive() {
  local file="$1"
  [[ -f "$file" ]] && kill -0 "$(cat "$file")" 2>/dev/null
}

service_pid_file_exists() {
  [[ -f "$1" ]]
}

monitor_loop() {
  local last_ip="" last_restart=0 consecutive_restarts=0
  log "monitor iniciado (pid $$, intervalo ${poll_seconds}s)"

  while :; do
    local ip
    ip="$(detect_lan_ip || true)"
    ip="${ip:-offline}"

    if [[ "$ip" != "$last_ip" ]]; then
      if [[ -z "$last_ip" ]]; then
        log "IP da LAN: $ip — acesse http://$ip:4173"
      elif [[ "$ip" == "offline" ]]; then
        log "rede indisponível (sem IP de LAN); serviços continuam escutando em 0.0.0.0"
      else
        log "IP da LAN mudou: $last_ip -> $ip — nova URL: http://$ip:4173 (sem reinício necessário)"
      fi
      last_ip="$ip"
    fi

    local needs_restart=0
    if service_pid_file_exists "$backend_pid_file" && ! pid_alive "$backend_pid_file"; then
      log "backend morreu inesperadamente (pid $(cat "$backend_pid_file"))"
      needs_restart=1
    fi
    if service_pid_file_exists "$frontend_pid_file" && ! pid_alive "$frontend_pid_file"; then
      log "frontend morreu inesperadamente (pid $(cat "$frontend_pid_file"))"
      needs_restart=1
    fi

    if (( needs_restart )); then
      local now
      now="$(date +%s)"
      if (( now - last_restart < cooldown_seconds )); then
        log "reinício adiado (cooldown de ${cooldown_seconds}s)"
      elif (( consecutive_restarts >= 3 )); then
        log "limite de 3 reinícios consecutivos atingido; intervenção manual necessária"
      else
        log "tentando reiniciar serviços..."
        if "$repo_root/scripts/serve-lan.sh" restart >> "$log_file" 2>&1; then
          log "serviços reiniciados"
          consecutive_restarts=$((consecutive_restarts + 1))
        else
          log "falha ao reiniciar serviços (veja $log_dir/backend.log e frontend.log)"
          consecutive_restarts=$((consecutive_restarts + 1))
        fi
        last_restart="$now"
      fi
    else
      consecutive_restarts=0
    fi

    sleep "$poll_seconds"
  done
}

start() {
  if pid_alive "$pid_file"; then
    echo "Monitor já está rodando (pid $(cat "$pid_file"))."
    return 0
  fi
  nohup "$0" _loop >> "$log_file" 2>&1 &
  echo $! > "$pid_file"
  sleep 0.5
  if pid_alive "$pid_file"; then
    echo "Monitor iniciado (pid $(cat "$pid_file")). Log: $log_file"
  else
    echo "Falha ao iniciar o monitor. Veja $log_file" >&2
    return 1
  fi
}

stop() {
  if pid_alive "$pid_file"; then
    local pid
    pid="$(cat "$pid_file")"
    kill "$pid" 2>/dev/null || true
    sleep 0.3
    kill -9 "$pid" 2>/dev/null || true
    echo "Monitor parado (pid $pid)."
  else
    echo "Monitor não estava rodando."
  fi
  rm -f "$pid_file"
}

status() {
  if pid_alive "$pid_file"; then
    echo "Monitor: rodando (pid $(cat "$pid_file"))"
  else
    echo "Monitor: parado"
  fi
  local ip
  ip="$(detect_lan_ip || true)"
  echo "IP atual: ${ip:-offline}"
  echo "URL: http://${ip:-<sem-rede>}:4173"
  echo "Log: $log_file"
  [[ -f "$log_file" ]] && { echo "--- últimas linhas ---"; tail -n 8 "$log_file"; }
}

case "${1:-start}" in
  start) start ;;
  stop) stop ;;
  status) status ;;
  log) tail -n 50 -f "$log_file" ;;
  _loop) monitor_loop ;;
  *)
    echo "Uso: $0 {start|stop|status|log}" >&2
    exit 2
    ;;
esac
