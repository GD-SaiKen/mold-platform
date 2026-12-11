import { stageDefinitions } from './stage-definitions'

export interface AchievementFilter { year: number; month?: number }
export interface AchievementInput {
  code: string
  person: string
  personId?: string | null
  planned: string | null
  completed: string | null
  invalidPlan: boolean
}

function counts() {
  return { planned: 0, onTime: 0, late: 0, unfinished: 0, overdue: 0 }
}

function withRates(row: ReturnType<typeof counts>) {
  return {
    ...row, numerator: row.onTime, denominator: row.planned,
    rate: row.planned ? row.onTime / row.planned : null,
    completionRate: row.planned ? (row.onTime + row.late) / row.planned : null,
  }
}

export function calculateAchievement(stages: AchievementInput[], filter: AchievementFilter, today: string) {
  const months = (filter.month ? [filter.month] : Array.from({ length: 12 }, (_, index) => index + 1))
    .map((month) => String(filter.year).padStart(4, '0') + '-' + String(month).padStart(2, '0'))
  const month = new Map(months.map((key) => [key, counts()]))
  const stage = new Map<string, ReturnType<typeof counts>>(stageDefinitions.map(({ code }) => [code, counts()]))
  const people = new Map<string, { person: string; counts: ReturnType<typeof counts>; months: Map<string, ReturnType<typeof counts>> }>()
  const quality = { missingPlan: 0, invalidPlan: 0, completedWithoutPlan: 0 }
  const total = counts()
  for (const entry of stages) {
    if (!entry.planned) {
      if (entry.code === 'S90') {
        quality[entry.invalidPlan ? 'invalidPlan' : 'missingPlan']++
        if (entry.completed) quality.completedWithoutPlan++
      }
      continue
    }
    const key = entry.planned.slice(0, 7)
    const monthRow = month.get(key)
    const stageRow = stage.get(entry.code)
    if (!monthRow || !stageRow) continue
    const rows = [stageRow]
    if (entry.code === 'S90') {
      const personKey = entry.personId ? 'id:' + entry.personId : 'name:' + entry.person
      let person = people.get(personKey)
      if (!person) {
        person = { person: entry.person, counts: counts(), months: new Map(months.map((item) => [item, counts()])) }
        people.set(personKey, person)
      }
      rows.push(total, monthRow, person.counts, person.months.get(key)!)
    }
    for (const row of rows) {
      row.planned++
      if (entry.completed) row[entry.completed <= entry.planned ? 'onTime' : 'late']++
      else {
        row.unfinished++
        if (entry.planned < today) row.overdue++
      }
    }
  }
  const byPerson = [...people].sort(([, left], [, right]) => left.person.localeCompare(right.person, 'zh-CN'))
  return {
    total: withRates(total), quality,
    month: [...month].map(([month, row]) => ({ month, ...withRates(row) })),
    stage: stageDefinitions.map(({ code, name }) => ({ stage: code, stageName: name, ...withRates(stage.get(code)!) })),
    person: byPerson.map(([personKey, row]) => ({ personKey, person: row.person, ...withRates(row.counts) })),
    personMonth: byPerson.flatMap(([personKey, row]) => [...row.months].map(([month, values]) =>
      ({ personKey, person: row.person, month, ...withRates(values) }))),
  }
}
