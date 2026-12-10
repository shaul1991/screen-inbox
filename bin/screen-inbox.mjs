#!/usr/bin/env node
import path from "node:path";
import crypto from "node:crypto";
import { loadDotEnv } from "../src/env.mjs";
import { createServer } from "../src/server.mjs";
import { startMcpServer } from "../src/mcp.mjs";
import { validateReport } from "../src/validator.mjs";
import { LocalReportStore } from "../src/store.mjs";
import { EmailSink } from "../src/sinks/email-sink.mjs";

loadDotEnv();

const args = process.argv.slice(2);
const cmd = args[0] || "serve";

function getFlag(name, fallback = "") {
  const idx = args.indexOf(name);
  if (idx >= 0 && args[idx + 1]) return args[idx + 1];
  return fallback;
}

if (cmd === "serve") {
  const port = Number(getFlag("--port", process.env.PORT || "4780"));
  const outboxDir = path.resolve(getFlag("--outbox", process.env.SCREEN_INBOX_OUTBOX || "./outbox"));
  const { server, emailSink } = createServer({ host: "127.0.0.1", port, outboxDir });
  server.listen(port, "127.0.0.1", () => {
    console.log(`screen-inbox running at http://127.0.0.1:${port}`);
    console.log(`  Inbox UI  : http://127.0.0.1:${port}/`);
    console.log(`  Demo Page : http://127.0.0.1:${port}/demo`);
    console.log(`  Email Mode: ${emailSink.activeMode}`);
    console.log(`  Outbox    : ${outboxDir}`);
  });
} else if (cmd === "mcp") {
  const outboxDir = path.resolve(getFlag("--outbox", process.env.SCREEN_INBOX_OUTBOX || "./outbox"));
  startMcpServer({ outboxDir });
} else if (cmd === "submit") {
  const outboxDir = path.resolve(getFlag("--outbox", process.env.SCREEN_INBOX_OUTBOX || "./outbox"));
  const url = getFlag("--url");
  const screenshot = getFlag("--screenshot");
  const title = getFlag("--title");
  const description = getFlag("--description", title);
  const category = getFlag("--category", "ui_ux");
  const severity = getFlag("--severity", "medium");
  const reporter = getFlag("--reporter", "internal-ai");
  const sourceType = getFlag("--source", "internal_ai");
  const selector = getFlag("--selector", "");

  const payload = {
    schema_version: "1.0",
    id: `fb_cli_${Date.now()}_${crypto.randomBytes(3).toString("hex")}`,
    created_at: new Date().toISOString(),
    source: {
      type: sourceType,
      reporter_name: reporter,
      reporter_role: sourceType === "internal_ai" ? "ai_bot" : "other",
      tool: "cli",
    },
    target: { url },
    screenshots: { annotated: screenshot },
    feedback: { category, severity, title, description },
    technical_context: selector ? { dom_selector: selector } : {},
  };

  const check = validateReport(payload);
  if (!check.ok) {
    console.error("Validation failed:", check.errors.join("; "));
    process.exit(1);
  }
  const store = new LocalReportStore(outboxDir);
  const record = store.save(check.report);
  const sink = new EmailSink();
  const sinkRes = await sink.send(record);
  console.log(JSON.stringify({ ok: true, id: record.id, sink: sinkRes }, null, 2));
} else {
  console.log("Usage: screen-inbox <serve|submit|mcp> [options]");
  process.exit(1);
}
