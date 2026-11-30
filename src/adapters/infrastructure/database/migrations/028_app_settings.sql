-- ─────────────────────────────────────────────────────────────────────────────
-- 028 — Les parametres modifiables depuis l'outil (L8)
-- docs/cadrage.md L8, decisions 23 a 26
-- ─────────────────────────────────────────────────────────────────────────────
--
-- L'ecran « Parametres » enregistre ici ce qui vivait seulement dans le .env du
-- serveur : le serveur d'envoi des e-mails, les cles OpenAI, Anthropic et
-- SerpApi, les identifiants Google. Une ligne par groupe, le groupe entier :
-- un groupe vient de l'ecran OU du serveur, jamais d'un melange des deux
-- (src/core/domain/settings/groups.ts). Sans ligne, le .env du serveur s'applique.
--
-- `payload` est CHIFFRE avant d'arriver ici (AES-256-GCM, lib/settings/crypto.ts),
-- avec une cle qui ne quitte pas le serveur (SETTINGS_ENCRYPTION_KEY). Une
-- sauvegarde, une session du tableau de bord Supabase ou une cle de service
-- divulguee ne montrent que du chiffre.
--
-- RLS active, aucune politique : seule la cle de service lit et ecrit.
-- Idempotente : IF NOT EXISTS.

CREATE TABLE IF NOT EXISTS public.app_settings (
  group_id    text        PRIMARY KEY
              CHECK (group_id IN ('email', 'openai', 'anthropic', 'serpapi', 'google_oauth', 'google_indexing')),
  payload     text        NOT NULL,
  updated_at  timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.app_settings ENABLE ROW LEVEL SECURITY;
