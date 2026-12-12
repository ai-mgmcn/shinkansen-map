// The calendar day in Japan (YYYY-MM-DD). The page's days, the timetable's date and the notices' ages are all counted in JST.
export const jstDate = (d: Date): string => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Tokyo' }).format(d);
