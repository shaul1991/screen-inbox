/**
 * Zero-dependency validator and sanitizer for FeedbackReport v1.
 * Mirrors schemas/feedback-report.v1.schema.json and scrubs sensitive headers/tokens.
 */

const SOURCE_TYPES = new Set(["internal_human", "internal_ai"]);
const REPORTER_ROLES = new Set(["pm", "ops", "exec", "design", "qa", "dev", "ai_bot", "other"]);
const TOOLS = new Set(["chrome-extension", "mcp", "cli", "api"]);
const CATEGORIES = new Set(["bug", "ui_ux", "feature", "a11y", "seo", "other"]);
const SEVERITIES = new Set(["low", "medium", "high", "critical"]);

const SENSITIVE_QUERY_KEYS = /([?&](?:token|access_token|api_key|apikey|key|secret|password|auth|jwt|session|sid)=)[^&#]*/gi;
const SENSITIVE_LOG_PATTERNS = [
  /(Bearer\s+)[A-Za-z0-9._~+/=-]+/gi,
  /(Authorization:\s*)[^\r\n]+/gi,
  /(Cookie:\s*)[^\r\n]+/gi,
  /(Set-Cookie:\s*)[^\r\n]+/gi,
];

export function scrubUrl(rawUrl) {
  if (typeof rawUrl !== "string") return "";
  return rawUrl.replace(SENSITIVE_QUERY_KEYS, "$1[REDACTED]");
}

export function scrubText(text) {
  if (typeof text !== "string") return "";
  let out = text.replace(SENSITIVE_QUERY_KEYS, "$1[REDACTED]");
  for (const re of SENSITIVE_LOG_PATTERNS) {
    out = out.replace(re, "$1[REDACTED]");
  }
  return out;
}

export function validateReport(input) {
  const errors = [];
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return { ok: false, errors: ["Report must be a JSON object"] };
  }

  if (input.schema_version !== "1.0") {
    errors.push('schema_version must be "1.0"');
  }
  if (!input.id || typeof input.id !== "string") {
    errors.push("id is required (non-empty string)");
  }
  if (!input.created_at || typeof input.created_at !== "string") {
    errors.push("created_at is required (ISO 8601 string)");
  }

  const src = input.source;
  if (!src || typeof src !== "object") {
    errors.push("source is required");
  } else {
    if (!SOURCE_TYPES.has(src.type)) errors.push("source.type must be internal_human or internal_ai");
    if (!src.reporter_name || typeof src.reporter_name !== "string") errors.push("source.reporter_name is required");
    if (src.reporter_role && !REPORTER_ROLES.has(src.reporter_role)) errors.push("invalid source.reporter_role");
    if (!TOOLS.has(src.tool)) errors.push("invalid source.tool");
  }

  const tgt = input.target;
  if (!tgt || typeof tgt !== "object" || !tgt.url || typeof tgt.url !== "string") {
    errors.push("target.url is required");
  } else {
    try {
      const u = new URL(tgt.url);
      if (!["http:", "https:"].includes(u.protocol)) errors.push("target.url must be http or https");
    } catch {
      errors.push("target.url must be a valid URI");
    }
  }

  const shots = input.screenshots;
  if (!shots || typeof shots !== "object" || !shots.annotated || typeof shots.annotated !== "string") {
    errors.push("screenshots.annotated is required");
  }

  const fb = input.feedback;
  if (!fb || typeof fb !== "object") {
    errors.push("feedback is required");
  } else {
    if (!CATEGORIES.has(fb.category)) errors.push("invalid feedback.category");
    if (fb.severity && !SEVERITIES.has(fb.severity)) errors.push("invalid feedback.severity");
    if (!fb.title || typeof fb.title !== "string") errors.push("feedback.title is required");
    if (!fb.description || typeof fb.description !== "string") errors.push("feedback.description is required");
  }

  if (errors.length > 0) return { ok: false, errors };

  // Return sanitized shallow-cloned report
  const sanitized = structuredClone(input);
  sanitized.target.url = scrubUrl(sanitized.target.url);
  if (sanitized.technical_context) {
    if (Array.isArray(sanitized.technical_context.console_errors)) {
      sanitized.technical_context.console_errors = sanitized.technical_context.console_errors.map(scrubText);
    }
    if (Array.isArray(sanitized.technical_context.failed_requests)) {
      sanitized.technical_context.failed_requests = sanitized.technical_context.failed_requests.map(scrubText);
    }
  }
  return { ok: true, report: sanitized };
}
