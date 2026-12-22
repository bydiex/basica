# Básica

Controle de produtos entregues para outras pessoas venderem: o que está em casa, o que está com cada pessoa, o que vendeu e o que falta receber.

Funciona no navegador em https://basica.bydiex.com e no computador por um aplicativo de Windows que abre o mesmo endereço. É um servidor só e um banco SQLite só, então os dados são sempre os mesmos. Regras de negócio, palavras da tela e API estão em [docs/CONTRATO.md](docs/CONTRATO.md).

| Pasta | O que tem |
|---|---|
| `web/` | telas (React) |
| `server/` | API (Hono) e banco |
| `shared/` | regras, formatos e validações usados pelos dois |
| `desktop/` | aplicativo de Windows (Tauri) |
| `deploy/` | imagem Docker e compose da VPS |

## Rodar

Precisa do Node 24.

```sh
npm install
npm run dev
```

Abra http://localhost:5173. O banco nasce em `data/basica.db`. As variáveis estão explicadas em `.env.example`.

## Publicar

Todo push na `main` confere os tipos, roda os testes e publica `ghcr.io/bydiex/basica` com as tags `latest` e o código do commit. O build acontece no GitHub, nunca na VPS.

Na VPS, uma pasta guarda `compose.yml` (de `deploy/`), `.env` e `baixar/Basica-Instalador.exe`. Para atualizar:

```sh
docker compose pull && docker compose up -d
```

Para voltar uma versão, ponha `TAG=<código do commit>` no `.env` e rode o mesmo comando. Se a imagem for privada, a VPS precisa de `docker login ghcr.io` uma vez.

## Restaurar uma cópia do banco

O servidor guarda uma cópia por dia, das últimas 14, em `/data/backups`. Quem é responsável pela conta também baixa uma cópia em Ajustes.

```sh
docker compose exec basica ls /data/backups
docker compose stop
docker run --rm --user root -v basica-data:/data --entrypoint sh ghcr.io/bydiex/basica:latest -c '
  cp /data/basica.db /data/antes-de-restaurar.db
  rm -f /data/basica.db-wal /data/basica.db-shm
  cp /data/backups/basica-2026-12-20.db /data/basica.db
  chown node:node /data/basica.db'
docker compose up -d
```

Para usar um arquivo baixado, acrescente `-v "$PWD":/copia` ao `docker run` e copie de `/copia/`.

## Gerar o instalador do Windows

Precisa de Windows, Rust e Visual Studio Build Tools (C++).

```sh
cd desktop
npm install
npm run instalador
```

O resultado fica em `desktop/dist/Basica-Instalador.exe`. O aplicativo só abre o site, então mudanças nas telas não pedem instalador novo. Gere outro quando mudar algo em `desktop/`, subindo antes a versão em `desktop/src-tauri/Cargo.toml`.

- O endereço do site fica em `desktop/src-tauri/src/main.rs`. Para testar contra outro servidor, compile com a variável `BASICA_URL=http://localhost:8787`.
- Se `web/public/icon.svg` mudar, rode `npm run icones` em `desktop/`.
- O instalador não tem assinatura digital. Na primeira vez o Windows pode avisar que não conhece o aplicativo: "Mais informações" e depois "Executar assim mesmo".
