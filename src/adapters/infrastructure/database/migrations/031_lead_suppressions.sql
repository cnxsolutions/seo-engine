-- ─────────────────────────────────────────────────────────────────────────────
-- 031 — Prospection : la liste d'opposition (P0)
-- docs/cadrage-leads.md RGPD-1, R1, R14
-- ─────────────────────────────────────────────────────────────────────────────
--
-- Qui ne veut plus etre contacte ne l'est plus jamais. Cette liste est lue
-- avant toute collecte et juste avant tout envoi (R1). C'est la seule table de
-- la prospection qui n'est jamais purgee (R11) : oublier une opposition, c'est
-- recontacter quelqu'un qui a dit non.
--
-- Ce qu'on y garde, et rien de plus :
--   - `email` : l'EMPREINTE de l'adresse (SHA-256 hexadecimal de l'adresse en
--     minuscules, lib/leads/suppressions.ts), jamais l'adresse elle-meme ;
--   - `siren` : le SIREN, quand c'est l'entreprise entiere qui s'oppose.
--
-- `reason` dit pourquoi l'entree existe : une opposition (lien de
-- desinscription, reponse « ne plus me contacter »), une plainte pour spam, une
-- adresse qui rebondit pour de bon, ou une saisie de l'operateur.
--
-- Droits : RLS active sans politique, donc seule la cle de service lit et ecrit.
-- Puis aucun droit pour `anon` et `authenticated`, TRUNCATE compris : la RLS ne
-- protege pas de TRUNCATE (dev-securite).
--
-- Idempotente : IF NOT EXISTS ; REVOKE se rejoue sans effet.

CREATE TABLE IF NOT EXISTS public.lead_suppressions (
  id          uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  kind        text        NOT NULL CHECK (kind IN ('email', 'siren')),
  value       text        NOT NULL,
  reason      text        NOT NULL CHECK (reason IN ('opposition', 'plainte', 'rebond', 'manuel')),
  created_at  timestamptz NOT NULL DEFAULT now(),
  -- La forme de la valeur suit son type : une empreinte ne peut pas etre une
  -- adresse en clair glissee par erreur, un SIREN a ses neuf chiffres.
  CONSTRAINT lead_suppressions_value_shape CHECK (
    (kind = 'email' AND value ~ '^[0-9a-f]{64}$')
    OR (kind = 'siren' AND value ~ '^[0-9]{9}$')
  ),
  CONSTRAINT lead_suppressions_kind_value_key UNIQUE (kind, value)
);

ALTER TABLE public.lead_suppressions ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.lead_suppressions FROM anon, authenticated;
