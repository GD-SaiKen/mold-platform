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
  for (const name of ['savePlanDate', 'savePlanSeq', 'savePlanResult']) {
    for (const status of [409, undefined]) {
      it(name + '失败保留行内草稿与旧版本，不自动刷新 ' + status, async () => {
        let reloads = 0
        let sent: Record<string, unknown> | undefined
        const messages: string[] = []
        const context = vm.createContext({ loadWeekPlan: () => reloads++, toast: (message: string) => messages.push(message),
          api: (_path: string, options: { body: Record<string, unknown> }) => {
            sent = options.body
            return Promise.reject(Object.assign(new Error('写入结果未知'), { status }))
          } })
        // 行内函数之间有注释，不执行后续渲染函数。
        vm.runInContext(extract(name).split('\n/*')[0], context)
        vm.runInContext(name === 'savePlanDate' ? "savePlanDate('r','reqDate','2026-12-20',3)" : name + "('r','1',3)", context)
        await new Promise(resolve => setTimeout(resolve, 0))
        expect(sent?.version).toBe(3)
        expect(reloads).toBe(0)
        expect(messages.join('')).toContain('刷新')
      })
    }
  }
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
