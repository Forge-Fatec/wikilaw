#!/usr/bin/env bash
set -euo pipefail

role=$1
phase=$2
shift 2
cd "/opt/wikilaw/$role"
exec 9>deploy.lock
flock -n 9

case "$role" in
  front)
    export FRONTEND_IMAGE=$1
    services=(frontend)
    port=80
    ;;
  back)
    export BACKEND_IMAGE=$1 EMBEDDINGS_IMAGE=$2
    services=(embeddings backend)
    port=8080
    ;;
  *) exit 2 ;;
esac

# Accept only immutable registry references. Arguments cross an SSH shell.
for reference in "$@"; do
  [[ "$reference" =~ ^[a-z0-9][a-z0-9./:-]*@sha256:[a-f0-9]{64}$ ]] || exit 2
done

compose=(docker compose --project-name "wikilaw-$role" --env-file .env -f "$role.compose.yml")
case "$phase" in
  pull)
    if [[ -n "${GHCR_TOKEN:-}" ]]; then
      export DOCKER_CONFIG
      DOCKER_CONFIG=$(mktemp -d)
      trap 'rm -rf -- "$DOCKER_CONFIG"' EXIT
      printf '%s\n' "$GHCR_TOKEN" | docker login ghcr.io --username "${GHCR_USERNAME:?}" --password-stdin
      unset GHCR_TOKEN
    fi
    "${compose[@]}" config --quiet
    "${compose[@]}" pull "${services[@]}"
    ;;
  apply)
    if [[ "$role" == back ]]; then
      "${compose[@]}" up -d --no-deps --pull never --wait --wait-timeout 660 embeddings
    fi
    "${compose[@]}" up -d --no-deps --pull never "${services[-1]}"
    endpoint=$("${compose[@]}" port "${services[-1]}" "$port")
    deadline=$((SECONDS + 300))
    while ((SECONDS < deadline)); do
      if curl -fs --max-time 3 "http://${endpoint/0.0.0.0:/127.0.0.1:}/api/auth/csrf" >/dev/null; then
        printf '%s %s %s\n' "$(date -u +%FT%TZ)" "$role" "$*" >> deployed-images.log
        exit 0
      fi
      sleep 2
    done
    echo "O serviço $role não respondeu à verificação de prontidão." >&2
    exit 1
    ;;
  *) exit 2 ;;
esac
