"use client";

import { useEffect, useMemo, useState } from "react";
import { Check, CheckSquare, Info, RotateCcw, Sparkles, Square } from "lucide-react";
import { Stepper } from "@/components/ui/Controls";
import { AcademicCalendar, holidayReason } from "@/lib/academicCalendar";
import { formatPct, lecturesNeeded, pct, safeSkips } from "@/lib/attendanceEngine";
import { formatISO } from "@/lib/dates";
import { getErpDay, inferMissingSubjects, shortSubjectLabel, sumLogs } from "@/lib/schedule";
import { AttendanceMetrics, DatewiseMap, Horizon } from "@/lib/types";
import { cn } from "@/lib/cn";

interface Props {
  metrics: AttendanceMetrics;
  horizon: Horizon;
  today: string;
  cal: AcademicCalendar;
  datewise: DatewiseMap;
  onConnectErp?: () => void;
}

type GroupKey = "all" | "full" | "intermediate" | "zero";

interface UnmarkedRow {
  date: string;
  dateLabel: string;
  dayLabel: string;
  erpPresent: number;
  erpHeld: number;
  missing: number;
  group: Exclude<GroupKey, "all">;
  subjectsText: string;
  possibleUnmarked: { label: string; periods: number }[];
}

interface SimEntry {
  checked: boolean;
  extraPresent: number;
  /** Total classes that actually happened that day (for `full` days, defaults to cal.lecturesPerDay). */
  classesHeld?: number;
  /** Whether unmarked slots on a `full`/`zero` day are All P or All A. */
  mode?: "P" | "A";
}
type SimMap = Record<string, SimEntry>;

const SIM_KEY = "attendx_unmarked_sim_v1";

function defaultExtraPresent(row: UnmarkedRow): number {
  return row.group === "zero" ? 0 : row.missing;
}

function effectiveExtraHeld(row: UnmarkedRow, entry?: SimEntry): number {
  if (row.group === "full" && entry?.classesHeld !== undefined) {
    return Math.max(0, entry.classesHeld - row.erpHeld);
  }
  return row.missing;
}

export function UnmarkedView({ metrics, horizon, today, cal, datewise, onConnectErp }: Props) {
  const lpd = cal.lecturesPerDay;
  const [group, setGroup] = useState<GroupKey>("full");
  const [sim, setSim] = useState<SimMap>({});
  const [openInfoDate, setOpenInfoDate] = useState<string | null>(null);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(SIM_KEY);
      if (raw) setSim(JSON.parse(raw) as SimMap);
    } catch {
      // ignore storage errors
    }
  }, []);

  const updateSim = (updater: (prev: SimMap) => SimMap) => {
    setSim((prev) => {
      const next = updater(prev);
      try {
        localStorage.setItem(SIM_KEY, JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
  };

  const rows = useMemo(() => {
    const list: UnmarkedRow[] = [];
    const dates = Object.keys(datewise)
      .filter((d) => d <= today)
      .sort()
      .reverse();

    for (const d of dates) {
      if (holidayReason(d, cal)) continue;
      const logs = getErpDay(datewise, d);
      if (logs.length === 0) continue;
      if (logs.some((l) => l.code === "HCL Tech.")) continue;

      const erp = sumLogs(logs);
      if (erp.held <= 0 || erp.held >= lpd) continue;

      const missing = lpd - erp.held;
      const grp: UnmarkedRow["group"] =
        erp.present === erp.held ? "full" : erp.present > 0 ? "intermediate" : "zero";

      const subjectsText = logs
        .map((l) => {
          const label = shortSubjectLabel(l.code, l.name);
          const h = Math.max(1, Number(l.held) || 1);
          const p = l.present !== undefined ? Number(l.present) : l.status === "P" ? h : 0;
          if (p < h && erp.present > 0 && erp.present < erp.held) return `${label} (${p}/${h})`;
          return h > 1 ? `${label} (${h}p)` : label;
        })
        .join(", ");

      list.push({
        date: d,
        dateLabel: formatISO(d, { day: "numeric", month: "short" }),
        dayLabel: formatISO(d, { weekday: "short" }),
        erpPresent: erp.present,
        erpHeld: erp.held,
        missing,
        group: grp,
        subjectsText,
        possibleUnmarked: inferMissingSubjects(datewise, d, lpd),
      });
    }
    return list;
  }, [datewise, today, cal, lpd]);

  const counts = useMemo(
    () => ({
      all: rows.length,
      full: rows.filter((r) => r.group === "full").length,
      intermediate: rows.filter((r) => r.group === "intermediate").length,
      zero: rows.filter((r) => r.group === "zero").length,
    }),
    [rows]
  );

  const visibleRows = useMemo(
    () => (group === "all" ? rows : rows.filter((r) => r.group === group)),
    [rows, group]
  );

  const simulation = useMemo(() => {
    let addedPresent = 0;
    let addedHeld = 0;
    let checkedDays = 0;

    for (const r of rows) {
      const entry = sim[r.date];
      if (!entry?.checked) continue;
      checkedDays++;
      const exH = effectiveExtraHeld(r, entry);
      const exP =
        r.group === "full"
          ? (entry.mode ?? "P") === "P"
            ? exH
            : 0
          : Math.max(0, Math.min(exH, entry.extraPresent));
      addedHeld += exH;
      addedPresent += exP;
    }

    const simHeld = metrics.totalHeld + addedHeld;
    const simPresent = metrics.totalPresent + addedPresent;
    const simPct = pct(simPresent, simHeld);
    const diffPct = simPct - metrics.percentage;
    const T = metrics.targetPercentage;
    const isAbove = simHeld > 0 && 100 * simPresent >= T * simHeld;
    const safe = isAbove ? safeSkips(simPresent, simHeld, T) : 0;
    const need = isAbove ? 0 : lecturesNeeded(simPresent, simHeld, T);

    const L = horizon.lecturesLeft;
    const finalHeld = simHeld + L;
    const reqFinalP = Math.ceil((T * finalHeld) / 100);
    const minToAttend = Math.max(0, reqFinalP - simPresent);
    const canReach = minToAttend <= L;

    return {
      checkedDays,
      addedPresent,
      addedHeld,
      simPresent,
      simHeld,
      simPct,
      diffPct,
      isAbove,
      safe,
      need,
      minToAttend: Math.min(minToAttend, L),
      canReach,
      maxSkip: canReach ? L - minToAttend : 0,
      attendAllPct: pct(simPresent + L, finalHeld),
    };
  }, [rows, sim, metrics, horizon]);

  const toggleRow = (r: UnmarkedRow) => {
    updateSim((prev) => {
      const cur = prev[r.date];
      if (cur?.checked) {
        const next = { ...prev };
        delete next[r.date];
        return next;
      }
      const exH = effectiveExtraHeld(r, cur);
      return {
        ...prev,
        [r.date]: {
          ...cur,
          checked: true,
          mode: cur?.mode ?? (r.group === "zero" ? "A" : "P"),
          extraPresent: cur?.extraPresent ?? (r.group === "zero" ? 0 : exH),
        },
      };
    });
  };

  const setRowExtra = (r: UnmarkedRow, extraPresent: number) => {
    const exH = effectiveExtraHeld(r, sim[r.date]);
    const clamped = Math.max(0, Math.min(exH, extraPresent));
    updateSim((prev) => ({
      ...prev,
      [r.date]: {
        ...prev[r.date],
        checked: true,
        mode: clamped === 0 ? "A" : "P",
        extraPresent: clamped,
      },
    }));
  };

  const setFullClassesHeld = (r: UnmarkedRow, classesHeld: number) => {
    const clampedHeld = Math.max(r.erpHeld, Math.min(12, classesHeld));
    const exH = clampedHeld - r.erpHeld;
    updateSim((prev) => {
      const cur = prev[r.date];
      const mode = cur?.mode ?? "P";
      return {
        ...prev,
        [r.date]: {
          checked: true,
          classesHeld: clampedHeld,
          mode,
          extraPresent: mode === "P" ? exH : 0,
        },
      };
    });
  };

  const allVisibleChecked = visibleRows.length > 0 && visibleRows.every((r) => sim[r.date]?.checked);

  const toggleAllVisible = () => {
    updateSim((prev) => {
      const next = { ...prev };
      if (allVisibleChecked) {
        for (const r of visibleRows) delete next[r.date];
      } else {
        for (const r of visibleRows) {
          next[r.date] = {
            checked: true,
            extraPresent: prev[r.date]?.extraPresent ?? defaultExtraPresent(r),
          };
        }
      }
      return next;
    });
  };

  const applyPreset = (mode: "full" | "present") => {
    updateSim(() => {
      const next: SimMap = {};
      for (const r of rows) {
        if (r.group === "full" || (mode === "present" && r.group === "intermediate")) {
          next[r.date] = { checked: true, extraPresent: r.missing };
        }
      }
      return next;
    });
  };

  const clearAll = () => updateSim(() => ({}));

  if (rows.length === 0) {
    return (
      <div className="card card-pad text-center">
        <Sparkles className="mx-auto h-8 w-8 text-brand-400" />
        <h2 className="mt-3 text-xl font-bold text-white">No under-marked days found</h2>
        <p className="mx-auto mt-1.5 max-w-md text-sm text-zinc-400">
          {Object.keys(datewise).length === 0
            ? "Connect and sync your college ERP to audit days where fewer than " + lpd + " classes were marked."
            : "Every synced working day already has " + lpd + " classes marked on ERP."}
        </p>
        {Object.keys(datewise).length === 0 && onConnectErp && (
          <button type="button" onClick={onConnectErp} className="btn btn-primary mt-4">
            Connect ERP
          </button>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Header + Presets */}
      <section className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="eyebrow">ERP Audit &amp; What-If Simulator</p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-white sm:text-3xl">
            Unmarked Lectures (&lt; {lpd} on ERP)
          </h1>
          <p className="mt-1 text-sm text-zinc-400">
            Check days to include their unmarked slots as Present (P) or Absent (A) without changing your official ERP numbers.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={() => applyPreset("full")} className="btn btn-subtle btn-sm">
            Check Full-Marked (All P)
          </button>
          <button type="button" onClick={() => applyPreset("present")} className="btn btn-subtle btn-sm">
            Check All Present (&gt;0)
          </button>
          {simulation.checkedDays > 0 && (
            <button type="button" onClick={clearAll} className="btn btn-ghost btn-sm text-zinc-400">
              <RotateCcw className="h-3.5 w-3.5" /> Reset
            </button>
          )}
        </div>
      </section>

      {/* Live Comparison Banner */}
      <section className="card card-pad">
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <div className="inset-panel p-4">
            <p className="eyebrow">Current ERP (unchanged)</p>
            <div className="mt-1.5 flex items-baseline gap-2.5">
              <span className="num text-3xl font-extrabold text-white">{metrics.percentage.toFixed(2)}%</span>
              <span className="num text-xs text-zinc-400">
                {metrics.totalPresent} / {metrics.totalHeld}
              </span>
            </div>
            <p className={cn("mt-2 text-xs font-medium", metrics.isAboveTarget ? "text-emerald-300" : "text-rose-300")}>
              {metrics.isAboveTarget
                ? `Can skip ${metrics.safeBunks} lecture${metrics.safeBunks === 1 ? "" : "s"} & stay ≥ ${metrics.targetPercentage}%`
                : `Need ${Number.isFinite(metrics.classesNeeded) ? metrics.classesNeeded : "—"} in a row for ${metrics.targetPercentage}%`}
            </p>
            {!horizon.passed && (
              <p className="num mt-1 text-[0.72rem] text-zinc-500">
                {metrics.canReachTarget
                  ? `By ${horizon.cutoffLabel}: attend ${metrics.minToAttend} of ${horizon.lecturesLeft} · skip ${metrics.maxSkipsBeforeCutoff}`
                  : `By ${horizon.cutoffLabel}: attend all ${horizon.lecturesLeft} → ${formatPct(metrics.projectedIfAllAttended)}`}
              </p>
            )}
          </div>

          <div className="inset-panel border-brand-400/25 bg-brand-500/[0.06] p-4">
            <div className="flex items-center justify-between gap-2">
              <p className="eyebrow text-brand-300">After Including Checked ({simulation.checkedDays}d)</p>
              {simulation.addedHeld > 0 && (
                <span className="chip chip-brand num py-0.5 text-[0.68rem]">
                  +{simulation.addedPresent} P / +{simulation.addedHeld} H
                </span>
              )}
            </div>
            <div className="mt-1.5 flex items-baseline gap-2.5">
              <span className="num text-3xl font-extrabold text-white">{simulation.simPct.toFixed(2)}%</span>
              {simulation.addedHeld > 0 && (
                <span className={cn("num text-xs font-semibold", simulation.diffPct >= 0 ? "text-emerald-300" : "text-rose-300")}>
                  {simulation.diffPct >= 0 ? `+${simulation.diffPct.toFixed(2)}%` : `${simulation.diffPct.toFixed(2)}%`}
                </span>
              )}
              <span className="num text-xs text-zinc-400">
                {simulation.simPresent} / {simulation.simHeld}
              </span>
            </div>
            <p className={cn("mt-2 text-xs font-medium", simulation.isAbove ? "text-emerald-300" : "text-rose-300")}>
              {simulation.isAbove
                ? `Can skip ${simulation.safe} lecture${simulation.safe === 1 ? "" : "s"} & stay ≥ ${metrics.targetPercentage}%`
                : `Need ${Number.isFinite(simulation.need) ? simulation.need : "—"} in a row for ${metrics.targetPercentage}%`}
            </p>
            {!horizon.passed && (
              <p className="num mt-1 text-[0.72rem] text-zinc-400">
                {simulation.canReach
                  ? `By ${horizon.cutoffLabel}: attend ${simulation.minToAttend} of ${horizon.lecturesLeft} · skip ${simulation.maxSkip} · all → ${formatPct(simulation.attendAllPct)}`
                  : `By ${horizon.cutoffLabel}: attend all ${horizon.lecturesLeft} → ${formatPct(simulation.attendAllPct)}`}
              </p>
            )}
          </div>
        </div>
      </section>

      {/* Group Tabs */}
      <div className="flex flex-wrap items-center gap-2">
        {(
          [
            { id: "full", label: "Attended All Marked (P = H)", count: counts.full },
            { id: "intermediate", label: "Intermediate (0 < P < H)", count: counts.intermediate },
            { id: "zero", label: "Zero Attended (P = 0)", count: counts.zero },
            { id: "all", label: "All Non-8 Days", count: counts.all },
          ] as const
        ).map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setGroup(t.id)}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium transition",
              group === t.id
                ? "border-brand-400/45 bg-brand-500/15 text-white"
                : "border-white/[0.08] bg-white/[0.03] text-zinc-400 hover:border-white/[0.14] hover:text-zinc-200"
            )}
          >
            <span>{t.label}</span>
            <span className="num rounded-full bg-white/[0.08] px-1.5 py-0.5 text-[0.65rem] text-zinc-200">
              {t.count}
            </span>
          </button>
        ))}
      </div>

      {/* Structured Table */}
      <section className="card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-white/[0.07] bg-white/[0.025] text-[0.7rem] font-semibold uppercase tracking-wider text-zinc-400">
                <th className="w-10 px-4 py-3">
                  <button
                    type="button"
                    onClick={toggleAllVisible}
                    aria-label={allVisibleChecked ? "Uncheck all visible" : "Check all visible"}
                    className="flex items-center justify-center text-zinc-300 hover:text-white"
                  >
                    {allVisibleChecked ? <CheckSquare className="h-4 w-4 text-brand-400" /> : <Square className="h-4 w-4" />}
                  </button>
                </th>
                <th className="px-3 py-3">Date</th>
                <th className="px-3 py-3 text-right">ERP</th>
                <th className="px-3 py-3 text-right">Unmarked</th>
                <th className="px-3 py-3">Add as P / A</th>
                <th className="px-4 py-3">Subjects Marked</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.05]">
              {visibleRows.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-10 text-center text-sm text-zinc-500">
                    No days in this category.
                  </td>
                </tr>
              ) : (
                visibleRows.map((r) => {
                  const entry = sim[r.date];
                  const checked = !!entry?.checked;
                  const classesHeld = r.group === "full" ? (entry?.classesHeld ?? lpd) : lpd;
                  const exH = effectiveExtraHeld(r, entry);
                  const mode = entry?.mode ?? (r.group === "zero" ? "A" : "P");
                  const extraP =
                    r.group === "full"
                      ? mode === "P"
                        ? exH
                        : 0
                      : Math.max(0, Math.min(exH, entry?.extraPresent ?? defaultExtraPresent(r)));
                  const extraA = exH - extraP;

                  return (
                    <tr
                      key={r.date}
                      className={cn(
                        "transition-colors",
                        checked ? "bg-brand-500/[0.06]" : "hover:bg-white/[0.02]"
                      )}
                    >
                      <td className="px-4 py-3">
                        <button
                          type="button"
                          onClick={() => toggleRow(r)}
                          aria-label={`Include ${r.dateLabel}`}
                          className="flex items-center justify-center text-zinc-400 hover:text-white"
                        >
                          {checked ? (
                            <span className="flex h-4 w-4 items-center justify-center rounded bg-brand-500 text-white">
                              <Check className="h-3 w-3" strokeWidth={3} />
                            </span>
                          ) : (
                            <Square className="h-4 w-4" />
                          )}
                        </button>
                      </td>
                      <td className="whitespace-nowrap px-3 py-3">
                        <span className="font-semibold text-white">{r.dateLabel}</span>
                        <span className="ml-1.5 text-xs text-zinc-500">{r.dayLabel}</span>
                      </td>
                      <td className="num whitespace-nowrap px-3 py-3 text-right">
                        <span
                          className={cn(
                            "font-semibold",
                            r.group === "full"
                              ? "text-emerald-300"
                              : r.group === "intermediate"
                              ? "text-amber-300"
                              : "text-rose-300"
                          )}
                        >
                          {r.erpPresent}/{r.erpHeld}
                        </span>
                      </td>
                      <td className="num whitespace-nowrap px-3 py-3 text-right text-zinc-300">
                        +{exH}
                      </td>
                      <td className="whitespace-nowrap px-3 py-3">
                        {r.group === "intermediate" ? (
                          <div className="flex items-center gap-2">
                            <Stepper
                              size="sm"
                              value={extraP}
                              min={0}
                              max={exH}
                              onChange={(v) => setRowExtra(r, v)}
                            />
                            <span className="num text-[0.7rem] text-zinc-400">
                              {extraP}P · {extraA}A
                            </span>
                          </div>
                        ) : r.group === "full" ? (
                          <div className="flex flex-wrap items-center gap-2">
                            <div className="flex items-center gap-1.5" title="Total classes that actually happened this day">
                              <span className="text-[0.7rem] text-zinc-500">Held</span>
                              <Stepper
                                size="sm"
                                value={classesHeld}
                                min={r.erpHeld}
                                max={12}
                                onChange={(v) => setFullClassesHeld(r, v)}
                              />
                            </div>
                            <div className="inline-flex rounded-lg border border-white/[0.08] bg-white/[0.03] p-0.5 text-xs">
                              <button
                                type="button"
                                onClick={() => setRowExtra(r, exH)}
                                className={cn(
                                  "rounded-md px-2 py-1 font-medium transition",
                                  checked && mode === "P"
                                    ? "bg-emerald-500/20 text-emerald-300"
                                    : "text-zinc-400 hover:text-white"
                                )}
                              >
                                All P
                              </button>
                              <button
                                type="button"
                                onClick={() => setRowExtra(r, 0)}
                                className={cn(
                                  "rounded-md px-2 py-1 font-medium transition",
                                  checked && mode === "A"
                                    ? "bg-rose-500/20 text-rose-300"
                                    : "text-zinc-400 hover:text-white"
                                )}
                              >
                                All A
                              </button>
                            </div>
                          </div>
                        ) : (
                          <div className="inline-flex rounded-lg border border-white/[0.08] bg-white/[0.03] p-0.5 text-xs">
                            <button
                              type="button"
                              onClick={() => setRowExtra(r, exH)}
                              className={cn(
                                "rounded-md px-2 py-1 font-medium transition",
                                checked && mode === "P"
                                  ? "bg-emerald-500/20 text-emerald-300"
                                  : "text-zinc-400 hover:text-white"
                              )}
                            >
                              All P
                            </button>
                            <button
                              type="button"
                              onClick={() => setRowExtra(r, 0)}
                              className={cn(
                                "rounded-md px-2 py-1 font-medium transition",
                                checked && mode === "A"
                                  ? "bg-rose-500/20 text-rose-300"
                                  : "text-zinc-400 hover:text-white"
                              )}
                            >
                              All A
                            </button>
                          </div>
                        )}
                      </td>
                      <td className="min-w-[14rem] px-4 py-3 text-xs text-zinc-400">
                        <div className="flex items-start gap-2">
                          <span className="flex-1">{r.subjectsText}</span>
                          {r.possibleUnmarked.length > 0 && (
                            <button
                              type="button"
                              onClick={() => setOpenInfoDate((cur) => (cur === r.date ? null : r.date))}
                              title={`Possible unmarked: ${r.possibleUnmarked.map((x) => (x.periods > 1 ? `${x.label} (${x.periods}p)` : x.label)).join(", ")}`}
                              aria-label="Show possible unmarked classes"
                              className={cn(
                                "mt-0.5 shrink-0 rounded-full p-0.5 transition",
                                openInfoDate === r.date
                                  ? "bg-brand-500/20 text-brand-300"
                                  : "text-zinc-500 hover:bg-white/[0.06] hover:text-zinc-200"
                              )}
                            >
                              <Info className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                        {openInfoDate === r.date && r.possibleUnmarked.length > 0 && (
                          <div className="mt-1.5 rounded-lg border border-brand-400/20 bg-brand-500/[0.08] px-2.5 py-1.5 text-[0.7rem] text-brand-200">
                            <span className="font-semibold text-brand-300">Possible unmarked:</span>{" "}
                            {r.possibleUnmarked
                              .map((x) => (x.periods > 1 ? `${x.label} (${x.periods}p)` : x.label))
                              .join(", ")}
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
