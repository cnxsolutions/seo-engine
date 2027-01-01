-- ─────────────────────────────────────────────────────────────────────────────
-- 057 — Prospection : l'audit et l'e-mail d'une boutique en ligne (P9f, F2)
-- docs/cadrage-leads.md § P9f
-- ─────────────────────────────────────────────────────────────────────────────
--
-- Une boutique se cherche sur Google chaque matin (056), après l'audit de la nuit.
-- Son audit doit donc se refaire la nuit suivante, avec la boutique qui passe
-- devant elle. Deux fonctions changent, aucune table, aucune colonne rendue.
--
-- 1. `lead_audits_due` : refait aussi l'audit
--      - d'une boutique cherchée depuis (`listed`, `unlisted`), tant que son
--        rapport n'a pas de partie `shop`. Un site en préparation garde le sien (P10) ;
--      - d'une boutique dont le volume est arrivé après lui.
--    L'un et l'autre jamais sous un e-mail validé ou parti.
-- 2. `lead_volumes_due` : demande aussi le volume des recherches des boutiques.
--
-- La nuit prépare ensuite l'e-mail comme les autres : `gaps` positif (053), et rien
-- ne part sans validation.
--
-- Droits : CREATE OR REPLACE garde ceux de 037 et de 054 (clé de service seule).
--
-- Idempotente. S'applique AVANT le merge, hors du passage de 1 h 30 : le code en
-- place referait chaque nuit l'audit des boutiques déjà cherchées, sans danger.

-- ─── 1. Les audits à faire, et à refaire ─────────────────────────────────────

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
          -- Refait pour une boutique, un test de vitesse ou un volume : jamais sous un e-mail validé ou parti.
          OR (NOT EXISTS (
                SELECT 1 FROM lead_messages AS m
                 WHERE m.lead_id = l.id AND m.status IN ('validated', 'sending', 'sent'))
              AND (-- La clé manque dans un rapport d'avant F2.
                   (coalesce(a.report->'shop', 'null'::jsonb) = 'null'::jsonb
                    AND a.report->>'launch' IS NULL
                    AND EXISTS (
                      SELECT 1 FROM lead_standings AS s
                       WHERE s.lead_id = l.id AND s.domain = l.domain AND s.outcome IN ('listed', 'unlisted')))
                   OR (a.report->'test' = 'null'::jsonb
                       AND (a.audited_at AT TIME ZONE 'Europe/Paris')::date <= p_today - 3)
                   OR ((a.report->'place' <> 'null'::jsonb OR coalesce(a.report->'shop', 'null'::jsonb) <> 'null'::jsonb)
                       -- La clé manque dans un rapport d'avant P9d.
                       AND coalesce(a.report->'demand', 'null'::jsonb) = 'null'::jsonb
                       AND EXISTS (
                         SELECT 1 FROM lead_standings AS s
                           JOIN keyword_metrics AS k ON k.keyword_normalized = s.search_key AND k.zone = 'FR' AND k.language = 'fr'
                          WHERE s.lead_id = l.id AND s.domain = l.domain
                            AND s.outcome IN ('ranked', 'unranked', 'absent', 'unsure', 'listed', 'unlisted')
                            AND k.volume_low IS NOT NULL AND k.volume_high IS NOT NULL)))))
   ORDER BY l.score DESC, l.contact_from, l.id
   -- L'API rend 1 000 lignes au plus : au-dela, elle couperait sans le dire.
   LIMIT least(greatest(p_limit, 0), 1000);
$$;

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
   WHERE s.outcome IN ('ranked', 'unranked', 'absent', 'unsure', 'listed', 'unlisted')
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
