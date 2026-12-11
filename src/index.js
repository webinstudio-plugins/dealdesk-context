import * as ResolverPkg from "@forge/resolver";
import * as ForgeApiPkg from "@forge/api";
import * as ForgeKvsPkg from "@forge/kvs";
import {
  buildConfluenceApprovalHtml,
  buildDealMemoAdf,
  buildPipelineSummary,
  buildSearchKeywords,
  evaluateDealContext,
} from "./engine.js";

const Resolver =
  typeof ResolverPkg?.default === "function"
    ? ResolverPkg.default
    : typeof ResolverPkg?.default?.default === "function"
      ? ResolverPkg.default.default
      : ResolverPkg;
const api = ForgeApiPkg?.default?.asUser
  ? ForgeApiPkg.default
  : ForgeApiPkg?.default?.default?.asUser
    ? ForgeApiPkg.default.default
    : ForgeApiPkg;
const route = ForgeApiPkg?.route || ForgeApiPkg?.default?.route;
const kvs = ForgeKvsPkg?.kvs || ForgeKvsPkg?.default?.kvs || ForgeKvsPkg?.default;

const resolver = new Resolver();

async function fetchJiraIssue(issueKey) {
  const fields = "summary,description,status,assignee,priority,labels,issuelinks,comment,project";
  const res = await api
    .asUser()
    .requestJira(route`/rest/api/3/issue/${issueKey}?fields=${fields}`, {
      headers: { Accept: "application/json" },
    });
  if (!res.ok) {
    throw new Error(`Jira issue ${issueKey} lookup failed (${res.status})`);
  }
  return res.json();
}

async function searchConfluenceContracts(keywords = []) {
  if (!keywords.length) return [];
  const terms = keywords
    .slice(0, 4)
    .map((k) => `text ~ "${String(k).replace(/"/g, "")}"`)
    .join(" OR ");
  const cql = `type = page AND (${terms}) ORDER BY lastmodified DESC`;
  try {
    const res = await api
      .asUser()
      .requestConfluence(route`/wiki/rest/api/search?cql=${cql}&limit=6`, {
        headers: { Accept: "application/json" },
      });
    if (!res.ok) return [];
    const data = await res.json();
    return (data.results || []).map((r) => ({
      id: r.content?.id || "",
      title: r.content?.title || r.title || "Confluence Document",
      space: r.content?.space?.name || r.resultGlobalContainer?.title || "Workspace",
      url: r.url ? `/wiki${r.url}` : "",
      lastModified: r.lastModified || "",
    }));
  } catch {
    return [];
  }
}

async function loadSignOff(issueKey) {
  try {
    return (await kvs.get(`dealdesk:signoff:${issueKey}`)) || null;
  } catch {
    return null;
  }
}

async function getCurrentUserName() {
  try {
    const res = await api.asUser().requestJira(route`/rest/api/3/myself`);
    if (res.ok) {
      const me = await res.json();
      return me.displayName || "Business Approver";
    }
  } catch {
    // ignore
  }
  return "Business Approver";
}

async function assessSingleDeal(issueKey) {
  const issue = await fetchJiraIssue(issueKey);
  const keywords = buildSearchKeywords(issue.fields?.summary, issue.fields?.labels);
  const [confluenceDocs, signOffRecord] = await Promise.all([
    searchConfluenceContracts(keywords),
    loadSignOff(issueKey),
  ]);
  return evaluateDealContext({ issue, confluenceDocs, signOffRecord });
}

async function auditProjectDeals(projectKey) {
  const jql = `project = "${String(projectKey).replace(/"/g, "")}" ORDER BY updated DESC`;
  const res = await api
    .asUser()
    .requestJira(
      route`/rest/api/3/search/jql?jql=${jql}&maxResults=25&fields=summary,description,status,assignee,priority,labels,issuelinks,comment,project`,
      { headers: { Accept: "application/json" } }
    );
  if (!res.ok) {
    throw new Error(`Jira project ${projectKey} search failed (${res.status})`);
  }
  const data = await res.json();
  const issues = data.issues || [];
  const assessments = [];
  for (const issue of issues) {
    const keywords = buildSearchKeywords(issue.fields?.summary, issue.fields?.labels);
    const [confluenceDocs, signOffRecord] = await Promise.all([
      searchConfluenceContracts(keywords),
      loadSignOff(issue.key),
    ]);
    assessments.push(evaluateDealContext({ issue, confluenceDocs, signOffRecord }));
  }
  const summary = buildPipelineSummary(assessments);
  return { projectKey, summary, deals: assessments };
}

// Forge Custom UI Resolvers
resolver.define("getDealAssessment", async ({ payload, context }) => {
  const issueKey = payload?.issueKey || context?.extension?.issue?.key;
  if (!issueKey) throw new Error("Missing Jira issueKey in panel context.");
  return assessSingleDeal(issueKey);
});

resolver.define("getPipelineOverview", async ({ payload, context }) => {
  const projectKey = payload?.projectKey || context?.extension?.project?.key;
  if (!projectKey) throw new Error("Missing Jira projectKey in console context.");
  return auditProjectDeals(projectKey);
});

resolver.define("recordDeptSignOff", async ({ payload, context }) => {
  const issueKey = payload?.issueKey || context?.extension?.issue?.key;
  const dept = String(payload?.department || "").toLowerCase();
  if (!issueKey) throw new Error("Missing Jira issueKey.");
  const existing = (await loadSignOff(issueKey)) || {};
  const actor = await getCurrentUserName();
  const updated = {
    financeApproved: dept === "finance" ? !existing.financeApproved : Boolean(existing.financeApproved),
    legalApproved: dept === "legal" ? !existing.legalApproved : Boolean(existing.legalApproved),
    infosecApproved: dept === "infosec" ? !existing.infosecApproved : Boolean(existing.infosecApproved),
    updatedBy: actor,
    updatedAt: new Date().toISOString(),
  };
  await kvs.set(`dealdesk:signoff:${issueKey}`, updated);
  return assessSingleDeal(issueKey);
});

resolver.define("postDealMemo", async ({ payload, context }) => {
  const issueKey = payload?.issueKey || context?.extension?.issue?.key;
  const approverNote = String(payload?.approverNote || "").trim();
  const assessment = await assessSingleDeal(issueKey);
  const body = buildDealMemoAdf(assessment, approverNote);
  const res = await api.asUser().requestJira(route`/rest/api/3/issue/${issueKey}/comment`, {
    method: "POST",
    headers: { Accept: "application/json", "Content-Type": "application/json" },
    body: JSON.stringify({ body }),
  });
  if (!res.ok) throw new Error(`Failed to post Jira memo (${res.status})`);
  await kvs.set(`dealdesk:lastmemo:${issueKey}`, {
    verdict: assessment.verdict,
    score: assessment.score,
    postedAt: new Date().toISOString(),
  });
  return { ok: true, verdict: assessment.verdict, score: assessment.score };
});

resolver.define("createConfluenceBrief", async ({ payload, context }) => {
  const issueKey = payload?.issueKey || context?.extension?.issue?.key;
  const assessment = await assessSingleDeal(issueKey);
  const spacesRes = await api.asUser().requestConfluence(route`/wiki/api/v2/spaces?limit=5`, {
    headers: { Accept: "application/json" },
  });
  if (!spacesRes.ok) throw new Error(`Confluence spaces lookup failed (${spacesRes.status})`);
  const spaces = (await spacesRes.json()).results || [];
  if (!spaces.length) throw new Error("No accessible Confluence space found.");
  const spaceId = spaces[0].id;
  const title = `DealDesk Approval Brief — ${assessment.issueKey} (${new Date().toISOString().slice(0, 16).replace("T", " ")})`;
  const createRes = await api.asUser().requestConfluence(route`/wiki/api/v2/pages`, {
    method: "POST",
    headers: { Accept: "application/json", "Content-Type": "application/json" },
    body: JSON.stringify({
      spaceId,
      status: "current",
      title,
      body: {
        representation: "storage",
        value: buildConfluenceApprovalHtml(assessment),
      },
    }),
  });
  if (!createRes.ok) throw new Error(`Confluence page creation failed (${createRes.status})`);
  const page = await createRes.json();
  return { ok: true, title: page.title, pageId: page.id, url: page._links?.webui ? `/wiki${page._links.webui}` : "" };
});

export const handler = resolver.getDefinitions();

// Rovo Agent & Atlassian MCP Tool Action Handlers
export async function assessDealAction(payload) {
  const issueKey = String(payload?.issueKey || "").trim().toUpperCase();
  if (!issueKey) return { error: "issueKey is required (e.g. DEAL-1)." };
  return assessSingleDeal(issueKey);
}

export async function auditPipelineAction(payload) {
  const projectKey = String(payload?.projectKey || "").trim().toUpperCase();
  if (!projectKey) return { error: "projectKey is required (e.g. DEAL)." };
  return auditProjectDeals(projectKey);
}

export async function discoverContractsAction(payload) {
  const query = String(payload?.query || "").trim();
  if (!query) return { error: "query is required." };
  const keywords = buildSearchKeywords(query, [query]);
  const docs = await searchConfluenceContracts(keywords.length ? keywords : [query]);
  return { query, count: docs.length, documents: docs };
}

export async function publishMemoAction(payload) {
  const issueKey = String(payload?.issueKey || "").trim().toUpperCase();
  if (!issueKey) return { error: "issueKey is required." };
  const assessment = await assessSingleDeal(issueKey);
  const body = buildDealMemoAdf(assessment, String(payload?.approverNote || ""));
  const res = await api.asUser().requestJira(route`/rest/api/3/issue/${issueKey}/comment`, {
    method: "POST",
    headers: { Accept: "application/json", "Content-Type": "application/json" },
    body: JSON.stringify({ body }),
  });
  if (!res.ok) return { error: `Failed to post Deal Desk memo (${res.status})` };
  return { ok: true, issueKey, verdict: assessment.verdict, score: assessment.score };
}
