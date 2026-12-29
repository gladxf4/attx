import { addDays, isValidISO, weekday } from "./dates";

export interface AcademicCalendar {
  /** First day of the exam window. Attendance is evaluated on lectures held before it. */
  cutoffDate: string;
  cutoffLabel: string;
  lecturesPerDay: number;
  /** 0 = Sunday ... 6 = Saturday */
  weekendDays: number[];
  holidays: Record<string, string>;
}

/**
 * College-wide calendar defaults. Students can override the cutoff and
 * lectures/day from Settings; everything else is derived from the real date.
 */
export const DEFAULT_CALENDAR: AcademicCalendar = {
  cutoffDate: "2027-01-01",
  cutoffLabel: "End-Term",
  lecturesPerDay: 8,
  weekendDays: [0, 6],
  holidays: {
    "2026-11-24": "Guru Tegh Bahadur Martyrdom Day",
    "2026-12-21": "MT2 Practicals",
    "2026-12-22": "MT2 Practicals",
    "2026-12-23": "MT2 Practicals",
    "2026-12-24": "MT2 Practicals",
    "2026-12-25": "Christmas",
    "2027-01-01": "New Year",
  },
};

/** Informational exam/schedule labels that don't necessarily block regular classes. */
export const EXAM_SCHEDULE_NOTES: Record<string, string> = {
  "2027-01-04": "Make-up Exams (defaulters)",
  "2027-01-05": "Make-up Exams (defaulters)",
  "2027-01-06": "Make-up Exams (defaulters)",
  "2027-01-07": "End-Term Practicals (also Make-up)",
  "2027-01-08": "End-Term Practicals",
  "2027-01-09": "End-Term Practicals",
  "2027-01-10": "End-Term Practicals",
  "2027-01-11": "End-Term Practicals",
  "2027-01-12": "End-Term Practicals",
  "2027-01-13": "End-Term Practicals & Theory",
  "2027-01-14": "End-Term Theory",
  "2027-01-15": "End-Term Theory",
  "2027-01-16": "End-Term Theory",
  "2027-01-17": "End-Term Theory",
  "2027-01-18": "End-Term Theory",
  "2027-01-19": "End-Term Theory",
  "2027-01-20": "End-Term Theory",
  "2027-01-21": "End-Term Theory",
  "2027-01-22": "End-Term Theory",
  "2027-01-23": "End-Term Theory",
  "2027-01-24": "End-Term Theory",
  "2027-01-25": "End-Term Theory",
  "2027-01-26": "End-Term Theory",
  "2027-01-27": "End-Term Theory",
  "2027-01-28": "End-Term Theory",
  "2027-01-29": "End-Term Theory",
  "2027-01-30": "End-Term Theory",
  "2027-01-31": "End-Term Theory",
};

export interface CalendarPrefs {
  cutoffDate?: string;
  cutoffLabel?: string;
  lecturesPerDay?: number;
}

export function resolveCalendar(prefs?: CalendarPrefs | null): AcademicCalendar {
  const cal = { ...DEFAULT_CALENDAR };
  // Migrate users who still have an older default saved in localStorage.
  const label = prefs?.cutoffLabel?.trim();
  const isPreviousDefault =
    (prefs?.cutoffDate === "2026-11-30" && (!label || label === "MT2")) ||
    (prefs?.cutoffDate === "2027-01-07" && (!label || label === "End-Term"));
  if (!isPreviousDefault) {
    if (prefs?.cutoffDate && isValidISO(prefs.cutoffDate)) cal.cutoffDate = prefs.cutoffDate;
    if (label) cal.cutoffLabel = label.slice(0, 24);
  }
  if (prefs?.lecturesPerDay && prefs.lecturesPerDay >= 1 && prefs.lecturesPerDay <= 12) {
    cal.lecturesPerDay = Math.round(prefs.lecturesPerDay);
  }
  return cal;
}

export function holidayReason(iso: string, cal: AcademicCalendar): string | undefined {
  if (cal.holidays[iso]) return cal.holidays[iso];
  if (cal.weekendDays.includes(weekday(iso))) return "Weekend";
  return undefined;
}

export function isWorkingDay(iso: string, cal: AcademicCalendar): boolean {
  return !holidayReason(iso, cal) && iso < cal.cutoffDate;
}

/** Working days strictly after `fromISO` and strictly before the cutoff. */
export function upcomingWorkingDays(fromISO: string, cal: AcademicCalendar): string[] {
  const out: string[] = [];
  let d = addDays(fromISO, 1);
  // hard stop to avoid runaway loops on bad config
  for (let i = 0; i < 400 && d < cal.cutoffDate; i++, d = addDays(d, 1)) {
    if (isWorkingDay(d, cal)) out.push(d);
  }
  return out;
}
