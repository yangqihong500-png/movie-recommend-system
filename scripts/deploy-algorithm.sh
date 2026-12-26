#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
if [ -f "$ROOT/.env" ]; then
  set -a
  # shellcheck disable=SC1091
  source "$ROOT/.env"
  set +a
fi
SSH_CONTROL_PATH="${SSH_CONTROL_PATH:-/tmp/movie-recommend-ssh}"
SSH_TARGET="${SSH_TARGET:-octave17@100.86.139.95}"
REMOTE_APP_DIR="${REMOTE_APP_DIR:-/home/octave17/course-design/movie-web}"

mvn -f algorithm/pom.xml -q -DskipTests package
ssh -S "$SSH_CONTROL_PATH" -o BatchMode=yes "$SSH_TARGET" "mkdir -p '$REMOTE_APP_DIR'"
scp -o "ControlPath=$SSH_CONTROL_PATH" algorithm/target/movie-als-1.0.jar remote/runner.py remote/stream-runner.py "${SSH_TARGET}:${REMOTE_APP_DIR}/"
