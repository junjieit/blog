const pad = (value: number) => String(value).padStart(2, '0')

export function toDateString(value: string | Date): string {
  if (value instanceof Date) {
    return value.toISOString().slice(0, 10)
  }
  const match = value.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/)
  if (!match) {
    return value
  }
  return `${match[1]}-${pad(Number(match[2]))}-${pad(Number(match[3]))}`
}

export function formatDate(value: string | Date): string {
  return toDateString(value)
}

export function getYear(value: string | Date): number {
  return Number(toDateString(value).slice(0, 4))
}
