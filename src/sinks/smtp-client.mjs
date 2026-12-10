import tls from "node:tls";
import net from "node:net";

function extractAddr(value) {
  const m = String(value || "").match(/<([^>]+)>/);
  return (m ? m[1] : String(value || "")).trim();
}

/**
 * Zero-dependency SMTP client supporting:
 * - Implicit TLS (SMTPS, port 465 — e.g. Gmail / Naver Works SSL)
 * - Explicit TLS (STARTTLS, port 587 — e.g. Naver Works / Gmail / Office 365)
 * - Plain TCP (secure: false, starttls: false — for local mock testing)
 */
export function sendSmtpMail({
  host = "smtp.gmail.com",
  port = 465,
  secure = port === 465,
  starttls = !secure && port === 587,
  user,
  pass,
  from,
  to,
  rawMessage,
  timeoutMs = 15000,
}) {
  const recipients = Array.isArray(to) ? to : [to];
  if (!user || !pass) throw new Error("SMTP user and pass are required");
  if (!from || recipients.length === 0) throw new Error("SMTP from and to are required");

  return new Promise((resolve, reject) => {
    let socket = secure
      ? tls.connect({ host, port, servername: host })
      : net.connect({ host, port });

    let settled = false;
    let buf = "";
    let pending = null;

    const fail = (err) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      reject(err);
    };

    const readReply = () =>
      new Promise((res, rej) => {
        pending = { res, rej };
        flushBuffer();
      });

    const flushBuffer = () => {
      if (!pending) return;
      const lines = buf.split("\r\n");
      // Check for complete SMTP reply (last complete line has space after 3-digit code: "250 OK")
      for (let i = 0; i < lines.length - 1; i++) {
        const line = lines[i];
        if (/^\d{3} /.test(line)) {
          const code = Number(line.slice(0, 3));
          const fullReply = lines.slice(0, i + 1).join("\n");
          buf = lines.slice(i + 1).join("\r\n");
          const p = pending;
          pending = null;
          p.res({ code, text: fullReply });
          return;
        }
      }
    };

    const onData = (chunk) => {
      buf += chunk.toString("utf8");
      flushBuffer();
    };
    const onTimeout = () => fail(new Error("SMTP connection timed out"));

    const attachSocket = (s) => {
      s.setTimeout(timeoutMs);
      s.on("data", onData);
      s.on("error", fail);
      s.on("timeout", onTimeout);
    };

    const detachSocket = (s) => {
      s.off("data", onData);
      s.off("error", fail);
      s.off("timeout", onTimeout);
    };

    attachSocket(socket);

    const cmd = async (line, expectedCodes) => {
      socket.write(`${line}\r\n`);
      const reply = await readReply();
      if (!expectedCodes.includes(reply.code)) {
        throw new Error(`SMTP error (${reply.code}): ${reply.text}`);
      }
      return reply;
    };

    const upgradeToTls = () =>
      new Promise((res, rej) => {
        const plain = socket;
        detachSocket(plain);
        buf = "";
        const tlsSock = tls.connect({ socket: plain, servername: host });
        tlsSock.once("error", rej);
        tlsSock.once("secureConnect", () => {
          tlsSock.off("error", rej);
          socket = tlsSock;
          attachSocket(socket);
          res();
        });
      });

    (async () => {
      try {
        const greeting = await readReply();
        if (greeting.code !== 220) throw new Error(`Unexpected SMTP greeting: ${greeting.text}`);

        await cmd("EHLO screen-inbox.local", [250]);
        if (starttls) {
          await cmd("STARTTLS", [220]);
          await upgradeToTls();
          await cmd("EHLO screen-inbox.local", [250]);
        }
        await cmd("AUTH LOGIN", [334]);
        await cmd(Buffer.from(user, "utf8").toString("base64"), [334]);
        await cmd(Buffer.from(pass, "utf8").toString("base64"), [235]);
        await cmd(`MAIL FROM:<${extractAddr(from)}>`, [250]);
        for (const rcpt of recipients) {
          await cmd(`RCPT TO:<${extractAddr(rcpt)}>`, [250, 251]);
        }
        await cmd("DATA", [354]);

        // RFC 5321 dot-stuffing
        const stuffed = rawMessage.replace(/\r?\n/g, "\r\n").replace(/^\./gm, "..");
        socket.write(`${stuffed}\r\n.\r\n`);
        const dataReply = await readReply();
        if (dataReply.code !== 250) throw new Error(`SMTP DATA rejected (${dataReply.code}): ${dataReply.text}`);

        socket.write("QUIT\r\n");
        socket.end();
        if (!settled) {
          settled = true;
          resolve({ ok: true, response: dataReply.text });
        }
      } catch (err) {
        fail(err);
      }
    })();
  });
}
