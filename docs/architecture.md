# Architecture — screen-inbox (v1)

## 1. Goal & Scope

`screen-inbox` is a screenshot-first visual UI/UX feedback and bug intake pipeline for **internal stakeholders** (PM, Ops, Exec, Design, QA) and **internal AI agents** (`a11y-advisor`, `search-visibility`, E2E/QA bots).

- **In Scope (v1):**
  - Screenshot-first `FeedbackReport v1` schema (`schemas/feedback-report.v1.schema.json`)
  - Pluggable `SinkAdapter` contract with **`EmailSink`** as the default channel
  - Internal Chrome extension (region selection, pin annotations, automatic URL/viewport/DOM/console capture)
  - Internal AI reporter entry point (`submit_report` via CLI & local stdio MCP)
  - Human-approved handoff: `report.json` + screenshots ready for engineers or local `claude` / `codex` / `agy`
- **Out of Scope (v1):**
  - Automatic code editing without human triage/approval
  - Anonymous/public customer feedback widget (deferred to v2 with rate-limiting & spam controls)
  - Mandatory database/server hosting (Email-first requires zero DB)

## 2. Data Flow

```text
[Internal Human: Chrome Extension] ──┐
                                     ├──▶ FeedbackReport v1 (Screenshot-First JSON)
[Internal AI: CLI / MCP]           ──┘               │
                                                     ▼
                                     [Site Router & Formatter]
                                     (sinks.config.json per site)
                                                     │
                          ┌──────────────────────────┴──────────────────────────┐
                          ▼                                                     ▼
              [v1 Default: EmailSink]                               [v2+ Pluggable Sinks]
        HTML Visual Report + Inline PNG + report.json           Slack / GitHub / Jira / Notion
                          │
                          ▼
              [Human Review & Approval]
                          │ (approved only)
                          ▼
        Engineer or Local AI (claude / codex / agy)
```

## 3. SinkAdapter Contract

Every delivery channel implements a minimal adapter interface:

```ts
export interface SinkAdapter {
  readonly kind: string; // e.g. "email", "github-issues", "slack", "webhook"
  send(report: FeedbackReportV1, siteConfig: SiteSinkConfig): Promise<SinkResult>;
}
```

### EmailSink (v1 Default)
- **Human-readable HTML body:** Annotated screenshot inline, cropped target area, reporter role/source badge (`Internal` vs `AI`), category/severity, URL, viewport, and concise description.
- **AI-ready attachment:** `report.json` + PNG files attached so an approved report can be handed directly to local `claude`, `codex`, or `agy` without re-explaining context.
- **Transport:** Pluggable mail transport (SMTP / Resend / AWS SES) configured via environment variables.

## 4. Security Boundaries

- Credentials (SMTP, API tokens) stay in environment variables only — never stored in `sinks.config.json` or Git.
- Console/network captures MUST scrub `Authorization`, `Cookie`, `Set-Cookie`, and token-like query parameters before leaving the browser.
- Any future local bridge MUST bind strictly to `127.0.0.1` with a per-session pairing token and explicit origin validation.
