#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

read_env_val() {
  local file="$1"
  local key="$2"
  local default_val="$3"
  if [[ -f "$file" ]]; then
    local val
    val=$(grep -E "^${key}=" "$file" | tail -n 1 | cut -d '=' -f2- | tr -d '[:space:]' || true)
    if [[ -n "$val" ]]; then
      echo "$val"
      return
    fi
  fi
  echo "$default_val"
}

AI_PORT="$(read_env_val "$ROOT_DIR/ai-service/.env" "AI_PORT" "8000")"
BACKEND_PORT="$(read_env_val "$ROOT_DIR/backend/.env" "PORT" "5001")"
FRONTEND_PORT="5173"

STARTED_PIDS=()

cleanup() {
  if [[ ${#STARTED_PIDS[@]} -gt 0 ]]; then
    echo ""
    echo "[DRAINCAST AI] Stopping spawned services..."
    for pid in "${STARTED_PIDS[@]}"; do
      kill "$pid" 2>/dev/null || true
    done
  fi
}

trap cleanup EXIT INT TERM

is_port_busy() {
  lsof -nP -iTCP:"$1" -sTCP:LISTEN >/dev/null 2>&1
}

check_health() {
  curl -sf "$1" >/dev/null 2>&1
}

echo "=== DRAINCAST AI Local Stack Check ==="

# 1. AI Service
if is_port_busy "$AI_PORT"; then
  if check_health "http://127.0.0.1:${AI_PORT}/health"; then
    echo "[OK] AI Service already running on port ${AI_PORT}"
  else
    echo "[ERROR] Port ${AI_PORT} is occupied by another process. Free it or set AI_PORT in ai-service/.env."
    exit 1
  fi
else
  echo "[START] Starting Python AI Service on port ${AI_PORT}..."
  (cd "$ROOT_DIR/ai-service" && PYTHONPATH=. .venv/bin/uvicorn main:app --host 0.0.0.0 --port "$AI_PORT" --env-file .env) &
  STARTED_PIDS+=($!)
fi

# 2. Backend API
if is_port_busy "$BACKEND_PORT"; then
  if check_health "http://127.0.0.1:${BACKEND_PORT}/api/health"; then
    echo "[OK] Backend API already running on port ${BACKEND_PORT}"
  else
    echo "[ERROR] Port ${BACKEND_PORT} is occupied by a non-DRAINCAST process (on macOS, AirPlay Receiver often uses 5000)."
    echo "        Update PORT in backend/.env and VITE_BACKEND_ORIGIN in frontend/.env (e.g. 5001)."
    exit 1
  fi
else
  echo "[START] Starting Backend API on port ${BACKEND_PORT}..."
  (cd "$ROOT_DIR/backend" && npm run dev) &
  STARTED_PIDS+=($!)
fi

# 3. Frontend Vite Server
if is_port_busy "$FRONTEND_PORT"; then
  echo "[OK] Frontend port ${FRONTEND_PORT} already active"
else
  echo "[START] Starting Frontend Vite dev server on port ${FRONTEND_PORT}..."
  (cd "$ROOT_DIR/frontend" && npm run dev) &
  STARTED_PIDS+=($!)
fi

if [[ ${#STARTED_PIDS[@]} -eq 0 ]]; then
  echo "All DRAINCAST AI services are already running at http://localhost:${FRONTEND_PORT}/"
  exit 0
fi

echo "Press Ctrl+C to stop services started by this script."
wait
