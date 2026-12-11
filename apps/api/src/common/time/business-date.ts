const shanghaiDate = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Shanghai' })

export function businessDate(now: Date): string {
  return shanghaiDate.format(now)
}

export function isBusinessDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith('0000')) return false
  const date = new Date(value + 'T00:00:00.000Z')
  return Number.isFinite(date.valueOf()) && date.toISOString().slice(0, 10) === value
}
