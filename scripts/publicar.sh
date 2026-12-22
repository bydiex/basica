#!/usr/bin/env bash
# Publica na VPS o que já está compilado em dist/. A VPS só empacota, não compila.
#   npm run build && bash scripts/publicar.sh
set -euo pipefail
cd "$(dirname "$0")/.."
vps=${BASICA_VPS:-diex-vps}
pasta=${BASICA_PASTA:-/data/basica}
versao=$(git rev-parse --short=12 HEAD)
[ -f dist/server/index.js ] && [ -f dist/web/index.html ] || { echo 'Falta compilar: npm run build'; exit 1; }
[ -z "$(git status --porcelain)" ] || versao="$versao-local"

tar -cz package.json package-lock.json .dockerignore deploy dist | ssh "$vps" "
  set -e
  mkdir -p '$pasta/baixar' && cd '$pasta'
  rm -rf montar && mkdir -p montar/pronto/app
  tar -xz -C montar && mv montar/dist montar/pronto/app/dist
  cp montar/deploy/compose.yml compose.yml
  test -f .env || { echo 'Falta $pasta/.env'; exit 1; }
  nice docker buildx build --load -q -f montar/deploy/Dockerfile --build-context construir=montar/pronto \
    -t ghcr.io/bydiex/basica:latest -t ghcr.io/bydiex/basica:$versao montar
  rm -rf montar
  docker compose up -d --wait --wait-timeout 90
  docker compose ps
"
echo "No ar: $versao"
