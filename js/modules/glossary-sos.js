// Модуль: глоссарий (вкладка и модалка) + экстренное окно SOS
(function () {
  window.OTModules = window.OTModules || {};

  window.OTModules.initGlossarySos = function initGlossarySos({
    data,
    getCurrentProfession,
    switchSection,
    openHazardModal
  }) {
    const glossaryDialog = document.getElementById("glossaryDialog");
    const glossaryList = document.getElementById("glossaryList");
    const glossarySearch = document.getElementById("glossarySearch");
    const closeGlossaryBtn = document.getElementById("closeGlossaryBtn");
    const glossaryTabSearch = document.getElementById("glossaryTabSearch");
    const glossaryTabList = document.getElementById("glossaryTabList");

    const sosDialog = document.getElementById("sosDialog");
    const sosBody = document.getElementById("sosBody");
    const openSosBtn = document.getElementById("openSosBtn");
    const openSosFromTabBtn = document.getElementById("openSosFromTabBtn");
    const closeSosBtn = document.getElementById("closeSosBtn");

    function buildGlossaryHtml(filter = "") {
      const q = filter.trim().toLowerCase();
      const items = (data.glossary || []).filter(
        (g) => g.term.toLowerCase().includes(q) || g.desc.toLowerCase().includes(q)
      );
      return items.length
        ? items
            .map(
              (g) => `
            <div class="glossary-item">
              <strong>${g.term}</strong><br>
              <span class="muted">${g.desc}</span>
            </div>
          `
            )
            .join("")
        : '<p class="muted">Ничего не найдено.</p>';
    }

    function renderGlossary(filter = "") {
      if (glossaryList) glossaryList.innerHTML = buildGlossaryHtml(filter);
    }

    function renderGlossaryTab(filter = glossaryTabSearch ? glossaryTabSearch.value : "") {
      if (glossaryTabList) glossaryTabList.innerHTML = buildGlossaryHtml(filter);
    }

    function openGlossaryModal() {
      if (getCurrentProfession()) {
        switchSection("glossary", true);
        return;
      }
      if (glossarySearch) glossarySearch.value = "";
      renderGlossary();
      if (glossaryDialog) glossaryDialog.showModal();
    }

    if (glossarySearch) glossarySearch.addEventListener("input", (e) => renderGlossary(e.target.value));
    if (glossaryTabSearch) glossaryTabSearch.addEventListener("input", (e) => renderGlossaryTab(e.target.value));
    if (closeGlossaryBtn && glossaryDialog) {
      closeGlossaryBtn.addEventListener("click", () => glossaryDialog.close());
      glossaryDialog.addEventListener("click", (e) => {
        if (e.target === glossaryDialog) glossaryDialog.close();
      });
    }

    function openSosModal() {
      if (!sosBody || !sosDialog || !data.sosGuide) return;
      const phonesHtml = data.sosGuide.phones
        .map((p) => {
          const cleanTel = p.tel || String(p.number || "").replace(/[^+\d]/g, "");
          return `
        <a href="tel:${cleanTel}" class="sos-phone-card sos-phone-link" title="Позвонить: ${p.number}">
          <div style="font-size:0.78rem; color:var(--muted);">${p.name}</div>
          <div class="sos-phone-call-row">
            <span class="sos-phone-num mono">${p.number}</span>
            <span class="sos-call-pill">
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z"/></svg>
              Вызов
            </span>
          </div>
        </a>
      `;
        })
        .join("");

      const cardsHtml = data.sosGuide.cards
        .map(
          (c) => `
        <div class="emerg-case-card" style="margin-bottom:10px;">
          <div class="emerg-case-title">${c.title}</div>
          <ol>${c.steps.map((s) => `<li>${s}</li>`).join("")}</ol>
        </div>
      `
        )
        .join("");

      sosBody.innerHTML = `
        <div style="display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; gap:8px; margin-bottom:10px; padding:10px 12px; border-radius:8px; border:1px solid #fecaca; background:rgba(220,38,38,0.06);">
          <span style="font-size:0.84rem; font-weight:700;">Заметили нарушение или опасную зону?</span>
          <button type="button" id="sosOpenHazardBtn" class="btn btn-primary-sm">Сообщить об опасности &rarr;</button>
        </div>
        <h4 class="sos-emerg-head">Экстренные телефоны</h4>
        <div class="sos-hint-banner">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z"/></svg>
          <span><strong>На телефоне можно позвонить сразу:</strong> просто нажмите на нужный номер ниже — откроется набор вызова.</span>
        </div>
        <div class="sos-phones-grid">${phonesHtml}</div>
        <h4 class="sos-subhead">Первая помощь в первые 60 секунд</h4>
        ${cardsHtml}
      `;
      const sosHazardBtn = sosBody.querySelector("#sosOpenHazardBtn");
      if (sosHazardBtn) {
        sosHazardBtn.addEventListener("click", () => {
          sosDialog.close();
          openHazardModal();
        });
      }
      sosDialog.showModal();
    }

    if (openSosBtn) openSosBtn.addEventListener("click", openSosModal);
    if (openSosFromTabBtn) openSosFromTabBtn.addEventListener("click", openSosModal);
    if (closeSosBtn && sosDialog) closeSosBtn.addEventListener("click", () => sosDialog.close());
    if (sosDialog) {
      sosDialog.addEventListener("click", (e) => {
        if (e.target === sosDialog) sosDialog.close();
      });
    }

    return { renderGlossary, renderGlossaryTab, openGlossaryModal, openSosModal };
  };
})();
