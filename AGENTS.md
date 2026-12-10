# AGENTS.md — screen-inbox

Read [docs/architecture.md](docs/architecture.md) before making architectural or schema changes.

## Core Principles

1. **Screenshot-First:** Every report MUST prioritize visual evidence (annotated screenshot + optional crop/raw) over raw DOM dumps.
2. **Intake & Triage Only (No Unapproved Code Edits):** This project collects, structures, and routes UI/UX feedback and bug reports. It MUST NOT automatically modify target application source code without explicit human approval.
3. **Pluggable Sinks (Email-First in v1):** Reporters (Chrome extension, AI CLI/MCP) MUST remain decoupled from delivery channels. Delivery is configured per site via `SinkAdapter` (`EmailSink` is the v1 default).
4. **v1 Scope:** Internal stakeholders (PM, Ops, Exec, Design, QA) + internal AI agents (`a11y-advisor`, `search-visibility`, QA bots). Public/anonymous end-user widgets are deferred to v2.
5. **Strict Schema Contract:** Validate all reports against [schemas/feedback-report.v1.schema.json](schemas/feedback-report.v1.schema.json). Never commit real credentials, SMTP secrets, or private user screenshots.
