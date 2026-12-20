"use client";

import { useMemo } from "react";
import { AlertTriangle, CheckCircle2, RotateCcw, Scale } from "lucide-react";
import { Stepper } from "@/components/ui/Controls";
import { AcademicCalendar, holidayReason } from "@/lib/academicCalendar";
import { ACTUALS_START_DATE } from "@/lib/attendanceEngine";
import { addDays, shortDate } from "@/lib/dates";
import { getErpDay, sumLogs } from "@/lib/schedule";
import { ActualDayEntry, ActualsMap, AttendanceMetrics, DatewiseMap, DiscrepancySummary } from "@/lib/types";
import { cn } from "@/lib/cn";

interface Props {
  metrics: AttendanceMetrics;
  discrepancy: DiscrepancySummary;
  today: string;
  cal: AcademicCalendar;
  datewise: DatewiseMap;
  actuals: ActualsMap;
  onSetActual: (date: string, entry: ActualDayEntry | null) => void;
  onResetAllActuals: () => void;
  onConnectErp?: () => void;
}

interface DayDiscrepancyRow {
  date: string;
  erpHeld: number;
  erpPresent: number;
  subjectsText: string;
  actual?: ActualDayEntry;
  deltaPresent: number;
  deltaHeld: number;
  missingOnErp: number;
}

export function UnmarkedView({
  metrics,
  discrepancy,
  today,
  cal,
  datewise,
  actuals,
  onSetActual,
  onResetAllActuals,
}: Props) {
  const lpd = cal.lecturesPerDay;

  const rows = useMemo(() => {
    const list: DayDiscrepancyRow[] = [];
    if (today < ACTUALS_START_DATE) return list;

    let d = ACTUALS_START_DATE;
    for (let i = 0; i < 400 && d <= today; i++, d = addDays(d, 1)) {
      const closed = holidayReason(d, cal);
      const logs = getErpDay(datewise, d);
      const erp = sumLogs(logs);
      const actual = actuals[d];

      const isWorking = !closed && d < cal.cutoffDate;
      const underErp = (isWorking || d === today) && !closed && erp.held < lpd;

      if (!underErp && !actual && erp.held === 0) continue;
      // Show any day since 8 Dec that is under-marked on ERP, has an actual override, or has ERP records
      if (!underErp && !actual) continue;

      const deltaPresent = actual ? actual.present - erp.present : 0;
      const deltaHeld = actual ? actual.held - erp.held : 0;
      const subjectsText =
        logs.length > 0
          ? logs.map((l) => `${l.code} (${l.present ?? (l.status === "P" ? l.held : 0)}/${l.held})`).join(" · ")
          : "No classes marked on ERP";

      list.push({
        date: d,
        erpHeld: erp.held,
        erpPresent: erp.present,
        subjectsText,
        actual,
        deltaPresent,
        deltaHeld,
        missingOnErp: Math.max(0, lpd - erp.held),
      });
    }

    return list.reverse();
  }, [today, cal, datewise, actuals, lpd]);

  const hasOverrides = Object.keys(actuals).some((d) => d >= ACTUALS_START_DATE && d <= today);

  return (
    <div className="space-y-5">
      {/* Header */}
      <section className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex items-center gap-2">
            <span className="chip chip-brand">Since 8 Dec 2026</span>
            <span className="text-xs text-zinc-500">ERP vs Actual Discrepancy</span>
          </div>
          <h1 className="mt-1.5 text-2xl font-bold tracking-tight text-white sm:text-3xl">
            Unmarked &amp; Discrepancy
          </h1>
          <p className="mt-1 text-sm text-zinc-400">
            Log what you actually attended on days where ERP shows fewer than {lpd} classes. Your ERP attendance stays untouched.
          </p>
        </div>

        {hasOverrides && (
          <button type="button" onClick={onResetAllActuals} className="btn btn-ghost btn-sm self-start text-zinc-400">
            <RotateCcw className="h-3.5 w-3.5" /> Reset all actuals
          </button>
        )}
      </section>

      {/* Comparison Banner */}
      <section className="card card-pad">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <div className="inset-panel p-4">
            <p className="eyebrow">Shown on ERP (unchanged)</p>
            <p className="num mt-1.5 text-3xl font-extrabold text-white">{metrics.percentage.toFixed(2)}%</p>
            <p className="num mt-1 text-xs text-zinc-400">
              {metrics.totalPresent} / {metrics.totalHeld} attended
            </p>
            <p className={cn("mt-2 text-xs font-medium", metrics.isAboveTarget ? "text-emerald-300" : "text-rose-300")}>
              {metrics.isAboveTarget
                ? `Can skip ${metrics.safeBunks} lecture${metrics.safeBunks === 1 ? "" : "s"} & stay ≥ ${metrics.targetPercentage}%`
                : `Attend next ${Number.isFinite(metrics.classesNeeded) ? metrics.classesNeeded : "—"} in a row for ${metrics.targetPercentage}%`}
            </p>
          </div>

          <div className="inset-panel border-brand-400/20 bg-brand-500/[0.06] p-4">
            <p className="eyebrow text-brand-300">Actual Attendance</p>
            <div className="mt-1.5 flex items-baseline gap-2">
              <p className="num text-3xl font-extrabold text-white">{discrepancy.actualPercentage.toFixed(2)}%</p>
              {discrepancy.daysAdjusted > 0 && (
                <span
                  className={cn(
                    "num text-xs font-semibold",
                    discrepancy.pctDiff >= 0 ? "text-emerald-300" : "text-rose-300"
                  )}
                >
                  {discrepancy.pctDiff >= 0 ? `+${discrepancy.pctDiff.toFixed(2)}%` : `${discrepancy.pctDiff.toFixed(2)}%`}
                </span>
              )}
            </div>
            <p className="num mt-1 text-xs text-zinc-400">
              {discrepancy.actualTotalPresent} / {discrepancy.actualTotalHeld} attended
            </p>
            <p className={cn("mt-2 text-xs font-medium", discrepancy.isAboveTarget ? "text-emerald-300" : "text-rose-300")}>
              {discrepancy.isAboveTarget
                ? `Can skip ${discrepancy.safeBunks} lecture${discrepancy.safeBunks === 1 ? "" : "s"} & stay ≥ ${metrics.targetPercentage}%`
                : `Attend next ${Number.isFinite(discrepancy.classesNeeded) ? discrepancy.classesNeeded : "—"} in a row for ${metrics.targetPercentage}%`}
            </p>
          </div>

          <div className="inset-panel p-4 sm:col-span-2 lg:col-span-1">
            <p className="eyebrow flex items-center gap-1.5">
              <Scale className="h-3.5 w-3.5 text-amber-300" /> Net Discrepancy
            </p>
            <p className="num mt-1.5 text-2xl font-bold text-white">
              {discrepancy.deltaPresent >= 0 ? `+${discrepancy.deltaPresent}` : discrepancy.deltaPresent} P /{" "}
              {discrepancy.deltaHeld >= 0 ? `+${discrepancy.deltaHeld}` : discrepancy.deltaHeld} H
            </p>
            <p className="mt-1 text-xs text-zinc-400">
              {discrepancy.daysAdjusted === 0
                ? "No actual overrides logged yet"
                : `Across ${discrepancy.daysAdjusted} day${discrepancy.daysAdjusted === 1 ? "" : "s"} since 8 Dec`}
            </p>
          </div>
        </div>
      </section>

      {/* Day List */}
      <section className="space-y-3">
        {rows.length === 0 ? (
          <div className="card card-pad text-center">
            <CheckCircle2 className="mx-auto h-8 w-8 text-emerald-400" />
            <h2 className="mt-3 text-lg font-bold text-white">All caught up</h2>
            <p className="mt-1 text-sm text-zinc-400">
              Every working day since 8 Dec has {lpd} classes marked on ERP.
            </p>
          </div>
        ) : (
          rows.map((r) => {
            const hasActual = !!r.actual;
            const hasDiff = r.deltaPresent !== 0 || r.deltaHeld !== 0;
            return (
              <div
                key={r.date}
                className={cn(
                  "card p-4 sm:p-5 transition-colors",
                  hasDiff && "border-brand-400/25"
                )}
              >
                <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-base font-bold text-white">{shortDate(r.date)}</h3>
                      <span className="chip chip-warn num text-[0.7rem]">
                        <AlertTriangle className="h-3 w-3" /> ERP: {r.erpPresent}/{r.erpHeld} ({r.missingOnErp} unmarked)
                      </span>
                      {hasDiff && (
                        <span className="chip chip-brand num text-[0.7rem]">
                          {r.deltaPresent >= 0 ? `+${r.deltaPresent}` : r.deltaPresent} P /{" "}
                          {r.deltaHeld >= 0 ? `+${r.deltaHeld}` : r.deltaHeld} H
                        </span>
                      )}
                    </div>
                    <p className="truncate text-xs text-zinc-500" title={r.subjectsText}>
                      {r.subjectsText}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-3">
                    {!hasActual ? (
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => onSetActual(r.date, { held: lpd, present: lpd })}
                          className="btn btn-subtle btn-sm"
                        >
                          Actual {lpd}/{lpd}
                        </button>
                        <button
                          type="button"
                          onClick={() => onSetActual(r.date, { held: lpd, present: 0 })}
                          className="btn btn-subtle btn-sm"
                        >
                          Actual 0/{lpd}
                        </button>
                        <button
                          type="button"
                          onClick={() => onSetActual(r.date, { held: lpd, present: Math.min(lpd, r.erpPresent) })}
                          className="btn btn-primary btn-sm"
                        >
                          Custom
                        </button>
                      </div>
                    ) : (
                      <div className="flex flex-wrap items-center gap-3">
                        <div className="flex items-center gap-2">
                          <span className="text-xs text-zinc-400">Attended</span>
                          <Stepper
                            size="sm"
                            value={r.actual!.present}
                            min={0}
                            max={r.actual!.held}
                            onChange={(v) => onSetActual(r.date, { ...r.actual!, present: v })}
                          />
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="text-xs text-zinc-400">Held</span>
                          <Stepper
                            size="sm"
                            value={r.actual!.held}
                            min={0}
                            max={12}
                            onChange={(v) =>
                              onSetActual(r.date, { held: v, present: Math.min(r.actual!.present, v) })
                            }
                          />
                        </div>
                        <button
                          type="button"
                          onClick={() => onSetActual(r.date, null)}
                          className="btn btn-ghost btn-sm text-zinc-400"
                          title="Clear actual override"
                        >
                          <RotateCcw className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            );
          })
        )}
      </section>
    </div>
  );
}
