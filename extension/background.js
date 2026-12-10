chrome.action.onClicked.addListener(async (tab) => {
  if (!tab.id) return;
  try {
    await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      files: ["content.js"],
    });
  } catch (err) {
    console.error("[screen-inbox] failed to inject picker:", err);
  }
});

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

  if (msg?.type === "SCREEN_INBOX_SUBMIT") {
    const endpoint = msg.endpoint || "http://127.0.0.1:4780/api/reports";
    const headers = { "Content-Type": "application/json" };
    if (msg.token) headers["X-Screen-Inbox-Token"] = msg.token;
    fetch(endpoint, {
      method: "POST",
      headers,
      body: JSON.stringify(msg.payload),
    })
      .then(async (r) => {
        const data = await r.json().catch(() => ({}));
        sendResponse({ ok: r.ok, status: r.status, data });
      })
      .catch((err) => sendResponse({ ok: false, error: String(err) }));
    return true;
  }
});
