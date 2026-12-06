# ─────────────────────────────────────────────────────────────────────────────
# indexer — Google Chrome et Playwright, pour « Demander l'indexation » (L10b)
#
# Une image a part, pour que l'application ne transporte pas un navigateur de
# plusieurs centaines de Mo, et que Chrome — connecte au compte Google du
# proprietaire — vive dans un conteneur qui n'expose qu'UNE action
# (src/server.ts). Construite par la CI comme l'application, jamais sur le VPS.
#
# Pas de TypeScript a compiler : Node 22.18+ execute les .ts tels quels.
# ─────────────────────────────────────────────────────────────────────────────

ARG NODE_IMAGE=node:22-bookworm-slim
FROM ${NODE_IMAGE}

# xvfb : l'ecran virtuel ou Chrome ouvre sa fenetre. x11vnc, novnc, websockify :
# la reconnexion a Google (mode `login` seulement). Les polices : un Search
# Console sans police tombe en carres, et la capture d'un ecran inattendu ne
# servirait a rien.
RUN apt-get update \
 && apt-get install -y --no-install-recommends ca-certificates curl xvfb x11vnc novnc websockify fonts-liberation fonts-noto-color-emoji \
 && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY package.json package-lock.json ./
# Google Chrome stable (`channel: 'chrome'`), pas le Chromium de Playwright :
# c'est le navigateur que Google voit tous les jours.
RUN npm ci --omit=dev --no-audit --no-fund \
 && npx playwright-core install --with-deps chrome \
 && rm -rf /var/lib/apt/lists/* /root/.cache /root/.npm

COPY entry.sh /usr/local/bin/indexer-entry
COPY src ./src

ENV NODE_ENV=production HOME=/tmp
# L'utilisateur `node` (1000) : le meme identifiant que `deploy` sur le VPS, qui
# possede /opt/seo-engine/indexer/ ou vit le profil Chrome.
USER node
EXPOSE 8080
ENTRYPOINT ["/usr/local/bin/indexer-entry"]
CMD ["serve"]
