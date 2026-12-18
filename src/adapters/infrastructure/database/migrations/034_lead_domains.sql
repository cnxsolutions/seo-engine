-- ─────────────────────────────────────────────────────────────────────────────
-- 034 — Prospection : les domaines, ceux de l'AFNIC et ceux des entreprises (P2)
-- docs/cadrage-leads.md SRC-4, SRC-5, § 4.4
-- ─────────────────────────────────────────────────────────────────────────────
--
-- Chaque jour, apres la collecte Sirene, deux sources de domaines :
--   - la liste AFNIC des .fr enregistres la veille (SRC-4) ;
--   - les domaines qu'une entreprise gardee a pu enregistrer, tires de son nom
--     et de sa ville, verifies dans le DNS (SRC-5).
-- P3 lira ces sites. Rien ici n'ouvre de connexion vers un domaine.
--
-- 1. `lead_domains` : une ligne par domaine, avec ce que le DNS en dit.
--    `registered_on` : la liste AFNIC ou il est apparu. `siren` : l'entreprise
--    dont le nom l'a fait essayer. Les deux peuvent etre remplis : une entreprise
--    qui vient d'enregistrer son nom. Un candidat introuvable (NXDOMAIN) n'est
--    pas garde. Un domaine AFNIC qu'aucune entreprise n'a reclame est efface
--    apres 60 jours (collecte minimale, docs/leads-rgpd.md) ; une entreprise
--    effacee emporte ses domaines (ON DELETE CASCADE).
--
-- 2. `lead_collections` recoit une source : la journee lue dans Sirene, et la
--    meme journee lue chez l'AFNIC, chacune avec ses chiffres. L'unicite passe
--    du jour seul au couple (source, jour).
--
-- 3. `lead_companies.domains_checked_at` : quand ses domaines ont ete cherches.
--    NULL = a chercher au prochain passage.
--
-- Droits : RLS active sans politique, puis aucun droit pour `anon` et
-- `authenticated`, TRUNCATE compris (dev-securite).
--
-- Idempotente : IF NOT EXISTS, contraintes supprimees puis recreees, trigger
-- recree ; REVOKE se rejoue sans effet.
--
-- A appliquer hors du passage de 11 h : entre cette migration et le merge, la
-- collecte de P1 ne trouverait plus l'unicite sur le jour seul. Elle echouerait
-- sans dommage (rien d'ecrit) et rattraperait la journee le lendemain.

-- ─── 1. Les domaines ─────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS public.lead_domains (
  id              uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  -- Minuscules, ASCII (punycode pour un nom accentue), sans point final.
  domain          text        NOT NULL UNIQUE
                              CHECK (length(domain) <= 253 AND domain ~ '^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+([a-z]{2,63}|xn--[a-z0-9-]{1,59})$'),
  registered_on   date,
  siren           text        REFERENCES public.lead_companies (siren) ON DELETE CASCADE
                              CHECK (siren ~ '^[0-9]{9}$'),
  dns             text        NOT NULL CHECK (dns IN ('web', 'mail', 'empty', 'absent', 'unknown')),
  dns_checked_at  timestamptz NOT NULL DEFAULT now(),
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  -- Chaque domaine vient d'une source au moins.
  CONSTRAINT lead_domains_has_source CHECK (registered_on IS NOT NULL OR siren IS NOT NULL)
);

CREATE INDEX IF NOT EXISTS idx_lead_domains_siren ON public.lead_domains (siren) WHERE siren IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_lead_domains_registered_on ON public.lead_domains (registered_on) WHERE registered_on IS NOT NULL;

DROP TRIGGER IF EXISTS trigger_lead_domains_updated_at ON public.lead_domains;
CREATE TRIGGER trigger_lead_domains_updated_at BEFORE UPDATE ON public.lead_domains
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();

ALTER TABLE public.lead_domains ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.lead_domains FROM anon, authenticated;

-- ─── 2. La source d'une collecte ─────────────────────────────────────────────

ALTER TABLE public.lead_collections ADD COLUMN IF NOT EXISTS source text NOT NULL DEFAULT 'sirene';
ALTER TABLE public.lead_collections DROP CONSTRAINT IF EXISTS lead_collections_source_check;
ALTER TABLE public.lead_collections ADD CONSTRAINT lead_collections_source_check CHECK (source IN ('sirene', 'afnic'));
ALTER TABLE public.lead_collections DROP CONSTRAINT IF EXISTS lead_collections_day_key;
ALTER TABLE public.lead_collections DROP CONSTRAINT IF EXISTS lead_collections_source_day_key;
ALTER TABLE public.lead_collections ADD CONSTRAINT lead_collections_source_day_key UNIQUE (source, day);

-- ─── 3. Les entreprises dont on a cherche les domaines ───────────────────────

ALTER TABLE public.lead_companies ADD COLUMN IF NOT EXISTS domains_checked_at timestamptz;
CREATE INDEX IF NOT EXISTS idx_lead_companies_domains_unchecked ON public.lead_companies (created_at) WHERE domains_checked_at IS NULL;
