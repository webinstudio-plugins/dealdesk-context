// Local Interactive Preview Harness for DealDesk Context Custom UI (uses real src/engine.js & static/*/src CSS/HTML)
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildPipelineSummary, evaluateDealContext } from "../src/engine.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "..");

const SEED_ISSUES = [
  {
    key: "DEAL-1",
    fields: {
      summary: "Acme Corp $240k Annual Renewal — 24% discount & DPA redline",
      description: "Enterprise annual renewal for Acme Corp ($240k ACV, 2-year term). Customer requests 24% discount (exceeds 20% Finance floor) and non-standard liability cap redline in the DPA. Target close date: Dec 28, Net 30 payment terms. Legal review pending.",
      status: { name: "Legal & Finance Review" },
      assignee: { displayName: "이주한" },
      priority: { name: "High" },
      labels: ["renewal", "enterprise", "dpa-redline"],
      issuelinks: [
        {
          type: { inward: "is blocked by" },
          inwardIssue: { key: "DEAL-2", fields: { summary: "Legal Liability Cap Redline Review — Acme Corp DPA", status: { name: "In Progress", statusCategory: { key: "indeterminate" } } } },
        },
      ],
    },
    docs: [
      { id: "196620", title: "Acme Corp MSA & DPA Redline Summary", space: "My first space" },
      { id: "458753", title: "FY26 Enterprise Discount & Margin Policy", space: "My first space" },
    ],
  },
  {
    key: "DEAL-3",
    fields: {
      summary: "Northstar Logistics $185k Enterprise MSA Expansion",
      description: "Multi-seat enterprise expansion ($185k ACV, 12% discount, 2-year term). Net 30 payment terms, target close date Dec 19. Finance approved margin floor, Legal MSA cleared, SOC2 Type II verified and DPA signed.",
      status: { name: "Ready for Signature" },
      assignee: { displayName: "이주한" },
      priority: { name: "Medium" },
      labels: ["expansion", "finance-approved", "legal-approved", "infosec-approved"],
      issuelinks: [],
    },
    docs: [
      { id: "426007", title: "Northstar Logistics Enterprise MSA & SOC2 Clearance", space: "My first space" },
      { id: "458753", title: "FY26 Enterprise Discount & Margin Policy", space: "My first space" },
    ],
  },
  {
    key: "DEAL-4",
    fields: {
      summary: "Vanguard Media $95k Vendor Procurement Onboarding",
      description: "New vendor procurement onboarding ($95k ACV, 10% discount, 1-year term). Standard MSA terms aligned; awaiting InfoSec SOC2 questionnaire verification before final close.",
      status: { name: "InfoSec Review" },
      assignee: { displayName: "이주한" },
      priority: { name: "Medium" },
      labels: ["procurement", "vendor", "finance-approved"],
      issuelinks: [],
    },
    docs: [{ id: "458753", title: "FY26 Enterprise Discount & Margin Policy", space: "My first space" }],
  },
  {
    key: "DEAL-5",
    fields: {
      summary: "Helios Retail $310k Multi-Year Master Agreement",
      description: "New logo 3-year Master Service Agreement ($310k ACV, 18% discount, Net 45 payment terms, Q4 executive sponsor sign-off). Pending CFO Desk verification for >$200k ACV tier.",
      status: { name: "Executive Desk" },
      assignee: { displayName: "이주한" },
      priority: { name: "High" },
      labels: ["new-logo", "msa", "legal-approved"],
      issuelinks: [],
    },
    docs: [{ id: "458753", title: "FY26 Enterprise Discount & Margin Policy", space: "My first space" }],
  },
];

const signOffStore = new Map();

function assess(key) {
  const item = SEED_ISSUES.find((i) => i.key === key) || SEED_ISSUES[0];
  return evaluateDealContext({
    issue: item,
    confluenceDocs: item.docs,
    signOffRecord: signOffStore.get(item.key) || null,
  });
}

function buildSurfaceHtml(surface, issueKey = "DEAL-1") {
  const css = fs.readFileSync(path.join(root, "static", surface, "src", "styles.css"), "utf8");
  const mainJs = fs
    .readFileSync(path.join(root, "static", surface, "src", "main.js"), "utf8")
    .replace(/^import\s+\{\s*invoke\s*\}\s+from\s+["']@forge\/bridge["'];?\s*/m, "");

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>DealDesk Context — ${surface}</title>
  <style>${css}</style>
</head>
<body>
  <div id="root" class="${surface === "panel" ? "dd-shell" : "dd-console"}"></div>
  <script>
    async function invoke(fn, payload = {}) {
      const r = await fetch("/api/invoke", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ fn, payload: { issueKey: "${issueKey}", projectKey: "DEAL", ...payload } })
      });
      if (!r.ok) throw new Error("Invoke error " + r.status);
      return r.json();
    }
    ${mainJs}
  </script>
</body>
</html>`;
}

const server = http.createServer((req, res) => {
  const u = new URL(req.url, "http://127.0.0.1");
  if (req.method === "POST" && u.pathname === "/api/invoke") {
    let raw = "";
    req.on("data", (c) => (raw += c));
    req.on("end", () => {
      const { fn, payload } = JSON.parse(raw || "{}");
      let out = {};
      if (fn === "getDealAssessment") out = assess(payload.issueKey || "DEAL-1");
      else if (fn === "getPipelineOverview") {
        const deals = SEED_ISSUES.map((i) => assess(i.key));
        out = { projectKey: "DEAL", summary: buildPipelineSummary(deals), deals };
      } else if (fn === "recordDeptSignOff") {
        const k = payload.issueKey || "DEAL-1";
        const prev = signOffStore.get(k) || {};
        const d = String(payload.department || "").toLowerCase();
        signOffStore.set(k, {
          financeApproved: d === "finance" ? !prev.financeApproved : Boolean(prev.financeApproved),
          legalApproved: d === "legal" ? !prev.legalApproved : Boolean(prev.legalApproved),
          infosecApproved: d === "infosec" ? !prev.infosecApproved : Boolean(prev.infosecApproved),
          updatedBy: "이주한",
          updatedAt: new Date().toISOString(),
        });
        out = assess(k);
      } else if (fn === "postDealMemo") {
        const a = assess(payload.issueKey || "DEAL-1");
        out = { ok: true, verdict: a.verdict, score: a.score };
      } else if (fn === "createConfluenceBrief") {
        out = { ok: true, title: `DealDesk Approval Brief — ${payload.issueKey || "DEAL-1"}` };
      }
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify(out));
    });
    return;
  }
  if (u.pathname === "/panel") {
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    res.end(buildSurfaceHtml("panel", u.searchParams.get("issue") || "DEAL-1"));
    return;
  }
  res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
  res.end(buildSurfaceHtml("console"));
});

const port = Number(process.env.PORT || 3120);
server.listen(port, "127.0.0.1", () => console.log(`DealDesk preview listening on http://127.0.0.1:${port}`));
