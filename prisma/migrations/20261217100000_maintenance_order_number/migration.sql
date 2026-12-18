-- 包括软删行；兼容未回填payload，合法空号不参与唯一约束。
-- 查重与建索引同事务锁表，发现差异停止，不自动修改任何编号。
BEGIN;
LOCK TABLE maintenance_orders IN SHARE ROW EXCLUSIVE MODE;
DO $$
DECLARE duplicates jsonb;
BEGIN
  SELECT jsonb_agg(g) INTO duplicates FROM (
    SELECT effective_site, effective_no, jsonb_agg(jsonb_build_object('id', id, 'payload', payload, 'version', version, 'deletedAt', deleted_at)) AS rows
    FROM (
      SELECT *, COALESCE(NULLIF(btrim(CASE WHEN backfilled_at IS NULL THEN payload->>'site' ELSE site END,
        E' \t\r\n\013\f\u00a0\u1680\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009\u200a\u2028\u2029\u202f\u205f\u3000\ufeff'), ''), '注塑') AS effective_site,
        NULLIF(btrim(CASE WHEN backfilled_at IS NULL THEN payload->>'no' ELSE no END,
        E' \t\r\n\013\f\u00a0\u1680\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009\u200a\u2028\u2029\u202f\u205f\u3000\ufeff'), '') AS effective_no
      FROM maintenance_orders
    ) source WHERE effective_no IS NOT NULL GROUP BY effective_site, effective_no HAVING count(*) > 1
  ) g;
  IF duplicates IS NOT NULL THEN RAISE EXCEPTION '同厂重复单号，禁止自动改号: %', duplicates; END IF;
END $$;
CREATE UNIQUE INDEX maintenance_orders_effective_site_no_key ON maintenance_orders (
  (COALESCE(NULLIF(btrim(CASE WHEN backfilled_at IS NULL THEN payload->>'site' ELSE site END,
    E' \t\r\n\013\f\u00a0\u1680\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009\u200a\u2028\u2029\u202f\u205f\u3000\ufeff'), ''), '注塑')),
  (NULLIF(btrim(CASE WHEN backfilled_at IS NULL THEN payload->>'no' ELSE no END,
    E' \t\r\n\013\f\u00a0\u1680\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009\u200a\u2028\u2029\u202f\u205f\u3000\ufeff'), ''))
);
COMMIT;
