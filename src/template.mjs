/**
 * Generic dot-path template renderer used for custom Webhook / Task API payloads.
 * Supports string interpolation (e.g. "{{feedback.title}}") inside nested JSON objects and arrays.
 */
export function getByPath(obj, dotPath) {
  return String(dotPath)
    .split(".")
    .reduce((acc, key) => (acc && typeof acc === "object" ? acc[key] : undefined), obj);
}

export function renderTemplateValue(value, record) {
  if (typeof value === "string") {
    return value.replace(/\{\{\s*([a-zA-Z0-9_.-]+)\s*\}\}/g, (_, key) => {
      const v = getByPath(record, key);
      return v === undefined || v === null ? "" : String(v);
    });
  }
  if (Array.isArray(value)) {
    return value.map((item) => renderTemplateValue(item, record));
  }
  if (value && typeof value === "object") {
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      out[k] = renderTemplateValue(v, record);
    }
    return out;
  }
  return value;
}

export function renderJsonTemplate(templateString, record) {
  const parsed = JSON.parse(templateString);
  return renderTemplateValue(parsed, record);
}
