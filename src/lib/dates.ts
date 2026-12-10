// All business dates are plain YYYY-MM-DD strings. Arithmetic is done in UTC so that
// the viewer's browser timezone can never shift a business date.

const pad = (n: number) => String(n).padStart(2, '0');

export const makeDate = (y: number, m: number, d: number) => `${y}-${pad(m)}-${pad(d)}`;
export const yearOf = (iso: string) => Number(iso.slice(0, 4));
export const monthOf = (iso: string) => Number(iso.slice(5, 7));
export const dayOf = (iso: string) => Number(iso.slice(8, 10));

const toUtc = (iso: string) => Date.UTC(yearOf(iso), monthOf(iso) - 1, dayOf(iso));
const fromUtc = (ms: number) => new Date(ms).toISOString().slice(0, 10);

export function isValidDate(iso: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(iso) && fromUtc(toUtc(iso)) === iso;
}

export const addDays = (iso: string, n: number) => fromUtc(toUtc(iso) + n * 86_400_000);
export const weekday = (iso: string) => new Date(toUtc(iso)).getUTCDay(); // 0 = Sunday
export const daysInMonth = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();
export const daysInYear = (y: number) => (daysInMonth(y, 2) === 29 ? 366 : 365);

export function monthDates(y: number, m: number): string[] {
  return Array.from({ length: daysInMonth(y, m) }, (_, i) => makeDate(y, m, i + 1));
}

export function yearDates(y: number): string[] {
  return Array.from({ length: 12 }, (_, i) => monthDates(y, i + 1)).flat();
}

/** Same calendar date in another year; null when it does not exist (29 Feb). */
export function sameDateInYear(iso: string, year: number): string | null {
  const candidate = `${year}-${iso.slice(5)}`;
  return isValidDate(candidate) ? candidate : null;
}

/** Monday of the ISO week containing the date. */
export const weekStart = (iso: string) => addDays(iso, -((weekday(iso) + 6) % 7));

export function todayIn(timezone: string, now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

export const MONTHS = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
export const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
export const WEEKDAYS = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
export const WEEKDAYS_SHORT = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];

export const fmtDate = (iso: string) => `${dayOf(iso)} ${MONTHS_SHORT[monthOf(iso) - 1]} ${yearOf(iso)}`;
export const fmtDateLong = (iso: string) => `${WEEKDAYS[weekday(iso)]}, ${dayOf(iso)} ${MONTHS[monthOf(iso) - 1]} ${yearOf(iso)}`;

export function fmtDateTime(ts: string, timezone: string): string {
  return new Intl.DateTimeFormat('id-ID', {
    timeZone: timezone,
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(ts));
}
