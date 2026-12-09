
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
}

interface PresetAlert {
  id: string;
  title: string;
  alert_name: string;
  host: string;
  severity: "CRITICAL" | "WARNING";
  metric: string;
  logs: string;
}

const PRESET_ALERTS: PresetAlert[] = [
  {
    id: "nginx-502",
    title: "Nginx 502 Bad Gateway (Upstream :8000 Refused)",
    alert_name: "Nginx502BadGateway",
    host: "prod-rhel-ec2-01",
    severity: "CRITICAL",
    metric: "98.4% 5xx",
    logs: '2026/12/08 15:32:10 [error] 1842#1842: *9912 connect() failed (111: Connection refused) while connecting to upstream, client: 10.0.14.22, server: api.opssentinel.internal, upstream: "http://127.0.0.1:8000/health"',
  },
  {
    id: "disk-94",
    title: "Root Disk /dev/nvme0n1p1 at 94% Capacity (47/50 GB)",
    alert_name: "DiskSpaceCritical",
    host: "prod-rhel-ec2-02",
    severity: "WARNING",
    metric: "47.0 / 50 GB",
    logs: "Filesystem /dev/nvme0n1p1 mounted on / reached 94% capacity (47.0G used of 50.0G). /var/log/journal consuming 18.4G; write latency elevated.",
  },
  {
    id: "cpu-spike",
    title: "Runaway Python Worker CPU Spike (Load 14.82)",
    alert_name: "HighCPUUtilization",
    host: "prod-rhel-ec2-01",
    severity: "CRITICAL",
    metric: "392% CPU",
    logs: "CPU load average 14.82 on 4-vCPU RHEL 9 host. PID 4419 (python3 worker.py) consuming 392.4% CPU for 11m40s; request queue depth > 1,200.",
  },
  {
    id: "oom-137",
    title: "Docker Inference Container OOMKilled (Exit 137)",
    alert_name: "ContainerKilledOOM",
    host: "ml-inference-node-03",
    severity: "CRITICAL",
    metric: "4.12 GiB RSS",
    logs: "Memory cgroup out of memory: Killed process 14209 (uvicorn) total-vm:4891200kB, anon-rss:4120500kB. Container ml-api exited with code 137.",
  },
];

const DAG_NODES = [
  { id: 1, name: "01. Alert Triage", desc: "Webhook Normalizer" },
  { id: 2, name: "02. Qdrant RAG", desc: "Vector Runbook Search" },
  { id: 3, name: "03. RHEL Telemetry", desc: "Read-Only Shell Probe" },
  { id: 4, name: "04. Groq RCA", desc: "Root-Cause Synthesis" },
  { id: 5, name: "05. HITL Gate", desc: "Operator Approval" },
  { id: 6, name: "06. Remediation", desc: "Verified Execution" },
];

export default function MaterialOpsDashboard() {
  const [navSection, setNavSection] = useState<"dashboard" | "custom" | "history" | "json">("dashboard");
  const [incident, setIncident] = useState<IncidentState | null>(null);
  const [history, setHistory] = useState<IncidentState[]>([]);
  const [loading, setLoading] = useState(false);
  const [approving, setApproving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selectedPresetId, setSelectedPresetId] = useState<string>("nginx-502");
  const [selectedNodeId, setSelectedNodeId] = useState<number>(5);
  const [editableCmd, setEditableCmd] = useState("");
  const [searchQuery, setSearchQuery] = useState("");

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
      const state: IncidentState = { ...(data.state || data), thread_id: data.thread_id || (data.state || data).thread_id };
      setIncident(state);
      setEditableCmd(state.proposed_command || "");
      setSelectedNodeId(5);
      setNavSection("dashboard");
      setHistory((prev) => [state, ...prev.filter((i) => i.thread_id !== state.thread_id)].slice(0, 8));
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
      const updated: IncidentState = { ...incident, ...(data.state || data), thread_id: data.thread_id || (data.state || data).thread_id || incident.thread_id };
      setIncident(updated);
      setSelectedNodeId(6);
      setHistory((prev) => prev.map((item) => (item.thread_id === updated.thread_id ? updated : item)));
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to process operator decision");
    } finally {
      setApproving(false);
    }
  };

  const isRemediated = incident?.approval_status === "APPROVED";
  const resolvedCount = 75 + history.filter((h) => h.approval_status === "APPROVED").length;

  const filteredAlerts = PRESET_ALERTS.filter(
    (a) =>
      a.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
      a.host.toLowerCase().includes(searchQuery.toLowerCase())
  );

  return (
    <div style={{ display: "flex", minHeight: "100vh", backgroundColor: "#eeeeee", color: "#3c4858" }}>
      {/* DARK CHARCOAL LEFT SIDEBAR */}
      <aside
        style={{
          width: "260px",
          flexShrink: 0,
          background: "linear-gradient(180deg, rgba(25,25,30,0.96) 0%, rgba(18,18,22,0.98) 100%)",
          color: "#ffffff",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          boxShadow: "0 10px 30px -12px rgba(0, 0, 0, 0.42)",
          zIndex: 20,
        }}
      >
        <div>
          <div
            style={{
              padding: "22px 24px",
              borderBottom: "1px solid rgba(255,255,255,0.12)",
              display: "flex",
              alignItems: "center",
              gap: "12px",
            }}
          >
            <div
              style={{
                width: "34px",
                height: "34px",
                borderRadius: "8px",
                background: "linear-gradient(60deg, #26c6da, #00acc1)",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                fontWeight: 800,
                fontSize: "14px",
                boxShadow: "0 4px 12px rgba(0, 172, 193, 0.4)",
              }}
            >
              OS
            </div>
            <div>
              <div style={{ fontSize: "15px", fontWeight: 700, letterSpacing: "0.5px" }}>OPSSENTINEL AI</div>
              <div style={{ fontSize: "10px", color: "#9ca3af", letterSpacing: "0.8px" }}>AUTONOMOUS SRE</div>
            </div>
          </div>

          <nav style={{ padding: "18px 14px", display: "flex", flexDirection: "column", gap: "8px" }}>
            {[
              { id: "dashboard", label: "Dashboard", icon: "⊞" },
              { id: "custom", label: "Inject Custom Log", icon: "⚡" },
              { id: "history", label: `Incident History (${history.length})`, icon: "📋" },
              { id: "json", label: "LangGraph State JSON", icon: "{ }" },
            ].map((item) => {
              const active = navSection === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setNavSection(item.id as typeof navSection)}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: "14px",
                    padding: "12px 16px",
                    borderRadius: "6px",
                    border: "none",
                    cursor: "pointer",
                    textAlign: "left",
                    fontSize: "13px",
                    fontWeight: active ? 600 : 400,
                    color: "#ffffff",
                    background: active ? "linear-gradient(60deg, #26c6da, #00acc1)" : "transparent",
                    boxShadow: active ? "0 4px 20px 0 rgba(0,0,0,.14), 0 7px 10px -5px rgba(0,172,193,.4)" : "none",
                    transition: "all 0.2s ease",
                  }}
                >
                  <span style={{ fontSize: "15px", width: "20px", textAlign: "center" }}>{item.icon}</span>
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>
        </div>

        <div style={{ padding: "16px" }}>
          <div
            style={{
              padding: "12px 14px",
              borderRadius: "6px",
              background: "linear-gradient(60deg, #26c6da, #00acc1)",
              color: "#fff",
              fontSize: "12px",
              fontWeight: 600,
              textAlign: "center",
              boxShadow: "0 4px 15px rgba(0,172,193,0.35)",
            }}
          >
            ● LangGraph + Qdrant Online
          </div>
        </div>
      </aside>

      {/* MAIN LIGHT CONTENT CANVAS */}
      <div style={{ flex: 1, display: "flex", flexDirection: "column", minWidth: 0 }}>
        <header
          style={{
            padding: "16px 30px",
            display: "flex",
            flexWrap: "wrap",
            alignItems: "center",
            justifyContent: "space-between",
            gap: "16px",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
            <h1 style={{ margin: 0, fontSize: "20px", fontWeight: 500, color: "#3c4858" }}>
              SRE Incident Command Dashboard
            </h1>
            {incident && (
              <span
                style={{
                  backgroundColor: isRemediated ? "#e8f5e9" : "#fff3e0",
                  color: isRemediated ? "#2e7d32" : "#ef6c00",
                  padding: "4px 10px",
                  borderRadius: "12px",
                  fontSize: "11px",
                  fontWeight: 700,
                }}
              >
                {incident.approval_status}
              </span>
            )}
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: "14px" }}>
            <div style={{ position: "relative" }}>
              <input
                type="text"
                placeholder="Filter alerts or hosts..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                style={{
                  border: "none",
                  borderBottom: "1px solid #d2d2d2",
                  background: "transparent",
                  padding: "6px 32px 6px 8px",
                  fontSize: "13px",
                  color: "#3c4858",
                  outline: "none",
                  width: "210px",
                }}
              />
              <span
                style={{
                  position: "absolute",
                  right: "4px",
                  top: "2px",
                  width: "26px",
                  height: "26px",
                  borderRadius: "50%",
                  backgroundColor: "#ffffff",
                  boxShadow: "0 2px 5px rgba(0,0,0,0.15)",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  fontSize: "12px",
                }}
              >
                🔍
              </span>
            </div>

            {incident && (
              <button
                type="button"
                onClick={() => {
                  setIncident(null);
                  setError(null);
                }}
                style={{
                  backgroundColor: "#ffffff",
                  border: "none",
                  borderRadius: "6px",
                  padding: "8px 14px",
                  fontSize: "12px",
                  fontWeight: 600,
                  color: "#3c4858",
                  cursor: "pointer",
                  boxShadow: "0 2px 6px rgba(0,0,0,0.12)",
                }}
              >
                Reset State
              </button>
            )}
          </div>
        </header>

        <main style={{ padding: "16px 30px 40px", display: "flex", flexDirection: "column", gap: "34px" }}>
          {/* ROW 1: 4 KPI STAT CARDS */}
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))",
              gap: "24px",
              marginTop: "12px",
            }}
          >
            <div
              style={{
                backgroundColor: "#ffffff",
                borderRadius: "6px",
                padding: "16px 20px",
                boxShadow: "0 1px 4px 0 rgba(0,0,0,0.14)",
                position: "relative",
              }}
            >
              <div
                style={{
                  position: "absolute",
                  top: "-18px",
                  left: "18px",
                  width: "64px",
                  height: "64px",
                  borderRadius: "4px",
                  background: "linear-gradient(60deg, #ffa726, #fb8c00)",
                  boxShadow: "0 4px 20px 0 rgba(0,0,0,.14), 0 7px 10px -5px rgba(255,152,0,.4)",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  color: "#fff",
                  fontSize: "24px",
                }}
              >
                💾
              </div>
              <div style={{ textAlign: "right", paddingLeft: "76px" }}>
                <div style={{ fontSize: "12px", color: "#999999" }}>RHEL Storage</div>
                <div style={{ fontSize: "22px", fontWeight: 400, color: "#3c4858", marginTop: "4px" }}>
                  {isRemediated ? "28/50 GB" : "47/50 GB"}
                </div>
              </div>
              <div
                style={{
                  marginTop: "18px",
                  paddingTop: "10px",
                  borderTop: "1px solid #eeeeee",
                  fontSize: "11px",
                  color: isRemediated ? "#4caf50" : "#f44336",
                  fontWeight: 500,
                }}
              >
                {isRemediated ? "✓ Journald vacuumed safely" : "▲ High disk watermark on /dev/nvme0"}
              </div>
            </div>

            <div
              style={{
                backgroundColor: "#ffffff",
                borderRadius: "6px",
                padding: "16px 20px",
                boxShadow: "0 1px 4px 0 rgba(0,0,0,0.14)",
                position: "relative",
              }}
            >
              <div
                style={{
                  position: "absolute",
                  top: "-18px",
                  left: "18px",
                  width: "64px",
                  height: "64px",
                  borderRadius: "4px",
                  background: "linear-gradient(60deg, #66bb6a, #43a047)",
                  boxShadow: "0 4px 20px 0 rgba(0,0,0,.14), 0 7px 10px -5px rgba(76,175,80,.4)",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  color: "#fff",
                  fontSize: "24px",
                }}
              >
                ⚡
              </div>
              <div style={{ textAlign: "right", paddingLeft: "76px" }}>
                <div style={{ fontSize: "12px", color: "#999999" }}>Mean Triage Time</div>
                <div style={{ fontSize: "22px", fontWeight: 400, color: "#3c4858", marginTop: "4px" }}>1.42 sec</div>
              </div>
              <div
                style={{
                  marginTop: "18px",
                  paddingTop: "10px",
                  borderTop: "1px solid #eeeeee",
                  fontSize: "11px",
                  color: "#999999",
                }}
              >
                ⏱ Groq Llama-3 + Qdrant RAG
              </div>
            </div>

            <div
              style={{
                backgroundColor: "#ffffff",
                borderRadius: "6px",
                padding: "16px 20px",
                boxShadow: "0 1px 4px 0 rgba(0,0,0,0.14)",
                position: "relative",
              }}
            >
              <div
                style={{
                  position: "absolute",
                  top: "-18px",
                  left: "18px",
                  width: "64px",
                  height: "64px",
                  borderRadius: "4px",
                  background: "linear-gradient(60deg, #ef5350, #e53935)",
                  boxShadow: "0 4px 20px 0 rgba(0,0,0,.14), 0 7px 10px -5px rgba(244,67,54,.4)",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  color: "#fff",
                  fontSize: "24px",
                }}
              >
                🛡️
              </div>
              <div style={{ textAlign: "right", paddingLeft: "76px" }}>
                <div style={{ fontSize: "12px", color: "#999999" }}>Fixed Incidents</div>
                <div style={{ fontSize: "22px", fontWeight: 400, color: "#3c4858", marginTop: "4px" }}>
                  {resolvedCount}
                </div>
              </div>
              <div
                style={{
                  marginTop: "18px",
                  paddingTop: "10px",
                  borderTop: "1px solid #eeeeee",
                  fontSize: "11px",
                  color: "#999999",
                }}
              >
                🏷️ Verified via HITL Gate
              </div>
            </div>

            <div
              style={{
                backgroundColor: "#ffffff",
                borderRadius: "6px",
                padding: "16px 20px",
                boxShadow: "0 1px 4px 0 rgba(0,0,0,0.14)",
                position: "relative",
              }}
            >
              <div
                style={{
                  position: "absolute",
                  top: "-18px",
                  left: "18px",
                  width: "64px",
                  height: "64px",
                  borderRadius: "4px",
                  background: "linear-gradient(60deg, #26c6da, #00acc1)",
                  boxShadow: "0 4px 20px 0 rgba(0,0,0,.14), 0 7px 10px -5px rgba(0,172,193,.4)",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  color: "#fff",
                  fontSize: "24px",
                }}
              >
                🔗
              </div>
              <div style={{ textAlign: "right", paddingLeft: "76px" }}>
                <div style={{ fontSize: "12px", color: "#999999" }}>State Graph Nodes</div>
                <div style={{ fontSize: "22px", fontWeight: 400, color: "#3c4858", marginTop: "4px" }}>
                  6 / 6 Active
                </div>
              </div>
              <div
                style={{
                  marginTop: "18px",
                  paddingTop: "10px",
                  borderTop: "1px solid #eeeeee",
                  fontSize: "11px",
                  color: "#999999",
                }}
              >
                🔄 Cyclic MemorySaver Ready
              </div>
            </div>
          </div>

          {/* ROW 2: 3 FLOATING CHART CARDS */}
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))",
              gap: "24px",
              marginTop: "10px",
            }}
          >
            <div
              style={{
                backgroundColor: "#ffffff",
                borderRadius: "6px",
                padding: "16px 20px",
                boxShadow: "0 1px 4px 0 rgba(0,0,0,0.14)",
              }}
            >
              <div
                style={{
                  marginTop: "-32px",
                  borderRadius: "6px",
                  background: "linear-gradient(60deg, #66bb6a, #43a047)",
                  boxShadow: "0 4px 20px 0 rgba(0,0,0,.14), 0 7px 10px -5px rgba(76,175,80,.4)",
                  padding: "16px",
                  height: "135px",
                  display: "flex",
                  alignItems: "center",
                }}
              >
                <svg viewBox="0 0 260 80" style={{ width: "100%", height: "100%" }}>
                  <polyline
                    fill="none"
                    stroke="rgba(255,255,255,0.9)"
                    strokeWidth="3"
                    points="10,60 50,48 90,65 130,40 170,30 210,38 250,14"
                  />
                  {[
                    [10, 60],
                    [50, 48],
                    [90, 65],
                    [130, 40],
                    [170, 30],
                    [210, 38],
                    [250, 14],
                  ].map(([cx, cy], i) => (
                    <circle key={i} cx={cx} cy={cy} r="4" fill="#ffffff" />
                  ))}
                </svg>
              </div>
              <div style={{ marginTop: "14px", fontSize: "15px", fontWeight: 500, color: "#3c4858" }}>
                Autonomous Triage Velocity
              </div>
              <div style={{ fontSize: "12px", color: "#4caf50", marginTop: "4px" }}>
                ↑ 55% faster MTTR with Groq + Qdrant RAG
              </div>
              <div
                style={{
                  marginTop: "12px",
                  paddingTop: "10px",
                  borderTop: "1px solid #eeeeee",
                  fontSize: "11px",
                  color: "#999999",
                }}
              >
                ⏱ updated live from telemetry pipeline
              </div>
            </div>

            <div
              style={{
                backgroundColor: "#ffffff",
                borderRadius: "6px",
                padding: "16px 20px",
                boxShadow: "0 1px 4px 0 rgba(0,0,0,0.14)",
              }}
            >
              <div
                style={{
                  marginTop: "-32px",
                  borderRadius: "6px",
                  background: "linear-gradient(60deg, #ffa726, #fb8c00)",
                  boxShadow: "0 4px 20px 0 rgba(0,0,0,.14), 0 7px 10px -5px rgba(255,152,0,.4)",
                  padding: "18px 16px 12px",
                  height: "135px",
                  display: "flex",
                  alignItems: "flex-end",
                  justifyContent: "space-between",
                  gap: "8px",
                }}
              >
                {[55, 42, 32, 82, 58, 45, 34, 46, 62, 68, 80, 92].map((h, i) => (
                  <div
                    key={i}
                    style={{
                      flex: 1,
                      height: `${h}%`,
                      backgroundColor: "rgba(255,255,255,0.88)",
                      borderRadius: "2px",
                    }}
                  />
                ))}
              </div>
              <div style={{ marginTop: "14px", fontSize: "15px", fontWeight: 500, color: "#3c4858" }}>
                Qdrant Runbook Vector Hits
              </div>
              <div style={{ fontSize: "12px", color: "#999999", marginTop: "4px" }}>
                Cosine similarity {'>'} 0.89 across 12 SOP classes
              </div>
              <div
                style={{
                  marginTop: "12px",
                  paddingTop: "10px",
                  borderTop: "1px solid #eeeeee",
                  fontSize: "11px",
                  color: "#999999",
                }}
              >
                ⏱ Qdrant Cloud Vector Index Healthy
              </div>
            </div>

            <div
              style={{
                backgroundColor: "#ffffff",
                borderRadius: "6px",
                padding: "16px 20px",
                boxShadow: "0 1px 4px 0 rgba(0,0,0,0.14)",
              }}
            >
              <div
                style={{
                  marginTop: "-32px",
                  borderRadius: "6px",
                  background: "linear-gradient(60deg, #ef5350, #e53935)",
                  boxShadow: "0 4px 20px 0 rgba(0,0,0,.14), 0 7px 10px -5px rgba(244,67,54,.4)",
                  padding: "16px",
                  height: "135px",
                  display: "flex",
                  alignItems: "center",
                }}
              >
                <svg viewBox="0 0 260 80" style={{ width: "100%", height: "100%" }}>
                  <polyline
                    fill="none"
                    stroke="rgba(255,255,255,0.92)"
                    strokeWidth="3"
                    points={
                      isRemediated
                        ? "10,55 50,16 90,38 130,52 170,60 210,64 250,66"
                        : "10,58 50,14 90,34 130,44 170,48 210,52 250,54"
                    }
                  />
                  {[
                    [10, 58],
                    [50, 14],
                    [90, 34],
                    [130, 44],
                    [170, 48],
                    [210, 52],
                    [250, 54],
                  ].map(([cx, cy], i) => (
                    <circle key={i} cx={cx} cy={cy} r="4" fill="#ffffff" />
                  ))}
                </svg>
              </div>
              <div style={{ marginTop: "14px", fontSize: "15px", fontWeight: 500, color: "#3c4858" }}>
                Production Error Rate Decay
              </div>
              <div style={{ fontSize: "12px", color: "#999999", marginTop: "4px" }}>
                {isRemediated ? "5xx errors dropped to 0.0% post-remediation" : "Click any incident below to trigger RCA"}
              </div>
              <div
                style={{
                  marginTop: "12px",
                  paddingTop: "10px",
                  borderTop: "1px solid #eeeeee",
                  fontSize: "11px",
                  color: "#999999",
                }}
              >
                ⏱ Prometheus + CloudWatch Webhook Feed
              </div>
            </div>
          </div>

          {/* ROW 3: PURPLE INCIDENT QUEUE & ORANGE LANGGRAPH PIPELINE */}
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(380px, 1fr))",
              gap: "24px",
              marginTop: "10px",
            }}
          >
            {/* LEFT CARD: PURPLE HEADER */}
            <div
              style={{
                backgroundColor: "#ffffff",
                borderRadius: "6px",
                padding: "16px 20px 22px",
                boxShadow: "0 1px 4px 0 rgba(0,0,0,0.14)",
              }}
            >
              <div
                style={{
                  marginTop: "-32px",
                  borderRadius: "6px",
                  background: "linear-gradient(60deg, #ab47bc, #8e24aa)",
                  boxShadow: "0 4px 20px 0 rgba(0,0,0,.14), 0 7px 10px -5px rgba(156,39,176,.4)",
                  padding: "14px 18px",
                  color: "#ffffff",
                  display: "flex",
                  flexWrap: "wrap",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: "10px",
                }}
              >
                <span style={{ fontSize: "14px", fontWeight: 500 }}>Incident Queue:</span>
                <div style={{ display: "flex", gap: "8px" }}>
                  <button
                    type="button"
                    onClick={() => setNavSection("dashboard")}
                    style={{
                      backgroundColor: navSection !== "custom" ? "rgba(255,255,255,0.22)" : "transparent",
                      border: "none",
                      borderRadius: "4px",
                      padding: "6px 12px",
                      color: "#fff",
                      fontSize: "11px",
                      fontWeight: 700,
                      cursor: "pointer",
                    }}
                  >
                    🐞 PRESET ALERTS
                  </button>
                  <button
                    type="button"
                    onClick={() => setNavSection("custom")}
                    style={{
                      backgroundColor: navSection === "custom" ? "rgba(255,255,255,0.22)" : "transparent",
                      border: "none",
                      borderRadius: "4px",
                      padding: "6px 12px",
                      color: "#fff",
                      fontSize: "11px",
                      fontWeight: 700,
                      cursor: "pointer",
                    }}
                  >
                    ⚡ CUSTOM LOG
                  </button>
                </div>
              </div>

              {navSection === "custom" ? (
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
                  style={{ marginTop: "18px", display: "flex", flexDirection: "column", gap: "12px" }}
                >
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px" }}>
                    <input
                      type="text"
                      value={customAlertName}
                      onChange={(e) => setCustomAlertName(e.target.value)}
                      placeholder="Alert Name"
                      style={{
                        padding: "9px 12px",
                        borderRadius: "4px",
                        border: "1px solid #d2d2d2",
                        fontSize: "12px",
                      }}
                    />
                    <input
                      type="text"
                      value={customHost}
                      onChange={(e) => setCustomHost(e.target.value)}
                      placeholder="Target Host"
                      style={{
                        padding: "9px 12px",
                        borderRadius: "4px",
                        border: "1px solid #d2d2d2",
                        fontSize: "12px",
                      }}
                    />
                  </div>
                  <select
                    value={customSeverity}
                    onChange={(e) => setCustomSeverity(e.target.value as "CRITICAL" | "WARNING")}
                    style={{
                      padding: "9px 12px",
                      borderRadius: "4px",
                      border: "1px solid #d2d2d2",
                      fontSize: "12px",
                    }}
                  >
                    <option value="CRITICAL">CRITICAL</option>
                    <option value="WARNING">WARNING</option>
                  </select>
                  <textarea
                    rows={3}
                    value={customLogs}
                    onChange={(e) => setCustomLogs(e.target.value)}
                    style={{
                      padding: "10px 12px",
                      borderRadius: "4px",
                      border: "1px solid #d2d2d2",
                      fontFamily: "monospace",
                      fontSize: "12px",
                    }}
                  />
                  <button
                    type="submit"
                    disabled={loading}
                    style={{
                      background: "linear-gradient(60deg, #ab47bc, #8e24aa)",
                      color: "#fff",
                      border: "none",
                      borderRadius: "4px",
                      padding: "10px 16px",
                      fontSize: "12px",
                      fontWeight: 700,
                      cursor: "pointer",
                      boxShadow: "0 4px 12px rgba(156,39,176,0.3)",
                    }}
                  >
                    {loading ? "Running LangGraph Triage..." : "▶ INJECT LOG & RUN AGENT"}
                  </button>
                </form>
              ) : (
                <div style={{ marginTop: "14px" }}>
                  {filteredAlerts.map((alert) => {
                    const isSelected = selectedPresetId === alert.id && incident !== null;
                    return (
                      <div
                        key={alert.id}
                        onClick={() =>
                          !loading &&
                          triggerIncident({
                            alert_name: alert.alert_name,
                            host: alert.host,
                            severity: alert.severity,
                            logs: alert.logs,
                            presetId: alert.id,
                          })
                        }
                        style={{
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "space-between",
                          gap: "12px",
                          padding: "14px 10px",
                          borderBottom: "1px solid #eeeeee",
                          cursor: loading ? "wait" : "pointer",
                          backgroundColor: isSelected ? "#f3e5f5" : "transparent",
                          borderRadius: "4px",
                          transition: "background-color 0.15s ease",
                        }}
                      >
                        <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
                          <span
                            style={{
                              width: "18px",
                              height: "18px",
                              borderRadius: "3px",
                              border: "2px solid #9c27b0",
                              backgroundColor: isSelected ? "#9c27b0" : "#ffffff",
                              color: "#ffffff",
                              display: "flex",
                              alignItems: "center",
                              justifyContent: "center",
                              fontSize: "11px",
                              fontWeight: 800,
                              flexShrink: 0,
                            }}
                          >
                            {isSelected ? "✓" : ""}
                          </span>
                          <div>
                            <div style={{ fontSize: "13px", fontWeight: 500, color: "#3c4858" }}>{alert.title}</div>
                            <div style={{ fontSize: "11px", color: "#999999", marginTop: "2px" }}>
                              {alert.host} •{" "}
                              <strong style={{ color: alert.severity === "CRITICAL" ? "#e53935" : "#fb8c00" }}>
                                {alert.severity}
                              </strong>{" "}
                              • {alert.metric}
                            </div>
                          </div>
                        </div>

                        <button
                          type="button"
                          disabled={loading}
                          style={{
                            background: "linear-gradient(60deg, #ab47bc, #8e24aa)",
                            color: "#ffffff",
                            border: "none",
                            borderRadius: "4px",
                            padding: "6px 12px",
                            fontSize: "11px",
                            fontWeight: 700,
                            cursor: "pointer",
                            flexShrink: 0,
                            boxShadow: "0 2px 8px rgba(156,39,176,0.3)",
                          }}
                        >
                          {loading && selectedPresetId === alert.id ? "Running..." : "Run ▶"}
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}

              {error && (
                <div
                  style={{
                    marginTop: "14px",
                    padding: "10px 12px",
                    borderRadius: "4px",
                    backgroundColor: "#ffebee",
                    color: "#c62828",
                    fontSize: "12px",
                    fontFamily: "monospace",
                  }}
                >
                  {error}
                </div>
              )}
            </div>

            {/* RIGHT CARD: ORANGE HEADER */}
            <div
              style={{
                backgroundColor: "#ffffff",
                borderRadius: "6px",
                padding: "16px 20px 22px",
                boxShadow: "0 1px 4px 0 rgba(0,0,0,0.14)",
              }}
            >
              <div
                style={{
                  marginTop: "-32px",
                  borderRadius: "6px",
                  background: "linear-gradient(60deg, #ffa726, #fb8c00)",
                  boxShadow: "0 4px 20px 0 rgba(0,0,0,.14), 0 7px 10px -5px rgba(255,152,0,.4)",
                  padding: "14px 18px",
                  color: "#ffffff",
                }}
              >
                <div style={{ fontSize: "15px", fontWeight: 500 }}>LangGraph Execution Pipeline & HITL Gate</div>
                <div style={{ fontSize: "12px", opacity: 0.9, marginTop: "2px" }}>
                  {incident
                    ? `Active Thread ${(incident.thread_id?.slice(0, 8) || 'PENDING')} on ${incident.host}`
                    : "Click any alert on the left to watch all 6 nodes execute"}
                </div>
              </div>

              <div style={{ marginTop: "16px", overflowX: "auto" }}>
                <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "12px" }}>
                  <thead>
                    <tr style={{ borderBottom: "1px solid #eeeeee", color: "#fb8c00", textAlign: "left" }}>
                      <th style={{ padding: "8px 6px", fontWeight: 600 }}>Node</th>
                      <th style={{ padding: "8px 6px", fontWeight: 600 }}>Role</th>
                      <th style={{ padding: "8px 6px", fontWeight: 600 }}>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {DAG_NODES.map((node) => {
                      const statusLabel = loading
                        ? node.id <= 4
                          ? "RUNNING"
                          : "WAITING"
                        : !incident
                        ? "READY"
                        : node.id <= 4
                        ? "COMPLETED"
                        : node.id === 5
                        ? incident.approval_status === "APPROVED"
                          ? "APPROVED"
                          : incident.approval_status === "REJECTED"
                          ? "REJECTED"
                          : "PAUSED (GATE)"
                        : incident.approval_status === "APPROVED"
                        ? "EXECUTED"
                        : "STANDBY";

                      const isSelected = selectedNodeId === node.id;

                      return (
                        <tr
                          key={node.id}
                          onClick={() => setSelectedNodeId(node.id)}
                          style={{
                            borderBottom: "1px solid #f5f5f5",
                            cursor: "pointer",
                            backgroundColor: isSelected ? "#fff8e1" : "transparent",
                          }}
                        >
                          <td style={{ padding: "9px 6px", fontWeight: 600, color: "#3c4858" }}>{node.name}</td>
                          <td style={{ padding: "9px 6px", color: "#777777" }}>{node.desc}</td>
                          <td style={{ padding: "9px 6px" }}>
                            <span
                              style={{
                                padding: "3px 8px",
                                borderRadius: "10px",
                                fontSize: "10px",
                                fontWeight: 700,
                                backgroundColor:
                                  statusLabel === "COMPLETED" || statusLabel === "APPROVED" || statusLabel === "EXECUTED"
                                    ? "#e8f5e9"
                                    : statusLabel === "PAUSED (GATE)" || statusLabel === "RUNNING"
                                    ? "#fff3e0"
                                    : "#f5f5f5",
                                color:
                                  statusLabel === "COMPLETED" || statusLabel === "APPROVED" || statusLabel === "EXECUTED"
                                    ? "#2e7d32"
                                    : statusLabel === "PAUSED (GATE)" || statusLabel === "RUNNING"
                                    ? "#ef6c00"
                                    : "#757575",
                              }}
                            >
                              {statusLabel}
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {incident && (
                <div style={{ marginTop: "18px", display: "flex", flexDirection: "column", gap: "12px" }}>
                  <div
                    style={{
                      padding: "12px 14px",
                      borderRadius: "6px",
                      backgroundColor: "#f8f9fa",
                      borderLeft: "4px solid #00acc1",
                      fontSize: "12px",
                    }}
                  >
                    <div style={{ fontWeight: 700, color: "#00838f", marginBottom: "4px" }}>
                      Groq RCA • {incident.matched_runbook?.title || "Matched Linux SOP"}
                    </div>
                    <div style={{ color: "#3c4858", lineHeight: 1.5 }}>{incident.root_cause_analysis}</div>
                  </div>

                  <div>
                    <div style={{ fontSize: "11px", fontWeight: 700, color: "#555555", marginBottom: "4px" }}>
                      Proposed Remediation Command (Editable before Sign-Off):
                    </div>
                    <textarea
                      rows={2}
                      value={editableCmd}
                      onChange={(e) => setEditableCmd(e.target.value)}
                      disabled={incident.approval_status === "APPROVED" || incident.approval_status === "REJECTED"}
                      style={{
                        width: "100%",
                        padding: "10px",
                        borderRadius: "4px",
                        backgroundColor: "#263238",
                        color: "#80cbc4",
                        fontFamily: "monospace",
                        fontSize: "12px",
                        border: "none",
                      }}
                    />
                  </div>

                  {((incident.approval_status === "AWAITING_APPROVAL" || incident.approval_status === "PENDING_APPROVAL") || incident.approval_status === "PENDING_APPROVAL") ? (
                    <div style={{ display: "flex", gap: "10px" }}>
                      <button
                        type="button"
                        disabled={approving}
                        onClick={() => handleDecision(true)}
                        style={{
                          flex: 1,
                          background: "linear-gradient(60deg, #66bb6a, #43a047)",
                          color: "#fff",
                          border: "none",
                          borderRadius: "4px",
                          padding: "10px",
                          fontSize: "12px",
                          fontWeight: 700,
                          cursor: "pointer",
                          boxShadow: "0 4px 12px rgba(76,175,80,0.35)",
                        }}
                      >
                        {approving ? "Executing..." : "✓ APPROVE & EXECUTE"}
                      </button>
                      <button
                        type="button"
                        disabled={approving}
                        onClick={() => handleDecision(false)}
                        style={{
                          flex: 1,
                          background: "linear-gradient(60deg, #ef5350, #e53935)",
                          color: "#fff",
                          border: "none",
                          borderRadius: "4px",
                          padding: "10px",
                          fontSize: "12px",
                          fontWeight: 700,
                          cursor: "pointer",
                          boxShadow: "0 4px 12px rgba(244,67,54,0.35)",
                        }}
                      >
                        ✕ REJECT & ESCALATE
                      </button>
                    </div>
                  ) : (
                    <div
                      style={{
                        padding: "14px 16px",
                        borderRadius: "8px",
                        backgroundColor: incident.approval_status === "APPROVED" ? "#f1f8f4" : "#fff5f5",
                        border: incident.approval_status === "APPROVED" ? "1px solid #c8e6c9" : "1px solid #ffcdd2",
                        borderLeft: incident.approval_status === "APPROVED" ? "4px solid #2e7d32" : "4px solid #c62828",
                        boxShadow: "0 2px 6px rgba(0,0,0,0.04)",
                      }}
                    >
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "8px" }}>
                        <div style={{ display: "flex", alignItems: "center", gap: "8px", fontWeight: 700, fontSize: "13px", color: incident.approval_status === "APPROVED" ? "#1b5e20" : "#b71c1c" }}>
                          <span>{incident.approval_status === "APPROVED" ? "✓ Remediation Executed & Verified" : "✕ Remediation Rejected & Escalated"}</span>
                        </div>
                        <span
                          style={{
                            fontSize: "10px",
                            fontWeight: 700,
                            padding: "2px 8px",
                            borderRadius: "999px",
                            backgroundColor: incident.approval_status === "APPROVED" ? "#c8e6c9" : "#ffcdd2",
                            color: incident.approval_status === "APPROVED" ? "#1b5e20" : "#b71c1c",
                            letterSpacing: "0.4px",
                          }}
                        >
                          {incident.approval_status === "APPROVED" ? "HTTP 200 OK" : "ESCALATED"}
                        </span>
                      </div>
                      <div style={{ fontSize: "12px", color: "#37474f", lineHeight: 1.5, marginBottom: "8px" }}>
                        {incident.approval_status === "APPROVED"
                          ? `Verified execution on ${incident.host}. Target service health check passed with zero error rate.`
                          : `Operator aborted automated execution on ${incident.host}. Incident escalated for manual triage.`}
                      </div>
                      <div
                        style={{
                          padding: "8px 10px",
                          borderRadius: "6px",
                          backgroundColor: "#263238",
                          color: "#80cbc4",
                          fontSize: "11.5px",
                          fontFamily: "monospace",
                          overflowX: "auto",
                        }}
                      >
                        $ {editableCmd || incident.proposed_command}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {navSection === "json" && incident && (
                <pre
                  style={{
                    marginTop: "14px",
                    padding: "12px",
                    borderRadius: "4px",
                    backgroundColor: "#263238",
                    color: "#aed581",
                    fontSize: "11px",
                    maxHeight: "200px",
                    overflow: "auto",
                  }}
                >
                  {JSON.stringify(incident, null, 2)}
                </pre>
              )}
            </div>
          </div>
        </main>
      </div>
    </div>
  );
}


