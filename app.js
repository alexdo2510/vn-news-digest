(function () {
  const CATEGORY_LABELS = {
    "chinh-tri": "Chính trị",
    "xa-hoi": "Xã hội",
    "phap-luat": "Pháp luật",
  };

  const STORAGE = {
    theme: "vn_digest_theme_v1",
    saved: "vn_digest_saved_v1",
    notify: "vn_digest_notify_v1",
    view: "vn_digest_view_v1",
  };

  const ICON_BOOKMARK = `<svg class="icon-sm" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m19 21-7-4-7 4V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v16z"/></svg>`;
  const ICON_BOOKMARK_FILLED = `<svg class="icon-sm" viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m19 21-7-4-7 4V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v16z"/></svg>`;
  const ICON_SUN = `<circle cx="12" cy="12" r="4"/><path d="M12 2v2"/><path d="M12 20v2"/><path d="m4.93 4.93 1.41 1.41"/><path d="m17.66 17.66 1.41 1.41"/><path d="M2 12h2"/><path d="M20 12h2"/><path d="m6.34 17.66-1.41 1.41"/><path d="m19.07 4.93-1.41 1.41"/>`;
  const ICON_MOON = `<path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/>`;

  let currentData = null;
  let activeCategory = "all";
  let activeSource = "all";
  let searchQuery = "";
  let savedIds = loadJson(STORAGE.saved, []);
  let notifyCfg = loadJson(STORAGE.notify, { enabled: false, time: "07:00", lastSentDate: "" });
  let viewMode = loadJson(STORAGE.view, "grid");
  let isSpeaking = false;

  const el = (id) => document.getElementById(id);

  function loadJson(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch {
      return fallback;
    }
  }

  function saveJson(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {}
  }

  function escapeHtml(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function showToast(msg) {
    const t = el("toast");
    t.textContent = msg;
    t.classList.add("show");
    clearTimeout(t._timer);
    t._timer = setTimeout(() => t.classList.remove("show"), 2800);
  }

  // =========================================================================
  // TẢI DỮ LIỆU (ưu tiên latest.json khi online, dự phòng latest.js offline)
  // =========================================================================
  async function loadNewsData(archiveDate = "") {
    const targetUrl = archiveDate
      ? `data/archive/${archiveDate}.json`
      : `data/latest.json?t=${Date.now()}`;

    try {
      const resp = await fetch(targetUrl, { cache: "no-store" });
      if (resp.ok) {
        currentData = await resp.json();
        renderAll();
        return;
      }
    } catch {
      // Fallback sang window.__VN_DIGEST_DATA__ khi mở trực tiếp bằng file://
    }

    if (!archiveDate && window.__VN_DIGEST_DATA__) {
      currentData = window.__VN_DIGEST_DATA__;
      renderAll();
    } else {
      el("newsGrid").innerHTML =
        `<div class="empty-state">Chưa tải được dữ liệu bản tin. Hãy chạy <code>scripts/update-local.ps1</code> hoặc bật GitHub Actions.</div>`;
    }
  }

  async function loadArchiveDates() {
    const select = el("dateFilter");
    try {
      const resp = await fetch(`data/archive_index.json?t=${Date.now()}`, { cache: "no-store" });
      if (resp.ok) {
        const idx = await resp.json();
        if (Array.isArray(idx.dates) && idx.dates.length > 0) {
          select.innerHTML = idx.dates
            .map((d, i) => `<option value="${escapeHtml(d)}">${i === 0 ? "Mới nhất (" + d + ")" : "Ngày " + d}</option>`)
            .join("");
          return;
        }
      }
    } catch {}

    if (currentData && currentData.date) {
      select.innerHTML = `<option value="">Mới nhất (${escapeHtml(currentData.date)})</option>`;
    }
  }

  // =========================================================================
  // HIỂN THỊ GIAO DIỆN EDITORIAL
  // =========================================================================
  function updateTabCounts() {
    if (!currentData) return;
    const articles = currentData.articles || [];
    const counts = {
      all: articles.length,
      "chinh-tri": articles.filter((a) => a.category === "chinh-tri").length,
      "xa-hoi": articles.filter((a) => a.category === "xa-hoi").length,
      "phap-luat": articles.filter((a) => a.category === "phap-luat").length,
      saved: articles.filter((a) => savedIds.includes(a.link)).length,
    };
    Object.keys(counts).forEach((k) => {
      const node = el(`count-${k}`);
      if (node) node.textContent = counts[k];
    });
  }

  function renderHero(highlights, articles) {
    const container = el("highlightList");
    if (!highlights.length) {
      container.innerHTML = "";
      return;
    }

    // Tìm bài gốc đầy đủ để lấy ảnh cho tin tiêu điểm #1 nếu có
    const lead = highlights[0];
    const fullLead = articles.find((a) => a.id === lead.id || a.link === lead.link) || lead;
    const leadImgHtml = fullLead.image
      ? `<div class="hero-lead-media"><img src="${escapeHtml(fullLead.image)}" alt="" loading="lazy" onerror="this.parentElement.style.display='none'" /></div>`
      : "";

    const leadHtml = `
      <a class="hero-lead" href="${escapeHtml(lead.link)}" target="_blank" rel="noopener noreferrer">
        ${leadImgHtml}
        <div class="hero-lead-body">
          <div class="lead-top-meta">
            <span class="lead-tag">Tiêu điểm · ${escapeHtml(CATEGORY_LABELS[lead.category] || "Thời sự")}</span>
            <span class="news-time">${escapeHtml(lead.published_label || "")}</span>
          </div>
          <h3 class="hero-lead-title">${escapeHtml(lead.title)}</h3>
          <p class="hero-lead-summary">${escapeHtml(lead.summary || "")}</p>
          <div class="hero-lead-footer">
            <span class="source-name">${escapeHtml(lead.source)}</span>
            <span class="hero-lead-cta">Đọc bài gốc ↗</span>
          </div>
        </div>
      </a>`;

    const rest = highlights.slice(1, 5);
    const listHtml = `
      <div class="hero-list">
        ${rest
          .map(
            (h, idx) => `
          <a class="hero-item" href="${escapeHtml(h.link)}" target="_blank" rel="noopener noreferrer">
            <span class="hero-num">0${idx + 2}</span>
            <div>
              <div class="hero-item-title">${escapeHtml(h.title)}</div>
              <div class="hero-item-meta">
                <span class="cat-dot ${escapeHtml(h.category)}"></span>
                <span class="hero-item-source">${escapeHtml(h.source)}</span>
                <span>·</span>
                <span>${escapeHtml(h.published_label || "")}</span>
              </div>
            </div>
          </a>`
          )
          .join("")}
      </div>`;

    container.innerHTML = leadHtml + listHtml;
  }

  function renderAll() {
    if (!currentData) return;

    el("updatedText").textContent = `Cập nhật ${currentData.updated_label}`;
    el("sourceCountText").textContent = `${(currentData.sources || []).length} tòa soạn · ${currentData.counts?.total || 0} bản tin`;
    el("briefingDate").textContent = `Điểm tin ngày ${currentData.date_label}`;
    el("briefingOverview").textContent = currentData.daily_overview || "";

    renderHero(currentData.highlights || [], currentData.articles || []);
    updateTabCounts();

    const sources = currentData.sources || [];
    el("sourceFilter").innerHTML =
      `<option value="all">Tất cả tòa soạn (${sources.length})</option>` +
      sources
        .map((s) => `<option value="${escapeHtml(s)}" ${s === activeSource ? "selected" : ""}>${escapeHtml(s)}</option>`)
        .join("");

    renderNewsGrid();
  }

  function renderNewsGrid() {
    if (!currentData) return;
    let items = currentData.articles || [];

    if (activeCategory === "saved") {
      items = items.filter((a) => savedIds.includes(a.link));
    } else if (activeCategory !== "all") {
      items = items.filter((a) => a.category === activeCategory);
    }

    if (activeSource !== "all") {
      items = items.filter((a) => a.source === activeSource);
    }

    if (searchQuery.trim()) {
      const q = searchQuery.trim().toLowerCase();
      items = items.filter(
        (a) =>
          (a.title || "").toLowerCase().includes(q) ||
          (a.summary || "").toLowerCase().includes(q) ||
          (a.source || "").toLowerCase().includes(q)
      );
    }

    const hasFilter = activeCategory !== "all" || activeSource !== "all" || searchQuery.trim() !== "";
    el("resetFilterBtn").classList.toggle("hidden", !hasFilter);
    el("resultCount").textContent = `Hiển thị ${items.length} bản tin`;

    const grid = el("newsGrid");
    grid.classList.toggle("list-view", viewMode === "list");

    if (!items.length) {
      grid.innerHTML = `<div class="empty-state">Không tìm thấy bản tin phù hợp với bộ lọc hiện tại.</div>`;
      return;
    }

    grid.innerHTML = items
      .map((a) => {
        const isSaved = savedIds.includes(a.link);
        const catName = CATEGORY_LABELS[a.category] || a.category;
        const imgHtml = a.image
          ? `<div class="news-thumb-wrap"><img class="news-thumb" src="${escapeHtml(a.image)}" alt="" loading="lazy" onerror="this.parentElement.style.display='none'" /></div>`
          : "";

        const bodyContent =
          Array.isArray(a.bullets) && a.bullets.length > 0
            ? `<ul class="ai-bullets">${a.bullets.map((b) => `<li>${escapeHtml(b)}</li>`).join("")}</ul>`
            : `<p class="news-summary">${escapeHtml(a.summary || "")}</p>`;

        const relatedHtml =
          Array.isArray(a.related_sources) && a.related_sources.length > 0
            ? `<div class="related-row">
                <span>Cùng đưa tin:</span>
                ${a.related_sources
                  .map(
                    (r) =>
                      `<a class="related-link" href="${escapeHtml(r.link)}" target="_blank" rel="noopener noreferrer">${escapeHtml(r.source)}</a>`
                  )
                  .join("")}
              </div>`
            : "";

        return `
        <article class="news-card">
          ${imgHtml}
          <div class="news-body">
            <div class="news-meta">
              <span class="cat-indicator">
                <span class="cat-dot ${escapeHtml(a.category)}"></span>
                ${escapeHtml(catName)}
              </span>
              <span class="news-time">${escapeHtml(a.published_label || "")}</span>
            </div>

            <h3 class="news-title">
              <a href="${escapeHtml(a.link)}" target="_blank" rel="noopener noreferrer">${escapeHtml(a.title)}</a>
            </h3>

            ${bodyContent}
            ${relatedHtml}

            <div class="news-footer">
              <span class="source-name">${escapeHtml(a.source)}</span>
              <div class="footer-actions">
                <button class="save-btn ${isSaved ? "saved" : ""}" data-save-link="${escapeHtml(a.link)}" title="${isSaved ? "Bỏ lưu" : "Lưu đọc sau"}">
                  ${isSaved ? ICON_BOOKMARK_FILLED : ICON_BOOKMARK}
                </button>
                <a class="read-link" href="${escapeHtml(a.link)}" target="_blank" rel="noopener noreferrer">Đọc ↗</a>
              </div>
            </div>
          </div>
        </article>`;
      })
      .join("");

    grid.querySelectorAll("[data-save-link]").forEach((btn) => {
      btn.addEventListener("click", () => toggleSave(btn.dataset.saveLink));
    });
  }

  function toggleSave(link) {
    if (savedIds.includes(link)) {
      savedIds = savedIds.filter((x) => x !== link);
      showToast("Đã bỏ khỏi mục Đã lưu");
    } else {
      savedIds.unshift(link);
      showToast("Đã lưu bản tin để đọc sau");
    }
    saveJson(STORAGE.saved, savedIds);
    updateTabCounts();
    renderNewsGrid();
  }

  // =========================================================================
  // ĐỌC ĐIỂM TIN BẰNG GIỌNG NÓI TIẾNG VIỆT
  // =========================================================================
  function toggleAudioBriefing() {
    if (!("speechSynthesis" in window)) {
      showToast("Trình duyệt chưa hỗ trợ đọc giọng nói.");
      return;
    }
    if (isSpeaking) {
      window.speechSynthesis.cancel();
      isSpeaking = false;
      el("audioBtnText").textContent = "Nghe tin";
      el("audioBtn").classList.remove("btn-active");
      return;
    }
    if (!currentData) return;

    const parts = [
      `Điểm tin Việt Nam ngày ${currentData.date_label}.`,
      currentData.daily_overview || "",
      "Năm tin tức nổi bật hôm nay.",
      ...(currentData.highlights || []).map(
        (h, i) => `Tin thứ ${i + 1}, theo ${h.source}: ${h.title}.`
      ),
    ];

    const utter = new SpeechSynthesisUtterance(parts.join(" "));
    utter.lang = "vi-VN";
    utter.rate = 1.02;
    const resetAudio = () => {
      isSpeaking = false;
      el("audioBtnText").textContent = "Nghe tin";
      el("audioBtn").classList.remove("btn-active");
    };
    utter.onend = resetAudio;
    utter.onerror = resetAudio;

    window.speechSynthesis.cancel();
    window.speechSynthesis.speak(utter);
    isSpeaking = true;
    el("audioBtnText").textContent = "Dừng nghe";
    el("audioBtn").classList.add("btn-active");
    showToast("Đang phát điểm tin tiếng Việt...");
  }

  // =========================================================================
  // HỆ THỐNG THÔNG BÁO (TRÌNH DUYỆT + TEST TELEGRAM)
  // =========================================================================
  function updateNotifyUI() {
    el("notifyToggle").checked = Boolean(notifyCfg.enabled);
    el("notifyTime").value = notifyCfg.time || "07:00";
    el("notifyIndicator").classList.toggle("on", Boolean(notifyCfg.enabled));
  }

  function triggerBrowserNotification(title, body) {
    if (!("Notification" in window)) {
      showToast("Trình duyệt không hỗ trợ thông báo.");
      return;
    }
    if (Notification.permission === "granted") {
      new Notification(title, { body });
    } else {
      showToast("Hãy bấm 'Cho phép' thông báo khi trình duyệt hỏi.");
    }
  }

  function checkScheduledBrowserNotification() {
    if (!notifyCfg.enabled || !currentData) return;
    if (!("Notification" in window) || Notification.permission !== "granted") return;

    const now = new Date();
    const todayKey = now.toISOString().slice(0, 10);
    const currentHHMM = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;

    if (currentHHMM >= notifyCfg.time && notifyCfg.lastSentDate !== todayKey) {
      notifyCfg.lastSentDate = todayKey;
      saveJson(STORAGE.notify, notifyCfg);
      const topTitle = currentData.highlights?.[0]?.title || "Bản tin mới đã sẵn sàng!";
      triggerBrowserNotification(`Điểm Tin Việt Nam (${currentData.date_label})`, topTitle);
    }
  }

  async function testTelegramFromBrowser() {
    const token = el("tgTokenInput").value.trim();
    const chatId = el("tgChatIdInput").value.trim();
    if (!token || !chatId) {
      showToast("Vui lòng nhập đủ Bot Token và Chat ID.");
      return;
    }

    const lines = [
      `📰 <b>ĐIỂM TIN VIỆT NAM — ${escapeHtml(currentData?.date_label || "Hôm nay")}</b>`,
      "",
      ...(currentData?.highlights || []).slice(0, 3).map(
        (h, i) => `${i + 1}. <a href="${escapeHtml(h.link)}">${escapeHtml(h.title)}</a> <i>(${escapeHtml(h.source)})</i>`
      ),
    ];

    try {
      const resp = await fetch(`https://api.telegram.org/bot${encodeURIComponent(token)}/sendMessage`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          chat_id: chatId,
          text: lines.join("\n"),
          parse_mode: "HTML",
          disable_web_page_preview: true,
        }),
      });
      showToast(resp.ok ? "Đã gửi thử tin nhắn về Telegram!" : "Gửi thất bại — kiểm tra lại Token hoặc Chat ID.");
    } catch {
      showToast("Không kết nối được tới Telegram API.");
    }
  }

  // =========================================================================
  // SỰ KIỆN
  // =========================================================================
  document.querySelectorAll(".tab").forEach((tab) => {
    tab.addEventListener("click", () => {
      document.querySelectorAll(".tab").forEach((t) => t.classList.remove("active"));
      tab.classList.add("active");
      activeCategory = tab.dataset.cat;
      renderNewsGrid();
    });
  });

  function applyViewMode(mode) {
    viewMode = mode;
    saveJson(STORAGE.view, mode);
    el("viewGridBtn").classList.toggle("active", mode === "grid");
    el("viewListBtn").classList.toggle("active", mode === "list");
    el("newsGrid").classList.toggle("list-view", mode === "list");
  }
  applyViewMode(viewMode);
  el("viewGridBtn").addEventListener("click", () => applyViewMode("grid"));
  el("viewListBtn").addEventListener("click", () => applyViewMode("list"));

  el("sourceFilter").addEventListener("change", (e) => {
    activeSource = e.target.value;
    renderNewsGrid();
  });

  el("searchInput").addEventListener("input", (e) => {
    searchQuery = e.target.value;
    renderNewsGrid();
  });

  el("resetFilterBtn").addEventListener("click", () => {
    activeCategory = "all";
    activeSource = "all";
    searchQuery = "";
    el("searchInput").value = "";
    el("sourceFilter").value = "all";
    document.querySelectorAll(".tab").forEach((t) => t.classList.toggle("active", t.dataset.cat === "all"));
    renderNewsGrid();
  });

  el("dateFilter").addEventListener("change", (e) => {
    const val = e.target.value;
    if (!val || (currentData && val === currentData.date)) {
      loadNewsData("");
    } else {
      loadNewsData(val);
    }
  });

  el("audioBtn").addEventListener("click", toggleAudioBriefing);

  // Sáng / Tối
  function applyTheme(mode) {
    const isDark = mode === "dark";
    document.body.classList.toggle("dark", isDark);
    el("themeIcon").innerHTML = isDark ? ICON_SUN : ICON_MOON;
  }
  applyTheme(loadJson(STORAGE.theme, "light"));
  el("themeBtn").addEventListener("click", () => {
    const next = document.body.classList.contains("dark") ? "light" : "dark";
    saveJson(STORAGE.theme, next);
    applyTheme(next);
  });

  // Modal thông báo & Tab trong Modal
  el("notifyBtn").addEventListener("click", () => el("notifyModal").classList.add("open"));
  el("closeModalBtn").addEventListener("click", () => el("notifyModal").classList.remove("open"));
  el("notifyModal").addEventListener("click", (e) => {
    if (e.target === el("notifyModal")) el("notifyModal").classList.remove("open");
  });

  document.querySelectorAll(".modal-tab").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll(".modal-tab").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      const isBrowser = btn.dataset.mtab === "browser";
      el("panelBrowser").classList.toggle("hidden", !isBrowser);
      el("panelTelegram").classList.toggle("hidden", isBrowser);
    });
  });

  el("notifyToggle").addEventListener("change", async (e) => {
    if (e.target.checked && "Notification" in window && Notification.permission !== "granted") {
      const perm = await Notification.requestPermission();
      if (perm !== "granted") {
        e.target.checked = false;
        showToast("Bạn chưa cấp quyền thông báo cho trình duyệt.");
        return;
      }
    }
    notifyCfg.enabled = e.target.checked;
    saveJson(STORAGE.notify, notifyCfg);
    updateNotifyUI();
    showToast(notifyCfg.enabled ? "Đã bật nhắc đọc bản tin mỗi ngày" : "Đã tắt thông báo trình duyệt");
  });

  el("notifyTime").addEventListener("change", (e) => {
    notifyCfg.time = e.target.value || "07:00";
    notifyCfg.lastSentDate = "";
    saveJson(STORAGE.notify, notifyCfg);
    showToast(`Đã đặt giờ nhắc đọc lúc ${notifyCfg.time}`);
  });

  el("testBrowserNotifyBtn").addEventListener("click", async () => {
    if ("Notification" in window && Notification.permission !== "granted") {
      await Notification.requestPermission();
    }
    const topTitle = currentData?.highlights?.[0]?.title || "Bản tin mới đã cập nhật!";
    triggerBrowserNotification("Điểm Tin Việt Nam (Thử nghiệm)", topTitle);
  });

  el("testTelegramBtn").addEventListener("click", testTelegramFromBrowser);

  // Khởi chạy
  updateNotifyUI();
  loadNewsData("").then(() => {
    loadArchiveDates();
    checkScheduledBrowserNotification();
  });
  setInterval(checkScheduledBrowserNotification, 60000);
})();
