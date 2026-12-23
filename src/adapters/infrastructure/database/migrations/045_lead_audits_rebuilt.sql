-- ─────────────────────────────────────────────────────────────────────────────
-- 045 — Prospection : les audits d'avant P8 se refont, leurs e-mails attendent
-- docs/cadrage-leads.md AUD-1, MAIL-1, MAIL-4, § 4.5 (P8)
-- ─────────────────────────────────────────────────────────────────────────────
--
-- P8 change les regles de l'audit et le texte des e-mails. Un rapport de P8
-- porte une cle de plus, `seen` : le titre et la description lus sur l'accueil,
-- que la page cite. Un rapport sans elle date d'avant.
--
-- 1. `lead_audits_due` rend aussi les prospects dont l'audit date d'avant : la
--    nuit le refait, tant que la fenetre de contact est ouverte. Les jetons ne
--    changent pas (`lead_save_audits`, 037) : le lien d'un e-mail deja parti
--    ouvre le nouvel audit.
-- 2. `lead_prepare_messages` ne prepare un premier e-mail que sur un audit de
--    P8, et rend a l'operateur un e-mail valide sur un audit refait depuis.
-- 3. Les e-mails deja valides sur un audit d'avant reviennent « A valider », des
--    maintenant : leur texte etait fige, ils seraient partis tels quels.
--
-- Memes colonnes rendues qu'en 037 et 038 : CREATE OR REPLACE garde les droits
-- (EXECUTE a la seule cle de service).
--
-- Idempotente : CREATE OR REPLACE, et la mise a jour ne trouve plus rien une
-- fois les audits refaits. S'applique AVANT le merge, a toute heure : le code
-- d'avant sait lire un e-mail « A valider ».

-- ─── 1. Les audits a faire, et a refaire ─────────────────────────────────────

CREATE OR REPLACE FUNCTION public.lead_audits_due(p_today date, p_limit integer)
RETURNS TABLE (lead_id uuid, domain text, site_url text, name text, city text, activity text)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
  SELECT l.id, l.domain, d.site_url, c.name, c.city, c.activity
    FROM leads AS l
    JOIN lead_companies AS c ON c.siren = l.siren
    JOIN lead_domains AS d ON d.domain = l.domain
    LEFT JOIN lead_audits AS a ON a.lead_id = l.id
   WHERE l.email IS NOT NULL
     AND l.opposed_at IS NULL
     AND l.contact_until >= p_today
     AND d.site_url IS NOT NULL
     AND (a.lead_id IS NULL OR a.domain <> l.domain OR NOT (a.report ? 'seen'))
   ORDER BY l.score DESC, l.contact_from, l.id
   -- L'API rend 1 000 lignes au plus : au-dela, elle couperait sans le dire.
   LIMIT least(greatest(p_limit, 0), 1000);
$$;

-- ─── 2. La preparation de la nuit ────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.lead_prepare_messages(p_today date)
RETURNS TABLE (first_ready integer, reminders_ready integer, expired integer, reset integer)
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  n_expired integer;
  n_reset integer;
  n_first integer;
  n_reminders integer;
BEGIN
  -- Ce qui ne peut plus partir : prospect desinscrit ou sans adresse, premier
  -- e-mail hors de sa fenetre (R6), relance d'un premier e-mail qui a eu un
  -- retour (R7 : une reponse arrete la sequence).
  UPDATE lead_messages AS m
     SET status = 'expired'
    FROM leads AS l
   WHERE l.id = m.lead_id
     AND m.status IN ('ready', 'validated')
     AND (l.email IS NULL
          OR l.opposed_at IS NOT NULL
          OR (m.step = 1 AND l.contact_until < p_today)
          OR (m.step = 2 AND EXISTS (
                SELECT 1 FROM lead_messages AS f
                 WHERE f.lead_id = m.lead_id AND f.step = 1 AND f.outcome IS NOT NULL)));
  GET DIAGNOSTICS n_expired = ROW_COUNT;

  -- Un e-mail valide pour un autre site que celui du prospect (la
  -- qualification en a retenu un autre depuis), ou sur un audit refait ou a
  -- refaire, revient a l'operateur : ce qui part dit ce que l'audit montre.
  UPDATE lead_messages AS m
     SET status = 'ready', domain = NULL, subject = NULL, html = NULL, body_text = NULL,
         headers = NULL, validated_at = NULL
    FROM leads AS l
   WHERE l.id = m.lead_id
     AND m.status = 'validated'
     AND (m.domain IS DISTINCT FROM l.domain
          OR EXISTS (
                SELECT 1 FROM lead_audits AS a
                 WHERE a.lead_id = m.lead_id
                   AND (NOT (a.report ? 'seen') OR a.audited_at > m.validated_at)));
  GET DIAGNOSTICS n_reset = ROW_COUNT;

  -- Le premier e-mail : une adresse, l'audit du site retenu, la fenetre ouverte.
  INSERT INTO lead_messages (lead_id, step)
  SELECT l.id, 1
    FROM leads AS l
    JOIN lead_audits AS a ON a.lead_id = l.id AND a.domain = l.domain AND a.report ? 'seen'
   WHERE l.email IS NOT NULL
     AND l.opposed_at IS NULL
     AND l.contact_from <= p_today
     AND l.contact_until >= p_today
  ON CONFLICT (lead_id, step) DO NOTHING;
  GET DIAGNOSTICS n_first = ROW_COUNT;

  -- La relance : a J+6 du premier envoi, sans retour, et pas plus de deux
  -- semaines apres (une relance tardive n'en est plus une).
  INSERT INTO lead_messages (lead_id, step)
  SELECT f.lead_id, 2
    FROM lead_messages AS f
    JOIN leads AS l ON l.id = f.lead_id
   WHERE f.step = 1
     AND f.status = 'sent'
     AND f.outcome IS NULL
     AND (f.sent_at AT TIME ZONE 'Europe/Paris')::date BETWEEN p_today - 20 AND p_today - 6
     AND l.email IS NOT NULL
     AND l.opposed_at IS NULL
  ON CONFLICT (lead_id, step) DO NOTHING;
  GET DIAGNOSTICS n_reminders = ROW_COUNT;

  RETURN QUERY SELECT n_first, n_reminders, n_expired, n_reset;
END
$$;

-- ─── 3. Les e-mails valides sur un audit d'avant ─────────────────────────────

UPDATE public.lead_messages AS m
   SET status = 'ready', domain = NULL, subject = NULL, html = NULL, body_text = NULL,
       headers = NULL, validated_at = NULL
  FROM public.lead_audits AS a
 WHERE a.lead_id = m.lead_id
   AND m.status = 'validated'
   AND NOT (a.report ? 'seen');
