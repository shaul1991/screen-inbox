(() => {
  if (window.__SCREEN_INBOX_ACTIVE__) return;
  window.__SCREEN_INBOX_ACTIVE__ = true;

  const Z = 2147483645;
  const host = document.createElement("div");
  host.id = "screen-inbox-root";
  const shadow = host.attachShadow({ mode: "open" });
  document.documentElement.appendChild(host);

  shadow.innerHTML = `
    <style>
      .banner {
        position: fixed; top: 14px; left: 50%; transform: translateX(-50%);
        z-index: ${Z}; background: #0f172a; color: #fff; padding: 9px 16px;
        border-radius: 999px; font: 600 13px/1.4 -apple-system, sans-serif;
        box-shadow: 0 10px 25px rgba(0,0,0,0.25); display: flex; gap: 10px; align-items: center;
      }
      .banner button {
        background: #334155; color: #fff; border: none; border-radius: 999px;
        padding: 4px 10px; font-size: 12px; cursor: pointer; font-weight: 600;
      }
      .banner button.inbox-btn { background: #059669; }
      .highlight {
        position: fixed; z-index: ${Z - 1}; pointer-events: none;
        border: 2px solid #059669; background: rgba(16, 185, 129, 0.14);
        border-radius: 4px; display: none; box-sizing: border-box;
      }
      .modal-backdrop {
        position: fixed; inset: 0; z-index: ${Z}; background: rgba(15, 23, 42, 0.52);
        display: flex; align-items: center; justify-content: center; padding: 16px;
      }
      .modal {
        width: 440px; max-width: 100%; background: #fff; color: #0f172a;
        border-radius: 14px; padding: 20px; box-shadow: 0 20px 50px rgba(0,0,0,0.3);
        font: 13px/1.5 -apple-system, sans-serif;
      }
      .modal h2 { margin: 0 0 12px 0; font-size: 16px; display: flex; justify-content: space-between; align-items: center; }
      .preview { width: 100%; max-height: 170px; object-fit: contain; background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; margin-bottom: 12px; }
      .row { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; margin-bottom: 8px; }
      label { display: block; font-size: 11px; font-weight: 700; color: #475569; margin-bottom: 3px; }
      input, select, textarea {
        width: 100%; box-sizing: border-box; padding: 7px 9px; border: 1px solid #cbd5e1;
        border-radius: 7px; font: 13px/1.4 -apple-system, sans-serif;
      }
      textarea { min-height: 74px; resize: vertical; }
      .check-row { display: flex; align-items: center; gap: 6px; margin-top: 8px; font-size: 12px; color: #475569; }
      .check-row input { width: auto; }
      .actions { display: flex; justify-content: flex-end; gap: 8px; margin-top: 12px; }
      .btn { padding: 8px 14px; border-radius: 8px; border: 1px solid #cbd5e1; background: #fff; cursor: pointer; font-weight: 600; }
      .btn-primary { background: #059669; color: #fff; border-color: #059669; }
      .status { margin-top: 8px; font-size: 12px; color: #047857; }
      .status.err { color: #b91c1c; }
    </style>
    <div class="banner" id="banner">
      <span>screen-inbox · 건의할 UI 요소를 클릭하세요 (ESC 취소)</span>
      <button class="inbox-btn" id="open-inbox-btn">수신함 열기</button>
      <button id="cancel-btn">취소</button>
    </div>
    <div class="highlight" id="highlight"></div>
  `;

  const banner = shadow.getElementById("banner");
  const highlight = shadow.getElementById("highlight");
  const cancelBtn = shadow.getElementById("cancel-btn");
  const openInboxBtn = shadow.getElementById("open-inbox-btn");

  function cleanup() {
    window.removeEventListener("mousemove", onMove, true);
    window.removeEventListener("click", onClick, true);
    window.removeEventListener("keydown", onKey, true);
    host.remove();
    window.__SCREEN_INBOX_ACTIVE__ = false;
  }

  function buildSelector(el) {
    if (!el || el.nodeType !== 1) return "";
    if (el.id) return `#${CSS.escape(el.id)}`;
    const parts = [];
    let cur = el;
    while (cur && cur.nodeType === 1 && parts.length < 4) {
      let part = cur.tagName.toLowerCase();
      if (cur.classList && cur.classList.length > 0) {
        part += "." + Array.from(cur.classList).slice(0, 2).map((c) => CSS.escape(c)).join(".");
      }
      parts.unshift(part);
      cur = cur.parentElement;
    }
    return parts.join(" > ");
  }

  function onMove(e) {
    const el = document.elementFromPoint(e.clientX, e.clientY);
    if (!el || el === host || host.contains(el)) return;
    const r = el.getBoundingClientRect();
    highlight.style.display = "block";
    highlight.style.left = `${r.left}px`;
    highlight.style.top = `${r.top}px`;
    highlight.style.width = `${r.width}px`;
    highlight.style.height = `${r.height}px`;
  }

  function onKey(e) {
    if (e.key === "Escape") cleanup();
  }

  async function annotateScreenshot(rawDataUrl, rect) {
    return new Promise((resolve) => {
      const img = new Image();
      img.onload = () => {
        const dpr = img.width / window.innerWidth;
        const c = document.createElement("canvas");
        c.width = img.width;
        c.height = img.height;
        const ctx = c.getContext("2d");
        ctx.drawImage(img, 0, 0);

        const x = rect.left * dpr;
        const y = rect.top * dpr;
        const w = Math.max(rect.width * dpr, 16);
        const h = Math.max(rect.height * dpr, 16);

        ctx.strokeStyle = "#ef4444";
        ctx.lineWidth = Math.max(3, 3 * dpr);
        ctx.strokeRect(x, y, w, h);

        const pr = 14 * dpr;
        const px = Math.max(pr, x);
        const py = Math.max(pr, y);
        ctx.fillStyle = "#ef4444";
        ctx.beginPath();
        ctx.arc(px, py, pr, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = "#ffffff";
        ctx.font = `bold ${Math.round(13 * dpr)}px sans-serif`;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText("1", px, py);

        const pad = 24 * dpr;
        const cx = Math.max(0, x - pad);
        const cy = Math.max(0, y - pad);
        const cw = Math.min(img.width - cx, w + pad * 2);
        const ch = Math.min(img.height - cy, h + pad * 2);
        const crop = document.createElement("canvas");
        crop.width = Math.max(1, Math.round(cw));
        crop.height = Math.max(1, Math.round(ch));
        crop.getContext("2d").drawImage(c, cx, cy, cw, ch, 0, 0, crop.width, crop.height);

        resolve({
          annotated: c.toDataURL("image/png"),
          cropped: crop.toDataURL("image/png"),
        });
      };
      img.src = rawDataUrl;
    });
  }

  async function onClick(e) {
    if (e.composedPath().includes(host)) return;
    e.preventDefault();
    e.stopPropagation();

    const el = document.elementFromPoint(e.clientX, e.clientY);
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const selector = buildSelector(el);
    const elText = (el.innerText || el.getAttribute("aria-label") || "").trim().slice(0, 120);
    const cs = window.getComputedStyle(el);
    const styleHint = { color: cs.color, backgroundColor: cs.backgroundColor, fontSize: cs.fontSize };

    window.removeEventListener("mousemove", onMove, true);
    window.removeEventListener("click", onClick, true);
    banner.style.display = "none";
    highlight.style.display = "none";

    await new Promise((r) => setTimeout(r, 60));

    chrome.runtime.sendMessage({ type: "SCREEN_INBOX_CAPTURE" }, async (cap) => {
      if (!cap || !cap.ok) {
        alert("스크린샷 캡처에 실패했습니다: " + (cap?.error || "unknown"));
        cleanup();
        return;
      }
      const { annotated, cropped } = await annotateScreenshot(cap.dataUrl, rect);
      openModal({ annotated, cropped, raw: cap.dataUrl, rect, selector, elText, styleHint });
    });
  }

  function openModal(ctx) {
    const backdrop = document.createElement("div");
    backdrop.className = "modal-backdrop";
    backdrop.innerHTML = `
      <div class="modal">
        <h2><span>UI/UX 건의 · 버그 제보</span><span style="font-size:11px;color:#059669;">브라우저 저장</span></h2>
        <img class="preview" src="${ctx.annotated}" alt="Annotated preview">
        <div class="row">
          <div>
            <label>제보자 이름</label>
            <input id="si-name" placeholder="예: 기획팀 홍길동" value="내부 제보자">
          </div>
          <div>
            <label>역할</label>
            <select id="si-role">
              <option value="pm">기획자 (PM)</option>
              <option value="ops">운영자 (Ops)</option>
              <option value="exec">경영진 (Exec)</option>
              <option value="design">디자이너</option>
              <option value="qa">QA</option>
              <option value="dev">개발자</option>
            </select>
          </div>
        </div>
        <div class="row">
          <div>
            <label>유형</label>
            <select id="si-cat">
              <option value="ui_ux">UI/UX 개선</option>
              <option value="bug">버그 제보</option>
              <option value="feature">기능 제안</option>
              <option value="a11y">접근성 개선</option>
            </select>
          </div>
          <div>
            <label>중요도</label>
            <select id="si-sev">
              <option value="medium">보통 (medium)</option>
              <option value="high">높음 (high)</option>
              <option value="critical">긴급 (critical)</option>
              <option value="low">낮음 (low)</option>
            </select>
          </div>
        </div>
        <div style="margin-bottom:8px;">
          <label>한 줄 제목</label>
          <input id="si-title" placeholder="예: 결제 버튼이 배경과 대비가 낮아 잘 안 보임">
        </div>
        <div>
          <label>상세 건의 내용</label>
          <textarea id="si-desc" placeholder="어떻게 바뀌면 좋을지 또는 어떤 문제가 있는지 적어주세요."></textarea>
        </div>
        <label class="check-row">
          <input type="checkbox" id="si-sync" checked>
          <span>로컬 서버(127.0.0.1:4780)가 켜져 있으면 이메일/수신함에도 동시 동기화</span>
        </label>
        <div id="si-status" class="status"></div>
        <div class="actions">
          <button class="btn" id="si-close">닫기</button>
          <button class="btn btn-primary" id="si-send">브라우저에 저장하기</button>
        </div>
      </div>
    `;
    shadow.appendChild(backdrop);

    backdrop.querySelector("#si-close").addEventListener("click", cleanup);
    backdrop.querySelector("#si-send").addEventListener("click", () => {
      const title = backdrop.querySelector("#si-title").value.trim();
      const description = backdrop.querySelector("#si-desc").value.trim();
      const statusEl = backdrop.querySelector("#si-status");
      if (!title || !description) {
        statusEl.className = "status err";
        statusEl.textContent = "제목과 상세 건의 내용을 입력해 주세요.";
        return;
      }
      const btn = backdrop.querySelector("#si-send");
      btn.disabled = true;
      btn.textContent = "저장 중...";

      const payload = {
        schema_version: "1.0",
        source: {
          type: "internal_human",
          reporter_name: backdrop.querySelector("#si-name").value.trim() || "내부 제보자",
          reporter_role: backdrop.querySelector("#si-role").value,
          tool: "chrome-extension",
        },
        target: {
          url: location.href,
          page_title: document.title,
          viewport: {
            width: window.innerWidth,
            height: window.innerHeight,
            device_pixel_ratio: window.devicePixelRatio || 1,
          },
          user_agent: navigator.userAgent,
        },
        screenshots: {
          annotated: ctx.annotated,
          cropped: ctx.cropped,
          annotations: [
            {
              index: 1,
              x: ctx.rect.left,
              y: ctx.rect.top,
              w: ctx.rect.width,
              h: ctx.rect.height,
              note: title,
            },
          ],
        },
        feedback: {
          category: backdrop.querySelector("#si-cat").value,
          severity: backdrop.querySelector("#si-sev").value,
          title,
          description,
        },
        technical_context: {
          dom_selector: ctx.selector,
          element_text: ctx.elText,
          computed_style_hint: ctx.styleHint,
        },
      };

      const trySync = backdrop.querySelector("#si-sync").checked;
      chrome.runtime.sendMessage({ type: "SCREEN_INBOX_SAVE", payload, trySync }, (res) => {
        if (res && res.ok) {
          statusEl.className = "status";
          const syncNote = res.sync_status === "synced" ? " (+ 로컬 서버 동기화됨)" : " (브라우저 로컬 저장)";
          statusEl.innerHTML = `저장 완료${syncNote}! <button id="si-open-inbox" style="margin-left:6px;padding:3px 8px;border-radius:6px;border:1px solid #059669;background:#ecfdf5;color:#047857;cursor:pointer;font-weight:700;">내장 수신함 열기</button>`;
          statusEl.querySelector("#si-open-inbox").addEventListener("click", () => {
            chrome.runtime.sendMessage({ type: "SCREEN_INBOX_OPEN_INBOX" });
            cleanup();
          });
          btn.textContent = "저장 완료";
        } else {
          statusEl.className = "status err";
          statusEl.textContent = "저장 실패: " + (res?.error || "unknown");
          btn.disabled = false;
          btn.textContent = "다시 저장하기";
        }
      });
    });
  }

  openInboxBtn.addEventListener("click", () => {
    chrome.runtime.sendMessage({ type: "SCREEN_INBOX_OPEN_INBOX" });
    cleanup();
  });
  cancelBtn.addEventListener("click", cleanup);
  window.addEventListener("mousemove", onMove, true);
  window.addEventListener("click", onClick, true);
  window.addEventListener("keydown", onKey, true);
})();
