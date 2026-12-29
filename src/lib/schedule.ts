import { AcademicCalendar, EXAM_SCHEDULE_NOTES, holidayReason } from "./academicCalendar";
import { addDays, diffDays, weekday } from "./dates";
import { DatewiseMap, DatewiseSubjectLog, PlanMap, SubjectRecord } from "./types";

export interface PeriodEntry {
  code: string;
  name: string;
  isLab: boolean;
  held: number;
  present: number;
  source: "erp" | "manual" | "expected";
}

export interface DayInfo {
  date: string;
  kind: "past" | "today" | "future";
  isWorking: boolean;
  isCutoff: boolean;
  afterCutoff: boolean;
  closedReason?: string;
  periods: PeriodEntry[];
  held: number;
  present: number;
  erpHeld: number;
  erpPresent: number;
  hasRecords: boolean;
  scheduleNote?: string;
  /** Planned attendance for upcoming working days */
  plan?: { attend: number; lectures: number; off: boolean };
}

const SHORT_SUBJECTS: Record<string, string> = {
  "25AS301": "Maths",
  "25CS301": "OOPS",
  "25CS302": "OS",
  "25CS303": "DSA",
  "25CS351": "OOPS Lab",
  "25CS352": "OS Lab",
  "25CS353": "DSA Lab",
  "25HU301": "UHV",
  "25VA301": "Data Viz",
  "25VA302": "Cloud Lab",
  "25VA309": "Employability",
  "25VA351": "Web Dev Lab",
  "25VA352": "Holistic Lab",
  "HCL Tech.": "HCL Tech",
};

export function shortSubjectLabel(code?: string, name?: string): string {
  const c = (code || "").trim();
  if (SHORT_SUBJECTS[c]) return SHORT_SUBJECTS[c];
  return (name || c || "Subject").trim();
}

export function getErpDay(datewise: DatewiseMap | undefined, date: string): DatewiseSubjectLog[] {
  const list = datewise?.[date];
  return Array.isArray(list) ? list : [];
}

export function sumLogs(logs: DatewiseSubjectLog[]) {
  let held = 0;
  let present = 0;
  for (const l of logs) {
    const h = Math.max(0, Number(l.held) || 1);
    held += h;
    present += l.present !== undefined ? Math.max(0, Math.min(h, Number(l.present) || 0)) : l.status === "P" ? h : 0;
  }
  return { held, present };
}

function toPeriods(logs: DatewiseSubjectLog[], source: PeriodEntry["source"]): PeriodEntry[] {
  return logs.map((l) => ({
    code: l.code,
    name: l.name,
    isLab: !!l.isLab,
    held: Math.max(1, Number(l.held) || 1),
    present: source === "expected" ? Math.max(1, Number(l.held) || 1) : Math.max(0, Number(l.present) || 0),
    source,
  }));
}

/** Guesses a future day's timetable from the latest recorded day with the same weekday. */
export function inferTimetable(datewise: DatewiseMap, date: string, today: string): PeriodEntry[] {
  const wd = weekday(date);
  let d = addDays(today, -1);
  for (let i = 0; i < 35; i++, d = addDays(d, -1)) {
    if (weekday(d) !== wd) continue;
    const logs = getErpDay(datewise, d);
    if (logs.length > 0) return toPeriods(logs, "expected");
  }
  return [];
}

/**
 * Infers which subjects/periods were likely unmarked on `date` by comparing
 * against the closest full-day (`>= lecturesPerDay`) record on the same weekday.
 */
export function inferMissingSubjects(
  datewise: DatewiseMap,
  date: string,
  lecturesPerDay: number
): { label: string; periods: number }[] {
  const wd = weekday(date);
  const currentLogs = getErpDay(datewise, date);
  const currentCounts = new Map<string, number>();
  for (const l of currentLogs) {
    currentCounts.set(l.code, (currentCounts.get(l.code) || 0) + Math.max(1, Number(l.held) || 1));
  }

  const candidates = Object.keys(datewise)
    .filter((other) => other !== date && weekday(other) === wd)
    .map((other) => {
      const logs = getErpDay(datewise, other);
      if (logs.some((l) => l.code === "HCL Tech.")) return null;
      const sums = sumLogs(logs);
      if (sums.held < lecturesPerDay) return null;
      const overlap = logs.reduce((acc, l) => acc + (currentCounts.has(l.code) ? 1 : 0), 0);
      return { other, logs, overlap, dist: Math.abs(diffDays(date, other)) };
    })
    .filter((x): x is NonNullable<typeof x> => x !== null)
    .sort((a, b) => b.overlap - a.overlap || a.dist - b.dist);

  const ref = candidates[0];
  if (!ref) return [];

  const refCounts = new Map<string, { name: string; count: number }>();
  for (const l of ref.logs) {
    const prev = refCounts.get(l.code);
    const h = Math.max(1, Number(l.held) || 1);
    refCounts.set(l.code, { name: l.name, count: (prev?.count || 0) + h });
  }

  const missing: { label: string; periods: number }[] = [];
  for (const [code, info] of refCounts.entries()) {
    const diff = info.count - (currentCounts.get(code) || 0);
    if (diff > 0) {
      missing.push({ label: shortSubjectLabel(code, info.name), periods: diff });
    }
  }
  return missing;
}

export function buildDay(
  date: string,
  ctx: {
    today: string;
    cal: AcademicCalendar;
    datewise: DatewiseMap;
    subjects: SubjectRecord[];
    plan: PlanMap;
    todayTotals?: { held: number; present: number };
  }
): DayInfo {
  const { today, cal, datewise, subjects, plan } = ctx;
  const kind: DayInfo["kind"] = date < today ? "past" : date === today ? "today" : "future";
  const closedReason = holidayReason(date, cal);
  const isCutoff = date === cal.cutoffDate;
  const afterCutoff = date > cal.cutoffDate;
  const isWorking = !closedReason && !isCutoff && !afterCutoff;

  let periods: PeriodEntry[] = [];
  const erp = getErpDay(datewise, date);
  const erpSums = sumLogs(erp);

  if (kind === "past") {
    periods = toPeriods(erp, "erp");
  } else if (kind === "today") {
    periods = toPeriods(erp, "erp");
    for (const s of subjects) {
      const h = s.todayHeld || 0;
      if (h > 0) {
        periods.push({ code: s.code, name: s.name, isLab: !!s.isLab, held: h, present: s.todayPresent || 0, source: "manual" });
      }
    }
  } else if (isWorking) {
    periods = inferTimetable(datewise, date, today);
  }

  let held = periods.filter((p) => p.source !== "expected").reduce((a, p) => a + p.held, 0);
  let present = periods.filter((p) => p.source !== "expected").reduce((a, p) => a + p.present, 0);
  if (kind === "today" && ctx.todayTotals) {
    held = ctx.todayTotals.held;
    present = ctx.todayTotals.present;
  }

  let planInfo: DayInfo["plan"];
  if (kind === "future" && isWorking) {
    const entry = plan[date];
    planInfo = {
      lectures: cal.lecturesPerDay,
      attend: entry?.attend ?? cal.lecturesPerDay,
      off: !!entry?.off,
    };
  }

  return {
    date,
    kind,
    isWorking,
    isCutoff,
    afterCutoff,
    closedReason: isCutoff ? `${cal.cutoffLabel} begins` : closedReason,
    periods,
    held,
    present,
    erpHeld: erpSums.held,
    erpPresent: erpSums.present,
    hasRecords: held > 0,
    scheduleNote: EXAM_SCHEDULE_NOTES[date],
    plan: planInfo,
  };
}
