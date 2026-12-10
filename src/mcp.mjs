import readline from "node:readline";
import path from "node:path";
import crypto from "node:crypto";
import { validateReport } from "./validator.mjs";
import { LocalReportStore } from "./store.mjs";
import { EmailSink } from "./sinks/email-sink.mjs";

const TOOLS = [
  {
    name: "submit_report",
    description: "Submit a screenshot-first UI/UX feedback or bug report from an internal AI agent (e.g., a11y-advisor, search-visibility, QA bot) to the configured Email sink.",
    inputSchema: {
      type: "object",
      required: ["url", "screenshot_path", "title", "description", "category"],
      properties: {
        url: { type: "string", description: "Target page URL" },
        screenshot_path: { type: "string", description: "Local path or data:image/png;base64,... of the annotated screenshot" },
        title: { type: "string" },
        description: { type: "string" },
        category: { type: "string", enum: ["bug", "ui_ux", "feature", "a11y", "seo", "other"] },
        severity: { type: "string", enum: ["low", "medium", "high", "critical"], default: "medium" },
        reporter_name: { type: "string", default: "internal-ai" },
        dom_selector: { type: "string" }
      }
    }
  },
  {
    name: "list_reports",
    description: "List feedback reports stored in screen-inbox, optionally filtered by triage status (pending, accepted, hold, rejected, resolved).",
    inputSchema: {
      type: "object",
      properties: {
        status: { type: "string", enum: ["pending", "accepted", "hold", "rejected", "resolved"] }
      }
    }
  },
  {
    name: "get_accepted_reports",
    description: "Retrieve only human-approved (accepted) reports with their report.json and screenshot paths so local coding agents (claude, codex, agy) can propose fixes.",
    inputSchema: { type: "object", properties: {} }
  }
];

function writeMsg(obj) {
  process.stdout.write(JSON.stringify(obj) + "\n");
}

export function startMcpServer({ outboxDir = path.resolve(process.cwd(), "outbox") } = {}) {
  const store = new LocalReportStore(outboxDir);
  const sink = new EmailSink();

  const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
  rl.on("line", async (line) => {
    if (!line.trim()) return;
    let req;
    try {
      req = JSON.parse(line);
    } catch {
      return;
    }
    const { id, method, params } = req;

    if (method === "initialize") {
      writeMsg({
        jsonrpc: "2.0",
        id,
        result: {
          protocolVersion: "2024-11-05",
          capabilities: { tools: {} },
          serverInfo: { name: "screen-inbox", version: "0.1.0" },
        },
      });
      return;
    }

    if (method === "notifications/initialized") return;

    if (method === "tools/list") {
      writeMsg({ jsonrpc: "2.0", id, result: { tools: TOOLS } });
      return;
    }

    if (method === "tools/call") {
      const name = params?.name;
      const args = params?.arguments || {};
      try {
        if (name === "submit_report") {
          const payload = {
            schema_version: "1.0",
            id: `fb_ai_${Date.now()}_${crypto.randomBytes(3).toString("hex")}`,
            created_at: new Date().toISOString(),
            source: {
              type: "internal_ai",
              reporter_name: args.reporter_name || "internal-ai",
              reporter_role: "ai_bot",
              tool: "mcp",
            },
            target: { url: args.url },
            screenshots: { annotated: args.screenshot_path },
            feedback: {
              category: args.category || "ui_ux",
              severity: args.severity || "medium",
              title: args.title,
              description: args.description,
            },
            technical_context: args.dom_selector ? { dom_selector: args.dom_selector } : {},
          };
          const check = validateReport(payload);
          if (!check.ok) throw new Error(check.errors.join("; "));
          const record = store.save(check.report);
          const sinkResult = await sink.send(record);
          writeMsg({
            jsonrpc: "2.0",
            id,
            result: {
              content: [{ type: "text", text: JSON.stringify({ ok: true, id: record.id, sink: sinkResult }, null, 2) }],
            },
          });
          return;
        }

        if (name === "list_reports") {
          const items = store.list({ status: args.status });
          writeMsg({
            jsonrpc: "2.0",
            id,
            result: { content: [{ type: "text", text: JSON.stringify({ count: items.length, reports: items }, null, 2) }] },
          });
          return;
        }

        if (name === "get_accepted_reports") {
          const items = store.list({ status: "accepted" });
          writeMsg({
            jsonrpc: "2.0",
            id,
            result: { content: [{ type: "text", text: JSON.stringify({ count: items.length, reports: items }, null, 2) }] },
          });
          return;
        }

        writeMsg({ jsonrpc: "2.0", id, error: { code: -32601, message: `Unknown tool: ${name}` } });
      } catch (err) {
        writeMsg({
          jsonrpc: "2.0",
          id,
          result: { isError: true, content: [{ type: "text", text: String(err.message || err) }] },
        });
      }
      return;
    }

    if (id !== undefined) {
      writeMsg({ jsonrpc: "2.0", id, error: { code: -32601, message: `Method not found: ${method}` } });
    }
  });
}
