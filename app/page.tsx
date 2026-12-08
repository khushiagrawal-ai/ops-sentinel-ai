"use client";

import React, { useState } from "react";

interface IncidentResponse {
  thread_id: string;
  status: "awaiting_approval" | "resolved";
  alert_name: string;
  host: string;
  severity: string;
  matched_runbook: string;
  runbook_score?: number;
  diagnostic_command: string;
  diagnostic_output: string;
  root_cause: string;
  risk_level: "LOW" | "MEDIUM" | "HIGH" | string;
  proposed_command: string;
  execution_result?: string;
  trace: string[];
}

const PRESET_ALERTS = [
  {
    id: "nginx-502",
    alert_name: "Nginx502BadGateway",
    title: "Nginx 502 Bad Gateway",
    host: "prod-rhel-ec2-01",
    severity: "CRITICAL",
    metric: "5xx Rate: 98.4% | Upstream: :8000",
    logs: "2026/12/08 15:32:10 [error] 1842#1842: *9912 connect() failed (111: Connection refused) while connecting to upstream, client: 10.0.14.22, server: api.opssentinel.internal, upstream: \"http://127.0.0.1:8000/health\"",
  },
  {
    id: "disk-full",
    alert_name: "DiskUsageCritical",
    title: "Root Disk 94% Full",
    host: "prod-rhel-ec2-02",
    severity: "WARNING",
    metric: "/dev/nvme0n1p1: 47G / 50G",
    logs: "systemd-journald[612]: Runtime journal (/run/log/journal) is 4.2G, max 4.5G. /var/log/journal consuming 28G; docker overlay2 consuming 9.4G.",
  },
  {
    id: "cpu-spike",
    alert_name: "HighCPUUtilization",
    title: "Runaway Python CPU Spike",
    host: "prod-rhel-ec2-01",
    severity: "CRITICAL",
    metric: "Load Avg: 14.82 (4 vCPU)",
    logs: "PID 29411 (python3 worker.py) consuming 389% CPU for 640s; GIL contention & unthrottled retry loop on queue consumer.",
  },
  {
    id: "docker-oom",
    alert_name: "ContainerKilledOOM",
    title: "Docker OOMKilled (137)",
    host: "ml-inference-node-03",
    severity: "CRITICAL",
    metric: "Exit Code: 137 | RSS: 4.12 GiB",
    logs: "Memory cgroup out of memory: Killed process 14209 (uvicorn) total-vm:4891200kB, anon-rss:4120500kB. Container ml-api exited with code 137.",
  },
];

const GRAPH_NODES = [
  { id: "ingest", label: "Alert Triage", sub: "Webhook Parser" },
  { id: "rag", label: "Qdrant RAG", sub: "Runbook Vector Search" },
  { id: "probe", label: "RHEL Telemetry", sub: "Read-Only Shell Probe" },
  { id: "llm", label: "Groq RCA", sub: "Root-Cause Synthesis" },
  { id: "hitl", label: "HITL Gate", sub: "Operator Sign-Off" },
  { id: "exec", label: "Remediation", sub: "Verified Execution" },
];

export default function OpsSentinelDashboard() {
  const [mode, setMode] = useState<"presets" | "custom">("presets");
  const [selectedPreset, setSelectedPreset] = useState<string | null>(null);

  // Custom alert state
  const [customHost, setCustomHost] = useState("prod-k8s-worker-04");
  const [customSeverity, setCustomSeverity] = useState("CRITICAL");
  const [customTitle, setCustomTitle] = useState("PostgreSQL Too Many Connections");
  const [customLogs, setCustomLogs] = useState(
    "FATAL: remaining connection slots are reserved for non-replication superuser connections; active_connections=200/200"
  );

  // Agent execution state
  const [loading, setLoading] = useState(false);
  const [approving, setApproving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [incident, setIncident] = useState<IncidentResponse | null>(null);
  const [editableCmd, setEditableCmd] = useState("");
  const [latencyMs, setLatencyMs] = useState<number | null>(null);
  const [copied, setCopied] = useState(false);
  const [activeTab, setActiveTab] = useState<"rca" | "logs" | "json">("rca");

  const triggerIncident = async (payload: {
    alert_name: string;
    host: string;
    severity: string;
    logs: string;
    presetId?: string;
  }) => {
    setLoading(true);
    setError(null);
    setIncident(null);
    if (payload.presetId) setSelectedPreset(payload.presetId);
    const start = performance.now();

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
        const errText = await res.text();
        throw new Error(`API error ${res.status}: ${errText}`);
      }

      const data: IncidentResponse = await res.json();
      setLatencyMs(Math.round(performance.now() - start));
      setIncident(data);
      setEditableCmd(data.proposed_command || "");
      setActiveTab("rca");
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to trigger incident workflow.");
    } finally {
      setLoading(false);
    }
  };

  const handleApprove = async (approved: boolean) => {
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
        const errText = await res.text();
        throw new Error(`Approval failed (${res.status}): ${errText}`);
      }

      const data: IncidentResponse = await res.json();
      setIncident({
        ...data,
        proposed_command: editableCmd || data.proposed_command,
      });
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to execute approval step.");
    } finally {
      setApproving(false);
    }
  };

  const getNodeStatus = (idx: number): "idle" | "running" | "paused" | "done" => {
    if (loading) {
      if (idx <= 3) return "running";
      return "idle";
    }
    if (!incident) return "idle";
    if (incident.status === "resolved") return "done";
    if (idx <= 3) return "done";
    if (idx === 4) return "paused";
    return "idle";
  };

  const copyPostmortem = () => {
    if (!incident) return;
    const report = `# OpsSentinel AI Post-Incident Report
- Thread ID: ${incident.thread_id}
- Host: ${incident.host} (${incident.severity})
- Alert: ${incident.alert_name}
- Matched Qdrant Runbook: ${incident.matched_runbook}
- Risk Classification: ${incident.risk_level}
- Root Cause: ${incident.root_cause}
- Remediation: ${editableCmd}
- Status: ${incident.status.toUpperCase()}
${incident.execution_result ? `- Verification: ${incident.execution_result}` : ""}`;
    navigator.clipboard.writeText(report);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="min-h-screen bg-[#060913] text-slate-200 selection:bg-cyan-500/30">
      {/* Top Navigation & Live Telemetry Bar */}
      <header className="sticky top-0 z-30 border-b border-slate-800/80 bg-[#060913]/90 backdrop-blur-md">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-6 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-cyan-500/30 bg-cyan-500/10 shadow-[0_0_20px_rgba(6,182,212,0.2)]">
              <span className="font-mono text-lg font-bold text-cyan-400">OS</span>
            </div>
            <div>
              <div className="flex items-center gap-2.5">
                <h1 className="text-lg font-bold tracking-tight text-white">OpsSentinel AI</h1>
                <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-0.5 text-[11px] font-medium text-emerald-300">
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse" />
                  Agent Online
                </span>
              </div>
              <p className="text-xs text-slate-400">
                Autonomous Linux/Cloud SRE Agent • LangGraph + Qdrant Vector RAG + Groq
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs font-mono">
            {latencyMs !== null && (
              <span className="rounded-lg border border-slate-800 bg-slate-900/90 px-3 py-1.5 text-cyan-300">
                MTTD: {latencyMs}ms
              </span>
            )}
            <span className="rounded-lg border border-slate-800 bg-slate-900/90 px-3 py-1.5 text-slate-300">
              {incident ? `Thread: ${incident.thread_id.slice(0, 12)}...` : "Checkpoint: Ready"}
            </span>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl space-y-6 px-6 py-8">
        {/* Visual LangGraph Execution Pipeline DAG */}
        <section className="rounded-2xl border border-slate-800/90 bg-slate-900/50 p-5 shadow-xl">
          <div className="mb-4 flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              LangGraph Cyclic State Machine
            </span>
            <span className="font-mono text-xs text-slate-400">
              {loading
                ? "Executing graph nodes..."
                : incident?.status === "awaiting_approval"
                ? "INTERRUPT: Awaiting Human Sign-Off"
                : incident?.status === "resolved"
                ? "STATE: END (Verified)"
                : "IDLE: Select or inject an alert"}
            </span>
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            {GRAPH_NODES.map((node, idx) => {
              const status = getNodeStatus(idx);
              const styles = {
                idle: "border-slate-800 bg-slate-950/60 text-slate-500",
                running:
                  "border-cyan-500/60 bg-cyan-950/30 text-cyan-200 shadow-[0_0_15px_rgba(6,182,212,0.2)] animate-pulse-glow",
                paused:
                  "border-amber-500/70 bg-amber-950/30 text-amber-200 shadow-[0_0_18px_rgba(245,158,11,0.25)]",
                done: "border-emerald-500/40 bg-emerald-950/20 text-emerald-200",
              }[status];

              const dotColor = {
                idle: "bg-slate-700",
                running: "bg-cyan-400 animate-ping",
                paused: "bg-amber-400 animate-pulse",
                done: "bg-emerald-400",
              }[status];

              return (
                <div
                  key={node.id}
                  className={`relative rounded-xl border p-3.5 transition-all duration-300 ${styles}`}
                >
                  <div className="mb-1 flex items-center justify-between">
                    <span className="font-mono text-[10px] uppercase opacity-75">
                      Node 0{idx + 1}
                    </span>
                    <span className={`h-2 w-2 rounded-full ${dotColor}`} />
                  </div>
                  <div className="text-sm font-semibold">{node.label}</div>
                  <div className="mt-0.5 text-[11px] opacity-75">{node.sub}</div>
                </div>
              );
            })}
          </div>
        </section>

        {/* Alert Simulator & Custom Incident Injector */}
        <section className="rounded-2xl border border-slate-800/90 bg-slate-900/50 p-6 shadow-xl">
          <div className="mb-5 flex flex-wrap items-center justify-between gap-4">
            <div>
              <h2 className="text-base font-semibold text-white">
                1. Incident Telemetry Source
              </h2>
              <p className="text-xs text-slate-400">
                Simulate a Prometheus/CloudWatch webhook or inject your own custom production error log.
              </p>
            </div>

            <div className="inline-flex rounded-xl border border-slate-800 bg-slate-950 p-1 text-xs font-medium">
              <button
                onClick={() => setMode("presets")}
                className={`rounded-lg px-3.5 py-1.5 transition ${
                  mode === "presets"
                    ? "bg-cyan-500/20 text-cyan-300 border border-cyan-500/30"
                    : "text-slate-400 hover:text-slate-200"
                }`}
              >
                Preset Alerts (4)
              </button>
              <button
                onClick={() => setMode("custom")}
                className={`rounded-lg px-3.5 py-1.5 transition ${
                  mode === "custom"
                    ? "bg-cyan-500/20 text-cyan-300 border border-cyan-500/30"
                    : "text-slate-400 hover:text-slate-200"
                }`}
              >
                + Custom Incident Log
              </button>
            </div>
          </div>

          {mode === "presets" ? (
            <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
              {PRESET_ALERTS.map((alert) => {
                const isSelected = selectedPreset === alert.id;
                const isCritical = alert.severity === "CRITICAL";
                return (
                  <button
                    key={alert.id}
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
                    className={`group flex flex-col justify-between rounded-xl border p-4 text-left transition-all duration-200 disabled:opacity-50 ${
                      isSelected
                        ? "border-cyan-500 bg-cyan-950/25 shadow-[0_0_20px_rgba(6,182,212,0.15)]"
                        : "border-slate-800 bg-slate-950/70 hover:border-slate-700 hover:bg-slate-900"
                    }`}
                  >
                    <div>
                      <div className="mb-2.5 flex items-center justify-between gap-2">
                        <span
                          className={`rounded-md px-2 py-0.5 font-mono text-[10px] font-bold ${
                            isCritical
                              ? "border border-rose-500/30 bg-rose-500/15 text-rose-300"
                              : "border border-amber-500/30 bg-amber-500/15 text-amber-300"
                          }`}
                        >
                          {alert.severity}
                        </span>
                        <span className="truncate font-mono text-[11px] text-slate-400">
                          {alert.host}
                        </span>
                      </div>
                      <div className="text-sm font-semibold text-white group-hover:text-cyan-300 transition-colors">
                        {alert.title}
                      </div>
                    </div>
                    <div className="mt-3 border-t border-slate-800/80 pt-2.5 font-mono text-[11px] text-slate-400">
                      {alert.metric}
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
                  alert_name: customTitle.replace(/\s+/g, ""),
                  host: customHost,
                  severity: customSeverity,
                  logs: customLogs,
                });
              }}
              className="space-y-4 rounded-xl border border-slate-800 bg-slate-950/70 p-4"
            >
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-400">
                    Target Host / Node
                  </label>
                  <input
                    type="text"
                    required
                    value={customHost}
                    onChange={(e) => setCustomHost(e.target.value)}
                    className="w-full rounded-lg border border-slate-800 bg-slate-900 px-3 py-2 font-mono text-xs text-white focus:border-cyan-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-400">
                    Alert Title
                  </label>
                  <input
                    type="text"
                    required
                    value={customTitle}
                    onChange={(e) => setCustomTitle(e.target.value)}
                    className="w-full rounded-lg border border-slate-800 bg-slate-900 px-3 py-2 text-xs text-white focus:border-cyan-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-400">
                    Severity
                  </label>
                  <select
                    value={customSeverity}
                    onChange={(e) => setCustomSeverity(e.target.value)}
                    className="w-full rounded-lg border border-slate-800 bg-slate-900 px-3 py-2 font-mono text-xs text-white focus:border-cyan-500 focus:outline-none"
                  >
                    <option value="CRITICAL">CRITICAL</option>
                    <option value="WARNING">WARNING</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-400">
                  Raw Stack Trace / Syslog / CloudWatch Snippet
                </label>
                <textarea
                  rows={2}
                  required
                  value={customLogs}
                  onChange={(e) => setCustomLogs(e.target.value)}
                  className="w-full rounded-lg border border-slate-800 bg-slate-900 px-3 py-2 font-mono text-xs text-slate-200 focus:border-cyan-500 focus:outline-none"
                />
              </div>
              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={loading}
                  className="rounded-lg bg-cyan-500 px-4 py-2 text-xs font-semibold text-slate-950 transition hover:bg-cyan-400 disabled:opacity-50"
                >
                  {loading ? "Running LangGraph Agent..." : "Dispatch Custom Alert →"}
                </button>
              </div>
            </form>
          )}
        </section>

        {/* Error Banner */}
        {error && (
          <div className="rounded-xl border border-rose-500/40 bg-rose-950/30 p-4 font-mono text-xs text-rose-200">
            {error}
          </div>
        )}

        {/* Loading Skeleton */}
        {loading && (
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            <div className="h-72 animate-pulse rounded-2xl border border-slate-800 bg-slate-900/40 lg:col-span-5" />
            <div className="h-72 animate-pulse rounded-2xl border border-slate-800 bg-slate-900/40 lg:col-span-7" />
          </div>
        )}

        {/* Interactive Incident Workspace */}
        {incident && !loading && (
          <section className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            {/* Left Column: Execution Trace & Qdrant RAG Match */}
            <div className="space-y-6 lg:col-span-5">
              <div className="rounded-2xl border border-slate-800/90 bg-slate-900/50 p-5 shadow-xl">
                <div className="mb-3 flex items-center justify-between">
                  <span className="text-xs font-semibold uppercase tracking-wider text-cyan-400">
                    Qdrant Vector Runbook Match
                  </span>
                  <span className="rounded-md border border-cyan-500/30 bg-cyan-500/10 px-2 py-0.5 font-mono text-[11px] text-cyan-300">
                    Top-1 SOP Hit
                  </span>
                </div>
                <div className="rounded-xl border border-slate-800 bg-slate-950/80 p-3.5 text-sm font-medium text-white">
                  {incident.matched_runbook}
                </div>
              </div>

              <div className="rounded-2xl border border-slate-800/90 bg-slate-900/50 p-5 shadow-xl">
                <h3 className="mb-4 text-xs font-semibold uppercase tracking-wider text-slate-400">
                  Step-by-Step LangGraph Trace
                </h3>
                <ol className="space-y-3">
                  {incident.trace.map((step, i) => (
                    <li
                      key={i}
                      className="flex items-start gap-3 rounded-xl border border-slate-800/80 bg-slate-950/60 p-3 text-xs leading-relaxed text-slate-300"
                    >
                      <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-cyan-500/15 font-mono text-[10px] font-bold text-cyan-300">
                        {i + 1}
                      </span>
                      <span>{step}</span>
                    </li>
                  ))}
                </ol>
              </div>
            </div>

            {/* Right Column: Tabbed RCA, Terminal Telemetry & HITL Gate */}
            <div className="space-y-6 lg:col-span-7">
              <div className="rounded-2xl border border-slate-800/90 bg-slate-900/50 p-6 shadow-xl">
                {/* Tabs & Export */}
                <div className="mb-5 flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-4">
                  <div className="flex gap-2">
                    {[
                      { id: "rca", label: "AI Diagnosis & HITL" },
                      { id: "logs", label: "RHEL Shell Telemetry" },
                      { id: "json", label: "State Payload" },
                    ].map((tab) => (
                      <button
                        key={tab.id}
                        onClick={() => setActiveTab(tab.id as "rca" | "logs" | "json")}
                        className={`rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                          activeTab === tab.id
                            ? "bg-slate-800 text-white"
                            : "text-slate-400 hover:text-slate-200"
                        }`}
                      >
                        {tab.label}
                      </button>
                    ))}
                  </div>

                  <button
                    onClick={copyPostmortem}
                    className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs font-medium text-slate-300 transition hover:border-cyan-500/50 hover:text-cyan-300"
                  >
                    {copied ? "✓ Copied Report" : "Copy Postmortem"}
                  </button>
                </div>

                {activeTab === "rca" && (
                  <div className="space-y-5">
                    {/* Risk Badge & Summary */}
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                        Groq Root-Cause Synthesis
                      </span>
                      <span
                        className={`rounded-md px-2.5 py-1 font-mono text-xs font-bold ${
                          incident.risk_level === "HIGH"
                            ? "border border-rose-500/40 bg-rose-500/15 text-rose-300"
                            : incident.risk_level === "MEDIUM"
                            ? "border border-amber-500/40 bg-amber-500/15 text-amber-300"
                            : "border border-emerald-500/40 bg-emerald-500/15 text-emerald-300"
                        }`}
                      >
                        BLAST RADIUS: {incident.risk_level}
                      </span>
                    </div>

                    <p className="rounded-xl border border-slate-800 bg-slate-950/70 p-4 text-sm leading-relaxed text-slate-200">
                      {incident.root_cause}
                    </p>

                    {/* Interactive Editable Remediation Command */}
                    <div>
                      <div className="mb-1.5 flex items-center justify-between">
                        <label className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                          Proposed Shell Remediation (Editable Before Sign-Off)
                        </label>
                        <span className="font-mono text-[11px] text-slate-500">
                          target: {incident.host}
                        </span>
                      </div>
                      <div className="flex items-center rounded-xl border border-slate-700/90 bg-[#04070f] px-3.5 py-2.5 font-mono text-xs text-emerald-300">
                        <span className="mr-2 select-none text-slate-500">$</span>
                        <input
                          type="text"
                          value={editableCmd}
                          disabled={incident.status === "resolved"}
                          onChange={(e) => setEditableCmd(e.target.value)}
                          className="w-full bg-transparent text-emerald-300 focus:outline-none disabled:opacity-80"
                        />
                      </div>
                    </div>

                    {/* HITL Action Buttons or Verification Result */}
                    {incident.status === "awaiting_approval" ? (
                      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-500/30 bg-amber-950/20 p-4">
                        <div className="text-xs text-amber-200">
                          <span className="font-semibold">Human-in-the-Loop Gate Active:</span>{" "}
                          Review the command above before authorizing execution.
                        </div>
                        <div className="flex items-center gap-2.5">
                          <button
                            disabled={approving}
                            onClick={() => handleApprove(false)}
                            className="rounded-lg border border-slate-700 bg-slate-900 px-3.5 py-2 text-xs font-medium text-slate-300 transition hover:border-rose-500/50 hover:text-rose-300 disabled:opacity-50"
                          >
                            Reject
                          </button>
                          <button
                            disabled={approving}
                            onClick={() => handleApprove(true)}
                            className="rounded-lg bg-emerald-500 px-4 py-2 text-xs font-bold text-slate-950 shadow-[0_0_20px_rgba(16,185,129,0.3)] transition hover:bg-emerald-400 disabled:opacity-50"
                          >
                            {approving ? "Executing..." : "Approve & Execute"}
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="rounded-xl border border-emerald-500/40 bg-emerald-950/25 p-4 font-mono text-xs text-emerald-300">
                        {incident.execution_result}
                      </div>
                    )}
                  </div>
                )}

                {activeTab === "logs" && (
                  <div className="space-y-3">
                    <div className="rounded-xl border border-slate-800 bg-[#04070f] p-4 font-mono text-xs">
                      <div className="mb-2 text-cyan-400">
                        $ {incident.diagnostic_command}
                      </div>
                      <pre className="whitespace-pre-wrap leading-relaxed text-slate-300">
                        {incident.diagnostic_output}
                      </pre>
                    </div>
                  </div>
                )}

                {activeTab === "json" && (
                  <pre className="max-h-80 overflow-auto rounded-xl border border-slate-800 bg-[#04070f] p-4 font-mono text-[11px] text-slate-300">
                    {JSON.stringify(incident, null, 2)}
                  </pre>
                )}
              </div>
            </div>
          </section>
        )}
      </main>
    </div>
  );
}