"use client";

import { CalendarDays, Check, ChevronLeft, ChevronRight, Download, FileText, Filter, Printer, RotateCcw, X } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Sheet } from "@/components/ui/Sheet";
import { Stepper } from "@/components/ui/Controls";
import { AcademicCalendar } from "@/lib/academicCalendar";
import { ACTUALS_START_DATE } from "@/lib/attendanceEngine";
import { buildAttendanceReport, downloadReportHtml, generateReportHtml, loadLogoDataUrl, printReportHtml } from "@/lib/attendanceReport";
import { addDays, formatISO, longDate, parseISO, toISO, weekday } from "@/lib/dates";
import { buildDay, DayInfo } from "@/lib/schedule";
import { ActualDayEntry, ActualsMap, DatewiseMap, DiscrepancySummary, PlanMap, SubjectRecord } from "@/lib/types";
import { cn } from "@/lib/cn";

interface Props {
  open: boolean;
  onClose: () => void;
  today: string;
  cal: AcademicCalendar;
  datewise: DatewiseMap;
  subjects: SubjectRecord[];
  plan: PlanMap;
  todayTotals: { held: number; present: number };
  targetPercentage: number;
  actuals: ActualsMap;
  discrepancy: DiscrepancySummary;
  onSetActual: (date: string, entry: ActualDayEntry | null) => void;
  studentId?: string;
  onOpenPlanner: () => void;
  onOpenToday: () => void;
}

const monthKey = (iso: string) => iso.slice(0, 7);
const WEEK = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

function shiftMonth(key: string, delta: number) {
  const d = parseISO(`${key}-01`);
  d.setUTCMonth(d.getUTCMonth() + delta);
  return toISO(d).slice(0, 7);
}

function isUnderExpectedErp(d: DayInfo, lecturesPerDay: number): boolean {
  if (d.kind === "future") return false;
  if (!d.isWorking && d.kind !== "today") return false;
  if (d.closedReason) return false;
  return d.erpHeld < lecturesPerDay;
}

export function CalendarSheet(p: Props) {
  const [month, setMonth] = useState(monthKey(p.today));
  const [selected, setSelected] = useState(p.today);
  const [onlyUnderErp, setOnlyUnderErp] = useState(false);
  const [showReport, setShowReport] = useState(false);
  const [onlyUnderInReport, setOnlyUnderInReport] = useState(false);
  const [exporting, setExporting] = useState(false);

  const earliestDate = useMemo(() => {
    const dates = Object.keys(p.datewise).sort();
    return dates[0] && dates[0] < p.today ? dates[0] : addDays(p.today, -30);
  }, [p.datewise, p.today]);

  const [reportFrom, setReportFrom] = useState(earliestDate);
  const [reportTo, setReportTo] = useState(p.today);

  useEffect(() => {
    if (p.open) {
      setMonth(monthKey(p.today));
      setSelected(p.today);
      setReportFrom(earliestDate);
      setReportTo(p.today);
    }
  }, [p.open, p.today, earliestDate]);

  const range = useMemo(() => {
    const dates = Object.keys(p.datewise).sort();
    const first = dates[0] ? monthKey(dates[0]) : monthKey(p.today);
    const lastCandidate = [monthKey(p.cal.cutoffDate), monthKey(p.today)].sort().pop()!;
    return { first: first < monthKey(p.today) ? first : monthKey(p.today), last: lastCandidate };
  }, [p.datewise, p.today, p.cal.cutoffDate]);

  const ctx = { today: p.today, cal: p.cal, datewise: p.datewise, subjects: p.subjects, plan: p.plan, todayTotals: p.todayTotals };

  const cells = useMemo(() => {
    const first = `${month}-01`;
    const lead = (weekday(first) + 6) % 7; // Monday-first
    const start = addDays(first, -lead);
    return Array.from({ length: 42 }, (_, i) => addDays(start, i)).filter(
      (d, i) => i < 35 || monthKey(addDays(start, 35)) === month
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [month]);

  const days = useMemo(() => cells.map((d) => buildDay(d, ctx)), [cells, p.datewise, p.subjects, p.plan, p.todayTotals, p.cal, p.today]); // eslint-disable-line react-hooks/exhaustive-deps
  const sel = useMemo(() => buildDay(selected, ctx), [selected, p.datewise, p.subjects, p.plan, p.todayTotals, p.cal, p.today]); // eslint-disable-line react-hooks/exhaustive-deps

  const monthDays = days.filter((d) => monthKey(d.date) === month && d.kind !== "future");
  const monthStats = monthDays.reduce((a, d) => ({ held: a.held + d.held, present: a.present + d.present }), { held: 0, present: 0 });
  const underCountInMonth = monthDays.filter((d) => isUnderExpectedErp(d, p.cal.lecturesPerDay)).length;

  const reportPreview = useMemo(() => {
    if (!showReport) return null;
    return buildAttendanceReport({
      fromDate: reportFrom,
      toDate: reportTo,
      today: p.today,
      cal: p.cal,
      datewise: p.datewise,
      subjects: p.subjects,
      plan: p.plan,
      todayTotals: p.todayTotals,
      targetPercentage: p.targetPercentage,
      actuals: p.actuals,
      onlyUnderExpected: onlyUnderInReport,
    });
  }, [showReport, reportFrom, reportTo, p.today, p.cal, p.datewise, p.subjects, p.plan, p.todayTotals, p.targetPercentage, p.actuals, onlyUnderInReport]);

  const handleExport = async (mode: "download" | "print") => {
    if (!reportPreview) return;
    setExporting(true);
    try {
      const logoDataUrl = await loadLogoDataUrl();
      const html = generateReportHtml(reportPreview, { logoDataUrl, studentId: p.studentId });
      if (mode === "download") {
        downloadReportHtml(html, reportPreview.summary.fromDate, reportPreview.summary.toDate);
      } else {
        printReportHtml(html);
      }
    } finally {
      setExporting(false);
    }
  };

  return (
    <Sheet open={p.open} onClose={p.onClose} size="xl" title="Calendar" icon={<CalendarDays className="h-5 w-5" />}>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.06] pb-3.5">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setOnlyUnderErp((v) => !v)}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium transition",
              onlyUnderErp
                ? "border-amber-400/40 bg-amber-400/15 text-amber-200"
                : "border-white/[0.08] bg-white/[0.03] text-zinc-300 hover:border-white/[0.14] hover:text-white"
            )}
          >
            <Filter className="h-3.5 w-3.5" />
            <span>Under {p.cal.lecturesPerDay} on ERP</span>
            {underCountInMonth > 0 && (
              <span className={cn("num rounded-full px-1.5 py-0.5 text-[0.65rem] leading-none", onlyUnderErp ? "bg-amber-400/25 text-amber-100" : "bg-white/[0.08] text-zinc-300")}>
                {underCountInMonth}
              </span>
            )}
          </button>
        </div>

        <button
          type="button"
          onClick={() => setShowReport((v) => !v)}
          className={cn(
            "btn btn-sm",
            showReport ? "btn-primary" : "btn-subtle"
          )}
        >
          <FileText className="h-3.5 w-3.5" />
          <span>{showReport ? "Hide report" : "Export report"}</span>
        </button>
      </div>

      {showReport && reportPreview && (
        <div className="inset-panel mb-5 p-4 sm:p-5">
          <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
            <div className="space-y-3">
              <div>
                <p className="eyebrow">ERP Marking &amp; Attendance Report</p>
                <p className="mt-1 text-xs text-zinc-400">
                  Audit marked and unmarked days for any date range.
                </p>
              </div>
              <div className="flex flex-wrap items-end gap-3">
                <div>
                  <label className="field-label" htmlFor="rep-from">From</label>
                  <input
                    id="rep-from"
                    type="date"
                    className="field h-9 text-xs [color-scheme:dark]"
                    value={reportFrom}
                    onChange={(e) => e.target.value && setReportFrom(e.target.value)}
                  />
                </div>
                <div>
                  <label className="field-label" htmlFor="rep-to">To</label>
                  <input
                    id="rep-to"
                    type="date"
                    className="field h-9 text-xs [color-scheme:dark]"
                    value={reportTo}
                    onChange={(e) => e.target.value && setReportTo(e.target.value)}
                  />
                </div>
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setReportFrom(`${month}-01`);
                      const monthEnd = addDays(shiftMonth(month, 1) + "-01", -1);
                      setReportTo(monthEnd < p.today ? monthEnd : p.today);
                    }}
                    className="btn btn-ghost btn-sm h-9 text-xs"
                  >
                    This month
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setReportFrom(addDays(p.today, -29));
                      setReportTo(p.today);
                    }}
                    className="btn btn-ghost btn-sm h-9 text-xs"
                  >
                    Last 30d
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setReportFrom(earliestDate);
                      setReportTo(p.today);
                    }}
                    className="btn btn-ghost btn-sm h-9 text-xs"
                  >
                    All synced
                  </button>
                </div>
              </div>
              <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-zinc-300">
                <input
                  type="checkbox"
                  checked={onlyUnderInReport}
                  onChange={(e) => setOnlyUnderInReport(e.target.checked)}
                  className="h-3.5 w-3.5 rounded border-white/20 bg-ink-950 accent-brand-500"
                />
                <span>Include only days with &lt; {p.cal.lecturesPerDay} classes marked on ERP</span>
              </label>
            </div>

            <div className="flex flex-col gap-3 sm:items-end">
              <div className="num flex flex-wrap gap-x-4 gap-y-1 text-xs text-zinc-400">
                <span><strong className="text-white">{reportPreview.summary.workingDays}</strong> working days</span>
                <span><strong className="text-emerald-300">{reportPreview.summary.fullDays}</strong> full</span>
                <span><strong className="text-amber-300">{reportPreview.summary.partialDays}</strong> partial</span>
                <span><strong className="text-rose-300">{reportPreview.summary.unmarkedDays}</strong> unmarked</span>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={exporting}
                  onClick={() => handleExport("print")}
                  className="btn btn-subtle btn-sm"
                >
                  <Printer className="h-3.5 w-3.5" /> Print / Save PDF
                </button>
                <button
                  type="button"
                  disabled={exporting}
                  onClick={() => handleExport("download")}
                  className="btn btn-light btn-sm"
                >
                  <Download className="h-3.5 w-3.5" /> Download HTML
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[1.25fr_1fr]">
        <div>
          <div className="mb-3 flex items-center justify-between">
            <div>
              <h3 className="text-xl font-bold text-white">{formatISO(`${month}-01`, { month: "long", year: "numeric" })}</h3>
              {monthStats.held > 0 && (
                <p className="num text-xs text-zinc-500">
                  {monthStats.present}/{monthStats.held} attended this month
                  {underCountInMonth > 0 ? ` · ${underCountInMonth} day${underCountInMonth === 1 ? "" : "s"} under ${p.cal.lecturesPerDay} on ERP` : ""}
                </p>
              )}
            </div>
            <div className="flex gap-1.5">
              <button type="button" className="icon-btn h-9 w-9" aria-label="Previous month" disabled={month <= range.first} onClick={() => setMonth(shiftMonth(month, -1))}>
                <ChevronLeft className="h-4 w-4" />
              </button>
              <button type="button" className="icon-btn h-9 w-9" aria-label="Next month" disabled={month >= range.last} onClick={() => setMonth(shiftMonth(month, 1))}>
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>
          </div>

          <div className="grid grid-cols-7 gap-1 text-center text-2xs font-medium uppercase tracking-wider text-zinc-500">
            {WEEK.map((w) => (
              <div key={w} className="py-1.5">
                {w}
              </div>
            ))}
          </div>
          <div className="grid grid-cols-7 gap-1">
            {days.map((d) => (
              <DayCell
                key={d.date}
                d={d}
                inMonth={monthKey(d.date) === month}
                selected={d.date === selected}
                target={p.targetPercentage}
                lecturesPerDay={p.cal.lecturesPerDay}
                onlyUnderErp={onlyUnderErp}
                onClick={() => setSelected(d.date)}
              />
            ))}
          </div>

          <div className="mt-4 flex flex-wrap gap-x-4 gap-y-2 text-xs text-zinc-500">
            <Key className="bg-emerald-400" label="Attended well" />
            <Key className="bg-rose-400" label="Below target" />
            <Key className="bg-amber-400" label={`< ${p.cal.lecturesPerDay} on ERP / Holiday`} />
            <Key className="bg-brand-400" label="Planned" />
            <Key className="bg-violet-400" label="Cutoff" />
          </div>
        </div>

        <DayDetail
          d={sel}
          lecturesPerDay={p.cal.lecturesPerDay}
          actual={p.actuals[sel.date]}
          onSetActual={(entry) => p.onSetActual(sel.date, entry)}
          onOpenPlanner={p.onOpenPlanner}
          onOpenToday={p.onOpenToday}
        />
      </div>
    </Sheet>
  );
}

function DayCell({
  d,
  inMonth,
  selected,
  target,
  lecturesPerDay,
  onlyUnderErp,
  onClick,
}: {
  d: DayInfo;
  inMonth: boolean;
  selected: boolean;
  target: number;
  lecturesPerDay: number;
  onlyUnderErp: boolean;
  onClick: () => void;
}) {
  const ratio = d.held > 0 ? (d.present / d.held) * 100 : null;
  const underErp = isUnderExpectedErp(d, lecturesPerDay);
  const partialErp = underErp && d.erpHeld > 0;

  let dot: string | null = null;
  if (d.isCutoff) dot = "bg-violet-400";
  else if (d.closedReason && d.closedReason !== "Weekend") dot = "bg-amber-400";
  else if (ratio !== null) dot = ratio >= target ? "bg-emerald-400" : "bg-rose-400";
  else if (d.plan && !d.plan.off) dot = d.plan.attend < d.plan.lectures ? "bg-amber-300" : "bg-brand-400";

  const weekend = d.closedReason === "Weekend";
  const dimmedByFilter = onlyUnderErp && !underErp;

  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "relative flex aspect-square flex-col items-center justify-center rounded-xl text-sm transition sm:aspect-[1.15]",
        !inMonth && "opacity-30",
        dimmedByFilter && "opacity-20",
        weekend || d.afterCutoff ? "text-zinc-600" : "text-zinc-200",
        d.kind === "today" && "font-bold text-white ring-1 ring-inset ring-brand-400/60",
        onlyUnderErp && underErp && !selected && "bg-amber-400/10 ring-1 ring-inset ring-amber-400/50",
        selected ? "bg-white text-ink-950 ring-0" : "hover:bg-white/[0.06]"
      )}
    >
      {partialErp && (
        <span
          title={`${d.erpHeld}/${lecturesPerDay} marked on ERP`}
          className={cn(
            "absolute right-1.5 top-1.5 h-1.5 w-1.5 rounded-full",
            selected ? "bg-amber-600" : "bg-amber-400"
          )}
        />
      )}
      <span className={cn("num", selected && "text-ink-950")}>{Number(d.date.slice(8))}</span>
      {ratio !== null && (
        <span className={cn("num hidden text-[0.6rem] leading-none sm:block", selected ? "text-ink-950/70" : "text-zinc-500")}>
          {d.present}/{d.held}
        </span>
      )}
      {dot && <span className={cn("absolute bottom-1.5 h-1 w-1 rounded-full sm:bottom-1", dot, ratio !== null && "sm:hidden")} />}
    </button>
  );
}

function DayDetail({
  d,
  lecturesPerDay,
  actual,
  onSetActual,
  onOpenPlanner,
  onOpenToday,
}: {
  d: DayInfo;
  lecturesPerDay: number;
  actual?: ActualDayEntry;
  onSetActual: (entry: ActualDayEntry | null) => void;
  onOpenPlanner: () => void;
  onOpenToday: () => void;
}) {
  const underErp = isUnderExpectedErp(d, lecturesPerDay);
  const canEditActual = d.date >= ACTUALS_START_DATE && d.kind !== "future" && (d.isWorking || d.kind === "today" || d.erpHeld > 0 || !!actual);
  const deltaP = actual ? actual.present - d.erpPresent : 0;
  const deltaH = actual ? actual.held - d.erpHeld : 0;
  const subtitle = d.isCutoff
    ? d.closedReason
    : d.closedReason
    ? d.closedReason
    : d.afterCutoff
    ? "After the cutoff"
    : d.kind === "future"
    ? d.plan?.off
      ? "Planned: no classes"
      : `Planned: attend ${d.plan?.attend ?? 0} of ${d.plan?.lectures ?? 0}`
    : d.held > 0
    ? `${d.present} of ${d.held} attended`
    : d.kind === "today"
    ? "Nothing marked yet"
    : "No records on the ERP";

  return (
    <div className="inset-panel flex min-h-[18rem] flex-col p-4 sm:p-5">
      <p className="eyebrow">{d.kind === "today" ? "Today" : d.kind === "future" ? "Upcoming" : "Past"}</p>
      <h3 className="mt-1 text-xl font-bold text-white">{longDate(d.date)}</h3>
      <p className="mt-0.5 text-sm text-zinc-400">{subtitle}</p>
      {d.scheduleNote && d.scheduleNote !== d.closedReason && (
        <p className="mt-1.5 inline-flex w-fit items-center rounded-full border border-violet-400/25 bg-violet-400/10 px-2.5 py-0.5 text-xs text-violet-200">
          {d.scheduleNote}
        </p>
      )}
      {underErp && (
        <p className="mt-2 rounded-xl border border-amber-400/20 bg-amber-400/[0.08] px-3 py-2 text-xs text-amber-200">
          <span className="num font-semibold">{d.erpHeld}/{lecturesPerDay}</span> classes marked on ERP ({lecturesPerDay - d.erpHeld} unmarked)
        </p>
      )}

      {canEditActual && (
        <div className="mt-3 rounded-xl border border-white/[0.08] bg-white/[0.025] p-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <p className="text-xs font-semibold text-zinc-200">Actual attendance</p>
              <p className="num text-[0.7rem] text-zinc-500">ERP shows {d.erpPresent}/{d.erpHeld}</p>
            </div>
            {actual ? (
              <button
                type="button"
                onClick={() => onSetActual(null)}
                className="btn btn-ghost btn-sm h-7 px-2 text-xs text-zinc-400"
              >
                <RotateCcw className="h-3 w-3" /> Clear
              </button>
            ) : (
              <div className="flex gap-1.5">
                <button
                  type="button"
                  onClick={() => onSetActual({ held: lecturesPerDay, present: lecturesPerDay })}
                  className="btn btn-subtle btn-sm h-7 px-2.5 text-xs"
                >
                  {lecturesPerDay}/{lecturesPerDay}
                </button>
                <button
                  type="button"
                  onClick={() => onSetActual({ held: lecturesPerDay, present: d.erpPresent })}
                  className="btn btn-primary btn-sm h-7 px-2.5 text-xs"
                >
                  Log actual
                </button>
              </div>
            )}
          </div>
          {actual && (
            <div className="mt-3 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs text-zinc-400">Attended</span>
                <Stepper
                  size="sm"
                  value={actual.present}
                  min={0}
                  max={actual.held}
                  onChange={(v) => onSetActual({ ...actual, present: v })}
                />
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs text-zinc-400">Held</span>
                <Stepper
                  size="sm"
                  value={actual.held}
                  min={0}
                  max={12}
                  onChange={(v) => onSetActual({ held: v, present: Math.min(actual.present, v) })}
                />
              </div>
              {(deltaP !== 0 || deltaH !== 0) && (
                <p className="num text-xs text-brand-300">
                  Discrepancy: {deltaP >= 0 ? `+${deltaP}` : deltaP} P / {deltaH >= 0 ? `+${deltaH}` : deltaH} H vs ERP
                </p>
              )}
            </div>
          )}
        </div>
      )}

      {d.periods.length > 0 && (
        <>
          {d.kind === "future" && <p className="eyebrow mt-5">Likely timetable</p>}
          <ul className={cn("space-y-1.5", d.kind === "future" ? "mt-2" : "mt-5")}>
            {d.periods.map((x, i) => (
              <li key={`${x.code}-${i}`} className="flex items-center gap-3 rounded-xl bg-white/[0.025] px-3 py-2.5">
                {x.source === "expected" ? (
                  <span className="h-2 w-2 shrink-0 rounded-full bg-brand-400/70" />
                ) : x.present >= x.held ? (
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-emerald-400/15 text-emerald-300">
                    <Check className="h-3 w-3" />
                  </span>
                ) : (
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-rose-400/15 text-rose-300">
                    <X className="h-3 w-3" />
                  </span>
                )}
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm text-zinc-100">{x.name}</p>
                  <p className="font-mono text-2xs text-zinc-500">
                    {x.code}
                    {x.held > 1 ? ` · ${x.held} periods` : ""}
                    {x.source === "manual" ? " · marked by you" : ""}
                  </p>
                </div>
                {x.source !== "expected" && x.held > 1 && (
                  <span className="num text-xs text-zinc-400">
                    {x.present}/{x.held}
                  </span>
                )}
              </li>
            ))}
          </ul>
        </>
      )}

      <div className="mt-auto pt-5">
        {d.kind === "today" && (
          <button type="button" onClick={onOpenToday} className="btn btn-subtle w-full">
            Mark today&apos;s periods
          </button>
        )}
        {d.kind === "future" && d.isWorking && (
          <button type="button" onClick={onOpenPlanner} className="btn btn-subtle w-full">
            Change plan
          </button>
        )}
      </div>
    </div>
  );
}

function Key({ className, label }: { className: string; label: string }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span className={cn("h-2 w-2 rounded-full", className)} />
      {label}
    </span>
  );
}
