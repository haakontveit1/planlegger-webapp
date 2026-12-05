"use client";
import { useEffect, useState, useMemo } from "react";
import {
  ResponsiveContainer, LineChart, Line, XAxis, YAxis,
  Tooltip, CartesianGrid,
} from "recharts";

// ── Types ─────────────────────────────────────────────────────────────────────

interface WeightLog { date: string; weightKg: number }

type WeightGoal =
  | { type: "target-date"; targetDate: string; targetWeight: number }
  | { type: "rate"; rateKgPerWeek: number; startDate: string; startWeight: number };

type HistoryWindow = "1w" | "1m" | "3m" | "1y" | "all";
type WithingsWindow = "1m" | "3m" | "6m" | "all";

type Row = { date: string; type: number; value: number };

// ── Config ────────────────────────────────────────────────────────────────────

const CHART_STYLE = {
  grid: "rgba(255,255,255,0.06)",
  axis: "#6b7280",
  tooltip: { background: "#1C1C1E", border: "1px solid rgba(255,255,255,0.1)", borderRadius: 8, fontSize: 12 },
};

// Grouped layout: type 1 (Vekt) is NOT shown here — it lives in the top weight tracker
const METRIC_GROUPS: { label?: string; metrics: { type: number; label: string; unit: string; color: string; decimals: number }[] }[] = [
  {
    label: "Fett",
    metrics: [
      { type: 6,  label: "Fettprosent", unit: "%",  color: "#F59E0B", decimals: 1 },
      { type: 8,  label: "Fettmasse",   unit: "kg", color: "#F87171", decimals: 1 },
    ],
  },
  {
    label: "Muskel & masse",
    metrics: [
      { type: 76, label: "Muskelmasse", unit: "kg", color: "#60A5FA", decimals: 1 },
      { type: 5,  label: "Mager masse", unit: "kg", color: "#34D399", decimals: 1 },
    ],
  },
  {
    metrics: [{ type: 77, label: "Hydrering", unit: "kg", color: "#38BDF8", decimals: 1 }],
  },
  {
    metrics: [{ type: 88, label: "Benmasse",  unit: "kg", color: "#A78BFA", decimals: 2 }],
  },
];

// ── Helpers ───────────────────────────────────────────────────────────────────

function fmtDate(iso: string) {
  const d = new Date(iso + "T00:00:00");
  return d.toLocaleDateString("no-NO", { day: "numeric", month: "short" });
}

function localDateStr(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function windowCutoff(w: HistoryWindow): string | null {
  if (w === "all") return null;
  const d = new Date();
  if (w === "1w") d.setDate(d.getDate() - 7);
  else if (w === "1m") d.setMonth(d.getMonth() - 1);
  else if (w === "3m") d.setMonth(d.getMonth() - 3);
  else if (w === "1y") d.setFullYear(d.getFullYear() - 1);
  return localDateStr(d);
}

function withingsCutoff(w: WithingsWindow): string | null {
  if (w === "all") return null;
  const d = new Date();
  if (w === "1m") d.setMonth(d.getMonth() - 1);
  else if (w === "3m") d.setMonth(d.getMonth() - 3);
  else if (w === "6m") d.setMonth(d.getMonth() - 6);
  return localDateStr(d);
}

// Fill a date range so each day has a slot (null = no measurement that day)
function fillDateRange(
  data: { date: string; value: number }[],
  from: string,
  to: string,
): { date: string; value: number | null }[] {
  const map = new Map(data.map(d => [d.date, d.value]));
  const result: { date: string; value: number | null }[] = [];
  const cur = new Date(from + "T00:00:00");
  const end = new Date(to + "T00:00:00");
  while (cur <= end) {
    const ds = localDateStr(cur);
    result.push({ date: fmtDate(ds), value: map.get(ds) ?? null });
    cur.setDate(cur.getDate() + 1);
  }
  return result;
}

function computeGoalLine(
  logs: WeightLog[],
  goal: WeightGoal,
): { date: string; goal: number }[] {
  if (logs.length === 0) return [];
  const sorted = [...logs].sort((a, b) => a.date.localeCompare(b.date));
  const result: { date: string; goal: number }[] = [];

  if (goal.type === "target-date") {
    const latest = sorted[sorted.length - 1];
    const latestDate = new Date(latest.date + "T00:00:00");
    const endDate = new Date(goal.targetDate + "T00:00:00");
    const totalMs = endDate.getTime() - latestDate.getTime();
    if (totalMs <= 0) return [];
    const cur = new Date(latestDate);
    while (cur <= endDate) {
      const frac = (cur.getTime() - latestDate.getTime()) / totalMs;
      result.push({ date: localDateStr(cur), goal: Math.round((latest.weightKg + (goal.targetWeight - latest.weightKg) * frac) * 10) / 10 });
      cur.setDate(cur.getDate() + 1);
    }
  } else {
    const { rateKgPerWeek, startDate, startWeight } = goal;
    if (!startDate || isNaN(startWeight) || isNaN(rateKgPerWeek)) return [];
    const ratePerDay = rateKgPerWeek / 7;
    const goalStart = new Date(startDate + "T00:00:00");
    const end = new Date(); end.setDate(end.getDate() + 90);
    const cur = new Date(goalStart);
    while (cur <= end) {
      const days = (cur.getTime() - goalStart.getTime()) / 86400000;
      const goalVal = Math.round((startWeight + ratePerDay * days) * 100) / 100;
      if (!isNaN(goalVal)) result.push({ date: localDateStr(cur), goal: goalVal });
      cur.setDate(cur.getDate() + 1);
    }
  }
  return result;
}

// ── Components ────────────────────────────────────────────────────────────────

function EmptyChart({ message }: { message: string }) {
  return (
    <div className="h-32 flex items-center justify-center text-sm text-textMuted">
      {message}
    </div>
  );
}

function MetricChart({
  label, unit, color, decimals, data, fromDate, toDate,
}: {
  label: string; unit: string; color: string; decimals: number;
  data: { date: string; value: number }[];
  fromDate: string; toDate: string;
}) {
  if (data.length === 0) return <EmptyChart message="Ingen data" />;

  const latest = data[data.length - 1];
  const first = data[0];
  const delta = latest.value - first.value;
  const sign = delta >= 0 ? "+" : "";
  const chartData = fillDateRange(data, fromDate, toDate);
  const minVal = Math.min(...data.map(d => d.value));
  const maxVal = Math.max(...data.map(d => d.value));
  const pad = (maxVal - minVal) * 0.1 || 0.5;

  return (
    <div>
      <div className="flex items-start justify-between mb-0.5">
        <span className="text-xs font-semibold text-textSecondary">{label}</span>
        <div className="text-right">
          <span className="text-lg font-bold text-textPrimary">{latest.value.toFixed(decimals)}</span>
          <span className="text-xs text-textMuted ml-1">{unit}</span>
        </div>
      </div>
      <p className="text-xs text-textMuted mb-2">
        {fmtDate(latest.date)} ·{" "}
        <span className={delta >= 0 ? "text-green-400" : "text-red-400"}>
          {sign}{delta.toFixed(decimals)} {unit}
        </span>
      </p>
      <ResponsiveContainer width="100%" height={130}>
        <LineChart data={chartData} margin={{ top: 2, right: 2, left: -24, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.05)" />
          <XAxis dataKey="date" tick={{ fontSize: 9, fill: "var(--color-textMuted)" }} tickLine={false} axisLine={false} interval="preserveStartEnd" />
          <YAxis tick={{ fontSize: 9, fill: "var(--color-textMuted)" }} tickLine={false} axisLine={false} domain={[minVal - pad, maxVal + pad]} tickFormatter={(v: number) => v.toFixed(decimals)} />
          <Tooltip
            contentStyle={{ background: "var(--color-surfaceElevated)", border: "1px solid var(--color-border)", borderRadius: 8, fontSize: 11 }}
            formatter={(v) => v === null ? null : [`${Number(v).toFixed(decimals)} ${unit}`, label]}
            labelStyle={{ color: "var(--color-textMuted)" }}
          />
          <Line type="monotone" dataKey="value" stroke={color} strokeWidth={2} dot={false} activeDot={{ r: 4 }} connectNulls={false} />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}

function MetricGroupCard({
  group, byType, fromDate, toDate,
}: {
  group: typeof METRIC_GROUPS[number];
  byType: Map<number, { date: string; value: number }[]>;
  fromDate: string;
  toDate: string;
}) {
  const hasData = group.metrics.some(m => (byType.get(m.type)?.length ?? 0) > 0);
  if (!hasData) return null;

  const isSolo = group.metrics.length === 1;

  return (
    <div className="bg-surface rounded-xl border border-border p-5">
      {group.label && <h3 className="text-sm font-semibold text-textPrimary mb-4">{group.label}</h3>}
      <div className={isSolo ? "" : "grid grid-cols-1 sm:grid-cols-2 gap-6"}>
        {group.metrics.map(m => (
          <MetricChart
            key={m.type}
            label={m.label}
            unit={m.unit}
            color={m.color}
            decimals={m.decimals}
            data={byType.get(m.type) ?? []}
            fromDate={fromDate}
            toDate={toDate}
          />
        ))}
      </div>
    </div>
  );
}

// ── Page ──────────────────────────────────────────────────────────────────────

export default function WeightTrackingPage() {
  // Weight tracker state
  const [weightLogs, setWeightLogs] = useState<WeightLog[]>([]);
  const [weightGoal, setWeightGoal] = useState<WeightGoal | null>(null);
  const [goalType, setGoalType] = useState<"target-date" | "rate">("target-date");
  const [goalTargetDate, setGoalTargetDate] = useState("");
  const [goalTargetWeight, setGoalTargetWeight] = useState("");
  const [goalRate, setGoalRate] = useState("");
  const [goalPeriod, setGoalPeriod] = useState<"week" | "month">("week");
  const [goalStartDate, setGoalStartDate] = useState(() => new Date().toISOString().split("T")[0]);
  const [goalStartWeight, setGoalStartWeight] = useState("");
  const [showGoalForm, setShowGoalForm] = useState(false);
  const [weightInput, setWeightInput] = useState("");
  const [weightDateInput, setWeightDateInput] = useState(() => localDateStr(new Date()));
  const [weightSaving, setWeightSaving] = useState(false);
  const [historyWindow, setHistoryWindow] = useState<HistoryWindow>("3m");
  const [showFuture, setShowFuture] = useState(true);

  // Withings state
  const [rows, setRows] = useState<Row[]>([]);
  const [withingsLoading, setWithingsLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [syncMsg, setSyncMsg] = useState<string | null>(null);
  const [needsReconnect, setNeedsReconnect] = useState(false);
  const [debugOutput, setDebugOutput] = useState<string | null>(null);
  const [debugging, setDebugging] = useState(false);
  const [measurementsDebug, setMeasurementsDebug] = useState<string | null>(null);
  const [withingsWindow, setWithingsWindow] = useState<WithingsWindow>("3m");

  async function loadMeasurements() {
    setRows([]);
    const res = await fetch(`/api/withings/measurements?t=${Date.now()}`, { cache: "no-store" })
      .then(r => r.json()).catch(() => ({ rows: [], _debug: { error: "fetch failed" } }));
    const data: Row[] = res.rows ?? res;
    setRows(data);
    if (res._debug) setMeasurementsDebug(JSON.stringify(res._debug));
  }

  useEffect(() => {
    try {
      const g = localStorage.getItem("weight_goal");
      if (g) {
        const parsed = JSON.parse(g) as WeightGoal;
        setWeightGoal(parsed);
        setGoalType(parsed.type);
        if (parsed.type === "target-date") {
          setGoalTargetDate(parsed.targetDate);
          setGoalTargetWeight(String(parsed.targetWeight));
        } else {
          setGoalRate(String(parsed.rateKgPerWeek));
          setGoalStartDate(parsed.startDate);
          setGoalStartWeight(String(parsed.startWeight));
        }
      }
    } catch {}
    fetch("/api/weight-logs").then(r => r.json()).then(setWeightLogs).catch(() => {});
    loadMeasurements().finally(() => setWithingsLoading(false));
  }, []);

  async function handleLogWeight(e: React.FormEvent) {
    e.preventDefault();
    const kg = parseFloat(weightInput);
    if (isNaN(kg) || !weightDateInput) return;
    setWeightSaving(true);
    try {
      await fetch("/api/weight-logs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ date: weightDateInput, weightKg: kg }),
      });
      const updated = await fetch("/api/weight-logs").then(r => r.json());
      setWeightLogs(updated);
      setWeightInput("");
    } catch {}
    setWeightSaving(false);
  }

  function saveGoal(e: React.FormEvent) {
    e.preventDefault();
    let goal: WeightGoal | null = null;
    if (goalType === "target-date") {
      if (!goalTargetDate || !goalTargetWeight) return;
      goal = { type: "target-date", targetDate: goalTargetDate, targetWeight: parseFloat(goalTargetWeight) };
    } else {
      if (!goalRate || !goalStartDate || !goalStartWeight) return;
      const rateVal = parseFloat(goalRate);
      const rateKgPerWeek = goalPeriod === "month" ? rateVal / 4.33 : rateVal;
      goal = { type: "rate", rateKgPerWeek, startDate: goalStartDate, startWeight: parseFloat(goalStartWeight) };
    }
    try { localStorage.setItem("weight_goal", JSON.stringify(goal)); } catch {}
    setWeightGoal(goal);
    setShowGoalForm(false);
  }

  // Derived weight stats
  const latestWeight = useMemo(() => {
    if (weightLogs.length === 0) return null;
    return [...weightLogs].sort((a, b) => b.date.localeCompare(a.date))[0];
  }, [weightLogs]);

  const lastWeekAvg = useMemo(() => {
    if (weightLogs.length === 0) return null;
    const cutoff = localDateStr(new Date(Date.now() - 7 * 86400000));
    const recent = weightLogs.filter(w => w.date >= cutoff);
    if (recent.length === 0) return null;
    return recent.reduce((s, w) => s + w.weightKg, 0) / recent.length;
  }, [weightLogs]);

  const weightChartData = useMemo(() => {
    const cutoff = windowCutoff(historyWindow);
    const sortedLogs = [...weightLogs].sort((a, b) => a.date.localeCompare(b.date));
    const filteredLogs = cutoff ? sortedLogs.filter(w => w.date >= cutoff) : sortedLogs;

    const goalLine = weightGoal ? computeGoalLine(weightLogs, weightGoal) : [];
    const goalMap = new Map(goalLine.map(g => [g.date, g.goal]));
    const weightMap = new Map(sortedLogs.map(w => [w.date, w.weightKg]));

    const datesToShow = new Set<string>(filteredLogs.map(w => w.date));

    if (showFuture && weightGoal) {
      const today = new Date();
      const goalEndStr = weightGoal.type === "target-date"
        ? weightGoal.targetDate
        : localDateStr(new Date(Date.now() + 90 * 86400000));
      const cur = new Date(today);
      cur.setDate(cur.getDate() + 7);
      while (localDateStr(cur) <= goalEndStr) {
        datesToShow.add(localDateStr(cur));
        cur.setDate(cur.getDate() + 7);
      }
      datesToShow.add(goalEndStr);
    }

    return Array.from(datesToShow)
      .sort()
      .map(date => ({
        date: fmtDate(date),
        weight: weightMap.get(date) ?? null,
        goal: goalMap.get(date) ?? null,
      }))
      .filter(p => p.weight !== null || p.goal !== null);
  }, [weightLogs, weightGoal, historyWindow, showFuture]);

  async function handleDebug() {
    setDebugging(true);
    setDebugOutput(null);
    try {
      const res = await fetch(`/api/withings/debug?t=${Date.now()}`, { cache: "no-store" });
      const data = await res.json();
      setDebugOutput(JSON.stringify(data, null, 2));
    } catch (e) {
      setDebugOutput(`Fetch error: ${e}`);
    }
    setDebugging(false);
  }

  async function handleSync() {
    setSyncing(true);
    setSyncMsg(null);
    setNeedsReconnect(false);
    try {
      const res = await fetch("/api/withings/sync", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ days: 180 }) });
      const data = await res.json() as { ok?: boolean; count?: number; error?: string; reconnect?: boolean };
      if (data.ok) {
        setSyncMsg(`Synkronisert ${data.count ?? 0} målinger`);
        await loadMeasurements();
        const updated = await fetch("/api/weight-logs").then(r => r.json()).catch(() => []);
        setWeightLogs(updated);
      } else {
        setSyncMsg(data.error ?? "Noe gikk galt");
        if (data.reconnect) setNeedsReconnect(true);
      }
    } catch {
      setSyncMsg("Noe gikk galt");
    }
    setSyncing(false);
  }

  // Filtered Withings data by date window
  const { byType, withingsFrom, withingsTo } = useMemo(() => {
    const cutoff = withingsCutoff(withingsWindow);
    const map = new Map<number, { date: string; value: number }[]>();
    let minDate = "";
    let maxDate = "";
    for (const row of rows) {
      if (cutoff && row.date < cutoff) continue;
      if (!map.has(row.type)) map.set(row.type, []);
      map.get(row.type)!.push({ date: row.date, value: row.value });
      if (!minDate || row.date < minDate) minDate = row.date;
      if (!maxDate || row.date > maxDate) maxDate = row.date;
    }
    return {
      byType: map,
      withingsFrom: minDate || localDateStr(new Date()),
      withingsTo: maxDate || localDateStr(new Date()),
    };
  }, [rows, withingsWindow]);

  const hasAny = rows.length > 0;

  return (
    <div className="max-w-4xl mx-auto px-4 md:px-8 py-6 md:py-10 space-y-10">
      <div>
        <h1 className="text-3xl font-bold text-textPrimary">Weight Tracking</h1>
        <p className="text-sm text-textMuted mt-1">Vektlogg, mål og Withings kroppsmålinger</p>
      </div>

      {/* ── Weight tracker ── */}
      <section className="bg-surface rounded-xl border border-border p-6">
        {/* Header with last weight + last week avg */}
        <div className="flex items-start justify-between mb-4">
          <div>
            <h2 className="text-lg font-bold text-textPrimary">Vekt</h2>
            {weightLogs.length > 0 && <p className="text-xs text-textMuted mt-0.5">{weightLogs.length} målinger logget</p>}
          </div>
          <div className="flex items-start gap-4">
            {latestWeight && (
              <div className="text-right">
                <div className="text-2xl font-bold text-textPrimary leading-none">{latestWeight.weightKg.toFixed(1)} <span className="text-sm font-normal text-textMuted">kg</span></div>
                <div className="text-xs text-textMuted mt-0.5">{fmtDate(latestWeight.date)}</div>
                {lastWeekAvg !== null && (
                  <div className="text-xs text-textMuted mt-0.5">snitt 7d: {lastWeekAvg.toFixed(1)} kg</div>
                )}
              </div>
            )}
            <button
              onClick={() => setShowGoalForm((v) => !v)}
              className="text-xs text-textMuted hover:text-accent transition-colors px-2 py-1 rounded border border-border hover:border-accent/50 shrink-0"
            >
              {weightGoal ? "Rediger mål" : "Sett mål"}
            </button>
          </div>
        </div>

        {showGoalForm && (
          <form onSubmit={saveGoal} className="mb-5 p-4 bg-surfaceElevated rounded-xl border border-border space-y-3">
            <div className="flex gap-3">
              <label className="flex items-center gap-1.5 text-sm text-textSecondary cursor-pointer">
                <input type="radio" checked={goalType === "target-date"} onChange={() => setGoalType("target-date")} className="accent-amber-400" />
                Dato-mål
              </label>
              <label className="flex items-center gap-1.5 text-sm text-textSecondary cursor-pointer">
                <input type="radio" checked={goalType === "rate"} onChange={() => setGoalType("rate")} className="accent-amber-400" />
                Fast rate
              </label>
            </div>
            {goalType === "target-date" ? (
              <div className="flex items-center gap-3 flex-wrap">
                <input type="date" value={goalTargetDate} onChange={(e) => setGoalTargetDate(e.target.value)} className="input-base text-sm" required />
                <div className="flex items-center gap-1.5">
                  <input type="number" step="0.1" value={goalTargetWeight} onChange={(e) => setGoalTargetWeight(e.target.value)} placeholder="Målvekt" className="input-base text-sm w-24" required />
                  <span className="text-sm text-textMuted">kg</span>
                </div>
              </div>
            ) : (
              <div className="space-y-2">
                <div className="flex items-center gap-3 flex-wrap">
                  <input type="number" step="0.01" value={goalRate} onChange={e => setGoalRate(e.target.value)} placeholder="f.eks. -0.5" className="input-base text-sm w-28" required />
                  <div className="flex gap-3">
                    <label className="flex items-center gap-1.5 text-sm text-textSecondary cursor-pointer">
                      <input type="radio" checked={goalPeriod === "week"} onChange={() => setGoalPeriod("week")} className="accent-amber-400" />
                      per uke
                    </label>
                    <label className="flex items-center gap-1.5 text-sm text-textSecondary cursor-pointer">
                      <input type="radio" checked={goalPeriod === "month"} onChange={() => setGoalPeriod("month")} className="accent-amber-400" />
                      per måned
                    </label>
                  </div>
                  <span className="text-xs text-textMuted">kg (negativt = nedgang)</span>
                </div>
                <div className="flex items-center gap-3 flex-wrap">
                  <div>
                    <p className="text-xs text-textMuted mb-1">Startdato</p>
                    <input type="date" value={goalStartDate} onChange={e => setGoalStartDate(e.target.value)} className="input-base text-sm" required />
                  </div>
                  <div>
                    <p className="text-xs text-textMuted mb-1">Vekt på startdato</p>
                    <div className="flex items-center gap-1.5">
                      <input type="number" step="0.1" value={goalStartWeight} onChange={e => setGoalStartWeight(e.target.value)} placeholder="0.0" className="input-base text-sm w-24" required />
                      <span className="text-sm text-textMuted">kg</span>
                    </div>
                  </div>
                </div>
              </div>
            )}
            <div className="flex gap-2">
              <button type="submit" className="px-4 py-1.5 rounded-lg bg-accent/15 text-accent text-sm font-semibold hover:bg-accent/25 transition-colors">Lagre</button>
              {weightGoal && (
                <button type="button" onClick={() => { try { localStorage.removeItem("weight_goal"); } catch {} setWeightGoal(null); setShowGoalForm(false); }}
                  className="px-4 py-1.5 rounded-lg text-textMuted text-sm hover:text-danger transition-colors">Fjern mål</button>
              )}
            </div>
          </form>
        )}

        {/* Chart controls */}
        <div className="flex items-center justify-between gap-3 mb-3 flex-wrap">
          <div className="flex items-center gap-1">
            {(["1w", "1m", "3m", "1y", "all"] as HistoryWindow[]).map(w => (
              <button
                key={w}
                onClick={() => setHistoryWindow(w)}
                className={`px-2.5 py-1 rounded-lg text-xs font-medium transition-colors ${
                  historyWindow === w ? "bg-accent/15 text-accent" : "text-textMuted hover:text-textSecondary hover:bg-white/5"
                }`}
              >
                {w === "1w" ? "1 uke" : w === "1m" ? "1 mnd" : w === "3m" ? "3 mnd" : w === "1y" ? "1 år" : "Alt"}
              </button>
            ))}
          </div>
          {weightGoal && (
            <button
              onClick={() => setShowFuture(v => !v)}
              className={`px-2.5 py-1 rounded-lg text-xs font-medium transition-colors ${
                showFuture ? "bg-accent/15 text-accent" : "text-textMuted hover:text-textSecondary hover:bg-white/5"
              }`}
            >
              {showFuture ? "Skjul fremtid" : "Vis fremtid"}
            </button>
          )}
        </div>

        {weightChartData.filter(d => d.weight != null).length === 0 ? (
          <EmptyChart message="Ingen vektmålinger ennå — bruk skjemaet nedenfor" />
        ) : (
          <ResponsiveContainer width="100%" height={200}>
            <LineChart data={weightChartData} margin={{ left: -10, right: 8 }}>
              <CartesianGrid strokeDasharray="3 3" stroke={CHART_STYLE.grid} vertical={false} />
              <XAxis dataKey="date" tick={{ fill: CHART_STYLE.axis, fontSize: 11 }} tickLine={false} axisLine={false} interval="preserveStartEnd" />
              <YAxis domain={["auto", "auto"]} tick={{ fill: CHART_STYLE.axis, fontSize: 11 }} tickLine={false} axisLine={false} width={60} unit=" kg" />
              <Tooltip
                contentStyle={CHART_STYLE.tooltip}
                labelStyle={{ color: "#e5e7eb" }}
                formatter={(v, name) => [`${v} kg`, name === "weight" ? "Vekt" : "Mål"]}
              />
              <Line type="monotone" dataKey="weight" stroke="#F59E0B" strokeWidth={2} dot={{ r: 3, fill: "#F59E0B" }} activeDot={{ r: 5 }} connectNulls />
              {weightGoal && (
                <Line type="monotone" dataKey="goal" stroke="#F59E0B" strokeWidth={1.5} strokeDasharray="5 5" dot={false} connectNulls opacity={0.5} />
              )}
            </LineChart>
          </ResponsiveContainer>
        )}

        {weightGoal && !showGoalForm && (
          <div className="mt-3 flex items-center gap-3 px-3 py-2 rounded-lg bg-accent/8 border border-accent/20 text-sm">
            <span className="text-accent text-base leading-none">◎</span>
            {weightGoal.type === "target-date" ? (
              <span className="text-textSecondary">
                Mål: <span className="text-textPrimary font-semibold">{weightGoal.targetWeight} kg</span>
                {" "}innen{" "}
                <span className="text-textPrimary font-semibold">
                  {new Date(weightGoal.targetDate + "T00:00:00").toLocaleDateString("no-NO", { day: "numeric", month: "short", year: "numeric" })}
                </span>
              </span>
            ) : (
              <span className="text-textSecondary">
                Rate:{" "}
                <span className="text-textPrimary font-semibold">
                  {weightGoal.rateKgPerWeek >= 0 ? "+" : ""}{weightGoal.rateKgPerWeek.toFixed(2)} kg/uke
                </span>
                {" · "}startdato{" "}
                <span className="text-textPrimary font-semibold">
                  {new Date(weightGoal.startDate + "T00:00:00").toLocaleDateString("no-NO", { day: "numeric", month: "short", year: "numeric" })}
                </span>
                {" · "}startvekt{" "}
                <span className="text-textPrimary font-semibold">{weightGoal.startWeight} kg</span>
              </span>
            )}
          </div>
        )}

        <form onSubmit={handleLogWeight} className="mt-4 flex items-center gap-2 flex-wrap">
          <input type="date" value={weightDateInput} onChange={e => setWeightDateInput(e.target.value)} className="input-base text-sm" />
          <div className="flex items-center gap-1.5">
            <input type="number" step="0.1" value={weightInput} onChange={e => setWeightInput(e.target.value)} placeholder="f.eks. 82.5" className="input-base text-sm w-28" />
            <span className="text-sm text-textMuted">kg</span>
          </div>
          <button type="submit" disabled={!weightInput || weightSaving} className="px-4 py-2 rounded-xl bg-accent/15 text-accent text-sm font-semibold hover:bg-accent/25 transition-colors disabled:opacity-40">
            {weightSaving ? "Lagrer…" : "Logg vekt"}
          </button>
        </form>
      </section>

      {/* ── Withings body composition ── */}
      <div>
        {/* Header — stacks on mobile */}
        <div className="mb-4 flex flex-col gap-3">
          <div className="flex items-start justify-between gap-4">
            <div>
              <h2 className="text-xl font-bold text-textPrimary">Withings kroppsmålinger</h2>
              <p className="text-sm text-textMuted mt-1">Kroppsmålinger fra smart-vekten</p>
            </div>
          </div>
          {/* Buttons + range — full width row on mobile */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={handleSync}
              disabled={syncing}
              className="flex-1 sm:flex-none px-4 py-2.5 rounded-xl bg-accent/15 text-accent text-sm font-semibold hover:bg-accent/25 transition-colors disabled:opacity-40"
            >
              {syncing ? "Synkroniserer…" : "Synkroniser"}
            </button>
            <button
              onClick={handleDebug}
              disabled={debugging}
              className="px-4 py-2.5 rounded-xl bg-white/5 text-textMuted text-sm hover:text-textSecondary hover:bg-white/8 transition-colors disabled:opacity-40"
            >
              {debugging ? "…" : "Debug"}
            </button>
            {/* Date range chips */}
            <div className="flex items-center gap-1 ml-auto">
              {(["1m", "3m", "6m", "all"] as WithingsWindow[]).map(w => (
                <button
                  key={w}
                  onClick={() => setWithingsWindow(w)}
                  className={`px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                    withingsWindow === w ? "bg-accent/15 text-accent" : "text-textMuted hover:text-textSecondary hover:bg-white/5"
                  }`}
                >
                  {w === "1m" ? "1 mnd" : w === "3m" ? "3 mnd" : w === "6m" ? "6 mnd" : "Alt"}
                </button>
              ))}
            </div>
          </div>
          {syncMsg && (
            <p className={`text-xs ${needsReconnect ? "text-red-400" : "text-textMuted"}`}>{syncMsg}</p>
          )}
          {measurementsDebug && (
            <p className="text-xs text-textMuted font-mono">{measurementsDebug}</p>
          )}
          {needsReconnect && (
            <a href="/api/withings/auth" className="self-start px-3 py-1.5 rounded-lg bg-red-500/15 text-red-400 hover:bg-red-500/25 text-xs font-semibold transition-colors">
              Koble til Withings på nytt →
            </a>
          )}
        </div>

        {debugOutput && (
          <div className="mb-4 rounded-xl border border-border bg-surfaceElevated p-4">
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-semibold text-textMuted uppercase tracking-wide">Debug output</span>
              <button onClick={() => setDebugOutput(null)} className="text-xs text-textMuted hover:text-textSecondary">✕ Lukk</button>
            </div>
            <pre className="text-xs text-textSecondary overflow-x-auto whitespace-pre-wrap break-all">{debugOutput}</pre>
          </div>
        )}

        {withingsLoading && <p className="text-textMuted text-sm">Laster målinger…</p>}

        {!withingsLoading && !hasAny && (
          <div className="bg-surface rounded-xl border border-border p-8 text-center">
            <p className="text-textMuted text-sm">Ingen Withings-målinger ennå.</p>
            <p className="text-textMuted text-xs mt-1">Trett på vekten, så synkroniseres dataene automatisk.</p>
          </div>
        )}

        {!withingsLoading && hasAny && (
          <div className="space-y-4">
            {/* Full-width grouped cards */}
            {METRIC_GROUPS.slice(0, 2).map((group, i) => (
              <MetricGroupCard key={i} group={group} byType={byType} fromDate={withingsFrom} toDate={withingsTo} />
            ))}
            {/* Solo cards in 2-col grid */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {METRIC_GROUPS.slice(2).map((group, i) => (
                <MetricGroupCard key={i} group={group} byType={byType} fromDate={withingsFrom} toDate={withingsTo} />
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
