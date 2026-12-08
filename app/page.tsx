"use client";

import React, { useState } from "react";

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
  timeline?: Array<{
    node?: string;
    step?: string;
    status?: string;
    detail?: string;
    timestamp?: string;
  }>;
}

interface PresetAlert {
  id: string;
  title: string;
  alert_name: string;
  host: string;
  severity: "CRITICAL" | "WARNING";
  metricBadge: string;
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
    metricBadge: "5xx Rate: 98.4% • Upstream :8000",
    shortDesc: "Reverse proxy failing health checks against local Gunicorn worker socket.",
    logs: '2026/12/08 15:32:10 [error] 1842#1842: *9912 connect() failed (111: Connection refused) while connecting to upstream, client: 10.0.14.22, server: api.opssentinel.internal, upstream: "http://127.0.0.1:8000/health"',
  },
  {
    id: "disk-94",
    title: "Root Disk 94% Saturated",
    alert_name: "DiskSpaceCritical",
    host: "prod-rhel-ec2-02",
    severity: "WARNING",
    metricBadge: "/dev/nvme0n1p1 • 47.0G / 50.0G",
    shortDesc: "Unrotated journald and Docker overlay2 logs exhausting root volume.",
    logs: "Filesystem /dev/nvme0n1p1 mounted on / reached 94% capacity (47.0G used of 50.0G). /var/log/journal consuming 18.4G; write latency elevated.",
  },
  {
    id: "cpu-spike",
    title: "Runaway Python CPU Spike",
    alert_name: "HighCPUUtilization",
    host: "prod-rhel-ec2-01",
    severity: "CRITICAL",
    metricBadge: "Load Avg: 14.82 (4 vCPU)",
    shortDesc: "Worker PID pinned at 392% CPU in tight retry loop blocking event loop.",
    logs: "CPU load average 14.82 on 4-vCPU RHEL 9 host. PID 4419 (python3 worker.py) consuming 392.4% CPU for 11m40s; request queue depth > 1,200.",
  },
  {
    id: "oom-137",
    title: "Docker OOMKilled (Exit 137)",
    alert_name: "ContainerKilledOOM",
    host: "ml-inference-node-03",
    severity: "CRITICAL",
    metricBadge: "Exit 137 • RSS 4.12 GiB",
    shortDesc: "Kernel OOM-killer terminated uvicorn container upon hitting 4 GiB cgroup cap.",
    logs: "Memory cgroup out of memory: Killed process 14209 (uvicorn) total-vm:4891200kB, anon-rss:4120500kB. Container ml-api exited with code 137.",
  },
];

const DAG_NODES = [
  { id: 1, key: "triage", title: "Alert Triage", subtitle: "Webhook Parser" },
  { id: 2, key: "rag", title: "Qdrant RAG", subtitle: "Runbook Search" },
  { id: 3, key: "probe", title: "RHEL Telemetry", subtitle: "Read-Only Probe" },
  { id: 4, key: "rca", title: "Groq RCA", subtitle: "Root-Cause LLM" },
  { id: 5, key: "hitl", title: "HITL Gate", subtitle: "Operator Sign-Off" },
  { id: 6, key: "exec", title: "Remediation", subtitle: "Verified Execution" },
];

const CUSTOM_SAMPLES = [
  {
    label: "Redis Connection Timeout",
    alert_name: "RedisPoolExhausted",
    host: "cache-node-01",
    severity: "CRITICAL" as const,
    logs: "redis.exceptions.ConnectionError: Error 110 connecting to 10.0.4.18:6379. Connection timed out. Active connections: 10000/10000 (maxclients reached).",
  },
  {
    label: "PostgreSQL Lock Contention",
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
  const [approving, setApproving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<"presets" | "custom">("presets");
  const [selectedPresetId, setSelectedPresetId] = useState<string | null>(null);
  const [selectedNodeId, setSelectedNodeId] = useState<number>(4);
  const [editableCmd, setEditableCmd] = useState("");
  const [copiedCmd, setCopiedCmd] = useState(false);

  // Custom log state
  const [customAlertName, setCustomAlertName] = useState("SystemdServiceCrashLoop");
  const [customHost, setCustomHost] = useState("prod-rhel-ec2-04");
  const [customSeverity, setCustomSeverity] = useState<"CRITICAL" | "WARNING">("CRITICAL");
  const [customLogs, setCustomLogs] = useState(
    "systemd[1]: payment-worker.service: Main process exited, code=exited, status=1/FAILURE. Failed with result 'exit-code' after 5 restart attempts."
  );

  const triggerIncident = async (payload: {
    alert_name: string;
    host: string;
    severity: string;
    logs: string;
    presetId?: string;
  }) => {
    setLoading(true);
    setError(null);
    if (payload.presetId) setSelectedPresetId(payload.presetId);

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
      setHistory((prev) => [state, ...prev.filter((i) => i.thread_id !== state.thread_id)].slice(0, 6));
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to trigger incident pipeline");
    } finally {
      setLoading(false);
    }
  };

  const handleDecision = async (approved: boolean) => {
    if (!incident) return;
    setApproving(true);
    setError(null);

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
      setHistory((prev) => prev.map((item) => (item.thread_id === updated.thread_id ? updated : item)));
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

  const getNodeStatus = (nodeId: number): "idle" | "running" | "done" | "paused" | "rejected" => {
    if (loading) {
      return nodeId <= 4 ? "running" : "idle";
    }
    if (!incident) return "idle";

    const status = (incident.approval_status || "").toUpperCase();
    if (nodeId <= 4) return "done";
    if (nodeId === 5) {
      if (status === "APPROVED" || status === "EXECUTED") return "done";
      if (status === "REJECTED") return "rejected";
      return "paused";
    }
    if (nodeId === 6) {
      if (status === "APPROVED" || status === "EXECUTED") return "done";
      if (status === "REJECTED") return "rejected";
      return "idle";
    }
    return "idle";
  };

  const renderNodeInspectorDetail = () => {
    if (!incident) {
      return (
        <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50/80 px-4 py-3 text-sm text-slate-600">
          Click any of the <span className="font-semibold text-slate-900">4 Preset Alert Cards</span> below (or inject a custom log) to watch the 6-node LangGraph pipeline run in real time.
        </div>
      );
    }

    switch (selectedNodeId) {
      case 1:
        return (
          <div className="rounded-xl border border-indigo-100 bg-indigo-50/50 p-4 text-sm">
            <div className="font-semibold text-indigo-950">Node 01 • Webhook Payload Normalized</div>
            <p className="mt-1 text-slate-700">
              Parsed <span className="font-mono font-semibold text-indigo-700">{incident.alert_name}</span> on host{" "}
              <span className="font-mono font-semibold text-slate-900">{incident.host}</span> with severity{" "}
              <span className="rounded bg-rose-100 px-1.5 py-0.5 font-mono text-xs font-semibold text-rose-700">
                {incident.severity}
              </span>
              .
            </p>
          </div>
        );
      case 2:
        return (
          <div className="rounded-xl border border-indigo-100 bg-indigo-50/50 p-4 text-sm">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-indigo-950">Node 02 • Qdrant Vector Runbook Match</span>
              {incident.matched_runbook?.score !== undefined && (
                <span className="rounded-full bg-indigo-100 px-2.5 py-0.5 font-mono text-xs font-semibold text-indigo-700">
                  Similarity: {(incident.matched_runbook.score * 100).toFixed(1)}%
                </span>
              )}
            </div>
            <p className="mt-1 text-slate-700">
              Matched Runbook:{" "}
              <span className="font-semibold text-slate-900">
                {incident.matched_runbook?.title || "Standard Linux SRE Triage Runbook"}
              </span>
            </p>
          </div>
        );
      case 3:
        return (
          <div className="rounded-xl border border-indigo-100 bg-indigo-50/50 p-4 text-sm">
            <div className="font-semibold text-indigo-950">Node 03 • Read-Only RHEL Shell Probe</div>
            <div className="mt-1.5 font-mono text-xs text-slate-700">
              Probe executed: <span className="rounded bg-white px-2 py-0.5 text-indigo-700 shadow-2xs">{incident.diagnostic_cmd || "journalctl -n 25 --no-pager"}</span>
            </div>
          </div>
        );
      case 4:
        return (
          <div className="rounded-xl border border-indigo-100 bg-indigo-50/50 p-4 text-sm">
            <div className="font-semibold text-indigo-950">Node 04 • Groq LLM Root-Cause Synthesis</div>
            <p className="mt-1 text-slate-700 line-clamp-2">{incident.root_cause_analysis}</p>
          </div>
        );
      case 5:
        return (
          <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-4 text-sm">
            <div className="font-semibold text-amber-950">Node 05 • Human-in-the-Loop Safety Gate</div>
            <p className="mt-1 text-amber-900">
              State checkpointed at thread <span className="font-mono text-xs">{incident.thread_id.slice(0, 8)}</span>. Inspect or edit the bash command below before authorizing execution.
            </p>
          </div>
        );
      case 6:
      default:
        return (
          <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-4 text-sm">
            <div className="font-semibold text-emerald-950">Node 06 • Remediation Status: {incident.approval_status}</div>
            <p className="mt-1 text-emerald-900">
              {incident.execution_result || "Awaiting operator sign-off at Node 05 before executing remediation."}
            </p>
          </div>
        );
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      {/* Top Navigation Bar */}
      <header className="sticky top-0 z-20 border-b border-slate-200/90 bg-white/90 backdrop-blur-md">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-4 py-3.5 sm:px-6">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-600 font-mono text-sm font-bold text-white shadow-sm shadow-indigo-200">
              OS
            </div>
            <div>
              <div className="flex items-center gap-2.5">
                <h1 className="text-lg font-bold tracking-tight text-slate-900">OpsSentinel AI</h1>
                <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-emerald-700">
                  <span className="h-2 w-2 animate-pulse rounded-full bg-emerald-500" />
                  Agent Online
                </span>
              </div>
              <p className="text-xs text-slate-500">
                Autonomous Linux/Cloud SRE Agent • LangGraph + Qdrant Vector RAG + Groq
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            {incident && (
              <button
                type="button"
                onClick={() => {
                  setIncident(null);
                  setSelectedPresetId(null);
                  setError(null);
                }}
                className="cursor-pointer rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 shadow-2xs transition hover:bg-slate-100 active:scale-95"
              >
                Reset Workspace
              </button>
            )}
            <div className="rounded-lg border border-slate-200 bg-slate-100 px-3 py-1.5 font-mono text-xs font-medium text-slate-700">
              Checkpoint: {loading ? "Running..." : incident ? incident.thread_id.slice(0, 8) : "Ready"}
            </div>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl space-y-6 px-4 py-6 sm:px-6">
        {/* Interactive LangGraph Cyclic State Machine */}
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs sm:p-6">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold uppercase tracking-wider text-slate-800">
                LangGraph Cyclic State Machine
              </h2>
              <p className="text-xs text-slate-500">Click any node to inspect state telemetry at that stage</p>
            </div>
            <span
              className={`rounded-full px-3 py-1 font-mono text-xs font-semibold ${
                loading
                  ? "bg-indigo-100 text-indigo-700"
                  : incident?.approval_status === "AWAITING_APPROVAL"
                  ? "bg-amber-100 text-amber-800"
                  : incident?.approval_status === "APPROVED"
                  ? "bg-emerald-100 text-emerald-800"
                  : "bg-slate-100 text-slate-600"
              }`}
            >
              {loading
                ? "EXECUTING PIPELINE..."
                : incident
                ? `STATE: ${incident.approval_status}`
                : "IDLE: Select or inject an alert"}
            </span>
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            {DAG_NODES.map((node) => {
              const status = getNodeStatus(node.id);
              const isSelected = selectedNodeId === node.id;

              const cardStyle =
                status === "running"
                  ? "border-indigo-400 bg-indigo-50/70 ring-2 ring-indigo-200"
                  : status === "done"
                  ? "border-emerald-300 bg-emerald-50/60"
                  : status === "paused"
                  ? "border-amber-400 bg-amber-50/80 ring-2 ring-amber-200"
                  : status === "rejected"
                  ? "border-rose-300 bg-rose-50/70"
                  : "border-slate-200 bg-slate-50/60 hover:border-indigo-300 hover:bg-white";

              const badgeStyle =
                status === "running"
                  ? "bg-indigo-600 text-white"
                  : status === "done"
                  ? "bg-emerald-600 text-white"
                  : status === "paused"
                  ? "bg-amber-500 text-white"
                  : status === "rejected"
                  ? "bg-rose-600 text-white"
                  : "bg-slate-200 text-slate-700";

              return (
                <button
                  key={node.id}
                  type="button"
                  onClick={() => setSelectedNodeId(node.id)}
                  className={`cursor-pointer rounded-xl border p-3.5 text-left transition-all duration-150 hover:-translate-y-0.5 hover:shadow-sm active:scale-[0.98] ${cardStyle} ${
                    isSelected ? "outline-2 outline-offset-2 outline-indigo-500" : ""
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className={`rounded-md px-2 py-0.5 font-mono text-[11px] font-bold ${badgeStyle}`}>
                      0{node.id}
                    </span>
                    <span className="text-[11px] font-semibold uppercase text-slate-500">
                      {status === "done"
                        ? "✓ Done"
                        : status === "paused"
                        ? "⏸ Gate"
                        : status === "running"
                        ? "● Live"
                        : status === "rejected"
                        ? "✕ Halted"
                        : "Ready"}
                    </span>
                  </div>
                  <div className="mt-2.5 text-sm font-bold text-slate-900">{node.title}</div>
                  <div className="text-xs text-slate-500">{node.subtitle}</div>
                </button>
              );
            })}
          </div>

          <div className="mt-4">{renderNodeInspectorDetail()}</div>
        </section>

        {/* Step 1: Incident Telemetry Source */}
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 pb-4">
            <div>
              <h2 className="text-base font-bold text-slate-900">1. Incident Telemetry Source</h2>
              <p className="text-xs text-slate-500">
                Click any production alert card to simulate a Prometheus/CloudWatch webhook, or inject custom logs.
              </p>
            </div>

            {/* Interactive Segmented Tab Switcher */}
            <div className="inline-flex rounded-xl border border-slate-200 bg-slate-100 p-1">
              <button
                type="button"
                onClick={() => setActiveTab("presets")}
                className={`cursor-pointer rounded-lg px-3.5 py-1.5 text-xs font-bold transition ${
                  activeTab === "presets"
                    ? "bg-white text-indigo-700 shadow-xs"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                Preset Alerts (4)
              </button>
              <button
                type="button"
                onClick={() => setActiveTab("custom")}
                className={`cursor-pointer rounded-lg px-3.5 py-1.5 text-xs font-bold transition ${
                  activeTab === "custom"
                    ? "bg-white text-indigo-700 shadow-xs"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                + Custom Incident Log
              </button>
            </div>
          </div>

          {activeTab === "presets" ? (
            <div className="mt-5 grid grid-cols-1 gap-4 md:grid-cols-2">
              {PRESET_ALERTS.map((alert) => {
                const isActive = selectedPresetId === alert.id;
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
                        presetId: alert.id,
                      })
                    }
                    className={`group cursor-pointer rounded-xl border p-4 text-left transition-all duration-150 hover:-translate-y-0.5 hover:border-indigo-400 hover:shadow-md active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-60 ${
                      isActive
                        ? "border-indigo-500 bg-indigo-50/40 ring-2 ring-indigo-200"
                        : "border-slate-200 bg-white"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span
                          className={`rounded-md px-2 py-0.5 font-mono text-[11px] font-bold ${
                            isCritical
                              ? "bg-rose-100 text-rose-700"
                              : "bg-amber-100 text-amber-800"
                          }`}
                        >
                          {alert.severity}
                        </span>
                        <span className="font-mono text-xs font-medium text-slate-500">{alert.host}</span>
                      </div>

                      <span className="inline-flex items-center gap-1 rounded-lg bg-indigo-50 px-2.5 py-1 text-xs font-bold text-indigo-700 transition group-hover:bg-indigo-600 group-hover:text-white">
                        {loading && isActive ? "Triaging..." : "Run Triage →"}
                      </span>
                    </div>

                    <div className="mt-2.5 text-base font-bold text-slate-900 group-hover:text-indigo-700">
                      {alert.title}
                    </div>
                    <p className="mt-1 text-xs text-slate-600">{alert.shortDesc}</p>

                    <div className="mt-3 inline-block rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 font-mono text-[11px] font-medium text-slate-700">
                      {alert.metricBadge}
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
              {/* Quick-fill sample pills */}
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-semibold text-slate-500">Quick-fill sample:</span>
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
                    className="cursor-pointer rounded-full border border-indigo-200 bg-indigo-50 px-3 py-1 text-xs font-semibold text-indigo-700 transition hover:bg-indigo-100 active:scale-95"
                  >
                    + {sample.label}
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block text-xs font-bold text-slate-700">Alert Name</label>
                  <input
                    type="text"
                    required
                    value={customAlertName}
                    onChange={(e) => setCustomAlertName(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 font-mono text-xs text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-200"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-bold text-slate-700">Target Host</label>
                  <input
                    type="text"
                    required
                    value={customHost}
                    onChange={(e) => setCustomHost(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 font-mono text-xs text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-200"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-bold text-slate-700">Severity</label>
                  <select
                    value={customSeverity}
                    onChange={(e) => setCustomSeverity(e.target.value as "CRITICAL" | "WARNING")}
                    className="w-full cursor-pointer rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-200"
                  >
                    <option value="CRITICAL">CRITICAL</option>
                    <option value="WARNING">WARNING</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-bold text-slate-700">Raw Syslog / Stack Trace</label>
                <textarea
                  rows={3}
                  required
                  value={customLogs}
                  onChange={(e) => setCustomLogs(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 bg-white p-3 font-mono text-xs text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-200"
                />
              </div>

              <button
                type="submit"
                disabled={loading}
                className="cursor-pointer rounded-xl bg-indigo-600 px-5 py-2.5 text-xs font-bold text-white shadow-sm shadow-indigo-200 transition hover:bg-indigo-700 active:scale-[0.98] disabled:opacity-60"
              >
                {loading ? "Dispatching to LangGraph..." : "Inject Alert & Start Autonomous Triage →"}
              </button>
            </form>
          )}

          {error && (
            <div className="mt-4 rounded-xl border border-rose-200 bg-rose-50 p-3.5 font-mono text-xs text-rose-800">
              {error}
            </div>
          )}
        </section>

        {/* Step 2 & 3: Live Diagnostics + Human-in-the-Loop Gate */}
        {incident && (
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            {/* Left Column: Qdrant RAG + RHEL Telemetry + Groq RCA */}
            <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs sm:p-6 lg:col-span-7">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-bold text-slate-900">2. Autonomous Diagnostics & RCA</h2>
                <span className="rounded-full bg-indigo-50 px-3 py-1 font-mono text-xs font-semibold text-indigo-700">
                  {incident.host}
                </span>
              </div>

              {/* Qdrant Runbook Card */}
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold uppercase tracking-wider text-indigo-700">
                    Qdrant Vector Runbook Retrieval
                  </span>
                  {incident.matched_runbook?.id && (
                    <span className="font-mono text-xs text-slate-500">ID: {incident.matched_runbook.id}</span>
                  )}
                </div>
                <div className="mt-1 text-sm font-bold text-slate-900">
                  {incident.matched_runbook?.title || "Matched Linux SRE Runbook"}
                </div>
                {incident.matched_runbook?.symptoms && (
                  <p className="mt-1 text-xs text-slate-600">{incident.matched_runbook.symptoms}</p>
                )}
              </div>

              {/* Read-Only Shell Output */}
              <div>
                <div className="mb-1.5 flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-700">Read-Only RHEL Telemetry Output</span>
                  <span className="font-mono text-[11px] text-slate-500">
                    $ {incident.diagnostic_cmd || "journalctl -n 20"}
                  </span>
                </div>
                <pre className="max-h-48 overflow-auto rounded-xl bg-slate-900 p-3.5 font-mono text-xs leading-relaxed text-emerald-300">
                  {incident.log_output || incident.summary}
                </pre>
              </div>

              {/* Groq Root-Cause Analysis */}
              <div className="rounded-xl border border-indigo-100 bg-indigo-50/50 p-4">
                <div className="text-xs font-bold uppercase tracking-wider text-indigo-800">
                  Groq Root-Cause Synthesis
                </div>
                <p className="mt-1.5 text-sm leading-relaxed text-slate-800">
                  {incident.root_cause_analysis}
                </p>
              </div>
            </section>

            {/* Right Column: Interactive HITL Approval Gate */}
            <section className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-5 shadow-xs sm:p-6 lg:col-span-5">
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <h2 className="text-base font-bold text-slate-900">3. Operator HITL Sign-Off</h2>
                  <span
                    className={`rounded-full px-2.5 py-0.5 font-mono text-xs font-bold ${
                      incident.risk_level === "HIGH"
                        ? "bg-rose-100 text-rose-700"
                        : "bg-amber-100 text-amber-800"
                    }`}
                  >
                    RISK: {incident.risk_level || "MEDIUM"}
                  </span>
                </div>

                <p className="text-xs leading-relaxed text-slate-600">
                  LangGraph execution is paused at <span className="font-semibold text-slate-900">Node 05</span>. You can modify the remediation command directly before approving execution.
                </p>

                <div>
                  <div className="mb-1.5 flex items-center justify-between">
                    <label className="text-xs font-bold text-slate-700">
                      Proposed Bash Remediation (Editable)
                    </label>
                    <button
                      type="button"
                      onClick={copyCommand}
                      className="cursor-pointer rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-semibold text-slate-600 transition hover:bg-slate-100"
                    >
                      {copiedCmd ? "✓ Copied" : "Copy"}
                    </button>
                  </div>
                  <textarea
                    rows={3}
                    value={editableCmd}
                    onChange={(e) => setEditableCmd(e.target.value)}
                    disabled={incident.approval_status === "APPROVED" || incident.approval_status === "REJECTED"}
                    className="w-full rounded-xl border border-slate-300 bg-slate-900 p-3 font-mono text-xs text-amber-300 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-200 disabled:opacity-75"
                  />
                </div>

                {/* Action Buttons */}
                {incident.approval_status === "AWAITING_APPROVAL" ? (
                  <div className="grid grid-cols-2 gap-3 pt-1">
                    <button
                      type="button"
                      disabled={approving}
                      onClick={() => handleDecision(true)}
                      className="cursor-pointer rounded-xl bg-emerald-600 px-4 py-2.5 text-xs font-bold text-white shadow-sm shadow-emerald-200 transition hover:bg-emerald-700 active:scale-[0.98] disabled:opacity-60"
                    >
                      {approving ? "Executing..." : "✓ Approve & Execute"}
                    </button>
                    <button
                      type="button"
                      disabled={approving}
                      onClick={() => handleDecision(false)}
                      className="cursor-pointer rounded-xl border border-rose-300 bg-rose-50 px-4 py-2.5 text-xs font-bold text-rose-700 transition hover:bg-rose-100 active:scale-[0.98] disabled:opacity-60"
                    >
                      ✕ Reject & Escalate
                    </button>
                  </div>
                ) : (
                  <div
                    className={`rounded-xl border p-4 ${
                      incident.approval_status === "APPROVED"
                        ? "border-emerald-200 bg-emerald-50 text-emerald-950"
                        : "border-rose-200 bg-rose-50 text-rose-950"
                    }`}
                  >
                    <div className="text-xs font-bold uppercase tracking-wider">
                      {incident.approval_status === "APPROVED"
                        ? "✓ Node 06 Verified Execution Complete"
                        : "✕ Remediation Rejected — Paged On-Call"}
                    </div>
                    <pre className="mt-2 whitespace-pre-wrap font-mono text-xs leading-relaxed">
                      {incident.execution_result}
                    </pre>
                  </div>
                )}
              </div>

              {/* Recent Session History Switcher */}
              {history.length > 1 && (
                <div className="mt-6 border-t border-slate-100 pt-4">
                  <div className="mb-2 text-xs font-bold text-slate-600">Session Incident History</div>
                  <div className="flex flex-wrap gap-2">
                    {history.map((item) => (
                      <button
                        key={item.thread_id}
                        type="button"
                        onClick={() => {
                          setIncident(item);
                          setEditableCmd(item.proposed_command || "");
                        }}
                        className={`cursor-pointer rounded-lg border px-2.5 py-1 font-mono text-[11px] font-semibold transition ${
                          item.thread_id === incident.thread_id
                            ? "border-indigo-500 bg-indigo-50 text-indigo-700"
                            : "border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100"
                        }`}
                      >
                        {item.alert_name} ({item.thread_id.slice(0, 4)})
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