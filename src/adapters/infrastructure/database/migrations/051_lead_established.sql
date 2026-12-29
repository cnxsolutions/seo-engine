-- ─────────────────────────────────────────────────────────────────────────────
-- 051 — Prospection : les cabinets comptables deja installes (P9e)
-- docs/cadrage-leads.md § P9
-- ─────────────────────────────────────────────────────────────────────────────
--
-- Jusqu'ici, seules les entreprises qui se creent entraient. Les cabinets
-- comptables deja en activite entrent aussi, un departement par jour, depuis la
-- liste tapee dans Parametres > Prospection (decision de CNX du 29/12/2026).
--
-- 1. `lead_companies.source` accepte `sirene_stock` : lue en activite, pas a sa
--    creation. C'est ce qui lui donne une autre fenetre de contact.
-- 2. `lead_collections` recoit cette source, et le departement lu.
-- 3. `lead_reviews_due` : pas de revue a J+30 et J+60 pour elles. La revue
--    attend le premier site d'une entreprise nouvelle.
-- 4. `lead_audits_due` : pas d'audit pour elles, donc pas d'e-mail
--    (`lead_prepare_messages` n'en prepare que sur un audit). CNX a refuse
--    l'audit et l'e-mail d'aujourd'hui : P9b et P9c leveront cette ligne, avec
--    les nouveaux. En attendant, leur place sur Google Maps est deja lue (050).
--
-- Les fonctions gardent leurs colonnes (036, 045) ; droits inchanges :
-- CREATE OR REPLACE garde ceux de la fonction remplacee.
--
-- Idempotente. S'applique AVANT le merge, hors du passage de 11 h.

-- ─── 1. Les entreprises ──────────────────────────────────────────────────────

ALTER TABLE public.lead_companies DROP CONSTRAINT IF EXISTS lead_companies_source_check;
ALTER TABLE public.lead_companies ADD CONSTRAINT lead_companies_source_check CHECK (source IN ('sirene', 'sirene_stock'));

-- ─── 2. Les collectes ────────────────────────────────────────────────────────

ALTER TABLE public.lead_collections ADD COLUMN IF NOT EXISTS department text;
ALTER TABLE public.lead_collections DROP CONSTRAINT IF EXISTS lead_collections_source_check;
ALTER TABLE public.lead_collections ADD CONSTRAINT lead_collections_source_check CHECK (source IN ('sirene', 'afnic', 'sirene_stock'));
ALTER TABLE public.lead_collections DROP CONSTRAINT IF EXISTS lead_collections_department_check;
ALTER TABLE public.lead_collections ADD CONSTRAINT lead_collections_department_check
  CHECK ((source = 'sirene_stock') = (department IS NOT NULL) AND department ~ '^[0-9][0-9AB][0-9]?$');

-- ─── 3. La revue ─────────────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.lead_reviews_due(p_today date, p_after text, p_limit integer)
RETURNS TABLE (siren text, name text, city text)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
  SELECT c.siren, c.name, c.city
    FROM lead_companies AS c
    JOIN leads AS l ON l.siren = c.siren
   WHERE c.source = 'sirene'
     AND (c.reviewed_on IS NULL OR c.reviewed_on < c.created_on + 60)
     AND c.qualified_at IS NOT NULL
     -- Sans site : meme liste que NO_SITE_CLASSES (src/core/domain/leads/site.ts).
     AND (l.domain IS NULL OR l.site_class IN ('aucun', 'parking', 'construction'))
     AND (
           (c.reviewed_on IS NULL
              AND c.created_on <= p_today - 30
              AND (c.domains_checked_at AT TIME ZONE 'Europe/Paris')::date <= p_today - 14)
        OR (c.reviewed_on IS NOT NULL
              AND c.created_on <= p_today - 60
              AND c.reviewed_on <= p_today - 14)
         )
     AND (p_after IS NULL OR c.siren > p_after)
   ORDER BY c.siren
   -- L'API rend 1 000 lignes au plus : au-dela, elle couperait sans le dire.
   LIMIT least(greatest(p_limit, 0), 1000);
$$;

-- ─── 4. Les audits ───────────────────────────────────────────────────────────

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
     -- Leve par P9b et P9c, avec le nouvel audit et le nouvel e-mail.
     AND c.source <> 'sirene_stock'
     AND (a.lead_id IS NULL OR a.domain <> l.domain OR NOT (a.report ? 'seen'))
   ORDER BY l.score DESC, l.contact_from, l.id
   -- L'API rend 1 000 lignes au plus : au-dela, elle couperait sans le dire.
   LIMIT least(greatest(p_limit, 0), 1000);
$$;
