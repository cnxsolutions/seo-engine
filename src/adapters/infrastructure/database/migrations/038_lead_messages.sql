-- ─────────────────────────────────────────────────────────────────────────────
-- 038 — Prospection : la file de validation et l'envoi (P5)
-- docs/cadrage-leads.md MAIL-4 a MAIL-8, R1, R7, R10, § 4.4
-- ─────────────────────────────────────────────────────────────────────────────
--
-- 1. `lead_messages` : les e-mails d'un prospect, un par etape (1 : le premier,
--    2 : la relance, R7), uniques par prospect et par etape : un message ne
--    part jamais deux fois. Le cycle :
--      ready      prepare chaque nuit, attend l'operateur (MAIL-4) ;
--      validated  l'operateur l'a valide : le rendu est FIGE ici (sujet, HTML,
--                 texte, en-tetes, domaine) et c'est lui, tel quel, qui part ;
--      sending    pris par une passe d'envoi ; une passe interrompue le laisse
--                 la, et il ne repart pas seul (au plus une fois) ;
--      sent       accepte par le serveur d'envoi ; `outcome` dit ensuite s'il
--                 a eu une reponse (MAIL-8), un rebond ou une plainte (MAIL-6) ;
--      discarded  ecarte par l'operateur ;
--      expired    plus envoyable : fenetre passee, prospect desinscrit ou sans
--                 adresse, reponse au premier e-mail avant la relance ;
--      failed     refuse pour de bon par le serveur d'envoi, ou envoi
--                 interrompu (a verifier dans Brevo).
--
-- 2. `lead_sending_pauses` : les pauses de l'envoi, automatiques (rebonds ou
--    plaintes au-dela du seuil de R10) ou manuelles (l'interrupteur de
--    MAIL-6). Une seule ouverte a la fois ; l'envoi reprend quand l'operateur
--    la ferme.
--
-- 3. `lead_prepare_messages` : la preparation de la nuit, la SEULE regle de la
--    sequence (R7) — un premier e-mail dans la fenetre de contact, une relance
--    a J+6 si rien n'est revenu, rien d'autre jamais.
--    `lead_messages_to_send` : ce qu'une passe peut envoyer, dans l'ordre.
--    `lead_sending_figures` : les envois et leurs retours depuis une date.
--    `lead_message_queue`, `lead_message_counts` : la file de l'operateur.
--
-- 4. `app_settings` accepte le groupe « prospection_email » : le SMTP Brevo du
--    demarchage, a part de celui des clients (§ 4.2), et le secret du webhook
--    de Brevo qui rapporte rebonds et plaintes.
--
-- Le compteur du jour et le palier de R10 se deduisent de `sent_at` : pas de
-- table de compteurs (`lead_daily_caps` du cadrage), qui pourrait diverger.
--
-- Droits : RLS active sans politique, aucun droit pour `anon` et
-- `authenticated` (TRUNCATE compris), EXECUTE retire a PUBLIC (dev-securite).
--
-- Idempotente : IF NOT EXISTS, CREATE OR REPLACE ; REVOKE se rejoue sans effet.
-- Rien ne lit ces objets avant le merge : elle s'applique a toute heure.

-- ─── 0. Le groupe de reglages ────────────────────────────────────────────────

ALTER TABLE public.app_settings DROP CONSTRAINT IF EXISTS app_settings_group_id_check;
ALTER TABLE public.app_settings ADD CONSTRAINT app_settings_group_id_check
  CHECK (group_id IN ('email', 'openai', 'anthropic', 'serpapi', 'google_oauth', 'google_indexing', 'prospection', 'prospection_email'));

-- ─── 1. Les messages ─────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS public.lead_messages (
  id            uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  lead_id       uuid        NOT NULL REFERENCES public.leads(id) ON DELETE CASCADE,
  step          smallint    NOT NULL CHECK (step IN (1, 2)),
  status        text        NOT NULL DEFAULT 'ready'
                CHECK (status IN ('ready', 'validated', 'sending', 'sent', 'discarded', 'expired', 'failed')),
  outcome       text        CHECK (outcome IN ('replied', 'bounced', 'complained')),
  -- Les corrections de l'operateur (MAIL-4) : le nom de l'entreprise tel qu'on
  -- l'ecrit, et l'objet. NULL : ceux du gabarit.
  company_label text        CHECK (company_label IS NULL OR length(company_label) BETWEEN 1 AND 120),
  subject_label text        CHECK (subject_label IS NULL OR length(subject_label) BETWEEN 1 AND 160),
  -- Le rendu valide, envoye tel quel.
  domain        text,
  subject       text,
  html          text,
  body_text     text,
  headers       jsonb,
  attempts      smallint    NOT NULL DEFAULT 0,
  error         text,
  created_at    timestamptz NOT NULL DEFAULT now(),
  validated_at  timestamptz,
  sent_at       timestamptz,
  outcome_at    timestamptz,
  updated_at    timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT lead_messages_once UNIQUE (lead_id, step),
  CONSTRAINT lead_messages_rendered CHECK (
    status NOT IN ('validated', 'sending', 'sent')
    OR (domain IS NOT NULL AND subject IS NOT NULL AND html IS NOT NULL AND body_text IS NOT NULL
        AND headers IS NOT NULL AND validated_at IS NOT NULL)
  ),
  CONSTRAINT lead_messages_sent CHECK ((status = 'sent') = (sent_at IS NOT NULL)),
  CONSTRAINT lead_messages_outcome CHECK (
    (outcome IS NULL) = (outcome_at IS NULL) AND (outcome IS NULL OR status = 'sent')
  )
);

CREATE INDEX IF NOT EXISTS idx_lead_messages_status ON public.lead_messages (status, step);
CREATE INDEX IF NOT EXISTS idx_lead_messages_sent_at ON public.lead_messages (sent_at) WHERE sent_at IS NOT NULL;

DROP TRIGGER IF EXISTS trigger_lead_messages_updated_at ON public.lead_messages;
CREATE TRIGGER trigger_lead_messages_updated_at BEFORE UPDATE ON public.lead_messages
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();

ALTER TABLE public.lead_messages ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.lead_messages FROM anon, authenticated;

-- ─── 2. Les pauses de l'envoi ────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS public.lead_sending_pauses (
  id         uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  reason     text        NOT NULL CHECK (reason IN ('manual', 'bounces', 'complaints')),
  -- Les chiffres qui l'ont declenchee : envois, rebonds, plaintes sur 30 jours.
  figures    jsonb,
  started_at timestamptz NOT NULL DEFAULT now(),
  ended_at   timestamptz,
  CONSTRAINT lead_sending_pauses_order CHECK (ended_at IS NULL OR ended_at >= started_at)
);

-- Une seule pause ouverte : deux retours de Brevo au meme instant n'en ouvrent pas deux.
CREATE UNIQUE INDEX IF NOT EXISTS lead_sending_pauses_one_open ON public.lead_sending_pauses ((true)) WHERE ended_at IS NULL;

ALTER TABLE public.lead_sending_pauses ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.lead_sending_pauses FROM anon, authenticated;

-- ─── 3. La preparation de la nuit ────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.lead_prepare_messages(p_today date)
RETURNS TABLE (first_ready integer, reminders_ready integer, expired integer, reset integer)
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  n_expired integer;
  n_reset integer;
  n_first integer;
  n_reminders integer;
BEGIN
  -- Ce qui ne peut plus partir : prospect desinscrit ou sans adresse, premier
  -- e-mail hors de sa fenetre (R6), relance d'un premier e-mail qui a eu un
  -- retour (R7 : une reponse arrete la sequence).
  UPDATE lead_messages AS m
     SET status = 'expired'
    FROM leads AS l
   WHERE l.id = m.lead_id
     AND m.status IN ('ready', 'validated')
     AND (l.email IS NULL
          OR l.opposed_at IS NOT NULL
          OR (m.step = 1 AND l.contact_until < p_today)
          OR (m.step = 2 AND EXISTS (
                SELECT 1 FROM lead_messages AS f
                 WHERE f.lead_id = m.lead_id AND f.step = 1 AND f.outcome IS NOT NULL)));
  GET DIAGNOSTICS n_expired = ROW_COUNT;

  -- Un e-mail valide pour un autre site que celui du prospect (la
  -- qualification en a retenu un autre depuis) revient a l'operateur.
  UPDATE lead_messages AS m
     SET status = 'ready', domain = NULL, subject = NULL, html = NULL, body_text = NULL,
         headers = NULL, validated_at = NULL
    FROM leads AS l
   WHERE l.id = m.lead_id
     AND m.status = 'validated'
     AND m.domain IS DISTINCT FROM l.domain;
  GET DIAGNOSTICS n_reset = ROW_COUNT;

  -- Le premier e-mail : une adresse, l'audit du site retenu, la fenetre ouverte.
  INSERT INTO lead_messages (lead_id, step)
  SELECT l.id, 1
    FROM leads AS l
    JOIN lead_audits AS a ON a.lead_id = l.id AND a.domain = l.domain
   WHERE l.email IS NOT NULL
     AND l.opposed_at IS NULL
     AND l.contact_from <= p_today
     AND l.contact_until >= p_today
  ON CONFLICT (lead_id, step) DO NOTHING;
  GET DIAGNOSTICS n_first = ROW_COUNT;

  -- La relance : a J+6 du premier envoi, sans retour, et pas plus de deux
  -- semaines apres (une relance tardive n'en est plus une).
  INSERT INTO lead_messages (lead_id, step)
  SELECT f.lead_id, 2
    FROM lead_messages AS f
    JOIN leads AS l ON l.id = f.lead_id
   WHERE f.step = 1
     AND f.status = 'sent'
     AND f.outcome IS NULL
     AND (f.sent_at AT TIME ZONE 'Europe/Paris')::date BETWEEN p_today - 20 AND p_today - 6
     AND l.email IS NOT NULL
     AND l.opposed_at IS NULL
  ON CONFLICT (lead_id, step) DO NOTHING;
  GET DIAGNOSTICS n_reminders = ROW_COUNT;

  RETURN QUERY SELECT n_first, n_reminders, n_expired, n_reset;
END
$$;

-- ─── 4. Ce qu'une passe peut envoyer ─────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.lead_messages_to_send(p_today date, p_limit integer)
RETURNS TABLE (
  id uuid, lead_id uuid, step smallint, siren text, email text, domain text,
  subject text, html text, body_text text, headers jsonb
)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
  SELECT m.id, m.lead_id, m.step, l.siren, l.email, l.domain, m.subject, m.html, m.body_text, m.headers
    FROM lead_messages AS m
    JOIN leads AS l ON l.id = m.lead_id
   WHERE m.status = 'validated'
     AND l.email IS NOT NULL
     AND l.opposed_at IS NULL
     AND m.domain = l.domain
     AND (m.step = 2 OR l.contact_until >= p_today)
     -- R7 : une reponse, un rebond ou une plainte au premier arrete la sequence,
     -- meme avant que la nuit n'expire la relance.
     AND NOT EXISTS (
       SELECT 1 FROM lead_messages AS f
        WHERE f.lead_id = m.lead_id AND f.step < m.step AND f.outcome IS NOT NULL)
   -- Les relances d'abord (elles ont une date), puis le meilleur score (R2b).
   ORDER BY m.step DESC, l.score DESC, m.validated_at, m.id
   LIMIT least(greatest(p_limit, 0), 1000);
$$;

-- ─── 5. Les envois et leurs retours ──────────────────────────────────────────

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
         count(*) FILTER (WHERE sent_at >= p_since AND outcome = 'replied')::integer,
         min(sent_at)
    FROM lead_messages
   WHERE sent_at IS NOT NULL;
$$;

-- ─── 6. La file de l'operateur ───────────────────────────────────────────────

-- Une page de la file : « ready » (a valider), « validated » (en attente
-- d'envoi), « sent » (envoyes, et ceux qui n'ont pas pu partir). `total` : le
-- nombre de lignes de la vue, pour la pagination.
CREATE OR REPLACE FUNCTION public.lead_message_queue(p_view text, p_offset integer, p_limit integer)
RETURNS TABLE (
  id uuid, step smallint, status text, outcome text, company_label text, subject_label text,
  subject text, body_text text, error text, validated_at timestamptz, sent_at timestamptz, outcome_at timestamptz,
  lead_id uuid, domain text, match text, site_class text, email text, email_page text, score smallint,
  contact_until date, name text, city text, activity text, created_on date,
  audit_token text, unsubscribe_token text, report jsonb, total bigint
)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
  SELECT m.id, m.step, m.status, m.outcome, m.company_label, m.subject_label,
         m.subject, m.body_text, m.error, m.validated_at, m.sent_at, m.outcome_at,
         l.id, l.domain, l.match, l.site_class, l.email, l.email_page, l.score,
         l.contact_until, c.name, c.city, c.activity, c.created_on,
         a.token, a.unsubscribe_token, a.report, count(*) OVER ()
    FROM lead_messages AS m
    JOIN leads AS l ON l.id = m.lead_id
    JOIN lead_companies AS c ON c.siren = l.siren
    LEFT JOIN lead_audits AS a ON a.lead_id = l.id
   WHERE CASE p_view
           WHEN 'ready' THEN m.status = 'ready'
           WHEN 'validated' THEN m.status IN ('validated', 'sending')
           WHEN 'sent' THEN m.status IN ('sent', 'failed')
           ELSE false
         END
   ORDER BY
     CASE WHEN p_view = 'ready' THEN m.step END DESC,
     CASE WHEN p_view = 'ready' THEN l.score END DESC,
     CASE WHEN p_view = 'validated' THEN m.validated_at END,
     CASE WHEN p_view = 'sent' THEN coalesce(m.sent_at, m.updated_at) END DESC,
     m.created_at, m.id
  OFFSET greatest(p_offset, 0)
   LIMIT least(greatest(p_limit, 0), 100);
$$;

CREATE OR REPLACE FUNCTION public.lead_message_counts()
RETURNS TABLE (ready integer, validated integer, sent integer)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
  SELECT count(*) FILTER (WHERE status = 'ready')::integer,
         count(*) FILTER (WHERE status IN ('validated', 'sending'))::integer,
         count(*) FILTER (WHERE status IN ('sent', 'failed'))::integer
    FROM lead_messages;
$$;

REVOKE ALL ON FUNCTION public.lead_message_queue(text, integer, integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.lead_message_queue(text, integer, integer) FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.lead_message_queue(text, integer, integer) TO service_role;

REVOKE ALL ON FUNCTION public.lead_message_counts() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.lead_message_counts() FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.lead_message_counts() TO service_role;

REVOKE ALL ON FUNCTION public.lead_prepare_messages(date) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.lead_prepare_messages(date) FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.lead_prepare_messages(date) TO service_role;

REVOKE ALL ON FUNCTION public.lead_messages_to_send(date, integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.lead_messages_to_send(date, integer) FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.lead_messages_to_send(date, integer) TO service_role;

REVOKE ALL ON FUNCTION public.lead_sending_figures(timestamptz) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.lead_sending_figures(timestamptz) FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.lead_sending_figures(timestamptz) TO service_role;
