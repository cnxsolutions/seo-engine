-- ─────────────────────────────────────────────────────────────────────────────
-- 032 — Un creneau dont le sujet est deja pris change de sujet (L13)
-- docs/cadrage.md § L13
-- ─────────────────────────────────────────────────────────────────────────────
--
-- Une page refusee parce que son sujet est deja couvert sur le site (meme
-- requete, titre ou description quasi identiques, adresse occupee) ne se
-- corrige pas en la reecrivant. Le creneau prend un AUTRE sujet, encore libre :
-- son brief REMPLACE l'item du plan, et le creneau repart « prevu », a zero
-- tentative, pour le passage suivant du planificateur.
--
-- Soeur de swap_plan_item (026), pour les memes raisons :
--  - `cycle_plans.plan_data` est un tableau JSONB reecrit en entier : une
--    lecture-modification-ecriture depuis Node perdrait une ecriture ;
--  - l'operateur peut « Relancer » le creneau (retryFailedSlot) pendant la
--    redaction du brief : son geste l'emporte, le creneau n'est plus remplace.
--
-- D'ou UNE fonction, sous verrous, dans l'ordre que prend aussi la 026 :
-- plan → creneau. Elle rend :
--   'replaced'      tout est ecrit ;
--   'plan_gone'     le plan ne tourne plus ;
--   'slot_moved'    le creneau n'est plus dans l'etat attendu (relance, repris,
--                   autre item), ou son item sert une demande de client ;
--   'keyword_taken' un autre creneau du cycle vise deja exactement ce mot-cle
--                   (deux remplacements en meme temps) : le service essaie la
--                   requete suivante.
--
-- L'etat attendu est un parametre : 'failed' apres un refus, avec la
-- generation refusee ; 'generating' quand le controle d'avant redaction voit le
-- sujet deja pris, le creneau tout juste reclame par ce meme passage.
--
-- DROITS. EXECUTE retire a PUBLIC, anon et authenticated : seule la cle de
-- service, cote serveur (le planificateur), l'appelle.
--
-- Idempotente : CREATE OR REPLACE.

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
         status         = 'planned',
         attempt_count  = 0,
         generation_id  = NULL,
         error_message  = left(p_note, 2000)
   WHERE id = p_slot_id;

  RETURN 'replaced';
END
$$;

REVOKE ALL ON FUNCTION public.replace_slot_subject(uuid, uuid, text, jsonb, text, uuid, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.replace_slot_subject(uuid, uuid, text, jsonb, text, uuid, text) FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.replace_slot_subject(uuid, uuid, text, jsonb, text, uuid, text) TO service_role;
