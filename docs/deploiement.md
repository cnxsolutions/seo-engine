# Deploiement — de la branche a la production

Ce document est le mode d'emploi complet de la chaine CI/CD. Il remplace la
procedure « `git pull` puis `docker compose up -d --build` sur le VPS » : le
serveur ne construit plus rien.

---

## 1. La chaine, en une image

```
  branche feat/xxx
        |
        +-- push ----------> CI (ci.yml)
        |                    |- lint + types + tests (889 tests)
        |                    +- build Docker, sans publication
        |                          |
        |                    PR verte ?
        v
   merge sur main
        |
        +-- push ----------> Deploiement (deploy.yml)
                             |- lint + types + tests  (a nouveau : main est la
                             |                         seule branche qui compte)
                             |- build + push
                             |    ghcr.io/cnxsolutions/seo-engine:sha-xxxxxxx
                             +- ssh VPS
                                  |- docker compose pull   (image deja construite)
                                  |- docker compose up -d  (~10 s de coupure)
                                  |- attente du healthcheck (max 120 s)
                                  +- echec ? retour arriere automatique
```

Duree typique : **2 min de CI sur la PR, 3 a 4 min du merge a la production.**

---

## 2. Mise en place — a faire une seule fois

### 2.1 Le serveur

Le script est ecrit pour **cohabiter avec ce qui tourne deja** : il suppose un
VPS qui heberge d'autres sites derriere nginx, et ne reconfigure rien de ce
qu'il trouve en place.

En root, sur le serveur :

```bash
curl -fsSL https://raw.githubusercontent.com/cnxsolutions/seo-engine/main/deploy/bootstrap.sh -o bootstrap.sh
bash bootstrap.sh seo.mondomaine.fr
```

Il installe Docker et nginx **s'ils manquent**, cree l'utilisateur non-root
`deploy` avec sa cle SSH, ajoute un vhost vers `127.0.0.1:3000`, obtient le
certificat avec certbot, puis affiche les quatre valeurs a copier dans GitHub.
Il est rejouable : chaque etape verifie avant d'agir.

> **Il s'arrete plutot que de casser l'existant.** Trois garde-fous :
> il refuse de demarrer si le domaine ne resout pas **vers cette machine**
> (sans quoi certbot echoue et Let's Encrypt plafonne les reessais) ; il refuse
> d'ecraser un vhost deja present ; et il ne recharge nginx qu'apres un
> `nginx -t` reussi — une conf invalide rechargee ferait tomber **tous** les
> sites du serveur, pas seulement celui-ci.
>
> **Il ne touche pas au pare-feu**, volontairement : activer `ufw` sur un
> serveur en production n'ouvrirait que 22/80/443 et couperait tout le reste
> (base distante, monitoring, mail, sauvegardes). Il affiche l'etat constate,
> a toi de verifier que 80 et 443 sont joignables.

**Dimensionnement.** Le VPS ne construit plus l'image : il ne fait que la tirer
et l'executer. Le conteneur tourne confortablement avec **2 Go de RAM**. C'est
le `next build`, desormais fait par GitHub, qui en reclamait 2 a lui seul. En
cohabitation, compte cette enveloppe **en plus** de ce que consomment les sites
deja presents.

### 2.2 Le fichier de configuration

Il n'est **jamais** televerse par la CI, et aucune cle applicative ne transite
par GitHub. Sur le serveur :

```bash
curl -fsSL https://raw.githubusercontent.com/cnxsolutions/seo-engine/main/.env.example \
  -o /opt/seo-engine/.env
nano /opt/seo-engine/.env
chown deploy:deploy /opt/seo-engine/.env && chmod 600 /opt/seo-engine/.env
```

`.env.example` documente chaque variable. Deux sont bloquantes :
`APP_ACCESS_SECRET` et `WORDPRESS_WEBHOOK_SECRET` — sans elles l'application
repond `503` sur tout. Les generer avec `openssl rand -base64 32`.

L'espace client (`/espace`) demande en plus `NEXT_PUBLIC_SUPABASE_ANON_KEY`
(la cle publique du projet) : sans elle, lui seul repond `503`. Et, dans le
tableau de bord Supabase du projet heberge, une fois pour toutes :

- Authentication > Sign In / Providers : inscription libre **coupee**, fournisseur
  e-mail **actif** ;
- Authentication > URL Configuration : Site URL `https://seo.mondomaine.fr` (le
  lien des e-mails y renvoie, vers `/auth/callback`) ;
- Authentication > Email Templates > Magic Link : objet « Votre code d'accès —
  CNX SEO Engine », corps = `supabase/templates/code-connexion.html` ;
- code a 6 chiffres valable 1 heure (Email OTP length / expiration) ;
- SMTP personnalise (expediteur `contact@cnx-solutions.fr`) : le SMTP integre de
  Supabase plafonne a quelques e-mails par heure.

Les e-mails des demandes (L7) partent de l'application elle-meme, par le
compte SMTP du site CNX : `SMTP_HOST`, `SMTP_PORT` (`SMTP_SECURE=true` pour
465), `SMTP_USER`, `SMTP_PASSWORD`, `OPERATOR_EMAIL=contact@cnx-solutions.fr`
et `APP_PUBLIC_URL=https://seo.mondomaine.fr` (les liens des e-mails). Sans
`SMTP_HOST` ou sans `APP_PUBLIC_URL`, rien ne part : le journal le dit une fois
(`[emails] aucun envoi : …`), et les nouvelles en attente sont ecartees au bout
d'un jour plutot que d'arriver en retard. Apres une modification du fichier,
relancer la version en service pour qu'elle le relise :

```bash
cd /opt/seo-engine
export IMAGE=ghcr.io/cnxsolutions/seo-engine
export IMAGE_TAG=$(docker inspect --format '{{.Config.Image}}' seo-engine | sed 's/.*://')
docker compose -f docker-compose.prod.yml up -d
```

Les deux `export` sont indispensables : le compose exige `IMAGE` et `IMAGE_TAG`
(aucune valeur par defaut, voir son en-tete) et refuse sinon de demarrer, avec
« IMAGE manquant ». Le second reprend le tag du conteneur en service : rien ne
change de version, seul le `.env` est relu.

Depuis le L8, ces reglages — et les cles OpenAI, Anthropic, SerpApi, les
identifiants Google — se changent aussi depuis l'outil, ecran **Parametres** :
ce qui y est enregistre remplace le groupe de variables correspondant, sans
redemarrer ni redeployer, et « Revenir a la valeur du serveur » rend la main au
fichier. L'ecran chiffre ce qu'il enregistre avec `SETTINGS_ENCRYPTION_KEY`, a
poser une fois dans `/opt/seo-engine/.env` (`openssl rand -base64 32`) puis
relancer comme ci-dessus. **La sauvegarder avec le
reste du fichier** : perdue ou changee, les valeurs de l'ecran deviennent
illisibles et le moteur reprend celles du fichier. Sans elle, l'ecran affiche
mais n'enregistre rien. Restent dans le fichier : l'acces a la base,
`APP_ACCESS_SECRET`, cette cle, `APP_PUBLIC_URL`, `INDEXNOW_KEY` et
`GOOGLE_REDIRECT_URI`.

Si tu branches Google, `GOOGLE_REDIRECT_URI` doit valoir
`https://seo.mondomaine.fr/api/google/callback`, declare a l'identique dans la
console Google Cloud.

### 2.3 Les secrets GitHub

*Settings > Secrets and variables > Actions > New repository secret*

| Secret | Valeur |
|---|---|
| `VPS_HOST` | IP ou nom DNS du VPS |
| `VPS_USER` | `deploy` |
| `VPS_SSH_KEY` | la cle **privee** affichee par `bootstrap.sh`, bloc entier |
| `VPS_KNOWN_HOSTS` | la ligne affichee par `bootstrap.sh` |

Optionnel, dans l'onglet *Variables* : `PRODUCTION_URL` =
`https://seo.mondomaine.fr`, pour que GitHub affiche un lien cliquable a cote
de chaque deploiement.

### 2.4 Le premier deploiement

Pousser sur `main`. Il part tout seul. Suivre dans l'onglet *Actions*.

---

## 3. Le quotidien

```bash
git checkout main && git pull
git checkout -b feat/ma-fonctionnalite
# ... developper ...
npm run lint && npm run typecheck && npm test    # la meme chose que la CI
git push -u origin feat/ma-fonctionnalite
gh pr create --fill
```

CI verte -> *Squash and merge* -> la production suit dans les trois minutes.

**Verifier avant de pousser, pas apres.** Les trois commandes ci-dessus sont
exactement celles de la CI. Les lancer en local coute quinze secondes et evite
un aller-retour de trois minutes.

> **Ne developpe jamais contre la base de production.** `instrumentation.ts`
> demarre le planificateur **aussi en developpement** : un `npm run dev` dont le
> `.env.local` pointe sur la base de prod publie pour de vrai, en concurrence
> avec le VPS, et la meme page sort deux fois. Utilise un second projet Supabase.

---

## 4. Migrations SQL

**Elles ne sont pas automatisees, et c'est un choix.** Deux raisons :

1. les appliquer depuis la CI voudrait dire stocker la chaine de connexion
   Postgres dans les secrets GitHub — une cle de plus hors du serveur, pour un
   gain nul : Supabase est joignable depuis ton poste ;
2. du DDL applique automatiquement a chaque merge est la meilleure facon de se
   faire surprendre un vendredi soir.

La sequence correcte, quand une fonctionnalite a besoin d'une colonne :

```bash
node scripts/db-migrate.mjs 014 --dry           # lire ce qui va partir
node scripts/db-migrate.mjs 014 --prod=<ref>    # appliquer sur Supabase (production)
# ... puis seulement maintenant : merger la PR qui utilise la colonne
```

**La migration passe avant le merge, jamais apres.** Le nouveau conteneur
demarre trente secondes apres le merge ; si la colonne n'existe pas encore, il
echoue sur la premiere requete. Les migrations sont ecrites idempotentes
(`IF NOT EXISTS`, `CREATE OR REPLACE`), les rejouer ne coute rien.

Details et ordre d'application : [`db/README.md`](../db/README.md).

---

## 5. Retour arriere

Le script de deploiement annule **automatiquement** un deploiement qui ne
devient jamais `healthy` : il remet la version precedente en service et le
workflow finit en rouge. Tu n'as rien a faire.

Pour revenir en arriere plus tard — une regression fonctionnelle, que le
healthcheck ne peut pas voir :

```bash
ssh deploy@<VPS_HOST>
cd /opt/seo-engine
docker image ls ghcr.io/cnxsolutions/seo-engine        # les tags disponibles
IMAGE=ghcr.io/cnxsolutions/seo-engine IMAGE_TAG=sha-a1b2c3d \
  docker compose -f docker-compose.prod.yml up -d seo-engine
```

C'est instantane : l'image est deja sur le disque. Le menage du script en garde
une semaine.

Puis corriger dans le depot — sans quoi le prochain merge sur `main` redeploiera
la version fautive.

---

## 6. Quand quelque chose ne va pas

| Symptome | Ou regarder |
|---|---|
| `typecheck` echoue en local mais passe sur GitHub | Un `.next` perime. `rm -rf .next` puis relancer. Les erreurs pointent des fichiers **generes**, pas ton code. |
| Le deploiement echoue au healthcheck | Le workflow affiche les 60 dernieres lignes du conteneur. Neuf fois sur dix : une variable manquante dans `/opt/seo-engine/.env`. |
| Le deploiement echoue en SSH (`error in libcrypto`, puis `Permission denied (publickey)`) | Le secret `VPS_SSH_KEY` porte des fins de ligne CRLF. Classique quand il a ete pose depuis PowerShell, qui reecrit en CRLF tout ce qui traverse un pipe. Le workflow les retire desormais et valide la cle avant de s'en servir ; si le message persiste, reposer le secret depuis Git Bash ou WSL. |
| Tout repond `503` | `APP_ACCESS_SECRET` absent ou de moins de 16 caracteres. La barriere refuse de tourner plutot que de s'ouvrir. |
| Le site est injoignable, le conteneur est `healthy` | Cote nginx : `nginx -t`, `systemctl status nginx`, `tail -50 /var/log/nginx/error.log`. |
| Rien n'est genere ni publie | Le conteneur peut etre `healthy` sans que le cron tourne. Section 8 du [README](../README.md). |
| `docker compose pull` echoue a la main sur le VPS | Normal : le jeton GHCR utilise par la CI est ephemere et a expire. Relancer le workflow *Deploiement production* (`Actions` > `Run workflow`). |

---

## 7. Ce que cette pipeline ne fait pas

Dit franchement, pour que personne ne compte dessus :

- **Pas de zero-downtime.** Environ dix secondes de coupure a chaque
  deploiement. Le planificateur `node-cron` vit dans le process Next.js et son
  garde-fou d'idempotence est une `Map` en memoire : faire cohabiter deux
  conteneurs ferait tourner deux crons et **publierait en double** chez le
  client. La coupure est la contrepartie assumee de cette architecture. Deploie
  hors des creneaux cron.
- **Pas d'environnement de preproduction.** `main` va directement en production.
  La porte, ce sont les 889 tests et la revue de PR. Le jour ou cela ne suffit
  plus : un second VPS et un second projet Supabase.
- **Pas de sauvegarde de la base.** Elle est chez Supabase et depend de leur
  plan de retention. La [baseline](../db/000_baseline.sql) permet de recreer le
  **schema**, pas les donnees.
- **Pas de supervision.** Personne ne te previendra si le conteneur tombe a 3 h
  du matin. `restart: unless-stopped` le relance apres un plantage ou un reboot,
  ce qui couvre le cas courant, mais un plantage silencieux du cron passera
  inapercu. Un UptimeRobot gratuit sur `https://seo.mondomaine.fr` est le
  premier filet a ajouter.

---

## 8. L'indexer — « Demander l'indexation » (L10)

Google n'a pas d'API pour le bouton « Demander l'indexation ». Le conteneur
`seo-engine-indexer` le clique, dans un Google Chrome connecte au compte Google
du proprietaire. L'application l'appelle trois fois par jour pour les pages que
Google n'a jamais explorees, trois demandes par site et par jour au plus
(`docs/cadrage.md`, § IDX et decisions 28 a 32).

Il n'expose **aucun port** : seule l'application, sur le reseau du compose, le
joint. Son profil Chrome **est** la session Google : il vit dans
`/opt/seo-engine/indexer/profile` (dossier 700 de `deploy`), et nulle part
ailleurs — ni dans le depot, ni dans l'image, ni dans GitHub.

### 8.1 Mise en place — une seule fois

1. Dans `/opt/seo-engine/.env`, ajouter :

   ```bash
   INDEXER_URL=http://indexer:8080
   INDEXER_TOKEN=<sortie de : openssl rand -hex 32>
   ```

2. Deployer (un merge sur `main`), ou relancer la version en service comme au
   § 2.2 pour que l'application relise le `.env`. `deploy.sh` cree les dossiers
   de l'indexer.
3. Se connecter a Google (§ 8.2).

Sans ces deux variables, l'application ecrit `[demande-indexation] desactivee`
dans son journal et ne demande rien ; l'indexer refuse toute demande.

### 8.2 Se connecter, ou se reconnecter, a Google

A faire la premiere fois, puis chaque fois que l'outil dit la session perdue :

```bash
# sur le VPS
bash /opt/seo-engine/indexer-login.sh

# sur le poste, dans un autre terminal
ssh -N -L 6080:127.0.0.1:6080 deploy@<VPS_HOST>
```

Puis ouvrir `http://localhost:6080/vnc.html?autoconnect=1&resize=scale` dans le
navigateur du poste. Ce Chrome-la tourne sur le VPS :

1. se connecter au compte Google (double authentification comprise) ;
2. verifier que les sites apparaissent dans Search Console ;
3. menu ⋮ de Chrome > **Quitter**. Le script relance l'indexer tout seul.

Le port 6080 n'est publie que sur la boucle locale du VPS : il ne s'atteint
que par le tunnel. Aucun pare-feu, aucun vhost nginx n'est touche.

### 8.3 Apres un arret — session perdue, captcha, verification d'identite

Au premier de ces signes, l'application **arrete toute demande, sur tous les
sites**, et ne reessaie jamais seule : le compte en jeu est le compte
principal. Pour reprendre :

1. se reconnecter (§ 8.2) — c'est la que l'on voit ce que Google demande ;
2. remettre la session en service : onglet **Résultats** de n'importe quel
   site, « Les pages du site dans Google », bandeau « Google demande de se
   reconnecter », bouton **Reprendre**. Les demandes repartent au passage suivant (10 h, 14 h ou 17 h 30), sur
   tous les sites. Si l'outil est injoignable, la meme chose dans l'editeur SQL
   de Supabase :

   ```sql
   update public.index_request_session set status = 'ok', detail = null, changed_at = now();
   ```

### 8.4 Verifier

```bash
cd /opt/seo-engine
docker ps --filter name=seo-engine-indexer --format '{{.Status}}'   # « (healthy) »
docker logs --tail 50 seo-engine-indexer                            # [indexer] requested en 15 s
docker logs seo-engine 2>&1 | grep demande-indexation
ls -t indexer/screens | head                                        # captures des reponses autres que « demandee »
```

Par le nom du conteneur, pas par `docker compose` : le compose exige `IMAGE`
et `IMAGE_TAG` (§ 2.2) jusque pour un `ps`.

Une page « not_offered » ou « failed » laisse une capture dans
`indexer/screens` (les trente dernieres sont gardees) : c'est par la qu'on voit
que Google a change son ecran, et quels libelles ajouter a
`indexer/src/screen.ts`.

### 8.5 Couper

Retirer `INDEXER_URL` du `.env` et relancer l'application (§ 2.2) : plus
aucune demande. Pour arreter aussi Chrome :
`docker stop seo-engine-indexer` (le prochain deploiement le relance).

### 8.6 Le planificateur de mots-cles Google Ads (M3)

Le meme Chrome, sur le meme compte Google, ouvre aussi le planificateur de
mots-cles de Google Ads pour lire volumes, concurrence et encheres. La
recherche demandee attend dans `keyword_research_runs` ; l'application en
passe **une** a l'indexer a 8 h 20, 11 h 20, 12 h 50, 15 h 20, 19 h 20 et
21 h 20 (0 a 20 min de retard tire au hasard, jamais aux heures des demandes
d'indexation), six par jour au plus. Les heures vivent dans `PLANNER_PASSES`
(`src/core/domain/keywords/queue.ts`). Les volumes vont dans `keyword_metrics`, partages par toutes les
campagnes.

- **Meme session, meme arret** : une page de connexion ou une verification
  pendant une recherche arrete aussi les demandes d'indexation, et
  inversement. On reprend comme au § 8.3.
- **Sans reponse** (page qui ne charge pas, deploiement pendant une recherche) :
  la recherche est redemandee une fois au passage suivant, puis abandonnee.
  L'ecran le dit, avec un bouton « Relancer ». Le motif exact est dans le
  journal (`[mots-cles]`) et dans `keyword_research_runs.detail`.
- **Zone** : le planificateur doit chercher sur la **France**. Si le compte
  Google Ads a garde une autre zone, la recherche echoue avec ce motif : la
  remettre a « France » une fois, a la main, dans le planificateur (§ 8.2 pour
  ouvrir le Chrome du serveur).
- **Demander une recherche** : l'onglet « Sujets » du site
  (`/sites/<id>/sujets`), qui choisit les graines, attend les passages
  puis range les mots-cles en sujets, au plus tard cinq minutes apres le
  dernier. Ensuite elle se refait seule : chaque jour a 10 h 50, l'application
  remet en file la plus ancienne recherche de plus de 30 jours, une campagne
  active par jour au plus. Mettre la campagne en pause l'arrete. Pour lire de
  simples volumes, sans campagne :

  ```bash
  curl -s https://seo.cnx-solutions.fr/api/keyword-research \
    -H "X-App-Secret: $APP_ACCESS_SECRET" -H 'Content-Type: application/json' \
    -d '{"seeds":["couvreur","reparation toiture"]}'
  # puis GET /api/keyword-research/<id> : la recherche et ses volumes
  ```

- **Verifier** : `docker logs seo-engine 2>&1 | grep mots-cles`, et
  `ls -t indexer/screens | grep planner` pour les captures d'une recherche
  qui n'a pas abouti.
- **Rangement echoue** : l'ecran le dit. Relancer ne coute aucun passage : les
  volumes deja lus servent pendant 30 jours.

Une recherche coupee par un redemarrage (un deploiement relance Chrome) passe
en echec au passage suivant : elle n'est jamais rejouee seule, il faut la
redemander.

---

## 9. La seconde adresse — leads.cnx-solutions.fr (prospection)

La prospection (`docs/cadrage-leads.md`) n'a **ni conteneur ni port à elle** : c'est le même conteneur, joint sous un
second nom. `proxy.ts` les distingue par l'en-tête `Host` que nginx transmet. Sur ce nom, `/` mène à la prospection,
et seules les trois pages à jeton d'un prospect s'ouvrent sans le secret (`lib/leads/gate.ts`).

### 9.1 Mise en place — une seule fois

1. **DNS** : un enregistrement `A` (et `AAAA` s'il y en a un pour `seo`) `leads.cnx-solutions.fr` → la même adresse
   que `seo.cnx-solutions.fr`. Attendre que `dig +short leads.cnx-solutions.fr` la rende.
2. **Vhost**, même méthode que `deploy/bootstrap.sh` (§ 4/7) : un **nouveau** fichier, en HTTP seul, sans toucher aux
   autres.

   ```bash
   DOMAIN=leads.cnx-solutions.fr
   VHOST=/etc/nginx/sites-available/$DOMAIN
   test -e "$VHOST" && echo "EXISTE DEJA — ne rien ecraser, s'arreter ici"
   sudo tee "$VHOST" >/dev/null <<NGINX
   # SEO Engine — prospection, $DOMAIN : le meme conteneur que seo.cnx-solutions.fr.
   server {
       listen 80;
       listen [::]:80;
       server_name $DOMAIN;

       proxy_read_timeout    300s;
       proxy_send_timeout    300s;
       proxy_connect_timeout 30s;
       proxy_buffering off;
       client_max_body_size 25m;

       location / {
           proxy_pass http://127.0.0.1:3000;
           proxy_http_version 1.1;
           proxy_set_header Host              \$host;
           proxy_set_header X-Real-IP         \$remote_addr;
           proxy_set_header X-Forwarded-For   \$proxy_add_x_forwarded_for;
           proxy_set_header X-Forwarded-Proto \$scheme;
           proxy_set_header Upgrade           \$http_upgrade;
           proxy_set_header Connection        "upgrade";
       }
   }
   NGINX
   sudo ln -sfn "$VHOST" "/etc/nginx/sites-enabled/$DOMAIN"
   sudo nginx -t && sudo systemctl reload nginx \
     || { sudo rm -f "/etc/nginx/sites-enabled/$DOMAIN" "$VHOST"; echo "nginx -t en echec : vhost retire, rien recharge"; }
   ```

   `nginx -t` **avant** le rechargement, et pas de rechargement s'il échoue : une configuration invalide ferait tomber
   les deux applications du serveur.
3. **Certificat** : `sudo certbot --nginx -d leads.cnx-solutions.fr --redirect`. Avec `-d`, certbot n'édite que le
   vhost de ce nom, comme pour `seo` au bootstrap.
4. **Rien à changer** dans `/opt/seo-engine/.env` ni dans le compose : aucun redémarrage.

### 9.2 Vérifier

```bash
curl -sI https://leads.cnx-solutions.fr/ | head -1                       # 401 : la barriere repond
curl -s -o /dev/null -w '%{http_code}\n' https://leads.cnx-solutions.fr/a/aaaaaaaaaaaaaaaaaaaaaa   # 404 : public, jeton inconnu
curl -sI https://seo.cnx-solutions.fr/ | head -1                         # 401 : le moteur n'a pas bouge
```

Puis, dans un navigateur, `https://leads.cnx-solutions.fr/` avec le secret : l'écran « Prospection ». Vérifier aussi
que l'autre application du serveur répond toujours.

### 9.3 Retirer

```bash
sudo rm /etc/nginx/sites-enabled/leads.cnx-solutions.fr && sudo nginx -t && sudo systemctl reload nginx
```
