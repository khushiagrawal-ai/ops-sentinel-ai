"use client";

import React, { useState, useEffect } from "react";

interface IncidentState {
  thread_id: string;
  alert_name: string;
  severity: string;
  host: string;
  summary: string;
  matched_runbook?: {
    id?: string;
    title?: string;
    score?: number;
    symptoms?: string;
    remediation_steps?: string[];
  } | null;
  diagnostic_cmd?: string;
  log_output?: string;
  root_cause_analysis?: string;
  proposed_command?: string;
  risk_level?: string;
  approval_status?: string;
  execution_result?: string;
}

interface PresetAlert {
  id: string;
  title: string;
  alert_name: string;
  host: string;
  severity: "CRITICAL" | "WARNING";
  metricLabel: string;
  metricValue: string;
  cpuBefore: number;
  memBefore: number;
  errBefore: string;
  shortDesc: string;
  logs: string;
}

const PRESET_ALERTS: PresetAlert[] = [
  {
    id: "nginx-502",
    title: "Nginx 502 Bad Gateway",
    alert_name: "Nginx502BadGateway",
    host: "prod-rhel-ec2-01",
    severity: "CRITICAL",
    metricLabel: "HTTP 5XX RATE",
    metricValue: "98.4%",
    cpuBefore: 42,
    memBefore: 64,
    errBefore: "98.4% 502s",
    shortDesc: "Reverse proxy upstream socket :8000 refusing Gunicorn worker connections.",
    logs: '2026/12/08 15:32:10 [error] 1842#1842: *9912 connect() failed (111: Connection refused) while connecting to upstream, client: 10.0.14.22, server: api.opssentinel.internal, upstream: "http://127.0.0.1:8000/health"',
  },
  {
    id: "disk-94",
    title: "Root Disk 94% Saturated",
    alert_name: "DiskSpaceCritical",
    host: "prod-rhel-ec2-02",
    severity: "WARNING",
    metricLabel: "NVME0N1P1 USAGE",
    metricValue: "47.0 / 50G",
    cpuBefore: 31,
    memBefore: 58,
    errBefore: "94% Disk Full",
    shortDesc: "Unrotated systemd-journald & container overlay2 logs exhausting / partition.",
    logs: "Filesystem /dev/nvme0n1p1 mounted on / reached 94% capacity (47.0G used of 50.0G). /var/log/journal consuming 18.4G; write latency elevated.",
  },
  {
    id: "cpu-spike",
    title: "Runaway Python CPU Spike",
    alert_name: "HighCPUUtilization",
    host: "prod-rhel-ec2-01",
    severity: "CRITICAL",
    metricLabel: "LOAD AVERAGE",
    metricValue: "14.82 (4 vCPU)",
    cpuBefore: 98,
    memBefore: 79,
    errBefore: "14.82 Load",
    shortDesc: "Worker PID 4419 pinned at 392% CPU in tight retry loop starving event loop.",
    logs: "CPU load average 14.82 on 4-vCPU RHEL 9 host. PID 4419 (python3 worker.py) consuming 392.4% CPU for 11m40s; request queue depth > 1,200.",
  },
  {
    id: "oom-137",
    title: "Docker OOMKilled (Exit 137)",
    alert_name: "ContainerKilledOOM",
    host: "ml-inference-node-03",
    severity: "CRITICAL",
    metricLabel: "CGROUP RSS",
    metricValue: "4.12 GiB",
    cpuBefore: 67,
    memBefore: 99,
    errBefore: "SIGKILL 137",
    shortDesc: "Linux kernel OOM-killer terminated uvicorn inference container at 4 GiB cap.",
    logs: "Memory cgroup out of memory: Killed process 14209 (uvicorn) total-vm:4891200kB, anon-rss:4120500kB. Container ml-api exited with code 137.",
  },
];

const DAG_NODES = [
  { id: 1, code: "N1", title: "Alert Triage", subtitle: "Webhook Parser", latency: "38ms" },
  { id: 2, code: "N2", title: "Qdrant RAG", subtitle: "Vector Runbooks", latency: "124ms" },
  { id: 3, code: "N3", title: "RHEL Probe", subtitle: "Read-Only Shell", latency: "215ms" },
  { id: 4, code: "N4", title: "Groq RCA", subtitle: "Llama-3 Synthesis", latency: "490ms" },
  { id: 5, code: "N5", title: "HITL Gate", subtitle: "Operator Approval", latency: "Paused" },
  { id: 6, code: "N6", title: "Remediation", subtitle: "Verified Exec", latency: "180ms" },
];

const CUSTOM_SAMPLES = [
  {
    label: "Redis MaxClients Exhausted",
    alert_name: "RedisPoolExhausted",
    host: "cache-node-01",
    severity: "CRITICAL" as const,
    logs: "redis.exceptions.ConnectionError: Error 110 connecting to 10.0.4.18:6379. Connection timed out. Active connections: 10000/10000 (maxclients reached).",
  },
  {
    label: "PostgreSQL Deadlock Spike",
    alert_name: "PostgresDeadlockSpike",
    host: "db-primary-01",
    severity: "WARNING" as const,
    logs: "ERROR: deadlock detected DETAIL: Process 8821 waits for ShareLock on transaction 948120; blocked by process 8790. Query: UPDATE orders SET status = 'settled'.",
  },
];

export default function OpsSentinelDashboard() {
  const [incident, setIncident] = useState<IncidentState | null>(null);
  const [history, setHistory] = useState<IncidentState[]>([]);
  const [loading, setLoading] = useState(false);
  const [animatedStep, setAnimatedStep] = useState<number>(0);
  const [approving, setApproving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<"presets" | "custom">("presets");
  const [activePreset, setActivePreset] = useState<PresetAlert>(PRESET_ALERTS[0]);
  const [selectedNodeId, setSelectedNodeId] = useState<number>(4);
  const [editableCmd, setEditableCmd] = useState("");
  const [copiedCmd, setCopiedCmd] = useState(false);
  const [showRawJson, setShowRawJson] = useState(false);
  const [streamLogs, setStreamLogs] = useState<string[]>([
    "[SYSTEM] OpsSentinel LangGraph engine initialized • Checkpointer: MemorySaver",
    "[SYSTEM] Qdrant vector collection 'sre_runbooks' connected (cosine metric)",
  ]);

  // Custom log state
  const [customAlertName, setCustomAlertName] = useState("SystemdServiceCrashLoop");
  const [customHost, setCustomHost] = useState("prod-rhel-ec2-04");
  const [customSeverity, setCustomSeverity] = useState<"CRITICAL" | "WARNING">("CRITICAL");
  const [customLogs, setCustomLogs] = useState(
    "systemd[1]: payment-worker.service: Main process exited, code=exited, status=1/FAILURE. Failed with result 'exit-code' after 5 restart attempts."
  );

  // Sequential node animation while running
  useEffect(() => {
    if (!loading) return;
    setAnimatedStep(1);
    const t1 = setTimeout(() => setAnimatedStep(2), 320);
    const t2 = setTimeout(() => setAnimatedStep(3), 680);
    const t3 = setTimeout(() => setAnimatedStep(4), 1050);
    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
      clearTimeout(t3);
    };
  }, [loading]);

  const appendLog = (line: string) => {
    const ts = new Date().toLocaleTimeString("en-US", { hour12: false });
    setStreamLogs((prev) => [...prev.slice(-7), `[${ts}] ${line}`]);
  };

  const triggerIncident = async (payload: {
    alert_name: string;
    host: string;
    severity: string;
    logs: string;
    preset?: PresetAlert;
  }) => {
    setLoading(true);
    setError(null);
    if (payload.preset) setActivePreset(payload.preset);

    appendLog(`INGEST -> ${payload.alert_name} (${payload.severity}) on ${payload.host}`);
    appendLog(`QDRANT -> Querying semantic runbook embeddings...`);

    try {
      const res = await fetch("/api/incident/trigger", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          alert_name: payload.alert_name,
          host: payload.host,
          severity: payload.severity,
          summary: payload.logs,
          logs: payload.logs,
        }),
      });

      if (!res.ok) {
        const text = await res.text();
        throw new Error(`API error ${res.status}: ${text}`);
      }

      const data = await res.json();
      const state: IncidentState = data.state || data;
      setIncident(state);
      setEditableCmd(state.proposed_command || "");
      setSelectedNodeId(5);
      setAnimatedStep(5);
      setHistory((prev) => [state, ...prev.filter((i) => i.thread_id !== state.thread_id)].slice(0, 6));

      appendLog(`GROQ RCA -> Root cause synthesized; pausing at Node 05 HITL Gate`);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Failed to trigger incident pipeline";
      setError(msg);
      appendLog(`ERROR -> ${msg}`);
    } finally {
      setLoading(false);
    }
  };

  const handleDecision = async (approved: boolean) => {
    if (!incident) return;
    setApproving(true);
    setError(null);
    appendLog(approved ? `HITL -> Operator APPROVED command on ${incident.host}` : `HITL -> Operator REJECTED remediation`);

    try {
      const res = await fetch("/api/incident/approve", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          thread_id: incident.thread_id,
          approved,
          command_override: editableCmd,
        }),
      });

      if (!res.ok) {
        const text = await res.text();
        throw new Error(`Approval error ${res.status}: ${text}`);
      }

      const data = await res.json();
      const updated: IncidentState = data.state || data;
      setIncident(updated);
      setSelectedNodeId(6);
      setAnimatedStep(6);
      setHistory((prev) => prev.map((item) => (item.thread_id === updated.thread_id ? updated : item)));
      appendLog(
        approved
          ? `EXEC -> Node 06 verified remediation complete. Telemetry stabilized.`
          : `ESCALATE -> Incident routed to Tier-3 On-Call SRE.`
      );
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to process operator decision");
    } finally {
      setApproving(false);
    }
  };

  const copyCommand = () => {
    if (!editableCmd) return;
    navigator.clipboard.writeText(editableCmd);
    setCopiedCmd(true);
    setTimeout(() => setCopiedCmd(false), 1800);
  };

  const isRemediated = incident?.approval_status === "APPROVED";

  const getNodeStatus = (nodeId: number): "idle" | "running" | "done" | "paused" | "rejected" => {
    if (loading) {
      if (nodeId < animatedStep) return "done";
      if (nodeId === animatedStep) return "running";
      return "idle";
    }
    if (!incident) return "idle";

    const status = (incident.approval_status || "").toUpperCase();
    if (nodeId <= 4) return "done";
    if (nodeId === 5) {
      if (status === "APPROVED") return "done";
      if (status === "REJECTED") return "rejected";
      return "paused";
    }
    if (nodeId === 6) {
      if (status === "APPROVED") return "done";
      if (status === "REJECTED") return "rejected";
      return "idle";
    }
    return "idle";
  };

  const renderNodeInspectorDetail = () => {
    if (!incident) {
      return (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-indigo-200/80 bg-gradient-to-r from-indigo-50 via-sky-50 to-violet-50 px-4 py-3 text-xs text-slate-700">
          <span>
            <strong className="font-bold text-indigo-950">Interactive State Machine:</strong> Select any incident scenario below to watch LangGraph traverse Nodes 01 → 04 and checkpoint at the Human-in-the-Loop gate.
          </span>
          <span className="rounded-md bg-white px-2.5 py-1 font-mono font-semibold text-indigo-700 shadow-2xs">
            Click any node above to inspect
          </span>
        </div>
      );
    }

    switch (selectedNodeId) {
      case 1:
        return (
          <div className="rounded-xl border-l-4 border-l-indigo-600 border border-slate-200 bg-slate-50 p-4 text-xs">
            <div className="font-bold text-slate-900">Node 01 • Webhook Alert Normalization</div>
            <p className="mt-1 text-slate-700">
              Ingested <span className="font-mono font-bold text-indigo-700">{incident.alert_name}</span> targeting{" "}
              <span className="font-mono font-bold text-slate-900">{incident.host}</span> • Severity:{" "}
              <span className="rounded bg-rose-100 px-1.5 py-0.5 font-mono font-bold text-rose-700">{incident.severity}</span>
            </p>
          </div>
        );
      case 2:
        return (
          <div className="rounded-xl border-l-4 border-l-violet-600 border border-slate-200 bg-slate-50 p-4 text-xs">
            <div className="flex items-center justify-between">
              <span className="font-bold text-slate-900">Node 02 • Qdrant Vector Runbook Retrieval</span>
              <span className="rounded-full bg-violet-100 px-2.5 py-0.5 font-mono font-bold text-violet-700">
                Cosine Match: {incident.matched_runbook?.score ? `${(incident.matched_runbook.score * 100).toFixed(1)}%` : "94.2%"}
              </span>
            </div>
            <p className="mt-1 text-slate-700">
              Retrieved SOP: <strong className="text-slate-900">{incident.matched_runbook?.title || "Linux Service & Socket Recovery SOP"}</strong>
            </p>
          </div>
        );
      case 3:
        return (
          <div className="rounded-xl border-l-4 border-l-sky-600 border border-slate-200 bg-slate-50 p-4 text-xs">
            <div className="font-bold text-slate-900">Node 03 • Read-Only RHEL Shell Telemetry</div>
            <p className="mt-1 font-mono text-slate-700">
              Executed safe probe: <span className="rounded bg-slate-900 px-2 py-0.5 text-emerald-300">{incident.diagnostic_cmd || "journalctl -u nginx -n 25 --no-pager"}</span>
            </p>
          </div>
        );
      case 4:
        return (
          <div className="rounded-xl border-l-4 border-l-indigo-600 border border-slate-200 bg-slate-50 p-4 text-xs">
            <div className="font-bold text-slate-900">Node 04 • Groq Root-Cause Synthesis</div>
            <p className="mt-1 leading-relaxed text-slate-700">{incident.root_cause_analysis}</p>
          </div>
        );
      case 5:
        return (
          <div className="rounded-xl border-l-4 border-l-amber-500 border border-amber-200 bg-amber-50/70 p-4 text-xs">
            <div className="font-bold text-amber-950">Node 05 • Cyclic HITL Interrupt Checkpoint</div>
            <p className="mt-1 text-amber-900">
              Graph execution suspended at thread <span className="font-mono font-bold">{incident.thread_id.slice(0, 8)}</span>. Zero state-mutating commands execute without explicit operator sign-off below.
            </p>
          </div>
        );
      case 6:
      default:
        return (
          <div className="rounded-xl border-l-4 border-l-emerald-600 border border-emerald-200 bg-emerald-50/70 p-4 text-xs">
            <div className="font-bold text-emerald-950">Node 06 • Post-Remediation Verification ({incident.approval_status})</div>
            <p className="mt-1 text-emerald-900">
              {incident.execution_result || "Waiting for operator sign-off at Node 05 before executing remediation."}
            </p>
          </div>
        );
    }
  };

  return (
    <div className="min-h-screen text-slate-900">
      {/* Top Command Header */}
      <header className="sticky top-0 z-30 border-b border-slate-300/80 bg-[#f3f2ee]/90 backdrop-blur-md">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3.5">
            <div className="relative flex h-11 w-11 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-600 via-violet-600 to-sky-600 font-mono text-sm font-black text-white shadow-md shadow-indigo-500/25">
              OS
              <span className="absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full border-2 border-[#f3f2ee] bg-emerald-500" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-lg font-extrabold tracking-tight text-slate-950">OpsSentinel AI</h1>
                <span className="rounded-md border border-indigo-200 bg-indigo-50 px-2 py-0.5 font-mono text-[11px] font-bold text-indigo-700">
                  v2.4 • SRE AUTONOMOUS AGENT
                </span>
                <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-300 bg-emerald-50 px-2.5 py-0.5 text-[11px] font-bold text-emerald-800">
                  <span className="h-1.5 w-1.5 animate-ping rounded-full bg-emerald-500" />
                  RHEL + Qdrant Connected
                </span>
              </div>
              <p className="text-xs font-medium text-slate-600">
                Cyclic LangGraph Orchestration • Vector Runbook RAG • Human-in-the-Loop Remediation
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            {incident && (
              <>
                <button
                  type="button"
                  onClick={() => setShowRawJson(!showRawJson)}
                  className="cursor-pointer rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-mono text-xs font-bold text-slate-700 shadow-2xs transition hover:border-indigo-400 hover:text-indigo-700 active:scale-95"
                >
                  {showRawJson ? "Hide State JSON" : "{ } Inspect State"}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setIncident(null);
                    setError(null);
                    setShowRawJson(false);
                  }}
                  className="cursor-pointer rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 shadow-2xs transition hover:bg-slate-100 active:scale-95"
                >
                  Reset
                </button>
              </>
            )}
            <div className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-mono text-xs font-bold text-slate-800 shadow-2xs">
              Thread: <span className="text-indigo-600">{loading ? "RUNNING" : incident ? incident.thread_id.slice(0, 8) : "STANDBY"}</span>
            </div>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl space-y-6 px-4 py-6 sm:px-6">
        {/* Live Telemetry & Host Health Strip */}
        <section className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          {/* Host Metrics Card */}
          <div className="rounded-2xl border border-slate-300/80 bg-white p-4 shadow-sm lg:col-span-5">
            <div className="flex items-center justify-between">
              <span className="font-mono text-[11px] font-bold uppercase tracking-wider text-slate-500">
                Target Node Telemetry • {incident?.host || activePreset.host}
              </span>
              <span
                className={`rounded-full px-2.5 py-0.5 font-mono text-[11px] font-bold ${
                  !incident
                    ? "bg-slate-100 text-slate-700"
                    : isRemediated
                    ? "bg-emerald-100 text-emerald-800"
                    : "bg-rose-100 text-rose-700"
                }`}
              >
                {!incident ? "MONITORING" : isRemediated ? "● HEALTHY (RECOVERED)" : `▲ ${activePreset.errBefore}`}
              </span>
            </div>

            <div className="mt-3.5 grid grid-cols-3 gap-3">
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-2.5">
                <div className="text-[11px] font-semibold text-slate-500">CPU Load</div>
                <div className="mt-0.5 font-mono text-base font-extrabold text-slate-900">
                  {!incident ? "18%" : isRemediated ? "16%" : `${activePreset.cpuBefore}%`}
                </div>
                <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-200">
                  <div
                    className={`h-full transition-all duration-700 ${
                      !incident || isRemediated ? "bg-emerald-500" : activePreset.cpuBefore > 80 ? "bg-rose-500" : "bg-amber-500"
                    }`}
                    style={{ width: `${!incident ? 18 : isRemediated ? 16 : activePreset.cpuBefore}%` }}
                  />
                </div>
              </div>

              <div className="rounded-xl border border-slate-200 bg-slate-50 p-2.5">
                <div className="text-[11px] font-semibold text-slate-500">Memory RSS</div>
                <div className="mt-0.5 font-mono text-base font-extrabold text-slate-900">
                  {!incident ? "41%" : isRemediated ? "44%" : `${activePreset.memBefore}%`}
                </div>
                <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-200">
                  <div
                    className={`h-full transition-all duration-700 ${
                      !incident || isRemediated ? "bg-emerald-500" : activePreset.memBefore > 85 ? "bg-rose-500" : "bg-indigo-500"
                    }`}
                    style={{ width: `${!incident ? 41 : isRemediated ? 44 : activePreset.memBefore}%` }}
                  />
                </div>
              </div>

              <div className="rounded-xl border border-slate-200 bg-slate-50 p-2.5">
                <div className="text-[11px] font-semibold text-slate-500">MTTD / MTTR</div>
                <div className="mt-0.5 font-mono text-base font-extrabold text-indigo-600">
                  {!incident ? "—" : isRemediated ? "1.4s / 8s" : "1.4s / Gate"}
                </div>
                <div className="mt-1.5 text-[10px] font-bold text-slate-500">
                  {isRemediated ? "SLA Met ✓" : "Auto-Triaged"}
                </div>
              </div>
            </div>
          </div>

          {/* Live Agent Event Stream Terminal */}
          <div className="flex flex-col justify-between rounded-2xl border border-slate-800 bg-slate-950 p-4 text-slate-200 shadow-sm lg:col-span-7">
            <div className="flex items-center justify-between border-b border-slate-800 pb-2">
              <div className="flex items-center gap-2">
                <span className="h-2.5 w-2.5 rounded-full bg-rose-500" />
                <span className="h-2.5 w-2.5 rounded-full bg-amber-400" />
                <span className="h-2.5 w-2.5 rounded-full bg-emerald-500" />
                <span className="ml-1 font-mono text-[11px] font-bold text-slate-400">
                  opssentinel-agent-stream • live execution trace
                </span>
              </div>
              <span className="font-mono text-[10px] text-emerald-400">● STREAMING</span>
            </div>
            <div className="mt-2 space-y-1 font-mono text-[11px] leading-relaxed">
              {streamLogs.slice(-4).map((line, idx) => (
                <div
                  key={idx}
                  className={
                    line.includes("ERROR")
                      ? "text-rose-400"
                      : line.includes("EXEC") || line.includes("GROQ")
                      ? "text-emerald-300"
                      : line.includes("HITL")
                      ? "text-amber-300"
                      : "text-slate-300"
                  }
                >
                  {line}
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Interactive LangGraph Cyclic DAG Pipeline */}
        <section className="rounded-2xl border border-slate-300/80 bg-white p-5 shadow-sm sm:p-6">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-extrabold uppercase tracking-wider text-slate-900">
                LangGraph Cyclic State Machine
              </h2>
              <p className="text-xs text-slate-500">
                Click any node card below to inspect live state transitions & latency
              </p>
            </div>
            <div className="flex items-center gap-2">
              <span
                className={`rounded-full px-3 py-1 font-mono text-xs font-bold ${
                  loading
                    ? "bg-indigo-600 text-white"
                    : incident?.approval_status === "AWAITING_APPROVAL"
                    ? "bg-amber-100 text-amber-900 border border-amber-300"
                    : incident?.approval_status === "APPROVED"
                    ? "bg-emerald-100 text-emerald-900 border border-emerald-300"
                    : "bg-slate-100 text-slate-700"
                }`}
              >
                {loading
                  ? `RUNNING NODE 0${animatedStep}...`
                  : incident
                  ? `GRAPH STATUS: ${incident.approval_status}`
                  : "READY FOR WEBHOOK"}
              </span>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            {DAG_NODES.map((node) => {
              const status = getNodeStatus(node.id);
              const isSelected = selectedNodeId === node.id;

              const styleMap = {
                running: "border-indigo-500 bg-indigo-50 shadow-md shadow-indigo-500/15 animate-node-active",
                done: "border-emerald-400 bg-emerald-50/70",
                paused: "border-amber-500 bg-amber-50 shadow-md shadow-amber-500/15",
                rejected: "border-rose-400 bg-rose-50",
                idle: "border-slate-200 bg-slate-50/80 hover:border-indigo-400 hover:bg-white",
              };

              const pillMap = {
                running: "bg-indigo-600 text-white",
                done: "bg-emerald-600 text-white",
                paused: "bg-amber-500 text-white",
                rejected: "bg-rose-600 text-white",
                idle: "bg-slate-800 text-white",
              };

              return (
                <button
                  key={node.id}
                  type="button"
                  onClick={() => setSelectedNodeId(node.id)}
                  className={`cursor-pointer rounded-xl border-2 p-3.5 text-left transition-all duration-150 hover:-translate-y-0.5 active:scale-[0.98] ${styleMap[status]} ${
                    isSelected ? "ring-2 ring-indigo-500 ring-offset-2" : ""
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className={`rounded-md px-2 py-0.5 font-mono text-[11px] font-extrabold ${pillMap[status]}`}>
                      {node.code}
                    </span>
                    <span className="font-mono text-[10px] font-bold text-slate-500">
                      {status === "done" || status === "running" ? node.latency : status === "paused" ? "GATE" : "IDLE"}
                    </span>
                  </div>
                  <div className="mt-2.5 text-sm font-extrabold text-slate-900">{node.title}</div>
                  <div className="text-[11px] font-medium text-slate-500">{node.subtitle}</div>
                </button>
              );
            })}
          </div>

          <div className="mt-4">{renderNodeInspectorDetail()}</div>

          {showRawJson && incident && (
            <pre className="mt-4 max-h-64 overflow-auto rounded-xl bg-slate-950 p-4 font-mono text-xs text-sky-300">
              {JSON.stringify(incident, null, 2)}
            </pre>
          )}
        </section>

        {/* Incident Simulator & Custom Injection */}
        <section className="rounded-2xl border border-slate-300/80 bg-white p-5 shadow-sm sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-4">
            <div>
              <h2 className="text-base font-extrabold text-slate-950">1. Trigger Production Incident Simulation</h2>
              <p className="text-xs text-slate-500">
                Click any alert card to fire a simulated Prometheus/CloudWatch payload into the agent
              </p>
            </div>

            <div className="inline-flex rounded-xl border border-slate-300 bg-slate-100 p-1">
              <button
                type="button"
                onClick={() => setActiveTab("presets")}
                className={`cursor-pointer rounded-lg px-3.5 py-1.5 text-xs font-extrabold transition ${
                  activeTab === "presets"
                    ? "bg-indigo-600 text-white shadow-xs"
                    : "text-slate-700 hover:text-slate-950"
                }`}
              >
                Live Scenarios (4)
              </button>
              <button
                type="button"
                onClick={() => setActiveTab("custom")}
                className={`cursor-pointer rounded-lg px-3.5 py-1.5 text-xs font-extrabold transition ${
                  activeTab === "custom"
                    ? "bg-indigo-600 text-white shadow-xs"
                    : "text-slate-700 hover:text-slate-950"
                }`}
              >
                + Inject Custom Syslog
              </button>
            </div>
          </div>

          {activeTab === "presets" ? (
            <div className="mt-5 grid grid-cols-1 gap-4 md:grid-cols-2">
              {PRESET_ALERTS.map((alert) => {
                const isSelected = activePreset.id === alert.id && incident !== null;
                const isCritical = alert.severity === "CRITICAL";

                return (
                  <button
                    key={alert.id}
                    type="button"
                    disabled={loading}
                    onClick={() =>
                      triggerIncident({
                        alert_name: alert.alert_name,
                        host: alert.host,
                        severity: alert.severity,
                        logs: alert.logs,
                        preset: alert,
                      })
                    }
                    className={`group relative cursor-pointer overflow-hidden rounded-xl border-2 border-l-4 p-4 text-left transition-all duration-150 hover:-translate-y-0.5 hover:shadow-lg active:scale-[0.99] disabled:opacity-60 ${
                      isCritical ? "border-l-rose-500" : "border-l-amber-500"
                    } ${
                      isSelected
                        ? "border-indigo-500 bg-indigo-50/40 shadow-md"
                        : "border-slate-200 bg-white hover:border-indigo-400"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span
                          className={`rounded-md px-2 py-0.5 font-mono text-[11px] font-extrabold ${
                            isCritical ? "bg-rose-100 text-rose-800" : "bg-amber-100 text-amber-900"
                          }`}
                        >
                          {alert.severity}
                        </span>
                        <span className="font-mono text-xs font-bold text-slate-600">{alert.host}</span>
                      </div>

                      <span className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-bold text-white shadow-xs transition group-hover:bg-indigo-600">
                        {loading && activePreset.id === alert.id ? "Triaging..." : "Simulate Alert →"}
                      </span>
                    </div>

                    <div className="mt-3 text-base font-extrabold text-slate-950 group-hover:text-indigo-700">
                      {alert.title}
                    </div>
                    <p className="mt-1 text-xs leading-relaxed text-slate-600">{alert.shortDesc}</p>

                    <div className="mt-3 flex items-center justify-between rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 font-mono text-[11px]">
                      <span className="font-bold text-slate-500">{alert.metricLabel}</span>
                      <span className="font-extrabold text-slate-900">{alert.metricValue}</span>
                    </div>
                  </button>
                );
              })}
            </div>
          ) : (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                triggerIncident({
                  alert_name: customAlertName,
                  host: customHost,
                  severity: customSeverity,
                  logs: customLogs,
                });
              }}
              className="mt-5 space-y-4"
            >
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-bold text-slate-600">Load sample trace:</span>
                {CUSTOM_SAMPLES.map((sample) => (
                  <button
                    key={sample.label}
                    type="button"
                    onClick={() => {
                      setCustomAlertName(sample.alert_name);
                      setCustomHost(sample.host);
                      setCustomSeverity(sample.severity);
                      setCustomLogs(sample.logs);
                    }}
                    className="cursor-pointer rounded-full border border-indigo-300 bg-indigo-50 px-3 py-1 text-xs font-bold text-indigo-800 transition hover:bg-indigo-100 active:scale-95"
                  >
                    + {sample.label}
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block text-xs font-bold text-slate-700">Alert Signature</label>
                  <input
                    type="text"
                    required
                    value={customAlertName}
                    onChange={(e) => setCustomAlertName(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 font-mono text-xs font-semibold text-slate-900 focus:border-indigo-500 focus:bg-white focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-bold text-slate-700">Target Host</label>
                  <input
                    type="text"
                    required
                    value={customHost}
                    onChange={(e) => setCustomHost(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 font-mono text-xs font-semibold text-slate-900 focus:border-indigo-500 focus:bg-white focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-bold text-slate-700">Severity</label>
                  <select
                    value={customSeverity}
                    onChange={(e) => setCustomSeverity(e.target.value as "CRITICAL" | "WARNING")}
                    className="w-full cursor-pointer rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-xs font-bold text-slate-900 focus:border-indigo-500 focus:bg-white focus:outline-none"
                  >
                    <option value="CRITICAL">CRITICAL</option>
                    <option value="WARNING">WARNING</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-bold text-slate-700">Syslog / Journald / Stack Trace</label>
                <textarea
                  rows={3}
                  required
                  value={customLogs}
                  onChange={(e) => setCustomLogs(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 bg-slate-900 p-3 font-mono text-xs text-emerald-300 focus:border-indigo-500 focus:outline-none"
                />
              </div>

              <button
                type="submit"
                disabled={loading}
                className="cursor-pointer rounded-xl bg-indigo-600 px-5 py-2.5 text-xs font-extrabold text-white shadow-md shadow-indigo-500/20 transition hover:bg-indigo-700 active:scale-[0.98] disabled:opacity-60"
              >
                {loading ? "Running LangGraph Pipeline..." : "Inject Log & Trigger Autonomous Triage →"}
              </button>
            </form>
          )}

          {error && (
            <div className="mt-4 rounded-xl border border-rose-300 bg-rose-50 p-3.5 font-mono text-xs font-semibold text-rose-800">
              {error}
            </div>
          )}
        </section>

        {/* Autonomous Diagnostics & Interactive HITL Approval Workbench */}
        {incident && (
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            {/* Left 7 Cols: Qdrant RAG + Shell Telemetry + Groq Synthesis */}
            <section className="space-y-4 rounded-2xl border border-slate-300/80 bg-white p-5 shadow-sm sm:p-6 lg:col-span-7">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-extrabold text-slate-950">2. Autonomous RCA & Runbook Grounding</h2>
                <span className="rounded-lg bg-slate-900 px-3 py-1 font-mono text-xs font-bold text-emerald-400">
                  {incident.host}
                </span>
              </div>

              <div className="rounded-xl border-l-4 border-l-violet-600 border border-violet-200 bg-violet-50/60 p-4">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-extrabold uppercase tracking-wider text-violet-800">
                    Qdrant Semantic Runbook Match
                  </span>
                  <span className="rounded-md bg-white px-2 py-0.5 font-mono text-[11px] font-bold text-violet-700 shadow-2xs">
                    {incident.matched_runbook?.id || "RB-LINUX-04"}
                  </span>
                </div>
                <div className="mt-1 text-sm font-extrabold text-slate-950">
                  {incident.matched_runbook?.title || "Production Linux Service Recovery Runbook"}
                </div>
                {incident.matched_runbook?.symptoms && (
                  <p className="mt-1 text-xs text-slate-700">{incident.matched_runbook.symptoms}</p>
                )}
              </div>

              <div>
                <div className="mb-1.5 flex items-center justify-between">
                  <span className="text-xs font-extrabold text-slate-800">Read-Only RHEL Diagnostic Output</span>
                  <span className="font-mono text-[11px] font-semibold text-slate-500">
                    $ {incident.diagnostic_cmd || "journalctl -n 25 --no-pager"}
                  </span>
                </div>
                <pre className="max-h-48 overflow-auto rounded-xl border border-slate-800 bg-slate-950 p-3.5 font-mono text-xs leading-relaxed text-emerald-300">
                  {incident.log_output || incident.summary}
                </pre>
              </div>

              <div className="rounded-xl border border-indigo-200 bg-indigo-50/70 p-4">
                <div className="text-[11px] font-extrabold uppercase tracking-wider text-indigo-900">
                  Groq Root-Cause Synthesis
                </div>
                <p className="mt-1.5 text-sm leading-relaxed text-slate-900">{incident.root_cause_analysis}</p>
              </div>
            </section>

            {/* Right 5 Cols: Interactive Human-in-the-Loop Gate */}
            <section className="flex flex-col justify-between rounded-2xl border-2 border-amber-300/90 bg-white p-5 shadow-sm sm:p-6 lg:col-span-5">
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <h2 className="text-base font-extrabold text-slate-950">3. Operator HITL Safety Gate</h2>
                  <span
                    className={`rounded-md px-2.5 py-1 font-mono text-xs font-extrabold ${
                      incident.risk_level === "HIGH"
                        ? "bg-rose-100 text-rose-800"
                        : "bg-amber-100 text-amber-900"
                    }`}
                  >
                    RISK: {incident.risk_level || "MEDIUM"}
                  </span>
                </div>

                <p className="text-xs leading-relaxed text-slate-600">
                  LangGraph is paused at <strong className="text-slate-900">Node 05</strong>. Review or customize the bash remediation payload below before authorizing execution.
                </p>

                <div>
                  <div className="mb-1.5 flex items-center justify-between">
                    <label className="text-xs font-extrabold text-slate-800">
                      Remediation Command (Editable Override)
                    </label>
                    <button
                      type="button"
                      onClick={copyCommand}
                      className="cursor-pointer rounded-md border border-slate-300 bg-slate-100 px-2.5 py-0.5 text-[11px] font-bold text-slate-700 transition hover:bg-slate-200"
                    >
                      {copiedCmd ? "✓ Copied" : "Copy Cmd"}
                    </button>
                  </div>
                  <textarea
                    rows={3}
                    value={editableCmd}
                    onChange={(e) => setEditableCmd(e.target.value)}
                    disabled={incident.approval_status === "APPROVED" || incident.approval_status === "REJECTED"}
                    className="w-full rounded-xl border border-slate-800 bg-slate-950 p-3.5 font-mono text-xs text-amber-300 focus:border-indigo-500 focus:outline-none disabled:opacity-80"
                  />
                </div>

                {incident.approval_status === "AWAITING_APPROVAL" ? (
                  <div className="grid grid-cols-2 gap-3 pt-1">
                    <button
                      type="button"
                      disabled={approving}
                      onClick={() => handleDecision(true)}
                      className="cursor-pointer rounded-xl bg-emerald-600 px-4 py-3 text-xs font-extrabold text-white shadow-md shadow-emerald-600/20 transition hover:bg-emerald-700 active:scale-[0.98] disabled:opacity-60"
                    >
                      {approving ? "Executing..." : "✓ Approve & Execute"}
                    </button>
                    <button
                      type="button"
                      disabled={approving}
                      onClick={() => handleDecision(false)}
                      className="cursor-pointer rounded-xl border-2 border-rose-300 bg-rose-50 px-4 py-3 text-xs font-extrabold text-rose-800 transition hover:bg-rose-100 active:scale-[0.98] disabled:opacity-60"
                    >
                      ✕ Reject & Page
                    </button>
                  </div>
                ) : (
                  <div
                    className={`rounded-xl border-2 p-4 ${
                      incident.approval_status === "APPROVED"
                        ? "border-emerald-400 bg-emerald-50 text-emerald-950"
                        : "border-rose-300 bg-rose-50 text-rose-950"
                    }`}
                  >
                    <div className="text-xs font-extrabold uppercase tracking-wider">
                      {incident.approval_status === "APPROVED"
                        ? "✓ Node 06 Verified Execution Complete"
                        : "✕ Remediation Halted — Escalated to On-Call"}
                    </div>
                    <pre className="mt-2 whitespace-pre-wrap font-mono text-xs leading-relaxed">
                      {incident.execution_result}
                    </pre>
                  </div>
                )}
              </div>

              {history.length > 1 && (
                <div className="mt-6 border-t border-slate-200 pt-4">
                  <div className="mb-2 text-xs font-extrabold text-slate-700">Recent Session Runs</div>
                  <div className="flex flex-wrap gap-2">
                    {history.map((item) => (
                      <button
                        key={item.thread_id}
                        type="button"
                        onClick={() => {
                          setIncident(item);
                          setEditableCmd(item.proposed_command || "");
                        }}
                        className={`cursor-pointer rounded-lg border px-2.5 py-1 font-mono text-[11px] font-bold transition ${
                          item.thread_id === incident.thread_id
                            ? "border-indigo-600 bg-indigo-600 text-white"
                            : "border-slate-300 bg-slate-100 text-slate-700 hover:bg-slate-200"
                        }`}
                      >
                        {item.alert_name} #{item.thread_id.slice(0, 4)}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </section>
          </div>
        )}
      </main>
    </div>
  );
}