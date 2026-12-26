(() => {
  "use strict";

  /* ---------- шапка: тінь при прокрутці ---------- */
  const header = document.querySelector("#site-header");
  const onScroll = () => header?.classList.toggle("scrolled", window.scrollY > 8);
  onScroll();
  window.addEventListener("scroll", onScroll, { passive: true });

  /* ---------- мобільне меню ---------- */
  const toggle = document.querySelector(".menu-toggle");
  const nav = document.querySelector("#main-nav");
  const setMenu = (open) => {
    toggle.setAttribute("aria-expanded", String(open));
    toggle.setAttribute("aria-label", open ? "Закрити меню" : "Відкрити меню");
    nav.classList.toggle("open", open);
  };
  if (toggle && nav) {
    toggle.addEventListener("click", () => setMenu(toggle.getAttribute("aria-expanded") !== "true"));
    nav.addEventListener("click", (e) => { if (e.target.closest("a")) setMenu(false); });
    document.addEventListener("keydown", (e) => { if (e.key === "Escape") setMenu(false); });
  }

  /* ---------- повідомлення зверху (запам’ятовуємо закриття) ---------- */
  const notice = document.querySelector("#site-notice");
  if (notice) {
    const key = `raven-notice-${notice.dataset.key}`;
    let dismissed = false;
    try { dismissed = localStorage.getItem(key) === "1"; } catch (_) { /* приватний режим */ }
    notice.hidden = dismissed;
    notice.querySelector(".notice-close").addEventListener("click", () => {
      notice.hidden = true;
      try { localStorage.setItem(key, "1"); } catch (_) { /* ігноруємо */ }
    });
  }

  /* ---------- каталог: фільтр, пошук, сортування, стан в URL ---------- */
  const grid = document.querySelector("#catalog-grid");
  if (grid) {
    const cards = [...grid.querySelectorAll(".game-card")];
    const chips = [...document.querySelectorAll(".chip")];
    const search = document.querySelector("#game-search");
    const sort = document.querySelector("#game-sort");
    const empty = document.querySelector("#empty-state");
    const count = document.querySelector("#visible-count");
    const validFilters = new Set(chips.map((c) => c.dataset.filter));
    const state = { filter: "all", q: "", sort: "default" };

    const params = new URLSearchParams(location.search);
    if (validFilters.has(params.get("status"))) state.filter = params.get("status");
    state.q = (params.get("q") || "").slice(0, 80);
    if (["progress", "name"].includes(params.get("sort"))) state.sort = params.get("sort");

    const comparers = {
      default: (a, b) => a.dataset.index - b.dataset.index,
      progress: (a, b) => b.dataset.progress - a.dataset.progress || a.dataset.index - b.dataset.index,
      name: (a, b) => a.dataset.name.localeCompare(b.dataset.name, "uk")
    };

    const render = (updateUrl) => {
      const q = state.q.trim().toLocaleLowerCase("uk");
      let visible = 0;
      cards.forEach((card) => {
        const show = (state.filter === "all" || card.dataset.status === state.filter) && card.dataset.title.includes(q);
        card.hidden = !show;
        if (show) visible += 1;
      });
      [...cards].sort(comparers[state.sort]).forEach((card) => grid.appendChild(card));
      chips.forEach((c) => c.setAttribute("aria-pressed", String(c.dataset.filter === state.filter)));
      count.textContent = String(visible);
      empty.hidden = visible !== 0;

      if (updateUrl) {
        const next = new URLSearchParams();
        if (state.filter !== "all") next.set("status", state.filter);
        if (state.q.trim()) next.set("q", state.q.trim());
        if (state.sort !== "default") next.set("sort", state.sort);
        const qs = next.toString();
        history.replaceState(null, "", `${location.pathname}${qs ? `?${qs}` : ""}${location.hash}`);
      }
    };

    search.value = state.q;
    sort.value = state.sort;
    chips.forEach((chip) => chip.addEventListener("click", () => { state.filter = chip.dataset.filter; render(true); }));
    search.addEventListener("input", () => { state.q = search.value; render(true); });
    sort.addEventListener("change", () => { state.sort = sort.value; render(true); });
    render(false);
  }

  /* ---------- підсвічування розділу в навігації при прокрутці (головна) ---------- */
  const sections = ["catalog", "news", "about", "process", "faq"].map((id) => document.getElementById(id)).filter(Boolean);
  if (sections.length && "IntersectionObserver" in window && document.querySelector("#home")) {
    const links = new Map([...document.querySelectorAll(".nav-link")].map((a) => [a.getAttribute("href"), a]));
    const observer = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting) return;
        links.forEach((a) => { a.classList.remove("active"); a.removeAttribute("aria-current"); });
        const active = links.get(`#${entry.target.id}`);
        if (active) { active.classList.add("active"); active.setAttribute("aria-current", "true"); }
      });
    }, { rootMargin: "-45% 0px -50% 0px" });
    sections.forEach((s) => observer.observe(s));
  }

  /* ---------- галерея скриншотів: лайтбокс ---------- */
  const shotLinks = [...document.querySelectorAll("[data-lightbox]")];
  if (shotLinks.length && typeof HTMLDialogElement === "function") {
    const dialog = document.createElement("dialog");
    dialog.className = "lightbox";
    dialog.setAttribute("aria-label", "Перегляд скриншота");
    dialog.innerHTML = '<img alt=""><div class="lightbox-bar"><span></span><button type="button" data-act="prev" aria-label="Попередній">←</button><button type="button" data-act="next" aria-label="Наступний">→</button><button type="button" data-act="close" aria-label="Закрити">×</button></div>';
    document.body.appendChild(dialog);
    const img = dialog.querySelector("img");
    const caption = dialog.querySelector("span");
    let index = 0;
    const show = (i) => {
      index = (i + shotLinks.length) % shotLinks.length;
      const a = shotLinks[index];
      img.src = a.href;
      img.alt = a.dataset.caption;
      caption.textContent = `${a.dataset.caption} · ${index + 1}/${shotLinks.length}`;
    };
    shotLinks.forEach((a, i) => a.addEventListener("click", (e) => { e.preventDefault(); show(i); dialog.showModal(); }));
    dialog.addEventListener("click", (e) => {
      const act = e.target.closest("button")?.dataset.act;
      if (act === "close" || e.target === dialog) dialog.close();
      if (act === "prev") show(index - 1);
      if (act === "next") show(index + 1);
    });
    dialog.addEventListener("keydown", (e) => {
      if (e.key === "ArrowLeft") show(index - 1);
      if (e.key === "ArrowRight") show(index + 1);
    });
  }

  /* ---------- герой: плавна зміна обкладинок ---------- */
  const slideBox = document.querySelector("[data-slides]");
  if (slideBox) {
    const slides = [...slideBox.querySelectorAll(".slide")];
    const label = document.querySelector("[data-slide-title]");
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let current = 0;
    let timer = null;
    let labelTimer = null;
    const show = (i) => {
      slides[current].classList.remove("is-active");
      current = (i + slides.length) % slides.length;
      slides[current].classList.add("is-active");
      if (label) {
        label.classList.add("fade");
        clearTimeout(labelTimer);
        labelTimer = setTimeout(() => {
          label.textContent = slides[current].dataset.title || "";
          label.classList.remove("fade");
        }, 400);
      }
    };
    const start = () => {
      if (reduced || slides.length < 2 || timer) return;
      timer = setInterval(() => show(current + 1), 4800);
    };
    const stop = () => { clearInterval(timer); timer = null; };
    if (slides.length > 1) {
      start();
      slideBox.addEventListener("mouseenter", stop);
      slideBox.addEventListener("mouseleave", start);
      document.addEventListener("visibilitychange", () => (document.hidden ? stop() : start()));
    }
  }
})();
