-- ─────────────────────────────────────────────────────────────────────────────
-- 033 — Prospection : les entreprises creees, et la collecte de chaque jour (P1)
-- docs/cadrage-leads.md SRC-1, SRC-2, § 4.4
-- ─────────────────────────────────────────────────────────────────────────────
--
-- Chaque nuit, la collecte lit dans Sirene les entreprises creees la veille et
-- garde celles que les regles d'entree acceptent (src/core/domain/leads/
-- intake.ts). Trois changements :
--
-- 1. `app_settings` accepte le groupe « prospection » : la cle Sirene et
--    l'interrupteur, saisis dans Parametres.
--
-- 2. `lead_companies` : une ligne par entreprise GARDEE, rien de plus. Une
--    entreprise ecartee (diffusion partielle, entrepreneur individuel, SCI,
--    holding, secteur public…) ne laisse aucune trace ici : elle ne compte que
--    dans les chiffres du jour. Aucune donnee de dirigeant (collecte minimale).
--    `created_at` dit quand la collecte l'a vue pour la premiere fois ; une
--    relecture met a jour la fiche sans y toucher.
--
-- 3. `lead_collections` : une ligne par jour collecte, avec ses chiffres —
--    lues, gardees, ecartees par motif. L'unicite du jour empeche de collecter
--    deux fois le meme ; un jour en echec se reprend au passage suivant.
--
-- Droits : RLS active sans politique, donc seule la cle de service lit et ecrit.
-- Puis aucun droit pour `anon` et `authenticated`, TRUNCATE compris : la RLS ne
-- protege pas de TRUNCATE (dev-securite).
--
-- Idempotente : IF NOT EXISTS, contrainte supprimee puis recreee, trigger
-- recree ; REVOKE se rejoue sans effet.

-- ─── 1. Le groupe de reglages ────────────────────────────────────────────────

ALTER TABLE public.app_settings DROP CONSTRAINT IF EXISTS app_settings_group_id_check;
ALTER TABLE public.app_settings ADD CONSTRAINT app_settings_group_id_check
  CHECK (group_id IN ('email', 'openai', 'anthropic', 'serpapi', 'google_oauth', 'google_indexing', 'prospection'));

-- ─── 2. Les entreprises gardees ──────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS public.lead_companies (
  id                     uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  siren                  text        NOT NULL UNIQUE CHECK (siren ~ '^[0-9]{9}$'),
  -- Le siege.
  siret                  text        NOT NULL CHECK (siret ~ '^[0-9]{14}$'),
  name                   text        NOT NULL CHECK (btrim(name) <> ''),
  legal_category         text        NOT NULL CHECK (legal_category ~ '^[0-9]{4}$'),
  -- Code d'activite tel que Sirene l'ecrit (43.22A), et sa nomenclature
  -- (NAFRev2, puis NAF 2025) : les deux ensemble, un code seul ne dit rien.
  activity               text,
  activity_nomenclature  text,
  street                 text,
  postal_code            text,
  city                   text,
  city_code              text,
  created_on             date        NOT NULL,
  source                 text        NOT NULL DEFAULT 'sirene' CHECK (source IN ('sirene')),
  created_at             timestamptz NOT NULL DEFAULT now(),
  updated_at             timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_lead_companies_created_on ON public.lead_companies (created_on DESC);
CREATE INDEX IF NOT EXISTS idx_lead_companies_activity ON public.lead_companies (activity);

DROP TRIGGER IF EXISTS trigger_lead_companies_updated_at ON public.lead_companies;
CREATE TRIGGER trigger_lead_companies_updated_at BEFORE UPDATE ON public.lead_companies
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();

ALTER TABLE public.lead_companies ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.lead_companies FROM anon, authenticated;

-- ─── 3. La collecte de chaque jour ───────────────────────────────────────────

CREATE TABLE IF NOT EXISTS public.lead_collections (
  id             uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  -- Le jour dont les creations ont ete lues.
  day            date        NOT NULL UNIQUE,
  status         text        NOT NULL CHECK (status IN ('running', 'done', 'failed')),
  read_count     integer     NOT NULL DEFAULT 0 CHECK (read_count >= 0),
  kept_count     integer     NOT NULL DEFAULT 0 CHECK (kept_count >= 0),
  -- Motif -> nombre (diffusion_partielle, personne_physique, …).
  excluded       jsonb       NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(excluded) = 'object'),
  error_message  text,
  started_at     timestamptz NOT NULL DEFAULT now(),
  finished_at    timestamptz
);

ALTER TABLE public.lead_collections ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.lead_collections FROM anon, authenticated;
