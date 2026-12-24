-- ─────────────────────────────────────────────────────────────────────────────
-- 048 — Ce que chaque sujet a rapporté (M6)
-- docs/cadrage-mots-cles.md MES-1, MES-4
-- ─────────────────────────────────────────────────────────────────────────────
--
--   1. `page_address_key` : une adresse de Search Console et une adresse publiée
--      désignent la même page. Même règle que `normalizePageUrl`
--      (lib/google/performance.ts), comparée par db/subject-results.db.test.ts.
--      Sur deux sites de production, aucune ou presque aucune ligne ne se
--      retrouvait à l'identique (« www », barre finale).
--   2. Une page garde le sujet dont elle est née (`generations.subject_id`),
--      posé par déclencheur quand son créneau la désigne. Le créneau, lui, change
--      de page après un refus, et rend son sujet au cycle suivant : sans cette
--      colonne, un échec ne se compterait pour personne.
--   3. `engine_published_pages` : les pages en ligne du moteur, et le dernier jour
--      que Search Console rapporte pour leur site.
--      `engine_page_searches` : leurs lignes Search Console depuis leur
--      publication, 180 jours au plus. Ce qui précède est à une autre page.
--   4. `page_method_report` : avant / après. Les pages nées d'un sujet validé et
--      les autres, jugées au même âge, leurs 30 premiers jours.
--
-- Droits : vues en security_invoker, retirées à `anon` et `authenticated` ;
-- fonctions exécutables avec la clé de service seulement. La clé de service
-- garde `page_address_key` : l'index l'appelle à chaque ligne synchronisée.
--
-- Idempotente : IF NOT EXISTS, CREATE OR REPLACE, DROP TRIGGER IF EXISTS.
-- S'applique à toute heure, AVANT le merge de M6 et après la 047.

-- ─── 1. La même page des deux côtés ─────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.page_address_key(p_url text)
RETURNS text
LANGUAGE sql
IMMUTABLE
PARALLEL SAFE
SET search_path = pg_catalog
AS $$
  SELECT lower(regexp_replace(regexp_replace(regexp_replace(regexp_replace(
           btrim(p_url), '^https?://', '', 'i'), '^www\.', '', 'i'), '[?#].*$', ''), '/+$', ''));
$$;

CREATE INDEX IF NOT EXISTS gsc_performance_address_idx
  ON public.gsc_performance (site_id, public.page_address_key(page_url), date);

-- ─── 2. Une page garde le sujet dont elle est née ───────────────────────────

ALTER TABLE public.generations
  ADD COLUMN IF NOT EXISTS subject_id uuid REFERENCES public.keyword_subjects (id) ON DELETE SET NULL;

COMMENT ON COLUMN public.generations.subject_id IS
  'Le sujet validé dont cette page est née (M6), qu''elle ait été publiée ou refusée ; vide avant M5 et pour une demande de client sans sujet.';

CREATE INDEX IF NOT EXISTS generations_subject_idx
  ON public.generations (subject_id) WHERE subject_id IS NOT NULL;

CREATE OR REPLACE FUNCTION public.generation_keeps_subject()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  UPDATE generations SET subject_id = NEW.subject_id
   WHERE id = NEW.generation_id AND subject_id IS DISTINCT FROM NEW.subject_id;
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS editorial_calendar_generation ON public.editorial_calendar;
CREATE TRIGGER editorial_calendar_generation
  AFTER INSERT OR UPDATE OF generation_id ON public.editorial_calendar
  FOR EACH ROW WHEN (NEW.generation_id IS NOT NULL AND NEW.subject_id IS NOT NULL)
  EXECUTE FUNCTION public.generation_keeps_subject();

-- ─── 3. Les pages en ligne, et ce que Google en a montré ────────────────────

CREATE OR REPLACE VIEW public.engine_published_pages WITH (security_invoker = true) AS
SELECT page.id AS generation_id,
       page.site_id,
       page.subject_id,
       page_address_key(page.published_url) AS address,
       (coalesce(page.published_at, page.updated_at) AT TIME ZONE 'UTC')::date AS published_on,
       (SELECT max(measured.date) FROM gsc_performance measured WHERE measured.site_id = page.site_id) AS data_until
  FROM generations page
 WHERE page.status = 'published' AND page.published_url IS NOT NULL;

CREATE OR REPLACE VIEW public.engine_page_searches WITH (security_invoker = true) AS
SELECT search.id,
       page.generation_id,
       search.date,
       search.page_url,
       search.query,
       coalesce(search.clicks, 0) AS clicks,
       coalesce(search.impressions, 0) AS impressions,
       coalesce(search.position, 0) AS position
  FROM engine_published_pages page
  JOIN gsc_performance search
    ON search.site_id = page.site_id
   AND page_address_key(search.page_url) = page.address
   AND search.date >= page.published_on
   AND search.date < page.published_on + 180;

REVOKE ALL ON public.engine_published_pages, public.engine_page_searches FROM anon, authenticated;
GRANT SELECT ON public.engine_published_pages, public.engine_page_searches TO service_role;

-- ─── 4. Avant / après ───────────────────────────────────────────────────────
--
-- Deux lignes, toujours : les pages sans sujet validé, puis celles qui en ont un.
-- `measured` : en ligne depuis 30 jours de données au moins ; `shown` : parmi
-- elles, celles que Google a montrées au moins une fois dans ces 30 jours.

CREATE OR REPLACE FUNCTION public.page_method_report()
RETURNS TABLE (
  from_subject boolean, written integer, published integer, refused integer, failed integer,
  measured integer, shown integer, impressions integer, clicks integer)
LANGUAGE sql
STABLE
SET search_path = public, pg_temp
AS $$
  WITH first_month AS (
    SELECT page.generation_id, page.subject_id,
           coalesce(sum(search.impressions), 0) AS impressions,
           coalesce(sum(search.clicks), 0) AS clicks
      FROM engine_published_pages page
      LEFT JOIN engine_page_searches search
        ON search.generation_id = page.generation_id AND search.date < page.published_on + 30
     WHERE page.data_until >= page.published_on + 29
     GROUP BY page.generation_id, page.subject_id
  )
  SELECT method.from_subject,
         attempts.written, attempts.published, attempts.refused, attempts.failed,
         results.measured, results.shown, results.impressions, results.clicks
    FROM (VALUES (false), (true)) AS method (from_subject)
    CROSS JOIN LATERAL (
      SELECT count(*)::integer AS written,
             (count(*) FILTER (WHERE status = 'published'))::integer AS published,
             (count(*) FILTER (WHERE status = 'rejected'))::integer AS refused,
             (count(*) FILTER (WHERE status = 'failed'))::integer AS failed
        FROM generations
       WHERE (subject_id IS NOT NULL) = method.from_subject
         AND status NOT IN ('pending', 'generating')
    ) AS attempts
    CROSS JOIN LATERAL (
      SELECT count(*)::integer AS measured,
             (count(*) FILTER (WHERE first_month.impressions > 0))::integer AS shown,
             coalesce(sum(first_month.impressions), 0)::integer AS impressions,
             coalesce(sum(first_month.clicks), 0)::integer AS clicks
        FROM first_month
       WHERE (first_month.subject_id IS NOT NULL) = method.from_subject
    ) AS results
   ORDER BY method.from_subject;
$$;

REVOKE ALL ON FUNCTION public.page_address_key(text)       FROM public, anon, authenticated;
REVOKE ALL ON FUNCTION public.generation_keeps_subject()   FROM public, anon, authenticated;
REVOKE ALL ON FUNCTION public.page_method_report()         FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.page_address_key(text)    TO service_role;
GRANT EXECUTE ON FUNCTION public.generation_keeps_subject() TO service_role;
GRANT EXECUTE ON FUNCTION public.page_method_report()      TO service_role;
