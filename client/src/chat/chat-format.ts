/**
 * Pure display formatting for the Chat_Panel: unread badges (Req 20.4) and message times
 * in the User's local time zone as hours and minutes (Req 20.2).
 */

/** The tab badge text for `n` unread messages: '' (hidden) at 0, 1–99, then "99+". */
export function formatUnread(n: number): string {
  if (!Number.isFinite(n) || n < 1) return '';
  const count = Math.floor(n);
  return count > 99 ? '99+' : String(count);
}

const formatters = new Map<string, Intl.DateTimeFormat>();

/**
 * `createdAt` (epoch ms) as 24-hour "HH:MM" in `timeZone`, or in the runtime's local time
 * zone when it is omitted. Tests pass a time zone so the result does not depend on the
 * machine running them.
 */
export function formatChatTime(createdAt: number, timeZone?: string): string {
  const key = timeZone ?? '';
  let formatter = formatters.get(key);
  if (formatter === undefined) {
    formatter = new Intl.DateTimeFormat('en-GB', {
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
      ...(timeZone === undefined ? {} : { timeZone }),
    });
    formatters.set(key, formatter);
  }
  const parts = formatter.formatToParts(new Date(createdAt));
  const hour = parts.find((p) => p.type === 'hour')?.value ?? '00';
  const minute = parts.find((p) => p.type === 'minute')?.value ?? '00';
  return `${hour.padStart(2, '0')}:${minute.padStart(2, '0')}`;
}
