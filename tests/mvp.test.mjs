import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { validateReport } from "../src/validator.mjs";
import { createServer } from "../src/server.mjs";

// 1x1 transparent PNG
const TINY_PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=";

test("validateReport validates schema and scrubs sensitive URL params and headers", () => {
  const res = validateReport({
    schema_version: "1.0",
    id: "fb_test_1",
    created_at: "2026-12-10T01:00:00Z",
    source: { type: "internal_human", reporter_name: "PM", reporter_role: "pm", tool: "chrome-extension" },
    target: { url: "https://staging.example.com/pay?token=supersecret123&tab=1" },
    screenshots: { annotated: TINY_PNG },
    feedback: { category: "ui_ux", severity: "high", title: "버튼 대비 부족", description: "배경과 구분이 어렵습니다." },
    technical_context: {
      console_errors: ["Authorization: Bearer abc.def.ghi failed", "Cookie: session=xyz"],
    },
  });
  assert.equal(res.ok, true);
  assert.equal(res.report.target.url, "https://staging.example.com/pay?token=[REDACTED]&tab=1");
  assert.ok(!res.report.technical_context.console_errors[0].includes("abc.def.ghi"));
  assert.ok(!res.report.technical_context.console_errors[1].includes("session=xyz"));
});

test("validateReport rejects invalid payloads", () => {
  const res = validateReport({ schema_version: "2.0" });
  assert.equal(res.ok, false);
  assert.ok(res.errors.length >= 4);
});

test("HTTP server end-to-end: submit report -> EmailSink outbox -> triage -> token guard", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "screen-inbox-test-"));
  const { server } = createServer({ host: "127.0.0.1", port: 0, outboxDir: tmpDir, token: "secret-pair" });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const { port } = server.address();
  const base = `http://127.0.0.1:${port}`;

  try {
    // 1. Unauthorized POST blocked
    const unauth = await fetch(`${base}/api/reports`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });
    assert.equal(unauth.status, 401);

    // 2. Authorized POST creates report + email preview + eml
    const postRes = await fetch(`${base}/api/reports`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Screen-Inbox-Token": "secret-pair" },
      body: JSON.stringify({
        source: { type: "internal_human", reporter_name: "기획팀", reporter_role: "pm", tool: "chrome-extension" },
        target: { url: "http://127.0.0.1:4780/demo", viewport: { width: 1280, height: 800, device_pixel_ratio: 2 } },
        screenshots: { annotated: TINY_PNG, cropped: TINY_PNG },
        feedback: { category: "ui_ux", severity: "high", title: "결제 버튼 시인성", description: "대비를 높여주세요" },
        technical_context: { dom_selector: "#demo-checkout-btn", element_text: "결제하기" },
      }),
    });
    assert.equal(postRes.status, 201);
    const created = await postRes.json();
    assert.equal(created.ok, true);
    assert.equal(created.sink.mode, "local-outbox");
    assert.ok(fs.existsSync(created.sink.previewHtmlPath));
    assert.ok(fs.existsSync(created.sink.emlPath));

    // 3. Preview HTML served over HTTP
    const htmlRes = await fetch(`${base}/outbox/${created.id}/email-preview.html`);
    assert.equal(htmlRes.status, 200);
    const htmlText = await htmlRes.text();
    assert.ok(htmlText.includes("결제 버튼 시인성"));

    // 4. Triage PATCH updates status to accepted
    const patchRes = await fetch(`${base}/api/reports/${created.id}/triage`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", "X-Screen-Inbox-Token": "secret-pair" },
      body: JSON.stringify({ status: "accepted", note: "이번 스프린트 반영" }),
    });
    assert.equal(patchRes.status, 200);
    const patched = await patchRes.json();
    assert.equal(patched.report.triage_status, "accepted");

    // 5. GET /api/reports?status=accepted&q=결제 returns the approved item from SQLite3
    assert.ok(fs.existsSync(path.join(tmpDir, "screen-inbox.db")));
    const listRes = await fetch(`${base}/api/reports?status=accepted&q=${encodeURIComponent("결제")}`);
    const listData = await listRes.json();
    assert.equal(listData.reports.length, 1);
    assert.equal(listData.reports[0].id, created.id);
  } finally {
    server.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("MCP stdio server handles initialize, tools/list, submit_report, and get_accepted_reports", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "screen-inbox-mcp-"));
  const child = spawn(process.execPath, [path.resolve("bin/screen-inbox.mjs"), "mcp", "--outbox", tmpDir], {
    stdio: ["pipe", "pipe", "pipe"],
  });

  const responses = [];
  let buf = "";
  child.stdout.on("data", (d) => {
    buf += d.toString("utf8");
    const lines = buf.split("\n");
    buf = lines.pop() || "";
    for (const l of lines) {
      if (l.trim()) responses.push(JSON.parse(l));
    }
  });

  const send = (obj) => child.stdin.write(JSON.stringify(obj) + "\n");
  send({ jsonrpc: "2.0", id: 1, method: "initialize", params: {} });
  send({ jsonrpc: "2.0", id: 2, method: "tools/list", params: {} });
  send({
    jsonrpc: "2.0",
    id: 3,
    method: "tools/call",
    params: {
      name: "submit_report",
      arguments: {
        url: "https://staging.example.com",
        screenshot_path: TINY_PNG,
        title: "a11y 대비 위반",
        description: "WCAG AA 대비 기준 미달",
        category: "a11y",
        reporter_name: "a11y-advisor",
      },
    },
  });
  send({ jsonrpc: "2.0", id: 4, method: "tools/call", params: { name: "get_accepted_reports", arguments: {} } });

  await new Promise((r) => setTimeout(r, 400));
  child.kill();
  fs.rmSync(tmpDir, { recursive: true, force: true });

  assert.equal(responses.length, 4);
  const byId = Object.fromEntries(responses.map((r) => [r.id, r]));
  assert.equal(byId[1].result.serverInfo.name, "screen-inbox");
  assert.equal(byId[2].result.tools.length, 3);
  const submitted = JSON.parse(byId[3].result.content[0].text);
  assert.equal(submitted.ok, true);
  const accepted = JSON.parse(byId[4].result.content[0].text);
  assert.equal(accepted.count, 0); // Pending until human approves!
});
