# syntax=docker/dockerfile:1
# Image du jeu (PRD M19, ticket 1 ; ADR 0016) : un serveur de fichiers statiques, rien d'autre.
#   docker compose up --build   puis   http://localhost:8080
# Les étapes de build tournent sur l'architecture de la machine qui construit ($BUILDPLATFORM) :
# le WASM et le bundle Vite n'en dépendent pas. Seule l'image finale est propre à la cible.

# 1. Rust vers WASM : rro_web.wasm (le moteur, dans l'AudioWorklet) et rro_page.wasm (le Judge et
#    la Timeline, sur le thread principal), comme web/scripts/build-wasm.mjs (ADR 0014 amendé).
FROM --platform=$BUILDPLATFORM rust:1.100.1-slim-bookworm AS wasm
WORKDIR /src
COPY rust-toolchain.toml Cargo.toml Cargo.lock ./
COPY engine/ engine/
RUN --mount=type=cache,target=/usr/local/cargo/registry \
    --mount=type=cache,target=/src/target,sharing=locked \
    cargo build -p rro-web -p rro-page --release --target wasm32-unknown-unknown --locked \
 && mkdir /wasm \
 && cp target/wasm32-unknown-unknown/release/rro_web.wasm target/wasm32-unknown-unknown/release/rro_page.wasm /wasm/

# 2. Build Vite : le jeu et la calibration, sans le banc d'essai (vite.config.ts).
FROM --platform=$BUILDPLATFORM node:22.23.5-bookworm-slim AS web
WORKDIR /src/web
COPY web/package.json web/package-lock.json ./
RUN --mount=type=cache,target=/root/.npm npm ci --no-audit --no-fund
COPY web/ ./
# Le manifeste, les mix.json et les Charts des Mix livrés : vite build les copie dans dist/content/.
COPY content/ /src/content/
COPY --from=wasm /wasm/ public/
# `vite build` directement : le script `build` reconstruirait le WASM (prebuild).
# La version affichée dans les Réglages : le tag Git, « dev » sans lui (`.git` n'est pas dans le contexte).
ARG RRO_VERSION=
RUN RRO_VERSION="$RRO_VERSION" npx vite build
# L'audio est dans l'image, sur la même origine. Sans config.json, le jeu prendrait la même base,
# mais le 404 de sa requête s'afficherait en erreur dans la console du joueur.
RUN echo '{ "contenu": "/content/" }' > dist/config.json

# 3. L'audio des Mix livrés, servi sous /content/<empreinte>/ (la base que donne config.json) :
#    tools/fetch-content.mjs le récupère depuis https://content.dj-rro.party/ (R2, ADR 0019) et
#    vérifie l'Empreinte de chaque Mix du manifeste avec ses Charts ; un écart fait échouer le build
#    (PRD M17, ticket 4). Sans Mix livré, le dossier reste vide.
FROM --platform=$BUILDPLATFORM node:22.23.5-bookworm-slim AS contenu
WORKDIR /src
COPY tools/fetch-content.mjs tools/
COPY tools/contenu/ tools/contenu/
COPY content/ content/
RUN mkdir /content && node tools/fetch-content.mjs --content content --sortie /content

# 4. Le serveur : Caddy, en-têtes COOP/COEP et cache dans le Caddyfile.
FROM caddy:2.11.9-alpine
COPY Caddyfile /etc/caddy/Caddyfile
COPY --from=web /src/web/dist/ /srv/
COPY --from=contenu /content/ /srv/content/
EXPOSE 8080
