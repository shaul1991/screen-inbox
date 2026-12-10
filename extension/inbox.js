let currentFilter = "all";

async function getReports() {
  const { reports = [] } = await chrome.storage.local.get("reports");
  return Array.isArray(reports) ? reports : [];
}

async function setReports(reports) {
  await chrome.storage.local.set({ reports });
}

function downloadFile(filename, content, mime) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function buildEml(r) {
  const esc = (s) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const html = `<!doctype html><html lang="ko"><head><meta charset="utf-8"></head><body style="font-family:sans-serif;padding:20px;">
    <h2>[UI/UX 건의] ${esc(r.feedback.title)}</h2>
    <p><strong>제보자:</strong> ${esc(r.source.reporter_name)} (${esc(r.source.reporter_role || "other")})</p>
    <p><strong>대상 URL:</strong> <a href="${esc(r.target.url)}">${esc(r.target.url)}</a></p>
    <p><strong>DOM 셀렉터:</strong> <code>${esc(r.technical_context?.dom_selector || "-")}</code></p>
    <p style="background:#f3f4f6;padding:12px;border-radius:8px;white-space:pre-wrap;">${esc(r.feedback.description)}</p>
    <img src="${r.screenshots.annotated}" style="max-width:100%;border:1px solid #ccc;border-radius:8px;" />
  </body></html>`;
  const b64Html = btoa(unescape(encodeURIComponent(html)));
  const b64Subj = btoa(unescape(encodeURIComponent(`[UI/UX 건의] ${r.feedback.title}`)));
  const boundary = "----=_ScreenInbox_" + Date.now();
  return [
    "From: screen-inbox@local",
    "To: ux-team@example.com",
    `Subject: =?UTF-8?B?${b64Subj}?=`,
    "MIME-Version: 1.0",
    `Content-Type: multipart/alternative; boundary="${boundary}"`,
    "",
    `--${boundary}`,
    'Content-Type: text/html; charset="UTF-8"',
    "Content-Transfer-Encoding: base64",
    "",
    b64Html,
    "",
    `--${boundary}--`,
    "",
  ].join("\r\n");
}

function copyAiPrompt(r) {
  const prompt = [
    "[screen-inbox UI/UX 건의]",
    `ID: ${r.id}`,
    `제목: ${r.feedback.title}`,
    `유형/중요도: ${r.feedback.category} / ${r.feedback.severity || "medium"}`,
    `내용: ${r.feedback.description}`,
    `대상 URL: ${r.target.url}`,
    `DOM 셀렉터: ${r.technical_context?.dom_selector || "-"}`,
    `요소 텍스트: ${r.technical_context?.element_text || "-"}`,
    "위 내용을 바탕으로 원인을 분석하고 수정안(코드 diff)을 제안해 주세요.",
  ].join("\n");
  navigator.clipboard.writeText(prompt).then(() => alert("로컬 AI(claude/codex/agy)용 프롬프트를 복사했습니다!"));
}

async function updateTriage(id, status) {
  const reports = await getReports();
  const item = reports.find((x) => x.id === id);
  if (!item) return;
  item.triage_status = status;
  item.triage_updated_at = new Date().toISOString();
  await setReports(reports);
  render();
}

async function deleteReport(id) {
  const reports = (await getReports()).filter((x) => x.id !== id);
  await setReports(reports);
  render();
}

async function render() {
  let reports = await getReports();
  if (currentFilter !== "all") {
    reports = reports.filter((r) => r.triage_status === currentFilter);
  }
  const root = document.getElementById("list");
  if (reports.length === 0) {
    root.className = "";
    root.innerHTML = `<div class="empty">저장된 건의가 없습니다.<br><br>아무 웹 페이지에서 <strong>screen-inbox</strong> 확장 아이콘을 눌러 UI 요소를 클릭해 첫 제보를 저장해 보세요!</div>`;
    return;
  }
  root.className = "grid";
  root.innerHTML = "";

  for (const r of reports) {
    const card = document.createElement("article");
    card.className = "card";
    card.innerHTML = `
      <img class="thumb" src="${r.screenshots.annotated}" alt="screenshot" title="클릭해 새 탭에서 크게 보기">
      <div class="card-body">
        <div class="badges">
          <span class="b ${r.sync_status === "synced" ? "b-synced" : "b-local"}">${r.sync_status === "synced" ? "로컬+서버" : "브라우저 저장"}</span>
          <span class="b b-${r.triage_status}">${r.triage_status}</span>
          <span class="b b-hold">${r.feedback.category}</span>
        </div>
        <h2 class="title"></h2>
        <p class="desc"></p>
        <div class="meta"></div>
        <div class="actions">
          <button class="ok" data-act="accept">승인</button>
          <button data-act="hold">보류</button>
          <button class="no" data-act="reject">거절</button>
          <button data-act="eml">.eml 저장</button>
          <button data-act="json">JSON</button>
          <button data-act="prompt">AI 프롬프트</button>
          <button data-act="del">삭제</button>
        </div>
      </div>
    `;
    card.querySelector(".title").textContent = r.feedback.title;
    card.querySelector(".desc").textContent = r.feedback.description;
    card.querySelector(".meta").textContent = `${r.source.reporter_name} (${r.source.reporter_role || "other"}) · ${r.target.url}`;
    card.querySelector(".thumb").addEventListener("click", () => {
      const win = window.open();
      if (win) win.document.write(`<img src="${r.screenshots.annotated}" style="max-width:100%">`);
    });
    card.querySelector('[data-act="accept"]').addEventListener("click", () => updateTriage(r.id, "accepted"));
    card.querySelector('[data-act="hold"]').addEventListener("click", () => updateTriage(r.id, "hold"));
    card.querySelector('[data-act="reject"]').addEventListener("click", () => updateTriage(r.id, "rejected"));
    card.querySelector('[data-act="eml"]').addEventListener("click", () => downloadFile(`${r.id}.eml`, buildEml(r), "message/rfc822"));
    card.querySelector('[data-act="json"]').addEventListener("click", () => downloadFile(`${r.id}.json`, JSON.stringify(r, null, 2), "application/json"));
    card.querySelector('[data-act="prompt"]').addEventListener("click", () => copyAiPrompt(r));
    card.querySelector('[data-act="del"]').addEventListener("click", () => deleteReport(r.id));
    root.appendChild(card);
  }
}

document.querySelectorAll("#filters button").forEach((btn) => {
  btn.addEventListener("click", () => {
    currentFilter = btn.dataset.filter;
    document.querySelectorAll("#filters button").forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    render();
  });
});

document.getElementById("refresh-btn").addEventListener("click", render);
document.getElementById("export-all-btn").addEventListener("click", async () => {
  const reports = await getReports();
  downloadFile(`screen-inbox-export-${Date.now()}.json`, JSON.stringify(reports, null, 2), "application/json");
});

render();
