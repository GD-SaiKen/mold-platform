/** 仅允许本机隔离演练库；必须在创建数据库客户端前调用。 */
export function assertMaintenanceBackfillTarget(raw: string | undefined): void {
  const url = new URL(raw ?? '')
  if (!['postgres:', 'postgresql:'].includes(url.protocol) || url.search !== '' || url.hash !== ''
    || !['localhost', '127.0.0.1'].includes(url.hostname) || url.port !== '5432'
    || !['/mold_maintenance_a_20261217_test', '/mold_maintenance_a_20261217_legacy_test'].includes(url.pathname)) throw new Error('仅允许指定本机隔离测试库')
}
