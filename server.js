/* ==========================================================================
   server.js — Gerenciador do site Esatto Modelagem
   Node puro + SQLite nativo (node:sqlite) — zero dependências.
   · Site:   http://localhost:5182/
   · Painel: http://localhost:5182/admin/   (senha inicial: esatto-admin)
   "Publicar" regenera o index.html (marcadores <!--#KEY-->) e o config.js.
   ========================================================================== */
const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { DatabaseSync } = require("node:sqlite");

const ROOT = __dirname;
const PORT = Number(process.env.PORT) || 5182;   // PORT permite subir uma cópia para testes
const APP_VERSION = "1.0.0";
// CSP do painel: bloqueia script/objeto externos, libera só as fontes do Google.
const CSP_PAINEL = "default-src 'self'; base-uri 'none'; object-src 'none'; frame-ancestors 'none'; " +
  "form-action 'self'; img-src 'self' data: https:; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; " +
  "font-src https://fonts.gstatic.com; script-src 'self' 'unsafe-inline'; connect-src 'self'";
const UPLOAD_DIR = path.join(ROOT, "assets", "img", "uploads");
fs.mkdirSync(path.join(ROOT, "data"), { recursive: true });
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

const db = new DatabaseSync(path.join(ROOT, "data", "site.db"));
db.exec(`
  CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS services (id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL, text TEXT, sort INTEGER DEFAULT 0);
  CREATE TABLE IF NOT EXISTS portfolio (id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL, subtitle TEXT, image TEXT, sort INTEGER DEFAULT 0);
  CREATE TABLE IF NOT EXISTS testimonials (id INTEGER PRIMARY KEY AUTOINCREMENT, text TEXT NOT NULL, name TEXT, role TEXT, initials TEXT, sort INTEGER DEFAULT 0);
`);

const sha = (s) => crypto.createHash("sha256").update(String(s)).digest("hex");
const getS = (k) => db.prepare("SELECT value FROM settings WHERE key=?").get(k)?.value;
const setS = (k, v) => db.prepare("INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").run(k, String(v));

/* --------------------------- Senha (scrypt) ------------------------------
   scrypt com salt individual. O sha256 puro é rápido demais — uma GPU testa
   bilhões por segundo e um banco vazado entrega a senha em minutos. O scrypt é
   lento de propósito e exige memória, inviabilizando ataque em escala.
   Bancos antigos (sha256) migram sozinhos no 1º login certo. */
const SCRYPT = { N: 16384, r: 8, p: 1, keylen: 32 };
function hashSenha(senha) {
  const salt = crypto.randomBytes(16);
  const dk = crypto.scryptSync(String(senha), salt, SCRYPT.keylen, SCRYPT);
  return `scrypt$${SCRYPT.N}$${SCRYPT.r}$${SCRYPT.p}$${salt.toString("hex")}$${dk.toString("hex")}`;
}
const iguais = (a, b) => a.length === b.length && crypto.timingSafeEqual(a, b);
function confereSenha(senha, guardado) {
  if (!guardado) return false;
  if (!guardado.startsWith("scrypt$")) return iguais(Buffer.from(sha(senha)), Buffer.from(guardado));
  const [, N, r, p, saltHex, dkHex] = guardado.split("$");
  const dk = crypto.scryptSync(String(senha), Buffer.from(saltHex, "hex"), dkHex.length / 2, { N: +N, r: +r, p: +p });
  return iguais(Buffer.from(dkHex, "hex"), dk);
}
const senhaEhAntiga = (g) => !!g && !g.startsWith("scrypt$");
const clientIp = (req) => String(req.headers["x-forwarded-for"] || "").split(",")[0].trim()
  || req.headers["x-real-ip"] || req.socket.remoteAddress || "";

/* ------------------------------- Seed ------------------------------------ */
function seed() {
  if (getS("hero_title")) return;
  const S = {
    admin_password_hash: sha("esatto-admin"),
    hero_badge: "✂️ Modelagem profissional em Caruaru-PE",
    hero_title: "Molde <em>exato</em>, produção sem erro.",
    hero_lead: "Da ideia ao molde pronto: modelagens sob medida, graduadas e testadas para a sua confecção cortar com confiança e produzir sem desperdício.",
    stats: JSON.stringify([
      { num: "10+", label: "anos de modelagem" }, { num: "2mil+", label: "moldes entregues" },
      { num: "48h", label: "prazo médio" }, { num: "100%", label: "sob medida" },
    ]),
    about_title: "Modelagem validada por quem produz de verdade.",
    about_lead: "Nascemos dentro do polo de confecções de Caruaru. Conhecemos o chão de fábrica, os tecidos da região e a pressa de quem precisa colocar coleção na rua — por isso cada molde sai pronto para produzir, sem retrabalho.",
    about_bullets: JSON.stringify([
      "Moldes testados em peça piloto antes da entrega",
      "Grade completa com caimento consistente",
      "Atendimento próximo, direto com quem modela",
      "Entrega plotada ou digital, do seu jeito",
    ]),
    whatsapp: "5500000000000",
    whatsapp_display: "(87) 00000-0000",
    contact_email: "contato@esattomodelagem.com.br",
    instagram: "esattomodelagem",
    footer_tagline: "Modelagem de roupas sob medida para fábricas e confecções de Caruaru e região. Molde exato, produção sem erro.",
  };
  for (const [k, v] of Object.entries(S)) setS(k, v);

  [["Modelagem sob medida", "Moldes desenvolvidos a partir da sua peça, desenho ou referência — do casual à alfaiataria."],
   ["Graduação de tamanhos", "Sua grade completa (do PP ao plus size) com caimento consistente em todos os tamanhos."],
   ["Digitalização e plotagem", "Moldes digitalizados em CAD e plotados prontos para o enfesto — precisão milimétrica."],
   ["Peça piloto", "Costuramos a primeira peça para validar caimento e medidas antes de você produzir em escala."],
   ["Ficha técnica", "Documentação completa da peça: medidas, aviamentos, consumo e sequência operacional."],
   ["Encaixe e risco", "Otimização do encaixe para aproveitar cada centímetro de tecido e reduzir custo por peça."]]
    .forEach((s, i) => db.prepare("INSERT INTO services(title,text,sort) VALUES(?,?,?)").run(s[0], s[1], i));

  [["Alfaiataria feminina", "Blazer · grade 36–46", "https://images.unsplash.com/photo-1584917865442-de89df76afd3?auto=format&fit=crop&w=700&q=70"],
   ["Streetwear", "Moletom oversized · P ao GG", "https://images.unsplash.com/photo-1591047139829-d91aecb6caea?auto=format&fit=crop&w=700&q=70"],
   ["Malharia", "Camisetas · grade completa", "https://images.unsplash.com/photo-1523381210434-271e8be1f52b?auto=format&fit=crop&w=700&q=70"],
   ["Moda festa", "Vestido · modelagem sob medida", "https://images.unsplash.com/photo-1595777457583-95e059d581b8?auto=format&fit=crop&w=700&q=70"],
   ["Peça piloto", "Prova e validação de caimento", "https://images.unsplash.com/photo-1556905055-8f358a7a47b2?auto=format&fit=crop&w=700&q=70"],
   ["Ficha técnica", "Documentação de produção", "https://images.unsplash.com/photo-1558769132-cb1aea458c5e?auto=format&fit=crop&w=700&q=70"]]
    .forEach((w, i) => db.prepare("INSERT INTO portfolio(title,subtitle,image,sort) VALUES(?,?,?,?)").run(w[0], w[1], w[2], i));

  [["O caimento ficou perfeito de primeira. Cortamos 800 peças sem uma sobra fora do previsto.", "Renata S.", "Confecção de moda feminina · Caruaru", "RS"],
   ["A graduação veio certinha do P ao GG. Nunca mais tive devolução por medida errada.", "José M.", "Fábrica de malharia · Toritama", "JM"],
   ["Rápido, profissional e com ficha técnica completa. Minha produção destravou.", "Ana L.", "Marca própria · Santa Cruz do Capibaribe", "AL"]]
    .forEach((d, i) => db.prepare("INSERT INTO testimonials(text,name,role,initials,sort) VALUES(?,?,?,?,?)").run(d[0], d[1], d[2], d[3], i));

  console.log("· Banco inicializado. Senha do painel: esatto-admin");
}
seed();
// migração leve: garante chaves novas em bancos já existentes
if (!getS("cnpj")) setS("cnpj", "00.000.000/0001-00");

/* ------------------------------ Sessões ---------------------------------- */
const SESSAO_HORAS = 12;   // sessão parada por mais que isso, cai
const TENTATIVAS_MAX = 5;  // erros de senha antes do bloqueio
const BLOQUEIO_MIN = 15;   // duração do bloqueio por IP

const sessions = new Map();
const authed = (req) => {
  const m = /(?:^|;\s*)sid=([a-f0-9]+)/.exec(req.headers.cookie || "");
  if (!m) return false;
  const inicio = sessions.get(m[1]);
  if (!inicio) return false;
  // sessão sem prazo é eterna: cookie roubado valeria para sempre
  if (Date.now() - inicio > SESSAO_HORAS * 3600_000) { sessions.delete(m[1]); return false; }
  sessions.set(m[1], Date.now());   // renova enquanto em uso
  return true;
};
/* Sem isto, dá para tentar senha à vontade. O bloqueio é por IP e some sozinho. */
const tentativas = new Map();
function loginBloqueado(ip) {
  const t = tentativas.get(ip);
  if (!t) return 0;
  if (Date.now() > t.ate) { tentativas.delete(ip); return 0; }
  return t.erros >= TENTATIVAS_MAX ? Math.ceil((t.ate - Date.now()) / 60000) : 0;
}
function registrarErro(ip) {
  const t = tentativas.get(ip) || { erros: 0, ate: 0 };
  t.erros++; t.ate = Date.now() + BLOQUEIO_MIN * 60000; tentativas.set(ip, t);
}
setInterval(() => {
  const agora = Date.now();
  for (const [k, v] of tentativas) if (agora > v.ate) tentativas.delete(k);
  for (const [k, v] of sessions) if (agora - v > SESSAO_HORAS * 3600_000) sessions.delete(k);
}, 10 * 60 * 1000).unref();

/* ------------------------------ Publicar --------------------------------- */
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const ICONS = [
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M9 3 5 7l4 4M5 7h11a4 4 0 0 1 0 8h-2"/><path d="M13 21h8M13 17h8"/></svg>',
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20 20 4M7 20H4v-3M20 7V4h-3"/><circle cx="12" cy="12" r="3"/></svg>',
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="14" rx="2"/><path d="M3 9h18M8 21h8"/></svg>',
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M6 3v18M18 3v18M6 8h12M6 16h12"/></svg>',
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9Z"/><path d="M14 3v6h6M9 13h6M9 17h6"/></svg>',
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 12h18M12 3v18"/></svg>',
];
const CHECK = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6 9 17l-5-5"/></svg>';

function setMarker(html, key, content) {
  const re = new RegExp(`(<!--#${key}-->)[\\s\\S]*?(<!--\\/${key}-->)`);
  if (!re.test(html)) throw new Error(`Marcador ${key} não encontrado`);
  // replacement em função: evita que "$" no conteúdo seja interpretado ($$, $1…)
  return html.replace(re, (_m, open, close) => `${open}\n${content}\n${close}`);
}

function publish() {
  const S = {}; for (const r of db.prepare("SELECT key,value FROM settings").all()) S[r.key] = r.value;
  const services = db.prepare("SELECT * FROM services ORDER BY sort,id").all();
  const works = db.prepare("SELECT * FROM portfolio ORDER BY sort,id").all();
  const deps = db.prepare("SELECT * FROM testimonials ORDER BY sort,id").all();

  const stats = JSON.parse(S.stats || "[]").map((s) =>
    `<div class="stat"><dd class="stat__num">${esc(s.num)}</dd><dt class="stat__label">${esc(s.label)}</dt></div>`).join("\n            ");

  const servicesHtml = services.map((s, i) => `<article class="card" data-reveal${i % 3 ? ` data-reveal-delay="${i % 3}"` : ""}>
            <div class="service__icon">${ICONS[i % ICONS.length]}</div>
            <h3 class="service__title">${esc(s.title)}</h3>
            <p class="service__text">${esc(s.text)}</p>
          </article>`).join("\n          ");

  const worksHtml = works.map((w, i) => `<figure class="work" data-reveal${i % 3 ? ` data-reveal-delay="${i % 3}"` : ""}><img src="${esc(w.image)}" alt="${esc(w.title)}" loading="lazy"><figcaption class="work__label">${esc(w.title)}<small>${esc(w.subtitle || "")}</small></figcaption></figure>`).join("\n          ");

  const bullets = JSON.parse(S.about_bullets || "[]").map((b) => `<li>${CHECK} ${esc(b)}</li>`).join("\n            ");

  const depsHtml = deps.map((t, i) => `<figure class="card quote" data-reveal${i % 3 ? ` data-reveal-delay="${i % 3}"` : ""}>
            <div class="quote__stars" aria-label="5 de 5">★★★★★</div>
            <blockquote class="quote__text">“${esc(t.text)}”</blockquote>
            <figcaption class="quote__author"><span class="avatar">${esc(t.initials)}</span><span><span class="quote__name">${esc(t.name)}</span><br><span class="quote__role">${esc(t.role)}</span></span></figcaption>
          </figure>`).join("\n          ");

  const contactInfo = `<a class="contact-tile" href="https://wa.me/${esc(S.whatsapp)}" target="_blank" rel="noopener">
              <span class="contact-tile__icon"><svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M21 11.5a8.5 8.5 0 0 1-12.4 7.5L3 21l2-5.6A8.5 8.5 0 1 1 21 11.5Z"/></svg></span>
              <span><span class="contact-tile__label">WhatsApp — resposta rápida</span><br><span class="contact-tile__value">${esc(S.whatsapp_display)}</span></span>
            </a>
            <a class="contact-tile" href="mailto:${esc(S.contact_email)}">
              <span class="contact-tile__icon"><svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/></svg></span>
              <span><span class="contact-tile__label">E-mail</span><br><span class="contact-tile__value">${esc(S.contact_email)}</span></span>
            </a>
            <a class="contact-tile" href="https://www.instagram.com/${esc(S.instagram)}/" target="_blank" rel="noopener">
              <span class="contact-tile__icon"><svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="3" y="3" width="18" height="18" rx="5"/><circle cx="12" cy="12" r="4"/><circle cx="17.5" cy="6.5" r="1" fill="currentColor" stroke="none"/></svg></span>
              <span><span class="contact-tile__label">Instagram</span><br><span class="contact-tile__value">@${esc(S.instagram)}</span></span>
            </a>`;

  const jsonld = { "@context": "https://schema.org", "@graph": [
    { "@type": "Organization", "@id": "https://esattomodelagem.com.br/#org", name: "Esatto Modelagem",
      url: "https://esattomodelagem.com.br/", logo: "https://esattomodelagem.com.br/assets/img/logo-horizontal.svg",
      email: S.contact_email, sameAs: [`https://www.instagram.com/${S.instagram}/`] },
    { "@type": "LocalBusiness", "@id": "https://esattomodelagem.com.br/#local", name: "Esatto Modelagem",
      image: "https://esattomodelagem.com.br/assets/img/logo-horizontal.svg", url: "https://esattomodelagem.com.br/",
      description: "Modelagem de roupas sob medida para fábricas e confecções: moldes, graduação, peça piloto e ficha técnica.",
      telephone: "+" + S.whatsapp,
      address: { "@type": "PostalAddress", addressLocality: "Caruaru", addressRegion: "PE", addressCountry: "BR" },
      areaServed: "Caruaru e região", priceRange: "$$",
      parentOrganization: { "@id": "https://esattomodelagem.com.br/#org" } },
    { "@type": "WebSite", url: "https://esattomodelagem.com.br/", name: "Esatto Modelagem", inLanguage: "pt-BR",
      publisher: { "@id": "https://esattomodelagem.com.br/#org" } },
  ] };
  const jsonldHtml = `<script type="application/ld+json">\n  ${JSON.stringify(jsonld, null, 2).replace(/\n/g, "\n  ")}\n  </script>`;

  const idx = path.join(ROOT, "index.html");
  let html = fs.readFileSync(idx, "utf8");
  html = setMarker(html, "JSONLD", "  " + jsonldHtml);
  html = setMarker(html, "HERO_BADGE", S.hero_badge);
  html = setMarker(html, "HERO_TITLE", S.hero_title);
  html = setMarker(html, "HERO_LEAD", S.hero_lead);
  html = setMarker(html, "STATS", "            " + stats);
  html = setMarker(html, "SERVICES", "          " + servicesHtml);
  html = setMarker(html, "ABOUT_TITLE", S.about_title);
  html = setMarker(html, "ABOUT_LEAD", S.about_lead);
  html = setMarker(html, "ABOUT_BULLETS", "            " + bullets);
  html = setMarker(html, "PORTFOLIO", "          " + worksHtml);
  html = setMarker(html, "TESTIMONIALS", "          " + depsHtml);
  html = setMarker(html, "CONTACT_INFO", "            " + contactInfo);
  html = setMarker(html, "FOOTER_TAGLINE", S.footer_tagline);
  html = setMarker(html, "CNPJ", S.cnpj);
  // atualiza QUALQUER wa.me/<numero> restante (footer etc.)
  html = html.replace(/wa\.me\/\d+/g, `wa.me/${S.whatsapp}`);
  fs.writeFileSync(idx, html);

  // config.js
  const cfgPath = path.join(ROOT, "assets/js/config.js");
  let cfg = fs.readFileSync(cfgPath, "utf8");
  cfg = cfg.replace(/WHATSAPP_NUMBER = "[^"]*"/, `WHATSAPP_NUMBER = "${S.whatsapp}"`)
           .replace(/CONTACT_EMAIL = "[^"]*"/, `CONTACT_EMAIL = "${S.contact_email}"`);
  fs.writeFileSync(cfgPath, cfg);
  return { services: services.length, works: works.length };
}

/* ------------------------------ HTTP util --------------------------------- */
const MIME = { ".html": "text/html; charset=utf-8", ".css": "text/css", ".js": "text/javascript", ".json": "application/json",
  ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp",
  ".webmanifest": "application/manifest+json", ".xml": "application/xml", ".txt": "text/plain" };
const json = (res, code, obj) => { res.writeHead(code, { "Content-Type": "application/json; charset=utf-8" }); res.end(JSON.stringify(obj)); };
const readBody = (req) => new Promise((ok, bad) => {
  let d = "", n = 0;
  req.on("data", (c) => { n += c.length; if (n > 25e6) { bad(new Error("payload muito grande")); req.destroy(); } d += c; });
  req.on("end", () => { try { ok(d ? JSON.parse(d) : {}); } catch { bad(new Error("JSON inválido")); } });
});
const TABLES = { services: ["title", "text", "sort"], portfolio: ["title", "subtitle", "image", "sort"], testimonials: ["text", "name", "role", "initials", "sort"] };
const KEYS = ["hero_badge", "hero_title", "hero_lead", "stats", "about_title", "about_lead", "about_bullets",
  "whatsapp", "whatsapp_display", "contact_email", "instagram", "footer_tagline", "cnpj"];
const slug = (s) => String(s).normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");

/* `node server.js --publicar` regenera o HTML sem subir o servidor (deploy). */
if (process.argv.includes("--publicar")) {
  console.log("  publicado:", JSON.stringify(publish()));
  process.exit(0);
}

/* ------------------------------ Servidor ---------------------------------- */
http.createServer(async (req, res) => {
  const p = new URL(req.url, `http://localhost:${PORT}`).pathname;

  // Cabeçalhos de segurança em toda resposta
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "SAMEORIGIN");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=(), interest-cohort=()");
  if (req.headers["x-forwarded-proto"] === "https")
    res.setHeader("Strict-Transport-Security", "max-age=31536000; includeSubDomains");

  try {
    if (p.startsWith("/api/")) {
      if (p === "/api/login" && req.method === "POST") {
        const ip = clientIp(req);
        const faltam = loginBloqueado(ip);
        if (faltam) return json(res, 429, { error: `Muitas tentativas. Tente de novo em ${faltam} min.` });
        const { password } = await readBody(req);
        const guardado = getS("admin_password_hash");
        if (!confereSenha(password, guardado)) {
          registrarErro(ip);
          console.warn(`  ⚠ senha incorreta no painel — origem ${ip}`);
          return json(res, 401, { error: "Senha incorreta" });
        }
        // migração transparente sha256 → scrypt no 1º login certo
        if (senhaEhAntiga(guardado)) { setS("admin_password_hash", hashSenha(password)); console.log("  · senha do painel migrada para scrypt"); }
        tentativas.delete(ip);
        const t = crypto.randomBytes(24).toString("hex");
        sessions.set(t, Date.now());
        const https = req.headers["x-forwarded-proto"] === "https";
        res.setHeader("Set-Cookie", `sid=${t}; HttpOnly; Path=/; SameSite=Lax${https ? "; Secure" : ""}`);
        return json(res, 200, { ok: true });
      }
      if (!authed(req)) return json(res, 401, { error: "Não autenticado" });
      if (p === "/api/me") return json(res, 200, { ok: true, version: APP_VERSION });
      if (p === "/api/logout" && req.method === "POST") {
        const m = /sid=([a-f0-9]+)/.exec(req.headers.cookie || ""); if (m) sessions.delete(m[1]);
        return json(res, 200, { ok: true });
      }
      if (p === "/api/password" && req.method === "POST") {
        const { current, next } = await readBody(req);
        if (!confereSenha(current, getS("admin_password_hash"))) return json(res, 400, { error: "Senha atual incorreta" });
        if (!next || String(next).length < 8) return json(res, 400, { error: "Nova senha deve ter 8+ caracteres" });
        setS("admin_password_hash", hashSenha(next));
        // derruba as OUTRAS sessões: se alguém tinha um cookie, ele para de valer
        const meu = (/sid=([a-f0-9]+)/.exec(req.headers.cookie || "") || [])[1];
        for (const k of [...sessions.keys()]) if (k !== meu) sessions.delete(k);
        return json(res, 200, { ok: true });
      }
      if (p === "/api/content") {
        const S = {}; for (const k of KEYS) S[k] = getS(k) || "";
        return json(res, 200, {
          settings: S,
          services: db.prepare("SELECT * FROM services ORDER BY sort,id").all(),
          portfolio: db.prepare("SELECT * FROM portfolio ORDER BY sort,id").all(),
          testimonials: db.prepare("SELECT * FROM testimonials ORDER BY sort,id").all(),
        });
      }
      if (p === "/api/settings" && req.method === "PUT") {
        const b = await readBody(req);
        for (const [k, v] of Object.entries(b)) if (KEYS.includes(k)) setS(k, v);
        return json(res, 200, { ok: true });
      }
      const tm = p.match(/^\/api\/(services|portfolio|testimonials)(?:\/(\d+))?$/);
      if (tm) {
        const table = tm[1], id = tm[2], cols = TABLES[table];
        if (req.method === "POST" && !id) {
          const b = await readBody(req);
          const use = cols.filter((c) => c in b);
          db.prepare(`INSERT INTO ${table}(${use.join(",")}) VALUES(${use.map(() => "?").join(",")})`).run(...use.map((c) => b[c]));
          return json(res, 200, { ok: true });
        }
        if (req.method === "PUT" && id) {
          const b = await readBody(req);
          const use = cols.filter((c) => c in b);
          if (use.length) db.prepare(`UPDATE ${table} SET ${use.map((c) => c + "=?").join(",")} WHERE id=?`).run(...use.map((c) => b[c]), id);
          return json(res, 200, { ok: true });
        }
        if (req.method === "DELETE" && id) {
          db.prepare(`DELETE FROM ${table} WHERE id=?`).run(id);
          return json(res, 200, { ok: true });
        }
      }
      if (p === "/api/upload" && req.method === "POST") {
        const { name, dataUrl } = await readBody(req);
        // SVG fica de fora: pode conter <script> e executaria na origem do site.
        const m = /^data:(image\/(?:png|jpe?g|webp|gif));base64,(.+)$/.exec(dataUrl || "");
        if (!m) return json(res, 400, { error: "Envie uma imagem PNG, JPG, WEBP ou GIF." });
        const safe = slug(path.parse(name || "foto").name).slice(0, 40) || "foto";
        const ext = "." + m[1].split("/")[1].replace("jpeg", "jpg");
        const file = `${Date.now().toString(36)}-${safe}${ext}`;
        fs.writeFileSync(path.join(UPLOAD_DIR, file), Buffer.from(m[2], "base64"));
        return json(res, 200, { ok: true, path: `/assets/img/uploads/${file}` });
      }
      if (p === "/api/publish" && req.method === "POST") return json(res, 200, { ok: true, ...publish() });
      return json(res, 404, { error: "Rota não encontrada" });
    }

    if (p === "/admin" || p === "/admin/") {
      // no-store: painel autenticado não deve ficar em cache. CSP tranca script externo.
      res.writeHead(200, { "Content-Type": MIME[".html"], "Cache-Control": "no-store", "X-Robots-Tag": "noindex, nofollow", "Content-Security-Policy": CSP_PAINEL });
      return res.end(fs.readFileSync(path.join(ROOT, "admin", "index.html"), "utf8").replaceAll("{{APP_VERSION}}", APP_VERSION));
    }
    /* Nunca servir: banco, código, backups e arquivos ocultos. O /.git é o mais
       crítico — com ele um git-dumper reconstrói o repositório inteiro.
       Exceção: /.well-known/ passa, é por onde o Let's Encrypt valida o domínio. */
    const ocultoProibido = /(^|\/)\.(?!well-known\/)/.test(p);
    const extProibida = /\.(js|json|md|db|log|bak|sh|service|conf|sqlite3?|ya?ml|toml|lock)$/i.test(p) && !p.startsWith("/assets/");
    if (/^\/(data|nginx|backups|node_modules)(\/|$)/.test(p) || p === "/server.js" || ocultoProibido || extProibida) {
      res.writeHead(404, { "Content-Type": "text/plain" }); return res.end("404");
    }

    let file = path.normalize(path.join(ROOT, decodeURIComponent(p)));
    if (!file.startsWith(ROOT)) { res.writeHead(403); return res.end("403"); }
    if (p === "/") file = path.join(ROOT, "index.html");
    else if (fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, "index.html");
    if (!fs.existsSync(file)) { res.writeHead(404, { "Content-Type": "text/plain" }); return res.end("404"); }
    res.writeHead(200, { "Content-Type": MIME[path.extname(file)] || "application/octet-stream" });
    res.end(fs.readFileSync(file));
  } catch (e) { console.error(`  ✖ erro em ${p}:`, e.message); json(res, 500, { error: "Erro interno" }); }
// Escuta só no localhost: quem fala com o mundo é o nginx. Sem isto, o painel
// ficaria acessível por http://IP:5182/admin/, sem HTTPS e sem cookie Secure.
}).listen(PORT, process.env.HOST || "127.0.0.1", () => {
  console.log(`\n  Esatto Modelagem — site + gerenciador v${APP_VERSION}`);
  console.log(`  · Site:   http://localhost:${PORT}/`);
  console.log(`  · Painel: http://localhost:${PORT}/admin/  (senha inicial: esatto-admin)\n`);
});
