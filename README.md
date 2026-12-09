# OpsSentinel AI — Autonomous SRE Incident Command Dashboard
 
[![Live Demo](https://img.shields.io/badge/Live%20Demo-Vercel-black?logo=vercel)](https://ops-sentinel-ai-cyan.vercel.app/)
![Next.js](https://img.shields.io/badge/Next.js-TypeScript-000?logo=nextdotjs)
![LangGraph](https://img.shields.io/badge/LangGraph-Agent%20Workflow-blue)
![Groq](https://img.shields.io/badge/LLM-Groq-orange)
![Qdrant](https://img.shields.io/badge/Vector%20DB-Qdrant-red)
 
An AI-powered Site Reliability Engineering (SRE) dashboard that streamlines incident triage, retrieves relevant runbooks, analyzes infrastructure telemetry, and guides remediation through a **Human-in-the-Loop (HITL)** approval gate.
 
## 🔗 Live Demo
 
**https://ops-sentinel-ai-cyan.vercel.app/**
 
> **Note:** The demo runs on sample/simulated data. Dashboard metrics (storage usage, triage time, fixed incidents, MTTR improvement) are display values, not measurements from a live production environment.
 
### Try it in 60 seconds
1. Open the demo and look at the **Incident Queue** on the left.
2. Click **Run ▶** on an alert, e.g. *Nginx 502 Bad Gateway*.
3. Watch all six LangGraph nodes execute in the pipeline panel.
4. Review the AI root-cause analysis at the **HITL Gate** and approve or hold the remediation.
5. Try **⚡ Inject Custom Log** to analyze your own log line.
6. Open **LangGraph State JSON** to inspect the workflow state, and **Incident History** to see past runs.
 
## Screenshots
 
<img width="1892" height="916" alt="image" src="https://github.com/user-attachments/assets/73124599-47db-4ffa-ad40-d8b6a1ce9bfd" />

 
## Key Features
 
- **Incident command dashboard**: infrastructure health, storage usage, mean triage time, fixed incidents, and workflow-node status.
- **Incident queue**: Nginx 502 errors, high root-disk utilization, runaway Python worker CPU, Docker inference-container OOM kills.
- **Preset alerts and custom logs**: trigger predefined scenarios or inject your own log.
- **AI-assisted triage**: normalizes incoming alerts for downstream investigation.
- **Runbook retrieval with Qdrant**: vector similarity search over operational runbooks.
- **RHEL telemetry probe**: read-only host telemetry to support diagnosis.
- **Root-cause analysis with Groq**: LLM-powered synthesis of incident context and likely causes.
- **Human-in-the-Loop approval**: the workflow pauses for operator review before remediation.
- **Verified remediation stage**: a distinct, auditable step after approval.
- **Execution visibility**: inspect the pipeline and LangGraph state JSON from the dashboard.
 
## LangGraph Execution Pipeline
 
| Node | Stage | Responsibility |
|------|-------|----------------|
| 01 | Alert Triage | Webhook normalization |
| 02 | Qdrant RAG | Vector-based runbook search |
| 03 | RHEL Telemetry | Read-only shell probe |
| 04 | Groq RCA | Root-cause synthesis |
| 05 | HITL Gate | Operator approval |
| 06 | Remediation | Verified execution |
 
```mermaid
flowchart TD
    A[Incoming Alert / Custom Log] --> B[01 Alert Triage]
    B --> C[02 Qdrant RAG]
    C --> D[03 RHEL Telemetry]
    D --> E[04 Groq RCA]
    E --> F{05 HITL Gate: Approved?}
    F -- Yes --> G[06 Remediation: Verified Execution]
    F -- No --> H[Hold / Review]
    G --> I[Incident Outcome]
    H --> I
```
 
The HITL gate is an intentional control point: an AI-generated recommendation is never treated as authorization to change infrastructure.
 
## Tech Stack
 
| Layer | Technology |
|-------|-----------|
| Frontend | Next.js, React, TypeScript |
| Workflow orchestration | LangGraph (MemorySaver) |
| LLM analysis | Groq (Llama-3) |
| Vector DB / RAG | Qdrant Cloud |
| Infrastructure | RHEL / Linux |
| Monitoring (shown in UI) | Prometheus, AWS CloudWatch |
| Deployment | Vercel |
 
## Project Structure
 
```
ops-sentinel-ai/
├── app/
│   ├── page.tsx
│   ├── layout.tsx
│   └── globals.css
├── components/
│   ├── dashboard/
│   ├── incidents/
│   └── pipeline/
├── public/
├── docs/
│   └── ops-sentinel-dashboard.png
├── .env.example
├── package.json
└── README.md
```
 
## Getting Started
 
### Prerequisites
- Node.js (LTS)
- npm, yarn, pnpm, or bun
- API credentials for Groq and Qdrant
 
### Install and run
```bash
git clone https://github.com/khushiagrawal-ai/ops-sentinel-ai.git
cd ops-sentinel-ai
npm install
cp .env.example .env.local   # then fill in your values
npm run dev
```
Open http://localhost:3000.
 
### Environment variables
| Variable | Description |
|----------|-------------|
| `GROQ_API_KEY` | Groq API key for RCA |
| `QDRANT_URL` | Qdrant cluster endpoint |
| `QDRANT_API_KEY` | Qdrant API key |
 
Never commit `.env.local` or expose keys in client-side code.
 
## Deployment on Vercel
 
1. Push the project to GitHub.
2. In Vercel choose **Add New → Project** and import the repo.
3. Confirm the framework is detected as Next.js.
4. Add the environment variables above under **Settings → Environment Variables**.
5. Deploy, then verify the dashboard at your deployment URL.
6. If you want the demo public, set **Settings → Deployment Protection** to allow public access.
 
> Vercel hosting the dashboard does not make a private RHEL host or a separate agent service reachable. Host those separately and call them through secured API endpoints. The public demo uses simulated telemetry.
 
## Security and Operational Considerations
 
- Keep API keys in server-side environment variables.
- Never expose privileged shell access to browser clients.
- Restrict telemetry probes to read-only commands.
- Require explicit operator approval before infrastructure-changing remediation.
- Authenticate and authorize incident actions; protect webhook endpoints.
- Record workflow decisions and remediation outcomes for auditability.
- Validate and sanitize custom log input before processing.
 
## Roadmap
 
- [ ] Role-based access control for operators and administrators
- [ ] Incident timeline with node-level execution traces
- [ ] Persistent incident history and searchable audit logs
- [ ] Runbook feedback and retrieval-quality evaluation
- [ ] Alert deduplication, prioritization, and correlation
- [ ] More monitoring integrations and notification channels
 
## Contributing
 
1. Fork the repository.
2. Create a branch: `git checkout -b feature/your-feature`.
3. Commit your changes.
4. Push the branch and open a pull request.
 
## Author
 
**Khushi Agrawal** · GitHub: [khushiagrawal-ai](https://github.com/khushiagrawal-ai)
 
*OpsSentinel AI: AI-assisted reasoning, operational context, and human oversight for SRE incident response.*
 
