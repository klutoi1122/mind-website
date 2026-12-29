const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");

const PORT = Number(process.env.PORT || 3000);
const TOKEN = process.env.TELEGRAM_BOT_TOKEN;
const CHAT_ID = process.env.TELEGRAM_CHAT_ID;
const ROOT = path.join(__dirname, "public");
const MIME = { ".html":"text/html; charset=utf-8", ".svg":"image/svg+xml", ".png":"image/png", ".jpg":"image/jpeg", ".css":"text/css", ".js":"text/javascript" };
const recent = new Map();

function json(res, status, data) {
  res.writeHead(status, { "Content-Type":"application/json; charset=utf-8", "Cache-Control":"no-store" });
  res.end(JSON.stringify(data));
}
function readBody(req) {
  return new Promise((resolve, reject) => {
    let body = "";
    req.on("data", chunk => {
      body += chunk;
      if (body.length > 12_000) { reject(new Error("Слишком большой запрос")); req.destroy(); }
    });
    req.on("end", () => {
      try { resolve(JSON.parse(body || "{}")); } catch { reject(new Error("Некорректный JSON")); }
    });
    req.on("error", reject);
  });
}
function clean(value, max) {
  return String(value || "").replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, max);
}
async function handleLead(req, res) {
  const ip = (req.headers["x-forwarded-for"] || req.socket.remoteAddress || "unknown").toString().split(",")[0].trim();
  const now = Date.now();
  const previous = recent.get(ip) || 0;
  if (now - previous < 30_000) return json(res, 429, { error:"Подождите немного перед следующей заявкой." });
  const data = await readBody(req);
  const name = clean(data.name, 70);
  const contact = clean(data.contact, 120);
  const direction = clean(data.direction, 80);
  const details = clean(data.details, 1200);
  if (!name || !contact || !direction) return json(res, 400, { error:"Заполните имя, контакт и направление." });
  if (!TOKEN || !CHAT_ID) return json(res, 503, { error:"Сервер ещё не настроен. Попробуйте позже." });

  const text = [
    "📩 Новая заявка MIND",
    `Имя: ${name}`,
    `Контакт: ${contact}`,
    `Направление: ${direction}`,
    `Задача: ${details || "Нужна консультация"}`
  ].join("\n");

  const tg = await fetch(`https://api.telegram.org/bot${TOKEN}/sendMessage`, {
    method:"POST",
    headers:{ "Content-Type":"application/json" },
    body:JSON.stringify({ chat_id:CHAT_ID, text })
  });
  const result = await tg.json();
  if (!tg.ok || !result.ok) {
    console.error("Telegram delivery failed:", result.description || tg.status);
    return json(res, 502, { error:"Не удалось доставить заявку в Telegram. Попробуйте позже." });
  }
  recent.set(ip, now);
  return json(res, 200, { ok:true });
}
const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, "http://localhost");
    if (req.method === "POST" && url.pathname === "/api/lead") return await handleLead(req, res);
    if (req.method !== "GET" && req.method !== "HEAD") return json(res, 405, { error:"Метод не поддерживается" });
    let pathname = decodeURIComponent(url.pathname);
    if (pathname === "/") pathname = "/index.html";
    const file = path.resolve(ROOT, "." + pathname);
    if (!file.startsWith(ROOT + path.sep)) return json(res, 403, { error:"Запрещено" });
    fs.readFile(file, (err, content) => {
      if (err) return json(res, 404, { error:"Страница не найдена" });
      res.writeHead(200, { "Content-Type":MIME[path.extname(file)] || "application/octet-stream", "X-Content-Type-Options":"nosniff", "Referrer-Policy":"strict-origin-when-cross-origin" });
      res.end(req.method === "HEAD" ? undefined : content);
    });
  } catch (err) {
    console.error("Request error:", err.message);
    if (!res.headersSent) json(res, 400, { error:"Не удалось обработать запрос." });
  }
});
server.listen(PORT, "0.0.0.0", () => console.log(`MIND is running on port ${PORT}`));
