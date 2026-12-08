#!/usr/bin/env bash
set -euo pipefail

: "${FRONT_SSH:?}" "${BACK_SSH:?}" "${FRONTEND_IMAGE:?}" "${BACKEND_IMAGE:?}" "${EMBEDDINGS_IMAGE:?}"
: "${WIKILAW_URL:?}" "${SMOKE_LOGIN:?}" "${SMOKE_PASSWORD:?}" "${SMOKE_TERM:?}"
for reference in "$FRONTEND_IMAGE" "$BACKEND_IMAGE" "$EMBEDDINGS_IMAGE"; do
  [[ "$reference" =~ ^[a-z0-9][a-z0-9./:-]*@sha256:[a-f0-9]{64}$ ]] || exit 2
done
script="$(dirname -- "${BASH_SOURCE[0]}")/deploy.sh"
ssh_options=(-o BatchMode=yes -o StrictHostKeyChecking=yes -o ConnectTimeout=15)

# Finish both pulls before replacing any service.
for phase in pull apply; do
  ssh "${ssh_options[@]}" -p "${BACK_SSH_PORT:-22}" -- "$BACK_SSH" bash -s -- back "$phase" "$BACKEND_IMAGE" "$EMBEDDINGS_IMAGE" < "$script"
  ssh "${ssh_options[@]}" -p "${FRONT_SSH_PORT:-22}" -- "$FRONT_SSH" bash -s -- front "$phase" "$FRONTEND_IMAGE" < "$script"
done
python3 "$(dirname -- "$script")/smoke.py"
