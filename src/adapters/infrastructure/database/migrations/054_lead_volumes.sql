-- ─────────────────────────────────────────────────────────────────────────────
-- 054 — Prospection : combien de fois sa recherche est faite (P9d)
-- docs/cadrage-leads.md § P9, règle A7
-- ─────────────────────────────────────────────────────────────────────────────
--
-- L'audit et l'e-mail disent combien de clients une des premières places peut
-- amener. Il faut pour cela le nombre de recherches par mois de « plombier
-- Troyes », que Google donne dans le planificateur de mots-clés. Il se lit par
-- la file et le cache des campagnes (`keyword_research_runs`, `keyword_metrics`,
-- 041) : aucune autre table de volumes.
--
-- 1. `lead_standings` :
--      search_key       la recherche, écrite comme dans `keyword_metrics`. Le code
--                       la pose (`normalizeKeyword`, planner.ts) ; les places
--                       déjà lues la reçoivent ici, une fois ;
--      volume_asked_on  le jour où son volume a été demandé.
-- 2. `lead_volumes_due` : les recherches dont le volume est à demander, chacune
--    une fois, les comptables d'abord. Sans réponse (Google regroupe parfois deux
--    mots-clés, ou l'outil échoue), redemandée après sept jours.
-- 3. `lead_audits_due` : refait aussi l'audit dont le volume est arrivé après
--    lui, sauf si son e-mail est validé ou parti. Le reste ne change pas (053).
--
-- Droits : EXECUTE retiré à PUBLIC, `anon` et `authenticated` pour la nouvelle
-- fonction ; CREATE OR REPLACE garde ceux de l'autre.
--
-- Idempotente. S'applique AVANT le merge, à toute heure : le code en place ne lit
-- ni ces colonnes ni cette fonction, et `lead_audits_due` rend les mêmes colonnes.

-- ─── 1. La recherche et sa demande ───────────────────────────────────────────

ALTER TABLE public.lead_standings ADD COLUMN IF NOT EXISTS search_key text;
ALTER TABLE public.lead_standings ADD COLUMN IF NOT EXISTS volume_asked_on date;
ALTER TABLE public.lead_standings DROP CONSTRAINT IF EXISTS lead_standings_search_key_check;
ALTER TABLE public.lead_standings ADD CONSTRAINT lead_standings_search_key_check CHECK (length(search_key) BETWEEN 1 AND 120);

UPDATE public.lead_standings
   SET search_key = trim(regexp_replace(regexp_replace(normalize(lower(query), NFD), '[\u0300-\u036f]', '', 'g'), '[^a-z0-9]+', ' ', 'g'))
 WHERE query IS NOT NULL AND search_key IS NULL;

-- ─── 2. Les volumes à demander ───────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.lead_volumes_due(p_today date, p_limit integer)
RETURNS TABLE (search_key text, query text)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
  SELECT s.search_key, min(s.query)
    FROM lead_standings AS s
    JOIN leads AS l ON l.id = s.lead_id AND l.domain = s.domain
    JOIN lead_companies AS c ON c.siren = l.siren
   WHERE s.outcome IN ('ranked', 'unranked', 'absent', 'unsure')
     AND s.search_key IS NOT NULL
     -- Plus long, l'outil refuserait toute la demande (MAX_PLANNER_SEED_LENGTH).
     AND length(s.query) <= 80
     AND (s.volume_asked_on IS NULL OR s.volume_asked_on <= p_today - 7)
     AND l.email IS NOT NULL
     AND l.opposed_at IS NULL
     AND l.contact_until >= p_today
     -- Un volume est une moyenne sur douze mois : lu une fois, il sert, avec sa date.
     AND NOT EXISTS (
       SELECT 1 FROM keyword_metrics AS k
        WHERE k.keyword_normalized = s.search_key AND k.zone = 'FR' AND k.language = 'fr')
     -- Déjà écrit, ou écarté par l'opérateur : ce volume ne servirait plus à rien.
     AND NOT EXISTS (
       SELECT 1 FROM lead_messages AS m
        WHERE m.lead_id = l.id AND m.step = 1 AND m.status IN ('sending', 'sent', 'discarded'))
   GROUP BY s.search_key
   ORDER BY bool_or(coalesce(c.activity LIKE '69.20%', false)) DESC, max(l.score) DESC, s.search_key
   LIMIT least(greatest(p_limit, 0), 100);
$$;

REVOKE ALL ON FUNCTION public.lead_volumes_due(date, integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.lead_volumes_due(date, integer) FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.lead_volumes_due(date, integer) TO service_role;

-- ─── 3. Les audits à faire, et à refaire ─────────────────────────────────────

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
     AND (a.lead_id IS NULL
          OR a.domain <> l.domain
          OR a.gaps IS NULL
          OR (a.report->'place' = 'null'::jsonb AND EXISTS (
                SELECT 1 FROM lead_standings AS s
                 WHERE s.lead_id = l.id AND s.domain = l.domain AND s.outcome IN ('ranked', 'unranked', 'absent', 'unsure')))
          -- Refait pour un test de vitesse ou un volume : jamais sous un e-mail validé ou parti.
          OR (NOT EXISTS (
                SELECT 1 FROM lead_messages AS m
                 WHERE m.lead_id = l.id AND m.status IN ('validated', 'sending', 'sent'))
              AND ((a.report->'test' = 'null'::jsonb
                    AND (a.audited_at AT TIME ZONE 'Europe/Paris')::date <= p_today - 3)
                   OR (a.report->'place' <> 'null'::jsonb
                       -- La clé manque dans un rapport d'avant P9d.
                       AND coalesce(a.report->'demand', 'null'::jsonb) = 'null'::jsonb
                       AND EXISTS (
                         SELECT 1 FROM lead_standings AS s
                           JOIN keyword_metrics AS k ON k.keyword_normalized = s.search_key AND k.zone = 'FR' AND k.language = 'fr'
                          WHERE s.lead_id = l.id AND s.domain = l.domain
                            AND s.outcome IN ('ranked', 'unranked', 'absent', 'unsure')
                            AND k.volume_low IS NOT NULL AND k.volume_high IS NOT NULL)))))
   ORDER BY l.score DESC, l.contact_from, l.id
   -- L'API rend 1 000 lignes au plus : au-dela, elle couperait sans le dire.
   LIMIT least(greatest(p_limit, 0), 1000);
$$;
