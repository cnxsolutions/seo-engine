-- ─────────────────────────────────────────────────────────────────────────────
-- 052 — Prospection : le nouvel audit, face au premier concurrent (P9b)
-- docs/cadrage-leads.md § P9
-- ─────────────────────────────────────────────────────────────────────────────
--
-- L'audit dit maintenant où est le prospect sur Google Maps, qui est premier, ce
-- que celui-ci a de plus, et ce que donne le test de Google sur un téléphone.
--
-- 1. `app_settings` accepte le groupe « pagespeed » : la clé de ce test.
-- 2. `lead_audits` accepte un rapport de version 2. Un rapport de version 1 reste
--    lisible : le lien d'un e-mail déjà parti s'ouvre toujours.
-- 3. `lead_standings.leaders` : les trois premiers que voit un client. Vide sur une
--    place lue avant.
-- 4. `lead_audits_due` : refait aussi un audit d'avant, un audit dont la place a été
--    lue depuis, et, trois jours plus tard, un audit sans test de vitesse. Ce
--    dernier cas ne touche pas un prospect dont l'e-mail est déjà validé : un
--    audit refait le renverrait « À valider » (045).
--
-- Toujours aucun audit pour un cabinet déjà installé (051) : P9c lèvera cette ligne,
-- avec le nouvel e-mail.
--
-- La fonction garde ses colonnes (037, 045, 051), et CREATE OR REPLACE garde ses droits.
--
-- Idempotente. S'applique AVANT le merge, hors du passage de 1 h 30. Si une nuit passe
-- entre les deux, l'ancien code refait ses audits d'avant : sans danger.

-- ─── 1. La clé ───────────────────────────────────────────────────────────────

ALTER TABLE public.app_settings DROP CONSTRAINT IF EXISTS app_settings_group_id_check;
ALTER TABLE public.app_settings ADD CONSTRAINT app_settings_group_id_check
  CHECK (group_id IN ('email', 'openai', 'anthropic', 'serpapi', 'google_oauth', 'google_indexing', 'prospection', 'pagespeed', 'prospection_email'));

-- ─── 2. Les rapports ─────────────────────────────────────────────────────────

ALTER TABLE public.lead_audits DROP CONSTRAINT IF EXISTS lead_audits_report_check;
ALTER TABLE public.lead_audits ADD CONSTRAINT lead_audits_report_check
  CHECK (jsonb_typeof(report) = 'object' AND report->>'version' IN ('1', '2'));

-- ─── 3. Les trois premiers ───────────────────────────────────────────────────

ALTER TABLE public.lead_standings ADD COLUMN IF NOT EXISTS leaders jsonb;
ALTER TABLE public.lead_standings DROP CONSTRAINT IF EXISTS lead_standings_leaders_check;
ALTER TABLE public.lead_standings ADD CONSTRAINT lead_standings_leaders_check CHECK (jsonb_typeof(leaders) = 'array');

-- ─── 4. Les audits à faire, et à refaire ─────────────────────────────────────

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
     -- Leve par P9c, avec le nouvel e-mail.
     AND c.source <> 'sirene_stock'
     AND (a.lead_id IS NULL
          OR a.domain <> l.domain
          OR a.report->>'version' = '1'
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
