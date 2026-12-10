// Модуль: глобальный поиск по всему порталу (Ctrl+K и «/»)
(function () {
  window.OTModules = window.OTModules || {};

  window.OTModules.initGlobalSearch = function initGlobalSearch({
    data,
    esc,
    getCurrentProfession,
    openProfession,
    switchSection,
    openSafetySectionTab,
    startQuizSession,
    openMasterDialog,
    openGlossaryWithTerm,
    openSosModal
  }) {
    const openGlobalSearchBtn = document.getElementById("openGlobalSearchBtn");
    const globalSearchDialog = document.getElementById("globalSearchDialog");
    const closeGlobalSearchBtn = document.getElementById("closeGlobalSearchBtn");
    const globalSearchInput = document.getElementById("globalSearchInput");
    const globalSearchResults = document.getElementById("globalSearchResults");

    let cachedSearchIndex = null;

    function buildSearchIndex() {
      const entries = [];
      data.professions.forEach((p) => {
        entries.push({
          badge: `${p.title} · Профессия`,
          title: `${p.title} (${p.department})`,
          text: `${p.description} ${p.iotNumber}`,
          action: () => openProfession(p, "video")
        });
        (p.ppe || []).forEach((item) => {
          entries.push({
            badge: `${p.title} · СИЗ`,
            title: item,
            text: item,
            action: () => openProfession(p, "ppe")
          });
        });
        (p.ppeConsequences || []).forEach((d) => {
          entries.push({
            badge: `${p.title} · СИЗ`,
            title: d.item,
            text: d.consequence,
            action: () => openProfession(p, "ppe")
          });
        });
        (p.risks || []).forEach((r) => {
          entries.push({
            badge: `${p.title} · Ключевые риски`,
            title: "Опасность из ИОТ",
            text: r,
            action: () => openProfession(p, "risks")
          });
        });
        (p.forbidden || []).forEach((f) => {
          entries.push({
            badge: `${p.title} · Запреты`,
            title: "Категорически запрещено",
            text: f,
            action: () => openProfession(p, "risks")
          });
        });
        (p.mistakes || []).forEach((m) => {
          entries.push({
            badge: `${p.title} · Типовые нарушения`,
            title: m.action,
            text: `Последствие: ${m.consequence}`,
            action: () => openProfession(p, "mistakes")
          });
        });
        (p.emergencies || []).forEach((ec) => {
          entries.push({
            badge: `${p.title} · Аварии и ЧС`,
            title: ec.title,
            text: `${ec.cause ? `${ec.cause} ` : ""}${(ec.steps || []).join(" ")}`,
            action: () => openProfession(p, "emergency")
          });
        });
        (p.checklist || []).forEach((item) => {
          entries.push({
            badge: `${p.title} · Чек-лист`,
            title: item,
            text: item,
            action: () => openProfession(p, "checklist")
          });
        });
        (p.docChanges || []).forEach((c) => {
          entries.push({
            badge: `${p.title} · Изменения ИОТ`,
            title: c.num,
            text: `${c.status} ${c.summary}`,
            action: () => openProfession(p, "docs")
          });
        });
        (p.quiz || []).forEach((qItem) => {
          entries.push({
            badge: `${p.title} · Тест`,
            title: qItem.isCase ? "Ситуационный кейс" : "Вопрос теста",
            text: qItem.question,
            action: () => openProfession(p, "quiz")
          });
        });
      });

      (data.masterGuide || []).forEach((m) => {
        entries.push({
          badge: "Памятка мастеру · Пятиминутка",
          title: m.step,
          text: m.text,
          action: () => openMasterDialog()
        });
      });

      if (data.safetyStandards) {
        (data.safetyStandards.pipes || []).forEach((p) => {
          entries.push({
            badge: "Знаки и трубы цеха",
            title: p.name,
            text: `${p.meaning}. ${p.rule}`,
            action: () => openSafetySectionTab("signs")
          });
        });
        (data.safetyStandards.signals || []).forEach((s) => {
          entries.push({
            badge: "Сигналы в цеху",
            title: s.title,
            text: s.action,
            action: () => openSafetySectionTab("signs")
          });
        });
        (data.safetyStandards.lotoSteps || []).forEach((st) => {
          entries.push({
            badge: "Бирочная система",
            title: `Шаг ${st.num}: ${st.title}`,
            text: st.desc,
            action: () => openSafetySectionTab("loto")
          });
        });
        (data.safetyStandards.lotoProfExamples || []).forEach((ex) => {
          entries.push({
            badge: "Бирочная система",
            title: ex.title,
            text: ex.detail,
            action: () => openSafetySectionTab("loto", ex.profId || null)
          });
        });
        (data.safetyStandards.bpszhRules || []).forEach((b) => {
          entries.push({
            badge: `Кардинальные правила · БПСЖ (${b.tag})`,
            title: `БПСЖ ${b.num}: ${b.title}`,
            text: `${b.rule} (${b.profs})`,
            action: () => openSafetySectionTab("bpszh")
          });
        });
        (data.safetyStandards.stopRightCases || []).forEach((c) => {
          entries.push({
            badge: `Стоп-право · ${c.profTag}`,
            title: "Право на отказ от опасной работы",
            text: `${c.question} ${c.explanation}`,
            action: () => {
              const curProf = getCurrentProfession();
              if (curProf) switchSection("quiz", true);
              else openProfession(data.professions[0], "quiz", true);
              const stopCases = (data.safetyStandards && data.safetyStandards.stopRightCases) || [];
              if (stopCases.length) {
                const stopQ = stopCases.map((sc) => ({
                  question: `${sc.profTag ? `[${sc.profTag}] ` : ""}${sc.question}`,
                  options: sc.options,
                  correctIndex: sc.correctIndex,
                  explanation: sc.explanation,
                  isCase: true,
                  isStopRight: true
                }));
                startQuizSession(stopQ, "stop", false);
              }
            }
          });
        });
      }

      (data.glossary || []).forEach((g) => {
        entries.push({
          badge: "Глоссарий",
          title: g.term,
          text: g.desc,
          action: () => openGlossaryWithTerm(g.term)
        });
      });

      ((data.sosGuide && data.sosGuide.cards) || []).forEach((fa) => {
        entries.push({
          badge: "SOS · Первая помощь",
          title: fa.title,
          text: (fa.steps || []).join(" "),
          action: () => openSosModal()
        });
      });

      ((data.sosGuide && data.sosGuide.phones) || []).forEach((ph) => {
        entries.push({
          badge: "SOS · Экстренный телефон",
          title: ph.name,
          text: ph.number,
          action: () => openSosModal()
        });
      });

      return entries;
    }

    function highlightMatch(text, q) {
      const safe = String(text || "").replace(/</g, "&lt;").replace(/>/g, "&gt;");
      if (!q) return safe;
      const escaped = q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      return safe.replace(new RegExp(`(${escaped})`, "gi"), "<mark>$1</mark>");
    }

    function renderGlobalSearchResults(rawQuery = "") {
      if (!globalSearchResults) return;
      if (!cachedSearchIndex) cachedSearchIndex = buildSearchIndex();
      const q = rawQuery.trim().toLowerCase();

      if (!q) {
        globalSearchResults.innerHTML =
          '<p class="muted" style="font-size:0.86rem;">Введите слово для поиска по всем профессиям, СИЗ, рискам, ЧС, чек-листам, изменениям ИОТ, тестам, памятке мастеру и глоссарию. Например: <em>ожог</em>, <em>газ</em>, <em>каска</em>, <em>перчатки</em>.</p>';
        return;
      }

      const matches = cachedSearchIndex
        .filter((e) => e.title.toLowerCase().includes(q) || e.text.toLowerCase().includes(q) || e.badge.toLowerCase().includes(q))
        .slice(0, 20);

      if (!matches.length) {
        globalSearchResults.innerHTML = '<p class="muted">По этому запросу ничего не найдено.</p>';
        return;
      }

      globalSearchResults.innerHTML = "";
      matches.forEach((m) => {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "global-search-item";
        btn.innerHTML = `
          <div class="global-search-top">
            <span class="global-search-title">${highlightMatch(m.title, rawQuery.trim())}</span>
            <span class="global-search-badge">${esc(m.badge)}</span>
          </div>
          <div class="global-search-snippet">${highlightMatch(m.text, rawQuery.trim())}</div>
        `;
        btn.addEventListener("click", () => {
          globalSearchDialog.close();
          m.action();
        });
        globalSearchResults.appendChild(btn);
      });
    }

    function openGlobalSearch() {
      if (!globalSearchDialog) return;
      globalSearchInput.value = "";
      renderGlobalSearchResults("");
      globalSearchDialog.showModal();
      setTimeout(() => globalSearchInput.focus(), 40);
    }

    if (openGlobalSearchBtn && globalSearchDialog) {
      openGlobalSearchBtn.addEventListener("click", openGlobalSearch);
      if (closeGlobalSearchBtn) closeGlobalSearchBtn.addEventListener("click", () => globalSearchDialog.close());
      globalSearchDialog.addEventListener("click", (e) => {
        if (e.target === globalSearchDialog) globalSearchDialog.close();
      });
      globalSearchInput.addEventListener("input", (e) => renderGlobalSearchResults(e.target.value));
      document.addEventListener("keydown", (e) => {
        const tag = (e.target && e.target.tagName) || "";
        const isTyping = tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
          e.preventDefault();
          openGlobalSearch();
        } else if (!isTyping && e.key === "/" && !document.querySelector("dialog[open]")) {
          e.preventDefault();
          openGlobalSearch();
        }
      });
    }

    return {
      openGlobalSearch,
      invalidateSearchIndex: () => {
        cachedSearchIndex = null;
      }
    };
  };
})();
