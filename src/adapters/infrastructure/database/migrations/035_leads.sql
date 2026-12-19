-- ─────────────────────────────────────────────────────────────────────────────
-- 035 — Prospection : les sites lus, et un prospect par entreprise (P3)
-- docs/cadrage-leads.md QUAL-1 a QUAL-4, R1, R4, R5, R6, § 4.4
-- ─────────────────────────────────────────────────────────────────────────────
--
-- Chaque nuit, la tache de qualification lit les sites des domaines trouves en
-- P2, a travers la garde reseau (R12), puis tire de ce qu'elle a lu un prospect
-- par entreprise.
--
-- 1. `lead_domains` recoit ce que la lecture du site a trouve : sa classe
--    (aucun, parking, construction, faible, correct ; NULL si robots.txt ou une
--    verification anti-robot le cache), l'URL qui a repondu, les SIREN que le
--    site declare, au plus une adresse e-mail publiee sur son propre domaine et
--    la page ou elle a ete lue (R4), et si le nom et la ville de l'entreprise
--    essayee y figurent. `read_at` NULL = a lire.
--
-- 2. `leads` : une ligne par entreprise. Le domaine retenu (NULL : aucun site a
--    elle), le niveau de rapprochement (`siren` = preuve, `indice` = a confirmer
--    par l'operateur, R5), la classe du site, l'adresse et sa page, le score
--    (besoin x activite, 0 a 100) et la fenetre de contact de R6.
--
-- 3. `lead_companies.qualified_at` : quand son prospect a ete calcule. NULL = a
--    (re)calculer : une entreprise n'a pas encore de prospect, ou un site lu
--    depuis declare son SIREN.
--
-- 4. Deux fonctions, appelees par la cle de service seulement :
--    - `lead_domains_save_readings` : les lectures d'un lot en UNE ecriture, et
--      les entreprises dont un site vient de declarer le SIREN remises a
--      qualifier ;
--    - `lead_save_prospects` : les prospects d'un lot, en une transaction avec
--      leur effet sur les domaines — un domaine prouve par le SIREN d'une
--      entreprise devient le sien (il echappe ainsi a la purge des domaines
--      AFNIC), et l'entreprise qui l'avait seulement essaye est revue.
--
-- Droits : RLS active sans politique, aucun droit pour `anon` et
-- `authenticated` (TRUNCATE compris), EXECUTE retire a PUBLIC (dev-securite).
--
-- Idempotente : IF NOT EXISTS, contraintes supprimees puis recreees, CREATE OR
-- REPLACE ; REVOKE se rejoue sans effet. Rien ne lit ces colonnes avant le
-- merge : elle s'applique a toute heure.

-- ─── 1. Ce que la lecture d'un site a trouve ─────────────────────────────────

ALTER TABLE public.lead_domains ADD COLUMN IF NOT EXISTS read_at      timestamptz;
ALTER TABLE public.lead_domains ADD COLUMN IF NOT EXISTS site_class   text;
ALTER TABLE public.lead_domains ADD COLUMN IF NOT EXISTS site_url     text;
ALTER TABLE public.lead_domains ADD COLUMN IF NOT EXISTS sirens_found text[] NOT NULL DEFAULT '{}';
ALTER TABLE public.lead_domains ADD COLUMN IF NOT EXISTS email        text;
ALTER TABLE public.lead_domains ADD COLUMN IF NOT EXISTS email_page   text;
ALTER TABLE public.lead_domains ADD COLUMN IF NOT EXISTS name_seen    boolean;

ALTER TABLE public.lead_domains DROP CONSTRAINT IF EXISTS lead_domains_site_class_check;
ALTER TABLE public.lead_domains ADD CONSTRAINT lead_domains_site_class_check
  CHECK (site_class IS NULL OR site_class IN ('aucun', 'parking', 'construction', 'faible', 'correct'));

ALTER TABLE public.lead_domains DROP CONSTRAINT IF EXISTS lead_domains_site_url_check;
ALTER TABLE public.lead_domains ADD CONSTRAINT lead_domains_site_url_check
  CHECK (site_url IS NULL OR (site_url ~ '^https?://' AND length(site_url) <= 2048));

ALTER TABLE public.lead_domains DROP CONSTRAINT IF EXISTS lead_domains_sirens_found_check;
ALTER TABLE public.lead_domains ADD CONSTRAINT lead_domains_sirens_found_check
  CHECK (cardinality(sirens_found) <= 20 AND array_to_string(sirens_found, ',') ~ '^([0-9]{9}(,[0-9]{9})*)?$');

-- R4 : une adresse vient toujours avec la page ou elle a ete lue.
ALTER TABLE public.lead_domains DROP CONSTRAINT IF EXISTS lead_domains_email_check;
ALTER TABLE public.lead_domains ADD CONSTRAINT lead_domains_email_check
  CHECK ((email IS NULL) = (email_page IS NULL)
     AND (email IS NULL OR (email ~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' AND length(email) <= 254))
     AND (email_page IS NULL OR (email_page ~ '^https?://' AND length(email_page) <= 2048)));

-- Les domaines a lire : ceux qui ont une adresse web, pas encore lus.
CREATE INDEX IF NOT EXISTS idx_lead_domains_unread
  ON public.lead_domains (created_at) WHERE read_at IS NULL AND dns = 'web';
-- Les sites qui declarent le SIREN d'une entreprise : `sirens_found && …`.
CREATE INDEX IF NOT EXISTS idx_lead_domains_sirens_found
  ON public.lead_domains USING gin (sirens_found) WHERE sirens_found <> '{}';

-- ─── 2. Les prospects ────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS public.leads (
  id            uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  siren         text        NOT NULL UNIQUE REFERENCES public.lead_companies(siren) ON DELETE CASCADE,
  -- Un domaine retenu est toujours celui de l'entreprise dans lead_domains
  -- (rattache par lead_save_prospects) : la purge des domaines AFNIC orphelins
  -- ne peut pas l'atteindre.
  domain        text        REFERENCES public.lead_domains(domain),
  match         text        CHECK (match IN ('siren', 'indice')),
  site_class    text        CHECK (site_class IN ('aucun', 'parking', 'construction', 'faible', 'correct')),
  email         text,
  email_page    text,
  score         smallint    NOT NULL CHECK (score BETWEEN 0 AND 100),
  contact_from  date        NOT NULL,
  contact_until date        NOT NULL,
  qualified_at  timestamptz NOT NULL DEFAULT now(),
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT leads_domain_match CHECK ((domain IS NULL) = (match IS NULL)),
  -- R4 : une adresse vient d'un site retenu, avec sa page.
  CONSTRAINT leads_email CHECK (
    (email IS NULL) = (email_page IS NULL)
    AND (email IS NULL OR (domain IS NOT NULL AND email ~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' AND length(email) <= 254))
    AND (email_page IS NULL OR (email_page ~ '^https?://' AND length(email_page) <= 2048))
  ),
  CONSTRAINT leads_contact_window CHECK (contact_until >= contact_from)
);

CREATE INDEX IF NOT EXISTS idx_leads_domain ON public.leads (domain) WHERE domain IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_leads_queue ON public.leads (contact_from, contact_until, score DESC) WHERE email IS NOT NULL;

DROP TRIGGER IF EXISTS trigger_leads_updated_at ON public.leads;
CREATE TRIGGER trigger_leads_updated_at BEFORE UPDATE ON public.leads
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();

ALTER TABLE public.leads ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.leads FROM anon, authenticated;

-- ─── 3. Les entreprises a qualifier ──────────────────────────────────────────

ALTER TABLE public.lead_companies ADD COLUMN IF NOT EXISTS qualified_at timestamptz;

CREATE INDEX IF NOT EXISTS idx_lead_companies_to_qualify
  ON public.lead_companies (siren) WHERE qualified_at IS NULL AND domains_checked_at IS NOT NULL;

-- ─── 4. Les ecritures d'un lot ───────────────────────────────────────────────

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
        email text, email_page text, name_seen boolean)
  )
  UPDATE lead_domains AS d
     SET read_at      = now(),
         site_class   = readings.site_class,
         site_url     = readings.site_url,
         sirens_found = coalesce(readings.sirens_found, '{}'),
         email        = readings.email,
         email_page   = readings.email_page,
         name_seen    = readings.name_seen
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

-- p_settled : les entreprises du lot reglees SANS prospect (deja clientes, ou
-- opposees depuis leur entree) : leur prospect, s'il en existait un, disparait.
CREATE OR REPLACE FUNCTION public.lead_save_prospects(p_prospects jsonb, p_settled text[])
RETURNS integer
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  saved integer;
  batch text[];
  reopened text[];
BEGIN
  SELECT coalesce(array_agg(p.siren), '{}') || coalesce(p_settled, '{}') INTO batch
    FROM jsonb_to_recordset(p_prospects) AS p(siren text);

  -- 1. Un domaine prouve par le SIREN d'une entreprise devient le sien, s'il
  --    n'etait a personne ou seulement essaye pour une autre (P2, par son nom).
  --    Un site qui declare deux SIREN reste au premier qui l'a prouve : le
  --    reprendre a chaque passage ferait revoir l'autre sans fin. L'entreprise
  --    qui perd un domaine est revue, sauf si elle est dans ce lot : son
  --    prospect vient d'etre calcule en le sachant.
  WITH proven AS (
    SELECT p.siren, p.domain
      FROM jsonb_to_recordset(p_prospects) AS p(siren text, domain text, match text)
     WHERE p.match = 'siren' AND p.domain IS NOT NULL
  ),
  taken AS (
    SELECT d.domain, d.siren AS previous_siren, proven.siren
      FROM lead_domains AS d JOIN proven ON proven.domain = d.domain
     WHERE d.siren IS NULL OR (d.siren <> proven.siren AND NOT (d.siren = ANY (d.sirens_found)))
  ),
  claimed AS (
    UPDATE lead_domains AS d
       SET siren = taken.siren
      FROM taken
     WHERE d.domain = taken.domain
    RETURNING d.domain
  )
  SELECT coalesce(array_agg(previous_siren) FILTER (WHERE previous_siren IS NOT NULL), '{}') INTO reopened FROM taken;

  -- 2. Les prospects.
  INSERT INTO leads (siren, domain, match, site_class, email, email_page, score, contact_from, contact_until, qualified_at)
  SELECT p.siren, p.domain, p.match, p.site_class, p.email, p.email_page, p.score, p.contact_from, p.contact_until, now()
    FROM jsonb_to_recordset(p_prospects) AS p(
      siren text, domain text, match text, site_class text, email text, email_page text,
      score smallint, contact_from date, contact_until date)
  ON CONFLICT (siren) DO UPDATE
     SET domain        = excluded.domain,
         match         = excluded.match,
         site_class    = excluded.site_class,
         email         = excluded.email,
         email_page    = excluded.email_page,
         score         = excluded.score,
         contact_from  = excluded.contact_from,
         contact_until = excluded.contact_until,
         qualified_at  = excluded.qualified_at;
  GET DIAGNOSTICS saved = ROW_COUNT;

  DELETE FROM leads WHERE siren = ANY (coalesce(p_settled, '{}'));

  -- 3. Les entreprises du lot sont qualifiees ; celles qui ont perdu un domaine, revues.
  UPDATE lead_companies SET qualified_at = now() WHERE siren = ANY (batch);
  UPDATE lead_companies SET qualified_at = NULL WHERE siren = ANY (reopened) AND NOT (siren = ANY (batch));

  RETURN saved;
END
$$;

REVOKE ALL ON FUNCTION public.lead_domains_save_readings(jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.lead_domains_save_readings(jsonb) FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.lead_domains_save_readings(jsonb) TO service_role;

REVOKE ALL ON FUNCTION public.lead_save_prospects(jsonb, text[]) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.lead_save_prospects(jsonb, text[]) FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.lead_save_prospects(jsonb, text[]) TO service_role;
