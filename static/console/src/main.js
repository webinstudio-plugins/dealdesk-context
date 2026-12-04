import { invoke } from "@forge/bridge";

const root = document.getElementById("root");
let state = { data: null, filter: "ALL", selectedKey: "", loading: true, busy: false, toast: "", error: "" };

function esc(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function fmtUsd(n) {
  const v = Number(n || 0);
  if (!v) return "$0";
  if (v >= 1_000_000) return `$${(v / 1_000_000).toFixed(2)}M`;
  if (v >= 1_000) return `$${Math.round(v / 1_000).toLocaleString("en-US")}K`;
  return `$${v.toLocaleString("en-US")}`;
}

function render() {
  if (state.loading) {
    root.innerHTML = `<div class="dd-loading">Auditing DealDesk revenue, legal &amp; Confluence contract pipeline...</div>`;
    return;
  }
  if (state.error) {
    root.innerHTML = `<div class="dd-loading" style="color:#b91c1c">${esc(state.error)}</div>`;
    return;
  }
  const { projectKey, summary, deals } = state.data;
  const visible = state.filter === "ALL" ? deals : deals.filter((d) => d.verdict === state.filter);
  const selected = deals.find((d) => d.issueKey === state.selectedKey) || visible[0] || deals[0] || null;
  if (selected) state.selectedKey = selected.issueKey;

  const bottlenecks = Object.entries(summary.bottlenecks || {}).filter(([, c]) => c > 0);

  root.innerHTML = `
    <div class="dd-header">
      <div>
        <div class="dd-eyebrow">DealDesk Context · Business Teams Governance · Project ${esc(projectKey)}</div>
        <h1>Executive Deal &amp; Procurement Approval Pipeline</h1>
        <div class="dd-sub">Live Jira + Confluence cross-department clearance with Rovo DealDesk Strategist &amp; Forge MCP</div>
      </div>
      <button class="dd-btn primary" id="btn-reload">Refresh Pipeline</button>
    </div>

    <div class="dd-kpis">
      <div class="dd-kpi">
        <div class="dd-kpi-label">Total Pipeline ACV</div>
        <div class="dd-kpi-val">${esc(fmtUsd(summary.totalAcv))}</div>
      </div>
      <div class="dd-kpi">
        <div class="dd-kpi-label">ACV at Approval Risk</div>
        <div class="dd-kpi-val risk">${esc(fmtUsd(summary.acvAtRisk))}</div>
      </div>
      <div class="dd-kpi">
        <div class="dd-kpi-label">Ready to Sign</div>
        <div class="dd-kpi-val good">${summary.approveCount} / ${summary.totalDeals}</div>
      </div>
      <div class="dd-kpi">
        <div class="dd-kpi-label">Avg Deal Readiness</div>
        <div class="dd-kpi-val">${summary.avgScore} / 100</div>
      </div>
    </div>

    <div class="dd-dept-strip">
      <strong>Department Bottlenecks:</strong>
      ${
        bottlenecks.length
          ? bottlenecks.map(([dept, count]) => `<span class="dd-dept-pill">${esc(dept)}: ${count} deal(s)</span>`).join("")
          : `<span class="dd-dept-pill">Zero bottlenecks — entire queue cleared</span>`
      }
    </div>

    ${state.toast ? `<div class="dd-toast">${esc(state.toast)}</div>` : ""}

    <div class="dd-bar">
      <div class="dd-chips">
        ${["ALL", "HOLD", "ESCALATE", "APPROVE"]
          .map(
            (f) => `<button class="dd-chip ${state.filter === f ? "active" : ""}" data-filter="${f}">
              ${f} (${f === "ALL" ? deals.length : deals.filter((d) => d.verdict === f).length})
            </button>`
          )
          .join("")}
      </div>
    </div>

    <div class="dd-grid">
      <div class="dd-list">
        ${visible
          .map(
            (d) => `
          <div class="dd-row ${selected?.issueKey === d.issueKey ? "selected" : ""}" data-key="${esc(d.issueKey)}">
            <div>
              <div class="dd-row-title">${esc(d.issueKey)} · ${esc(d.summary)}</div>
              <div class="dd-row-meta">
                <span><strong>${esc(fmtUsd(d.financials?.acvUsd))}</strong> ACV</span>
                <span>Discount: <strong>${d.financials?.discountPct || 0}%</strong></span>
                <span>Bottleneck: <strong>${esc(d.primaryBottleneck)}</strong></span>
                <span>Docs: ${(d.confluenceDocs || []).length}</span>
              </div>
            </div>
            <span class="dd-badge ${esc(d.verdict)}">${esc(d.verdict)} · ${d.score}</span>
          </div>`
          )
          .join("")}
      </div>

      ${
        selected
          ? `<div class="dd-inspector">
              <div style="display:flex;justify-content:space-between;align-items:center;">
                <strong>${esc(selected.issueKey)} · ${esc(selected.financials?.motion)}</strong>
                <span class="dd-badge ${esc(selected.verdict)}">${esc(selected.verdict)} · ${selected.score}/100</span>
              </div>
              <div style="font-size:15px;font-weight:700;">${esc(selected.summary)}</div>
              ${(selected.gates || [])
                .map(
                  (g) => `
                <div class="dd-gate">
                  <div class="dd-gate-top">
                    <span>${esc(g.name)} (${esc(g.department)})</span>
                    <span>${esc(g.status)} ${g.score}/${g.weight}</span>
                  </div>
                  <div style="font-size:12px;color:#51665e;">${esc(g.detail)}</div>
                </div>`
                )
                .join("")}
              <div style="display:flex;gap:8px;flex-wrap:wrap;">
                <button class="dd-btn ${selected.signOffRecord?.financeApproved ? "active" : ""}" data-sign="finance" ${state.busy ? "disabled" : ""}>Finance ✓</button>
                <button class="dd-btn ${selected.signOffRecord?.legalApproved ? "active" : ""}" data-sign="legal" ${state.busy ? "disabled" : ""}>Legal ✓</button>
                <button class="dd-btn ${selected.signOffRecord?.infosecApproved ? "active" : ""}" data-sign="infosec" ${state.busy ? "disabled" : ""}>InfoSec ✓</button>
                <button class="dd-btn primary" id="btn-memo" ${state.busy ? "disabled" : ""}>Post Memo</button>
              </div>
            </div>`
          : `<div class="dd-inspector">No deals match the current filter.</div>`
      }
    </div>
  `;

  document.getElementById("btn-reload")?.addEventListener("click", load);
  root.querySelectorAll("[data-filter]").forEach((b) => {
    b.addEventListener("click", () => {
      state.filter = b.dataset.filter;
      render();
    });
  });
  root.querySelectorAll("[data-key]").forEach((row) => {
    row.addEventListener("click", () => {
      state.selectedKey = row.dataset.key;
      render();
    });
  });
  root.querySelectorAll("[data-sign]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      if (!selected) return;
      state.busy = true;
      render();
      try {
        await invoke("recordDeptSignOff", { issueKey: selected.issueKey, department: btn.dataset.sign });
        state.toast = `Recorded ${btn.dataset.sign.toUpperCase()} approval on ${selected.issueKey}.`;
        await load();
      } catch (e) {
        state.error = e.message || String(e);
      } finally {
        state.busy = false;
        render();
      }
    });
  });
  document.getElementById("btn-memo")?.addEventListener("click", async () => {
    if (!selected) return;
    state.busy = true;
    render();
    try {
      const res = await invoke("postDealMemo", { issueKey: selected.issueKey });
      state.toast = `Posted Executive Deal Memo on ${selected.issueKey} (${res.verdict} · ${res.score}/100).`;
    } catch (e) {
      state.error = e.message || String(e);
    } finally {
      state.busy = false;
      render();
    }
  });
}

async function load() {
  state.loading = true;
  state.error = "";
  render();
  try {
    state.data = await invoke("getPipelineOverview", {});
  } catch (e) {
    state.error = e.message || String(e);
  } finally {
    state.loading = false;
    render();
  }
}

load();
