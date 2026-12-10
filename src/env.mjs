import fs from "node:fs";
import path from "node:path";

/**
 * Minimal zero-dependency .env loader.
 * Does not override variables already set in process.env.
 */
export function loadDotEnv(filePath = path.resolve(process.cwd(), ".env")) {
  if (process.env.SCREEN_INBOX_NO_DOTENV === "1") return false;
  if (!fs.existsSync(filePath)) return false;
  const lines = fs.readFileSync(filePath, "utf8").split(/\r?\n/);
  for (const raw of lines) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim();
    let val = line.slice(eq + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    if (!(key in process.env)) {
      process.env[key] = val;
    }
  }
  return true;
}
