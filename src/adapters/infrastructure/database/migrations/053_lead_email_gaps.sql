-- ─────────────────────────────────────────────────────────────────────────────
-- 053 — Prospection : pas d'écart prouvé, pas d'e-mail (P9c)
-- docs/cadrage-leads.md § P9, règle A5
-- ─────────────────────────────────────────────────────────────────────────────
--
-- Le nouvel e-mail montre ce qu'un concurrent a de plus. Sans écart prouvé, il
-- n'a rien à dire : il ne se prépare pas.
--
-- 1. `lead_audits.gaps` : le nombre d'écarts qu'un e-mail peut citer, compté par
--    le code quand il enregistre l'audit (`emailGaps`, comparison.ts : la règle
--    n'est écrite que là). Vide sur un audit d'avant P9c : il est à refaire.
-- 2. `lead_save_audits` l'enregistre. Le code d'avant ne l'envoie pas : vide.
-- 3. `lead_audits_due` : refait les audits sans ce compte, et prend enfin les
--    cabinets déjà installés, que 051 et 052 écartaient en attendant cet e-mail.
-- 4. `lead_prepare_messages` :
--      - ne prépare, premier e-mail ou relance, que sur un écart prouvé ;
--      - fait expirer ce qui attend sur un audit sans écart ;
--      - reprend un premier e-mail expiré quand un écart est prouvé depuis : la
--        place sur Google Maps se lit parfois plusieurs jours après l'audit. Un
--        e-mail expiré avec un motif (`error` : client, opposition) ne revient pas.
-- 5. Les e-mails déjà validés portent l'ancien texte : ils reviennent « À
--    valider », dès maintenant.
--
-- Mêmes colonnes rendues qu'en 037, 045 et 052 : CREATE OR REPLACE garde les droits
-- (EXECUTE à la seule clé de service).
--
-- Idempotente : une fois les audits refaits, la mise à jour du 5 ne trouve plus
-- rien. S'applique AVANT le merge, hors du passage de 1 h 30. Si une nuit passe
-- entre les deux, elle ne prépare aucun e-mail : sans danger.

-- ─── 1. Le compte des écarts ─────────────────────────────────────────────────

ALTER TABLE public.lead_audits ADD COLUMN IF NOT EXISTS gaps smallint;
ALTER TABLE public.lead_audits DROP CONSTRAINT IF EXISTS lead_audits_gaps_check;
ALTER TABLE public.lead_audits ADD CONSTRAINT lead_audits_gaps_check CHECK (gaps >= 0);

-- ─── 2. L'enregistrement ─────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.lead_save_audits(p_audits jsonb)
RETURNS integer
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  saved integer;
BEGIN
  INSERT INTO lead_audits AS a (lead_id, domain, token, unsubscribe_token, report, gaps, audited_at)
  SELECT r.lead_id, r.domain, r.token, r.unsubscribe_token, r.report, r.gaps, now()
    FROM jsonb_to_recordset(p_audits) AS r(lead_id uuid, domain text, token text, unsubscribe_token text, report jsonb, gaps smallint)
  ON CONFLICT (lead_id) DO UPDATE
     -- Les jetons restent : un e-mail deja envoye pointe vers eux.
     SET domain     = excluded.domain,
         report     = excluded.report,
         gaps       = excluded.gaps,
         audited_at = excluded.audited_at;
  GET DIAGNOSTICS saved = ROW_COUNT;
  RETURN saved;
END
$$;

-- ─── 3. Les audits à faire, et à refaire ─────────────────────────────────────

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
     AND (a.lead_id IS NULL
          OR a.domain <> l.domain
          OR a.gaps IS NULL
          OR (a.report->'place' = 'null'::jsonb AND EXISTS (
                SELECT 1 FROM lead_standings AS s
                 WHERE s.lead_id = l.id AND s.domain = l.domain AND s.outcome IN ('ranked', 'unranked', 'absent', 'unsure')))
          OR (a.report->'test' = 'null'::jsonb
              AND (a.audited_at AT TIME ZONE 'Europe/Paris')::date <= p_today - 3
              AND NOT EXISTS (
                SELECT 1 FROM lead_messages AS m
                 WHERE m.lead_id = l.id AND m.status IN ('validated', 'sending', 'sent'))))
   ORDER BY l.score DESC, l.contact_from, l.id
   -- L'API rend 1 000 lignes au plus : au-dela, elle couperait sans le dire.
   LIMIT least(greatest(p_limit, 0), 1000);
$$;

-- ─── 4. La préparation de la nuit ────────────────────────────────────────────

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
  -- retour (R7 : une reponse arrete la sequence), aucun ecart prouve (A5).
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
                 WHERE f.lead_id = m.lead_id AND f.step = 1 AND f.outcome IS NOT NULL))
          OR EXISTS (SELECT 1 FROM lead_audits AS a WHERE a.lead_id = m.lead_id AND a.gaps = 0));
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
                   AND (a.gaps IS NULL OR a.audited_at > m.validated_at)));
  GET DIAGNOSTICS n_reset = ROW_COUNT;

  -- Le premier e-mail : une adresse, un ecart prouve sur le site retenu, la
  -- fenetre ouverte. Celui qui avait expire sans motif, faute d'ecart, revient.
  INSERT INTO lead_messages AS m (lead_id, step)
  SELECT l.id, 1
    FROM leads AS l
    JOIN lead_audits AS a ON a.lead_id = l.id AND a.domain = l.domain AND a.gaps > 0
   WHERE l.email IS NOT NULL
     AND l.opposed_at IS NULL
     AND l.contact_from <= p_today
     AND l.contact_until >= p_today
  ON CONFLICT (lead_id, step) DO UPDATE
     SET status = 'ready', domain = NULL, subject = NULL, html = NULL, body_text = NULL,
         headers = NULL, validated_at = NULL
   WHERE m.status = 'expired' AND m.error IS NULL;
  GET DIAGNOSTICS n_first = ROW_COUNT;

  -- La relance : a J+6 du premier envoi, sans retour, et pas plus de deux
  -- semaines apres (une relance tardive n'en est plus une).
  INSERT INTO lead_messages (lead_id, step)
  SELECT f.lead_id, 2
    FROM lead_messages AS f
    JOIN leads AS l ON l.id = f.lead_id
    JOIN lead_audits AS a ON a.lead_id = l.id AND a.domain = l.domain AND a.gaps > 0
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

-- ─── 5. Les e-mails validés avec l'ancien texte ──────────────────────────────

UPDATE public.lead_messages AS m
   SET status = 'ready', domain = NULL, subject = NULL, html = NULL, body_text = NULL,
       headers = NULL, validated_at = NULL
  FROM public.lead_audits AS a
 WHERE a.lead_id = m.lead_id
   AND m.status = 'validated'
   AND a.gaps IS NULL;
