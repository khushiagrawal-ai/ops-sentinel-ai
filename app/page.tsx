"use client";

import { useState } from "react";

interface IncidentState {
  alert_name: string;
  severity: string;
  host: string;
  summary: string;
  matched_runbook?: {
    title: string;
    risk_level: string;
  };
  diagnostic_cmd: string;
  log_output: string;
  root_cause_analysis: string;
  proposed_command: string;
  risk_level: string;
  approval_status: string;
  execution_result: string;
  timeline: string[];
}

const SCENARIOS = [
  {
    label: "Nginx 502 Bad Gateway",
    alert_name: "Nginx502BadGateway",
    severity: "CRITICAL",
    host: "prod-rhel-ec2-01",
    summary: "Upstream connection refused on port 8000 (ml-inference)",
  },
  {
    label: "Root Disk 94% Full",
    alert_name: "NodeFilesystemAlmostOutOfSpace",
    severity: "WARNING",
    host: "prod-rhel-ec2-02",
    summary: "/var/log/journal and Docker overlay2 consuming 94% of root disk",
  },
  {
    label: "Runaway Python CPU Spike",
    alert_name: "HighHostCPUUsage",
    severity: "CRITICAL",
    host: "prod-rhel-ec2-01",
    summary: "Load average 11.42; worker.py consuming 98.7% CPU",
  },
  {
    label: "Docker OOMKilled (137)",
    alert_name: "ContainerKilledOOM",
    severity: "CRITICAL",
    host: "ml-inference-node-03",
    summary: "ml-api container exited with code 137 due to cgroup OOM",
  },
];

export default function OpsSentinelDashboard() {
  const [threadId, setThreadId] = useState<string | null>(null);
  const [state, setState] = useState<IncidentState | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const triggerAlert = async (scenario: (typeof SCENARIOS)[number]) => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/incident/trigger", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(scenario),
      });
      if (!res.ok) throw new Error(`API error: ${res.status}`);
      const data = await res.json();
      setThreadId(data.thread_id);
      setState(data.state);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to trigger alert");
    } finally {
      setLoading(false);
    }
  };

  const handleApproval = async (approved: boolean) => {
    if (!threadId) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/incident/approve", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ thread_id: threadId, approved }),
      });
      if (!res.ok) throw new Error(`API error: ${res.status}`);
      const data = await res.json();
      setState(data.state);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Approval failed");
    } finally {
      setLoading(false);
    }
  };

  return (
    <main className="min-h-screen bg-slate-950 text-slate-100 p-6 md:p-10 font-sans">
      <div className="max-w-6xl mx-auto space-y-8">
        {/* Header */}
        <header className="flex flex-col md:flex-row md:items-center md:justify-between border-b border-slate-800 pb-6 gap-4">
          <div>
            <div className="flex items-center gap-3">
              <span className="h-3 w-3 rounded-full bg-emerald-400 animate-pulse" />
              <h1 className="text-2xl md:text-3xl font-bold tracking-tight">
                OpsSentinel AI
              </h1>
              <span className="text-xs font-mono bg-indigo-500/20 text-indigo-300 border border-indigo-500/30 px-2.5 py-0.5 rounded-full">
                LangGraph + Qdrant + Groq
              </span>
            </div>
            <p className="text-slate-400 text-sm mt-1">
              Autonomous Linux/Cloud Incident-Response Agent with Human-in-the-Loop Remediation
            </p>
          </div>
          {threadId && (
            <div className="text-xs font-mono bg-slate-900 border border-slate-800 px-3 py-2 rounded-lg text-slate-400">
              Thread ID: <span className="text-slate-200">{threadId.slice(0, 13)}...</span>
            </div>
          )}
        </header>

        {/* Alert Simulator Bar */}
        <section className="bg-slate-900/70 border border-slate-800 rounded-xl p-5">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-400 mb-3">
            1. Simulate Prometheus / CloudWatch Alert
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {SCENARIOS.map((s) => (
              <button
                key={s.alert_name}
                onClick={() => triggerAlert(s)}
                disabled={loading}
                className="text-left p-3.5 rounded-lg bg-slate-950 hover:bg-slate-800/80 border border-slate-800 hover:border-indigo-500/50 transition disabled:opacity-50"
              >
                <div className="flex items-center justify-between mb-1">
                  <span
                    className={`text-[10px] font-bold px-2 py-0.5 rounded ${
                      s.severity === "CRITICAL"
                        ? "bg-rose-500/20 text-rose-300"
                        : "bg-amber-500/20 text-amber-300"
                    }`}
                  >
                    {s.severity}
                  </span>
                  <span className="text-[11px] font-mono text-slate-500">{s.host}</span>
                </div>
                <div className="font-medium text-sm text-slate-100">{s.label}</div>
              </button>
            ))}
          </div>
        </section>

        {error && (
          <div className="p-4 rounded-lg bg-rose-950/50 border border-rose-800 text-rose-200 text-sm">
            {error}
          </div>
        )}

        {/* Active Incident Workspace */}
        {state ? (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            {/* Left: LangGraph Execution Timeline */}
            <div className="bg-slate-900/70 border border-slate-800 rounded-xl p-5 space-y-4">
              <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                2. LangGraph Agent Trace
              </h2>
              <ol className="space-y-3 border-l-2 border-indigo-500/40 ml-2 pl-4">
                {state.timeline.map((step, i) => (
                  <li key={i} className="text-sm text-slate-300 relative">
                    <span className="absolute -left-[21px] top-1.5 h-2.5 w-2.5 rounded-full bg-indigo-400" />
                    {step}
                  </li>
                ))}
              </ol>
              {state.matched_runbook && (
                <div className="pt-3 border-t border-slate-800">
                  <div className="text-xs text-slate-400">Matched Qdrant Runbook</div>
                  <div className="text-sm font-medium text-indigo-300 mt-0.5">
                    {state.matched_runbook.title}
                  </div>
                </div>
              )}
            </div>

            {/* Middle: Diagnostic Logs */}
            <div className="bg-slate-900/70 border border-slate-800 rounded-xl p-5 space-y-3">
              <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                3. Read-Only RHEL Diagnostics
              </h2>
              <div className="text-xs font-mono bg-slate-950 text-emerald-400 p-2.5 rounded border border-slate-800">
                $ {state.diagnostic_cmd}
              </div>
              <pre className="text-xs font-mono bg-slate-950 text-slate-300 p-3 rounded border border-slate-800 overflow-x-auto whitespace-pre-wrap leading-relaxed">
                {state.log_output}
              </pre>
            </div>

            {/* Right: Root Cause & Human-in-the-Loop Gate */}
            <div className="bg-slate-900/70 border border-slate-800 rounded-xl p-5 flex flex-col justify-between space-y-4">
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                    4. AI Diagnosis & Approval Gate
                  </h2>
                  <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-slate-800 text-slate-300">
                    Risk: {state.risk_level}
                  </span>
                </div>
                <p className="text-sm text-slate-200 leading-relaxed bg-slate-950/70 p-3 rounded-lg border border-slate-800">
                  {state.root_cause_analysis}
                </p>
                <div>
                  <div className="text-xs text-slate-400 mb-1">Proposed Remediation Command</div>
                  <div className="text-xs font-mono bg-slate-950 text-amber-300 p-2.5 rounded border border-amber-500/30">
                    {state.proposed_command}
                  </div>
                </div>
              </div>

              {state.approval_status === "PENDING_APPROVAL" ? (
                <div className="flex gap-3 pt-2">
                  <button
                    onClick={() => handleApproval(true)}
                    disabled={loading}
                    className="flex-1 bg-emerald-600 hover:bg-emerald-500 text-white font-medium text-sm py-2.5 rounded-lg transition disabled:opacity-50"
                  >
                    Approve & Execute
                  </button>
                  <button
                    onClick={() => handleApproval(false)}
                    disabled={loading}
                    className="flex-1 bg-slate-800 hover:bg-rose-900/60 text-slate-200 font-medium text-sm py-2.5 rounded-lg border border-slate-700 transition disabled:opacity-50"
                  >
                    Reject
                  </button>
                </div>
              ) : (
                <div
                  className={`text-xs font-mono p-3 rounded-lg border ${
                    state.approval_status === "APPROVED"
                      ? "bg-emerald-950/50 border-emerald-700 text-emerald-200"
                      : "bg-rose-950/50 border-rose-700 text-rose-200"
                  }`}
                >
                  {state.execution_result}
                </div>
              )}
            </div>
          </div>
        ) : (
          <div className="text-center py-16 border border-dashed border-slate-800 rounded-xl text-slate-500 text-sm">
            Click any alert scenario above to trigger the LangGraph incident-response workflow.
          </div>
        )}
      </div>
    </main>
  );
}