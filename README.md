
OpsSentinel AI --- Autonomous SRE Incident Command Dashboard
An AI-powered Site Reliability Engineering (SRE) dashboard designed to
streamline incident triage, retrieve relevant runbooks, analyze
infrastructure telemetry, and guide remediation through a
Human-in-the-Loop (HITL) approval gate.

OpsSentinel AI brings incident visibility and an agentic troubleshooting
workflow into one command-center interface. The dashboard presents
infrastructure alerts, operational metrics, incident trends, and a
six-stage LangGraph execution pipeline.


<img width="1897" height="927" alt="image" src="https://github.com/user-attachments/assets/9363839a-d068-472b-a6e3-b2f05baec1f5" />


Key Features
- Incident command dashboard --- Centralized view of
  infrastructure health, storage usage, mean triage time, fixed
  incidents, and workflow-node status.
- Incident queue --- View and select alerts such as Nginx 502
  errors, high root-disk utilization, runaway Python worker CPU usage,
  and Docker inference-container failures.
- Preset alerts and custom logs --- Trigger predefined incident
  scenarios or inject a custom log for analysis.
- AI-assisted incident triage --- Normalize incoming alerts and
  prepare them for downstream investigation.
- Runbook retrieval with Qdrant --- Search operational runbooks
  using vector similarity to surface relevant SOP guidance.
- RHEL telemetry probe --- Collect read-only host telemetry to
  support diagnosis.
- Root-cause analysis with Groq --- Use an LLM-powered analysis
  stage to synthesize incident context and potential causes.
- Human-in-the-Loop approval --- Pause the workflow for operator
  review before remediation.
- Verified remediation stage --- Keep remediation as a distinct,
  auditable workflow step following approval.
- Execution visibility --- Inspect the LangGraph pipeline and
  workflow state through the dashboard navigation.
LangGraph Execution Pipeline
The incident workflow is organized into six stages:

  #   Node             Responsibility
  01   Alert Triage     Webhook normalization
02   Qdrant RAG       Vector-based runbook search
03   RHEL Telemetry   Read-only shell probe
04   Groq RCA         Root-cause synthesis
05   HITL Gate        Operator approval
06   Remediation      Verified execution
High-level workflow
Incoming Alert / Custom Log
           |
           v
     01. Alert Triage
           |
           v
      02. Qdrant RAG
           |
           v
    03. RHEL Telemetry
           |
           v
        04. Groq RCA
           |
           v
      05. HITL Gate
      Operator Review
           |
      Approved?
       /      \
     No        Yes
     |          |
  Hold /     06. Remediation
  Review     Verified Execution
                |
                v
          Incident Outcome
The HITL gate is an intentional control point: the workflow should not
treat an AI-generated recommendation as authorization to make
infrastructure changes.
Dashboard Overview
The dashboard is designed around three areas:
1. Operational metrics
   - RHEL storage utilization
   - Mean triage time
   - Fixed incidents
   - Active LangGraph state nodes
2. Incident and performance visibility
   - Autonomous triage velocity
   - Qdrant runbook vector-hit activity
   - Production error-rate trend
3. Incident execution
   - Selectable incident queue
   - Preset alert and custom-log actions
   - Six-stage LangGraph pipeline with status visibility
   - Human approval checkpoint
The values shown in screenshots (for example, storage usage, triage
time, and incident totals) are dashboard display values. Replace or
label them appropriately if they are sample data rather than
measurements from a live environment.
Tech Stack
  Layer                               Technology
  Frontend                            Next.js, React, TypeScript

  AI workflow orchestration           LangGraph

  LLM-powered analysis                Groq

  Vector database / RAG               Qdrant

  Infrastructure environment          RHEL / Linux

  Monitoring integrations shown in    Prometheus, AWS CloudWatch
dashboard                           
Deployment                          Vercel
Update this table to match the exact libraries, services, and
integrations configured in your implementation.

Project Structure
This is a suggested structure for the Next.js application. Adjust it to
match your repository:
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
Getting Started
Prerequisites
- Node.js (LTS recommended)
- npm, yarn, pnpm, or bun
- Access credentials for the services your implementation actually
  connects to (such as Groq or Qdrant)
1. Clone the repository
git clone <YOUR_GITHUB_REPOSITORY_URL>
cd ops-sentinel-ai
2. Install dependencies
npm install
3. Configure environment variables
Create a .env.local file in the project root. Add only the variables
required by your implementation.

Example placeholders:
GROQ_API_KEY=your_groq_api_key
QDRANT_URL=your_qdrant_endpoint
QDRANT_API_KEY=your_qdrant_api_key
Do not commit .env.local or expose API keys in client-side code. If
your LangGraph workflow runs in a separate backend service, configure
its endpoint and credentials using the environment-variable names
expected by that service.
4. Run the development server
npm run dev
Open http://localhost:3000 in your browser.

The Next.js development server supports hot reloading as you edit the
application.
Deployment on Vercel
1. Push the project to GitHub.
2. Sign in to Vercel.
3. Select Add New → Project and import the GitHub repository.
4. Confirm the framework is detected as Next.js.
5. Add the required environment variables in the Vercel project
   settings.
6. Deploy the project.
7. Open the generated deployment URL and verify the dashboard.
Deployment note: If the LangGraph agent, RHEL telemetry probe, or
other services run outside the Next.js frontend, deploy or host those
services separately and configure the frontend to call their secured API
endpoints. Vercel hosting the dashboard does not by itself make a
private RHEL host or a separate agent service accessible.
Security and Operational Considerations
- Keep API keys and service credentials in server-side environment
  variables.
- Do not expose privileged shell access to browser clients.
- Restrict telemetry probes to read-only commands wherever possible.
- Require explicit operator approval before executing
  infrastructure-changing remediation.
- Authenticate and authorize incident actions and protect webhook
  endpoints.
- Record workflow decisions and remediation outcomes for auditability.
- Validate and sanitize custom log input before processing.
Future Enhancements
- Role-based access control for operators and administrators.
- Incident timeline with detailed node-level execution traces.
- Persistent incident history and searchable audit logs.
- Runbook feedback and retrieval-quality evaluation.
- Alert deduplication, prioritization, and correlation.
- More monitoring integrations and configurable notification channels.
Contributing
Contributions, suggestions, and issue reports are welcome.
1. Fork the repository.
2. Create a feature branch: git checkout -b feature/your-feature.
3. Commit your changes.
4. Push the branch and open a pull request.
Author
Khushi Agrawal
- GitHub: khushiagrawal-ai
OpsSentinel AI --- Bringing AI-assisted reasoning, operational context,
and human oversight together for SRE incident response.
