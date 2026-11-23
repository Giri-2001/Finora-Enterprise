-- PAISARULE D253
-- READ-ONLY SCHEMA METADATA QUERY
-- DO NOT EXECUTE WITHOUT EXPLICIT APPROVAL

BEGIN TRANSACTION READ ONLY;

SELECT
  table_schema,
  table_name,
  column_name,
  data_type,
  is_nullable
FROM information_schema.columns
WHERE table_name IN (
  'paisarule_registration_applications',
  'paisarule_registration_application_profiles'
)
  AND table_schema = 'public'
ORDER BY table_name, ordinal_position;

SELECT
  n.nspname AS schema_name,
  c.relname AS table_name,
  con.conname AS constraint_name,
  con.contype AS constraint_type
FROM pg_catalog.pg_constraint AS con
JOIN pg_catalog.pg_class AS c
  ON c.oid = con.conrelid
JOIN pg_catalog.pg_namespace AS n
  ON n.oid = c.relnamespace
WHERE n.nspname = 'public'
  AND c.relname IN (
    'paisarule_registration_applications',
    'paisarule_registration_application_profiles'
  )
ORDER BY c.relname, con.conname;

COMMIT;
