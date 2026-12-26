-- ─────────────────────────────────────────────────────────────────────────────
-- 049 — Les fiches Google, lues et tenues par le navigateur du serveur
-- docs/cadrage-fiches-google.md, lots F1 à F4 : un seul script pour les quatre.
-- ─────────────────────────────────────────────────────────────────────────────
--
--   1. `gbp_profiles` devient la liste des fiches du compte Google : une ligne par
--      fiche, reliée ou non à un site (`site_id` vide). Elle était vide : l'accès
--      à l'API n'a jamais été accordé, et plus rien ne l'attend.
--   2. `gbp_measures` : une lecture par jour au plus, jamais écrasée par la
--      suivante. Une valeur que Google n'a pas montrée reste vide, jamais zéro.
--   3. `gbp_reviews` : un avis, une ligne. Il porte le nom d'une personne : il
--      s'efface avec le site.
--   4. `local_keywords`, `local_rankings` : les mots-clés suivis sur Google Maps
--      (10 par fiche au plus) et leur place, semaine après semaine.
--   5. `gbp_posts` : un post appartient à une fiche, il se relit avant de partir,
--      et la base refuse deux envois en cours sur la même fiche.
--
-- Droits : RLS sans politique, tables retirées à `anon` et `authenticated` ;
-- fonctions exécutables avec la clé de service seulement.
--
-- Idempotente : IF NOT EXISTS, CREATE OR REPLACE, contraintes retirées puis
-- reposées. S'applique à toute heure, AVANT le merge de F1.

-- ─── 1. Les fiches du compte ────────────────────────────────────────────────

ALTER TABLE public.gbp_profiles
  ADD COLUMN IF NOT EXISTS listing text,
  ADD COLUMN IF NOT EXISTS feature text,
  ADD COLUMN IF NOT EXISTS address_line text,
  ADD COLUMN IF NOT EXISTS verified boolean,
  ADD COLUMN IF NOT EXISTS listed_at timestamptz,
  ADD COLUMN IF NOT EXISTS read_tried_at timestamptz,
  ADD COLUMN IF NOT EXISTS read_outcome text,
  ADD COLUMN IF NOT EXISTS read_detail text,
  ADD COLUMN IF NOT EXISTS ranked_tried_at timestamptz,
  ADD COLUMN IF NOT EXISTS ranked_outcome text,
  ADD COLUMN IF NOT EXISTS ranked_detail text,
  ADD COLUMN IF NOT EXISTS search_area text,
  ADD COLUMN IF NOT EXISTS search_lat double precision,
  ADD COLUMN IF NOT EXISTS search_lng double precision,
  ADD COLUMN IF NOT EXISTS posting text NOT NULL DEFAULT 'off',
  ADD COLUMN IF NOT EXISTS posting_every_days integer NOT NULL DEFAULT 7;

ALTER TABLE public.gbp_profiles DROP CONSTRAINT IF EXISTS gbp_profiles_listing_key;
ALTER TABLE public.gbp_profiles ADD CONSTRAINT gbp_profiles_listing_key UNIQUE (listing);

ALTER TABLE public.gbp_profiles DROP CONSTRAINT IF EXISTS gbp_profiles_numbers_check;
ALTER TABLE public.gbp_profiles ADD CONSTRAINT gbp_profiles_numbers_check
  CHECK (listing ~ '^[0-9]{5,25}$' AND feature ~ '^[0-9]{5,25}$');

ALTER TABLE public.gbp_profiles DROP CONSTRAINT IF EXISTS gbp_profiles_posting_check;
ALTER TABLE public.gbp_profiles ADD CONSTRAINT gbp_profiles_posting_check
  CHECK (posting IN ('off', 'review', 'auto') AND posting_every_days BETWEEN 3 AND 30);

ALTER TABLE public.gbp_profiles DROP CONSTRAINT IF EXISTS gbp_profiles_search_point_check;
ALTER TABLE public.gbp_profiles ADD CONSTRAINT gbp_profiles_search_point_check
  CHECK ((search_lat IS NULL) = (search_lng IS NULL)
         AND (search_lat IS NULL OR (search_lat BETWEEN -90 AND 90 AND search_lng BETWEEN -180 AND 180)));

COMMENT ON COLUMN public.gbp_profiles.listing IS 'Le numéro de la fiche dans les adresses de ses écrans (business.google.com/n/<numéro>).';
COMMENT ON COLUMN public.gbp_profiles.feature IS 'Son numéro sur Google Maps (fid) : la fiche se reconnaît à lui dans une liste de résultats, jamais à son nom.';
COMMENT ON COLUMN public.gbp_profiles.listed_at IS 'La dernière fois que le compte Google l''a montrée.';
COMMENT ON COLUMN public.gbp_profiles.last_synced_at IS 'La dernière lecture réussie ; read_tried_at, read_outcome et read_detail disent la dernière tentative.';
COMMENT ON COLUMN public.gbp_profiles.ranked_tried_at IS 'La dernière tentative de mesure de sa place sur Maps, et ce qu''elle a donné (ranked_outcome, ranked_detail).';
COMMENT ON COLUMN public.gbp_profiles.search_area IS 'La ville d''où l''on mesure sa place sur Maps, et son centre (search_lat, search_lng).';
COMMENT ON COLUMN public.gbp_profiles.posting IS 'off = aucun post ; review = relu avant de partir ; auto = part seul.';

-- Relier une fiche à un site, ou n'en garder aucune : deux écritures liées, sous
-- la contrainte « un site, une fiche » qui existait déjà.
CREATE OR REPLACE FUNCTION public.gbp_link_profile(p_site uuid, p_profile uuid)
RETURNS void
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
DECLARE
  current_site uuid;
BEGIN
  IF p_profile IS NOT NULL THEN
    SELECT site_id INTO current_site FROM gbp_profiles WHERE id = p_profile FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'fiche introuvable' USING ERRCODE = 'P0002';
    END IF;
    IF current_site IS NOT NULL AND current_site <> p_site THEN
      RAISE EXCEPTION 'fiche déjà reliée à un autre site' USING ERRCODE = '23505';
    END IF;
  END IF;
  UPDATE gbp_profiles SET site_id = NULL, posting = 'off' WHERE site_id = p_site AND id IS DISTINCT FROM p_profile;
  UPDATE gbp_profiles SET site_id = p_site WHERE id = p_profile AND site_id IS DISTINCT FROM p_site;
END;
$$;

-- ─── 2. Une lecture par jour ────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS public.gbp_measures (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id uuid NOT NULL REFERENCES public.gbp_profiles (id) ON DELETE CASCADE,
  measured_on date NOT NULL,
  rating numeric(2, 1) CHECK (rating BETWEEN 1 AND 5),
  review_count integer CHECK (review_count >= 0),
  period_from date,
  period_to date,
  views integer CHECK (views >= 0),
  views_change numeric,
  interactions integer CHECK (interactions >= 0),
  interactions_change numeric,
  calls integer CHECK (calls >= 0),
  directions integer CHECK (directions >= 0),
  website_clicks integer CHECK (website_clicks >= 0),
  months jsonb NOT NULL DEFAULT '[]'::jsonb,
  searches jsonb NOT NULL DEFAULT '[]'::jsonb,
  searches_total integer CHECK (searches_total >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (profile_id, measured_on)
);

COMMENT ON COLUMN public.gbp_measures.views_change IS 'En pour cent, par rapport à la même période un an plus tôt : l''écart que Google affiche lui-même.';
COMMENT ON COLUMN public.gbp_measures.searches IS 'Les recherches qui ont montré la fiche : [{ term, count, under }], under = « moins de count ».';

-- ─── 3. Les avis ────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS public.gbp_reviews (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id uuid NOT NULL REFERENCES public.gbp_profiles (id) ON DELETE CASCADE,
  review_key text NOT NULL,
  author text,
  rating smallint NOT NULL CHECK (rating BETWEEN 1 AND 5),
  body text,
  reviewed_on date,
  replied boolean NOT NULL DEFAULT false,
  set_aside_at timestamptz,
  first_seen_on date NOT NULL,
  last_seen_on date NOT NULL,
  UNIQUE (profile_id, review_key)
);

CREATE INDEX IF NOT EXISTS gbp_reviews_recent_idx ON public.gbp_reviews (profile_id, reviewed_on DESC);

COMMENT ON COLUMN public.gbp_reviews.reviewed_on IS 'Estimée à la première lecture : Google ne dit que « il y a 2 jours », et l''écart grandit avec le temps.';
COMMENT ON COLUMN public.gbp_reviews.set_aside_at IS 'Le propriétaire a choisi de ne pas y répondre : l''accueil ne le lui rappelle plus.';
COMMENT ON COLUMN public.gbp_reviews.last_seen_on IS 'Un avis retiré par son auteur ou par Google n''est plus vu : il ne se montre plus.';

-- Une lecture s'enregistre entière ou pas du tout.
CREATE OR REPLACE FUNCTION public.gbp_store_reading(p_profile uuid, p_day date, p_measure jsonb, p_reviews jsonb, p_now timestamptz)
RETURNS void
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  INSERT INTO gbp_measures AS kept (
    profile_id, measured_on, rating, review_count, period_from, period_to, views, views_change,
    interactions, interactions_change, calls, directions, website_clicks, months, searches, searches_total)
  SELECT p_profile, p_day, read.rating, read.review_count, read.period_from, read.period_to, read.views, read.views_change,
         read.interactions, read.interactions_change, read.calls, read.directions, read.website_clicks,
         coalesce(read.months, '[]'::jsonb), coalesce(read.searches, '[]'::jsonb), read.searches_total
    FROM jsonb_to_record(p_measure) AS read (
      rating numeric, review_count integer, period_from date, period_to date, views integer, views_change numeric,
      interactions integer, interactions_change numeric, calls integer, directions integer, website_clicks integer,
      months jsonb, searches jsonb, searches_total integer)
  ON CONFLICT (profile_id, measured_on) DO UPDATE SET
    rating = excluded.rating, review_count = excluded.review_count,
    period_from = excluded.period_from, period_to = excluded.period_to,
    views = excluded.views, views_change = excluded.views_change,
    interactions = excluded.interactions, interactions_change = excluded.interactions_change,
    calls = excluded.calls, directions = excluded.directions, website_clicks = excluded.website_clicks,
    months = excluded.months, searches = excluded.searches, searches_total = excluded.searches_total;

  INSERT INTO gbp_reviews AS kept (profile_id, review_key, author, rating, body, reviewed_on, replied, first_seen_on, last_seen_on)
  SELECT p_profile, read.review_key, read.author, read.rating, read.body, read.reviewed_on, coalesce(read.replied, false), p_day, p_day
    FROM jsonb_to_recordset(p_reviews) AS read (
      review_key text, author text, rating smallint, body text, reviewed_on date, replied boolean)
  ON CONFLICT (profile_id, review_key) DO UPDATE SET
    author = excluded.author, rating = excluded.rating, body = excluded.body, replied = excluded.replied,
    reviewed_on = coalesce(kept.reviewed_on, excluded.reviewed_on), last_seen_on = excluded.last_seen_on;

  UPDATE gbp_profiles
     SET last_synced_at = p_now, read_tried_at = p_now, read_outcome = 'ok', read_detail = NULL
   WHERE id = p_profile;
END;
$$;

-- ─── 4. La place sur Google Maps ────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS public.local_keywords (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id uuid NOT NULL REFERENCES public.gbp_profiles (id) ON DELETE CASCADE,
  keyword text NOT NULL,
  keyword_key text NOT NULL,
  service text,
  source text NOT NULL DEFAULT 'tool' CHECK (source IN ('tool', 'owner')),
  tracked boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (profile_id, keyword_key)
);

CREATE TABLE IF NOT EXISTS public.local_rankings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  keyword_id uuid NOT NULL REFERENCES public.local_keywords (id) ON DELETE CASCADE,
  measured_on date NOT NULL,
  outcome text NOT NULL CHECK (outcome IN ('found', 'absent', 'unreadable')),
  rank integer CHECK (rank >= 1),
  results_read integer NOT NULL DEFAULT 0 CHECK (results_read >= 0),
  leaders jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (keyword_id, measured_on),
  CONSTRAINT local_rankings_found_has_rank CHECK ((outcome = 'found') = (rank IS NOT NULL))
);

COMMENT ON TABLE public.local_rankings IS
  'La place d''une fiche sur Google Maps, vue sans compte depuis le centre de sa ville. absent = pas dans les résultats lus (results_read) ; unreadable = rien lu, ce n''est pas une place.';

-- Les mots-clés proposés remplacent les anciens que personne ne suit ni n'a suivis.
CREATE OR REPLACE FUNCTION public.local_store_keywords(p_profile uuid, p_keywords jsonb)
RETURNS void
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  PERFORM 1 FROM gbp_profiles WHERE id = p_profile FOR UPDATE;
  DELETE FROM local_keywords old
   WHERE old.profile_id = p_profile AND NOT old.tracked AND old.source = 'tool'
     AND NOT EXISTS (SELECT 1 FROM local_rankings WHERE keyword_id = old.id);
  INSERT INTO local_keywords AS kept (profile_id, keyword, keyword_key, service, source)
  SELECT p_profile, read.keyword, read.keyword_key, read.service, coalesce(read.source, 'tool')
    FROM jsonb_to_recordset(p_keywords) AS read (keyword text, keyword_key text, service text, source text)
  ON CONFLICT (profile_id, keyword_key) DO UPDATE SET service = coalesce(excluded.service, kept.service);
END;
$$;

-- Le choix entier, en une fois : dix au plus, comptés sous verrou.
CREATE OR REPLACE FUNCTION public.local_track_keywords(p_profile uuid, p_keywords uuid[])
RETURNS integer
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
DECLARE
  chosen integer;
BEGIN
  PERFORM 1 FROM gbp_profiles WHERE id = p_profile FOR UPDATE;
  UPDATE local_keywords SET tracked = (id = ANY (p_keywords)) WHERE profile_id = p_profile;
  SELECT count(*) INTO chosen FROM local_keywords WHERE profile_id = p_profile AND tracked;
  IF chosen > 10 THEN
    RAISE EXCEPTION 'dix mots-clés au plus par fiche' USING ERRCODE = '23514';
  END IF;
  RETURN chosen;
END;
$$;

-- ─── 5. Les posts ───────────────────────────────────────────────────────────

ALTER TABLE public.gbp_posts
  ADD COLUMN IF NOT EXISTS profile_id uuid REFERENCES public.gbp_profiles (id) ON DELETE CASCADE,
  ADD COLUMN IF NOT EXISTS approved_at timestamptz,
  ADD COLUMN IF NOT EXISTS sending_at timestamptz;

CREATE INDEX IF NOT EXISTS gbp_posts_profile_idx ON public.gbp_posts (profile_id, created_at DESC);

ALTER TABLE public.gbp_posts DROP CONSTRAINT IF EXISTS gbp_posts_status_check;
ALTER TABLE public.gbp_posts ADD CONSTRAINT gbp_posts_status_check CHECK (status IN (
  'pending', 'generating', 'generated', 'publishing', 'published', 'rejected', 'failed', 'incertain', 'discarded'));

-- Une fiche sans page écrite par l'outil peut aussi parler : le post mène alors à
-- une page du site, ou fait appeler l'établissement.
ALTER TABLE public.gbp_posts DROP CONSTRAINT IF EXISTS gbp_posts_engine_needs_link;
ALTER TABLE public.gbp_posts ADD CONSTRAINT gbp_posts_engine_needs_link CHECK (
  source = 'remote'
  OR status IN ('pending', 'generating', 'rejected', 'failed', 'discarded')
  OR linked_generation_id IS NOT NULL
  OR cta_action_type IS NOT NULL);

-- Un post ne part jamais deux fois : tant qu'un envoi est en cours, ou qu'on ne
-- sait pas s'il a abouti, la base refuse le suivant sur la même fiche.
CREATE UNIQUE INDEX IF NOT EXISTS gbp_posts_one_sending_key
  ON public.gbp_posts (profile_id) WHERE source = 'engine' AND status IN ('publishing', 'incertain');

COMMENT ON COLUMN public.gbp_posts.approved_at IS 'Relu et accepté, par le propriétaire ou parce que sa fiche publie seule. Sans elle, rien ne part.';
COMMENT ON COLUMN public.gbp_posts.sending_at IS 'Posée AVANT le clic : un envoi interrompu se voit, et ne se rejoue jamais à l''aveugle.';

-- ─── Droits ─────────────────────────────────────────────────────────────────

ALTER TABLE public.gbp_measures   ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.gbp_reviews    ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.local_keywords ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.local_rankings ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.gbp_profiles, public.gbp_posts, public.gbp_measures, public.gbp_reviews,
  public.local_keywords, public.local_rankings FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.gbp_profiles, public.gbp_posts, public.gbp_measures, public.gbp_reviews,
  public.local_keywords, public.local_rankings TO service_role;

REVOKE ALL ON FUNCTION public.gbp_link_profile(uuid, uuid) FROM public, anon, authenticated;
REVOKE ALL ON FUNCTION public.gbp_store_reading(uuid, date, jsonb, jsonb, timestamptz) FROM public, anon, authenticated;
REVOKE ALL ON FUNCTION public.local_store_keywords(uuid, jsonb) FROM public, anon, authenticated;
REVOKE ALL ON FUNCTION public.local_track_keywords(uuid, uuid[]) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.gbp_link_profile(uuid, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.gbp_store_reading(uuid, date, jsonb, jsonb, timestamptz) TO service_role;
GRANT EXECUTE ON FUNCTION public.local_store_keywords(uuid, jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.local_track_keywords(uuid, uuid[]) TO service_role;
