/** "5 Feb 2027" */
export const formatDay = (date: Date) =>
  date.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });

/** "5 Feb", with the year only when it is not this one. */
export const formatNearDay = (date: Date, options: Intl.DateTimeFormatOptions = {}) =>
  date.toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: date.getFullYear() === new Date().getFullYear() ? undefined : 'numeric',
    ...options,
  });
