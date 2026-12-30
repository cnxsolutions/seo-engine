-- ─────────────────────────────────────────────────────────────────────────────
-- 055 — Prospection : le suivi répond vite
-- docs/cadrage-leads.md § P9h
-- ─────────────────────────────────────────────────────────────────────────────
--
-- Le 30/12/2026, l'onglet « Suivi » mettait plus de 8 secondes à répondre avec
-- 11 945 entreprises, et la base coupait la requête. Quatre cinquièmes du temps
-- passaient dans `lead_activity_group` et `lead_region` (039) : écrites en SQL
-- avec un `search_path` fixé, PostgreSQL les prépare à chaque ligne. En PL/pgSQL,
-- il ne les prépare qu'une fois. Mêmes noms, mêmes règles, mêmes réponses.
--
-- Idempotente : CREATE OR REPLACE garde les droits de 039 (EXECUTE à la seule clé
-- de service). S'applique à toute heure, avant ou après le merge : le code ne
-- change pas.

-- `43.22A` → 'btp'. NULL ou illisible → 'autre'. Les clés sont celles des
-- libellés de lib/leads/labels.ts (vérifié par db/lead-tracking.db.test.ts).
CREATE OR REPLACE FUNCTION public.lead_activity_group(p_activity text)
RETURNS text
LANGUAGE plpgsql
IMMUTABLE
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  d integer := substring(p_activity FROM '^([0-9]{2})')::integer;
BEGIN
  RETURN CASE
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
         END;
END
$$;

-- La commune Insee (`2A004`, `97411`, `75056`), à défaut le code postal.
-- → le code Insee de la région ; 'autre' pour une collectivité d'outre-mer ou
-- une adresse illisible.
CREATE OR REPLACE FUNCTION public.lead_region(p_city_code text, p_postal_code text)
RETURNS text
LANGUAGE plpgsql
IMMUTABLE
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  dep text := CASE
               WHEN p_city_code ~ '^97[0-9]{3}$' THEN substr(p_city_code, 1, 3)
               WHEN p_city_code ~ '^(2A|2B|[0-9]{2})[0-9]{3}$' THEN substr(p_city_code, 1, 2)
               WHEN p_postal_code ~ '^97[0-9]{3}$' THEN substr(p_postal_code, 1, 3)
               -- La Corse en code postal : 200xx et 201xx en Corse-du-Sud, le reste en Haute-Corse.
               WHEN p_postal_code ~ '^20[01][0-9]{2}$' THEN '2A'
               WHEN p_postal_code ~ '^20[2-9][0-9]{2}$' THEN '2B'
               WHEN p_postal_code ~ '^[0-9]{5}$' THEN substr(p_postal_code, 1, 2)
             END;
BEGIN
  RETURN CASE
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
         END;
END
$$;
