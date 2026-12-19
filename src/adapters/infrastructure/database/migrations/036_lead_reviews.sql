-- ─────────────────────────────────────────────────────────────────────────────
-- 036 — Prospection : revoir a J+30 et J+60 les entreprises sans site (P3c)
-- docs/cadrage-leads.md QUAL-5, R6, § 4.4
-- ─────────────────────────────────────────────────────────────────────────────
--
-- A J+1, une entreprise n'a presque jamais de site (recette de P3 : 0,5 % des
-- entreprises avec une adresse). Un mois apres, puis deux, celles qui n'en ont
-- toujours pas sont revues, dans le passage de 11 h : les domaines que leur nom
-- suggere sont de nouveau cherches dans le DNS, leurs sites vides relus la nuit
-- suivante, et l'entreprise requalifiee.
--
-- 1. `lead_companies.reviewed_on` : le jour de sa derniere revue. NULL = jamais
--    revue. Il sert aussi la fenetre de contact (R6) : un site que la revue
--    trouve est apparu depuis le regard precedent, sa fenetre part de la revue.
--
-- 2. Trois fonctions, appelees par la cle de service seulement :
--    - `lead_reviews_due` : les entreprises a revoir ce jour, par SIREN. La
--      regle vit ici, et seulement ici : sans site (aucun domaine retenu, ou un
--      site aucun, parking, en construction), qualifiee, et
--        - premiere revue : 30 jours apres la creation, et au moins 14 jours
--          apres la recherche des domaines (une entreprise immatriculee tard
--          dans Sirene n'est pas revue le lendemain de sa recherche) ;
--        - seconde revue : 60 jours apres la creation, au moins 14 jours apres
--          la premiere ; une premiere revue faite a J+60 ou apres en tient lieu.
--    - `lead_review_companies` : rend a la lecture de la nuit les sites d'un lot
--      qui ne montraient aucun site, date la revue et remet les entreprises a
--      qualifier (la qualification attend ces lectures, comme en P3b).
--    - `lead_domains_save_candidates` : les domaines candidats d'un lot. Un
--      domaine qui appartient deja a une entreprise le RESTE : un homonyme
--      trouve plus tard ne le prend plus (avant 036, le dernier ecrivait son
--      SIREN par-dessus, meme sur un domaine prouve, et la lecture du site,
--      faite pour le premier, ne disait plus rien du second). Seule une preuve
--      reprend un domaine (`lead_save_prospects`, 035).
--
-- Droits : EXECUTE retire a PUBLIC, `anon` et `authenticated` (dev-securite).
--
-- Idempotente : IF NOT EXISTS, CREATE OR REPLACE ; REVOKE se rejoue sans effet.
-- Rien ne lit cette colonne ni ces fonctions avant le merge : elle s'applique
-- a toute heure.

-- ─── 1. La derniere revue ────────────────────────────────────────────────────

ALTER TABLE public.lead_companies ADD COLUMN IF NOT EXISTS reviewed_on date;

-- Les entreprises qui peuvent encore etre revues : jamais revues, ou revues
-- avant J+60. Les autres, la grande majorite avec le temps, sortent de l'index.
CREATE INDEX IF NOT EXISTS idx_lead_companies_to_review
  ON public.lead_companies (siren) WHERE reviewed_on IS NULL OR reviewed_on < created_on + 60;

-- ─── 2. Les entreprises a revoir ─────────────────────────────────────────────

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
   WHERE (c.reviewed_on IS NULL OR c.reviewed_on < c.created_on + 60)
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

-- ─── 3. La revue d'un lot ────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.lead_review_companies(p_sirens text[], p_today date)
RETURNS integer
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  reopened integer;
BEGIN
  -- Un site qui ne montrait rien a pu ouvrir depuis : la nuit le relit.
  UPDATE lead_domains
     SET read_at = NULL
   WHERE siren = ANY (p_sirens)
     AND dns = 'web'
     AND read_at IS NOT NULL
     AND site_class IN ('aucun', 'parking', 'construction');
  GET DIAGNOSTICS reopened = ROW_COUNT;

  UPDATE lead_companies
     SET reviewed_on = p_today,
         qualified_at = NULL
   WHERE siren = ANY (p_sirens);

  RETURN reopened;
END
$$;

-- ─── 4. Les domaines candidats ───────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.lead_domains_save_candidates(p_domains jsonb)
RETURNS integer
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  saved integer;
BEGIN
  INSERT INTO lead_domains AS d (domain, siren, dns, dns_checked_at)
  SELECT DISTINCT ON (c.domain) c.domain, c.siren, c.dns, now()
    FROM jsonb_to_recordset(p_domains) AS c(domain text, siren text, dns text)
   ORDER BY c.domain
  ON CONFLICT (domain) DO UPDATE
     -- Le resultat DNS est un fait du jour ; le proprietaire, lui, ne change pas.
     SET siren          = coalesce(d.siren, excluded.siren),
         dns            = excluded.dns,
         dns_checked_at = excluded.dns_checked_at;
  GET DIAGNOSTICS saved = ROW_COUNT;
  RETURN saved;
END
$$;

REVOKE ALL ON FUNCTION public.lead_reviews_due(date, text, integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.lead_reviews_due(date, text, integer) FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.lead_reviews_due(date, text, integer) TO service_role;

REVOKE ALL ON FUNCTION public.lead_review_companies(text[], date) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.lead_review_companies(text[], date) FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.lead_review_companies(text[], date) TO service_role;

REVOKE ALL ON FUNCTION public.lead_domains_save_candidates(jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.lead_domains_save_candidates(jsonb) FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.lead_domains_save_candidates(jsonb) TO service_role;
