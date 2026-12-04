// DealDesk Context — Deterministic Business Operations, Legal & Finance Governance Engine
// Zero external dependencies; runs natively inside Atlassian Forge nodejs24.x runtime.

export function extractAdfText(node) {
  if (!node) return "";
  if (typeof node === "string") return node;
  if (Array.isArray(node)) return node.map(extractAdfText).join(" ");
  if (node.type === "text" && typeof node.text === "string") return node.text;
  if (Array.isArray(node.content)) return node.content.map(extractAdfText).join(" ");
  return "";
}

export function parseDealFinancials(summary = "", description = "", labels = []) {
  const combined = `${summary} ${description} ${(labels || []).join(" ")}`;

  // Extract ACV / Contract Value (e.g. $240k, $1.2M, $185,000, ACV 150000)
  let acvUsd = 0;
  const millionMatch = combined.match(/\$\s*(\d+(?:\.\d+)?)\s*m\b/i);
  const kMatch = combined.match(/\$\s*(\d+(?:\.\d+)?)\s*k\b/i);
  const exactMatch = combined.match(/\$\s*(\d{2,3}(?:,\d{3})+|\d{4,7})\b/);
  if (millionMatch) acvUsd = Math.round(Number(millionMatch[1]) * 1_000_000);
  else if (kMatch) acvUsd = Math.round(Number(kMatch[1]) * 1_000);
  else if (exactMatch) acvUsd = Number(exactMatch[1].replace(/,/g, ""));

  // Extract Discount % (e.g. "24% discount", "discount: 15%", "18% off")
  let discountPct = 0;
  const discMatch =
    combined.match(/(\d{1,2}(?:\.\d+)?)\s*%\s*(?:discount|off|price\s*reduction|concession)/i) ||
    combined.match(/discount\s*[:=]?\s*(\d{1,2}(?:\.\d+)?)\s*%/i);
  if (discMatch) discountPct = Number(discMatch[1]);

  // Extract Motion
  let motion = "Enterprise Deal";
  if (/renewal|renew/i.test(combined)) motion = "Annual Renewal";
  else if (/procurement|vendor|supplier/i.test(combined)) motion = "Vendor Procurement";
  else if (/expansion|upsell|upgrade/i.test(combined)) motion = "Account Expansion";
  else if (/msa|master\s*agreement|new\s*logo/i.test(combined)) motion = "New Logo MSA";

  // Extract Term
  const termMatch = combined.match(/(\d+)\s*[- ]?(years?|yrs?|months?|mos?)\b/i);
  const termLabel = termMatch
    ? `${termMatch[1]}-${/year|yr/i.test(termMatch[2]) ? "Year" : "Month"}`
    : "1-Year";

  return { acvUsd, discountPct, motion, termLabel };
}

export function buildSearchKeywords(summary = "", labels = []) {
  const stop = new Set([
    "the", "and", "for", "with", "from", "into", "that", "this", "deal", "renewal",
    "annual", "enterprise", "agreement", "contract", "approval", "request", "review",
    "vendor", "onboarding", "multi", "year", "discount", "redline", "corp", "inc", "llc",
  ]);
  const tokens = `${summary} ${(labels || []).join(" ")}`
    .replace(/[^a-zA-Z0-9\s-]/g, " ")
    .split(/\s+/)
    .map((w) => w.trim())
    .filter((w) => w.length >= 3 && !/^\d+[km]?$/i.test(w) && !stop.has(w.toLowerCase()));
  return [...new Set(tokens)].slice(0, 6);
}

export function evaluateDealContext({
  issue,
  confluenceDocs = [],
  signOffRecord = null,
}) {
  const fields = issue?.fields || {};
  const key = issue?.key || "DEAL-0";
  const summary = String(fields.summary || "Untitled Business Deal");
  const description = extractAdfText(fields.description);
  const labels = (fields.labels || []).map((l) => String(l));
  const labelsLower = labels.map((l) => l.toLowerCase());
  const commentsText = (fields.comment?.comments || [])
    .map((c) => extractAdfText(c.body))
    .join(" ");
  const fullText = `${summary} ${description} ${commentsText} ${labels.join(" ")}`;

  const financials = parseDealFinancials(summary, `${description} ${commentsText}`, labels);

  // Extract open blocking Jira issue links
  const openBlockers = [];
  for (const link of fields.issuelinks || []) {
    const inward = link.inwardIssue;
    const typeInward = String(link.type?.inward || "").toLowerCase();
    if (inward && typeInward.includes("blocked")) {
      const cat = String(inward.fields?.status?.statusCategory?.key || "").toLowerCase();
      if (cat !== "done") {
        openBlockers.push({
          key: inward.key,
          summary: inward.fields?.summary || "Blocking approval task",
          status: inward.fields?.status?.name || "Open",
        });
      }
    }
  }

  const hasFinanceSignOff =
    Boolean(signOffRecord?.financeApproved) ||
    labelsLower.includes("finance-approved") ||
    labelsLower.includes("cfo-approved") ||
    /cfo\s+approved|finance\s+approved|margin\s+approved|vp\s+finance\s+sign[- ]?off/i.test(fullText);

  const hasLegalSignOff =
    Boolean(signOffRecord?.legalApproved) ||
    labelsLower.includes("legal-approved") ||
    labelsLower.includes("msa-cleared") ||
    /legal\s+approved|msa\s+cleared|redlines?\s+resolved|counsel\s+approved/i.test(fullText);

  const hasInfoSecSignOff =
    Boolean(signOffRecord?.infosecApproved) ||
    labelsLower.includes("infosec-approved") ||
    labelsLower.includes("soc2-cleared") ||
    /soc\s*2\s*(type\s*ii)?\s*(verified|cleared|approved)|infosec\s+approved|security\s+questionnaire\s+passed|dpa\s+signed/i.test(
      fullText
    );

  // Classify Confluence context docs
  const legalDocs = confluenceDocs.filter((d) => /msa|dpa|redline|legal|sla|contract|master/i.test(d.title || ""));
  const policyDocs = confluenceDocs.filter((d) => /pricing|discount|margin|policy|finance|approval/i.test(d.title || ""));
  const secDocs = confluenceDocs.filter((d) => /soc2|soc\s*2|infosec|security|privacy|gdpr|iso/i.test(d.title || ""));

  const gates = [];

  // Pillar 1: Commercial & Margin Guardrail (25 pts)
  const needsExecDiscount = financials.discountPct > 20 || financials.acvUsd >= 200_000;
  let commercialScore = 25;
  let commercialStatus = "PASS";
  let commercialHardHold = false;
  let commercialDetail = `Standard commercial terms (${financials.discountPct}% discount, ${formatUsd(financials.acvUsd)} ACV).`;
  if (needsExecDiscount && !hasFinanceSignOff) {
    commercialScore = financials.discountPct > 20 ? 5 : 14;
    commercialStatus = financials.discountPct > 20 ? "HOLD" : "WARN";
    commercialHardHold = financials.discountPct > 20;
    commercialDetail =
      financials.discountPct > 20
        ? `Discount ${financials.discountPct}% exceeds 20% standard floor — CFO / VP Finance approval required.`
        : `High-value contract (${formatUsd(financials.acvUsd)} ACV) requires Finance Desk verification.`;
  } else if (needsExecDiscount && hasFinanceSignOff) {
    commercialDetail = `Finance Desk sign-off verified for ${formatUsd(financials.acvUsd)} ACV (${financials.discountPct}% discount).`;
  }
  gates.push({
    id: "commercial",
    name: "Commercial & Margin Guardrail",
    department: "Finance",
    weight: 25,
    score: commercialScore,
    status: commercialStatus,
    hardHold: commercialHardHold,
    detail: commercialDetail,
  });

  // Pillar 2: Legal & MSA/DPA Alignment (25 pts)
  const hasOpenRedline =
    /redline|liability\s+cap|indemnity|non-standard\s+clause|legal\s+review\s+pending/i.test(fullText) && !hasLegalSignOff;
  let legalScore = 25;
  let legalStatus = "PASS";
  let legalHardHold = false;
  let legalDetail = legalDocs.length
    ? `${legalDocs.length} Confluence contract/MSA doc(s) verified and Legal terms aligned.`
    : "Standard contract terms with no unresolved legal redlines.";
  if (hasOpenRedline) {
    legalScore = 6;
    legalStatus = "HOLD";
    legalHardHold = true;
    legalDetail = "Unresolved MSA / DPA redline or liability cap exception pending Legal Counsel sign-off.";
  } else if (!hasLegalSignOff && !legalDocs.length && financials.acvUsd >= 100_000) {
    legalScore = 15;
    legalStatus = "WARN";
    legalDetail = "No linked Confluence MSA/DPA brief found for >$100k contract.";
  }
  gates.push({
    id: "legal",
    name: "Legal & MSA/DPA Alignment",
    department: "Legal",
    weight: 25,
    score: legalScore,
    status: legalStatus,
    hardHold: legalHardHold,
    detail: legalDetail,
  });

  // Pillar 3: InfoSec & Privacy Clearance (20 pts)
  const needsInfoSec = /dpa|gdpr|hipaa|soc\s*2|pii|security|procurement|vendor|enterprise/i.test(fullText);
  let infosecScore = 20;
  let infosecStatus = "PASS";
  let infosecDetail = hasInfoSecSignOff
    ? "SOC2 / DPA privacy & InfoSec clearance confirmed."
    : secDocs.length
    ? `Matched ${secDocs.length} Confluence InfoSec/SOC2 doc(s).`
    : "No sensitive data processing exceptions flagged.";
  if (needsInfoSec && !hasInfoSecSignOff && !secDocs.length) {
    infosecScore = 8;
    infosecStatus = "WARN";
    infosecDetail = "InfoSec / SOC2 or DPA clearance not yet documented on ticket or Confluence.";
  } else if (needsInfoSec && !hasInfoSecSignOff && secDocs.length) {
    infosecScore = 16;
    infosecStatus = "PASS";
    infosecDetail = `Confluence SOC2/InfoSec brief found (${secDocs[0].title}); ready for final sign-off.`;
  }
  gates.push({
    id: "infosec",
    name: "InfoSec & Privacy Clearance",
    department: "InfoSec",
    weight: 20,
    score: infosecScore,
    status: infosecStatus,
    hardHold: false,
    detail: infosecDetail,
  });

  // Pillar 4: Cross-Department Blockers (15 pts)
  let blockerScore = 15;
  let blockerStatus = "PASS";
  let blockerHardHold = false;
  let blockerDetail = "Zero unresolved blocking tasks across Legal, Finance, or Procurement.";
  if (openBlockers.length > 0) {
    blockerScore = 0;
    blockerStatus = "HOLD";
    blockerHardHold = true;
    blockerDetail = `${openBlockers.length} open blocking ticket(s): ${openBlockers.map((b) => b.key).join(", ")}.`;
  }
  gates.push({
    id: "blockers",
    name: "Stakeholder & Blocker Sign-off",
    department: "Procurement",
    weight: 15,
    score: blockerScore,
    status: blockerStatus,
    hardHold: blockerHardHold,
    detail: blockerDetail,
  });

  // Pillar 5: Executive & Policy Context (15 pts)
  const hasClosePlan = /close\s*date|q[1-4]|target\s*sign|executive\s*sponsor|signature|payment\s*terms|net\s*30|net\s*45/i.test(
    fullText
  );
  let contextScore = 6;
  if (hasClosePlan) contextScore += 5;
  if (confluenceDocs.length > 0 || policyDocs.length > 0) contextScore += 4;
  const contextStatus = contextScore >= 13 ? "PASS" : "WARN";
  const contextDetail =
    contextScore >= 13
      ? `Close timeline & ${confluenceDocs.length} Confluence commercial/policy reference(s) connected.`
      : "Add payment terms / target close date or link Confluence pricing policy for executive review.";
  gates.push({
    id: "context",
    name: "Executive & Policy Context",
    department: "Sales Ops",
    weight: 15,
    score: contextScore,
    status: contextStatus,
    hardHold: false,
    detail: contextDetail,
  });

  const score = Math.max(0, Math.min(100, gates.reduce((acc, g) => acc + g.score, 0)));
  const hardHolds = gates.filter((g) => g.hardHold);
  let verdict = "APPROVE";
  if (hardHolds.length > 0 || score < 55) verdict = "HOLD";
  else if (score < 80) verdict = "ESCALATE";

  const worstGate = [...gates].sort((a, b) => a.score / a.weight - b.score / b.weight)[0];
  const primaryBottleneck = verdict === "APPROVE" ? "Ready to Sign" : worstGate?.department || "Finance";

  const recommendations = [];
  for (const g of gates) {
    if (g.status !== "PASS") {
      recommendations.push(`[${g.department}] ${g.detail}`);
    }
  }
  if (!recommendations.length) {
    recommendations.push("All 5 Deal Desk governance pillars cleared — ready for DocuSign / executive signature.");
  }

  return {
    issueKey: key,
    summary,
    status: fields.status?.name || "In Review",
    assignee: fields.assignee?.displayName || "Unassigned",
    priority: fields.priority?.name || "Medium",
    labels,
    financials,
    score,
    verdict,
    primaryBottleneck,
    hardHoldCount: hardHolds.length,
    openBlockers,
    confluenceDocs,
    signOffRecord: {
      financeApproved: hasFinanceSignOff,
      legalApproved: hasLegalSignOff,
      infosecApproved: hasInfoSecSignOff,
      updatedBy: signOffRecord?.updatedBy || null,
      updatedAt: signOffRecord?.updatedAt || null,
    },
    gates,
    recommendations,
    evaluatedAt: new Date().toISOString(),
  };
}

export function formatUsd(amount) {
  const n = Number(amount || 0);
  if (!n) return "$0";
  if (n >= 1_000_000) return `$${(n / 1_000_000).toFixed(2)}M`;
  if (n >= 1_000) return `$${Math.round(n / 1_000).toLocaleString("en-US")}K`;
  return `$${n.toLocaleString("en-US")}`;
}

export function buildPipelineSummary(assessments = []) {
  let totalAcv = 0;
  let acvAtRisk = 0;
  let approveCount = 0;
  let escalateCount = 0;
  let holdCount = 0;
  const bottlenecks = { Finance: 0, Legal: 0, InfoSec: 0, Procurement: 0, "Sales Ops": 0 };

  for (const a of assessments) {
    const acv = Number(a.financials?.acvUsd || 0);
    totalAcv += acv;
    if (a.verdict === "APPROVE") approveCount += 1;
    else if (a.verdict === "ESCALATE") {
      escalateCount += 1;
      acvAtRisk += acv;
    } else {
      holdCount += 1;
      acvAtRisk += acv;
    }
    if (a.primaryBottleneck && bottlenecks[a.primaryBottleneck] !== undefined) {
      bottlenecks[a.primaryBottleneck] += 1;
    }
  }

  const avgScore = assessments.length
    ? Math.round(assessments.reduce((sum, a) => sum + a.score, 0) / assessments.length)
    : 0;

  return {
    totalDeals: assessments.length,
    avgScore,
    totalAcv,
    acvAtRisk,
    approveCount,
    escalateCount,
    holdCount,
    bottlenecks,
  };
}

export function buildDealMemoAdf(assessment, approverNote = "") {
  const lines = [
    `Verdict: ${assessment.verdict} (${assessment.score}/100) | ACV: ${formatUsd(assessment.financials.acvUsd)} | Discount: ${assessment.financials.discountPct}% | Bottleneck: ${assessment.primaryBottleneck}`,
    ...assessment.gates.map((g) => `• ${g.name} [${g.status} ${g.score}/${g.weight}]: ${g.detail}`),
    ...(approverNote ? [`Approver Note: ${approverNote}`] : []),
  ];

  return {
    type: "doc",
    version: 1,
    content: [
      {
        type: "heading",
        attrs: { level: 3 },
        content: [{ type: "text", text: `DealDesk Executive Approval Memo — ${assessment.issueKey}` }],
      },
      ...lines.map((text) => ({
        type: "paragraph",
        content: [{ type: "text", text }],
      })),
    ],
  };
}

export function buildConfluenceApprovalHtml(assessment) {
  const esc = (s) =>
    String(s || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;");
  const rows = assessment.gates
    .map(
      (g) =>
        `<tr><td><strong>${esc(g.name)}</strong></td><td>${esc(g.department)}</td><td>${esc(g.status)} (${g.score}/${g.weight})</td><td>${esc(g.detail)}</td></tr>`
    )
    .join("");
  return `<h2>DealDesk Approval Brief — ${esc(assessment.issueKey)}: ${esc(assessment.summary)}</h2>
<p><strong>Verdict:</strong> ${esc(assessment.verdict)} (${assessment.score}/100) | <strong>ACV:</strong> ${esc(formatUsd(assessment.financials.acvUsd))} | <strong>Discount:</strong> ${assessment.financials.discountPct}% | <strong>Primary Bottleneck:</strong> ${esc(assessment.primaryBottleneck)}</p>
<table><tbody><tr><th>Governance Pillar</th><th>Owner</th><th>Score</th><th>Assessment</th></tr>${rows}</tbody></table>
<h3>Next Required Approvals</h3>
<ul>${assessment.recommendations.map((r) => `<li>${esc(r)}</li>`).join("")}</ul>`;
}
