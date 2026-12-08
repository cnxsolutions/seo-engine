-- ─────────────────────────────────────────────────────────────────────────────
-- 030 — Le moteur de recherche entre dans la clé du cache SERP (L12a, SERP-2)
-- docs/cadrage.md § 3.10, § 4.9
-- ─────────────────────────────────────────────────────────────────────────────
--
-- POURQUOI CETTE MIGRATION EXISTE.
--
-- Jusqu'ici le moteur ne lisait que Google : une ligne de `serp_snapshots` par
-- requête et par langue suffisait. Depuis le L12a, chaque page lit aussi la page
-- de résultats de Bing sur son mot-clé (décision 36). Les deux moteurs répondent
-- différemment à la même requête : sans le moteur dans la clé, la lecture de
-- Bing écraserait celle de Google, et la suivante relirait (et repaierait) ce
-- que le cache devait garder sept jours.
--
-- Deux gestes :
--   1. une colonne `engine`, 'google' par défaut : les lignes existantes sont
--      toutes des lectures Google et le restent ;
--   2. l'index unique `idx_serp_snapshots_query_locale` redéfini sur
--      (query, locale, engine). `lib/serp/cache.ts` fait son upsert sur ces
--      trois colonnes : sans cet index, chaque écriture échoue.
--
-- LE NOM DE L'INDEX NE CHANGE PAS, exprès. La 011 le crée avec
-- `CREATE UNIQUE INDEX IF NOT EXISTS idx_serp_snapshots_query_locale` sur
-- (query, locale). Sous un autre nom, un rejeu de la 011 (db/migrations.db.test.ts
-- rejoue chaque fichier) recréerait l'ancien index, et échouerait dès qu'une
-- requête a une lecture Google ET une lecture Bing. Sous ce nom, il ne fait rien.
--
-- RLS : déjà activée sur la table (021), sans politique. Rien à changer.
-- Idempotente et rejouable : l'index n'est reconstruit que s'il lui manque
-- encore la colonne `engine`.

ALTER TABLE public.serp_snapshots
  ADD COLUMN IF NOT EXISTS engine text NOT NULL DEFAULT 'google';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'serp_snapshots_engine_check'
  ) THEN
    ALTER TABLE public.serp_snapshots
      ADD CONSTRAINT serp_snapshots_engine_check CHECK (engine IN ('google', 'bing'));
  END IF;
END $$;

COMMENT ON COLUMN public.serp_snapshots.engine IS
    'Moteur lu : google ou bing (migration 030). Fait partie de la clé du cache avec query et locale.';

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_indexes
    WHERE schemaname = 'public'
      AND indexname = 'idx_serp_snapshots_query_locale'
      AND indexdef NOT LIKE '%engine%'
  ) THEN
    DROP INDEX public.idx_serp_snapshots_query_locale;
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS idx_serp_snapshots_query_locale
    ON public.serp_snapshots (query, locale, engine);
