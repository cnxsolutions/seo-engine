-- ─────────────────────────────────────────────────────────────────────────────
-- 029 — « Demander l'indexation » automatique (L10, décisions 28 à 32)
-- docs/cadrage.md § IDX
-- ─────────────────────────────────────────────────────────────────────────────
--
-- POURQUOI CETTE MIGRATION EXISTE.
--
-- La vérification de nuit (020, lib/indexing/check.ts) trouve les pages que
-- Google n'a jamais explorées et renvoie sitemaps et IndexNow. Google n'offre
-- aucune API pour le bouton « Demander l'indexation » de l'inspection d'URL :
-- le moteur le clique désormais lui-même, dans un Chrome connecté au compte
-- Google du propriétaire (lib/indexing/request.ts, conteneur `indexer`).
--
-- Trois choses à retenir :
--
--   1. Sur chaque page (`page_indexing`) : la dernière demande réussie, l'issue
--      de la dernière tentative, et la date à partir de laquelle la page peut
--      être redemandée (14 jours après une demande, le lendemain après un échec).
--   2. Sur chaque site (`google_connections`) : la pause posée quand Google dit
--      que le quota de la propriété est épuisé (24 heures).
--   3. Une seule ligne pour la session Google elle-même (`index_request_session`) :
--      perdue ou bloquée par une vérification de sécurité, TOUT s'arrête jusqu'à
--      ce qu'une personne se reconnecte et relance depuis l'outil. Jamais de
--      nouvel essai automatique : le compte en jeu est le compte principal.
--
-- RLS activée sur la nouvelle table, sans politique : seule la clé de service
-- lit et écrit (même règle que 021 et 028). Idempotente et rejouable.

-- ─── 1. Pages ────────────────────────────────────────────────────────────────

ALTER TABLE public.page_indexing
  ADD COLUMN IF NOT EXISTS index_requested_at timestamptz,
  ADD COLUMN IF NOT EXISTS index_request_outcome text,
  ADD COLUMN IF NOT EXISTS next_index_request_at timestamptz;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'page_indexing_request_outcome_check'
  ) THEN
    ALTER TABLE public.page_indexing
      ADD CONSTRAINT page_indexing_request_outcome_check
      CHECK (index_request_outcome IS NULL OR index_request_outcome IN ('requested', 'not_offered', 'failed'));
  END IF;
END $$;

-- La sélection de la tâche : les pages jamais explorées d'un site, celles du
-- moteur d'abord, redemandables aujourd'hui.
CREATE INDEX IF NOT EXISTS page_indexing_request_due_idx
  ON public.page_indexing (site_id, priority, next_index_request_at)
  WHERE state = 'not_discovered';

-- Le plafond de 3 demandes par site et par jour se compte sur cette colonne.
CREATE INDEX IF NOT EXISTS page_indexing_requested_at_idx
  ON public.page_indexing (site_id, index_requested_at)
  WHERE index_requested_at IS NOT NULL;

-- ─── 2. Sites ────────────────────────────────────────────────────────────────

ALTER TABLE public.google_connections
  ADD COLUMN IF NOT EXISTS index_requests_paused_until timestamptz;

-- ─── 3. La session Google ────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS public.index_request_session (
  -- Une seule ligne, toujours : la clé ne peut valoir que true.
  id          boolean     PRIMARY KEY DEFAULT true CHECK (id),
  status      text        NOT NULL DEFAULT 'ok'
              CHECK (status IN ('ok', 'login_required', 'challenge')),
  detail      text,
  changed_at  timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.index_request_session ENABLE ROW LEVEL SECURITY;

INSERT INTO public.index_request_session (id) VALUES (true) ON CONFLICT (id) DO NOTHING;
