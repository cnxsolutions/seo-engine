-- ─────────────────────────────────────────────────────────────────────────────
-- 044 — Mots-clés : une décision de l'opérateur ne se perd plus (M4)
-- docs/cadrage-mots-cles.md § 3 (MOT-8), R3
-- ─────────────────────────────────────────────────────────────────────────────
--
-- La relecture de M4 a trouvé quatre façons de perdre un choix entre deux
-- recherches. 043 est déjà appliquée : elle ne se modifie plus, on corrige ici.
--
--   1. Un sujet validé retrouvé par une seule de ses variantes perdait ses
--      autres mots-clés, donc leur réservation (R3) : une autre campagne du
--      site pouvait les prendre. Un sujet décidé garde désormais tous les siens.
--   2. Un sujet validé qu'une page se met à couvrir cessait de réserver ses
--      mots-clés. L'état d'un mot-clé suit maintenant celui de son sujet.
--   3. Une fusion de sujets encore « à décider » était défaite par la recherche
--      suivante. `merged` la retient : c'est une décision comme une autre.
--   4. Une décision prise pendant un rangement était écrasée par lui, calculé
--      avant elle. Les deux gestes sont refusés (55006) le temps du rangement.
--
-- Et : la fusion prend aussi la concurrence, l'enchère et le détail de la note
-- là où elle prend le volume et la note ; une recherche et ses passages dans
-- Google Ads s'écrivent en une transaction, pour que deux clics ne demandent
-- pas deux fois les mêmes.
--
-- Idempotente : IF NOT EXISTS, CREATE OR REPLACE, REVOKE rejouable. S'applique
-- à toute heure : rien en production ne lit encore ces tables.

ALTER TABLE public.keyword_subjects
  ADD COLUMN IF NOT EXISTS merged boolean NOT NULL DEFAULT false;

COMMENT ON COLUMN public.keyword_subjects.merged IS
  'L''opérateur a réuni plusieurs sujets en celui-ci : une recherche ne le défait pas.';

-- ─── Demander une recherche ─────────────────────────────────────────────────
--
-- p_ask : [["couvreur", "toiture"], ["zinguerie"]], une liste par passage.
-- L'index « une seule recherche en cours par campagne » refuse la seconde de
-- deux demandes simultanées (23505), et ses passages avec elle.

CREATE OR REPLACE FUNCTION public.keyword_start_research(
  p_campaign_id uuid, p_site_id uuid, p_seeds jsonb, p_reuse uuid[], p_ask jsonb, p_zone text, p_language text)
RETURNS uuid
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
DECLARE
  v_research uuid;
  v_asked    uuid[];
BEGIN
  INSERT INTO keyword_researches (campaign_id, site_id, seeds)
  VALUES (p_campaign_id, p_site_id, p_seeds)
  RETURNING id INTO v_research;

  -- Une milliseconde d'écart : la file se lit par date, dans l'ordre demandé.
  WITH asked AS (
    INSERT INTO keyword_research_runs (campaign_id, seeds, zone, language, requested_at)
    SELECT p_campaign_id, ARRAY(SELECT jsonb_array_elements_text(run.seeds)), p_zone, p_language,
           now() + run.position * interval '1 millisecond'
      FROM jsonb_array_elements(p_ask) WITH ORDINALITY AS run (seeds, position)
    RETURNING id
  )
  SELECT coalesce(array_agg(id), '{}') INTO v_asked FROM asked;

  UPDATE keyword_researches SET run_ids = coalesce(p_reuse, '{}') || v_asked WHERE id = v_research;
  RETURN v_research;
END;
$$;

-- ─── L'écriture d'une recherche rangée (même contrat que 043) ───────────────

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

  -- Un sujet décidé — validé, au plan, publié, écarté, ou né d'une fusion —
  -- garde tous ses mots-clés, retrouvés ou non. Les autres sont réécrits.
  DELETE FROM campaign_keywords ck
   WHERE ck.campaign_id = v_campaign
     AND NOT EXISTS (
       SELECT 1 FROM keyword_subjects s
        WHERE s.id = ck.subject_id AND (s.merged OR s.status NOT IN ('proposed', 'covered')));

  DELETE FROM keyword_subjects ks
   WHERE ks.campaign_id = v_campaign
     AND ks.status IN ('proposed', 'covered')
     AND NOT ks.merged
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

  -- Les mots-clés gardés : leurs volumes frais, et l'état de leur sujet — « retenu »
  -- seulement si aucune autre campagne du site ne l'a pris entre-temps.
  UPDATE campaign_keywords ck
     SET volume_low = k.volume_low, volume_high = k.volume_high, volume_source = k.volume_source, updated_at = now()
    FROM jsonb_to_recordset(coalesce(p_payload -> 'keywords', '[]'::jsonb)) AS k (
           keyword_normalized text, volume_low integer, volume_high integer, volume_source text)
   WHERE ck.campaign_id = v_campaign AND ck.keyword_normalized = k.keyword_normalized AND k.volume_low IS NOT NULL;

  UPDATE campaign_keywords ck
     SET status = CASE WHEN ks.status = 'covered' THEN 'covered' ELSE 'kept' END, updated_at = now()
    FROM keyword_subjects ks
   WHERE ks.id = ck.subject_id
     AND ck.campaign_id = v_campaign
     AND ks.status <> 'discarded'
     AND ck.status <> 'discarded'
     AND ck.status <> CASE WHEN ks.status = 'covered' THEN 'covered' ELSE 'kept' END
     AND (ks.status = 'covered' OR NOT EXISTS (
       SELECT 1 FROM campaign_keywords other
        WHERE other.site_id = v_site AND other.campaign_id <> v_campaign
          AND other.status = 'kept' AND other.keyword_normalized = ck.keyword_normalized));

  -- Un mot-clé retenu par une autre campagne, ou gardé par un sujet décidé, est laissé où il est.
  INSERT INTO campaign_keywords (
    campaign_id, site_id, keyword, keyword_normalized, origin, subject_id, status, reason, detail,
    volume_low, volume_high, volume_source)
  SELECT v_campaign, v_site, k.keyword, k.keyword_normalized, k.origin, ks.id,
         CASE WHEN ks.id IS NULL THEN k.status
              WHEN ks.status IN ('discarded', 'covered') THEN ks.status
              ELSE 'kept' END,
         CASE WHEN ks.status = 'discarded' THEN 'operateur' ELSE k.reason END,
         k.detail, k.volume_low, k.volume_high, k.volume_source
    FROM jsonb_to_recordset(coalesce(p_payload -> 'keywords', '[]'::jsonb)) AS k (
           keyword text, keyword_normalized text, origin text, subject_key text, status text, reason text, detail text,
           volume_low integer, volume_high integer, volume_source text)
    LEFT JOIN keyword_subjects ks
      ON ks.campaign_id = v_campaign AND ks.main_keyword_normalized = k.subject_key
   WHERE k.subject_key IS NULL OR k.subject_key = ANY (v_keys)
  ON CONFLICT DO NOTHING;

  SELECT count(*) INTO v_keywords FROM campaign_keywords WHERE campaign_id = v_campaign;

  UPDATE keyword_researches
     SET status = 'built', built_at = now(), summary = coalesce(p_payload -> 'summary', '{}'::jsonb),
         subjects_count = v_subjects, keywords_count = v_keywords
   WHERE id = p_research_id;

  RETURN QUERY SELECT v_subjects, v_keywords;
END;
$$;

-- ─── Les gestes de l'opérateur ──────────────────────────────────────────────

-- Un rangement en cours a déjà lu les décisions : une de plus serait écrasée.
-- Le verrou partagé fait attendre un rangement qui voudrait commencer pendant
-- la décision : il la lira.
CREATE OR REPLACE FUNCTION public.keyword_refuse_while_building(p_campaign_id uuid)
RETURNS void
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  PERFORM 1 FROM keyword_researches
    WHERE campaign_id = p_campaign_id AND status IN ('searching', 'building')
    FOR SHARE;
  IF EXISTS (SELECT 1 FROM keyword_researches WHERE campaign_id = p_campaign_id AND status = 'building') THEN
    RAISE EXCEPTION 'rangement en cours pour la campagne %', p_campaign_id USING ERRCODE = 'object_in_use';
  END IF;
END;
$$;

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
  PERFORM keyword_refuse_while_building(p_campaign_id);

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
     WHERE subject_id = ANY (v_ids) AND status <> 'discarded';
  ELSE
    UPDATE campaign_keywords ck SET status = 'kept', reason = NULL, updated_at = now()
     WHERE ck.subject_id = ANY (v_ids) AND ck.status <> 'kept'
       AND NOT EXISTS (
         SELECT 1 FROM campaign_keywords other
          WHERE other.site_id = ck.site_id AND other.campaign_id <> ck.campaign_id
            AND other.status = 'kept' AND other.keyword_normalized = ck.keyword_normalized);
  END IF;

  RETURN QUERY SELECT unnest(v_ids);
END;
$$;

CREATE OR REPLACE FUNCTION public.keyword_merge_subjects(p_campaign_id uuid, p_target uuid, p_sources uuid[])
RETURNS integer
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
DECLARE
  v_sources uuid[];
BEGIN
  PERFORM keyword_refuse_while_building(p_campaign_id);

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

  -- Le volume, la concurrence et l'enchère viennent du même sujet, le plus
  -- recherché ; la note et son détail du même sujet, le mieux noté.
  UPDATE keyword_subjects target
     SET volume_low = searched.volume_low, volume_high = searched.volume_high, volume_source = searched.volume_source,
         competition = searched.competition, bid_high = searched.bid_high,
         score = rated.score, score_parts = rated.score_parts,
         parent_id = CASE WHEN target.parent_id = ANY (v_sources) THEN NULL ELSE target.parent_id END,
         merged = true,
         updated_at = now()
    FROM (SELECT s.* FROM keyword_subjects s
           WHERE s.id = p_target OR s.id = ANY (v_sources)
           ORDER BY s.volume_high DESC NULLS LAST, (s.id = p_target) DESC LIMIT 1) AS searched,
         (SELECT s.* FROM keyword_subjects s
           WHERE s.id = p_target OR s.id = ANY (v_sources)
           ORDER BY s.score DESC, (s.id = p_target) DESC LIMIT 1) AS rated
   WHERE target.id = p_target;

  UPDATE campaign_keywords SET subject_id = p_target, updated_at = now() WHERE subject_id = ANY (v_sources);
  UPDATE keyword_subjects SET parent_id = p_target WHERE parent_id = ANY (v_sources) AND id <> p_target;
  DELETE FROM keyword_subjects WHERE id = ANY (v_sources);
  RETURN cardinality(v_sources);
END;
$$;

REVOKE ALL ON FUNCTION public.keyword_start_research(uuid, uuid, jsonb, uuid[], jsonb, text, text) FROM public, anon, authenticated;
REVOKE ALL ON FUNCTION public.keyword_store_research(uuid, jsonb)             FROM public, anon, authenticated;
REVOKE ALL ON FUNCTION public.keyword_refuse_while_building(uuid)             FROM public, anon, authenticated;
REVOKE ALL ON FUNCTION public.keyword_decide_subjects(uuid, uuid[], text)     FROM public, anon, authenticated;
REVOKE ALL ON FUNCTION public.keyword_merge_subjects(uuid, uuid, uuid[])      FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.keyword_start_research(uuid, uuid, jsonb, uuid[], jsonb, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.keyword_store_research(uuid, jsonb)          TO service_role;
GRANT EXECUTE ON FUNCTION public.keyword_refuse_while_building(uuid)          TO service_role;
GRANT EXECUTE ON FUNCTION public.keyword_decide_subjects(uuid, uuid[], text)  TO service_role;
GRANT EXECUTE ON FUNCTION public.keyword_merge_subjects(uuid, uuid, uuid[])   TO service_role;
