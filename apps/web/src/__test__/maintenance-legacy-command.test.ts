import { readFileSync } from 'node:fs'
import vm from 'node:vm'
import { describe, expect, it } from 'vitest'

const source = readFileSync(new URL('../../public/maintenance/maintenance.js', import.meta.url), 'utf8')
function extract(name: string) {
  const start = source.indexOf('function ' + name + '(')
  const end = source.indexOf('\nfunction ', start + 1)
  return source.slice(start, end)
}

describe('随包旧页按单命令', () => {
  it('新旧日志展示前后值，输出仍经HTML转义', () => {
    const context = vm.createContext({})
    vm.runInContext(extract('maintenanceLogText'), context)
    expect(vm.runInContext("maintenanceLogText({action:'update',changes:[{field:'remark',from:'旧',to:'<img onerror=alert(1)>'}]})", context))
      .toBe('修改 · remark：旧 → <img onerror=alert(1)>')
    expect(vm.runInContext("maintenanceLogText({label:'备注',from:'旧',to:'新'})", context)).toBe('备注：旧 → 新')
    expect(source).toContain("esc(txt)")
    expect(source).not.toContain("+ txt +")
  })
  it('后台列表新版本不替换详情draft基线，409保留dirty', async () => {
    let sent: { version: number; remark: string } | undefined
    const state = { cur: { id: 'r-test', version: 3 }, dirty: { remark: '未提交草稿' } }
    const button = { disabled: false }
    const context = vm.createContext({ S: state, repairDetailRequest: 7, repairVersions: { 'r-test': 4 },
      $: () => button, api: (_path: string, options: { body: typeof sent }) => {
        sent = options.body
        return Promise.reject(new Error('工单已被修改，请刷新后重试'))
      }, toast: () => undefined })
    vm.runInContext(extract('saveRepair'), context)
    vm.runInContext('saveRepair()', context)
    await new Promise(resolve => setTimeout(resolve, 0))
    expect(sent).toEqual({ version: 3, remark: '未提交草稿' })
    expect(state.dirty).toEqual({ remark: '未提交草稿' })
    expect(button.disabled).toBe(false)
  })
})
