#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
if [ -f "$ROOT/.env" ]; then
  set -a
  # shellcheck disable=SC1091
  source "$ROOT/.env"
  set +a
fi
SSH_CONTROL_PATH="${SSH_CONTROL_PATH:-/tmp/movie-recommend-ssh}"
SSH_TARGET="${SSH_TARGET:-octave17@100.86.139.95}"
DB_PORT="${DB_PORT:-3307}"
exec ssh -M -S "$SSH_CONTROL_PATH" -o ExitOnForwardFailure=yes -o ServerAliveInterval=30 -N -L "127.0.0.1:${DB_PORT}:127.0.0.1:3306" "$SSH_TARGET"
