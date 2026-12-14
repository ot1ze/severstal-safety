// Модуль: знаки безопасности (с зумом), бирочная система LOTO, 6 правил БПСЖ и «Стоп-право»
(function () {
  window.OTModules = window.OTModules || {};

  window.OTModules.initSafetyStandards = function initSafetyStandards({
    data,
    esc,
    getCurrentProfession,
    switchSection,
    startQuizSession,
    openHazardModal,
    shuffleQuestionOptions
  }) {
    const safetyTabBtns = Array.from(document.querySelectorAll("#secPanelSafety .safety-tab-btn"));
    const safetyTabSigns = document.getElementById("safetyTabSigns");
    const safetyTabLoto = document.getElementById("safetyTabLoto");
    const riskTabBtns = Array.from(document.querySelectorAll("#secPanelRisks .risk-tab-btn"));
    const riskTabMain = document.getElementById("riskTabMain");
    const safetyTabBpszh = document.getElementById("safetyTabBpszh");
    const stopRightQuizBody = document.getElementById("stopRightQuizBody");
    const imageZoomDialog = document.getElementById("imageZoomDialog");
    const zoomImage = document.getElementById("zoomImage");
    const zoomCaption = document.getElementById("zoomCaption");

    function renderSafetyRulesContent() {
      const st = data.safetyStandards;
      if (!st) return;
      // Вычисляем текущую профессию один раз для обеих вкладок (LOTO и БПСЖ)
      const curProf = getCurrentProfession();
      const curId = curProf ? curProf.id : "";

      if (safetyTabSigns) {
        safetyTabSigns.innerHTML = `
          <h4 class="safety-subhead">Цветовая маркировка трубопроводов (ГОСТ)</h4>
          <div class="pipe-grid">
            ${st.pipes
              .map(
                (p) => `
              <div class="pipe-card" style="--pipe-color:${p.color};">
                <strong>${p.name}</strong>
                <div class="pipe-card-meaning">${p.meaning}</div>
                <p>${p.rule}</p>
              </div>
            `
              )
              .join("")}
          </div>
          <h4 class="safety-subhead">Звуковые и световые сигналы в цеху</h4>
          <div class="signal-list">
            ${st.signals
              .map(
                (s) => `
              <div class="signal-item">
                <div class="signal-item-head">
                  <span class="signal-badge">${s.badge}</span>
                  <strong>${s.title}</strong>
                </div>
                <div class="muted" style="font-size:0.82rem;">${s.action}</div>
              </div>
            `
              )
              .join("")}
          </div>
          <h4 class="safety-subhead">Ключевые знаки безопасности</h4>
          <div class="signs-grid">
            ${st.signs
              .map(
                (sg) => `
              <div class="sign-card">
                ${
                  sg.img
                    ? `<button type="button" class="sign-thumb-btn" data-sign-src="${sg.img}?v=254" data-sign-title="${esc(sg.title)}" title="Увеличить знак безопасности" aria-label="Увеличить знак: ${esc(sg.title)}">
                        <img src="${sg.img}?v=254" alt="${esc(sg.title)}" loading="lazy" width="120" height="160">
                        <span class="sign-zoom-badge" aria-hidden="true">
                          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/><line x1="11" y1="8" x2="11" y2="14"/><line x1="8" y1="11" x2="14" y2="11"/></svg>
                        </span>
                      </button>`
                    : ""
                }
                <div class="sign-card-body">
                  <div class="signal-item-head">
                    <span class="signal-badge ${sg.kind}">${sg.code}</span>
                    <strong>${sg.title}</strong>
                  </div>
                  <div class="muted sign-card-text">${sg.text}</div>
                </div>
              </div>
            `
              )
              .join("")}
          </div>
          <div class="safety-trainer-cta">
            <div>
              <strong>Закрепите знаки, трубы и сигналы в игре</strong>
              <div class="muted" style="font-size:0.82rem; margin-top:2px;">6 интерактивных раундов + пазл 5 шагов LOTO с сохранением в профиль</div>
            </div>
            <button type="button" class="btn btn-primary-sm safety-go-trainer-btn">Проверить себя &rarr;</button>
          </div>
          <div class="safety-next-tab-bar">
            <button type="button" class="btn btn-secondary safety-switch-tab-btn" data-switch-stab="loto">
              Перейти в «Бирочная система и допуск» &rarr;
            </button>
          </div>
        `;
        safetyTabSigns.querySelectorAll(".safety-go-trainer-btn").forEach((ctaBtn) => {
          ctaBtn.addEventListener("click", () => switchSection("signs_trainer", true));
        });
        safetyTabSigns.querySelectorAll(".safety-switch-tab-btn").forEach((swBtn) => {
          swBtn.addEventListener("click", () => {
            switchSafetyTab(swBtn.dataset.switchStab || "loto", true);
          });
        });
        safetyTabSigns.querySelectorAll(".sign-thumb-btn").forEach((btn) => {
          btn.addEventListener("click", () => {
            if (!imageZoomDialog || !zoomImage) return;
            zoomImage.src = btn.dataset.signSrc || "";
            zoomImage.alt = btn.dataset.signTitle || "Знак безопасности";
            if (zoomCaption) zoomCaption.textContent = btn.dataset.signTitle || "Знак безопасности";
            imageZoomDialog.showModal();
          });
        });
      }

      if (safetyTabLoto) {
        const sortedLoto = [...st.lotoProfExamples].sort((a, b) => (a.profId === curId ? -1 : b.profId === curId ? 1 : 0));
        safetyTabLoto.innerHTML = `
          <h4 class="safety-subhead">5 обязательных шагов бирочной системы и блокировки</h4>
          <div class="loto-steps-list">
            ${st.lotoSteps
              .map(
                (step, idx) => `
              <div class="loto-step-item${idx === st.lotoSteps.length - 1 ? " is-final" : ""}">
                <div class="loto-step-num">${step.num}</div>
                <div class="loto-step-body">
                  <div class="loto-step-head">
                    <strong>${step.title}</strong>
                    <span class="loto-step-pill">${idx === st.lotoSteps.length - 1 ? "Контроль допуска" : `Шаг ${step.num}`}</span>
                  </div>
                  <div class="muted loto-step-desc">${step.desc}</div>
                </div>
              </div>
            `
              )
              .join("")}
          </div>
          <h4 class="safety-subhead">Применение в наших 6 профессиях</h4>
          <div class="loto-prof-grid">
            ${sortedLoto
              .map(
                (ex) => `
              <div class="loto-prof-item${ex.profId === curId ? " is-current" : ""}">
                <strong class="loto-prof-title">${ex.title}${ex.profId === curId ? '<span class="loto-current-badge">Ваш участок</span>' : ""}</strong>
                <div class="muted" style="font-size:0.82rem; margin-top:2px;">${ex.detail}</div>
              </div>
            `
              )
              .join("")}
          </div>
          <div class="safety-trainer-cta">
            <div>
              <strong>Проверьте порядок 5 шагов LOTO на практике</strong>
              <div class="muted" style="font-size:0.82rem; margin-top:2px;">Интерактивный мини-пазл LOTO + угадай знаки ГОСТ и сигналы цеха</div>
            </div>
            <button type="button" class="btn btn-primary-sm safety-go-trainer-btn">Проверить себя &rarr;</button>
          </div>
          <div class="safety-next-tab-bar">
            <button type="button" class="btn btn-secondary safety-switch-tab-btn" data-switch-stab="signs">
              &larr; Перейти в «Знаки и сигналы»
            </button>
          </div>
        `;
        safetyTabLoto.querySelectorAll(".safety-go-trainer-btn").forEach((ctaBtn) => {
          ctaBtn.addEventListener("click", () => switchSection("signs_trainer", true));
        });
        safetyTabLoto.querySelectorAll(".safety-switch-tab-btn").forEach((swBtn) => {
          swBtn.addEventListener("click", () => {
            switchSafetyTab(swBtn.dataset.switchStab || "signs", true);
          });
        });
      }

      if (safetyTabBpszh && st.bpszhRules) {
        const fatalList = Array.isArray(st.fatalRisksTop10) ? st.fatalRisksTop10 : [];
        const curFatalIds = curProf && Array.isArray(curProf.fatalRiskIds) ? curProf.fatalRiskIds : null;

        safetyTabBpszh.innerHTML = `
          <h4 class="safety-subhead">6 Базовых правил, спасающих жизнь (БПСЖ) — ПАО «Северсталь»</h4>
          <div class="bpszh-grid">
            ${st.bpszhRules
              .map(
                (b) => `
              <div class="bpszh-card">
                <div class="bpszh-card-top">
                  <span class="bpszh-num">${esc(b.num)}</span>
                  <span class="bpszh-tag">${esc(b.tag)}</span>
                </div>
                <strong>${esc(b.title)}</strong>
                <p>${esc(b.rule)}</p>
                <div class="bpszh-profs muted">Критично: ${esc(b.profs)}</div>
              </div>
            `
              )
              .join("")}
          </div>
          <div class="bpszh-resp-card">
            <h4 class="bpszh-resp-title">Ответственность за нарушение БПСЖ (из ИОТ ПАО «Северсталь»)</h4>
            <p class="bpszh-resp-stop">
              Если соблюдение хотя бы одного правила БПСЖ невозможно, работник <strong>обязан прекратить работу</strong> и немедленно сообщить руководителю.
            </p>
            <ul class="bpszh-resp-list">
              <li><strong>1-е нарушение БПСЖ:</strong> дисциплинарное взыскание (замечание).</li>
              <li><strong>2-е нарушение БПСЖ:</strong> дисциплинарное взыскание (выговор).</li>
              <li><strong>3-е нарушение БПСЖ:</strong> рассмотрение на управляющем комитете по безопасности производства подразделения.</li>
            </ul>
          </div>
          <div class="bpszh-stop-banner">
            <div>
              <strong>Право на отказ от опасной работы («Стоп-право»)</strong>
              <div class="muted" style="font-size:0.82rem; margin-top:2px;">
                Если нарушено хотя бы одно из правил БПСЖ — вы обязаны остановить работу и доложить руководителю.
              </div>
            </div>
            <div class="bpszh-stop-actions">
              <button type="button" id="bpszhGoStopBtn" class="btn btn-primary-sm">Пройти ${(st.stopRightCases || []).length} кейсов «Стоп-право» &rarr;</button>
              <button type="button" id="bpszhReportHazardBtn" class="btn btn-secondary btn-sm">Сообщить об опасности</button>
            </div>
          </div>
          ${
            fatalList.length
              ? `
          <div class="fatal-top10-section">
            <div class="fatal-top10-head">
              <h4 class="safety-subhead" style="margin:0;">10 смертельных рисков ПАО «Северсталь» (из ИОТ)</h4>
              ${curProf ? `<span class="fatal-top10-hint">Подсвечены риски для: <strong>${esc(curProf.title)}</strong></span>` : ""}
            </div>
            <div class="fatal-top10-grid">
              ${fatalList
                .map((r) => {
                  const isCurrent = Boolean(
                    curId && (curFatalIds ? curFatalIds.includes(r.id) : Array.isArray(r.profs) && r.profs.includes(curId))
                  );
                  return `
                <div class="fatal-top10-item${isCurrent ? " is-current" : ""}">
                  <div class="fatal-top10-item-top">
                    <span class="fatal-top10-num">${esc(r.num)}</span>
                    <strong class="fatal-top10-title">${esc(r.title)}</strong>
                    ${isCurrent ? '<span class="fatal-current-badge">Ваша профессия</span>' : ""}
                  </div>
                  <p class="fatal-top10-rule">${esc(r.rule)}</p>
                </div>
              `;
                })
                .join("")}
            </div>
          </div>
          `
              : ""
          }
          <div class="safety-next-tab-bar">
            <button type="button" class="btn btn-secondary safety-switch-tab-btn risk-switch-tab-btn" data-switch-rtab="risks">
              &larr; Перейти в «Риски и запреты ИОТ»
            </button>
          </div>
        `;
        safetyTabBpszh.querySelectorAll(".risk-switch-tab-btn").forEach((swBtn) => {
          swBtn.addEventListener("click", () => {
            switchRisksTab(swBtn.dataset.switchRtab || "risks", true);
          });
        });
        const goStopBtn = safetyTabBpszh.querySelector("#bpszhGoStopBtn");
        if (goStopBtn) {
          goStopBtn.addEventListener("click", () => {
            const stopCases = st.stopRightCases || [];
            switchSection("quiz", true);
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
          });
        }
        const repBtn = safetyTabBpszh.querySelector("#bpszhReportHazardBtn");
        if (repBtn) {
          repBtn.addEventListener("click", openHazardModal);
        }
      }
    }

    function renderStopRightCases() {
      const st = data.safetyStandards;
      if (!st || !stopRightQuizBody) return;
      const casesList = st.stopRightCases || [];
      const sumEl = document.getElementById("stopRightSummary");
      if (sumEl) {
        const word = casesList.length === 1 ? "кейс" : casesList.length >= 2 && casesList.length <= 4 ? "кейса" : "кейсов";
        sumEl.textContent = `Стоп-право: право на отказ от опасной работы (${casesList.length} ${word})`;
      }
      stopRightQuizBody.innerHTML = `
        <p class="muted" style="font-size:0.84rem; margin-top:0;">
          Работник ПАО «Северсталь» имеет право и обязан отказаться от выполнения работы при непосредственной угрозе жизни и здоровью. Проверьте себя на ${casesList.length} ситуациях:
        </p>
        <div class="stop-cases-list" id="stopCasesWrap"></div>
      `;
      const wrap = stopRightQuizBody.querySelector("#stopCasesWrap");
      st.stopRightCases.forEach((sc, idx) => {
        const card = document.createElement("div");
        card.className = "stop-case-card";
        card.innerHTML = `
          <span class="stop-case-tag">${sc.profTag}</span>
          <p class="stop-case-q">${idx + 1}. ${sc.question}</p>
        `;
        const fb = document.createElement("div");
        fb.className = "quiz-case-explain";
        fb.hidden = true;

        const shuffled = shuffleQuestionOptions(sc.options, sc.correctIndex);

        shuffled.options.forEach((opt, optIdx) => {
          const btn = document.createElement("button");
          btn.type = "button";
          btn.className = "quiz-option";
          btn.textContent = opt;
          btn.addEventListener("click", () => {
            const all = card.querySelectorAll(".quiz-option");
            all.forEach((b) => (b.disabled = true));
            if (optIdx === shuffled.correctIndex) {
              btn.classList.add("correct");
            } else {
              btn.classList.add("wrong");
              all[shuffled.correctIndex].classList.add("correct");
            }
            fb.innerHTML = `
              <div><strong>Разбор по «Стоп-праву»:</strong> ${sc.explanation}</div>
              <button type="button" class="quiz-ref-btn stop-report-hazard-btn">Сообщить об опасности &rarr;</button>
            `;
            const repBtn = fb.querySelector(".stop-report-hazard-btn");
            if (repBtn) {
              repBtn.addEventListener("click", openHazardModal);
            }
            fb.hidden = false;
          });
          card.appendChild(btn);
        });
        card.appendChild(fb);
        wrap.appendChild(card);
      });
    }

    function switchSafetyTab(tab, scrollToTop = false) {
      const target = tab === "loto" ? "loto" : "signs";
      safetyTabBtns.forEach((b) => {
        const active = b.dataset.stab === target;
        b.classList.toggle("active", active);
        b.setAttribute("aria-selected", String(active));
      });
      if (safetyTabSigns) safetyTabSigns.hidden = target !== "signs";
      if (safetyTabLoto) safetyTabLoto.hidden = target !== "loto";
      if (scrollToTop) {
        const panel = document.getElementById("secPanelSafety");
        if (panel) {
          const offset = window.innerWidth <= 820 ? 148 : 92;
          const top = panel.getBoundingClientRect().top + window.scrollY - offset;
          window.scrollTo({ top: Math.max(0, top), behavior: "smooth" });
        }
      }
    }

    function switchRisksTab(tab, scrollToTop = false) {
      const target = tab === "bpszh" ? "bpszh" : "risks";
      riskTabBtns.forEach((b) => {
        const active = b.dataset.rtab === target;
        b.classList.toggle("active", active);
        b.setAttribute("aria-selected", String(active));
      });
      if (riskTabMain) riskTabMain.hidden = target !== "risks";
      if (safetyTabBpszh) safetyTabBpszh.hidden = target !== "bpszh";
      if (scrollToTop) {
        const panel = document.getElementById("secPanelRisks");
        if (panel) {
          const offset = window.innerWidth <= 820 ? 148 : 92;
          const top = panel.getBoundingClientRect().top + window.scrollY - offset;
          window.scrollTo({ top: Math.max(0, top), behavior: "smooth" });
        }
      }
    }

    renderStopRightCases();
    renderSafetyRulesContent();

    safetyTabBtns.forEach((b) => {
      b.addEventListener("click", () => switchSafetyTab(b.dataset.stab));
    });
    riskTabBtns.forEach((b) => {
      b.addEventListener("click", () => switchRisksTab(b.dataset.rtab));
    });
    if (riskTabMain) {
      riskTabMain.querySelectorAll(".risk-switch-tab-btn").forEach((swBtn) => {
        swBtn.addEventListener("click", () => {
          switchRisksTab(swBtn.dataset.switchRtab || "bpszh", true);
        });
      });
    }

    return { renderSafetyRulesContent, renderStopRightCases, switchSafetyTab, switchRisksTab };
  };
})();
