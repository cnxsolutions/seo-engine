-- ─────────────────────────────────────────────────────────────────────────────
-- 040 — La fiche offre d'une campagne (M1)
-- docs/cadrage-mots-cles.md OFF-1 à OFF-3, R6, R10
-- ─────────────────────────────────────────────────────────────────────────────
--
-- Le moteur ne savait de l'entreprise que son nom et son activité : le champ
-- libre `campaigns.system_prompt` est vide dans les six campagnes, et aucun
-- code de génération ne le lit. Le rédacteur, à qui il est interdit d'inventer
-- un fait (FACTUAL_INTEGRITY_RULES), restait donc dans le général.
--
-- Une ligne par campagne : ce que l'entreprise vend, où, comment, ses
-- garanties, ses preuves, ce qu'elle dit de ses prix et ce qu'elle ne fait pas.
-- L'IA la pré-remplit depuis le site, l'opérateur la valide. Tant que
-- `validated_at` est NULL, ni le planificateur ni le rédacteur ne la lisent.
--
-- Les champs sont normalisés par le code (src/core/domain/offer/profile.ts) ;
-- la base ne garde que les deux invariants qui ne doivent jamais céder : une
-- fiche par campagne, une politique de prix connue.
--
-- Droits : RLS sans politique et tous les droits retirés à `anon` et
-- `authenticated` (R10) : seule la clé de service, côté serveur, la lit.
--
-- Idempotente : IF NOT EXISTS ; le déclencheur est recréé ; REVOKE se rejoue
-- sans effet. Rien ne lit cette table avant le merge : elle s'applique à toute
-- heure.

CREATE TABLE IF NOT EXISTS public.offer_profiles (
  id             uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  campaign_id    uuid        NOT NULL UNIQUE REFERENCES public.campaigns (id) ON DELETE CASCADE,
  -- [{ "name": "...", "description": "...", "audience": "..." }]
  services       jsonb       NOT NULL DEFAULT '[]'::jsonb,
  areas          text[]      NOT NULL DEFAULT '{}',
  approach       text        NOT NULL DEFAULT '',
  guarantees     text[]      NOT NULL DEFAULT '{}',
  proofs         text[]      NOT NULL DEFAULT '{}',
  pricing_policy text        NOT NULL DEFAULT 'never' CHECK (pricing_policy IN ('never', 'ranges')),
  price_ranges   text[]      NOT NULL DEFAULT '{}',
  exclusions     text[]      NOT NULL DEFAULT '{}',
  validated_at   timestamptz,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.offer_profiles IS
  'Fiche offre d''une campagne (M1). Lue par le planificateur et le rédacteur seulement si validated_at est renseigné.';
COMMENT ON COLUMN public.offer_profiles.validated_at IS
  'NULL = brouillon, jamais utilisé par la génération. Remis à NULL par tout enregistrement non validé.';

DROP TRIGGER IF EXISTS trigger_offer_profiles_updated_at ON public.offer_profiles;
CREATE TRIGGER trigger_offer_profiles_updated_at BEFORE UPDATE ON public.offer_profiles
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();

ALTER TABLE public.offer_profiles ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.offer_profiles FROM anon, authenticated;
