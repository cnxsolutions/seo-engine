-- ─────────────────────────────────────────────────────────────────────────────
-- 050 — Prospection : la place de chaque prospect sur Google Maps (P9a)
-- docs/cadrage-leads.md § P9
-- ─────────────────────────────────────────────────────────────────────────────
--
-- Deux fois par jour, l'outil lit sur le site de quelques prospects leur métier
-- et leur ville, puis cherche « plombier Brest » sur Google Maps : où est le
-- prospect, et qui est le premier. Rien d'autre ne lit cette table que l'écran
-- des envois : aucun e-mail n'en dépend encore.
--
-- 1. `lead_standings` : une ligne par prospect, la dernière lecture.
--      ranked      parmi les résultats, à la place `rank` ;
--      unranked    il a une fiche, mais elle n'est pas parmi eux ;
--      absent      aucune fiche à lui, ni dans la liste ni sous son nom ;
--      unsure      pas vu, mais trop peu lu pour le dire, ou une fiche porte son nom ;
--      online      ses clients ne le cherchent pas près de chez eux ;
--      agency      il vend ce que CNX vend ;
--      no_trade, no_town   son site ne le dit pas ;
--      unreadable  site, modèle ou Maps illisible : retenté un autre jour, trois
--                  fois en tout ;
--      challenge   Google a demandé si c'était un robot.
--
-- 2. `lead_standings_due` : les prospects à situer. Les comptables d'abord
--    (décision de CNX du 29/12/2026), puis le meilleur score. Personne pendant
--    les sept jours qui suivent une vérification de Google, ici ou sur les
--    fiches des clients : le même serveur sert aux deux.
--
-- Droits : RLS active sans politique, aucun droit pour `anon` et
-- `authenticated` (TRUNCATE compris), EXECUTE retiré à PUBLIC (dev-securite).
--
-- Idempotente : IF NOT EXISTS, CREATE OR REPLACE ; REVOKE se rejoue sans effet.
-- S'applique AVANT le merge, à toute heure : le code en place ne la lit pas.

-- ─── 1. Les places ───────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS public.lead_standings (
  lead_id      uuid        PRIMARY KEY REFERENCES public.leads(id) ON DELETE CASCADE,
  -- Le domaine lu : quand le prospect en change, sa place est à relire.
  domain       text        NOT NULL,
  outcome      text        NOT NULL CHECK (outcome IN (
                 'ranked', 'unranked', 'absent', 'unsure', 'online', 'agency', 'no_trade', 'no_town', 'unreadable', 'challenge')),
  trade        text        CHECK (length(trade) BETWEEN 2 AND 40),
  town         text        CHECK (length(town) BETWEEN 2 AND 60),
  query        text        CHECK (length(query) <= 120),
  rank         integer     CHECK (rank > 0),
  results_read integer     NOT NULL DEFAULT 0 CHECK (results_read >= 0),
  -- Sa fiche et celle du premier concurrent qui a un site : nom, note, avis, site.
  own          jsonb       CHECK (jsonb_typeof(own) = 'object'),
  competitor   jsonb       CHECK (jsonb_typeof(competitor) = 'object'),
  attempts     smallint    NOT NULL DEFAULT 1,
  read_on      date        NOT NULL,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT lead_standings_rank CHECK ((outcome = 'ranked') = (rank IS NOT NULL)),
  CONSTRAINT lead_standings_searched CHECK (
    outcome NOT IN ('ranked', 'unranked', 'absent', 'unsure') OR (trade IS NOT NULL AND town IS NOT NULL AND query IS NOT NULL))
);

CREATE INDEX IF NOT EXISTS idx_lead_standings_challenge ON public.lead_standings (read_on) WHERE outcome = 'challenge';

DROP TRIGGER IF EXISTS trigger_lead_standings_updated_at ON public.lead_standings;
CREATE TRIGGER trigger_lead_standings_updated_at BEFORE UPDATE ON public.lead_standings
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();

ALTER TABLE public.lead_standings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.lead_standings FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.lead_standings TO service_role;

-- ─── 2. Les prospects à situer ───────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.lead_standings_due(p_today date, p_limit integer)
RETURNS TABLE (lead_id uuid, domain text, site_url text, name text, attempts smallint)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
  SELECT l.id, l.domain, d.site_url, c.name, (CASE WHEN s.domain = l.domain THEN s.attempts ELSE 0 END)::smallint
    FROM leads AS l
    JOIN lead_companies AS c ON c.siren = l.siren
    JOIN lead_domains AS d ON d.domain = l.domain
    LEFT JOIN lead_standings AS s ON s.lead_id = l.id
   WHERE l.email IS NOT NULL
     AND l.opposed_at IS NULL
     AND l.contact_until >= p_today
     AND d.site_url IS NOT NULL
     AND (s.lead_id IS NULL
          OR s.domain <> l.domain
          OR (s.outcome IN ('unreadable', 'challenge') AND s.attempts < 3 AND s.read_on < p_today))
     -- Déjà écrit, ou écarté par l'opérateur : sa place ne servirait plus à rien.
     AND NOT EXISTS (
       SELECT 1 FROM lead_messages AS m
        WHERE m.lead_id = l.id AND m.step = 1 AND m.status IN ('sending', 'sent', 'discarded'))
     AND NOT EXISTS (SELECT 1 FROM lead_standings AS k WHERE k.outcome = 'challenge' AND k.read_on > p_today - 7)
     AND NOT EXISTS (
       SELECT 1 FROM gbp_profiles AS g
        WHERE g.ranked_outcome = 'challenge' AND (g.ranked_tried_at AT TIME ZONE 'Europe/Paris')::date > p_today - 7)
   ORDER BY coalesce(c.activity LIKE '69.20%', false) DESC, l.score DESC, l.contact_until, l.id
   LIMIT least(greatest(p_limit, 0), 100);
$$;

REVOKE ALL ON FUNCTION public.lead_standings_due(date, integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.lead_standings_due(date, integer) FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.lead_standings_due(date, integer) TO service_role;
