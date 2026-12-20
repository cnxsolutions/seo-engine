-- ─────────────────────────────────────────────────────────────────────────────
-- 037 — Prospection : le mini-audit et la desinscription (P4)
-- docs/cadrage-leads.md AUD-1 a AUD-3, MAIL-3, R1, R11, § 4.4, § 4.5
-- ─────────────────────────────────────────────────────────────────────────────
--
-- Chaque nuit, apres la qualification, les prospects qu'on peut joindre (une
-- adresse publiee, une fenetre de contact pas encore passee) recoivent un
-- mini-audit de leur site : lu une fois, FIGE ici, montre tel quel par la page
-- publique `/a/<jeton>` et par l'e-mail, jamais relu au clic du prospect.
--
-- 1. `lead_audits` : un audit par prospect. Deux jetons aleatoires de 256 bits
--    (43 caracteres base64url), tires par le serveur : `token` ouvre la page
--    d'audit, `unsubscribe_token` la desinscription. Ils ne changent jamais,
--    meme quand l'audit est refait (un e-mail envoye pointe vers eux).
--    `viewed_at` : la premiere ouverture de la page (SUIV, P6).
--
-- 2. `leads.opposed_at` : le prospect s'est desinscrit. L'empreinte de son
--    adresse et son SIREN sont alors sur la liste d'opposition (031), pour
--    toujours ; son adresse est effacee du prospect sur-le-champ (R11). La
--    ligne reste, sans adresse, pour que sa page de desinscription dise que
--    c'est fait ; la prochaine qualification, qui trouve son SIREN oppose, la
--    retire.
--
-- 3. Deux fonctions, appelees par la cle de service seulement :
--    - `lead_audits_due` : les prospects a auditer ce jour, le meilleur score
--      d'abord ;
--    - `lead_save_audits` : les audits d'un lot en une ecriture ; un audit
--      refait garde ses jetons.
--
-- Droits : RLS active sans politique, aucun droit pour `anon` et
-- `authenticated` (TRUNCATE compris), EXECUTE retire a PUBLIC (dev-securite).
--
-- Idempotente : IF NOT EXISTS, CREATE OR REPLACE ; REVOKE se rejoue sans effet.
-- Rien ne lit ces objets avant le merge : elle s'applique a toute heure.

-- ─── 1. Les audits ───────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS public.lead_audits (
  lead_id           uuid        PRIMARY KEY REFERENCES public.leads(id) ON DELETE CASCADE,
  -- Le domaine audite : quand le prospect en change, l'audit est refait.
  domain            text        NOT NULL,
  token             text        NOT NULL UNIQUE CHECK (token ~ '^[A-Za-z0-9_-]{43}$'),
  unsubscribe_token text        NOT NULL UNIQUE CHECK (unsubscribe_token ~ '^[A-Za-z0-9_-]{43}$'),
  report            jsonb       NOT NULL CHECK (jsonb_typeof(report) = 'object' AND report->>'version' = '1'),
  audited_at        timestamptz NOT NULL DEFAULT now(),
  viewed_at         timestamptz,
  created_at        timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT lead_audits_tokens_distinct CHECK (token <> unsubscribe_token)
);

ALTER TABLE public.lead_audits ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.lead_audits FROM anon, authenticated;

-- ─── 2. L'opposition ─────────────────────────────────────────────────────────

ALTER TABLE public.leads ADD COLUMN IF NOT EXISTS opposed_at timestamptz;

-- Un prospect oppose n'a plus d'adresse (R11).
ALTER TABLE public.leads DROP CONSTRAINT IF EXISTS leads_opposed_without_email;
ALTER TABLE public.leads ADD CONSTRAINT leads_opposed_without_email CHECK (opposed_at IS NULL OR email IS NULL);

-- ─── 3. Les prospects a auditer ──────────────────────────────────────────────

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
     AND (a.lead_id IS NULL OR a.domain <> l.domain)
   ORDER BY l.score DESC, l.contact_from, l.id
   -- L'API rend 1 000 lignes au plus : au-dela, elle couperait sans le dire.
   LIMIT least(greatest(p_limit, 0), 1000);
$$;

-- ─── 4. Les audits d'un lot ──────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.lead_save_audits(p_audits jsonb)
RETURNS integer
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  saved integer;
BEGIN
  INSERT INTO lead_audits AS a (lead_id, domain, token, unsubscribe_token, report, audited_at)
  SELECT r.lead_id, r.domain, r.token, r.unsubscribe_token, r.report, now()
    FROM jsonb_to_recordset(p_audits) AS r(lead_id uuid, domain text, token text, unsubscribe_token text, report jsonb)
  ON CONFLICT (lead_id) DO UPDATE
     -- Les jetons restent : un e-mail deja envoye pointe vers eux.
     SET domain     = excluded.domain,
         report     = excluded.report,
         audited_at = excluded.audited_at;
  GET DIAGNOSTICS saved = ROW_COUNT;
  RETURN saved;
END
$$;

REVOKE ALL ON FUNCTION public.lead_audits_due(date, integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.lead_audits_due(date, integer) FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.lead_audits_due(date, integer) TO service_role;

REVOKE ALL ON FUNCTION public.lead_save_audits(jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.lead_save_audits(jsonb) FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.lead_save_audits(jsonb) TO service_role;
