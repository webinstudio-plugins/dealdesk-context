import { invoke } from "@forge/bridge";

const root = document.getElementById("root");
let state = { data: null, loading: true, busy: false, toast: "", error: "" };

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
    root.innerHTML = `<div class="dd-loading">Evaluating DealDesk commercial, legal &amp; Confluence context...</div>`;
    return;
  }
  if (state.error) {
    root.innerHTML = `<div class="dd-error">${esc(state.error)}</div>`;
    return;
  }
  const d = state.data;
  const s = d.signOffRecord || {};

  root.innerHTML = `
    <div class="dd-hero">
      <div class="dd-hero-left">
        <div class="dd-eyebrow">DealDesk Business Governance · ${esc(d.financials?.motion || "Enterprise Deal")}</div>
        <div class="dd-title-row">
          <span class="dd-verdict ${esc(d.verdict)}">${esc(d.verdict)}</span>
          <strong>${esc(d.issueKey)}</strong>
          <span>Bottleneck: <strong>${esc(d.primaryBottleneck)}</strong></span>
        </div>
        <div class="dd-metrics">
          <span>ACV: <strong>${esc(fmtUsd(d.financials?.acvUsd))}</strong></span>
          <span>Discount: <strong>${esc(d.financials?.discountPct || 0)}%</strong></span>
          <span>Term: <strong>${esc(d.financials?.termLabel || "1-Year")}</strong></span>
          <span>Confluence Docs: <strong>${(d.confluenceDocs || []).length}</strong></span>
        </div>
      </div>
      <div class="dd-score-ring">
        <div class="dd-score-num">${d.score}</div>
        <div class="dd-score-sub">/ 100</div>
      </div>
    </div>

    ${state.toast ? `<div class="dd-toast">${esc(state.toast)}</div>` : ""}

    <div class="dd-card">
      <div class="dd-section-head">
        <span>5 Commercial &amp; Legal Governance Pillars</span>
        <span>${d.hardHoldCount ? `${d.hardHoldCount} Hard Hold(s)` : "No Hard Holds"}</span>
      </div>
      <div class="dd-gate-list">
        ${(d.gates || [])
          .map(
            (g) => `
          <div class="dd-gate">
            <div class="dd-gate-name">${esc(g.name)} <span class="dd-dept">${esc(g.department)}</span></div>
            <span class="dd-pill ${esc(g.status)}">${esc(g.status)} · ${g.score}/${g.weight}</span>
            <div class="dd-gate-detail">${esc(g.detail)}</div>
          </div>`
          )
          .join("")}
      </div>
    </div>

    <div class="dd-card">
      <div class="dd-section-head">
        <span>Cross-Department Approvals (Forge KVS Audit Trail)</span>
        <span>${s.updatedBy ? `Last: ${esc(s.updatedBy)}` : "Click to toggle"}</span>
      </div>
      <div class="dd-signoff-row">
        <button class="dd-btn ${s.financeApproved ? "active" : ""}" data-dept="finance" ${state.busy ? "disabled" : ""}>
          ${s.financeApproved ? "✓ Finance Approved" : "+ Finance Sign-Off"}
        </button>
        <button class="dd-btn ${s.legalApproved ? "active" : ""}" data-dept="legal" ${state.busy ? "disabled" : ""}>
          ${s.legalApproved ? "✓ Legal MSA Cleared" : "+ Legal Sign-Off"}
        </button>
        <button class="dd-btn ${s.infosecApproved ? "active" : ""}" data-dept="infosec" ${state.busy ? "disabled" : ""}>
          ${s.infosecApproved ? "✓ InfoSec / DPA Cleared" : "+ InfoSec Sign-Off"}
        </button>
      </div>
    </div>

    <div class="dd-card">
      <div class="dd-section-head">
        <span>Connected Confluence Contracts &amp; Policies</span>
        <span>Auto-discovered via CQL</span>
      </div>
      <div class="dd-docs">
        ${
          (d.confluenceDocs || []).length
            ? d.confluenceDocs
                .map(
                  (doc) => `
                <div class="dd-doc-item">
                  <span class="dd-doc-title">${esc(doc.title)}</span>
                  <span class="dd-doc-space">${esc(doc.space)}</span>
                </div>`
                )
                .join("")
            : `<div class="dd-gate-detail">No matching MSA, DPA, or pricing policy pages discovered yet.</div>`
        }
      </div>
    </div>

    <div class="dd-actions">
      <button class="dd-btn primary" id="btn-memo" ${state.busy ? "disabled" : ""}>Post Executive Deal Memo</button>
      <button class="dd-btn" id="btn-brief" ${state.busy ? "disabled" : ""}>Create Confluence Approval Brief</button>
      <button class="dd-btn" id="btn-refresh" ${state.busy ? "disabled" : ""}>Refresh</button>
    </div>
  `;

  root.querySelectorAll("[data-dept]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      state.busy = true;
      state.toast = "";
      render();
      try {
        state.data = await invoke("recordDeptSignOff", { department: btn.dataset.dept });
        state.toast = `Updated ${btn.dataset.dept.toUpperCase()} approval in Forge storage — new verdict: ${state.data.verdict} (${state.data.score}/100).`;
      } catch (e) {
        state.error = e.message || String(e);
      } finally {
        state.busy = false;
        render();
      }
    });
  });

  document.getElementById("btn-memo")?.addEventListener("click", async () => {
    state.busy = true;
    render();
    try {
      const res = await invoke("postDealMemo", {});
      state.toast = `Posted Executive Deal Memo to Jira (${res.verdict} · ${res.score}/100).`;
    } catch (e) {
      state.error = e.message || String(e);
    } finally {
      state.busy = false;
      render();
    }
  });

  document.getElementById("btn-brief")?.addEventListener("click", async () => {
    state.busy = true;
    render();
    try {
      const res = await invoke("createConfluenceBrief", {});
      state.toast = `Published Confluence page: ${res.title}`;
    } catch (e) {
      state.error = e.message || String(e);
    } finally {
      state.busy = false;
      render();
    }
  });

  document.getElementById("btn-refresh")?.addEventListener("click", load);
}

async function load() {
  state.loading = true;
  state.error = "";
  render();
  try {
    state.data = await invoke("getDealAssessment", {});
  } catch (e) {
    state.error = e.message || String(e);
  } finally {
    state.loading = false;
    render();
  }
}

load();
