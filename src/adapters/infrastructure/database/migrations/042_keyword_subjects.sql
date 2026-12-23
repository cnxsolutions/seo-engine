-- ─────────────────────────────────────────────────────────────────────────────
-- 042 — La recherche de mots-clés d'une campagne et ses sujets (M4a)
-- docs/cadrage-mots-cles.md MOT-1 à MOT-7, OFF-4, R3
-- ─────────────────────────────────────────────────────────────────────────────
--
-- Une recherche de campagne (`keyword_researches`) part de graines réelles
-- (demandes des clients, mots-clés de la campagne, services de la fiche offre,
-- requêtes Search Console) et devient une à trois recherches du planificateur
-- (`keyword_research_runs`, 041). Quand la dernière a répondu, le moteur range
-- ce qu'elles ont rapporté :
--
--   - `campaign_keywords` : chaque mot-clé trouvé, son origine, son sujet ou le
--     motif qui l'écarte. Un mot-clé n'appartient qu'à UNE campagne d'un site
--     (R3, décision 12) : unique (site, mot-clé normalisé) ;
--   - `keyword_subjects` : une page possible par sujet, son mot-clé principal,
--     son intention, son sujet parent, son volume, son score et chacune de ses
--     composantes, et la page du site qui le porte déjà, s'il y en a une.
--
-- `keyword_save_subjects` écrit tout cela en UNE transaction : un sujet validé,
-- planifié, publié ou écarté par l'opérateur garde son statut quand la
-- recherche est refaite ; seuls les sujets proposés ou couverts qui ne
-- ressortent plus sont retirés.
--
-- Droits : RLS sans politique, tous les droits retirés à `anon` et
-- `authenticated` ; la fonction ne s'exécute qu'avec la clé de service.
--
-- Idempotente : IF NOT EXISTS, CREATE OR REPLACE, REVOKE rejouable. Rien ne
-- lit ces tables avant le merge : elle s'applique à toute heure.

CREATE TABLE IF NOT EXISTS public.keyword_researches (
  id             uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  campaign_id    uuid        NOT NULL REFERENCES public.campaigns (id) ON DELETE CASCADE,
  site_id        uuid        NOT NULL REFERENCES public.sites (id) ON DELETE CASCADE,
  -- [{ "keyword": "…", "origin": "request" | "seed" | "offer" | "search_console" }]
  seeds          jsonb       NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(seeds) = 'array'),
  status         text        NOT NULL DEFAULT 'searching' CHECK (status IN ('searching', 'building', 'built', 'failed')),
  detail         text,
  subjects_count integer     CHECK (subjects_count >= 0),
  keywords_count integer     CHECK (keywords_count >= 0),
  requested_at   timestamptz NOT NULL DEFAULT now(),
  building_at    timestamptz,
  built_at       timestamptz
);

COMMENT ON TABLE public.keyword_researches IS
  'Recherche de mots-clés d''une campagne (M4) : ses graines, puis ses sujets une fois rangés.';

CREATE INDEX IF NOT EXISTS keyword_researches_campaign_idx
  ON public.keyword_researches (campaign_id, requested_at DESC);
-- Une seule recherche en cours par campagne.
CREATE UNIQUE INDEX IF NOT EXISTS keyword_researches_one_active_idx
  ON public.keyword_researches (campaign_id) WHERE status IN ('searching', 'building');

ALTER TABLE public.keyword_researches ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.keyword_researches FROM anon, authenticated;

ALTER TABLE public.keyword_research_runs
  ADD COLUMN IF NOT EXISTS research_id uuid REFERENCES public.keyword_researches (id) ON DELETE CASCADE;
CREATE INDEX IF NOT EXISTS keyword_research_runs_research_idx
  ON public.keyword_research_runs (research_id) WHERE research_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.keyword_subjects (
  id                      uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  campaign_id             uuid        NOT NULL REFERENCES public.campaigns (id) ON DELETE CASCADE,
  site_id                 uuid        NOT NULL REFERENCES public.sites (id) ON DELETE CASCADE,
  research_id             uuid        REFERENCES public.keyword_researches (id) ON DELETE SET NULL,
  main_keyword            text        NOT NULL CHECK (length(btrim(main_keyword)) BETWEEN 1 AND 200),
  main_keyword_normalized text        NOT NULL CHECK (main_keyword_normalized <> ''),
  intent                  text        NOT NULL CHECK (intent IN ('transactional', 'local', 'commercial', 'informational')),
  parent_id               uuid        REFERENCES public.keyword_subjects (id) ON DELETE SET NULL,
  volume_low              integer     CHECK (volume_low >= 0),
  volume_high             integer     CHECK (volume_high >= volume_low),
  score                   integer     NOT NULL DEFAULT 0 CHECK (score >= 0),
  -- { volume, intentWeight, bidFactor, chances, chancesReason } : chaque composante est montrée.
  score_parts             jsonb       NOT NULL DEFAULT '{}'::jsonb,
  status                  text        NOT NULL DEFAULT 'proposed' CHECK (status IN (
                            'proposed', 'validated', 'planned', 'published', 'covered', 'discarded')),
  -- Le chemin de la page du site qui porte déjà le sujet.
  covered_by              text,
  coverage_evidence       text[]      NOT NULL DEFAULT '{}',
  generation_id           uuid        REFERENCES public.generations (id) ON DELETE SET NULL,
  created_at              timestamptz NOT NULL DEFAULT now(),
  updated_at              timestamptz NOT NULL DEFAULT now(),
  UNIQUE (campaign_id, main_keyword_normalized)
);

COMMENT ON TABLE public.keyword_subjects IS
  'Une page possible par sujet (M4) : mot-clé principal, intention, volume, score expliqué, statut.';

CREATE INDEX IF NOT EXISTS keyword_subjects_campaign_status_idx
  ON public.keyword_subjects (campaign_id, status, score DESC);
CREATE INDEX IF NOT EXISTS keyword_subjects_parent_idx
  ON public.keyword_subjects (parent_id) WHERE parent_id IS NOT NULL;

ALTER TABLE public.keyword_subjects ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.keyword_subjects FROM anon, authenticated;

CREATE TABLE IF NOT EXISTS public.campaign_keywords (
  id                 uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  campaign_id        uuid        NOT NULL REFERENCES public.campaigns (id) ON DELETE CASCADE,
  site_id            uuid        NOT NULL REFERENCES public.sites (id) ON DELETE CASCADE,
  keyword            text        NOT NULL CHECK (length(btrim(keyword)) BETWEEN 1 AND 200),
  keyword_normalized text        NOT NULL CHECK (keyword_normalized <> ''),
  origin             text        NOT NULL CHECK (origin IN ('request', 'seed', 'offer', 'search_console', 'google_ads')),
  subject_id         uuid        REFERENCES public.keyword_subjects (id) ON DELETE SET NULL,
  status             text        NOT NULL CHECK (status IN ('kept', 'covered', 'discarded')),
  -- Le motif d'écart, sous un code que l'écran traduit (src/core/domain/keywords/selection.ts).
  reason             text,
  detail             text,
  updated_at         timestamptz NOT NULL DEFAULT now(),
  UNIQUE (site_id, keyword_normalized)
);

COMMENT ON TABLE public.campaign_keywords IS
  'Chaque mot-clé trouvé pour une campagne (M4) ; un mot-clé n''appartient qu''à une campagne d''un site (R3).';

CREATE INDEX IF NOT EXISTS campaign_keywords_campaign_idx ON public.campaign_keywords (campaign_id, status);
CREATE INDEX IF NOT EXISTS campaign_keywords_subject_idx ON public.campaign_keywords (subject_id) WHERE subject_id IS NOT NULL;

ALTER TABLE public.campaign_keywords ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.campaign_keywords FROM anon, authenticated;

-- ─── L'écriture d'une recherche rangée, en une transaction ──────────────────
--
-- p_payload : {
--   "subjects": [{ "key", "main_keyword", "intent", "parent_key", "volume_low", "volume_high",
--                  "score", "score_parts", "status": "proposed"|"covered", "covered_by", "coverage_evidence" }],
--   "keywords": [{ "keyword", "keyword_normalized", "origin", "subject_key", "status", "reason", "detail" }]
-- }
-- `key` est le mot-clé principal normalisé. Rend le nombre de sujets et de mots-clés écrits.

CREATE OR REPLACE FUNCTION public.keyword_save_subjects(p_research_id uuid, p_payload jsonb)
RETURNS TABLE (subjects_written integer, keywords_written integer)
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
DECLARE
  v_campaign uuid;
  v_site     uuid;
  v_subjects integer;
  v_keywords integer;
BEGIN
  SELECT campaign_id, site_id INTO v_campaign, v_site
    FROM keyword_researches WHERE id = p_research_id AND status = 'building'
    FOR UPDATE;
  IF v_campaign IS NULL THEN
    RAISE EXCEPTION 'keyword_save_subjects : recherche % absente ou pas en cours de rangement', p_research_id;
  END IF;

  DROP TABLE IF EXISTS pg_temp.keyword_incoming;
  CREATE TEMP TABLE keyword_incoming ON COMMIT DROP AS
    SELECT s.key, s.main_keyword, s.intent, s.parent_key, s.volume_low, s.volume_high,
           s.score, coalesce(s.score_parts, '{}'::jsonb) AS score_parts, s.status, s.covered_by,
           coalesce(s.coverage_evidence, '{}') AS coverage_evidence
      FROM jsonb_to_recordset(coalesce(p_payload -> 'subjects', '[]'::jsonb)) AS s (
        key text, main_keyword text, intent text, parent_key text, volume_low integer, volume_high integer,
        score integer, score_parts jsonb, status text, covered_by text, coverage_evidence text[]);

  -- Les sujets proposés ou couverts qui ne ressortent plus disparaissent ; ceux que
  -- l'opérateur a tranchés restent.
  DELETE FROM keyword_subjects ks
   WHERE ks.campaign_id = v_campaign
     AND ks.status IN ('proposed', 'covered')
     AND NOT EXISTS (SELECT 1 FROM keyword_incoming i WHERE i.key = ks.main_keyword_normalized);

  INSERT INTO keyword_subjects AS ks (
    campaign_id, site_id, research_id, main_keyword, main_keyword_normalized, intent,
    volume_low, volume_high, score, score_parts, status, covered_by, coverage_evidence)
  SELECT v_campaign, v_site, p_research_id, i.main_keyword, i.key, i.intent,
         i.volume_low, i.volume_high, i.score, i.score_parts, i.status, i.covered_by, i.coverage_evidence
    FROM keyword_incoming i
  ON CONFLICT (campaign_id, main_keyword_normalized) DO UPDATE SET
    research_id       = EXCLUDED.research_id,
    main_keyword      = EXCLUDED.main_keyword,
    intent            = EXCLUDED.intent,
    volume_low        = EXCLUDED.volume_low,
    volume_high       = EXCLUDED.volume_high,
    score             = EXCLUDED.score,
    score_parts       = EXCLUDED.score_parts,
    covered_by        = EXCLUDED.covered_by,
    coverage_evidence = EXCLUDED.coverage_evidence,
    status            = CASE WHEN ks.status IN ('proposed', 'covered') THEN EXCLUDED.status ELSE ks.status END,
    updated_at        = now();
  GET DIAGNOSTICS v_subjects = ROW_COUNT;

  UPDATE keyword_subjects ks
     SET parent_id = parent.id
    FROM keyword_incoming i
    LEFT JOIN keyword_subjects parent
      ON parent.campaign_id = v_campaign AND parent.main_keyword_normalized = i.parent_key
   WHERE ks.campaign_id = v_campaign
     AND ks.main_keyword_normalized = i.key
     AND ks.parent_id IS DISTINCT FROM parent.id;

  -- Les mots-clés de la campagne sont réécrits en entier ; ceux qu'une autre
  -- campagne du site tient déjà restent à elle (R3).
  DELETE FROM campaign_keywords WHERE campaign_id = v_campaign;
  INSERT INTO campaign_keywords (campaign_id, site_id, keyword, keyword_normalized, origin, subject_id, status, reason, detail)
  SELECT v_campaign, v_site, k.keyword, k.keyword_normalized, k.origin, ks.id, k.status, k.reason, k.detail
    FROM jsonb_to_recordset(coalesce(p_payload -> 'keywords', '[]'::jsonb)) AS k (
           keyword text, keyword_normalized text, origin text, subject_key text, status text, reason text, detail text)
    LEFT JOIN keyword_subjects ks
      ON ks.campaign_id = v_campaign AND ks.main_keyword_normalized = k.subject_key
  ON CONFLICT (site_id, keyword_normalized) DO NOTHING;
  GET DIAGNOSTICS v_keywords = ROW_COUNT;

  UPDATE keyword_researches
     SET status = 'built', built_at = now(), detail = NULL,
         subjects_count = v_subjects, keywords_count = v_keywords
   WHERE id = p_research_id;

  RETURN QUERY SELECT v_subjects, v_keywords;
END;
$$;

REVOKE ALL ON FUNCTION public.keyword_save_subjects(uuid, jsonb) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.keyword_save_subjects(uuid, jsonb) TO service_role;
