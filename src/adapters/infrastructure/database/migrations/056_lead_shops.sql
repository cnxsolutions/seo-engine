-- ─────────────────────────────────────────────────────────────────────────────
-- 056 — Prospection : les boutiques en ligne, sur la recherche Google (P9f, F1)
-- docs/cadrage-leads.md § P9f
-- ─────────────────────────────────────────────────────────────────────────────
--
-- Jusqu'ici, un prospect ne se lisait qu'au moment de le chercher sur Google
-- Maps : quelques-uns par passage. Une boutique en ligne, que personne ne cherche
-- par ville, passait sa date avant d'être lue. Trois files, désormais :
--      read    ce que le site vend, et à qui, pour tous ceux qui attendent ;
--      maps    les métiers d'une ville, cinq par passage du Chrome du serveur ;
--      google  les boutiques, sur la première page de Google.
--
-- 1. `lead_standings` :
--      audience   la clientèle lue sur le site. Vide : jamais lue depuis cette
--                 migration ; un prospect « online » d'avant se relit donc, il est
--                 peut-être une boutique ;
--      products   ce qu'une boutique vend, comme un client le tape, trois au plus ;
--      google     la première page lue : qui la tient, le concurrent retenu, si
--                 Google connaît le site, et si la réponse de son IA cite le concurrent.
--    De nouvelles réponses :
--      waiting    lu, sa place reste à chercher ;
--      listed     sur la première page de Google, à la place `rank` ;
--      unlisted   pas sur la première page ;
--      preorder, foreign, wholesale   précommande seule, site qui n'est pas en
--                 français, vente aux revendeurs : rien à chercher ;
--      no_product, no_demand   produit illisible, ou que personne ne cherche.
--    Aucune de ces réponses n'est lue par les audits ni par les e-mails : rien ne
--    s'écrit à une boutique avec cette seule migration.
--
-- 2. `lead_standings_queue` : les trois files, sous la même règle qu'avant (joignable,
--    pas opposé, fenêtre ouverte, pas déjà écrit). Une boutique dont le site est en
--    préparation garde son propre audit (P10) : elle ne se cherche pas.
--    `lead_standings_due` (050) reste en place pour le code d'avant ; plus rien ne
--    l'appelle après le merge.
--
-- Droits : ceux de 050 pour la table ; EXECUTE retiré à PUBLIC pour la fonction.
--
-- Idempotente : IF NOT EXISTS, DROP puis ADD des contraintes, CREATE OR REPLACE.
-- S'applique AVANT le merge, à toute heure : le code en place n'écrit que les
-- anciennes réponses, toujours admises.

-- ─── 1. Ce qui est lu ────────────────────────────────────────────────────────

ALTER TABLE public.lead_standings ADD COLUMN IF NOT EXISTS audience text;
ALTER TABLE public.lead_standings ADD COLUMN IF NOT EXISTS products text[];
ALTER TABLE public.lead_standings ADD COLUMN IF NOT EXISTS google jsonb;

ALTER TABLE public.lead_standings DROP CONSTRAINT IF EXISTS lead_standings_audience_check;
ALTER TABLE public.lead_standings ADD CONSTRAINT lead_standings_audience_check CHECK (audience IN ('local', 'shop', 'online', 'agency'));
ALTER TABLE public.lead_standings DROP CONSTRAINT IF EXISTS lead_standings_google_check;
ALTER TABLE public.lead_standings ADD CONSTRAINT lead_standings_google_check CHECK (jsonb_typeof(google) = 'object');

ALTER TABLE public.lead_standings DROP CONSTRAINT IF EXISTS lead_standings_outcome_check;
ALTER TABLE public.lead_standings ADD CONSTRAINT lead_standings_outcome_check CHECK (outcome IN (
  'waiting',
  'ranked', 'unranked', 'absent', 'unsure', 'online', 'agency', 'no_trade', 'no_town', 'unreadable', 'challenge',
  'listed', 'unlisted', 'preorder', 'foreign', 'wholesale', 'no_product', 'no_demand'));

ALTER TABLE public.lead_standings DROP CONSTRAINT IF EXISTS lead_standings_rank;
ALTER TABLE public.lead_standings ADD CONSTRAINT lead_standings_rank CHECK ((outcome IN ('ranked', 'listed')) = (rank IS NOT NULL));

-- Une boutique cherchée dit ce qu'elle a cherché, et la page lue.
ALTER TABLE public.lead_standings DROP CONSTRAINT IF EXISTS lead_standings_shop_searched;
ALTER TABLE public.lead_standings ADD CONSTRAINT lead_standings_shop_searched CHECK (
  outcome NOT IN ('listed', 'unlisted') OR (coalesce(audience = 'shop', false) AND query IS NOT NULL AND google IS NOT NULL));

-- Ce qui attend dit quoi chercher.
ALTER TABLE public.lead_standings DROP CONSTRAINT IF EXISTS lead_standings_waiting;
ALTER TABLE public.lead_standings ADD CONSTRAINT lead_standings_waiting CHECK (
  outcome <> 'waiting'
  OR (coalesce(audience = 'local', false) AND trade IS NOT NULL AND town IS NOT NULL)
  OR (coalesce(audience = 'shop', false) AND coalesce(cardinality(products), 0) > 0));

-- ─── 2. Les trois files ──────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.lead_standings_queue(p_step text, p_today date, p_limit integer)
RETURNS TABLE (lead_id uuid, domain text, site_url text, name text, attempts smallint, trade text, town text, products text[])
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
  SELECT l.id, l.domain, d.site_url, c.name, (CASE WHEN s.domain = l.domain THEN s.attempts ELSE 0 END)::smallint, s.trade, s.town, s.products
    FROM leads AS l
    JOIN lead_companies AS c ON c.siren = l.siren
    JOIN lead_domains AS d ON d.domain = l.domain
    LEFT JOIN lead_standings AS s ON s.lead_id = l.id
   WHERE l.email IS NOT NULL
     AND l.opposed_at IS NULL
     AND l.contact_until >= p_today
     AND d.site_url IS NOT NULL
     AND CASE p_step
           WHEN 'read' THEN
             s.lead_id IS NULL
             OR s.domain <> l.domain
             OR (s.audience IS NULL
                 AND (s.outcome = 'online' OR (s.outcome IN ('unreadable', 'challenge') AND s.attempts < 3 AND s.read_on < p_today)))
           WHEN 'maps' THEN
             s.domain = l.domain
             AND s.audience = 'local'
             AND (s.outcome = 'waiting' OR (s.outcome IN ('unreadable', 'challenge') AND s.attempts < 3 AND s.read_on < p_today))
             -- Personne pendant les sept jours qui suivent une vérification de Google, ici ou
             -- sur les fiches des clients : le même Chrome sert aux deux.
             AND NOT EXISTS (SELECT 1 FROM lead_standings AS k WHERE k.outcome = 'challenge' AND k.read_on > p_today - 7)
             AND NOT EXISTS (
               SELECT 1 FROM gbp_profiles AS g
                WHERE g.ranked_outcome = 'challenge' AND (g.ranked_tried_at AT TIME ZONE 'Europe/Paris')::date > p_today - 7)
           WHEN 'google' THEN
             s.domain = l.domain
             AND s.audience = 'shop'
             -- `no_demand` aussi se retente : Google qui ne propose rien, c'est parfois Google qui n'a pas répondu.
             AND (s.outcome = 'waiting' OR (s.outcome IN ('unreadable', 'no_demand') AND s.attempts < 3 AND s.read_on < p_today))
             AND NOT EXISTS (
               SELECT 1 FROM lead_audits AS a
                WHERE a.lead_id = l.id AND a.domain = l.domain AND a.report->>'launch' IS NOT NULL)
           ELSE false
         END
     -- Déjà écrit, ou écarté par l'opérateur : sa place ne servirait plus à rien.
     AND NOT EXISTS (
       SELECT 1 FROM lead_messages AS m
        WHERE m.lead_id = l.id AND m.step = 1 AND m.status IN ('sending', 'sent', 'discarded'))
   -- Les recherches sur Google sont comptées : la boutique dont la fenêtre se ferme passe d'abord.
   ORDER BY CASE WHEN p_step = 'google' THEN l.contact_until END,
            coalesce(c.activity LIKE '69.20%', false) DESC, l.score DESC, l.contact_until, l.id
   LIMIT least(greatest(p_limit, 0), 500);
$$;

REVOKE ALL ON FUNCTION public.lead_standings_queue(text, date, integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.lead_standings_queue(text, date, integer) FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.lead_standings_queue(text, date, integer) TO service_role;
