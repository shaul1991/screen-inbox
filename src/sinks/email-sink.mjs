import fs from "node:fs";
import path from "node:path";
import { sendSmtpMail } from "./smtp-client.mjs";

function esc(s) {
  return String(s ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function readImageDataUri(dir, file) {
  if (!file) return null;
  if (file.startsWith("data:image/")) return file;
  const full = path.join(dir, file);
  if (!fs.existsSync(full)) return null;
  const ext = path.extname(full).toLowerCase().replace(".", "") || "png";
  const mime = ext === "jpg" ? "jpeg" : ext;
  const b64 = fs.readFileSync(full).toString("base64");
  return `data:image/${mime};base64,${b64}`;
}

export function renderEmailHtml(record, { embedImages = true } = {}) {
  const srcBadge = record.source.type === "internal_ai" ? "AI 제보" : "내부자 제보";
  const srcColor = record.source.type === "internal_ai" ? "#4f46e5" : "#059669";
  const sev = record.feedback.severity || "medium";
  const annotatedSrc = embedImages
    ? readImageDataUri(record.dir, record.screenshots.annotated)
    : `./${record.screenshots.annotated}`;
  const croppedSrc = record.screenshots.cropped
    ? (embedImages ? readImageDataUri(record.dir, record.screenshots.cropped) : `./${record.screenshots.cropped}`)
    : null;

  const annRows = (record.screenshots.annotations || [])
    .map((a) => `<li><strong>#${esc(a.index)}</strong> (${Math.round(a.x)}, ${Math.round(a.y)}): ${esc(a.note)}</li>`)
    .join("");

  const consoleErrs = (record.technical_context?.console_errors || [])
    .map((e) => `<li><code>${esc(e)}</code></li>`)
    .join("");

  return `<!doctype html>
<html lang="ko">
<head>
<meta charset="utf-8">
<title>[screen-inbox] ${esc(record.feedback.title)}</title>
<style>
  body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; color: #111827; background: #f9fafb; margin: 0; padding: 24px; }
  .card { max-width: 780px; margin: 0 auto; background: #ffffff; border: 1px solid #e5e7eb; border-radius: 12px; overflow: hidden; }
  .header { padding: 20px 24px; border-bottom: 1px solid #e5e7eb; }
  .badges { display: flex; gap: 8px; flex-wrap: wrap; margin-bottom: 10px; }
  .badge { font-size: 12px; font-weight: 700; padding: 3px 10px; border-radius: 999px; color: #fff; }
  .badge-gray { background: #374151; }
  .title { margin: 0 0 6px 0; font-size: 20px; }
  .meta { font-size: 13px; color: #6b7280; }
  .body { padding: 20px 24px; }
  .desc { background: #f3f4f6; padding: 14px 16px; border-radius: 8px; white-space: pre-wrap; line-height: 1.6; }
  .shot { margin-top: 18px; }
  .shot img { max-width: 100%; border: 1px solid #d1d5db; border-radius: 8px; display: block; }
  .label { font-size: 12px; font-weight: 700; color: #4b5563; text-transform: uppercase; margin: 16px 0 6px; }
  table { width: 100%; border-collapse: collapse; font-size: 13px; margin-top: 12px; }
  td { padding: 6px 8px; border-bottom: 1px solid #f3f4f6; }
  td:first-child { width: 140px; color: #6b7280; font-weight: 600; }
  code { background: #f3f4f6; padding: 2px 5px; border-radius: 4px; font-size: 12px; }
</style>
</head>
<body>
  <div class="card">
    <div class="header">
      <div class="badges">
        <span class="badge" style="background:${srcColor}">${srcBadge}</span>
        <span class="badge badge-gray">${esc(record.feedback.category)}</span>
        <span class="badge badge-gray">severity: ${esc(sev)}</span>
      </div>
      <h1 class="title">${esc(record.feedback.title)}</h1>
      <div class="meta">제보자: ${esc(record.source.reporter_name)} (${esc(record.source.reporter_role || "other")}) · ${esc(record.created_at)}</div>
    </div>
    <div class="body">
      <div class="label">건의 / 제보 내용</div>
      <div class="desc">${esc(record.feedback.description)}</div>

      ${annotatedSrc ? `<div class="shot"><div class="label">스크린샷 (어노테이션)</div><img src="${annotatedSrc}" alt="Annotated screenshot"></div>` : ""}
      ${croppedSrc ? `<div class="shot"><div class="label">선택 영역 크롭</div><img src="${croppedSrc}" alt="Cropped element" style="max-height:320px;"></div>` : ""}
      ${annRows ? `<div class="label">핀 메모</div><ul>${annRows}</ul>` : ""}

      <div class="label">대상 정보 &amp; 기술 컨텍스트</div>
      <table>
        <tr><td>URL</td><td><a href="${esc(record.target.url)}">${esc(record.target.url)}</a></td></tr>
        <tr><td>뷰포트</td><td>${record.target.viewport ? `${record.target.viewport.width}×${record.target.viewport.height} (DPR ${record.target.viewport.device_pixel_ratio || 1})` : "-"}</td></tr>
        <tr><td>DOM 셀렉터</td><td><code>${esc(record.technical_context?.dom_selector || "-")}</code></td></tr>
        <tr><td>요소 텍스트</td><td>${esc(record.technical_context?.element_text || "-")}</td></tr>
        <tr><td>AI 번들</td><td><code>report.json</code> (승인 후 claude / codex / agy에 전달)</td></tr>
      </table>
      ${consoleErrs ? `<div class="label">콘솔 오류</div><ul>${consoleErrs}</ul>` : ""}
    </div>
  </div>
</body>
</html>`;
}

export function buildEml({ from, to, subject, html }) {
  const boundary = "----=_Part_ScreenInbox_" + Date.now();
  return [
    `From: ${from}`,
    `To: ${to.join(", ")}`,
    `Subject: =?UTF-8?B?${Buffer.from(subject, "utf8").toString("base64")}?=`,
    `MIME-Version: 1.0`,
    `Content-Type: multipart/alternative; boundary="${boundary}"`,
    "",
    `--${boundary}`,
    `Content-Type: text/html; charset="UTF-8"`,
    `Content-Transfer-Encoding: base64`,
    "",
    Buffer.from(html, "utf8").toString("base64"),
    "",
    `--${boundary}--`,
    "",
  ].join("\r\n");
}

/**
 * Default v1 Pluggable Sink: EmailSink
 * - Always writes email-preview.html and email.eml to the report directory (works offline on localhost with 0 config).
 * - When RESEND_API_KEY is set, also dispatches a real email via Resend HTTPS API (zero extra npm deps).
 */
export class EmailSink {
  constructor(options = {}) {
    this.kind = "email";
    this.smtpHost = options.smtpHost ?? process.env.SMTP_HOST ?? "";
    this.smtpPort = Number(options.smtpPort ?? process.env.SMTP_PORT ?? 465);
    this.smtpSecure = options.smtpSecure ?? (this.smtpPort === 465);
    this.smtpStarttls = options.smtpStarttls ?? (!this.smtpSecure && this.smtpPort === 587);
    this.smtpUser = options.smtpUser ?? process.env.SMTP_USER ?? "";
    this.smtpPass = options.smtpPass ?? process.env.SMTP_PASS ?? "";
    this.from = options.from || process.env.SCREEN_INBOX_FROM || this.smtpUser || "screen-inbox@localhost";
    this.defaultTo =
      options.to ||
      (process.env.SCREEN_INBOX_TO ? process.env.SCREEN_INBOX_TO.split(",").map((s) => s.trim()).filter(Boolean) : [this.smtpUser || "inbox@localhost"]);
    this.resendApiKey = options.resendApiKey ?? process.env.RESEND_API_KEY ?? "";
  }

  get activeMode() {
    if (this.smtpHost && this.smtpUser && this.smtpPass) return "smtp";
    if (this.resendApiKey) return "resend";
    return "local-outbox";
  }

  async send(record, siteConfig = {}) {
    const to = siteConfig.to && siteConfig.to.length > 0 ? siteConfig.to : this.defaultTo;
    const tag = record.source.type === "internal_ai" ? "AI" : "내부자";
    const siteLabel = siteConfig.site_id || record.target.site_id || new URL(record.target.url).hostname;
    const subject = `[UI/UX 건의][${tag}][${siteLabel}] ${record.feedback.title}`;

    const html = renderEmailHtml(record, { embedImages: true });
    const eml = buildEml({ from: this.from, to, subject, html });
    const previewHtmlPath = path.join(record.dir, "email-preview.html");
    const emlPath = path.join(record.dir, "email.eml");

    fs.writeFileSync(previewHtmlPath, html, "utf8");
    fs.writeFileSync(emlPath, eml, "utf8");

    if (this.smtpHost && this.smtpUser && this.smtpPass) {
      const smtpRes = await sendSmtpMail({
        host: this.smtpHost,
        port: this.smtpPort,
        secure: this.smtpSecure,
        starttls: this.smtpStarttls,
        user: this.smtpUser,
        pass: this.smtpPass,
        from: this.from,
        to,
        rawMessage: eml,
      });
      return { ok: true, mode: "smtp", host: this.smtpHost, to, subject, response: smtpRes.response, previewHtmlPath, emlPath };
    }

    if (this.resendApiKey) {
      const attachments = [];
      if (fs.existsSync(record.report_json)) {
        attachments.push({
          filename: "report.json",
          content: fs.readFileSync(record.report_json).toString("base64"),
        });
      }
      const res = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${this.resendApiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ from: this.from, to, subject, html, attachments }),
      });
      if (!res.ok) {
        const body = await res.text();
        return { ok: false, mode: "resend", status: res.status, error: body, previewHtmlPath, emlPath };
      }
      const data = await res.json();
      return { ok: true, mode: "resend", messageId: data.id, to, subject, previewHtmlPath, emlPath };
    }

    return { ok: true, mode: "local-outbox", to, subject, previewHtmlPath, emlPath };
  }
}
