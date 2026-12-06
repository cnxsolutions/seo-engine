#!/bin/sh
# ─────────────────────────────────────────────────────────────────────────────
# indexer — un ecran virtuel, puis le serveur (par defaut) ou Chrome seul
#
#   serve  le serveur HTTP (src/server.ts) ; Chrome s'ouvre dans l'ecran virtuel
#          a chaque demande : un navigateur avec fenetre, pas « headless »,
#          c'est ce que l'essai du 05/12 a valide aupres de Google.
#   login  Chrome SEUL, sans pilotage, sur Search Console, visible par noVNC sur
#          le port 6080 du conteneur. deploy/indexer-login.sh le publie sur la
#          boucle locale du VPS : on y arrive par un tunnel SSH, jamais
#          directement. Google refuse souvent une connexion faite dans un
#          navigateur pilote : la connexion se fait donc ici, a la main.
# ─────────────────────────────────────────────────────────────────────────────
set -eu

Xvfb :99 -screen 0 1366x900x24 -nolisten tcp >/tmp/xvfb.log 2>&1 &
export DISPLAY=:99
for _ in 1 2 3 4 5 6 7 8 9 10; do
  [ -e /tmp/.X11-unix/X99 ] && break
  sleep 0.5
done

case "${1:-serve}" in
  serve)
    exec node /app/src/server.ts
    ;;
  login)
    # Un Chrome tue au milieu laisse son verrou : sans ce menage, le suivant
    # croit le profil ouvert ailleurs et refuse de demarrer.
    rm -f /profile/SingletonLock /profile/SingletonCookie /profile/SingletonSocket
    x11vnc -display :99 -forever -shared -nopw -localhost -rfbport 5900 -quiet >/tmp/x11vnc.log 2>&1 &
    websockify --web /usr/share/novnc 6080 localhost:5900 >/tmp/novnc.log 2>&1 &
    echo "[indexer] connexion Google : http://localhost:6080/vnc.html?autoconnect=1&resize=scale (par le tunnel SSH)"
    echo "[indexer] une fois connecte : menu ⋮ de Chrome > Quitter"
    exec google-chrome --user-data-dir=/profile --no-first-run --no-default-browser-check --no-sandbox \
      --window-position=0,0 --window-size=1366,900 --lang=fr-FR https://search.google.com/search-console
    ;;
  *)
    echo "usage : serve | login" >&2
    exit 64
    ;;
esac
