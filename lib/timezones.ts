const aliases: Record<string, string> = {
  pkt: 'Asia/Karachi',
  pakt: 'Asia/Karachi',
  pakistan: 'Asia/Karachi',
  karachi: 'Asia/Karachi',
  lahore: 'Asia/Karachi',
  islamabad: 'Asia/Karachi',
  gmt: 'UTC',
};
const fallbackZones = ['Africa/Cairo', 'Africa/Johannesburg', 'America/Chicago', 'America/Los_Angeles',
  'America/Mexico_City', 'America/New_York', 'America/Sao_Paulo', 'Asia/Dubai', 'Asia/Karachi',
  'Asia/Kolkata', 'Asia/Singapore', 'Asia/Tokyo', 'Australia/Sydney', 'Europe/London', 'Europe/Paris',
  'Pacific/Auckland'];
export const timeZones = ['UTC', ...(typeof Intl.supportedValuesOf === 'function'
  ? Intl.supportedValuesOf('timeZone') : fallbackZones)];

export function resolveTimeZone(input: string) {
  const value = input.trim();
  if (!value || value.toUpperCase() === 'UTC') return 'UTC';
  const alias = aliases[value.toLowerCase()];
  if (alias) return alias;
  if (!/^[A-Za-z_+-]+(?:\/[A-Za-z0-9_+-]+)+$/.test(value)) return null;
  try {
    return Intl.DateTimeFormat('en', { timeZone: value }).resolvedOptions().timeZone;
  } catch {
    return null;
  }
}

export function findTimeZones(input: string) {
  const term = input.trim().toLowerCase().replace(/[_/]/g, ' ');
  const alias = aliases[term];
  if (alias) return [alias];
  if (!term) return [];
  return timeZones.filter((zone) => zone.toLowerCase().replace(/[_/]/g, ' ').includes(term)).slice(0, 8);
}

export function formatCompanyTime(value: string, zone: string) {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return value;
  const timeZone = resolveTimeZone(zone);
  return new Intl.DateTimeFormat(undefined, {
    timeZone: timeZone ?? 'UTC', year: 'numeric', month: 'short', day: 'numeric',
    hour: 'numeric', minute: '2-digit', timeZoneName: 'short',
  }).format(date);
}
