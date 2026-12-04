import test from "node:test";
import assert from "node:assert/strict";
import {
  parseDealFinancials,
  evaluateDealContext,
  buildPipelineSummary,
  buildDealMemoAdf,
  buildConfluenceApprovalHtml,
} from "../src/engine.js";

test("parseDealFinancials accurately extracts ACV ($K/$M/exact), discount %, motion, and contract term", () => {
  const f1 = parseDealFinancials("Acme Corp $240k Annual Renewal — 24% discount + 2-year term", "");
  assert.equal(f1.acvUsd, 240000);
  assert.equal(f1.discountPct, 24);
  assert.equal(f1.motion, "Annual Renewal");
  assert.equal(f1.termLabel, "2-Year");

  const f2 = parseDealFinancials("Global Bank $1.5M New Logo MSA Expansion", "12% off, 36 months");
  assert.equal(f2.acvUsd, 1500000);
  assert.equal(f2.discountPct, 12);
  assert.equal(f2.termLabel, "36-Month");
});

test("evaluateDealContext returns HOLD when discount > 20% and MSA redline are unapproved", () => {
  const res = evaluateDealContext({
    issue: {
      key: "DEAL-1",
      fields: {
        summary: "Acme Corp $240k Annual Renewal — 24% discount & DPA redline",
        description: "Customer requests 24% discount and non-standard liability cap redline before Q4 close.",
        labels: ["renewal", "enterprise"],
        issuelinks: [
          {
            type: { inward: "is blocked by" },
            inwardIssue: { key: "DEAL-9", fields: { summary: "Legal Liability Cap Sign-Off", status: { name: "In Progress", statusCategory: { key: "indeterminate" } } } },
          },
        ],
      },
    },
    confluenceDocs: [],
    signOffRecord: null,
  });

  assert.equal(res.verdict, "HOLD");
  assert.ok(res.score < 55);
  assert.equal(res.hardHoldCount, 3);
  assert.equal(res.openBlockers.length, 1);
});

test("evaluateDealContext returns APPROVE once Finance, Legal, and InfoSec clearances plus Confluence docs align", () => {
  const res = evaluateDealContext({
    issue: {
      key: "DEAL-2",
      fields: {
        summary: "Northstar Logistics $185k Enterprise MSA Expansion",
        description: "Standard 10% discount, Net 30 payment terms, target close date Dec 20. SOC2 Type II verified.",
        labels: ["expansion", "finance-approved", "legal-approved", "infosec-approved"],
        issuelinks: [],
      },
    },
    confluenceDocs: [
      { id: "1", title: "Northstar Logistics Enterprise MSA & SLA", space: "Legal" },
      { id: "2", title: "FY26 Enterprise Discount & Margin Policy", space: "Finance" },
    ],
    signOffRecord: { financeApproved: true, legalApproved: true, infosecApproved: true },
  });

  assert.equal(res.verdict, "APPROVE");
  assert.equal(res.score, 100);
  assert.equal(res.primaryBottleneck, "Ready to Sign");
});

test("buildPipelineSummary aggregates total ACV, ACV at risk, and departmental bottlenecks", () => {
  const d1 = evaluateDealContext({
    issue: { key: "DEAL-1", fields: { summary: "Acme $240k 24% discount redline", description: "", labels: [] } },
    confluenceDocs: [],
  });
  const d2 = evaluateDealContext({
    issue: {
      key: "DEAL-2",
      fields: { summary: "Northstar $185k Expansion", description: "Net 30 close date Q4", labels: ["finance-approved", "legal-approved", "infosec-approved"] },
    },
    confluenceDocs: [{ id: "1", title: "MSA", space: "Legal" }],
  });
  const sum = buildPipelineSummary([d1, d2]);
  assert.equal(sum.totalDeals, 2);
  assert.equal(sum.totalAcv, 425000);
  assert.equal(sum.acvAtRisk, 240000);
  assert.equal(sum.approveCount, 1);
  assert.equal(sum.holdCount, 1);

  const adf = buildDealMemoAdf(d1, "Escalate to CFO");
  assert.equal(adf.type, "doc");
  const html = buildConfluenceApprovalHtml(d2);
  assert.ok(html.includes("DEAL-2") && html.includes("APPROVE"));
});
