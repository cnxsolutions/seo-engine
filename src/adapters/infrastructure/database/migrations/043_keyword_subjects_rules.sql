-- ─────────────────────────────────────────────────────────────────────────────
-- 043 — Les règles des sujets : R3, passages réutilisés, volumes, décisions (M4)
-- docs/cadrage-mots-cles.md MOT-1 à MOT-8, R3, R9
-- ─────────────────────────────────────────────────────────────────────────────
--
-- La 042 a créé les tables ; celle-ci corrige ce que le rejeu sur les données
-- réelles a montré, avant que quoi que ce soit n'y écrive :
--
--   - R3 : un mot-clé n'est réservé à une campagne que RETENU. Unique sur
--     (site, mot-clé) quel que soit son sort, un mot-clé écarté par la campagne
--     « SEO » (« agence ia troyes ») devenait interdit à la campagne « IA » du
--     même site, à qui il revient ;
--   - une recherche de campagne lit des passages du planificateur déjà faits
--     depuis moins de 30 jours, par n'importe quelle campagne, au lieu de les
--     redemander à Google (R9) : `run_ids`, à la place d'un passage qui
--     n'appartiendrait qu'à une recherche ;
--   - le volume de chaque mot-clé et qui l'a mesuré (Google Ads ou Search
--     Console), la concurrence et l'enchère du sujet, montrés à l'écran ;
--   - `keyword_store_research` remplace `keyword_save_subjects` : un sujet
--     tranché garde ses mots-clés quand la recherche refaite ne le retrouve pas ;
--   - `keyword_decide_subjects` et `keyword_merge_subjects` : les gestes de
--     l'écran « Mots-clés », chacun en une transaction.
--
-- Droits : fonctions exécutables avec la clé de service seulement.
-- Idempotente. Les tables sont vides : elle s'applique à toute heure, AVANT le
-- merge de M4.

ALTER TABLE public.keyword_researches
  ADD COLUMN IF NOT EXISTS run_ids uuid[] NOT NULL DEFAULT '{}',
  -- { "found": 1651, "studied": 300, "discarded": { "volume": 900, "plafond": 200, … } }
  ADD COLUMN IF NOT EXISTS summary jsonb  NOT NULL DEFAULT '{}'::jsonb;

DROP INDEX IF EXISTS public.keyword_research_runs_research_idx;
ALTER TABLE public.keyword_research_runs DROP COLUMN IF EXISTS research_id;

ALTER TABLE public.keyword_subjects
  ADD COLUMN IF NOT EXISTS volume_source text CHECK (volume_source IN ('google_ads', 'search_console')),
  ADD COLUMN IF NOT EXISTS competition   text CHECK (competition IN ('low', 'medium', 'high', 'unknown')),
  ADD COLUMN IF NOT EXISTS bid_high      numeric(10, 2) CHECK (bid_high >= 0);

ALTER TABLE public.campaign_keywords
  ADD COLUMN IF NOT EXISTS volume_low    integer CHECK (volume_low >= 0),
  ADD COLUMN IF NOT EXISTS volume_high   integer CHECK (volume_high >= volume_low),
  ADD COLUMN IF NOT EXISTS volume_source text CHECK (volume_source IN ('google_ads', 'search_console'));

ALTER TABLE public.campaign_keywords DROP CONSTRAINT IF EXISTS campaign_keywords_origin_check;
ALTER TABLE public.campaign_keywords ADD CONSTRAINT campaign_keywords_origin_check
  CHECK (origin IN ('request', 'seed', 'offer', 'search_console', 'suggestion', 'google_ads'));

-- R3 : retenu par une seule campagne du site ; trouvé par autant qu'il faut.
ALTER TABLE public.campaign_keywords DROP CONSTRAINT IF EXISTS campaign_keywords_site_id_keyword_normalized_key;
CREATE UNIQUE INDEX IF NOT EXISTS campaign_keywords_campaign_keyword_idx
  ON public.campaign_keywords (campaign_id, keyword_normalized);
CREATE UNIQUE INDEX IF NOT EXISTS campaign_keywords_one_owner_idx
  ON public.campaign_keywords (site_id, keyword_normalized) WHERE status = 'kept';

COMMENT ON TABLE public.campaign_keywords IS
  'Chaque mot-clé étudié pour une campagne (M4) ; retenu, il n''appartient qu''à une campagne d''un site (R3).';

-- ─── L'écriture d'une recherche rangée, en une transaction ──────────────────
--
-- p_payload : {
--   "subjects": [{ "key", "main_keyword", "intent", "parent_key", "volume_low", "volume_high", "volume_source",
--                  "competition", "bid_high", "score", "score_parts", "status": "proposed"|"covered",
--                  "covered_by", "coverage_evidence" }],
--   "keywords": [{ "keyword", "keyword_normalized", "origin", "subject_key", "status", "reason", "detail",
--                  "volume_low", "volume_high", "volume_source" }],
--   "summary": { … }
-- }
-- `key` est le mot-clé principal normalisé.

DROP FUNCTION IF EXISTS public.keyword_save_subjects(uuid, jsonb);

CREATE OR REPLACE FUNCTION public.keyword_store_research(p_research_id uuid, p_payload jsonb)
RETURNS TABLE (subjects_written integer, keywords_written integer)
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
DECLARE
  v_campaign uuid;
  v_site     uuid;
  v_keys     text[];
  v_subjects integer;
  v_keywords integer;
BEGIN
  SELECT campaign_id, site_id INTO v_campaign, v_site
    FROM keyword_researches WHERE id = p_research_id AND status = 'building'
    FOR UPDATE;
  IF v_campaign IS NULL THEN
    RAISE EXCEPTION 'keyword_store_research : recherche % absente ou pas en cours de rangement', p_research_id;
  END IF;

  -- Un sujet dont une autre campagne du site retient déjà le mot-clé n'est pas à nous (R3).
  SELECT coalesce(array_agg(s.key), '{}') INTO v_keys
    FROM jsonb_to_recordset(coalesce(p_payload -> 'subjects', '[]'::jsonb)) AS s (key text)
   WHERE NOT EXISTS (
     SELECT 1 FROM campaign_keywords other
      WHERE other.site_id = v_site AND other.campaign_id <> v_campaign
        AND other.status = 'kept' AND other.keyword_normalized = s.key);

  -- Les mots-clés sont réécrits en entier, sauf ceux d'un sujet tranché que
  -- cette recherche ne retrouve pas : il garde ses variantes, et sa réservation.
  DELETE FROM campaign_keywords ck
   WHERE ck.campaign_id = v_campaign
     AND NOT EXISTS (
       SELECT 1 FROM keyword_subjects s
        WHERE s.id = ck.subject_id
          AND s.status NOT IN ('proposed', 'covered')
          AND NOT (s.main_keyword_normalized = ANY (v_keys)));

  -- Les sujets proposés ou couverts qui ne ressortent plus disparaissent ; ceux
  -- que l'opérateur a tranchés restent.
  DELETE FROM keyword_subjects ks
   WHERE ks.campaign_id = v_campaign
     AND ks.status IN ('proposed', 'covered')
     AND NOT (ks.main_keyword_normalized = ANY (v_keys));

  INSERT INTO keyword_subjects AS ks (
    campaign_id, site_id, research_id, main_keyword, main_keyword_normalized, intent, volume_low, volume_high,
    volume_source, competition, bid_high, score, score_parts, status, covered_by, coverage_evidence)
  SELECT v_campaign, v_site, p_research_id, i.main_keyword, i.key, i.intent, i.volume_low, i.volume_high,
         i.volume_source, i.competition, i.bid_high, i.score, coalesce(i.score_parts, '{}'::jsonb), i.status,
         i.covered_by, coalesce(i.coverage_evidence, '{}')
    FROM jsonb_to_recordset(coalesce(p_payload -> 'subjects', '[]'::jsonb)) AS i (
           key text, main_keyword text, intent text, volume_low integer, volume_high integer, volume_source text,
           competition text, bid_high numeric, score integer, score_parts jsonb, status text, covered_by text,
           coverage_evidence text[])
   WHERE i.key = ANY (v_keys)
  ON CONFLICT (campaign_id, main_keyword_normalized) DO UPDATE SET
    research_id       = EXCLUDED.research_id,
    main_keyword      = EXCLUDED.main_keyword,
    intent            = EXCLUDED.intent,
    volume_low        = EXCLUDED.volume_low,
    volume_high       = EXCLUDED.volume_high,
    volume_source     = EXCLUDED.volume_source,
    competition       = EXCLUDED.competition,
    bid_high          = EXCLUDED.bid_high,
    score             = EXCLUDED.score,
    score_parts       = EXCLUDED.score_parts,
    covered_by        = EXCLUDED.covered_by,
    coverage_evidence = EXCLUDED.coverage_evidence,
    status            = CASE WHEN ks.status IN ('proposed', 'covered') THEN EXCLUDED.status ELSE ks.status END,
    updated_at        = now();
  GET DIAGNOSTICS v_subjects = ROW_COUNT;

  UPDATE keyword_subjects ks
     SET parent_id = parent.id
    FROM jsonb_to_recordset(coalesce(p_payload -> 'subjects', '[]'::jsonb)) AS i (key text, parent_key text)
    LEFT JOIN keyword_subjects parent
      ON parent.campaign_id = v_campaign AND parent.main_keyword_normalized = i.parent_key
   WHERE ks.campaign_id = v_campaign
     AND ks.main_keyword_normalized = i.key
     AND ks.parent_id IS DISTINCT FROM parent.id;

  -- Un mot-clé retenu par une autre campagne, ou gardé par un sujet tranché, est laissé où il est.
  INSERT INTO campaign_keywords (
    campaign_id, site_id, keyword, keyword_normalized, origin, subject_id, status, reason, detail,
    volume_low, volume_high, volume_source)
  SELECT v_campaign, v_site, k.keyword, k.keyword_normalized, k.origin, ks.id,
         CASE WHEN ks.status = 'discarded' THEN 'discarded' ELSE k.status END,
         CASE WHEN ks.status = 'discarded' THEN 'operateur' ELSE k.reason END,
         k.detail, k.volume_low, k.volume_high, k.volume_source
    FROM jsonb_to_recordset(coalesce(p_payload -> 'keywords', '[]'::jsonb)) AS k (
           keyword text, keyword_normalized text, origin text, subject_key text, status text, reason text, detail text,
           volume_low integer, volume_high integer, volume_source text)
    LEFT JOIN keyword_subjects ks
      ON ks.campaign_id = v_campaign AND ks.main_keyword_normalized = k.subject_key
   WHERE k.subject_key IS NULL OR k.subject_key = ANY (v_keys)
  ON CONFLICT DO NOTHING;
  GET DIAGNOSTICS v_keywords = ROW_COUNT;

  UPDATE keyword_researches
     SET status = 'built', built_at = now(), summary = coalesce(p_payload -> 'summary', '{}'::jsonb),
         subjects_count = v_subjects, keywords_count = v_keywords
   WHERE id = p_research_id;

  RETURN QUERY SELECT v_subjects, v_keywords;
END;
$$;

-- ─── Les gestes de l'opérateur (MOT-8) ──────────────────────────────────────
--
-- Valider, écarter, remettre à l'étude. Un sujet déjà au plan, publié ou porté
-- par une page du site n'est pas touché (R4). Écarté, un sujet rend ses
-- mots-clés aux autres campagnes du site ; repris, il les reprend, sauf ceux
-- qu'une autre retient depuis — et si c'est son mot-clé principal, il reste
-- écarté. Rend les sujets changés : l'écran dit combien ne l'ont pas été.

CREATE OR REPLACE FUNCTION public.keyword_decide_subjects(p_campaign_id uuid, p_subject_ids uuid[], p_decision text)
RETURNS SETOF uuid
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
DECLARE
  v_ids uuid[];
BEGIN
  IF p_decision NOT IN ('validated', 'discarded', 'proposed') THEN
    RAISE EXCEPTION 'keyword_decide_subjects : décision % inconnue', p_decision;
  END IF;

  WITH changed AS (
    UPDATE keyword_subjects s
       SET status = p_decision, updated_at = now()
     WHERE s.campaign_id = p_campaign_id
       AND s.id = ANY (p_subject_ids)
       AND s.status IN ('proposed', 'validated', 'discarded')
       AND s.status <> p_decision
       AND (p_decision = 'discarded' OR NOT EXISTS (
         SELECT 1 FROM campaign_keywords other
          WHERE other.site_id = s.site_id AND other.campaign_id <> s.campaign_id
            AND other.status = 'kept' AND other.keyword_normalized = s.main_keyword_normalized))
    RETURNING s.id
  )
  SELECT coalesce(array_agg(id), '{}') INTO v_ids FROM changed;

  IF p_decision = 'discarded' THEN
    UPDATE campaign_keywords SET status = 'discarded', reason = 'operateur', updated_at = now()
     WHERE subject_id = ANY (v_ids) AND status = 'kept';
  ELSE
    UPDATE campaign_keywords ck SET status = 'kept', reason = NULL, updated_at = now()
     WHERE ck.subject_id = ANY (v_ids) AND ck.status = 'discarded'
       AND NOT EXISTS (
         SELECT 1 FROM campaign_keywords other
          WHERE other.site_id = ck.site_id AND other.campaign_id <> ck.campaign_id
            AND other.status = 'kept' AND other.keyword_normalized = ck.keyword_normalized);
  END IF;

  RETURN QUERY SELECT unnest(v_ids);
END;
$$;

-- Fusionner : deux sujets que l'opérateur veut sur la même page. Les mots-clés
-- et les sous-sujets passent au sujet gardé, qui prend le volume du plus
-- recherché et le meilleur score. Rend le nombre de sujets absorbés.

CREATE OR REPLACE FUNCTION public.keyword_merge_subjects(p_campaign_id uuid, p_target uuid, p_sources uuid[])
RETURNS integer
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
DECLARE
  v_sources uuid[];
BEGIN
  PERFORM 1 FROM keyword_subjects
    WHERE id = p_target AND campaign_id = p_campaign_id AND status IN ('proposed', 'validated')
    FOR UPDATE;
  IF NOT FOUND THEN
    RETURN 0;
  END IF;

  SELECT coalesce(array_agg(locked.id), '{}') INTO v_sources
    FROM (SELECT id FROM keyword_subjects
           WHERE campaign_id = p_campaign_id AND id = ANY (p_sources) AND id <> p_target
             AND status IN ('proposed', 'validated')
             FOR UPDATE) AS locked;
  IF cardinality(v_sources) = 0 THEN
    RETURN 0;
  END IF;

  UPDATE keyword_subjects target
     SET volume_low = best.volume_low, volume_high = best.volume_high, volume_source = best.volume_source,
         score = greatest(target.score, (SELECT max(s.score) FROM keyword_subjects s WHERE s.id = ANY (v_sources))),
         parent_id = CASE WHEN target.parent_id = ANY (v_sources) THEN NULL ELSE target.parent_id END,
         updated_at = now()
    FROM (SELECT s.volume_low, s.volume_high, s.volume_source FROM keyword_subjects s
           WHERE s.id = p_target OR s.id = ANY (v_sources)
           ORDER BY s.volume_high DESC NULLS LAST, (s.id = p_target) DESC LIMIT 1) AS best
   WHERE target.id = p_target;

  UPDATE campaign_keywords SET subject_id = p_target, updated_at = now() WHERE subject_id = ANY (v_sources);
  UPDATE keyword_subjects SET parent_id = p_target WHERE parent_id = ANY (v_sources) AND id <> p_target;
  DELETE FROM keyword_subjects WHERE id = ANY (v_sources);
  RETURN cardinality(v_sources);
END;
$$;

REVOKE ALL ON FUNCTION public.keyword_store_research(uuid, jsonb)             FROM public, anon, authenticated;
REVOKE ALL ON FUNCTION public.keyword_decide_subjects(uuid, uuid[], text)     FROM public, anon, authenticated;
REVOKE ALL ON FUNCTION public.keyword_merge_subjects(uuid, uuid, uuid[])      FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.keyword_store_research(uuid, jsonb)          TO service_role;
GRANT EXECUTE ON FUNCTION public.keyword_decide_subjects(uuid, uuid[], text)  TO service_role;
GRANT EXECUTE ON FUNCTION public.keyword_merge_subjects(uuid, uuid, uuid[])   TO service_role;
