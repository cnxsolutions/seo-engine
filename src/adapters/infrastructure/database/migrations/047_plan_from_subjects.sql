-- ─────────────────────────────────────────────────────────────────────────────
-- 047 — Le plan part des sujets validés (M5b)
-- docs/cadrage-mots-cles.md PLAN-1, 2, 4, 6, 7 ; R1, R4
-- ─────────────────────────────────────────────────────────────────────────────
--
--   1. Un créneau dit quel sujet il traite (`subject_id`). Un sujet n'a jamais
--      deux créneaux ouverts : un index unique, pas une vérification.
--   2. L'état du sujet SUIT son créneau, par déclencheur : au plan, publié, ou
--      rendu à la file quand le créneau disparaît. Le calendrier a une dizaine
--      de chemins d'écriture (plan, remplacement, demande de client, relance,
--      publication différée) : aucun ne peut l'oublier.
--   3. `install_plan_slots` pose les créneaux d'un cycle en une transaction :
--      les créneaux non produits partent, leurs sujets reviennent à la file, et
--      un sujet repris entre le brouillon et la confirmation n'entre pas.
--   4. `keyword_cover_subject` : une page du site porte désormais ce sujet.
--   5. `swap_plan_item` (026) et `replace_slot_subject` (032) posent aussi le
--      sujet du nouvel item. Même signature, même retour ; le reste est inchangé.
--
-- Un ancien créneau n'a pas de sujet : il se produit comme avant, jusqu'à ce
-- que son plan soit régénéré (décision 9).
--
-- Droits : fonctions exécutables avec la clé de service seulement.
-- Idempotente : IF NOT EXISTS, CREATE OR REPLACE, DROP TRIGGER IF EXISTS.
-- S'applique à toute heure, AVANT le merge de M5b.

ALTER TABLE public.editorial_calendar
  ADD COLUMN IF NOT EXISTS subject_id uuid REFERENCES public.keyword_subjects (id) ON DELETE SET NULL;

COMMENT ON COLUMN public.editorial_calendar.subject_id IS
  'Le sujet validé que traite ce créneau (M5) ; vide pour une demande de client qu''aucune recherche ne connaît, et avant M5.';

CREATE UNIQUE INDEX IF NOT EXISTS editorial_calendar_one_slot_per_subject_idx
  ON public.editorial_calendar (subject_id) WHERE subject_id IS NOT NULL AND status <> 'skipped';

-- ─── L'état du sujet suit son créneau ───────────────────────────────────────
--
-- Une publication différée ne touche que `generations` : la page est en ligne
-- quand l'un ou l'autre le dit. Un sujet « couvert » ou « écarté » ne redevient
-- pas « au plan » : seule une page en ligne l'emporte sur ces deux états.

CREATE OR REPLACE FUNCTION public.keyword_subject_follow_slot(p_subject_id uuid)
RETURNS void
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
DECLARE
  v_generation uuid;
  v_online     boolean;
BEGIN
  SELECT slot.generation_id, slot.status = 'published' OR coalesce(page.status = 'published', false)
    INTO v_generation, v_online
    FROM editorial_calendar slot
    LEFT JOIN generations page ON page.id = slot.generation_id
   WHERE slot.subject_id = p_subject_id AND slot.status <> 'skipped';

  IF NOT FOUND THEN
    UPDATE keyword_subjects SET status = 'validated', updated_at = now()
     WHERE id = p_subject_id AND status = 'planned';
  ELSIF v_online THEN
    UPDATE keyword_subjects SET status = 'published', generation_id = v_generation, updated_at = now()
     WHERE id = p_subject_id
       AND (status <> 'published' OR generation_id IS DISTINCT FROM v_generation);
  ELSE
    -- « proposed » : la demande d'un client porte un sujet que l'opérateur n'avait pas encore tranché.
    UPDATE keyword_subjects SET status = 'planned', updated_at = now()
     WHERE id = p_subject_id AND status IN ('proposed', 'validated');
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.editorial_slot_moves_subject()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF TG_OP <> 'INSERT' AND OLD.subject_id IS NOT NULL THEN
    PERFORM keyword_subject_follow_slot(OLD.subject_id);
  END IF;
  IF TG_OP <> 'DELETE' AND NEW.subject_id IS NOT NULL
     AND (TG_OP = 'INSERT' OR NEW.subject_id IS DISTINCT FROM OLD.subject_id) THEN
    PERFORM keyword_subject_follow_slot(NEW.subject_id);
  END IF;
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS editorial_calendar_subject ON public.editorial_calendar;
CREATE TRIGGER editorial_calendar_subject
  AFTER INSERT OR DELETE OR UPDATE OF subject_id, status, generation_id ON public.editorial_calendar
  FOR EACH ROW EXECUTE FUNCTION public.editorial_slot_moves_subject();

CREATE OR REPLACE FUNCTION public.generation_publishes_subject()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  PERFORM keyword_subject_follow_slot(slot.subject_id)
     FROM editorial_calendar slot
    WHERE slot.generation_id = NEW.id AND slot.subject_id IS NOT NULL;
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS generations_subject ON public.generations;
CREATE TRIGGER generations_subject
  AFTER UPDATE OF status ON public.generations
  FOR EACH ROW WHEN (NEW.status = 'published' AND OLD.status IS DISTINCT FROM NEW.status)
  EXECUTE FUNCTION public.generation_publishes_subject();

-- ─── Une page du site porte ce sujet ────────────────────────────────────────
--
-- Vrai quand l'état a changé. Un mot-clé couvert ne réserve plus rien (R3) : la
-- page existe, aucune campagne du site n'en écrira une autre.

CREATE OR REPLACE FUNCTION public.keyword_cover_subject(p_campaign_id uuid, p_subject_id uuid, p_path text, p_evidence text[])
RETURNS boolean
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  UPDATE keyword_subjects
     SET status = 'covered', covered_by = p_path, coverage_evidence = coalesce(p_evidence, '{}'), updated_at = now()
   WHERE id = p_subject_id AND campaign_id = p_campaign_id AND status IN ('proposed', 'validated', 'planned');
  IF NOT FOUND THEN
    RETURN false;
  END IF;
  UPDATE campaign_keywords SET status = 'covered', updated_at = now()
   WHERE subject_id = p_subject_id AND status = 'kept';
  RETURN true;
END;
$$;

-- ─── Les créneaux d'un cycle qui commence ───────────────────────────────────
--
-- p_slots : [{ "plan_item_id", "scheduled_date", "page_type", "target_keyword",
--              "target_city", "subject_id", "client_request_id" }]
-- Rend les `plan_item_id` posés.
--
-- Un créneau échoué garde sa trace mais rend son sujet : aucune page n'existe,
-- l'opérateur l'avait validé, le cycle qui commence peut le reprendre. Une
-- demande de client garde toujours sa place, même quand son sujet n'est plus
-- libre : le contrôle avant rédaction jugera la page.

CREATE OR REPLACE FUNCTION public.install_plan_slots(p_campaign_id uuid, p_slots jsonb)
RETURNS SETOF text
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  DELETE FROM editorial_calendar WHERE campaign_id = p_campaign_id AND status = 'planned';
  UPDATE editorial_calendar SET subject_id = NULL
   WHERE campaign_id = p_campaign_id AND status = 'failed' AND subject_id IS NOT NULL;

  RETURN QUERY
  INSERT INTO editorial_calendar AS slot (
    campaign_id, plan_item_id, scheduled_date, page_type, target_keyword, target_city, subject_id, status)
  SELECT p_campaign_id, s.plan_item_id, s.scheduled_date, s.page_type, s.target_keyword, s.target_city, subject.id, 'planned'
    FROM jsonb_to_recordset(coalesce(p_slots, '[]'::jsonb)) AS s (
           plan_item_id text, scheduled_date date, page_type text, target_keyword text, target_city text,
           subject_id uuid, client_request_id uuid)
    LEFT JOIN keyword_subjects subject
      ON subject.id = s.subject_id AND subject.campaign_id = p_campaign_id
     AND (subject.status = 'validated' OR (subject.status = 'proposed' AND s.client_request_id IS NOT NULL))
   WHERE subject.id IS NOT NULL OR s.client_request_id IS NOT NULL
  RETURNING slot.plan_item_id;
END;
$$;

-- ─── 026, avec le sujet du nouvel item ──────────────────────────────────────

CREATE OR REPLACE FUNCTION public.swap_plan_item(
  p_plan_id     uuid,
  p_slot_id     uuid,
  p_old_item_id text,
  p_new_item    jsonb,
  p_request_id  uuid,
  p_reasons     text[]
)
RETURNS text
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_request record;
  v_plan    record;
  v_slot    record;
  v_item    jsonb;
  v_data    jsonb;
  v_subject uuid;
BEGIN
  IF p_new_item->>'id' IS NULL OR p_new_item->>'client_request_id' IS DISTINCT FROM p_request_id::text THEN
    RAISE EXCEPTION 'swap_plan_item : le nouvel item doit porter un id et la demande %', p_request_id USING ERRCODE = '22023';
  END IF;

  SELECT id, status INTO v_request
    FROM keyword_requests
   WHERE id = p_request_id
     FOR UPDATE;
  IF NOT FOUND OR v_request.status <> 'deferred' THEN
    RETURN 'request_gone';
  END IF;

  SELECT id, campaign_id, plan_data INTO v_plan
    FROM cycle_plans
   WHERE id = p_plan_id AND status = 'executing'
     FOR UPDATE;
  IF NOT FOUND THEN
    RETURN 'plan_gone';
  END IF;

  SELECT id, status, scheduled_date INTO v_slot
    FROM editorial_calendar
   WHERE id = p_slot_id
     AND campaign_id = v_plan.campaign_id
     AND plan_item_id = p_old_item_id
     FOR UPDATE;
  IF NOT FOUND OR v_slot.status <> 'planned' THEN
    RETURN 'slot_taken';
  END IF;

  -- L'item a remplacer est encore dans le plan, n'est pas un pilier, ne sert
  -- deja aucune demande — ni par son brief, ni par une demande « deja prevue »
  -- qui le designe (024, regle 3) et le perdrait de vue.
  SELECT item INTO v_item
    FROM jsonb_array_elements(v_plan.plan_data) AS item
   WHERE item->>'id' = p_old_item_id
   LIMIT 1;
  IF v_item IS NULL
     OR v_item->>'page_type' = 'pillar'
     OR v_item ? 'client_request_id'
     OR EXISTS (
       SELECT 1 FROM keyword_requests
        WHERE plan_item_id = p_old_item_id
          AND status IN ('scheduled', 'in_production')
     ) THEN
    RETURN 'slot_taken';
  END IF;

  -- 047 : le sujet de la demande, s'il est encore libre ; la demande passe sans lui sinon.
  SELECT id INTO v_subject
    FROM keyword_subjects
   WHERE id = (p_new_item->>'subject_id')::uuid
     AND campaign_id = v_plan.campaign_id
     AND status IN ('proposed', 'validated')
     FOR UPDATE;

  SELECT jsonb_agg(
           CASE WHEN item->>'id' = p_old_item_id
                THEN p_new_item || jsonb_build_object('scheduled_date', to_char(v_slot.scheduled_date, 'YYYY-MM-DD'))
                ELSE item END
           ORDER BY position)
    INTO v_data
    FROM jsonb_array_elements(v_plan.plan_data) WITH ORDINALITY AS entries(item, position);

  UPDATE cycle_plans
     SET plan_data = v_data,
         total_estimated_words = (
           SELECT coalesce(sum(coalesce((item->>'estimated_word_count')::integer, 0)), 0)
             FROM jsonb_array_elements(v_data) AS item
         )
   WHERE id = p_plan_id;

  UPDATE editorial_calendar
     SET plan_item_id   = p_new_item->>'id',
         target_keyword = p_new_item->>'target_keyword',
         target_city    = p_new_item->>'target_city',
         page_type      = coalesce(p_new_item->>'page_type', page_type),
         subject_id     = v_subject
   WHERE id = p_slot_id;

  UPDATE keyword_requests
     SET status        = 'scheduled',
         reason_code   = 'PLACED_IN_CYCLE',
         reasons       = coalesce(p_reasons, '{}'),
         campaign_id   = v_plan.campaign_id,
         cycle_plan_id = p_plan_id,
         plan_item_id  = p_new_item->>'id',
         scheduled_for = v_slot.scheduled_date
   WHERE id = p_request_id;

  RETURN 'placed';
END
$$;

-- ─── 032, avec le sujet du nouvel item ──────────────────────────────────────

CREATE OR REPLACE FUNCTION public.replace_slot_subject(
  p_plan_id         uuid,
  p_slot_id         uuid,
  p_old_item_id     text,
  p_new_item        jsonb,
  p_expected_status text,
  p_generation_id   uuid,
  p_note            text
)
RETURNS text
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_plan    record;
  v_slot    record;
  v_item    jsonb;
  v_data    jsonb;
  v_keyword text;
  v_subject uuid;
BEGIN
  IF p_expected_status IS NULL OR p_expected_status NOT IN ('failed', 'generating') THEN
    RAISE EXCEPTION 'replace_slot_subject : etat attendu inconnu %', p_expected_status USING ERRCODE = '22023';
  END IF;

  v_keyword := lower(btrim(coalesce(p_new_item->>'target_keyword', '')));
  IF p_new_item->>'id' IS NULL
     OR p_new_item->>'id' = p_old_item_id
     OR v_keyword = ''
     OR p_new_item ? 'client_request_id' THEN
    RAISE EXCEPTION 'replace_slot_subject : le nouvel item doit porter un id neuf et un mot-cle, sans demande de client' USING ERRCODE = '22023';
  END IF;

  SELECT id, campaign_id, plan_data INTO v_plan
    FROM cycle_plans
   WHERE id = p_plan_id AND status = 'executing'
     FOR UPDATE;
  IF NOT FOUND THEN
    RETURN 'plan_gone';
  END IF;

  SELECT id, status, scheduled_date, generation_id INTO v_slot
    FROM editorial_calendar
   WHERE id = p_slot_id
     AND campaign_id = v_plan.campaign_id
     AND plan_item_id = p_old_item_id
     AND artifact_kind = 'page'
     FOR UPDATE;
  IF NOT FOUND
     OR v_slot.status IS DISTINCT FROM p_expected_status
     OR v_slot.generation_id IS DISTINCT FROM p_generation_id THEN
    RETURN 'slot_moved';
  END IF;

  -- Le sujet d'une demande de client ne se remplace pas en silence : c'est
  -- elle qui l'a demande. Ni par son brief, ni par une demande « deja prevue »
  -- qui designe cet item (024, regle 3).
  SELECT item INTO v_item
    FROM jsonb_array_elements(v_plan.plan_data) AS item
   WHERE item->>'id' = p_old_item_id
   LIMIT 1;
  IF v_item IS NULL
     OR v_item ? 'client_request_id'
     OR EXISTS (
       SELECT 1 FROM keyword_requests
        WHERE plan_item_id = p_old_item_id
          AND status IN ('scheduled', 'in_production')
     ) THEN
    RETURN 'slot_moved';
  END IF;

  IF EXISTS (
    SELECT 1
      FROM jsonb_array_elements(v_plan.plan_data) AS item
     WHERE item->>'id' <> p_old_item_id
       AND coalesce(item->'action'->>'kind', 'create') = 'create'
       AND lower(btrim(coalesce(item->>'target_keyword', ''))) = v_keyword
  ) THEN
    RETURN 'keyword_taken';
  END IF;

  -- 047 : le remplaçant vient de la file validée (PLAN-6). Un sujet repris ou
  -- remis à décider entre-temps n'y est plus : l'appelant essaie le suivant.
  -- Sans sujet dans l'item, rien ne change : la version d'avant M5b tourne
  -- encore entre cette migration et le déploiement.
  IF p_new_item->>'subject_id' IS NOT NULL THEN
    SELECT id INTO v_subject
      FROM keyword_subjects
     WHERE id = (p_new_item->>'subject_id')::uuid
       AND campaign_id = v_plan.campaign_id
       AND status = 'validated'
       FOR UPDATE;
    IF NOT FOUND THEN
      RETURN 'keyword_taken';
    END IF;
  END IF;

  SELECT jsonb_agg(
           CASE WHEN item->>'id' = p_old_item_id
                THEN p_new_item || jsonb_build_object('scheduled_date', to_char(v_slot.scheduled_date, 'YYYY-MM-DD'))
                ELSE item END
           ORDER BY position)
    INTO v_data
    FROM jsonb_array_elements(v_plan.plan_data) WITH ORDINALITY AS entries(item, position);

  UPDATE cycle_plans
     SET plan_data = v_data,
         total_estimated_words = (
           SELECT coalesce(sum(coalesce((item->>'estimated_word_count')::integer, 0)), 0)
             FROM jsonb_array_elements(v_data) AS item
         )
   WHERE id = p_plan_id;

  -- La generation refusee reste dans `generations`, avec son motif ; le
  -- creneau cesse de la designer, comme apres « Relancer ». `updated_at` est
  -- pose par le declencheur de la table.
  UPDATE editorial_calendar
     SET plan_item_id   = p_new_item->>'id',
         target_keyword = p_new_item->>'target_keyword',
         target_city    = p_new_item->>'target_city',
         page_type      = coalesce(p_new_item->>'page_type', page_type),
         subject_id     = v_subject,
         status         = 'planned',
         attempt_count  = 0,
         generation_id  = NULL,
         error_message  = left(p_note, 2000)
   WHERE id = p_slot_id;

  RETURN 'replaced';
END
$$;

REVOKE ALL ON FUNCTION public.keyword_subject_follow_slot(uuid)               FROM public, anon, authenticated;
REVOKE ALL ON FUNCTION public.editorial_slot_moves_subject()                  FROM public, anon, authenticated;
REVOKE ALL ON FUNCTION public.generation_publishes_subject()                  FROM public, anon, authenticated;
REVOKE ALL ON FUNCTION public.keyword_cover_subject(uuid, uuid, text, text[]) FROM public, anon, authenticated;
REVOKE ALL ON FUNCTION public.install_plan_slots(uuid, jsonb)                 FROM public, anon, authenticated;
REVOKE ALL ON FUNCTION public.swap_plan_item(uuid, uuid, text, jsonb, uuid, text[])             FROM public, anon, authenticated;
REVOKE ALL ON FUNCTION public.replace_slot_subject(uuid, uuid, text, jsonb, text, uuid, text)   FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.keyword_subject_follow_slot(uuid)               TO service_role;
GRANT EXECUTE ON FUNCTION public.editorial_slot_moves_subject()                  TO service_role;
GRANT EXECUTE ON FUNCTION public.generation_publishes_subject()                  TO service_role;
GRANT EXECUTE ON FUNCTION public.keyword_cover_subject(uuid, uuid, text, text[]) TO service_role;
GRANT EXECUTE ON FUNCTION public.install_plan_slots(uuid, jsonb)                 TO service_role;
GRANT EXECUTE ON FUNCTION public.swap_plan_item(uuid, uuid, text, jsonb, uuid, text[])           TO service_role;
GRANT EXECUTE ON FUNCTION public.replace_slot_subject(uuid, uuid, text, jsonb, text, uuid, text) TO service_role;
