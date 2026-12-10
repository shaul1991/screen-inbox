let currentFilter = "all";

const DEFAULT_BODY_TEMPLATE = JSON.stringify(
  {
    title: "[UI/UX] {{feedback.title}}",
    description: "{{feedback.description}}\n\nURL: {{target.url}}\nSelector: {{technical_context.dom_selector}}",
  },
  null,
  2
);

async function getTaskApiConfig() {
  const { taskApiConfig = null } = await chrome.storage.local.get("taskApiConfig");
  return (
    taskApiConfig || {
      url: "",
      method: "POST",
      authType: "bearer",
      authHeader: "X-API-Key",
      token: "",
      bodyTemplate: DEFAULT_BODY_TEMPLATE,
      autoOnAccept: false,
    }
  );
}

async function saveTaskApiConfig(cfg) {
  await chrome.storage.local.set({ taskApiConfig: cfg });
}

function readApiForm() {
  return {
    url: document.getElementById("api-url").value.trim(),
    method: document.getElementById("api-method").value,
    authType: document.getElementById("api-auth-type").value,
    authHeader: document.getElementById("api-auth-header").value.trim() || "X-API-Key",
    token: document.getElementById("api-token").value.trim(),
    bodyTemplate: document.getElementById("api-body").value.trim() || DEFAULT_BODY_TEMPLATE,
    autoOnAccept: document.getElementById("api-auto-accept").checked,
  };
}

function setApiStatus(text, isErr = false) {
  const el = document.getElementById("api-status");
  el.textContent = text;
  el.className = isErr ? "status-msg err" : "status-msg";
}

async function ensureHostPermission(urlStr) {
  let originPattern;
  try {
    const u = new URL(urlStr);
    originPattern = `${u.origin}/*`;
  } catch {
    throw new Error("올바른 http(s) URL을 입력하세요.");
  }
  const has = await chrome.permissions.contains({ origins: [originPattern] });
  if (has) return true;
  const granted = await chrome.permissions.request({ origins: [originPattern] });
  if (!granted) throw new Error(`호스트 권한(${originPattern})이 거부되었습니다.`);
  return true;
}

async function dispatchTaskForReport(reportId) {
  const cfg = await getTaskApiConfig();
  if (!cfg.url) {
    document.getElementById("api-panel").classList.add("open");
    setApiStatus("먼저 Task API URL과 토큰을 설정해 주세요.", true);
    return;
  }
  try {
    await ensureHostPermission(cfg.url);
  } catch (err) {
    alert(err.message);
    return;
  }
  const res = await chrome.runtime.sendMessage({ type: "SCREEN_INBOX_DISPATCH_TASK", reportId });
  await render();
  if (res?.ok) {
    alert(`Task 생성 완료! (HTTP ${res.status})`);
  } else {
    alert(`Task 생성 실패: ${res?.error || "알 수 없는 오류"}`);
  }
}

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
  await render();

  if (status === "accepted" && !item.task_dispatch?.ok) {
    const cfg = await getTaskApiConfig();
    if (cfg.autoOnAccept && cfg.url) {
      await dispatchTaskForReport(id);
    }
  }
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
          ${r.task_dispatch ? `<span class="b ${r.task_dispatch.ok ? "b-task-ok" : "b-task-err"}" title="${(r.task_dispatch.error || "").replace(/"/g, "&quot;")}">${r.task_dispatch.ok ? `Task 생성됨 (${r.task_dispatch.status})` : `Task 실패 (${r.task_dispatch.status || "ERR"})`}</span>` : ""}
        </div>
        <h2 class="title"></h2>
        <p class="desc"></p>
        <div class="meta"></div>
        <div class="actions">
          <button class="ok" data-act="accept">승인</button>
          <button class="task" data-act="task">${r.task_dispatch?.ok ? "Task 재전송" : "Task 생성"}</button>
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
    card.querySelector('[data-act="task"]').addEventListener("click", () => dispatchTaskForReport(r.id));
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

const apiPanel = document.getElementById("api-panel");
const authTypeSel = document.getElementById("api-auth-type");
const authHeaderWrap = document.getElementById("api-header-wrap");

function syncAuthHeaderVisibility() {
  authHeaderWrap.style.display = authTypeSel.value === "header" ? "flex" : "none";
}

authTypeSel.addEventListener("change", syncAuthHeaderVisibility);

document.getElementById("toggle-api-btn").addEventListener("click", () => {
  apiPanel.classList.toggle("open");
});

document.getElementById("save-api-btn").addEventListener("click", async () => {
  const cfg = readApiForm();
  try {
    JSON.parse(cfg.bodyTemplate);
  } catch (err) {
    setApiStatus(`JSON 템플릿 문법 오류: ${err.message}`, true);
    return;
  }
  if (cfg.url) {
    try {
      await ensureHostPermission(cfg.url);
    } catch (err) {
      setApiStatus(err.message, true);
      return;
    }
  }
  await saveTaskApiConfig(cfg);
  setApiStatus("설정을 저장했습니다. (브라우저 로컬 전용)");
});

document.getElementById("test-api-btn").addEventListener("click", async () => {
  const cfg = readApiForm();
  if (!cfg.url) {
    setApiStatus("API Endpoint URL을 입력하세요.", true);
    return;
  }
  try {
    JSON.parse(cfg.bodyTemplate);
    await ensureHostPermission(cfg.url);
  } catch (err) {
    setApiStatus(err.message, true);
    return;
  }
  setApiStatus("테스트 요청 전송 중...");
  const sampleRecord = {
    id: `fb_test_${Date.now()}`,
    created_at: new Date().toISOString(),
    source: { type: "internal_human", reporter_name: "screen-inbox test", reporter_role: "dev" },
    target: { url: "https://example.com/demo" },
    feedback: {
      category: "ui_ux",
      severity: "low",
      title: "[테스트] screen-inbox Task API 연결 확인",
      description: "크롬 익스텐션 Task API 연동 테스트 요청입니다.",
    },
    technical_context: { dom_selector: "#test-button", element_text: "테스트" },
  };
  const res = await chrome.runtime.sendMessage({
    type: "SCREEN_INBOX_DISPATCH_TASK",
    record: sampleRecord,
    overrideConfig: cfg,
  });
  if (res?.ok) {
    setApiStatus(`연결 성공! (HTTP ${res.status})`);
  } else {
    setApiStatus(`연결 실패: ${res?.error || "알 수 없는 오류"}`, true);
  }
});

(async () => {
  const cfg = await getTaskApiConfig();
  document.getElementById("api-url").value = cfg.url || "";
  document.getElementById("api-method").value = cfg.method || "POST";
  document.getElementById("api-auth-type").value = cfg.authType || "bearer";
  document.getElementById("api-auth-header").value = cfg.authHeader || "X-API-Key";
  document.getElementById("api-token").value = cfg.token || "";
  document.getElementById("api-body").value = cfg.bodyTemplate || DEFAULT_BODY_TEMPLATE;
  document.getElementById("api-auto-accept").checked = Boolean(cfg.autoOnAccept);
  syncAuthHeaderVisibility();
  render();
})();
