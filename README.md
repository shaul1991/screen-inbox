# screen-inbox

**Screenshot-first visual UI/UX feedback & bug intake for humans and AI agents — Email-first with pluggable sinks.**

> Collect visual UI/UX suggestions and bug reports from internal stakeholders (PM, Ops, Exec, Design, QA) **and** internal AI agents (`a11y-advisor`, `search-visibility`, QA bots) in one screenshot-first schema — delivered to **Email by default**, with pluggable sinks for Slack, GitHub Issues, Jira, Notion, or custom webhooks.

---

## Why `screen-inbox`?

1. **Screenshot-First:** UI/UX feedback starts with annotated screenshots (region highlight, numbered pins, cropped element), with URL, viewport, DOM selector, and console errors attached as supporting context.
2. **Humans + AI Reporters, One Schema:** Non-developers report via a Chrome extension without touching code, while automated AI agents (`a11y-advisor`, `search-visibility`, E2E bots) submit findings using the exact same `FeedbackReport` JSON schema via CLI or MCP.
3. **Zero-DB / Email-First, Pluggable Sinks:** Start immediately with Email (visual HTML report + inline screenshots + `report.json` attachment) without hosting a database. Swap or add per-site sinks (`sinks.config.json`) as teams grow.
4. **Human Approval Gate Before Code Changes:** `screen-inbox` never edits production code automatically. Reviewers triage incoming reports and pass only **approved** `report.json` bundles to engineers or local coding agents (`claude`, `codex`, `agy`).

---

## Architecture

See [docs/architecture.md](docs/architecture.md) for the full v1 architecture, security boundaries, and sink adapter contract.

- **Standard Schema:** [schemas/feedback-report.v1.schema.json](schemas/feedback-report.v1.schema.json)
- **Sink Config Example:** [sinks.config.example.json](sinks.config.example.json)

---

## Roadmap (v1)

- [ ] `@screen-inbox/core`: `FeedbackReport v1` validator, screenshot annotation composer, `SinkAdapter` interface, `EmailSink`
- [ ] `extension/`: Internal Chrome extension (capture tab, pin/box region, attach DOM & console context, submit)
- [ ] `cli/` & `mcp/`: `submit_report` CLI/MCP for internal AI agents (`a11y-advisor`, `search-visibility`, QA bots)
- [ ] `bridge/`: One-command handoff of approved `report.json` + screenshots to local `claude` / `codex` / `agy`

---

## Sister Open Source

- [search-visibility](https://github.com/shaul1991/search-visibility) — SEO & AI Search Visibility CLI, Crawler & MCP ([search-visibility.js.org](https://search-visibility.js.org/))
- [a11y-advisor](https://github.com/shaul1991/a11y-advisor) — Global Web Accessibility Audit & AI Consulting ([a11y-advisor.js.org](https://a11y-advisor.js.org/))

## License

MIT © 2026 [shaul1991](https://github.com/shaul1991)
