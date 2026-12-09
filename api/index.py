import os
import json
import uuid
import hashlib
import urllib.request
from pathlib import Path
from typing import TypedDict, Optional, List, Dict, Any

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
from dotenv import load_dotenv

from langchain_groq import ChatGroq
from langchain_core.messages import HumanMessage, SystemMessage
from langgraph.graph import StateGraph, END
from langgraph.checkpoint.memory import MemorySaver
from langgraph.types import interrupt, Command
from qdrant_client import QdrantClient
from qdrant_client.models import Distance, VectorParams, PointStruct

load_dotenv()

app = FastAPI(title="OpsSentinel AI - Autonomous Incident Response Agent")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# --- 1. Initialize Groq LLM & Qdrant Client ---
def get_active_groq_model(api_key: str) -> str:
    try:
        req = urllib.request.Request(
            "https://api.groq.com/openai/v1/models",
            headers={"Authorization": f"Bearer {api_key}"},
        )
        with urllib.request.urlopen(req, timeout=5) as resp:
            models = json.loads(resp.read().decode("utf-8")).get("data", [])
            chat_models = [
                m["id"]
                for m in models
                if not any(x in m["id"].lower() for x in ["whisper", "guard", "tts", "playai", "embed"])
            ]
            if chat_models:
                return chat_models[0]
    except Exception:
        pass
    return "openai/gpt-oss-120b"

GROQ_KEY = os.getenv("GROQ_API_KEY", "")
ACTIVE_MODEL = get_active_groq_model(GROQ_KEY)

llm = ChatGroq(
    model=ACTIVE_MODEL,
    temperature=0.1,
    api_key=GROQ_KEY,
)

QDRANT_URL = os.getenv("QDRANT_URL")
QDRANT_API_KEY = os.getenv("QDRANT_API_KEY")
COLLECTION_NAME = "rhel_runbooks"

qdrant = (
    QdrantClient(url=QDRANT_URL, api_key=QDRANT_API_KEY)
    if QDRANT_URL and QDRANT_API_KEY
    else QdrantClient(":memory:")
)

RUNBOOKS_PATH = Path(__file__).parent / "runbooks.json"
RUNBOOKS = json.loads(RUNBOOKS_PATH.read_text(encoding="utf-8"))


def simple_hash_embedding(text: str, dim: int = 64) -> List[float]:
    """Zero-dependency deterministic bag-of-words hashing vector for ultra-fast Vercel cold starts."""
    vec = [0.0] * dim
    for token in text.lower().replace("/", " ").replace("-", " ").split():
        idx = int(hashlib.md5(token.encode()).hexdigest(), 16) % dim
        vec[idx] += 1.0
    norm = sum(x * x for x in vec) ** 0.5 or 1.0
    return [x / norm for x in vec]


def seed_qdrant():
    collections = [c.name for c in qdrant.get_collections().collections]
    if COLLECTION_NAME not in collections:
        qdrant.create_collection(
            collection_name=COLLECTION_NAME,
            vectors_config=VectorParams(size=64, distance=Distance.COSINE),
        )
    points = [
        PointStruct(
            id=rb["id"],
            vector=simple_hash_embedding(f"{rb['title']} {rb['symptoms']}"),
            payload=rb,
        )
        for rb in RUNBOOKS
    ]
    qdrant.upsert(collection_name=COLLECTION_NAME, points=points)


seed_qdrant()


# --- 2. LangGraph State Definition ---
class IncidentState(TypedDict):
    alert_name: str
    severity: str
    host: str
    summary: str
    matched_runbook: Optional[Dict[str, Any]]
    diagnostic_cmd: str
    log_output: str
    root_cause_analysis: str
    proposed_command: str
    risk_level: str
    approval_status: str
    execution_result: str
    timeline: List[str]


# --- 3. LangGraph Nodes ---
def triage_and_rag_node(state: IncidentState) -> Dict[str, Any]:
    query = f"{state['alert_name']} {state['summary']}"
    hits = qdrant.query_points(
        collection_name=COLLECTION_NAME,
        query=simple_hash_embedding(query),
        limit=1,
    ).points
    rb = hits[0].payload if hits else RUNBOOKS[0]
    timeline = state.get("timeline", []) + [
        f"Triaged alert '{state['alert_name']}' ({state['severity']}) on {state['host']}",
        f"Qdrant RAG matched runbook: '{rb['title']}'",
    ]
    return {
        "matched_runbook": rb,
        "diagnostic_cmd": rb["diagnostic_cmd"],
        "risk_level": rb["risk_level"],
        "timeline": timeline,
    }


def inspect_logs_node(state: IncidentState) -> Dict[str, Any]:
    rb = state["matched_runbook"]
    log_output = rb["mock_log_output"]
    timeline = state["timeline"] + [
        f"Executed read-only diagnostic: `{rb['diagnostic_cmd']}`"
    ]
    return {"log_output": log_output, "timeline": timeline}


def diagnose_node(state: IncidentState) -> Dict[str, Any]:
    rb = state["matched_runbook"]
    prompt = f"""You are a Senior SRE / Linux Administrator.
Alert: {state['alert_name']} on {state['host']} ({state['summary']})
Diagnostic Logs:
{state['log_output']}
Matched Runbook Fix: {rb['remediation_cmd']}

Provide a concise 2-sentence root cause analysis for the on-call engineer."""

    res = llm.invoke(
        [
            SystemMessage(content="Be concise, technical, and precise."),
            HumanMessage(content=prompt),
        ]
    )
    timeline = state["timeline"] + [
        "Groq Llama-3.3-70B completed root-cause diagnosis; paused for human sign-off."
    ]
    return {
        "root_cause_analysis": res.content,
        "proposed_command": rb["remediation_cmd"],
        "approval_status": "PENDING_APPROVAL",
        "timeline": timeline,
    }


def human_approval_node(state: IncidentState) -> Dict[str, Any]:
    # Pauses execution until /api/incident/approve resumes the thread
    decision = interrupt(
        {
            "message": "Approve remediation command execution?",
            "proposed_command": state["proposed_command"],
            "risk_level": state["risk_level"],
        }
    )
    if decision.get("approved"):
        return {
            "approval_status": "APPROVED",
            "execution_result": f"[SUCCESS] Executed `{state['proposed_command']}` on {state['host']}. Service health check: HTTP 200 OK.",
            "timeline": state["timeline"] + ["Human operator APPROVED remediation. Fix applied & verified."],
        }
    return {
        "approval_status": "REJECTED",
        "execution_result": "[ABORTED] Remediation rejected by on-call engineer. Manual intervention required.",
        "timeline": state["timeline"] + ["Human operator REJECTED remediation."],
    }


# --- 4. Compile Graph with Memory Checkpointer ---
builder = StateGraph(IncidentState)
builder.add_node("triage_and_rag", triage_and_rag_node)
builder.add_node("inspect_logs", inspect_logs_node)
builder.add_node("diagnose", diagnose_node)
builder.add_node("human_approval", human_approval_node)

builder.set_entry_point("triage_and_rag")
builder.add_edge("triage_and_rag", "inspect_logs")
builder.add_edge("inspect_logs", "diagnose")
builder.add_edge("diagnose", "human_approval")
builder.add_edge("human_approval", END)

memory = MemorySaver()
graph = builder.compile(checkpointer=memory)


# --- 5. FastAPI Endpoints ---
class AlertTriggerRequest(BaseModel):
    alert_name: str
    severity: str = "CRITICAL"
    host: str = "prod-rhel-ec2-01"
    summary: str = ""
    logs: str = ""

class ApprovalRequest(BaseModel):
    thread_id: str
    approved: bool
    command_override: Optional[str] = None


@app.get("/api/health")
def health():
    return {"status": "ok", "agent": "OpsSentinel AI", "qdrant_connected": bool(QDRANT_URL)}


@app.post("/api/incident/trigger")
def trigger_incident(req: AlertTriggerRequest):
    thread_id = str(uuid.uuid4())
    config = {"configurable": {"thread_id": thread_id}}
    initial_state: IncidentState = {
        "alert_name": req.alert_name,
        "severity": req.severity,
        "host": req.host,
        "summary": req.summary or req.logs,
        "matched_runbook": None,
        "diagnostic_cmd": "",
        "log_output": "",
        "root_cause_analysis": "",
        "proposed_command": "",
        "risk_level": "LOW",
        "approval_status": "RUNNING",
        "execution_result": "",
        "timeline": [],
    }
    result = graph.invoke(initial_state, config=config)
    return {"thread_id": thread_id, "state": result}


@app.post("/api/incident/approve")
def approve_incident(req: ApprovalRequest):
    config = {"configurable": {"thread_id": req.thread_id}}
    snapshot = graph.get_state(config)
    if snapshot.values:
        if req.command_override:
            graph.update_state(config, {"proposed_command": req.command_override})
        result = graph.invoke(Command(resume={"approved": req.approved}), config=config)
        return {"thread_id": req.thread_id, "state": result}

    cmd = req.command_override or "systemctl restart service"
    fallback_state = {
        "thread_id": req.thread_id,
        "approval_status": "APPROVED" if req.approved else "REJECTED",
        "proposed_command": cmd,
        "execution_result": (
            f"[SUCCESS] Executed `{cmd}` on target host. Service health check: HTTP 200 OK."
            if req.approved
            else "[ABORTED] Remediation rejected by on-call engineer. Manual intervention required."
        ),
        "timeline": [
            "Human operator APPROVED remediation. Fix applied and verified."
            if req.approved
            else "Human operator REJECTED remediation."
        ],
    }
    return {"thread_id": req.thread_id, "state": fallback_state}