import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

/**
 * Zero-dependency SQLite3 store (built-in node:sqlite, WAL mode)
 * paired with local screenshot/report artifact files.
 */
export class LocalReportStore {
  constructor(baseDir) {
    this.baseDir = path.resolve(baseDir);
    fs.mkdirSync(this.baseDir, { recursive: true });
    this.dbPath = path.join(this.baseDir, "screen-inbox.db");
    this.db = new DatabaseSync(this.dbPath);
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      CREATE TABLE IF NOT EXISTS reports (
        id TEXT PRIMARY KEY,
        created_at TEXT NOT NULL,
        triage_status TEXT NOT NULL DEFAULT 'pending',
        triage_note TEXT NOT NULL DEFAULT '',
        triage_updated_at TEXT,
        source_type TEXT NOT NULL,
        reporter_name TEXT NOT NULL,
        reporter_role TEXT,
        category TEXT NOT NULL,
        severity TEXT,
        title TEXT NOT NULL,
        description TEXT NOT NULL,
        target_url TEXT NOT NULL,
        dir TEXT NOT NULL,
        report_json TEXT NOT NULL,
        payload_json TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_reports_status ON reports(triage_status);
      CREATE INDEX IF NOT EXISTS idx_reports_created ON reports(created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_reports_source ON reports(source_type);
    `);
  }

  close() {
    if (this.db) {
      this.db.close();
      this.db = null;
    }
  }

  _saveImageIfDataUrl(dir, filename, value) {
    if (!value || typeof value !== "string") return null;
    const m = value.match(/^data:image\/(png|jpeg|jpg|webp);base64,(.+)$/);
    if (m) {
      const ext = m[1] === "jpeg" ? "jpg" : m[1];
      const outName = `${filename}.${ext}`;
      fs.writeFileSync(path.join(dir, outName), Buffer.from(m[2], "base64"));
      return outName;
    }
    if (fs.existsSync(value) && fs.statSync(value).isFile()) {
      const ext = path.extname(value) || ".png";
      const outName = `${filename}${ext}`;
      fs.copyFileSync(value, path.join(dir, outName));
      return outName;
    }
    return value;
  }

  _rowToRecord(row) {
    if (!row) return null;
    const payload = JSON.parse(row.payload_json);
    return {
      id: row.id,
      created_at: row.created_at,
      triage_status: row.triage_status,
      triage_note: row.triage_note,
      triage_updated_at: row.triage_updated_at,
      source: payload.source,
      target: payload.target,
      feedback: payload.feedback,
      screenshots: payload.screenshots,
      technical_context: payload.technical_context || {},
      dir: row.dir,
      report_json: row.report_json,
    };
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

    const stmt = this.db.prepare(`
      INSERT OR REPLACE INTO reports (
        id, created_at, triage_status, triage_note, triage_updated_at,
        source_type, reporter_name, reporter_role, category, severity,
        title, description, target_url, dir, report_json, payload_json
      ) VALUES (?, ?, 'pending', '', NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    stmt.run(
      safeId,
      stored.created_at,
      stored.source.type,
      stored.source.reporter_name,
      stored.source.reporter_role || null,
      stored.feedback.category,
      stored.feedback.severity || "medium",
      stored.feedback.title,
      stored.feedback.description,
      stored.target.url,
      reportDir,
      reportJsonPath,
      JSON.stringify(stored)
    );

    return this.get(safeId);
  }

  list({ status, sourceType, category, q } = {}) {
    const clauses = [];
    const params = [];
    if (status) {
      clauses.push("triage_status = ?");
      params.push(status);
    }
    if (sourceType) {
      clauses.push("source_type = ?");
      params.push(sourceType);
    }
    if (category) {
      clauses.push("category = ?");
      params.push(category);
    }
    if (q) {
      clauses.push("(title LIKE ? OR description LIKE ? OR target_url LIKE ?)");
      const like = `%${q}%`;
      params.push(like, like, like);
    }
    const where = clauses.length > 0 ? `WHERE ${clauses.join(" AND ")}` : "";
    const rows = this.db
      .prepare(`SELECT * FROM reports ${where} ORDER BY created_at DESC`)
      .all(...params);
    return rows.map((r) => this._rowToRecord(r));
  }

  get(id) {
    const safeId = id.replace(/[^a-zA-Z0-9_-]/g, "_");
    const row = this.db.prepare("SELECT * FROM reports WHERE id = ?").get(safeId);
    return this._rowToRecord(row);
  }

  updateTriage(id, { status, note = "" }) {
    const allowed = new Set(["pending", "accepted", "hold", "rejected", "resolved"]);
    if (!allowed.has(status)) {
      throw new Error(`Invalid triage status: ${status}`);
    }
    const safeId = id.replace(/[^a-zA-Z0-9_-]/g, "_");
    const now = new Date().toISOString();
    const res = this.db
      .prepare("UPDATE reports SET triage_status = ?, triage_note = ?, triage_updated_at = ? WHERE id = ?")
      .run(status, note, now, safeId);
    if (res.changes === 0) return null;
    return this.get(safeId);
  }
}
