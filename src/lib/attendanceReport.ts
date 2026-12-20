import { AcademicCalendar } from "./academicCalendar";
import { ACTUALS_START_DATE } from "./attendanceEngine";
import { addDays, COLLEGE_TZ, formatISO } from "./dates";
import { buildDay } from "./schedule";
import { ActualsMap, DatewiseMap, PlanMap, SubjectRecord } from "./types";

export type ReportDayStatus = "marked" | "partial" | "unmarked" | "holiday" | "weekend" | "future";

export interface ReportRow {
  date: string;
  dayLabel: string;
  status: ReportDayStatus;
  statusText: string;
  erpHeld: number;
  erpPresent: number;
  actualHeld?: number;
  actualPresent?: number;
  deltaHeld?: number;
  deltaPresent?: number;
  expectedLectures: number;
  missing: number;
  subjectsSummary: string;
  note?: string;
}

export interface ReportSummary {
  fromDate: string;
  toDate: string;
  lecturesPerDay: number;
  targetPercentage: number;
  workingDays: number;
  fullDays: number;
  partialDays: number;
  unmarkedDays: number;
  underExpectedDays: number;
  totalErpHeld: number;
  totalErpPresent: number;
  totalMissing: number;
  erpPercentage: number;
  hasActuals: boolean;
  actualDeltaPresent: number;
  actualDeltaHeld: number;
}

export interface AttendanceReportData {
  summary: ReportSummary;
  rows: ReportRow[];
}

export function buildAttendanceReport(params: {
  fromDate: string;
  toDate: string;
  today: string;
  cal: AcademicCalendar;
  datewise: DatewiseMap;
  subjects: SubjectRecord[];
  plan: PlanMap;
  todayTotals: { held: number; present: number };
  targetPercentage: number;
  actuals?: ActualsMap;
  onlyUnderExpected?: boolean;
}): AttendanceReportData {
  const { fromDate, toDate, today, cal, datewise, subjects, plan, todayTotals, targetPercentage, actuals, onlyUnderExpected } = params;
  const start = fromDate <= toDate ? fromDate : toDate;
  const end = fromDate <= toDate ? toDate : fromDate;

  const ctx = { today, cal, datewise, subjects, plan, todayTotals };
  const allRows: ReportRow[] = [];

  let workingDays = 0;
  let fullDays = 0;
  let partialDays = 0;
  let unmarkedDays = 0;
  let totalErpHeld = 0;
  let totalErpPresent = 0;
  let totalMissing = 0;
  let hasActuals = false;
  let actualDeltaPresent = 0;
  let actualDeltaHeld = 0;

  let d = start;
  for (let i = 0; i < 400 && d <= end; i++, d = addDays(d, 1)) {
    const info = buildDay(d, ctx);
    const lpd = cal.lecturesPerDay;
    const erpPeriods = info.periods.filter((p) => p.source === "erp");
    const subjectsSummary =
      erpPeriods.length > 0
        ? erpPeriods.map((p) => `${p.code} (${p.present}/${p.held})`).join(" · ")
        : info.closedReason || info.scheduleNote || "—";

    let status: ReportDayStatus;
    let statusText: string;
    let missing = 0;

    if (info.kind === "future") {
      if (info.closedReason === "Weekend") {
        status = "weekend";
        statusText = "Weekend";
      } else if (info.closedReason || info.afterCutoff) {
        status = "holiday";
        statusText = info.closedReason || "After cutoff";
      } else {
        status = "future";
        statusText = "Upcoming";
      }
    } else if (info.erpHeld > 0) {
      // Any past/today date with ERP records counts toward ERP totals
      totalErpHeld += info.erpHeld;
      totalErpPresent += info.erpPresent;
      if (info.isWorking || info.kind === "today") {
        workingDays++;
        if (info.erpHeld >= lpd) {
          status = "marked";
          statusText = "Marked";
          fullDays++;
        } else {
          status = "partial";
          statusText = `Partial (<${lpd})`;
          partialDays++;
          missing = lpd - info.erpHeld;
          totalMissing += missing;
        }
      } else {
        // Extra class on weekend/holiday
        status = info.erpHeld >= lpd ? "marked" : "partial";
        statusText = info.erpHeld >= lpd ? "Marked (Extra)" : `Partial (${info.erpHeld}/${lpd})`;
      }
    } else if (info.closedReason === "Weekend") {
      status = "weekend";
      statusText = "Weekend";
    } else if (info.closedReason || info.afterCutoff) {
      status = "holiday";
      statusText = info.closedReason || "After cutoff";
    } else {
      workingDays++;
      unmarkedDays++;
      status = "unmarked";
      statusText = "Unmarked";
      missing = lpd;
      totalMissing += missing;
    }

    const actualEntry = d >= ACTUALS_START_DATE && d <= today ? actuals?.[d] : undefined;
    const actualHeld = actualEntry ? Math.max(0, Math.round(actualEntry.held)) : undefined;
    const actualPresent = actualEntry && actualHeld !== undefined ? Math.max(0, Math.min(actualHeld, Math.round(actualEntry.present))) : undefined;
    const deltaHeld = actualHeld !== undefined ? actualHeld - info.erpHeld : undefined;
    const deltaPresent = actualPresent !== undefined ? actualPresent - info.erpPresent : undefined;
    if (deltaHeld !== undefined && deltaPresent !== undefined && (deltaHeld !== 0 || deltaPresent !== 0)) {
      hasActuals = true;
      actualDeltaHeld += deltaHeld;
      actualDeltaPresent += deltaPresent;
    }

    allRows.push({
      date: d,
      dayLabel: formatISO(d, { weekday: "short", day: "2-digit", month: "short", year: "numeric" }),
      status,
      statusText,
      erpHeld: info.erpHeld,
      erpPresent: info.erpPresent,
      actualHeld,
      actualPresent,
      deltaHeld,
      deltaPresent,
      expectedLectures: status === "weekend" || status === "holiday" ? 0 : lpd,
      missing,
      subjectsSummary,
      note: info.scheduleNote,
    });
  }

  const rows = onlyUnderExpected
    ? allRows.filter((r) => r.status === "partial" || r.status === "unmarked")
    : allRows;

  return {
    summary: {
      fromDate: start,
      toDate: end,
      lecturesPerDay: cal.lecturesPerDay,
      targetPercentage,
      workingDays,
      fullDays,
      partialDays,
      unmarkedDays,
      underExpectedDays: partialDays + unmarkedDays,
      totalErpHeld,
      totalErpPresent,
      totalMissing,
      erpPercentage: totalErpHeld > 0 ? (totalErpPresent / totalErpHeld) * 100 : 0,
      hasActuals,
      actualDeltaPresent,
      actualDeltaHeld,
    },
    rows,
  };
}

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export async function loadLogoDataUrl(): Promise<string> {
  try {
    const res = await fetch("/logo-256.png");
    if (!res.ok) return "";
    const blob = await res.blob();
    return await new Promise<string>((resolve) => {
      const reader = new FileReader();
      reader.onloadend = () => resolve(typeof reader.result === "string" ? reader.result : "");
      reader.onerror = () => resolve("");
      reader.readAsDataURL(blob);
    });
  } catch {
    return "";
  }
}

export function generateReportHtml(data: AttendanceReportData, opts: { logoDataUrl?: string; studentId?: string } = {}): string {
  const { summary: s, rows } = data;
  const generatedAt = new Intl.DateTimeFormat("en-GB", {
    timeZone: COLLEGE_TZ,
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date());

  const fromNice = formatISO(s.fromDate, { day: "numeric", month: "short", year: "numeric" });
  const toNice = formatISO(s.toDate, { day: "numeric", month: "short", year: "numeric" });

  const badgeClass = (st: ReportDayStatus) => {
    switch (st) {
      case "marked":
        return "badge badge-ok";
      case "partial":
        return "badge badge-warn";
      case "unmarked":
        return "badge badge-miss";
      case "holiday":
        return "badge badge-hol";
      default:
        return "badge badge-muted";
    }
  };

  const colCount = s.hasActuals ? 7 : 6;
  const rowsHtml =
    rows.length === 0
      ? `<tr><td colspan="${colCount}" class="empty">No matching days in this date range.</td></tr>`
      : rows
          .map((r) => {
            const actualCell = s.hasActuals
              ? `<td class="num right">${
                  r.actualHeld !== undefined && r.actualPresent !== undefined
                    ? `${r.actualPresent}/${r.actualHeld}${
                        r.deltaPresent || r.deltaHeld
                          ? ` <span class="note">(${r.deltaPresent! >= 0 ? "+" : ""}${r.deltaPresent}P / ${r.deltaHeld! >= 0 ? "+" : ""}${r.deltaHeld}H)</span>`
                          : ""
                      }`
                    : "—"
                }</td>`
              : "";
            return `<tr>
          <td class="num nowrap">${escapeHtml(r.dayLabel)}</td>
          <td><span class="${badgeClass(r.status)}">${escapeHtml(r.statusText)}</span></td>
          <td class="num right">${r.expectedLectures > 0 || r.erpHeld > 0 ? `${r.erpHeld} / ${s.lecturesPerDay}` : "—"}</td>
          <td class="num right">${r.erpHeld > 0 ? `${r.erpPresent} / ${r.erpHeld}` : "—"}</td>
          ${actualCell}
          <td class="num right ${r.missing > 0 ? "miss-num" : ""}">${r.missing > 0 ? `-${r.missing}` : "0"}</td>
          <td class="subj">${escapeHtml(r.subjectsSummary)}${r.note && r.subjectsSummary !== r.note ? `<span class="note"> · ${escapeHtml(r.note)}</span>` : ""}</td>
        </tr>`;
          })
          .join("\n");

  const logoImg = opts.logoDataUrl
    ? `<img src="${opts.logoDataUrl}" alt="AttendX" class="logo" />`
    : `<div class="logo-fallback">AX</div>`;

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>AttendX ERP Report · ${escapeHtml(fromNice)} – ${escapeHtml(toNice)}</title>
<style>
  :root {
    --bg: #07080c;
    --surface: #0b0c11;
    --surface-2: #12141c;
    --border: rgba(255,255,255,0.09);
    --text: #f4f4f5;
    --muted: #a1a1aa;
    --dim: #71717a;
    --brand: #2f8cff;
    --ok-bg: rgba(16,185,129,0.12);
    --ok-fg: #6ee7b7;
    --warn-bg: rgba(245,158,11,0.14);
    --warn-fg: #fcd34d;
    --miss-bg: rgba(244,63,94,0.14);
    --miss-fg: #fda4af;
    --hol-bg: rgba(139,92,246,0.14);
    --hol-fg: #c4b5fd;
  }
  * { box-sizing: border-box; }
  body {
    margin: 0;
    padding: 32px 20px 48px;
    background: var(--bg);
    color: var(--text);
    font-family: -apple-system, BlinkMacSystemFont, "Inter", "Segoe UI", system-ui, sans-serif;
    font-size: 13px;
    line-height: 1.5;
    -webkit-font-smoothing: antialiased;
  }
  .wrap { max-width: 960px; margin: 0 auto; }
  .header {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    align-items: flex-start;
    gap: 16px;
    padding-bottom: 20px;
    border-bottom: 1px solid var(--border);
  }
  .brand { display: flex; align-items: center; gap: 12px; }
  .logo { width: 38px; height: 38px; object-fit: contain; }
  .logo-fallback {
    width: 38px; height: 38px; border-radius: 10px; background: var(--brand);
    color: #fff; font-weight: 800; display: grid; place-items: center; font-size: 14px;
  }
  .wordmark { font-size: 20px; font-weight: 800; letter-spacing: -0.04em; }
  .wordmark span { color: var(--brand); }
  .subtitle { font-size: 12px; color: var(--muted); margin-top: 2px; }
  .meta { text-align: right; font-size: 12px; color: var(--muted); }
  .meta strong { color: var(--text); font-weight: 600; }

  .kpis {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 12px;
    margin: 20px 0 24px;
  }
  .kpi {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: 14px;
    padding: 14px 16px;
  }
  .kpi-label {
    font-size: 11px;
    text-transform: uppercase;
    letter-spacing: 0.08em;
    color: var(--dim);
    font-weight: 600;
  }
  .kpi-val {
    margin-top: 6px;
    font-size: 22px;
    font-weight: 700;
    letter-spacing: -0.02em;
    font-variant-numeric: tabular-nums;
  }
  .kpi-sub { margin-top: 2px; font-size: 11px; color: var(--muted); font-variant-numeric: tabular-nums; }

  .table-wrap {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: 14px;
    overflow: hidden;
  }
  table { width: 100%; border-collapse: collapse; text-align: left; }
  th {
    background: var(--surface-2);
    color: var(--muted);
    font-size: 11px;
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.06em;
    padding: 11px 14px;
    border-bottom: 1px solid var(--border);
  }
  td {
    padding: 10px 14px;
    border-bottom: 1px solid var(--border);
    vertical-align: top;
  }
  tr:last-child td { border-bottom: none; }
  .num { font-variant-numeric: tabular-nums; }
  .right { text-align: right; }
  .nowrap { white-space: nowrap; }
  .subj { color: var(--muted); font-size: 12px; max-width: 340px; }
  .note { color: var(--dim); }
  .miss-num { color: var(--miss-fg); font-weight: 600; }
  .empty { text-align: center; padding: 28px; color: var(--dim); }

  .badge {
    display: inline-block;
    padding: 2px 8px;
    border-radius: 999px;
    font-size: 11px;
    font-weight: 600;
    white-space: nowrap;
  }
  .badge-ok { background: var(--ok-bg); color: var(--ok-fg); }
  .badge-warn { background: var(--warn-bg); color: var(--warn-fg); }
  .badge-miss { background: var(--miss-bg); color: var(--miss-fg); }
  .badge-hol { background: var(--hol-bg); color: var(--hol-fg); }
  .badge-muted { background: rgba(255,255,255,0.06); color: var(--dim); }

  .footer {
    margin-top: 20px;
    display: flex;
    justify-content: space-between;
    flex-wrap: wrap;
    gap: 8px;
    font-size: 11px;
    color: var(--dim);
  }

  @media (max-width: 680px) {
    .kpis { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    .meta { text-align: left; }
  }

  @media print {
    :root {
      --bg: #ffffff;
      --surface: #ffffff;
      --surface-2: #f4f4f5;
      --border: #e4e4e7;
      --text: #09090b;
      --muted: #52525b;
      --dim: #71717a;
      --ok-bg: #ecfdf5;
      --ok-fg: #047857;
      --warn-bg: #fffbeb;
      --warn-fg: #b45309;
      --miss-bg: #fff1f2;
      --miss-fg: #be123c;
      --hol-bg: #f5f3ff;
      --hol-fg: #6d28d9;
    }
    body { padding: 0; font-size: 11.5px; }
    .kpi, .table-wrap { border-radius: 8px; }
    tr { break-inside: avoid; }
  }
</style>
</head>
<body>
  <div class="wrap">
    <header class="header">
      <div class="brand">
        ${logoImg}
        <div>
          <div class="wordmark">Attend<span>X</span></div>
          <div class="subtitle">ERP Attendance &amp; Marking Audit</div>
        </div>
      </div>
      <div class="meta">
        <div><strong>${escapeHtml(fromNice)}</strong> &mdash; <strong>${escapeHtml(toNice)}</strong></div>
        <div>Expected: ${s.lecturesPerDay} lectures/day · Target: ${s.targetPercentage}%${opts.studentId ? ` · ID: ${escapeHtml(opts.studentId)}` : ""}</div>
        <div>Generated ${escapeHtml(generatedAt)} IST</div>
      </div>
    </header>

    <section class="kpis">
      <div class="kpi">
        <div class="kpi-label">Working days</div>
        <div class="kpi-val">${s.workingDays}</div>
        <div class="kpi-sub">${s.fullDays} full (&ge;${s.lecturesPerDay})</div>
      </div>
      <div class="kpi">
        <div class="kpi-label">Under ${s.lecturesPerDay} on ERP</div>
        <div class="kpi-val" style="color: ${s.underExpectedDays > 0 ? "var(--warn-fg)" : "var(--ok-fg)"}">${s.underExpectedDays}</div>
        <div class="kpi-sub">${s.partialDays} partial · ${s.unmarkedDays} unmarked</div>
      </div>
      <div class="kpi">
        <div class="kpi-label">ERP classes marked</div>
        <div class="kpi-val">${s.totalErpHeld}</div>
        <div class="kpi-sub">${s.totalMissing} slots unmarked</div>
      </div>
      <div class="kpi">
        <div class="kpi-label">Range attendance</div>
        <div class="kpi-val">${s.erpPercentage.toFixed(2)}%</div>
        <div class="kpi-sub">${s.totalErpPresent} / ${s.totalErpHeld} attended</div>
      </div>
    </section>

    <div class="table-wrap">
      <table>
        <thead>
          <tr>
            <th>Date</th>
            <th>ERP Status</th>
            <th class="right">Marked</th>
            <th class="right">Attended</th>
            ${s.hasActuals ? `<th class="right">Actual (&Delta; vs ERP)</th>` : ""}
            <th class="right">Missing</th>
            <th>Subjects / Notes</th>
          </tr>
        </thead>
        <tbody>
          ${rowsHtml}
        </tbody>
      </table>
    </div>

    <footer class="footer">
      <span>AttendX · College Attendance Tracker</span>
      <span>Figures reflect synced ERP date-wise logs.</span>
    </footer>
  </div>
</body>
</html>`;
}

export function downloadReportHtml(html: string, fromDate: string, toDate: string) {
  const blob = new Blob([html], { type: "text/html;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `attendx-erp-report-${fromDate}-to-${toDate}.html`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function printReportHtml(html: string): boolean {
  const win = window.open("", "_blank", "noopener,noreferrer");
  if (!win) return false;
  win.document.open();
  win.document.write(html);
  win.document.close();
  win.focus();
  setTimeout(() => {
    win.print();
  }, 250);
  return true;
}
