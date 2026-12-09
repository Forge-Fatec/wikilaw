#!/usr/bin/env bash
set -euo pipefail

: "${FRONT_SSH:?}" "${BACK_SSH:?}" "${FRONTEND_IMAGE:?}" "${BACKEND_IMAGE:?}" "${EMBEDDINGS_IMAGE:?}"
: "${WIKILAW_URL:?}" "${SMOKE_LOGIN:?}" "${SMOKE_PASSWORD:?}" "${SMOKE_TERM:?}"
for reference in "$FRONTEND_IMAGE" "$BACKEND_IMAGE" "$EMBEDDINGS_IMAGE"; do
  [[ "$reference" =~ ^[a-z0-9][a-z0-9./:-]*@sha256:[a-f0-9]{64}$ ]] || exit 2
done
script="$(dirname -- "${BASH_SOURCE[0]}")/deploy.sh"
ssh_options=(-o BatchMode=yes -o StrictHostKeyChecking=yes -o ConnectTimeout=15)

run_remote() {
  local host=$1 port=$2 role=$3 phase=$4
  shift 4
  {
    # Pass the job credential through SSH stdin only for the image pull.
    if [[ "$phase" == pull && -n "${GHCR_TOKEN:-}" ]]; then
      printf 'export GHCR_USERNAME=%q GHCR_TOKEN=%q\n' "${GHCR_USERNAME:?}" "$GHCR_TOKEN"
    fi
    cat "$script"
  } | ssh "${ssh_options[@]}" -p "$port" -- "$host" bash -s -- "$role" "$phase" "$@"
}

# Finish both pulls before replacing any service.
for phase in pull apply; do
  run_remote "$BACK_SSH" "${BACK_SSH_PORT:-22}" back "$phase" "$BACKEND_IMAGE" "$EMBEDDINGS_IMAGE"
  run_remote "$FRONT_SSH" "${FRONT_SSH_PORT:-22}" front "$phase" "$FRONTEND_IMAGE"
done
python3 "$(dirname -- "$script")/smoke.py"
