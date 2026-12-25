export const ETHIOPIA_TIME_ZONE = "Africa/Addis_Ababa";

/**
 * Daily rollover time: 12:00 Ethiopian Local Time (morning / ንጋት),
 * which corresponds to 06:00 EAT (UTC+3) / 03:00 UTC.
 */
export const ROLLOVER_HOUR_EAT = 6;
export const ROLLOVER_TIME_SQL = "06:00:00";

export type TravelDay = "today" | "tomorrow";

export type EthiopiaDateParts = {
  year: number;
  month: number;
  day: number;
  hour: number;
};

const ETHIOPIA_PARTS_FORMATTER = new Intl.DateTimeFormat("en-US", {
  timeZone: ETHIOPIA_TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  hourCycle: "h23",
});

/** Extracts calendar date and 24-hour clock hour in Africa/Addis_Ababa (EAT, UTC+3). */
export function getEthiopiaDateParts(now: Date = new Date()): EthiopiaDateParts {
  const parts = ETHIOPIA_PARTS_FORMATTER.formatToParts(now);
  const getPart = (type: Intl.DateTimeFormatPartTypes) => {
    const value = parts.find((part) => part.type === type)?.value;
    if (!value) throw new Error(`Could not determine Ethiopia ${type}.`);
    return Number(value);
  };
  return {
    year: getPart("year"),
    month: getPart("month"),
    day: getPart("day"),
    hour: getPart("hour") % 24,
  };
}

/**
 * Returns the operational service date in Ethiopia as a UTC-midnight Date.
 * Before 06:00 EAT (12:00 Ethiopian Local Time / 03:00 UTC), the service day
 * still belongs to the previous calendar day.
 */
export function getEthiopiaServiceDate(now: Date = new Date()): Date {
  const local = getEthiopiaDateParts(now);
  const serviceDate = new Date(Date.UTC(local.year, local.month - 1, local.day));
  if (local.hour < ROLLOVER_HOUR_EAT) {
    serviceDate.setUTCDate(serviceDate.getUTCDate() - 1);
  }
  return serviceDate;
}

/** Returns the operational service date as an ISO YYYY-MM-DD string. */
export function getEthiopiaServiceDateString(now: Date = new Date()): string {
  return getEthiopiaServiceDate(now).toISOString().slice(0, 10);
}

/**
 * Returns the calendar date (UTC-midnight Date) corresponding to "today" or
 * "tomorrow" in Ethiopia's operational service-day cycle (rollover at 06:00 EAT).
 */
export function getEthiopiaTravelDate(day: TravelDay, now: Date = new Date()): Date {
  const date = getEthiopiaServiceDate(now);
  if (day === "tomorrow") {
    date.setUTCDate(date.getUTCDate() + 1);
  }
  return date;
}

/**
 * Default EAT hour (0-23) when adding a departure slot, or null if no future
 * hour remains for that travel day.
 */
export function getDefaultDepartureHour(day: TravelDay, now: Date = new Date()): number | null {
  const local = getEthiopiaDateParts(now);
  const calendarDate = Date.UTC(local.year, local.month - 1, local.day);
  const targetDate = getEthiopiaTravelDate(day, now).getTime();
  if (targetDate < calendarDate) return null;
  if (targetDate > calendarDate) return ROLLOVER_HOUR_EAT;
  return local.hour < 23 ? local.hour + 1 : null;
}
