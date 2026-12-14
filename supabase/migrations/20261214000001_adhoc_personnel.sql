-- ==============================================================================
-- MIGRASI DATA PENGAWAS ADHOC 2024 (PEMILU 2024 & PEMILIHAN 2024)
-- Migration: 20261214000001_adhoc_personnel.sql
--
-- Pengelompokan tegas per Event & Sheet asli:
--   1. PEMILU_2024    -> KECAMATAN | KELURAHANDESA
--   2. PEMILIHAN_2024 -> PANWASCAM | PKD | PTPS
--
-- Keamanan 3 lapis:
--   - Tabel utama api.adhoc_personnel menyimpan seluruh kolom (termasuk PII untuk Admin Lokal)
--   - View publik api.adhoc_public mengekspos HANYA kolom non-PII (tanpa NIK, TTL, HP, Email, Alamat rumah)
--   - RLS + column-level GRANT membatasi role anon hanya ke baris is_published = true & deleted_at IS NULL
-- ==============================================================================

CREATE SCHEMA IF NOT EXISTS api;
CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- 1. Tabel api.adhoc_personnel
CREATE TABLE IF NOT EXISTS api.adhoc_personnel (
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  source_key           text UNIQUE,
  election_type        text NOT NULL CHECK (election_type IN ('PEMILU_2024', 'PEMILIHAN_2024')),
  sheet_group          text NOT NULL CHECK (sheet_group IN ('KECAMATAN', 'KELURAHANDESA', 'PANWASCAM', 'PKD', 'PTPS')),
  province             text NOT NULL DEFAULT 'Sulawesi Selatan',
  district             text NOT NULL,
  subdistrict          text,
  village              text,
  tps_number           text,
  name                 text NOT NULL,
  gender               text CHECK (gender IN ('L', 'P')),
  religion             text,
  nik                  text,        -- PII ketat: hanya internal Admin Lokal
  birth_info           text,        -- PII ketat: hanya internal Admin Lokal
  phone                text,        -- PII: hanya internal Admin Lokal
  email                text,        -- PII: hanya internal Admin Lokal
  address              text,        -- PII: alamat rumah pribadi, hanya internal Admin Lokal
  election_experience  text,
  org_experience       text,
  is_published         boolean NOT NULL DEFAULT true,
  version              integer NOT NULL DEFAULT 1,
  created_at           timestamptz NOT NULL DEFAULT now(),
  updated_at           timestamptz NOT NULL DEFAULT now(),
  deleted_at           timestamptz
);

-- 2. Trigger updated_at & bump_version (menggunakan fungsi eksisting di schema api)
DROP TRIGGER IF EXISTS trg_adhoc_updated_at ON api.adhoc_personnel;
CREATE TRIGGER trg_adhoc_updated_at
  BEFORE UPDATE ON api.adhoc_personnel
  FOR EACH ROW EXECUTE FUNCTION api.set_updated_at();

DROP TRIGGER IF EXISTS trg_adhoc_bump_version ON api.adhoc_personnel;
CREATE TRIGGER trg_adhoc_bump_version
  BEFORE UPDATE ON api.adhoc_personnel
  FOR EACH ROW EXECUTE FUNCTION api.bump_version();

-- 3. Indeks kinerja untuk 15.000+ baris
CREATE INDEX IF NOT EXISTS idx_adhoc_event_group
  ON api.adhoc_personnel (election_type, sheet_group)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_adhoc_district_sub
  ON api.adhoc_personnel (district, subdistrict)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_adhoc_published_active
  ON api.adhoc_personnel (is_published, election_type, sheet_group, district)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_adhoc_name_trgm
  ON api.adhoc_personnel USING gin (name gin_trgm_ops);

CREATE INDEX IF NOT EXISTS idx_adhoc_village_trgm
  ON api.adhoc_personnel USING gin (village gin_trgm_ops);

-- 4. View Proyeksi Publik (Zero PII: TANPA nik, birth_info, phone, email, address)
DROP VIEW IF EXISTS api.adhoc_public;
CREATE VIEW api.adhoc_public WITH (security_invoker = true) AS
  SELECT
    id,
    election_type,
    sheet_group,
    province,
    district,
    subdistrict,
    village,
    tps_number,
    name,
    gender,
    religion,
    election_experience,
    org_experience,
    updated_at
  FROM api.adhoc_personnel
  WHERE is_published AND deleted_at IS NULL;

-- 5. RLS & Column-Level Grants untuk role anon (read-only non-PII)
ALTER TABLE api.adhoc_personnel ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON api.adhoc_personnel FROM anon, authenticated;
GRANT USAGE ON SCHEMA api TO anon, authenticated;

GRANT SELECT (
  id, election_type, sheet_group, province, district, subdistrict, village, tps_number,
  name, gender, religion, election_experience, org_experience,
  is_published, deleted_at, updated_at
) ON api.adhoc_personnel TO anon, authenticated;

GRANT SELECT ON api.adhoc_public TO anon, authenticated;

DROP POLICY IF EXISTS "anon reads published adhoc" ON api.adhoc_personnel;
CREATE POLICY "anon reads published adhoc" ON api.adhoc_personnel
  FOR SELECT TO anon, authenticated
  USING (is_published AND deleted_at IS NULL);

-- 6. RPC Ringkasan Statistik Cepat (< 5 KB per request untuk KPI, Grafik & Filter Wilayah)
CREATE OR REPLACE FUNCTION api.get_adhoc_summary(
  p_election_type text DEFAULT NULL,
  p_sheet_group   text DEFAULT NULL,
  p_district      text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY INVOKER
AS $$
  WITH base AS (
    SELECT election_type, sheet_group, district, subdistrict, gender, religion
    FROM api.adhoc_public
  ),
  filtered AS (
    SELECT *
    FROM base
    WHERE (p_election_type IS NULL OR p_election_type = '' OR election_type = p_election_type)
      AND (p_sheet_group IS NULL OR p_sheet_group = '' OR sheet_group = p_sheet_group)
      AND (p_district IS NULL OR p_district = '' OR district = p_district)
  ),
  by_group AS (
    SELECT election_type, sheet_group, COUNT(*)::integer AS count
    FROM base
    WHERE (p_district IS NULL OR p_district = '' OR district = p_district)
    GROUP BY election_type, sheet_group
    ORDER BY election_type, sheet_group
  ),
  by_district AS (
    SELECT district, COUNT(*)::integer AS count
    FROM base
    WHERE (p_election_type IS NULL OR p_election_type = '' OR election_type = p_election_type)
      AND (p_sheet_group IS NULL OR p_sheet_group = '' OR sheet_group = p_sheet_group)
    GROUP BY district
    ORDER BY count DESC, district ASC
  ),
  by_gender AS (
    SELECT COALESCE(gender, 'UNKNOWN') AS gender, COUNT(*)::integer AS count
    FROM filtered
    GROUP BY COALESCE(gender, 'UNKNOWN')
    ORDER BY count DESC
  ),
  by_subdistrict AS (
    SELECT subdistrict, COUNT(*)::integer AS count
    FROM filtered
    WHERE p_district IS NOT NULL AND p_district <> ''
      AND subdistrict IS NOT NULL AND subdistrict <> ''
    GROUP BY subdistrict
    ORDER BY subdistrict ASC
  ),
  all_districts AS (
    SELECT DISTINCT district
    FROM base
    WHERE (p_election_type IS NULL OR p_election_type = '' OR election_type = p_election_type)
      AND (p_sheet_group IS NULL OR p_sheet_group = '' OR sheet_group = p_sheet_group)
    ORDER BY district ASC
  )
  SELECT jsonb_build_object(
    'total',          (SELECT COUNT(*)::integer FROM filtered),
    'total_all',      (SELECT COUNT(*)::integer FROM base),
    'by_group',       COALESCE((SELECT jsonb_agg(jsonb_build_object('election_type', election_type, 'sheet_group', sheet_group, 'count', count)) FROM by_group), '[]'::jsonb),
    'by_district',    COALESCE((SELECT jsonb_agg(jsonb_build_object('district', district, 'count', count)) FROM by_district), '[]'::jsonb),
    'by_gender',      COALESCE((SELECT jsonb_agg(jsonb_build_object('gender', gender, 'count', count)) FROM by_gender), '[]'::jsonb),
    'districts',      COALESCE((SELECT jsonb_agg(district) FROM all_districts), '[]'::jsonb),
    'subdistricts',   COALESCE((SELECT jsonb_agg(jsonb_build_object('subdistrict', subdistrict, 'count', count)) FROM by_subdistrict), '[]'::jsonb)
  );
$$;

GRANT EXECUTE ON FUNCTION api.get_adhoc_summary(text, text, text) TO anon, authenticated, service_role;

-- Refresh schema cache PostgREST
NOTIFY pgrst, 'reload schema';
