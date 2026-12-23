-- ─────────────────────────────────────────────────────────────────────────────
-- 046 — Prospection : l'adresse du siege, pour ne plus ecrire a un homonyme
-- docs/cadrage-leads.md QUAL-1, R5, § 4.4 (P8b)
-- ─────────────────────────────────────────────────────────────────────────────
--
-- Sans SIREN sur le site, le nom et la ville suffisaient a rapprocher un site
-- d'une entreprise. Une entreprise neuve porte souvent le nom d'une marque ou
-- d'une societe plus ancienne : l'e-mail partait alors chez elle. Il faut
-- desormais que le site montre aussi l'adresse du siege.
--
-- 1. `lead_domains.address_seen` : l'adresse du siege figure sur le site. NULL :
--    pas cherchee (lecture d'avant 046, ou domaine essaye pour personne).
-- 2. `lead_domains_save_readings` l'enregistre. Meme signature qu'en 035 :
--    CREATE OR REPLACE garde les droits (EXECUTE a la seule cle de service).
-- 3. Les sites rapproches par le nom seul sont rendus a la lecture de la nuit,
--    et leurs entreprises a la qualification — sauf une desinscrite : elle ne
--    recevra plus rien, et la requalifier effacerait la trace de ses e-mails.
-- 4. D'ici la, leurs prospects perdent leur adresse : leur e-mail ne peut plus
--    etre valide ni envoye. La nuit la rend a ceux que l'adresse confirme et
--    expire les autres e-mails. Rien n'est efface ; un e-mail deja parti garde
--    son lien, son audit et sa desinscription, et n'aura pas de relance.
--
-- S'applique AVANT le merge, le meme jour : le code d'avant relirait ces sites
-- avec l'ancienne regle. Si une nuit passe entre les deux, la rejouer.
--
-- Idempotente : IF NOT EXISTS, CREATE OR REPLACE ; une fois les sites relus,
-- `address_seen` n'est plus NULL et les deux mises a jour ne trouvent plus rien.

-- ─── 1. L'adresse vue ────────────────────────────────────────────────────────

ALTER TABLE public.lead_domains ADD COLUMN IF NOT EXISTS address_seen boolean;

-- ─── 2. Les lectures d'un lot ────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.lead_domains_save_readings(p_readings jsonb)
RETURNS integer
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  saved integer;
BEGIN
  WITH readings AS (
    SELECT *
      FROM jsonb_to_recordset(p_readings) AS r(
        domain text, site_class text, site_url text, sirens_found text[],
        email text, email_page text, name_seen boolean, address_seen boolean)
  )
  UPDATE lead_domains AS d
     SET read_at      = now(),
         site_class   = readings.site_class,
         site_url     = readings.site_url,
         sirens_found = coalesce(readings.sirens_found, '{}'),
         email        = readings.email,
         email_page   = readings.email_page,
         name_seen    = readings.name_seen,
         address_seen = readings.address_seen
    FROM readings
   WHERE d.domain = readings.domain;
  GET DIAGNOSTICS saved = ROW_COUNT;

  -- Une entreprise deja qualifiee dont un site vient de declarer le SIREN est revue.
  UPDATE lead_companies
     SET qualified_at = NULL
   WHERE qualified_at IS NOT NULL
     AND siren IN (SELECT unnest(r.sirens_found) FROM jsonb_to_recordset(p_readings) AS r(sirens_found text[]));

  RETURN saved;
END
$$;

-- ─── 3. Les sites rapproches par le nom seul, a relire ───────────────────────

UPDATE public.lead_companies AS c
   SET qualified_at = NULL
 WHERE c.qualified_at IS NOT NULL
   AND EXISTS (
         SELECT 1 FROM public.lead_domains AS d
          WHERE d.siren = c.siren AND d.dns = 'web'
            AND d.name_seen AND d.address_seen IS NULL AND d.sirens_found = '{}')
   AND NOT EXISTS (SELECT 1 FROM public.leads AS l WHERE l.siren = c.siren AND l.opposed_at IS NOT NULL);

UPDATE public.lead_domains
   SET read_at = NULL
 WHERE read_at IS NOT NULL AND siren IS NOT NULL AND dns = 'web'
   AND name_seen AND address_seen IS NULL AND sirens_found = '{}';

-- ─── 4. Leurs prospects, sans adresse d'ici la ───────────────────────────────

-- Un .fr depose a moins d'un mois de la creation reste un indice (R5).
UPDATE public.leads AS l
   SET email = NULL, email_page = NULL
  FROM public.lead_domains AS d, public.lead_companies AS c
 WHERE d.domain = l.domain
   AND c.siren = l.siren
   AND l.match = 'indice'
   AND l.email IS NOT NULL
   AND d.address_seen IS NOT TRUE
   AND (d.registered_on IS NULL OR abs(d.registered_on - c.created_on) > 30);
