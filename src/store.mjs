import fs from "node:fs";
import path from "node:path";

/**
 * Local file-based store for screenshots, report.json, and triage metadata.
 * Keeps everything inspectable on localhost with zero database setup.
 */
export class LocalReportStore {
  constructor(baseDir) {
    this.baseDir = path.resolve(baseDir);
    fs.mkdirSync(this.baseDir, { recursive: true });
    this.indexPath = path.join(this.baseDir, "index.json");
  }

  _readIndex() {
    if (!fs.existsSync(this.indexPath)) return [];
    try {
      return JSON.parse(fs.readFileSync(this.indexPath, "utf8"));
    } catch {
      return [];
    }
  }

  _writeIndex(items) {
    fs.writeFileSync(this.indexPath, JSON.stringify(items, null, 2), "utf8");
  }

  _saveImageIfDataUrl(dir, filename, value) {
    if (!value || typeof value !== "string") return null;
    const m = value.match(/^data:image\/(png|jpeg|jpg|webp);base64,(.+)$/);
    if (m) {
      const ext = m[1] === "jpeg" ? "jpg" : m[1];
      const outName = `${filename}.${ext}`;
      const outPath = path.join(dir, outName);
      fs.writeFileSync(outPath, Buffer.from(m[2], "base64"));
      return outName;
    }
    // If local existing file path was provided (e.g. CLI/MCP AI reporter), copy it in
    if (fs.existsSync(value) && fs.statSync(value).isFile()) {
      const ext = path.extname(value) || ".png";
      const outName = `${filename}${ext}`;
      fs.copyFileSync(value, path.join(dir, outName));
      return outName;
    }
    return value;
  }

  save(report) {
    const safeId = report.id.replace(/[^a-zA-Z0-9_-]/g, "_");
    const reportDir = path.join(this.baseDir, safeId);
    fs.mkdirSync(reportDir, { recursive: true });

    const stored = structuredClone(report);
    stored.id = safeId;

    const annotatedFile = this._saveImageIfDataUrl(reportDir, "annotated", report.screenshots.annotated);
    const croppedFile = this._saveImageIfDataUrl(reportDir, "cropped", report.screenshots.cropped);
    const rawFile = this._saveImageIfDataUrl(reportDir, "raw", report.screenshots.raw);

    stored.screenshots.annotated = annotatedFile || report.screenshots.annotated;
    if (croppedFile) stored.screenshots.cropped = croppedFile;
    if (rawFile) stored.screenshots.raw = rawFile;

    const reportJsonPath = path.join(reportDir, "report.json");
    fs.writeFileSync(reportJsonPath, JSON.stringify(stored, null, 2), "utf8");

    const record = {
      id: safeId,
      created_at: stored.created_at,
      triage_status: "pending",
      triage_note: "",
      triage_updated_at: null,
      source: stored.source,
      target: stored.target,
      feedback: stored.feedback,
      screenshots: stored.screenshots,
      technical_context: stored.technical_context || {},
      dir: reportDir,
      report_json: reportJsonPath,
    };

    const items = this._readIndex().filter((x) => x.id !== safeId);
    items.unshift(record);
    this._writeIndex(items);
    return record;
  }

  list({ status, sourceType } = {}) {
    let items = this._readIndex();
    if (status) items = items.filter((x) => x.triage_status === status);
    if (sourceType) items = items.filter((x) => x.source?.type === sourceType);
    return items;
  }

  get(id) {
    const safeId = id.replace(/[^a-zA-Z0-9_-]/g, "_");
    return this._readIndex().find((x) => x.id === safeId) || null;
  }

  updateTriage(id, { status, note = "" }) {
    const allowed = new Set(["pending", "accepted", "hold", "rejected", "resolved"]);
    if (!allowed.has(status)) {
      throw new Error(`Invalid triage status: ${status}`);
    }
    const safeId = id.replace(/[^a-zA-Z0-9_-]/g, "_");
    const items = this._readIndex();
    const target = items.find((x) => x.id === safeId);
    if (!target) return null;
    target.triage_status = status;
    target.triage_note = note;
    target.triage_updated_at = new Date().toISOString();
    this._writeIndex(items);
    return target;
  }
}
