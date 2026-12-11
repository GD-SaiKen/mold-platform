const dayMilliseconds = 86_400_000

export function daysBetween(from: string, to: string) {
  return Math.round((Date.parse(to) - Date.parse(from)) / dayMilliseconds)
}

export function addDays(date: string, days: number) {
  return new Date(Date.parse(date) + days * dayMilliseconds).toISOString().slice(0, 10)
}
