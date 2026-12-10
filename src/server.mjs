import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { validateReport } from "./validator.mjs";
import { LocalReportStore } from "./store.mjs";
import { EmailSink } from "./sinks/email-sink.mjs";

const MAX_BODY_BYTES = 15 * 1024 * 1024; // 15MB for base64 screenshots

function loadSiteConfig(configPath) {
  if (!configPath || !fs.existsSync(configPath)) return { default_sink: "email", sites: {} };
  try {
    return JSON.parse(fs.readFileSync(configPath, "utf8"));
  } catch {
    return { default_sink: "email", sites: {} };
  }
}

function resolveSiteConfig(config, targetUrl) {
  try {
    const host = new URL(targetUrl).host;
    const hostname = new URL(targetUrl).hostname;
    return config.sites?.[host] || config.sites?.[hostname] || {};
  } catch {
    return {};
  }
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on("data", (c) => {
      total += c.length;
      if (total > MAX_BODY_BYTES) {
        reject(new Error("Payload too large"));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on("end", () => {
      try {
        const raw = Buffer.concat(chunks).toString("utf8");
        resolve(raw ? JSON.parse(raw) : {});
      } catch (e) {
        reject(new Error("Invalid JSON body"));
      }
    });
    req.on("error", reject);
  });
}

function sendJson(res, status, data) {
  const body = JSON.stringify(data, null, 2);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
  });
  res.end(body);
}

function setCorsHeaders(req, res) {
  const origin = req.headers.origin || "";
  if (
    origin.startsWith("chrome-extension://") ||
    origin.startsWith("http://localhost:") ||
    origin.startsWith("http://127.0.0.1:") ||
    origin === "http://localhost" ||
    origin === "http://127.0.0.1"
  ) {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Access-Control-Allow-Methods", "GET, POST, PATCH, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type, X-Screen-Inbox-Token");
  }
}

function renderInboxPage() {
  return `<!doctype html>
<html lang="ko">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>screen-inbox — Local UI/UX Feedback & Triage Hub</title>
<style>
  * { box-sizing: border-box; }
  body { margin: 0; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; background: #f8fafc; color: #0f172a; }
  header { background: #ffffff; border-bottom: 1px solid #e2e8f0; padding: 16px 24px; display: flex; justify-content: space-between; align-items: center; }
  header h1 { margin: 0; font-size: 18px; display: flex; align-items: center; gap: 10px; }
  .pill { font-size: 11px; background: #ecfdf5; color: #047857; border: 1px solid #6ee7b7; padding: 2px 8px; border-radius: 999px; font-weight: 700; }
  .nav { display: flex; gap: 10px; align-items: center; }
  .btn { font-size: 13px; padding: 7px 12px; border-radius: 8px; border: 1px solid #cbd5e1; background: #fff; color: #0f172a; cursor: pointer; text-decoration: none; font-weight: 600; }
  .btn:hover { background: #f1f5f9; }
  .btn-primary { background: #059669; color: #fff; border-color: #059669; }
  .btn-primary:hover { background: #047857; }
  main { max-width: 1120px; margin: 24px auto; padding: 0 20px; }
  .filters { display: flex; gap: 8px; margin-bottom: 18px; flex-wrap: wrap; }
  .filters button.active { background: #0f172a; color: #fff; border-color: #0f172a; }
  .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(340px, 1fr)); gap: 16px; }
  .card { background: #fff; border: 1px solid #e2e8f0; border-radius: 12px; overflow: hidden; display: flex; flex-direction: column; }
  .thumb { width: 100%; height: 190px; object-fit: cover; background: #f1f5f9; border-bottom: 1px solid #e2e8f0; cursor: pointer; }
  .card-body { padding: 14px 16px; flex: 1; display: flex; flex-direction: column; gap: 8px; }
  .badges { display: flex; gap: 6px; flex-wrap: wrap; }
  .b { font-size: 11px; font-weight: 700; padding: 2px 8px; border-radius: 999px; }
  .b-human { background: #ecfdf5; color: #047857; }
  .b-ai { background: #eef2ff; color: #4338ca; }
  .b-pending { background: #fef3c7; color: #92400e; }
  .b-accepted { background: #dcfce7; color: #166534; }
  .b-rejected { background: #fee2e2; color: #991b1b; }
  .b-hold { background: #e2e8f0; color: #334155; }
  .title { font-size: 15px; font-weight: 700; margin: 0; }
  .desc { font-size: 13px; color: #475569; margin: 0; line-height: 1.5; }
  .meta { font-size: 12px; color: #64748b; word-break: break-all; }
  .actions { display: flex; gap: 6px; flex-wrap: wrap; margin-top: auto; padding-top: 8px; border-top: 1px solid #f1f5f9; }
  .actions button, .actions a { font-size: 12px; padding: 5px 9px; border-radius: 6px; border: 1px solid #cbd5e1; background: #fff; color: #0f172a; cursor: pointer; text-decoration: none; font-weight: 600; }
  .actions button.ok { border-color: #10b981; color: #047857; }
  .actions button.no { border-color: #ef4444; color: #b91c1c; }
  .empty { text-align: center; padding: 56px 20px; background: #fff; border: 1px dashed #cbd5e1; border-radius: 12px; color: #64748b; }
</style>
</head>
<body>
  <header>
    <h1>screen-inbox <span class="pill">localhost MVP · Email-First</span></h1>
    <div class="nav">
      <a class="btn" href="/demo">테스트 데모 페이지 열기</a>
      <button class="btn btn-primary" onclick="loadReports()">새로고침</button>
    </div>
  </header>
  <main>
    <div class="filters">
      <button class="btn active" data-filter="all" onclick="setFilter('all', this)">전체</button>
      <button class="btn" data-filter="pending" onclick="setFilter('pending', this)">검토 대기</button>
      <button class="btn" data-filter="accepted" onclick="setFilter('accepted', this)">승인됨 (AI 전달 가능)</button>
      <button class="btn" data-filter="hold" onclick="setFilter('hold', this)">보류</button>
      <button class="btn" data-filter="rejected" onclick="setFilter('rejected', this)">거절</button>
    </div>
    <div id="list" class="grid"></div>
  </main>
<script>
let currentFilter = 'all';
function setFilter(f, btn) {
  currentFilter = f;
  document.querySelectorAll('.filters button').forEach(b => b.classList.remove('active'));
  btn.classList.add('active');
  loadReports();
}
async function triage(id, status) {
  await fetch('/api/reports/' + encodeURIComponent(id) + '/triage', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ status })
  });
  loadReports();
}
function copyAiPrompt(r) {
  const prompt = [
    '[screen-inbox 승인된 UI/UX 건의]',
    '제목: ' + r.feedback.title,
    '내용: ' + r.feedback.description,
    '대상 URL: ' + r.target.url,
    'DOM 셀렉터: ' + (r.technical_context?.dom_selector || '-'),
    'report.json 경로: ' + r.report_json,
    '어노테이션 스크린샷: ' + r.dir + '/' + r.screenshots.annotated,
    '위 스크린샷과 report.json을 검토해 원인을 분석하고 수정안(코드 diff)을 제안해 주세요.'
  ].join('\\n');
  navigator.clipboard.writeText(prompt).then(() => alert('로컬 AI(claude/codex/agy)용 프롬프트를 복사했습니다!'));
}
async function loadReports() {
  const q = currentFilter === 'all' ? '' : '?status=' + encodeURIComponent(currentFilter);
  const res = await fetch('/api/reports' + q);
  const data = await res.json();
  const root = document.getElementById('list');
  if (!data.reports || data.reports.length === 0) {
    root.className = '';
    root.innerHTML = '<div class="empty">아직 접수된 제보가 없습니다.<br><br>크롬 익스텐션을 로드해 <strong>/demo</strong> 페이지에서 요소를 클릭해 첫 제보를 보내보세요!</div>';
    return;
  }
  root.className = 'grid';
  root.innerHTML = data.reports.map(r => {
    const isAi = r.source.type === 'internal_ai';
    const imgUrl = '/outbox/' + encodeURIComponent(r.id) + '/' + encodeURIComponent(r.screenshots.annotated);
    const emailUrl = '/outbox/' + encodeURIComponent(r.id) + '/email-preview.html';
    return \`<article class="card">
      <a href="\${imgUrl}" target="_blank"><img class="thumb" src="\${imgUrl}" alt="screenshot"></a>
      <div class="card-body">
        <div class="badges">
          <span class="b \${isAi ? 'b-ai' : 'b-human'}">\${isAi ? 'AI 제보' : '내부자'}</span>
          <span class="b b-\${r.triage_status}">\${r.triage_status}</span>
          <span class="b b-hold">\${r.feedback.category}</span>
        </div>
        <h2 class="title">\${r.feedback.title}</h2>
        <p class="desc">\${r.feedback.description}</p>
        <div class="meta">\${r.source.reporter_name} (\${r.source.reporter_role || 'other'}) · \${r.target.url}</div>
        <div class="actions">
          <button class="ok" onclick="triage('\${r.id}', 'accepted')">승인</button>
          <button onclick="triage('\${r.id}', 'hold')">보류</button>
          <button class="no" onclick="triage('\${r.id}', 'rejected')">거절</button>
          <a href="\${emailUrl}" target="_blank">이메일 보기</a>
          <button onclick='copyAiPrompt(\${JSON.stringify(r).replace(/'/g, "&#39;")})'>AI 프롬프트 복사</button>
        </div>
      </div>
    </article>\`;
  }).join('');
}
loadReports();
</script>
</body>
</html>`;
}

function renderDemoPage() {
  return `<!doctype html>
<html lang="ko">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>screen-inbox 테스트 데모 페이지</title>
<style>
  body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; margin: 0; padding: 40px 24px; background: #f8fafc; color: #0f172a; }
  .wrap { max-width: 720px; margin: 0 auto; background: #fff; border: 1px solid #e2e8f0; border-radius: 14px; padding: 28px; }
  h1 { margin-top: 0; }
  .bad-btn { background: #e5e7eb; color: #9ca3af; border: none; padding: 10px 18px; border-radius: 6px; font-size: 13px; cursor: pointer; }
  .card { margin-top: 20px; padding: 16px; border: 1px solid #e2e8f0; border-radius: 10px; }
  .links { margin-top: 24px; font-size: 14px; }
</style>
</head>
<body>
  <div class="wrap">
    <h1>screen-inbox 데모 페이지</h1>
    <p>크롬 익스텐션(<code>extension/</code>)을 로드한 뒤, 툴바 아이콘을 눌러 아래 버튼이나 카드를 클릭해 UI/UX 건의를 보내보세요.</p>
    <div class="card">
      <h3>의도적으로 대비가 낮은 결제 버튼 (테스트용)</h3>
      <p>기획자·운영자가 "버튼이 잘 안 보여요"라고 스크린샷 핀을 찍어 제보하는 시나리오를 바로 테스트할 수 있습니다.</p>
      <button id="demo-checkout-btn" class="bad-btn">결제하기 (대비 부족 예시)</button>
    </div>
    <div class="links">
      <a href="/">← 로컬 수신함(Inbox)으로 돌아가기</a>
    </div>
  </div>
</body>
</html>`;
}

export function createServer({
  host = "127.0.0.1",
  port = 4780,
  outboxDir = path.resolve(process.cwd(), "outbox"),
  configPath = path.resolve(process.cwd(), "sinks.config.json"),
  token = process.env.SCREEN_INBOX_TOKEN || "",
  sink = null,
} = {}) {
  const store = new LocalReportStore(outboxDir);
  const emailSink = sink || new EmailSink();

  const server = http.createServer(async (req, res) => {
    setCorsHeaders(req, res);
    if (req.method === "OPTIONS") {
      res.writeHead(204);
      res.end();
      return;
    }

    const parsedUrl = new URL(req.url, `http://${host}:${port}`);
    const pathname = parsedUrl.pathname;

    try {
      // Static UI pages
      if (req.method === "GET" && pathname === "/") {
        res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
        res.end(renderInboxPage());
        return;
      }
      if (req.method === "GET" && pathname === "/demo") {
        res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
        res.end(renderDemoPage());
        return;
      }
      if (req.method === "GET" && pathname === "/health") {
        sendJson(res, 200, { ok: true, service: "screen-inbox", host, port });
        return;
      }

      // Serve outbox artifacts safely (screenshots & email previews)
      if (req.method === "GET" && pathname.startsWith("/outbox/")) {
        const rel = decodeURIComponent(pathname.slice("/outbox/".length));
        const targetPath = path.resolve(outboxDir, rel);
        if (!targetPath.startsWith(path.resolve(outboxDir) + path.sep) || !fs.existsSync(targetPath)) {
          sendJson(res, 404, { error: "Not found" });
          return;
        }
        const ext = path.extname(targetPath).toLowerCase();
        const mime =
          ext === ".png" ? "image/png" :
          ext === ".jpg" || ext === ".jpeg" ? "image/jpeg" :
          ext === ".html" ? "text/html; charset=utf-8" :
          ext === ".json" ? "application/json; charset=utf-8" :
          "application/octet-stream";
        res.writeHead(200, { "Content-Type": mime });
        fs.createReadStream(targetPath).pipe(res);
        return;
      }

      // Token guard for write APIs if SCREEN_INBOX_TOKEN is configured
      if (token && (req.method === "POST" || req.method === "PATCH")) {
        const supplied = req.headers["x-screen-inbox-token"] || "";
        if (supplied !== token) {
          sendJson(res, 401, { error: "Unauthorized: invalid X-Screen-Inbox-Token" });
          return;
        }
      }

      // List reports (supports ?status=, ?source_type=, ?category=, ?q=)
      if (req.method === "GET" && pathname === "/api/reports") {
        const status = parsedUrl.searchParams.get("status") || undefined;
        const sourceType = parsedUrl.searchParams.get("source_type") || undefined;
        const category = parsedUrl.searchParams.get("category") || undefined;
        const q = parsedUrl.searchParams.get("q") || undefined;
        sendJson(res, 200, { reports: store.list({ status, sourceType, category, q }) });
        return;
      }

      // Submit report
      if (req.method === "POST" && pathname === "/api/reports") {
        const body = await readJsonBody(req);
        const enriched = {
          schema_version: "1.0",
          id: body.id || `fb_${Date.now()}_${crypto.randomBytes(3).toString("hex")}`,
          created_at: body.created_at || new Date().toISOString(),
          ...body,
        };
        const check = validateReport(enriched);
        if (!check.ok) {
          sendJson(res, 400, { ok: false, errors: check.errors });
          return;
        }
        const record = store.save(check.report);
        const cfg = loadSiteConfig(configPath);
        const siteCfg = resolveSiteConfig(cfg, record.target.url);
        const sinkResult = await emailSink.send(record, siteCfg);

        sendJson(res, 201, {
          ok: true,
          id: record.id,
          triage_status: record.triage_status,
          preview_url: `http://${host}:${port}/outbox/${encodeURIComponent(record.id)}/email-preview.html`,
          inbox_url: `http://${host}:${port}/`,
          sink: sinkResult,
        });
        return;
      }

      // Update triage status
      const triageMatch = pathname.match(/^\/api\/reports\/([^/]+)\/triage$/);
      if (req.method === "PATCH" && triageMatch) {
        const id = decodeURIComponent(triageMatch[1]);
        const body = await readJsonBody(req);
        const updated = store.updateTriage(id, { status: body.status, note: body.note || "" });
        if (!updated) {
          sendJson(res, 404, { error: "Report not found" });
          return;
        }
        sendJson(res, 200, { ok: true, report: updated });
        return;
      }

      sendJson(res, 404, { error: "Not found" });
    } catch (err) {
      sendJson(res, 500, { ok: false, error: err.message });
    }
  });

  return { server, store, emailSink };
}
