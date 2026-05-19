const DAY_IN_MS = 24 * 60 * 60 * 1000;

export function toDateKey(value: string): string {
  return new Date(value).toISOString().slice(0, 10);
}

export function addDays(dateString: string, days: number): string {
  const date = new Date(dateString);
  date.setUTCDate(date.getUTCDate() + days);
  return toDateKey(date.toISOString());
}

export function differenceInDays(laterDate: string, earlierDate: string): number {
  const later = new Date(laterDate).getTime();
  const earlier = new Date(earlierDate).getTime();
  return Math.floor((later - earlier) / DAY_IN_MS);
}

export function isWeekend(dateString: string): boolean {
  const day = new Date(dateString).getUTCDay();
  return day === 0 || day === 6;
}

export function clampDateToYear(dateString: string, year = 2024): string {
  const floor = `${year}-01-01`;
  const ceiling = `${year}-12-31`;

  if (dateString < floor) {
    return floor;
  }

  if (dateString > ceiling) {
    return ceiling;
  }

  return dateString;
}
