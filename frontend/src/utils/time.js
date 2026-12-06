// 7.5 hours -> "7h 30m"
export function formatHours(h) {
  const total = Math.round(Number(h || 0) * 60);
  const hh = Math.floor(total / 60);
  const mm = total % 60;
  return hh > 0 ? `${hh}h ${mm}m` : `${mm}m`;
}

// a date as YYYY-MM-DD in the computer's own time zone
export const dayString = (d) => d.toLocaleDateString('en-CA');

export function rangePreset(name) {
  const today = new Date();
  const to = dayString(today);
  if (name === 'today') return { from: to, to };
  if (name === '7') return { from: dayString(new Date(today.getTime() - 6 * 86400000)), to };
  if (name === '30') return { from: dayString(new Date(today.getTime() - 29 * 86400000)), to };
  if (name === 'year') return { from: dayString(new Date(today.getFullYear(), 0, 1)), to };
  if (name === 'last_month') {
    return {
      from: dayString(new Date(today.getFullYear(), today.getMonth() - 1, 1)),
      to: dayString(new Date(today.getFullYear(), today.getMonth(), 0)),
    };
  }
  // this month
  return { from: dayString(new Date(today.getFullYear(), today.getMonth(), 1)), to };
}