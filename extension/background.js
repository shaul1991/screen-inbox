chrome.action.onClicked.addListener(async (tab) => {
  if (!tab.id) return;
  try {
    await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      files: ["content.js"],
    });
  } catch (err) {
    // On chrome:// or restricted pages, open the built-in Inbox instead
    chrome.tabs.create({ url: chrome.runtime.getURL("inbox.html") });
  }
});

async function getStoredReports() {
  const { reports = [] } = await chrome.storage.local.get("reports");
  return Array.isArray(reports) ? reports : [];
}

async function saveStoredReports(reports) {
  await chrome.storage.local.set({ reports });
}

async function getTaskApiConfig() {
  const { taskApiConfig = null } = await chrome.storage.local.get("taskApiConfig");
  return taskApiConfig;
}

function getByPath(obj, dotPath) {
  return String(dotPath)
    .split(".")
    .reduce((acc, key) => (acc && typeof acc === "object" ? acc[key] : undefined), obj);
}

function renderTemplateValue(value, record) {
  if (typeof value === "string") {
    return value.replace(/\{\{\s*([a-zA-Z0-9_.-]+)\s*\}\}/g, (_, key) => {
      const v = getByPath(record, key);
      return v === undefined || v === null ? "" : String(v);
    });
  }
  if (Array.isArray(value)) {
    return value.map((item) => renderTemplateValue(item, record));
  }
  if (value && typeof value === "object") {
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      out[k] = renderTemplateValue(v, record);
    }
    return out;
  }
  return value;
}

async function dispatchTaskApi(record, overrideConfig = null) {
  const cfg = overrideConfig || (await getTaskApiConfig());
  if (!cfg || !cfg.url) {
    return { ok: false, error: "Task API URL이 설정되지 않았습니다." };
  }

  let bodyObj;
  try {
    const parsed = JSON.parse(cfg.bodyTemplate || "{}");
    bodyObj = renderTemplateValue(parsed, record);
  } catch (err) {
    return { ok: false, error: `JSON Body 템플릿 파싱 오류: ${err.message}` };
  }

  const headers = { "Content-Type": "application/json" };
  if (cfg.authType === "bearer" && cfg.token) {
    headers["Authorization"] = `Bearer ${cfg.token}`;
  } else if (cfg.authType === "header" && cfg.authHeader && cfg.token) {
    headers[cfg.authHeader.trim()] = cfg.token;
  }

  const res = await fetch(cfg.url, {
    method: cfg.method || "POST",
    headers,
    body: JSON.stringify(bodyObj),
  });
  const text = await res.text().catch(() => "");
  let parsedRes = null;
  try {
    parsedRes = text ? JSON.parse(text) : null;
  } catch {
    parsedRes = text.slice(0, 300);
  }

  return {
    ok: res.ok,
    status: res.status,
    dispatched_at: new Date().toISOString(),
    response: parsedRes,
    error: res.ok ? null : `HTTP ${res.status}: ${typeof parsedRes === "string" ? parsedRes : JSON.stringify(parsedRes).slice(0, 240)}`,
  };
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg?.type === "SCREEN_INBOX_CAPTURE") {
    chrome.tabs.captureVisibleTab(sender.tab?.windowId, { format: "png" }, (dataUrl) => {
      if (chrome.runtime.lastError || !dataUrl) {
        sendResponse({ ok: false, error: chrome.runtime.lastError?.message || "Capture failed" });
      } else {
        sendResponse({ ok: true, dataUrl });
      }
    });
    return true;
  }

  if (msg?.type === "SCREEN_INBOX_SAVE") {
    (async () => {
      try {
        const now = new Date().toISOString();
        const id = msg.payload?.id || `fb_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
        const record = {
          ...msg.payload,
          schema_version: "1.0",
          id,
          created_at: msg.payload?.created_at || now,
          triage_status: "pending",
          triage_note: "",
          sync_status: "local_only",
        };

        const reports = await getStoredReports();
        reports.unshift(record);
        await saveStoredReports(reports);

        // Optional sync to local server / email sink only if enabled
        let syncResult = null;
        if (msg.trySync) {
          const endpoint = msg.endpoint || "http://127.0.0.1:4780/api/reports";
          try {
            const headers = { "Content-Type": "application/json" };
            if (msg.token) headers["X-Screen-Inbox-Token"] = msg.token;
            const r = await fetch(endpoint, {
              method: "POST",
              headers,
              body: JSON.stringify(record),
            });
            if (r.ok) {
              syncResult = await r.json().catch(() => ({ ok: true }));
              record.sync_status = "synced";
              await saveStoredReports(reports);
            }
          } catch {
            // Local server not running — browser storage already succeeded!
          }
        }

        sendResponse({
          ok: true,
          id,
          sync_status: record.sync_status,
          syncResult,
          inbox_url: chrome.runtime.getURL("inbox.html"),
        });
      } catch (err) {
        sendResponse({ ok: false, error: String(err) });
      }
    })();
    return true;
  }

  if (msg?.type === "SCREEN_INBOX_DISPATCH_TASK") {
    (async () => {
      try {
        const reports = await getStoredReports();
        const record = msg.record || reports.find((r) => r.id === msg.reportId);
        if (!record) {
          sendResponse({ ok: false, error: "대상 리포트를 찾을 수 없습니다." });
          return;
        }
        const result = await dispatchTaskApi(record, msg.overrideConfig || null);
        if (msg.reportId) {
          const stored = reports.find((r) => r.id === msg.reportId);
          if (stored) {
            stored.task_dispatch = result;
            await saveStoredReports(reports);
          }
        }
        sendResponse(result);
      } catch (err) {
        sendResponse({ ok: false, error: String(err) });
      }
    })();
    return true;
  }

  if (msg?.type === "SCREEN_INBOX_OPEN_INBOX") {
    chrome.tabs.create({ url: chrome.runtime.getURL("inbox.html") });
    sendResponse({ ok: true });
    return true;
  }
});
