-- ─────────────────────────────────────────────────────────────────────────────
-- 041 — Le planificateur Google Ads : la file des recherches et le cache des
-- volumes (M3)
-- docs/cadrage-mots-cles.md ADS-1 à ADS-7, R9, R10
-- ─────────────────────────────────────────────────────────────────────────────
--
-- Les volumes viennent du planificateur de mots-clés de Google Ads, ouvert par
-- le Chrome de l'indexer sur le compte du propriétaire. Une recherche demandée
-- devient une ligne de `keyword_research_runs` ; le planificateur du moteur la
-- passe à l'indexer, une à la fois, quelques-unes par jour (R9). Ce que Google
-- répond va dans `keyword_metrics`, cache partagé par toutes les campagnes : un
-- volume ne dépend pas du site (décision 2), il se relit après 30 jours.
--
-- Volumes en bornes : tant que le compte n'a pas de campagne active, Google
-- donne une fourchette (10 – 100, 100 – 1 k…), et un chiffre exact sinon ; les
-- deux bornes sont alors égales. NULL quand Google ne donne rien (catégorie
-- sensible, M0).
--
-- Droits : RLS sans politique et tous les droits retirés à `anon` et
-- `authenticated` (R10) : seule la clé de service, côté serveur, les lit.
--
-- Idempotente : IF NOT EXISTS partout ; REVOKE se rejoue sans effet. Rien ne
-- lit ces tables avant le merge : elle s'applique à toute heure.

CREATE TABLE IF NOT EXISTS public.keyword_research_runs (
  id           uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  -- NULL : une liste vérifiée hors de toute campagne.
  campaign_id  uuid        REFERENCES public.campaigns (id) ON DELETE CASCADE,
  seeds        text[]      NOT NULL CHECK (cardinality(seeds) BETWEEN 1 AND 10),
  zone         text        NOT NULL DEFAULT 'FR',
  language     text        NOT NULL DEFAULT 'fr',
  status       text        NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'running', 'done', 'failed')),
  outcome      text        CHECK (outcome IN ('ok', 'login_required', 'challenge', 'failed')),
  detail       text,
  mode         text        CHECK (mode IN ('ranges', 'exact')),
  ideas_count  integer     CHECK (ideas_count >= 0),
  -- Les mots-clés rendus, normalisés, dans l'ordre de Google : les graines d'abord.
  keywords     text[]      NOT NULL DEFAULT '{}',
  requested_at timestamptz NOT NULL DEFAULT now(),
  started_at   timestamptz,
  finished_at  timestamptz
);

COMMENT ON TABLE public.keyword_research_runs IS
  'File des recherches du planificateur Google Ads (M3) : une à la fois, quelques-unes par jour (R9).';

CREATE INDEX IF NOT EXISTS keyword_research_runs_queue_idx
  ON public.keyword_research_runs (status, requested_at);
CREATE INDEX IF NOT EXISTS keyword_research_runs_campaign_idx
  ON public.keyword_research_runs (campaign_id, requested_at DESC);
CREATE INDEX IF NOT EXISTS keyword_research_runs_started_idx
  ON public.keyword_research_runs (started_at) WHERE started_at IS NOT NULL;

ALTER TABLE public.keyword_research_runs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.keyword_research_runs FROM anon, authenticated;

CREATE TABLE IF NOT EXISTS public.keyword_metrics (
  id                 uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  keyword_normalized text        NOT NULL CHECK (keyword_normalized <> ''),
  keyword            text        NOT NULL,
  zone               text        NOT NULL DEFAULT 'FR',
  language           text        NOT NULL DEFAULT 'fr',
  volume_low         integer     CHECK (volume_low >= 0),
  volume_high        integer     CHECK (volume_high >= volume_low),
  trend_3m           numeric,
  trend_yoy          numeric,
  competition        text        CHECK (competition IN ('low', 'medium', 'high', 'unknown')),
  competition_index  smallint    CHECK (competition_index BETWEEN 0 AND 100),
  bid_low            numeric(10, 2),
  bid_high           numeric(10, 2),
  fetched_at         timestamptz NOT NULL DEFAULT now(),
  UNIQUE (keyword_normalized, zone, language)
);

COMMENT ON TABLE public.keyword_metrics IS
  'Volumes du planificateur Google Ads (M3), partagés par toutes les campagnes, relus après 30 jours.';
COMMENT ON COLUMN public.keyword_metrics.volume_low IS
  'Borne basse des recherches mensuelles ; égale à volume_high pour un chiffre exact, NULL sans donnée.';

CREATE INDEX IF NOT EXISTS keyword_metrics_fetched_at_idx ON public.keyword_metrics (fetched_at);

ALTER TABLE public.keyword_metrics ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.keyword_metrics FROM anon, authenticated;
