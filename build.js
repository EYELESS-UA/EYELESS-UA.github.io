#!/usr/bin/env node
/**
 * Генератор статичного сайту Raven Team.
 *
 *   node build.js
 *
 * Читає content/*.json і записує готові HTML-сторінки в корінь репозиторію
 * (index.html, games/<slug>/, news/<slug>/, 404.html, sitemap.xml, robots.txt, favicon.svg).
 * Зовнішніх залежностей немає — потрібен лише Node 18+.
 */
const fs = require("fs");
const path = require("path");

const ROOT = __dirname;
const read = (name) => JSON.parse(fs.readFileSync(path.join(ROOT, "content", name), "utf8"));
const site = read("site.json");
const games = read("games.json");
const news = read("news.json");
const donors = read("donors.json");
const team = read("team.json");

/* ---------- допоміжне ---------- */
const esc = (value) => String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const clamp = (n) => Math.max(0, Math.min(100, Number(n) || 0));
const fmt = (n) => new Intl.NumberFormat("uk-UA", { maximumFractionDigits: 0 }).format(Number(n));
const pad = (n) => String(n).padStart(2, "0");
const isNum = (v) => v !== null && v !== undefined && v !== "" && Number.isFinite(Number(v));
const abs = (p) => `${site.url}/${p}`.replace(/([^:])\/{2,}/g, "$1/");

const MONTHS_OK = /^\d{4}-\d{2}-\d{2}$/;
const fmtDate = (iso) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("uk-UA", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
const newsSorted = [...news].sort((a, b) => (b.date || "").localeCompare(a.date || ""));
const changelogAll = games
  .flatMap((g) => (g.changelog || []).map((e) => ({ ...e, game: g })))
  .sort((a, b) => b.date.localeCompare(a.date));

const STATUS = {
  ready: { label: "Готово", cls: "s-ready", order: 0 },
  progress: { label: "У розробці", cls: "s-progress", order: 1 },
  frozen: { label: "Зоморожено", cls: "s-frozen", order: 2 },
  planned: { label: "У планах", cls: "s-planned", order: 3 }
};

/* ---------- перевірка даних ---------- */
const gameBySlug = new Map(games.map((g) => [g.slug, g]));
const problems = [];
for (const g of games) {
  if (!STATUS[g.status]) problems.push(`Гра ${g.slug}: невідомий статус «${g.status}»`);
  if (g.aiAssisted !== undefined && typeof g.aiAssisted !== "boolean") problems.push(`Гра ${g.slug}: aiAssisted має бути true або false`);
  for (const shot of g.screenshots || []) {
    if (!fs.existsSync(path.join(ROOT, "assets", shot.src))) problems.push(`Гра ${g.slug}: немає скриншота assets/${shot.src}`);
  }
  if (!fs.existsSync(path.join(ROOT, "assets", g.cover))) problems.push(`Гра ${g.slug}: немає файлу assets/${g.cover}`);
}
for (const g of games) for (const e of g.changelog || []) {
  if (!MONTHS_OK.test(e.date || "")) problems.push(`Гра ${g.slug}: у changelog некоректна дата «${e.date}» (потрібно РРРР-ММ-ДД)`);
  if (!e.title) problems.push(`Гра ${g.slug}: запис changelog без title`);
}
for (const n of news) {
  if (n.date && !MONTHS_OK.test(n.date)) problems.push(`Новина ${n.slug}: некоректна дата «${n.date}» (потрібно РРРР-ММ-ДД)`);
  if (!gameBySlug.has(n.game)) problems.push(`Новина ${n.slug}: немає гри «${n.game}»`);
  if (n.cover && !fs.existsSync(path.join(ROOT, "assets", n.cover))) problems.push(`Новина ${n.slug}: немає файлу assets/${n.cover}`);
}
const memberById = new Map(team.members.map((m) => [m.id, m]));
for (const g of games) for (const c of g.credits || []) {
  if (!memberById.has(c.member)) problems.push(`Гра ${g.slug}: у credits невідомий учасник «${c.member}» (додайте id у team.json)`);
}
for (const m of team.members) {
  if (!m.id) problems.push(`Учасник ${m.name}: не вказано id у team.json`);
  if (!m.avatar) continue;
  const dir = path.join(ROOT, "assets", path.dirname(m.avatar));
  const exact = fs.existsSync(dir) && fs.readdirSync(dir).includes(path.basename(m.avatar));
  if (!exact) problems.push(`Учасник ${m.name}: немає файлу assets/${m.avatar} (перевірте регістр імені)`);
}
if (problems.length) {
  console.error("Помилки в content/:\n - " + problems.join("\n - "));
  process.exit(1);
}

/* ---------- запис файлів ---------- */
const written = [];
function write(rel, content) {
  const full = path.join(ROOT, rel);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, content);
  written.push(rel);
}

/* ---------- компоненти ---------- */
const AI_NOTE = "Гра перекладена частково або повністю за допомогою ШІ.";
const aiBadge = (g) => (g.aiAssisted ? `<span class="badge badge-ai" title="${esc(AI_NOTE)}" aria-label="ШІ: ${esc(AI_NOTE)}"><b aria-hidden="true">ШІ</b></span>` : "");
const statusBadge = (g) => `<span class="badge ${STATUS[g.status].cls}"><i></i>${esc(STATUS[g.status].label)}</span>`;

function cover(g, base, { eager = false, cls = "" } = {}) {
  const src = `${base}assets/${g.cover}`;
  const portrait = g.coverShape === "portrait";
  const img = `<img src="${esc(src)}" alt="Обкладинка гри ${esc(g.title)}" loading="${eager ? "eager" : "lazy"}" decoding="async">`;
  return `<div class="cover${portrait ? " cover-portrait" : ""} ${cls}"${portrait ? ` style="--cover:url('${esc(src)}')"` : ""}>${img}</div>`;
}

const initials = (name) => name.split(/s+/).map((w) => w[0]).join("").slice(0, 2).toLocaleUpperCase("uk");
function avatar(m, base, cls = "") {
  return m.avatar
    ? `<img class="avatar ${cls}" src="${base}assets/${esc(m.avatar)}" alt="${esc(m.name)}" loading="lazy" decoding="async">`
    : `<span class="avatar avatar-fallback ${cls}" aria-hidden="true">${esc(initials(m.name))}</span>`;
}

function gameCard(g, base, index) {
  return `
        <a class="card game-card" href="${base}games/${g.slug}/" data-status="${g.status}" data-progress="${clamp(g.progress)}" data-index="${index}" data-title="${esc(`${g.title} ${g.genres.join(" ")}`.toLocaleLowerCase("uk"))}" data-name="${esc(g.title)}">
          <div class="card-media">${cover(g, base)}${statusBadge(g)}${aiBadge(g)}</div>
          <div class="card-body">
            <p class="card-genres">${esc(g.genres.slice(0, 3).join(" · "))}</p>
            <h3>${esc(g.title)}</h3>
            <div class="progress" role="img" aria-label="Прогрес перекладу ${clamp(g.progress)}%"><span style="width:${clamp(g.progress)}%"></span></div>
            <p class="card-foot"><span>Переклад · <b>${clamp(g.progress)}%</b></span><span class="card-go">${g.status === "ready" ? "Як грати" : "Детальніше"} <span aria-hidden="true">→</span></span></p>
          </div>
        </a>`;
}

function newsCard(n, base) {
  const g = gameBySlug.get(n.game);
  const src = `${base}assets/${n.cover || g.cover}`;
  return `
        <a class="card news-card" href="${base}news/${n.slug}/">
          <img src="${esc(src)}" alt="" loading="lazy" decoding="async">
          <div class="card-body">
            <p class="eyebrow">${esc(n.category)}${n.date ? ` · ${fmtDate(n.date)}` : ""}</p>
            <h3>${esc(n.title)}</h3>
            <p class="muted">${esc(n.excerpt)}</p>
            <span class="card-go">Читати <span aria-hidden="true">→</span></span>
          </div>
        </a>`;
}

const icon = {
  arrow: '<span aria-hidden="true">→</span>',
  ext: '<span aria-hidden="true">↗</span>'
};

function header(base, active) {
  const home = base || "";
  const link = (id, href, text) => `<a class="nav-link${active === id ? " active" : ""}" href="${href}"${active === id ? ' aria-current="page"' : ""}>${text}</a>`;
  return `
    <a class="skip-link" href="#main">До основного вмісту</a>
    <header class="site-header" id="site-header">
      <div class="container nav-wrap">
        <a class="brand" href="${home || "./"}" aria-label="${esc(site.name)} — на головну"><img src="${base}assets/raven-team-logo.webp" alt="" width="1884" height="768"><span class="sr-only">${esc(site.name)}</span></a>
        <button class="menu-toggle" type="button" aria-expanded="false" aria-controls="main-nav" aria-label="Відкрити меню"><span></span><span></span></button>
        <nav class="main-nav" id="main-nav" aria-label="Головна навігація">
          ${link("catalog", `${home}#catalog`, "Каталог")}
          ${link("news", `${home}#news`, "Новини")}
          ${link("about", `${home}#about`, "Про нас")}
          ${link("team", `${home}team/`, "Команда")}
          ${link("process", `${home}#process`, "Як ми працюємо")}
          ${link("faq", `${home}#faq`, "FAQ")}
          <a class="btn btn-primary nav-cta" href="${home}#support">Підтримати ${icon.ext}</a>
        </nav>
      </div>
    </header>
    ${site.notice ? `
    <div class="container"><aside class="notice" id="site-notice" role="status" hidden data-key="${esc(site.notice.length)}">
      <span class="notice-icon" aria-hidden="true">!</span>
      <p><strong>Увага.</strong> ${esc(site.notice)}</p>
      <button class="notice-close" type="button" aria-label="Закрити повідомлення">×</button>
    </aside></div>` : ""}`;
}

function footer(base) {
  const home = base || "";
  const contacts = [
    ...(site.telegram ? [{ label: "Telegram", url: site.telegram }] : []),
    ...site.contacts
  ];
  return `
    <footer class="site-footer">
      <div class="container footer-grid">
        <div class="footer-brand">
          <a class="brand" href="${home || "./"}" aria-label="${esc(site.name)} — на головну"><img src="${base}assets/raven-team-logo.webp" alt="" width="1884" height="768"></a>
          <p class="footer-motto">Знайомі світи.<br>Нова рідна мова.</p>
        </div>
        <div class="footer-col"><h2>Навігація</h2><a href="${home}#catalog">Каталог</a><a href="${home}news/">Новини</a><a href="${home}changelog/">Журнал змін</a><a href="${home}#about">Про нас</a><a href="${home}team/">Команда</a><a href="${home}#process">Як ми працюємо</a><a href="${home}#faq">FAQ</a></div>
        <div class="footer-col"><h2>Будьмо на зв’язку</h2>${contacts.map((c) => `<a href="${esc(c.url)}" target="_blank" rel="noopener">${esc(c.label)} ${icon.ext}</a>`).join("")}<a href="${home}#support">Підтримати ${icon.arrow}</a></div>
      </div>
      <div class="container footer-bottom"><span>© ${new Date().getFullYear()} Raven Team. Зроблено з любов’ю до української мови.</span><a href="#top">Нагору ↑</a></div>
    </footer>`;
}

const breadcrumbs = (items) => ({
  "@context": "https://schema.org",
  "@type": "BreadcrumbList",
  itemListElement: items.map(([name, url], i) => ({ "@type": "ListItem", position: i + 1, name, item: url }))
});
const publisher = () => ({ "@type": "Organization", name: site.name, url: `${site.url}/`, logo: { "@type": "ImageObject", url: abs("assets/raven-team-logo.webp") } });

function page({ base, title, description, canonical, ogImage, ogType = "website", body, active, bodyClass = "", jsonLd }) {
  const fullTitle = title === site.name ? `${site.name} — ${site.tagline}` : `${title} — ${site.name}`;
  return `<!doctype html>
<html lang="uk">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="theme-color" content="#0a0b10">
  <title>${esc(fullTitle)}</title>
  <meta name="description" content="${esc(description)}">
  <link rel="canonical" href="${esc(canonical)}">
  <link rel="icon" href="${base}favicon.svg" type="image/svg+xml">
  <link rel="alternate" type="application/rss+xml" title="${esc(site.name)} — новини" href="${base}feed.xml">
  <meta property="og:site_name" content="${esc(site.name)}">
  <meta property="og:type" content="${ogType}">
  <meta property="og:locale" content="uk_UA">
  <meta property="og:title" content="${esc(fullTitle)}">
  <meta property="og:description" content="${esc(description)}">
  <meta property="og:url" content="${esc(canonical)}">
  <meta property="og:image" content="${esc(ogImage)}">
  <meta name="twitter:card" content="summary_large_image">
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Manrope:wght@400;500;600;700;800&display=swap">
  <link rel="stylesheet" href="${base}assets/css/site.css">
  <script src="${base}assets/js/main.js" defer></script>${jsonLd ? `
  <script type="application/ld+json">${JSON.stringify(jsonLd).replace(/</g, "\u003c")}</script>` : ""}
</head>
<body class="${bodyClass}" id="top">${header(base, active)}
    <main id="main">${body}
    </main>${footer(base)}
</body>
</html>
`;
}

/* ---------- головна ---------- */
function homePage() {
  const base = "";
  const ordered = games;
  const ready = games.filter((g) => g.status === "ready").length;
  const inProgress = games.filter((g) => g.status === "progress").length;
  const slides = games;

  const filters = [
    ["all", "Усі", games.length],
    ...Object.entries(STATUS).map(([key, s]) => [key, s.label, games.filter((g) => g.status === key).length])
  ].filter(([key, , count]) => key === "all" || count > 0);

  const donorRows = [...donors]
    .filter((d) => d.name && Number(d.amount) > 0)
    .sort((a, b) => b.amount - a.amount)
    .slice(0, 5);

  const body = `
      <section class="hero container" id="home">
        <div class="hero-copy">
          <p class="eyebrow"><span class="dot"></span>Незалежна команда локалізації</p>
          <h1>Історії, що звучать <span class="grad">рідною.</span></h1>
          <p class="lead">Перекладаємо ігри українською, щоб кожен міг відчути їх по-справжньому. Дбайливо, з любов’ю до деталей і нашої мови.</p>
          <div class="hero-actions">
            <a class="btn btn-primary btn-lg" href="#catalog">Знайти свою гру ${icon.arrow}</a>
            <a class="btn btn-ghost btn-lg" href="#about">Познайомитись</a>
          </div>
          <dl class="stats">
            <div><dt>проєктів у каталозі</dt><dd>${pad(games.length)}</dd></div>
            <div><dt>готових перекладів</dt><dd>${pad(ready)}</dd></div>
            <div><dt>зараз у роботі</dt><dd>${pad(inProgress)}</dd></div>
          </dl>
        </div>
        <div class="hero-art" aria-hidden="true">
          <div class="slides" data-slides>
            ${slides.map((g, i) => `<img class="slide${i === 0 ? " is-active" : ""}" src="assets/${esc(g.cover)}" data-title="${esc(g.title)}" alt="" ${i === 0 ? 'fetchpriority="high"' : 'loading="lazy"'} decoding="async">`).join("\n            ")}
          </div>
          <div class="hero-chip"><span class="ua-mark">UA</span><span><strong>Грайте українською</strong><small data-slide-title>${esc(slides[0]?.title || "")}</small></span></div>
        </div>
      </section>

      <section class="section container" id="catalog">
        <header class="section-head">
          <div><p class="eyebrow">Обирайте свій наступний світ</p><h2>Наші <span class="grad">локалізації</span></h2></div>
        </header>
        <div class="toolbar">
          <div class="chips" role="group" aria-label="Фільтр за статусом">
            ${filters.map(([key, label, count], i) => `<button class="chip" type="button" data-filter="${key}" aria-pressed="${i === 0}">${esc(label)} <span>${count}</span></button>`).join("\n            ")}
          </div>
          <div class="toolbar-right">
            <label class="search"><span class="sr-only">Знайти гру</span><input id="game-search" type="search" placeholder="Знайти гру…" autocomplete="off"></label>
            <label class="select"><span class="sr-only">Сортування</span>
              <select id="game-sort"><option value="default">Типовий порядок</option><option value="progress">За прогресом</option><option value="name">За назвою</option></select>
            </label>
          </div>
        </div>
        <div class="grid grid-games" id="catalog-grid">${ordered.map((g, i) => gameCard(g, base, i)).join("")}
        </div>
        <p class="empty" id="empty-state" hidden>За цим запитом нічого не знайшлося. Спробуйте іншу назву або скиньте фільтр.</p>
        <p class="grid-foot" aria-live="polite">Показано <strong id="visible-count">${games.length}</strong> з ${games.length} проєктів</p>
      </section>

      <section class="section container" id="news">
        <header class="section-head">
          <div><p class="eyebrow">Будьте в курсі</p><h2>Новини <span class="grad">команди</span></h2></div>
          <div class="head-links"><a class="text-link" href="news/">Усі новини ${icon.arrow}</a><a class="text-link" href="changelog/">Журнал змін ${icon.arrow}</a></div>
        </header>
        <div class="grid grid-news">${newsSorted.slice(0, 3).map((n) => newsCard(n, base)).join("")}
        </div>
      </section>

      <section class="band" id="about">
        <div class="container about">
          <div>
            <p class="eyebrow">Хто ми такі</p>
            <h2>З любов’ю до ігор.<br><span class="grad">З повагою до мови.</span></h2>
            <p class="lead">Raven Team — команда ентузіастів, які перетворюють ігри на українські історії. Ми перекладаємо, редагуємо, тестуємо і не зупиняємося на «і так зрозуміло».</p>
            <a class="text-link about-link" href="team/">Познайомитися з командою ${icon.arrow}</a>
          </div>
          <div class="values">
            <article class="value"><span class="value-num">01</span><h3>Не просто слова</h3><p>Зберігаємо характер героїв, гумор і кожен нюанс оригінальної історії.</p></article>
            <article class="value"><span class="value-num">02</span><h3>Робимо як для себе</h3><p>Редагування й тестування — обов’язкова частина кожного проєкту.</p></article>
            <article class="value"><span class="value-num">03</span><h3>Разом сильніші</h3><p>Геймери допомагають геймерам. Ваш відгук справді змінює переклад.</p></article>
          </div>
        </div>
      </section>

      <section class="section container" id="process">
        <header class="section-head">
          <div><p class="eyebrow">Від ідеї до «Грати»</p><h2>Як ми <span class="grad">працюємо</span></h2></div>
          <p class="muted head-note">Кожна хороша локалізація починається з людей.</p>
        </header>
        <ol class="steps">
          <li><span class="step-num">01</span><h3>Обираємо</h3><p>Знаходимо гру, історія якої заслуговує зазвучати українською.</p></li>
          <li><span class="step-num">02</span><h3>Перекладаємо</h3><p>Шукаємо найкращі слова, щоб зберегти голос і настрій оригіналу.</p></li>
          <li><span class="step-num">03</span><h3>Редагуємо й тестуємо</h3><p>Вичитуємо, перевіряємо в грі та поліруємо кожну деталь.</p></li>
          <li><span class="step-num">04</span><h3>Ви граєте!</h3><p>Публікуємо локалізацію і разом відкриваємо знайомі світи наново.</p></li>
        </ol>
      </section>

      <section class="section container" id="support">
        <div class="support">
          <div class="support-main">
            <p class="eyebrow">Кожен внесок має значення</p>
            <h2>Допоможіть історіям звучати <span class="grad">українською.</span></h2>
            <p class="lead">Ваш донат — це ще один переклад, більше вичитаних рядків і нові світи рідною мовою. Навіть поширення допомагає команді.</p>
            <div class="hero-actions">
              <a class="btn btn-primary btn-lg" href="${esc(site.donateUrl)}" target="_blank" rel="noopener">Підтримати команду ${icon.ext}</a>
              ${site.volunteerUrl ? `<a class="btn btn-ghost btn-lg" href="${esc(site.volunteerUrl)}" target="_blank" rel="noopener">Стати волонтером</a>` : ""}
            </div>
          </div>
          <div class="donors">
            <h3>Топ-5 донатерів</h3>
            <ol>${donorRows.map((d, i) => `
              <li${i === 0 ? ' class="first"' : ""}><span class="rank">${pad(i + 1)}</span><span class="donor-name">${esc(d.name)}</span><strong>${fmt(d.amount)} ₴</strong></li>`).join("")}${Array.from({ length: Math.max(0, 5 - donorRows.length) }, (_, i) => `
              <li class="open"><span class="rank">${pad(donorRows.length + i + 1)}</span><span class="donor-name">Місце відкрите</span><strong>—</strong></li>`).join("")}
            </ol>
          </div>
        </div>
      </section>

      <section class="section container faq" id="faq">
        <div class="faq-intro"><p class="eyebrow">Є питання?</p><h2>Ми радо <span class="grad">відповімо.</span></h2><p class="muted">Не знайшли відповіді? Напишіть нам на GitHub.</p></div>
        <div class="faq-list">
          <details><summary>Як встановити переклад?</summary><p>На сторінці готового проєкту знайдіть інструкцію зі встановлення. Зазвичай достатньо встановити локалізацію через LBK Launcher або скопіювати файли в папку гри. Інструкцію для кожної гри ми публікуємо разом із перекладом.</p></details>
          <details><summary>Чи потрібно платити за переклади?</summary><p>Ні, наші локалізації доступні гравцям безкоштовно. Якщо маєте змогу — можете добровільно підтримати команду.</p></details>
          <details><summary>Як запропонувати гру для перекладу?</summary><p>Напишіть нам назву гри та чому саме вона заслуговує на українську локалізацію. Ми враховуємо побажання спільноти.</p></details>
          <details><summary>Чи можу я долучитися до команди?</summary><p>Так! Нам завжди раді перекладачі, редактори, тестувальники та люди, які хочуть допомагати зі спільнотою. Напишіть нам — і познайомимось.</p></details>
        </div>
      </section>`;

  return page({
    base,
    title: site.name,
    description: site.description,
    canonical: `${site.url}/`,
    ogImage: abs("assets/og.png"),
    body,
    jsonLd: [
      { "@context": "https://schema.org", "@type": "WebSite", name: site.name, url: `${site.url}/`, inLanguage: "uk" },
      { "@context": "https://schema.org", ...publisher(), description: site.description, sameAs: [site.telegram, ...site.contacts.map((c) => c.url)].filter(Boolean) }
    ]
  });
}

/* ---------- сторінка гри ---------- */
function primaryAction(g) {
  if (g.status === "ready") {
    const lbk = g.links.find((l) => /lbk/i.test(l.label));
    if (lbk) return { href: lbk.url, text: "Встановити через LBK Launcher", ext: true };
    const gh = g.links.find((l) => /github/i.test(l.label));
    if (gh) return { href: gh.url, text: "Завантажити на GitHub", ext: true };
    return { href: "#install", text: "До інструкції", ext: false };
  }
  return { href: "#status", text: "Стежити за проєктом", ext: false };
}

function logEntry(e) {
  return `<li class="log-entry"><time datetime="${esc(e.date)}">${fmtDate(e.date)}</time><div><h3>${esc(e.title)}${e.version ? ` <span class="log-version">${esc(e.version)}</span>` : ""}</h3>${e.text ? `<p class="muted">${esc(e.text)}</p>` : ""}</div></li>`;
}

function gamePage(g) {
  const base = "../../";
  const st = STATUS[g.status];
  const act = primaryAction(g);
  const stageDefs = [["translation", "Переклад"], ["editing", "Редактура"], ["fonts", "Шрифти"], ["artwork", "Малювання"]];
  const stages = stageDefs.filter(([k]) => isNum(g.stages?.[k])).map(([k, label]) => [label, clamp(g.stages[k])]);
  const volume = [["Рядків загалом", g.workVolume?.totalLines], ["Перекладено рядків", g.workVolume?.translatedLines], ["Слів", g.workVolume?.words]].filter(([, v]) => isNum(v));
  const facts = [
    ["Статус", st.label],
    ["Версія", g.version],
    ["Реліз перекладу", g.translationRelease],
    ["Оновлено", g.updatedAt],
    ["Рік виходу", g.year],
    ["Платформи", g.platforms.join(" · ")]
  ].filter(([, v]) => v);
  const steps = (g.install.steps || []).filter(Boolean);
  const shots = g.screenshots || [];
  const log = [...(g.changelog || [])].sort((a, b) => b.date.localeCompare(a.date));
  const credits = (g.credits || []).map((c) => ({ m: memberById.get(c.member), role: c.role })).map(({ m, role }) => ({ m, role: role || m.role }));
  const related = games.filter((x) => x.slug !== g.slug).slice(0, 3);
  const description = g.description || `Українська локалізація гри ${g.title} від ${site.name}. Статус: ${st.label.toLocaleLowerCase("uk")}.`;

  const body = `
      <div class="container game">
        <nav class="crumbs" aria-label="Навігаційний ланцюжок"><a href="../../">Головна</a><span>/</span><a href="../../#catalog">Каталог</a><span>/</span><span aria-current="page">${esc(g.title)}</span></nav>

        <section class="game-hero">
          <div class="game-cover">${cover(g, base, { eager: true })}</div>
          <div class="game-info">
            <p class="eyebrow">${statusBadge(g)}${aiBadge(g)} Українська локалізація</p>
            <h1>${esc(g.title)}</h1>
            <ul class="tags">${g.genres.map((t) => `<li>${esc(t)}</li>`).join("")}</ul>
            <p class="lead">${esc(description)}</p>
            ${g.aiAssisted ? `<p class="ai-note"><span class="badge badge-ai"><b aria-hidden="true">ШІ</b></span>${esc(AI_NOTE)}</p>` : ""}
            <div class="meter"><div class="meter-head"><span>Стан перекладу</span><strong>${clamp(g.progress)}%</strong></div><div class="progress progress-lg"><span style="width:${clamp(g.progress)}%"></span></div></div>
            <div class="hero-actions">
              <a class="btn btn-primary btn-lg" href="${esc(act.href)}"${act.ext ? ' target="_blank" rel="noopener"' : ""}>${esc(act.text)} ${act.ext ? icon.ext : icon.arrow}</a>
              <a class="btn btn-ghost btn-lg" href="../../#support">Підтримати команду</a>
            </div>
          </div>
        </section>

        <dl class="facts">${facts.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join("")}</dl>

        <div class="game-layout">
          <div class="game-main">
            ${shots.length ? `<section class="panel" id="screenshots">
              <p class="eyebrow">Галерея</p>
              <h2>Скриншоти <span class="grad">гри</span></h2>
              <ul class="shots">${shots.map((s, i) => `<li><a href="${base}assets/${esc(s.src)}" data-lightbox="${esc(g.slug)}" data-caption="${esc(s.caption || `${g.title} — скриншот ${i + 1}`)}"><img src="${base}assets/${esc(s.src)}" alt="${esc(s.caption || `Скриншот гри ${g.title}, ${i + 1}`)}" loading="lazy" decoding="async"></a></li>`).join("")}</ul>
            </section>` : ""}
            <section class="panel" id="status">
              <p class="eyebrow">Стан локалізації</p>
              <h2>Прогрес <span class="grad">роботи</span></h2>
              ${stages.length ? `<div class="stages">${stages.map(([label, p]) => `
                <div class="stage"><div class="stage-head"><span>${esc(label)}</span><strong${p === 100 ? ' class="done"' : ""}>${p}%</strong></div><div class="progress"><span${p === 100 ? ' class="done"' : ""} style="width:${p}%"></span></div></div>`).join("")}
              </div>` : `<p class="muted">Робота над перекладом ще не розпочалась. Стежте за оновленнями команди.</p>`}
              ${g.note ? `<div class="note">${statusBadge(g)}<p>${esc(g.note)}</p></div>` : ""}
            </section>
            ${log.length ? `<section class="panel" id="changelog">
              <p class="eyebrow">Оновлення</p>
              <h2>Журнал <span class="grad">змін</span></h2>
              <ol class="log">${log.map(logEntry).join("")}</ol>
            </section>` : ""}
            <section class="panel" id="install">
              <p class="eyebrow">Інструкція</p>
              <h2>${esc(g.install.title)}</h2>
              ${g.install.intro ? `<p>${esc(g.install.intro)}</p>` : ""}
              ${steps.length ? `<ol class="install-steps">${steps.map((s) => `<li>${esc(s)}</li>`).join("")}</ol>` : ""}
              ${g.install.note ? `<p class="callout">${esc(g.install.note)}</p>` : ""}
            </section>
          </div>
          <aside class="game-side">
            ${volume.length ? `<div class="panel"><p class="eyebrow">Обсяг роботи</p><dl class="volume">${volume.map(([k, v]) => `<div><dd>${fmt(v)}</dd><dt>${esc(k)}</dt></div>`).join("")}</dl></div>` : ""}
            ${credits.length ? `<div class="panel"><p class="eyebrow">Команда проєкту</p><ul class="credits">${credits.map(({ m, role }) => `<li><a href="../../team/#${esc(m.id)}">${avatar(m, base, "avatar-sm")}<span><strong>${esc(m.name)}</strong>${role ? `<small>${esc(role)}</small>` : ""}</span></a></li>`).join("")}</ul></div>` : ""}
            <div class="panel"><p class="eyebrow">Посилання</p><div class="link-list">${g.links.map((l) => `<a href="${esc(l.url)}" target="_blank" rel="noopener">${esc(l.label)} ${icon.ext}</a>`).join("")}</div></div>
            <div class="panel"><p class="eyebrow">Потрібна допомога?</p><p class="muted">Долучайтеся до спільноти Raven Team або підтримайте роботу над локалізаціями.</p><a class="text-link" href="../../#support">Підтримати команду ${icon.arrow}</a></div>
          </aside>
        </div>

        <section class="section related">
          <header class="section-head"><div><p class="eyebrow">Інші світи українською</p><h2>Ще <span class="grad">локалізації</span></h2></div><a class="text-link" href="../../#catalog">Увесь каталог ${icon.arrow}</a></header>
          <div class="grid grid-games">${related.map((x, i) => gameCard(x, base, i)).join("")}
          </div>
        </section>
      </div>`;

  return page({
    base,
    title: g.title,
    description: description.length > 200 ? `${description.slice(0, 197).trimEnd()}…` : description,
    canonical: `${site.url}/games/${g.slug}/`,
    ogImage: abs(`assets/${g.cover}`),
    active: "catalog",
    bodyClass: "page-game",
    body,
    jsonLd: [
      {
        "@context": "https://schema.org",
        "@type": "VideoGame",
        name: g.title,
        description: g.description || description,
        url: `${site.url}/games/${g.slug}/`,
        image: abs(`assets/${g.cover}`),
        genre: g.genres,
        ...(shots.length ? { screenshot: shots.map((x) => abs(`assets/${x.src}`)) } : {}),
        gamePlatform: g.platforms,
        ...(g.year ? { datePublished: String(g.year) } : {}),
        inLanguage: "uk",
        publisher: publisher()
      },
      breadcrumbs([["Головна", `${site.url}/`], ["Каталог", `${site.url}/#catalog`], [g.title, `${site.url}/games/${g.slug}/`]])
    ]
  });
}

/* ---------- новина ---------- */
function newsPage(n) {
  const base = "../../";
  const g = gameBySlug.get(n.game);
  const others = newsSorted.filter((x) => x.slug !== n.slug).slice(0, 2);
  const body = `
      <div class="container article-wrap">
        <nav class="crumbs" aria-label="Навігаційний ланцюжок"><a href="../../">Головна</a><span>/</span><a href="../">Новини</a><span>/</span><span aria-current="page">${esc(n.title)}</span></nav>
        <article class="article">
          <header>
            <p class="eyebrow">${esc(n.category)}${n.date ? ` · <time datetime="${esc(n.date)}">${fmtDate(n.date)}</time>` : ""}</p>
            <h1>${esc(n.title)}</h1>
            <p class="lead">${esc(n.excerpt)}</p>
          </header>
          <img class="article-hero" src="${base}assets/${esc(n.cover || g.cover)}" alt="" decoding="async">
          <div class="prose">${n.body.map((p) => `<p>${esc(p)}</p>`).join("")}</div>
          <a class="card game-chip" href="${base}games/${g.slug}/">
            <div class="chip-cover">${cover(g, base)}</div>
            <div><p class="eyebrow">Про цю гру</p><h3>${esc(g.title)}</h3><p class="muted">Статус локалізації: ${esc(STATUS[g.status].label)} · ${clamp(g.progress)}%</p></div>
            <span class="card-go">Сторінка гри ${icon.arrow}</span>
          </a>
        </article>
        ${others.length ? `<section class="section"><header class="section-head"><div><p class="eyebrow">Читайте також</p><h2>Інші <span class="grad">новини</span></h2></div></header><div class="grid grid-news">${others.map((x) => newsCard(x, base)).join("")}</div></section>` : ""}
      </div>`;
  return page({
    base,
    title: n.title,
    description: n.excerpt,
    canonical: `${site.url}/news/${n.slug}/`,
    ogImage: abs(`assets/${n.cover || g.cover}`),
    ogType: "article",
    active: "news",
    bodyClass: "page-news",
    body,
    jsonLd: [
      {
        "@context": "https://schema.org",
        "@type": "NewsArticle",
        headline: n.title,
        description: n.excerpt,
        image: [abs(`assets/${n.cover || g.cover}`)],
        mainEntityOfPage: `${site.url}/news/${n.slug}/`,
        inLanguage: "uk",
        ...(n.date ? { datePublished: n.date, dateModified: n.date } : {}),
        author: publisher(),
        publisher: publisher()
      },
      breadcrumbs([["Головна", `${site.url}/`], ["Новини", `${site.url}/news/`], [n.title, `${site.url}/news/${n.slug}/`]])
    ]
  });
}

/* ---------- усі новини ---------- */
function newsIndexPage() {
  const base = "../";
  const body = `
      <section class="container team-head">
        <p class="eyebrow">Будьте в курсі</p>
        <h1>Новини <span class="grad">команди</span></h1>
        <p class="lead">Що нового в перекладах Raven Team. Підписуйтесь через <a class="text-link" href="../feed.xml">RSS</a> або дивіться <a class="text-link" href="../changelog/">журнал змін</a> по всіх іграх.</p>
      </section>
      <section class="container team-section">
        ${newsSorted.length ? `<div class="grid grid-news">${newsSorted.map((n) => newsCard(n, base)).join("")}</div>` : '<p class="empty">Новин поки немає.</p>'}
      </section>`;
  return page({ base, title: "Новини", description: "Новини та оновлення команди Raven Team: стан перекладів, релізи й плани.", canonical: `${site.url}/news/`, ogImage: abs("assets/og.png"), active: "news", bodyClass: "page-news-list", body });
}

/* ---------- журнал змін ---------- */
function changelogPage() {
  const base = "../";
  const body = `
      <section class="container team-head">
        <p class="eyebrow">Усі оновлення</p>
        <h1>Журнал <span class="grad">змін</span></h1>
        <p class="lead">Хронологія релізів і виправлень у всіх локалізаціях Raven Team.</p>
      </section>
      <section class="container team-section">
        ${changelogAll.length ? `<ol class="log log-global">${changelogAll.map((e) => `<li class="log-entry"><time datetime="${esc(e.date)}">${fmtDate(e.date)}</time><div><p class="log-game"><a href="../games/${e.game.slug}/">${esc(e.game.title)}</a></p><h3>${esc(e.title)}${e.version ? ` <span class="log-version">${esc(e.version)}</span>` : ""}</h3>${e.text ? `<p class="muted">${esc(e.text)}</p>` : ""}</div></li>`).join("")}</ol>` : '<p class="empty">Записів поки немає.</p>'}
      </section>`;
  return page({ base, title: "Журнал змін", description: "Журнал змін українських локалізацій Raven Team: релізи, оновлення та виправлення.", canonical: `${site.url}/changelog/`, ogImage: abs("assets/og.png"), active: "news", bodyClass: "page-changelog", body });
}

/* ---------- RSS ---------- */
function rssFeed() {
  const items = newsSorted.map((n) => `    <item>
      <title>${esc(n.title)}</title>
      <link>${site.url}/news/${n.slug}/</link>
      <guid isPermaLink="true">${site.url}/news/${n.slug}/</guid>${n.date ? `
      <pubDate>${new Date(`${n.date}T12:00:00Z`).toUTCString()}</pubDate>` : ""}
      <category>${esc(n.category)}</category>
      <description>${esc(n.excerpt)}</description>
    </item>`).join("\n");
  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0"><channel>
    <title>${esc(site.name)} — новини</title>
    <link>${site.url}/news/</link>
    <description>${esc(site.description)}</description>
    <language>uk</language>
${items}
</channel></rss>
`;
}

/* ---------- команда ---------- */
function teamPage() {
  const base = "../";
  const body = `
      <section class="container team-head">
        <p class="eyebrow">Люди за локалізаціями</p>
        <h1>Наша <span class="grad">команда</span></h1>
        <p class="lead">${esc(team.intro)}</p>
      </section>
      <section class="container team-section">
        <div class="team-grid">${team.members.map((m) => `
          <article class="member" id="${esc(m.id)}">
                        ${avatar(m, base)}
            <h2>${esc(m.name)}</h2>
            ${m.role ? `<p class="member-role">${esc(m.role)}</p>` : ""}
            ${m.bio ? `<p class="muted">${esc(m.bio)}</p>` : ""}
            ${(m.links || []).length ? `<div class="member-links">${m.links.map((l) => `<a href="${esc(l.url)}" target="_blank" rel="noopener">${esc(l.label)} ${icon.ext}</a>`).join("")}</div>` : ""}
          </article>`).join("")}
          <article class="member member-join">
            <span class="avatar avatar-plus" aria-hidden="true">+</span>
            <h2>${esc(team.joinTitle)}</h2>
            <p class="muted">${esc(team.joinText)}</p>
            <ul class="role-tags">${team.roles.map((r) => `<li>${esc(r)}</li>`).join("")}</ul>
            ${site.volunteerUrl || site.telegram || site.contacts[0] ? `<a class="btn btn-primary" href="${esc(site.volunteerUrl || site.telegram || site.contacts[0].url)}" target="_blank" rel="noopener">Написати нам ${icon.ext}</a>` : ""}
          </article>
        </div>
      </section>`;
  return page({
    base,
    title: "Команда",
    description: "Команда Raven Team: перекладачі, редактори й тестувальники українських локалізацій ігор.",
    canonical: `${site.url}/team/`,
    ogImage: abs("assets/og.png"),
    active: "team",
    bodyClass: "page-team",
    body
  });
}

/* ---------- 404 ---------- */
function notFoundPage() {
  // 404 віддається з довільної глибини шляху, тому використовуємо абсолютні шляхи від кореня сайту.
  const base = "/";
  const html = page({
    base,
    title: "Сторінку не знайдено",
    description: "Такої сторінки не існує.",
    canonical: `${site.url}/404.html`,
    ogImage: abs("assets/og.png"),
    bodyClass: "page-404",
    body: `
      <section class="container nf">
        <p class="eyebrow">Помилка 404</p>
        <h1>Тут нічого <span class="grad">немає.</span></h1>
        <p class="lead">Можливо, посилання застаріло. Поверніться до каталогу — там багато ігор українською.</p>
        <div class="hero-actions"><a class="btn btn-primary btn-lg" href="/">На головну ${icon.arrow}</a><a class="btn btn-ghost btn-lg" href="/#catalog">До каталогу</a></div>
      </section>`
  });
  return html.replace(/<meta name="robots"[^>]*>\n?/, "").replace("<title>", '<meta name="robots" content="noindex">\n  <title>');
}

/* ---------- старі посилання game.html?slug= та news.html?slug= ---------- */
const legacy = (kind) => `<!doctype html>
<html lang="uk"><head><meta charset="UTF-8"><meta name="robots" content="noindex"><title>Raven Team</title>
<script>
  var s = new URLSearchParams(location.search).get("slug");
  location.replace(s ? "${kind}/" + encodeURIComponent(s.toLowerCase()) + "/" : "./");
</script>
<noscript><meta http-equiv="refresh" content="0; url=./"></noscript></head>
<body><p><a href="./">Raven Team</a></p></body></html>
`;

/* ---------- збірка ---------- */
write("index.html", homePage());
for (const g of games) write(`games/${g.slug}/index.html`, gamePage(g));
for (const n of news) write(`news/${n.slug}/index.html`, newsPage(n));
write("team/index.html", teamPage());
write("news/index.html", newsIndexPage());
write("changelog/index.html", changelogPage());
write("feed.xml", rssFeed());
write("404.html", notFoundPage());
write("game.html", legacy("games"));
write("news.html", legacy("news"));
write("robots.txt", `User-agent: *\nAllow: /\n\nSitemap: ${site.url}/sitemap.xml\n`);
const urls = ["", "team/", "news/", "changelog/", ...games.map((g) => `games/${g.slug}/`), ...news.map((n) => `news/${n.slug}/`)];
write("sitemap.xml", `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map((u) => `  <url><loc>${site.url}/${u}</loc></url>`).join("\n")}\n</urlset>\n`);
write("favicon.svg", `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#668eff"/><stop offset="1" stop-color="#a879ff"/></linearGradient></defs><rect width="64" height="64" rx="16" fill="#0a0b10"/><path d="M10 50 36 20l6-9 12 4-8 8 6 3-9 3-7 13-4 8-6-5 4-9z" fill="url(#g)"/></svg>\n`);

console.log(`Готово: ${written.length} файлів.`);
written.forEach((f) => console.log("  " + f));
