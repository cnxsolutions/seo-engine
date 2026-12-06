#!/usr/bin/env bash
# ─────────────────────────────────────────────────────────────────────────────
# SEO Engine — se reconnecter a Google pour l'indexer, execute SUR LE VPS
#
# Quand l'ecran Indexation dit « session Google a reconnecter » (ou au tout
# premier usage) :
#
#   1. sur le VPS :     bash /opt/seo-engine/indexer-login.sh
#   2. sur ton poste :  ssh -N -L 6080:127.0.0.1:6080 deploy@<vps>
#   3. dans le navigateur du poste :
#                       http://localhost:6080/vnc.html?autoconnect=1&resize=scale
#   4. se connecter au compte Google (double authentification comprise), verifier
#      que les sites apparaissent dans Search Console, puis menu ⋮ > Quitter.
#   5. dans l'outil : Indexation > « Reprendre ».
#
# Ce que le script garantit :
#   - le port 6080 n'est publie que sur 127.0.0.1 : rien n'est expose a
#     Internet, aucun pare-feu ni vhost n'est touche ;
#   - l'indexer est arrete pendant la connexion (un profil Chrome ne s'ouvre
#     qu'une fois) et TOUJOURS relance a la fin, meme apres un Ctrl+C.
# ─────────────────────────────────────────────────────────────────────────────

set -euo pipefail

APP_DIR=/opt/seo-engine
COMPOSE_FILE=docker-compose.prod.yml

cd "$APP_DIR"

# La version de l'indexer en service : `ghcr.io/…/seo-engine:indexer-sha-xxxxxxx`.
current="$(docker inspect --format '{{.Config.Image}}' seo-engine-indexer 2>/dev/null || true)"
if [[ -z "$current" ]]; then
  echo "ERREUR — le conteneur seo-engine-indexer n'existe pas : deployer d'abord (docs/deploiement.md)."
  exit 1
fi
IMAGE="${current%:*}"
tag="${current##*:}"
IMAGE_TAG="${tag#indexer-}"
export IMAGE IMAGE_TAG

install -d -m 700 indexer indexer/profile indexer/screens

docker compose -f "$COMPOSE_FILE" stop indexer
trap 'echo "[login] relance de l indexer"; docker compose -f "$COMPOSE_FILE" start indexer' EXIT

echo "[login] Chrome demarre. Depuis ton poste :"
echo "        ssh -N -L 6080:127.0.0.1:6080 deploy@<vps>"
echo "        puis http://localhost:6080/vnc.html?autoconnect=1&resize=scale"
docker compose -f "$COMPOSE_FILE" run --rm --no-deps -p 127.0.0.1:6080:6080 indexer login
