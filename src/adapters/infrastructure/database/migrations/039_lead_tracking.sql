-- ─────────────────────────────────────────────────────────────────────────────
-- 039 — Prospection : le suivi, l'envoi automatique par segment, la purge (P6)
-- docs/cadrage-leads.md SUIV-1 a SUIV-4, RGPD-3, R5, R11, § 4.4
-- ─────────────────────────────────────────────────────────────────────────────
--
-- 1. `lead_messages.outcome` accepte deux suites de plus, posees par
--    l'operateur sur un e-mail envoye : « client » (SUIV-4) et « declined »
--    (le prospect a dit non). Comme une reponse, elles arretent la sequence
--    (R7) : la preparation et l'envoi de 038 ne relancent jamais un message
--    dont le premier a une suite. `validated_by` : l'operateur, ou un segment
--    passe en automatique (SUIV-3).
--
-- 2. `lead_auto_segments` : les segments (activite x region) passes en envoi
--    automatique. Une seule periode ouverte par segment. Un segment
--    automatique ne valide que les prospects PROUVES par leur SIREN (R5 : un
--    simple indice attend toujours l'operateur), et rien ne part hors des
--    plafonds, de la pause et de l'interrupteur de P5.
--
-- 3. Les regroupements, ecrits une fois, ici :
--    `lead_activity_group` : l'activite par divisions NAF (les deux premiers
--    chiffres), qui designent les memes metiers en NAF rev. 2 et en NAF 2025 ;
--    `lead_region` : la region (code Insee) du departement de la commune.
--    `lead_company_facts` : une ligne par entreprise collectee, avec son
--    segment, sa source, son statut (SUIV-1) et ce qui lui est arrive. Les
--    chiffres du suivi (SUIV-2) en sont tous tires :
--    `lead_status_counts`, `lead_rates`, `lead_segments`.
--
-- 4. `lead_purge` (RGPD-3, R11) : efface les entreprises dont le dernier
--    contact a plus de trois ans, avec leurs prospects, audits et messages.
--    Les clients restent. La liste d'opposition ne se purge jamais.
--
-- 5. `lead_sending_figures` compte comme reponse un « client » ou un refus.
--    `lead_message_queue` (038) ne change pas : une fonction dont le type rendu
--    change ne se recree pas par CREATE OR REPLACE, et 038 rejouee apres 039
--    echouerait (db/migrations.db.test.ts rejoue tout). La console lit a part
--    `validated_by` et la consultation de l'audit, pour la page affichee.
--
-- Droits : RLS active sans politique, aucun droit pour `anon` et
-- `authenticated` (TRUNCATE compris), EXECUTE retire a PUBLIC (dev-securite).
--
-- Idempotente : IF NOT EXISTS, CREATE OR REPLACE, contrainte supprimee puis
-- recreee ; REVOKE se rejoue sans effet. Le code de P5 lit sans dommage ce que
-- cette migration ajoute : elle s'applique a toute heure, avant le merge.

-- ─── 1. Les suites d'un message, et qui l'a valide ──────────────────────────

ALTER TABLE public.lead_messages DROP CONSTRAINT IF EXISTS lead_messages_outcome_check;
ALTER TABLE public.lead_messages ADD CONSTRAINT lead_messages_outcome_check
  CHECK (outcome IN ('replied', 'bounced', 'complained', 'client', 'declined'));

ALTER TABLE public.lead_messages ADD COLUMN IF NOT EXISTS validated_by text
  CHECK (validated_by IN ('operator', 'segment'));

-- Les chiffres du suivi partent des entreprises collectees sur une periode.
CREATE INDEX IF NOT EXISTS idx_lead_companies_created_at ON public.lead_companies (created_at);

-- ─── 2. Les segments en envoi automatique ────────────────────────────────────

CREATE TABLE IF NOT EXISTS public.lead_auto_segments (
  id              uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  activity_group  text        NOT NULL CHECK (activity_group ~ '^[a-z_]{2,30}$'),
  region          text        NOT NULL CHECK (region ~ '^([0-9]{2}|autre)$'),
  -- Les chiffres qui l'ont permis, puis ceux qui l'ont arrete.
  figures         jsonb,
  started_at      timestamptz NOT NULL DEFAULT now(),
  ended_at        timestamptz,
  end_reason      text        CHECK (end_reason IN ('manual', 'complaints', 'bounces')),
  CONSTRAINT lead_auto_segments_end CHECK ((ended_at IS NULL) = (end_reason IS NULL)),
  CONSTRAINT lead_auto_segments_order CHECK (ended_at IS NULL OR ended_at >= started_at)
);

CREATE UNIQUE INDEX IF NOT EXISTS lead_auto_segments_one_open
  ON public.lead_auto_segments (activity_group, region) WHERE ended_at IS NULL;

ALTER TABLE public.lead_auto_segments ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.lead_auto_segments FROM anon, authenticated;

-- ─── 3. Les regroupements ────────────────────────────────────────────────────

-- `43.22A` → 'btp'. NULL ou illisible → 'autre'. Les cles sont celles des
-- libelles de lib/leads/labels.ts (verifie par db/lead-tracking.db.test.ts).
CREATE OR REPLACE FUNCTION public.lead_activity_group(p_activity text)
RETURNS text
LANGUAGE sql
IMMUTABLE
SECURITY INVOKER
SET search_path = public
AS $$
  SELECT CASE
           WHEN d IS NULL THEN 'autre'
           WHEN d BETWEEN 1 AND 3 THEN 'agriculture'
           WHEN d BETWEEN 5 AND 39 THEN 'industrie'
           WHEN d BETWEEN 41 AND 43 THEN 'btp'
           WHEN d BETWEEN 45 AND 47 THEN 'commerce'
           WHEN d BETWEEN 49 AND 53 THEN 'transport'
           WHEN d BETWEEN 55 AND 56 THEN 'hotellerie'
           WHEN d BETWEEN 58 AND 63 THEN 'information'
           WHEN d BETWEEN 64 AND 66 THEN 'finance'
           WHEN d = 68 THEN 'immobilier'
           WHEN d BETWEEN 69 AND 75 THEN 'conseil'
           WHEN d BETWEEN 77 AND 82 THEN 'services_entreprises'
           WHEN d = 85 THEN 'enseignement'
           WHEN d BETWEEN 86 AND 88 THEN 'sante'
           WHEN d BETWEEN 90 AND 93 THEN 'loisirs'
           WHEN d BETWEEN 94 AND 96 THEN 'services_personne'
           ELSE 'autre'
         END
    FROM (SELECT substring(p_activity FROM '^([0-9]{2})')::integer AS d) AS division;
$$;

-- La commune Insee (`2A004`, `97411`, `75056`), a defaut le code postal.
-- → le code Insee de la region ; 'autre' pour une collectivite d'outre-mer ou
-- une adresse illisible.
CREATE OR REPLACE FUNCTION public.lead_region(p_city_code text, p_postal_code text)
RETURNS text
LANGUAGE sql
IMMUTABLE
SECURITY INVOKER
SET search_path = public
AS $$
  SELECT CASE
           WHEN dep IN ('75', '77', '78', '91', '92', '93', '94', '95') THEN '11'
           WHEN dep IN ('18', '28', '36', '37', '41', '45') THEN '24'
           WHEN dep IN ('21', '25', '39', '58', '70', '71', '89', '90') THEN '27'
           WHEN dep IN ('14', '27', '50', '61', '76') THEN '28'
           WHEN dep IN ('02', '59', '60', '62', '80') THEN '32'
           WHEN dep IN ('08', '10', '51', '52', '54', '55', '57', '67', '68', '88') THEN '44'
           WHEN dep IN ('44', '49', '53', '72', '85') THEN '52'
           WHEN dep IN ('22', '29', '35', '56') THEN '53'
           WHEN dep IN ('16', '17', '19', '23', '24', '33', '40', '47', '64', '79', '86', '87') THEN '75'
           WHEN dep IN ('09', '11', '12', '30', '31', '32', '34', '46', '48', '65', '66', '81', '82') THEN '76'
           WHEN dep IN ('01', '03', '07', '15', '26', '38', '42', '43', '63', '69', '73', '74') THEN '84'
           WHEN dep IN ('04', '05', '06', '13', '83', '84') THEN '93'
           WHEN dep IN ('2A', '2B') THEN '94'
           WHEN dep = '971' THEN '01'
           WHEN dep = '972' THEN '02'
           WHEN dep = '973' THEN '03'
           WHEN dep = '974' THEN '04'
           WHEN dep = '976' THEN '06'
           ELSE 'autre'
         END
    FROM (
      SELECT CASE
               WHEN p_city_code ~ '^97[0-9]{3}$' THEN substr(p_city_code, 1, 3)
               WHEN p_city_code ~ '^(2A|2B|[0-9]{2})[0-9]{3}$' THEN substr(p_city_code, 1, 2)
               WHEN p_postal_code ~ '^97[0-9]{3}$' THEN substr(p_postal_code, 1, 3)
               -- La Corse en code postal : 200xx et 201xx en Corse-du-Sud, le reste en Haute-Corse.
               WHEN p_postal_code ~ '^20[01][0-9]{2}$' THEN '2A'
               WHEN p_postal_code ~ '^20[2-9][0-9]{2}$' THEN '2B'
               WHEN p_postal_code ~ '^[0-9]{5}$' THEN substr(p_postal_code, 1, 2)
             END AS dep
    ) AS department;
$$;

-- Une ligne par entreprise collectee depuis `p_since`. Le statut (SUIV-1), du
-- plus avance au moins avance : client, oppose (desinscrit ou plainte), refus,
-- a repondu, audit consulte, envoye, pret (un e-mail attend), qualifie (un
-- prospect, rien de prepare), repere (une entreprise, pas de prospect).
-- `source` : comment son site a ete trouve — la liste AFNIC du jour, son nom,
-- ou aucun site.
CREATE OR REPLACE FUNCTION public.lead_company_facts(p_since timestamptz)
RETURNS TABLE (
  siren text, activity_group text, region text, source text, status text,
  has_email boolean, sent boolean, viewed boolean, replied boolean,
  client boolean, declined boolean, complained boolean, bounced boolean
)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
  SELECT c.siren,
         lead_activity_group(c.activity),
         lead_region(c.city_code, c.postal_code),
         CASE WHEN l.domain IS NULL THEN 'aucun' WHEN d.registered_on IS NOT NULL THEN 'afnic' ELSE 'nom' END,
         CASE
           WHEN l.id IS NULL THEN 'spotted'
           WHEN m.client THEN 'client'
           WHEN l.opposed_at IS NOT NULL OR m.complained THEN 'opposed'
           WHEN m.declined THEN 'declined'
           WHEN m.replied THEN 'replied'
           WHEN m.sent AND a.viewed_at IS NOT NULL THEN 'viewed'
           WHEN m.sent THEN 'sent'
           WHEN m.pending THEN 'ready'
           ELSE 'qualified'
         END,
         -- Une adresse trouvee, meme effacee depuis par une opposition.
         l.email IS NOT NULL OR l.opposed_at IS NOT NULL OR m.prepared,
         m.sent,
         m.sent AND a.viewed_at IS NOT NULL,
         m.replied OR m.client OR m.declined,
         m.client,
         m.declined,
         m.complained,
         m.bounced
    FROM lead_companies AS c
    LEFT JOIN leads AS l ON l.siren = c.siren
    LEFT JOIN lead_domains AS d ON d.domain = l.domain
    LEFT JOIN lead_audits AS a ON a.lead_id = l.id
    LEFT JOIN LATERAL (
      SELECT count(*) > 0                                                   AS prepared,
             coalesce(bool_or(x.status = 'sent'), false)                    AS sent,
             coalesce(bool_or(x.status IN ('ready', 'validated', 'sending')), false) AS pending,
             coalesce(bool_or(x.outcome = 'replied'), false)                AS replied,
             coalesce(bool_or(x.outcome = 'client'), false)                 AS client,
             coalesce(bool_or(x.outcome = 'declined'), false)               AS declined,
             coalesce(bool_or(x.outcome = 'complained'), false)             AS complained,
             coalesce(bool_or(x.outcome = 'bounced'), false)                AS bounced
        FROM lead_messages AS x
       WHERE x.lead_id = l.id
    ) AS m ON true
   WHERE c.created_at >= p_since;
$$;

-- SUIV-1 : combien d'entreprises a chaque statut.
CREATE OR REPLACE FUNCTION public.lead_status_counts(p_since timestamptz)
RETURNS TABLE (status text, total integer)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
  SELECT f.status, count(*)::integer FROM lead_company_facts(p_since) AS f GROUP BY f.status;
$$;

-- SUIV-2 : les chiffres par activite, par region ou par source.
CREATE OR REPLACE FUNCTION public.lead_rates(p_dimension text, p_since timestamptz)
RETURNS TABLE (
  key text, companies integer, with_email integer, sent integer, viewed integer,
  replied integer, clients integer, complaints integer, bounced integer
)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
  SELECT g.key,
         count(*)::integer,
         count(*) FILTER (WHERE g.has_email)::integer,
         count(*) FILTER (WHERE g.sent)::integer,
         count(*) FILTER (WHERE g.viewed)::integer,
         count(*) FILTER (WHERE g.replied)::integer,
         count(*) FILTER (WHERE g.client)::integer,
         count(*) FILTER (WHERE g.complained)::integer,
         count(*) FILTER (WHERE g.bounced)::integer
    FROM (
      SELECT f.*, CASE p_dimension
                    WHEN 'activity' THEN f.activity_group
                    WHEN 'region' THEN f.region
                    WHEN 'source' THEN f.source
                  END AS key
        FROM lead_company_facts(p_since) AS f
       WHERE p_dimension IN ('activity', 'region', 'source')
    ) AS g
   GROUP BY g.key
   ORDER BY count(*) FILTER (WHERE g.sent) DESC, count(*) DESC, g.key;
$$;

-- SUIV-3 : les segments (activite x region) d'ou au moins un e-mail est parti,
-- et ceux qui sont en automatique, avec leurs chiffres. `p_open_only` : les
-- seuls segments automatiques (la verification apres un rebond ou une plainte).
CREATE OR REPLACE FUNCTION public.lead_segments(p_since timestamptz, p_open_only boolean, p_offset integer, p_limit integer)
RETURNS TABLE (
  activity_group text, region text, companies integer, with_email integer, sent integer, viewed integer,
  replied integer, clients integer, complaints integer, bounced integer, auto_since timestamptz, total bigint
)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
  WITH figures AS (
    SELECT f.activity_group, f.region,
           count(*)::integer                                AS companies,
           count(*) FILTER (WHERE f.has_email)::integer     AS with_email,
           count(*) FILTER (WHERE f.sent)::integer          AS sent,
           count(*) FILTER (WHERE f.viewed)::integer        AS viewed,
           count(*) FILTER (WHERE f.replied)::integer       AS replied,
           count(*) FILTER (WHERE f.client)::integer        AS clients,
           count(*) FILTER (WHERE f.complained)::integer    AS complaints,
           count(*) FILTER (WHERE f.bounced)::integer       AS bounced
      FROM lead_company_facts(p_since) AS f
     GROUP BY f.activity_group, f.region
  ), open AS (
    SELECT s.activity_group, s.region, s.started_at FROM lead_auto_segments AS s WHERE s.ended_at IS NULL
  )
  SELECT coalesce(g.activity_group, o.activity_group), coalesce(g.region, o.region),
         coalesce(g.companies, 0), coalesce(g.with_email, 0), coalesce(g.sent, 0), coalesce(g.viewed, 0),
         coalesce(g.replied, 0), coalesce(g.clients, 0), coalesce(g.complaints, 0), coalesce(g.bounced, 0),
         o.started_at, count(*) OVER ()
    FROM figures AS g
    FULL JOIN open AS o ON o.activity_group = g.activity_group AND o.region = g.region
   WHERE (o.started_at IS NOT NULL OR (NOT p_open_only AND g.sent > 0))
   ORDER BY o.started_at IS NULL, coalesce(g.sent, 0) DESC, coalesce(g.companies, 0) DESC, 1, 2
  OFFSET greatest(p_offset, 0)
   LIMIT least(greatest(p_limit, 0), 1000);
$$;

-- SUIV-3 : les e-mails prets qu'un segment automatique valide seul. Prospects
-- prouves par leur SIREN seulement (R5).
CREATE OR REPLACE FUNCTION public.lead_auto_ready(p_limit integer)
RETURNS TABLE (id uuid)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
  SELECT m.id
    FROM lead_messages AS m
    JOIN leads AS l ON l.id = m.lead_id
    JOIN lead_companies AS c ON c.siren = l.siren
    JOIN lead_auto_segments AS s
      ON s.ended_at IS NULL
     AND s.activity_group = lead_activity_group(c.activity)
     AND s.region = lead_region(c.city_code, c.postal_code)
   WHERE m.status = 'ready'
     AND l.match = 'siren'
   ORDER BY m.step DESC, l.score DESC, m.created_at, m.id
   LIMIT least(greatest(p_limit, 0), 1000);
$$;

-- ─── 4. La purge (RGPD-3, R11) ───────────────────────────────────────────────

-- Efface au plus `p_limit` entreprises collectees avant `p_before` et sans
-- aucun contact depuis : ni e-mail prepare ou envoye, ni suite, ni
-- consultation, ni desinscription. Les clients restent. Rend le nombre
-- d'entreprises effacees.
--
-- Un site qui declare deux SIREN appartient a la premiere entreprise et porte
-- aussi le prospect de l'autre (035) : avant d'effacer la premiere, le domaine
-- passe a l'entreprise qui reste, sinon `leads_domain_fkey` refuserait tout.
CREATE OR REPLACE FUNCTION public.lead_purge(p_before timestamptz, p_limit integer)
RETURNS integer
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  doomed text[];
  n_purged integer;
BEGIN
  SELECT coalesce(array_agg(candidate.siren), '{}') INTO doomed
    FROM (
      SELECT c.siren
        FROM lead_companies AS c
        LEFT JOIN leads AS l ON l.siren = c.siren
        LEFT JOIN lead_audits AS a ON a.lead_id = l.id
       WHERE c.created_at < p_before
         AND (l.opposed_at IS NULL OR l.opposed_at < p_before)
         AND (a.viewed_at IS NULL OR a.viewed_at < p_before)
         AND NOT EXISTS (
               SELECT 1 FROM lead_messages AS m
                WHERE m.lead_id = l.id
                  AND (m.outcome = 'client' OR m.created_at >= p_before OR m.sent_at >= p_before
                       OR m.outcome_at >= p_before))
       ORDER BY c.created_at, c.siren
       LIMIT least(greatest(p_limit, 0), 5000)
    ) AS candidate;

  IF cardinality(doomed) = 0 THEN
    RETURN 0;
  END IF;

  UPDATE lead_domains AS d
     SET siren = (SELECT min(o.siren) FROM leads AS o WHERE o.domain = d.domain AND NOT (o.siren = ANY (doomed)))
   WHERE d.siren = ANY (doomed)
     AND EXISTS (SELECT 1 FROM leads AS o WHERE o.domain = d.domain AND NOT (o.siren = ANY (doomed)));

  -- Les prospects, leurs audits et leurs messages suivent (ON DELETE CASCADE).
  DELETE FROM lead_companies WHERE siren = ANY (doomed);
  GET DIAGNOSTICS n_purged = ROW_COUNT;
  RETURN n_purged;
END
$$;

-- ─── 5. Ce que 038 lit autrement ─────────────────────────────────────────────

-- Un client ou un refus a repondu, lui aussi.
CREATE OR REPLACE FUNCTION public.lead_sending_figures(p_since timestamptz)
RETURNS TABLE (sent integer, bounced integer, complained integer, replied integer, first_sent_at timestamptz)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
  SELECT count(*) FILTER (WHERE sent_at >= p_since)::integer,
         count(*) FILTER (WHERE sent_at >= p_since AND outcome = 'bounced')::integer,
         count(*) FILTER (WHERE sent_at >= p_since AND outcome = 'complained')::integer,
         count(*) FILTER (WHERE sent_at >= p_since AND outcome IN ('replied', 'client', 'declined'))::integer,
         min(sent_at)
    FROM lead_messages
   WHERE sent_at IS NOT NULL;
$$;

-- ─── Droits ──────────────────────────────────────────────────────────────────

REVOKE ALL ON FUNCTION public.lead_activity_group(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.lead_activity_group(text) FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.lead_activity_group(text) TO service_role;

REVOKE ALL ON FUNCTION public.lead_region(text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.lead_region(text, text) FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.lead_region(text, text) TO service_role;

REVOKE ALL ON FUNCTION public.lead_company_facts(timestamptz) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.lead_company_facts(timestamptz) FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.lead_company_facts(timestamptz) TO service_role;

REVOKE ALL ON FUNCTION public.lead_status_counts(timestamptz) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.lead_status_counts(timestamptz) FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.lead_status_counts(timestamptz) TO service_role;

REVOKE ALL ON FUNCTION public.lead_rates(text, timestamptz) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.lead_rates(text, timestamptz) FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.lead_rates(text, timestamptz) TO service_role;

REVOKE ALL ON FUNCTION public.lead_segments(timestamptz, boolean, integer, integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.lead_segments(timestamptz, boolean, integer, integer) FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.lead_segments(timestamptz, boolean, integer, integer) TO service_role;

REVOKE ALL ON FUNCTION public.lead_auto_ready(integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.lead_auto_ready(integer) FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.lead_auto_ready(integer) TO service_role;

REVOKE ALL ON FUNCTION public.lead_purge(timestamptz, integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.lead_purge(timestamptz, integer) FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.lead_purge(timestamptz, integer) TO service_role;

REVOKE ALL ON FUNCTION public.lead_sending_figures(timestamptz) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.lead_sending_figures(timestamptz) FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.lead_sending_figures(timestamptz) TO service_role;
