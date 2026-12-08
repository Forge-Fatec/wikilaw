#!/usr/bin/env bash
# Mede o tempo de resposta do GET /api/dashboard em cinco recortes (SCRUM-322).
# Cada recorte tem uma chamada de aquecimento e depois RODADAS chamadas medidas.
# Uso: SENHA='...' [BASE=http://localhost:8080] [LOGIN=Admin] [RODADAS=10] ./dashboard-bench.sh
set -euo pipefail
: "${SENHA:?defina SENHA com a senha do usuário de LOGIN}"
BASE=${BASE:-http://localhost:8080}
LOGIN=${LOGIN:-Admin}
RODADAS=${RODADAS:-10}
JAR=$(mktemp); trap 'rm -f "$JAR"' EXIT

# O token do header vem do corpo de /api/auth/csrf, não do cookie.
TOKEN=$(curl -sf -c "$JAR" -b "$JAR" "$BASE/api/auth/csrf" | python3 -c 'import json,sys;print(json.load(sys.stdin)["token"])')
curl -sf -c "$JAR" -b "$JAR" -H "X-XSRF-TOKEN: $TOKEN" -H 'Content-Type: application/json' \
  -d "{\"login\":\"$LOGIN\",\"senha\":\"$SENHA\"}" "$BASE/api/auth/login" -o /dev/null

medir() {
  local nome=$1 qs=$2 tempos=() total
  curl -sf -b "$JAR" "$BASE/api/dashboard?$qs" -o /dev/null
  for _ in $(seq "$RODADAS"); do
    tempos+=("$(curl -sf -b "$JAR" "$BASE/api/dashboard?$qs" -o /dev/null -w '%{time_total}')")
  done
  total=$(curl -sf -b "$JAR" "$BASE/api/dashboard?$qs" | python3 -c 'import json,sys;print(json.load(sys.stdin)["indicadores"]["totalDecisoes"])')
  printf '%s\n' "${tempos[@]}" | sort -n | awk -v n="$nome" -v t="$total" \
    '{a[NR]=$1*1000} END{printf "%-34s %8s decisões  mediana %7.0f ms  mín %7.0f ms  máx %7.0f ms\n", n, t, a[int((NR+1)/2)], a[1], a[NR]}'
}

medir "sem termo (acervo inteiro)"   ""
medir "termo: consumidor"            "termo=consumidor"
medir "termo + tribunal TJSP"        "termo=consumidor&tribunal=TJSP"
medir "termo + período 2020-2022"    "termo=consumidor&dataDe=2020-01-01&dataAte=2022-12-31"
medir "sem termo + clique em Provido" "resultado=Provido"
