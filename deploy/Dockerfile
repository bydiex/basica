# syntax=docker/dockerfile:1
# Rode a partir da raiz do projeto: docker build -f deploy/Dockerfile .
# Com o resultado já compilado em outra máquina, --build-context construir=PASTA pula a etapa construir
# e usa PASTA/app/dist. É o que scripts/publicar.sh faz.

FROM node:24-slim AS construir
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts --no-audit --no-fund
COPY tsconfig.json vite.config.ts ./
COPY shared shared
COPY server server
COPY web web
RUN npm run build

FROM node:24-slim AS dependencias
WORKDIR /app
COPY package.json package-lock.json ./
# better-sqlite3 traz o binário do Linux dentro do pacote, então nenhum script de instalação é necessário.
# A última linha interrompe a montagem se ele não carregar.
RUN npm ci --omit=dev --ignore-scripts --no-audit --no-fund \
  && cd node_modules/better-sqlite3 \
  && rm -rf deps src \
  && find prebuilds -type f ! -name "linux-$(node -p process.arch).node" -delete \
  && cd /app \
  && node -e "new (require('better-sqlite3'))(':memory:').prepare('SELECT 1').get()"

FROM node:24-slim
# TMPDIR no volume: a cópia de segurança passa por um arquivo temporário, que em /tmp ocuparia memória.
ENV NODE_ENV=production PORT=8787 DATA_DIR=/data TMPDIR=/data/tmp
WORKDIR /app
COPY --from=dependencias /app/node_modules node_modules
COPY --from=construir /app/dist dist
COPY package.json ./
RUN mkdir -p /data/tmp dist/web/baixar && chown -R node:node /data
USER node
VOLUME /data
EXPOSE 8787
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD ["node", "-e", "fetch(`http://127.0.0.1:${process.env.PORT}/api/health`).then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]
CMD ["node", "dist/server/index.js"]
