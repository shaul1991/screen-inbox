# screen-inbox

**Screenshot-first visual UI/UX feedback & bug intake for humans and AI agents — Email-first with pluggable sinks.**

> Collect visual UI/UX suggestions and bug reports from internal stakeholders (PM, Ops, Exec, Design, QA) **and** internal AI agents (`a11y-advisor`, `search-visibility`, QA bots) in one screenshot-first schema — delivered to **Email by default**, with pluggable sinks for Slack, GitHub Issues, Jira, Notion, or custom webhooks.

---

## Localhost Quick Start (Zero Dependencies, Node.js 20+)

### 1. Start the Local Intake Server & Inbox UI
```bash
npm start
```
- **Local Inbox & Triage UI:** `http://127.0.0.1:4780/`
- **Interactive Demo Page:** `http://127.0.0.1:4780/demo`
- By default, `EmailSink` saves an inline HTML preview (`email-preview.html`), `.eml`, annotated/cropped PNGs, and `report.json` in `./outbox/<id>/` with **zero setup**.
- To send real emails via Resend (no extra npm packages):
  ```bash
  RESEND_API_KEY=re_... SCREEN_INBOX_FROM="inbox@yourdomain.com" SCREEN_INBOX_TO="ux@yourdomain.com" npm start
  ```

### 2. Load the Chrome Extension (`extension/`)
1. Open `chrome://extensions` and enable **Developer mode**.
2. Click **Load unpacked** and select this repository's `extension/` directory.
3. Visit `http://127.0.0.1:4780/demo` (or any local/staging page), click the `screen-inbox` extension icon, click any UI element, write a short note, and submit.
4. Review & approve reports in `http://127.0.0.1:4780/`, then copy the AI-ready prompt (with `report.json` + screenshot path) for `claude`, `codex`, or `agy`.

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
