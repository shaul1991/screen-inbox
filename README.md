# screen-inbox

**Screenshot-first visual UI/UX feedback & bug intake for humans and AI agents — Email-first with pluggable sinks.**

> Collect visual UI/UX suggestions and bug reports from internal stakeholders (PM, Ops, Exec, Design, QA) **and** internal AI agents (`a11y-advisor`, `search-visibility`, QA bots) in one screenshot-first schema — delivered to **Email by default**, with pluggable sinks for Slack, GitHub Issues, Jira, Notion, or custom webhooks.

---

## Quick Start — Browser-First (Zero Server, Zero Email Setup)

### 1. Load the Chrome Extension (`extension/`)
1. Open `chrome://extensions` and enable **Developer mode**.
2. Click **Load unpacked** and select this repository's `extension/` directory.
3. Visit **any website or `localhost` page**, click the `screen-inbox` icon, click any UI element, write your suggestion, and click **"브라우저에 저장하기"**.
4. Open the **built-in Browser Inbox (`inbox.html`)** directly from the banner or toast — triage (`승인/보류/거절`), download `.eml` / `report.json`, copy the AI-ready prompt for `claude` / `codex` / `agy`, or configure a **Custom Task API / Webhook** (URL + Bearer/Header token stored locally in `chrome.storage.local` + JSON body template + optional auto-dispatch on Accept) **without running any server**.

### 2. Optional: Local Intake Server & Email Sink (`localhost:4780`)
```bash
npm start
```
- **Local Inbox & Triage UI:** `http://127.0.0.1:4780/` · **Demo Page:** `http://127.0.0.1:4780/demo`
- Reports are persisted in a local **SQLite3 DB** (`./outbox/screen-inbox.db`, built-in `node:sqlite`) and exported to `./outbox/<id>/` (`email-preview.html`, `email.eml`, PNGs, `report.json`).
- **Send real emails via SMTP (Gmail port 465 implicit TLS or Naver Works / Office 365 port 587 STARTTLS — zero extra npm packages):**
  1. Create an App Password (Gmail: `https://myaccount.google.com/apppasswords` · Naver Works: `https://common.worksmobile.com/security-settings/app-password`).
  2. Copy `.env.example` to `.env` and fill in your SMTP host, port (`465` for implicit TLS or `587` for STARTTLS), account, and App Password:
     ```bash
     cp .env.example .env
     ```
     ```env
     # Gmail (465) or Naver Works (smtp.worksmobile.com / 587)
     SMTP_HOST=smtp.worksmobile.com
     SMTP_PORT=587
     SMTP_USER=your-account@yourdomain.com
     SMTP_PASS=your-app-password
     SCREEN_INBOX_FROM=your-account@yourdomain.com
     SCREEN_INBOX_TO=ux-team@yourdomain.com
     ```
  3. Start the server (`npm start`) — `.env` is auto-loaded and never committed (`.gitignore`).
- **Or send via Resend HTTPS API:**
  ```bash
  RESEND_API_KEY=re_... SCREEN_INBOX_FROM="inbox@yourdomain.com" SCREEN_INBOX_TO="ux@yourdomain.com" npm start
  ```

### 3. Internal AI Reporter CLI & MCP
```bash
# Submit a report from an internal AI bot or script
node bin/screen-inbox.mjs submit \
  --url "http://127.0.0.1:4780/demo" \
  --screenshot ./path/to/annotated.png \
  --title "WCAG contrast issue on checkout button" \
  --description "Contrast ratio below 4.5:1" \
  --category a11y \
  --reporter a11y-advisor

# Run as a local stdio MCP server (submit_report, list_reports, get_accepted_reports)
npm run mcp
```

---

## Architecture & Schema

- **Architecture:** [docs/architecture.md](docs/architecture.md)
- **Standard Schema:** [schemas/feedback-report.v1.schema.json](schemas/feedback-report.v1.schema.json)
- **Per-Site Sink Config Example:** [sinks.config.example.json](sinks.config.example.json)
- **Run Tests:** `npm test` (`node --test`, zero external dependencies)

---

## Sister Open Source

- [search-visibility](https://github.com/shaul1991/search-visibility) — SEO & AI Search Visibility CLI, Crawler & MCP ([search-visibility.js.org](https://search-visibility.js.org/))
- [a11y-advisor](https://github.com/shaul1991/a11y-advisor) — Global Web Accessibility Audit & AI Consulting ([a11y-advisor.js.org](https://a11y-advisor.js.org/))

## License

MIT © 2026 [shaul1991](https://github.com/shaul1991)
