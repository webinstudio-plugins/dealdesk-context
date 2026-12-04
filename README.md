# DealDesk Context

> **Build with context. Close with confidence.** — An Atlassian Forge Deal Desk Approval Intelligence app, Rovo Strategist Agent, and Atlassian Forge MCP Server for **Business Teams** (Sales Ops, Legal, Finance & Procurement) in Jira & Confluence Cloud.

Built for **Atlassian Codegeist 2026** (`Apps for Business Teams` + `Best Agents — Rovo/Assignable Agents` + `Best App with Atlassian MCP`).

- **Forge Runtime:** `nodejs24.x` / `arm64` (`Runs on Atlassian` eligible — zero external data egress)
- **Automated Tests:** `4/4` passing (`npm test`)

---

## Why DealDesk Context?

At the end of every quarter, enterprise deals, annual renewals, and vendor procurements stall across disconnected silos:
- **Legal redlines & MSA/DPA clauses** live in Confluence pages.
- **Finance discount approvals (>20% off, >\$200k ACV)** sit buried in Jira comments.
- **InfoSec / SOC2 / GDPR clearances** and blocking procurement subtasks aren't unified into a single executive verdict.

**DealDesk Context** runs **100% serverless on Atlassian Forge** and transforms connected Jira + Confluence context into instant, auditable commercial approval decisions:

1. **Jira Issue Panel (`jira:issuePanel` — DealDesk Approval Card):**
   - Extracts **ACV**, **Discount %**, **Deal Motion**, and **Contract Term** automatically from Jira deal specs.
   - Scores **5 Business Governance Pillars (`0–100`)** -> **`APPROVE`** / **`ESCALATE`** / **`HOLD`** verdict with Primary Bottleneck Department (`Finance`, `Legal`, `InfoSec`, `Procurement`, `Sales Ops`).
   - Auto-discovers matching **Confluence MSAs, DPAs, SOC2 briefs, and Enterprise Discount Policies** via CQL.
   - Interactive **1-click Cross-Department Sign-Offs** (`Finance ✓`, `Legal ✓`, `InfoSec ✓`) persisted in `@forge/kvs`, **1-click Post Executive Deal Memo to Jira**, and **1-click Create Confluence Approval Brief**.
2. **Jira Project Page (`jira:projectPage` — DealDesk Executive Pipeline):**
   - Aggregates **Total Pipeline ACV**, **ACV at Approval Risk**, **Ready-to-Sign ratio**, and **Department Bottleneck Breakdown** with risk filtering and a sticky Deal Inspector.
3. **Rovo Business Agent (`rovo:agent` — `DealDesk Strategist`):**
   - Embedded in Atlassian Rovo with 4 live actions (`assess-deal-readiness`, `audit-pipeline-approvals`, `discover-contract-docs`, `publish-deal-memo`).
4. **Atlassian Forge MCP Server (`rovo:mcp` — `DealDesk Business Context MCP`):**
   - Exposes all 4 commercial governance tools over the Model Context Protocol for Rovo Studio and external MCP workflows.

---

## 5 Business Governance Pillars (`0–100`)

| Pillar | Owner | Weight | Hard Hold? | Signal Evaluated |
|---|---|---:|:---:|---|
| **Commercial & Margin Guardrail** | Finance | 25 | Yes (>20% discount) | ACV & discount % vs 20% standard floor + Finance/CFO sign-off |
| **Legal & MSA/DPA Alignment** | Legal | 25 | Yes (open redline) | Unresolved MSA/DPA/liability cap redlines + Confluence legal docs |
| **InfoSec & Privacy Clearance** | InfoSec | 20 | No | SOC2/GDPR/DPA verification + Confluence InfoSec briefs |
| **Stakeholder & Blocker Sign-off** | Procurement | 15 | Yes | Unresolved `is blocked by` Legal/Finance/Procurement Jira tickets |
| **Executive & Policy Context** | Sales Ops | 15 | No | Payment terms / target close date + linked Confluence commercial docs |

---

## Local Development & Verification

```bash
npm install
npm test          # 4/4 deterministic business governance unit tests
npm run build:ui  # Bundles Custom UI surfaces (static/panel/dist & static/console/dist)
forge lint
forge deploy -e production
```

## License

MIT License — see [LICENSE](./LICENSE). Privacy & zero-egress details in [PRIVACY.md](./PRIVACY.md).
