-- Row level security on every table, with no policies.
--
-- The app connects as the table owner, which RLS does not restrict. On Supabase the
-- "public" schema is also served by the Data API to anyone with the public anon key:
-- without RLS that would expose users, tokens and encrypted shop keys. With RLS on
-- and no policies, those roles see nothing. Locally this changes nothing.
--
-- New tables need the same: test/security.e2e.test.ts fails if one is missing it.
DO $$
DECLARE
  t record;
BEGIN
  FOR t IN SELECT tablename FROM pg_tables WHERE schemaname = current_schema() LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t.tablename);
  END LOOP;
END $$;
