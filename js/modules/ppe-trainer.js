// Модуль: интерактивный тренажёр СИЗ и подбор SVG-заглушек по названию
(function () {
  window.OTModules = window.OTModules || {};

  window.OTModules.initPpeTrainer = function initPpeTrainer({
    esc,
    getCurrentProfession,
    getProgress,
    saveProgress,
    updateSidebarBadges,
    updateHomeDashboard
  }) {
    const ppeTrainerBox = document.getElementById("ppeTrainerBox");
    const imageZoomDialog = document.getElementById("imageZoomDialog");
    const zoomImage = document.getElementById("zoomImage");
    const zoomCaption = document.getElementById("zoomCaption");

    function getPpeSvgStub(label) {
      const t = String(label || "").toLowerCase();
      let icon = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg>`;
      let cat = "Средство защиты (ИОТ)";
      if (/каск|подшлем|щиток|очк|экран|маск|сетк/i.test(t)) {
        icon = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 14a8 8 0 0 1 16 0"/><path d="M2 14h20"/><path d="M12 6v8"/></svg>`;
        cat = "Защита головы и глаз";
      } else if (/краг|перчат|рукавиц|диэлектрическ/i.test(t)) {
        icon = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M18 11V6a2 2 0 0 0-4 0v4"/><path d="M14 10V4a2 2 0 0 0-4 0v6"/><path d="M10 10V5a2 2 0 0 0-4 0v9a6 6 0 0 0 12 0v-3a2 2 0 0 0-2-2z"/></svg>`;
        cat = "Защита рук";
      } else if (/костюм|куртк|жилет|фартук|халат|комбинезон|свитер|футболк|брюк|одежд/i.test(t)) {
        icon = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M8 3l4 3 4-3 5 3-2 5-2-1v11H7V10l-2 1-2-5z"/></svg>`;
        cat = "Спецодежда";
      } else if (/сапог|ботин|бот|обув|поднос|туфл|кроссовк|валенк/i.test(t)) {
        icon = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M7 4v10l-3 3v3h16v-3l-5-2V4z"/></svg>`;
        cat = "Спецобувь";
      } else if (/газоанализ|самоспасат|респиратор|беруш|наушник/i.test(t)) {
        icon = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="6" y="3" width="12" height="18" rx="3"/><circle cx="12" cy="10" r="3"/><line x1="9" y1="16" x2="15" y2="16"/></svg>`;
        cat = "Прибор / Дыхание / Слух";
      } else if (/пояс|привяз|страхов/i.test(t)) {
        icon = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M8 12h8"/><path d="M12 8v8"/></svg>`;
        cat = "Страховка от падения";
      } else if (/loto|замок|бирк/i.test(t)) {
        icon = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/><circle cx="12" cy="16" r="1"/></svg>`;
        cat = "Блокировка LOTO";
      } else if (/устно/i.test(t)) {
        icon = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/><line x1="9" y1="9" x2="15" y2="15"/><line x1="15" y1="9" x2="9" y2="15"/></svg>`;
        cat = "Небезопасный способ";
      } else if (/бумажн/i.test(t)) {
        icon = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="9" y1="15" x2="15" y2="15"/></svg>`;
        cat = "Без блокировки";
      } else if (/головк|удлинител/i.test(t)) {
        icon = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z"/></svg>`;
        cat = "Инструмент";
      } else if (/рюкзак|трёх точек/i.test(t)) {
        icon = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 10a4 4 0 0 1 4-4h8a4 4 0 0 1 4 4v10a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V10z"/><path d="M9 6V4a3 3 0 0 1 6 0v2"/><path d="M8 14h8"/></svg>`;
        cat = "Свободные руки";
      } else if (/термос|спрыгнуть/i.test(t)) {
        icon = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><line x1="15" y1="9" x2="9" y2="15"/><line x1="9" y1="9" x2="15" y2="15"/></svg>`;
        cat = "Нарушение трапа";
      }
      return `${icon}<span>${cat}</span>`;
    }

    function renderPpeTrainer() {
      const currentProfession = getCurrentProfession();
      if (!ppeTrainerBox || !currentProfession) return;
      const tasks = currentProfession.ppeTrainer || [];
      if (!tasks.length) {
        ppeTrainerBox.innerHTML = '<p class="muted">Задания тренажёра для этой специальности скоро появятся.</p>';
        return;
      }

      let stepIdx = 0;
      let solvedCount = 0;
      const sceneUrl = `media/scenes/${currentProfession.id}.webp?v=261`;

      function resetTrainerAttempt() {
        const progress = getProgress();
        if (progress && progress.passedTrainers && progress.passedTrainers[currentProfession.id]) {
          progress.passedTrainers[currentProfession.id] = false;
          saveProgress();
          updateSidebarBadges();
          updateHomeDashboard();
        }
        renderPpeTrainer();
      }

      function drawStep() {
        const isFinished = stepIdx >= tasks.length;
        ppeTrainerBox.innerHTML = `
          <div class="ppe-trainer-head">
            <div>
              <strong>Интерактивный тренажёр СИЗ в цеху (${esc(currentProfession.title)})</strong>
              <div class="muted" style="font-size:0.8rem;">Подберите правильный СИЗ для каждой производственной ситуации.</div>
            </div>
            <div style="display:flex; align-items:center; gap:8px;">
              <span id="ppeTrainerScore" class="progress-badge mono">${solvedCount} / ${tasks.length}</span>
              <button type="button" id="ppeTrainerResetBtn" class="btn btn-secondary btn-sm">Заново</button>
              <button type="button" id="ppeTrainerFocusBtn" class="btn btn-secondary btn-sm mobile-focus-enter-btn" title="Открыть на весь экран">&#x26F6;</button>
            </div>
          </div>
          <div class="trainer-scene-stage">
            <img class="trainer-scene-bg" src="${sceneUrl}" alt="" aria-hidden="true">
            <div class="trainer-scene-overlay" id="trainerSceneOverlay"></div>
          </div>
        `;

        const resetBtn = ppeTrainerBox.querySelector("#ppeTrainerResetBtn");
        if (resetBtn) resetBtn.addEventListener("click", resetTrainerAttempt);
        const focusBtn = ppeTrainerBox.querySelector("#ppeTrainerFocusBtn");
        if (focusBtn) {
          focusBtn.addEventListener("click", () => {
            const panel = document.getElementById("secPanelTrainer");
            if (panel && window.OTFocusMode) window.OTFocusMode.enter(panel);
          });
        }

        const overlay = ppeTrainerBox.querySelector("#trainerSceneOverlay");
        const scoreEl = ppeTrainerBox.querySelector("#ppeTrainerScore");
        if (!overlay) return;

        if (isFinished) {
          const allOk = solvedCount === tasks.length;
          const progress = getProgress();
          if (progress) {
            if (!progress.passedTrainers) progress.passedTrainers = {};
            progress.passedTrainers[currentProfession.id] = allOk;
            saveProgress();
            updateSidebarBadges();
            updateHomeDashboard();
          }
          overlay.innerHTML = `
            <div class="trainer-summary-card fade-in">
              <h4>${allOk ? "Тренажёр пройден: все СИЗ подобраны верно" : "Тренажёр завершён"}</h4>
              <p>Ваш результат: <strong>${solvedCount} из ${tasks.length}</strong>. ${
                allOk
                  ? "Статус тренажёра СИЗ зачтён в профиль!"
                  : "Статус не зачтён: для отметки в профиле ответьте правильно на все ситуации."
              }</p>
              <button type="button" class="btn btn-primary-sm" id="trainerRetryAllBtn">Пройти ещё раз</button>
            </div>
          `;
          const retryAllBtn = overlay.querySelector("#trainerRetryAllBtn");
          if (retryAllBtn) retryAllBtn.addEventListener("click", resetTrainerAttempt);
          return;
        }

        const task = tasks[stepIdx];
        const qPill = document.createElement("div");
        qPill.className = "trainer-question-pill fade-in";
        qPill.innerHTML = `
          <span class="trainer-step-tag">Ситуация ${stepIdx + 1} из ${tasks.length}</span>
          <h4>${esc(task.title)}</h4>
        `;

        const grid = document.createElement("div");
        grid.className = "ppe-opt-grid";

        const fb = document.createElement("div");
        fb.className = "ppe-task-feedback";
        fb.hidden = true;

        const nextRow = document.createElement("div");
        nextRow.className = "trainer-next-row";
        nextRow.hidden = true;
        const nextBtn = document.createElement("button");
        nextBtn.type = "button";
        nextBtn.className = "btn btn-primary-sm";
        nextBtn.textContent = stepIdx < tasks.length - 1 ? "Следующая ситуация →" : "Завершить и посмотреть итог ✓";
        nextBtn.addEventListener("click", () => {
          stepIdx++;
          drawStep();
        });
        nextRow.appendChild(nextBtn);

        const indexedOpts = task.options.map((o, i) => ({ ...o, origIdx: i }));
        for (let i = indexedOpts.length - 1; i > 0; i--) {
          const j = Math.floor(Math.random() * (i + 1));
          [indexedOpts[i], indexedOpts[j]] = [indexedOpts[j], indexedOpts[i]];
        }

        indexedOpts.forEach((opt) => {
          const imgPath = opt.img
            ? `${opt.img}?v=261`
            : currentProfession.id === "steelmaker"
              ? `media/ppe_trainer/${currentProfession.id}_${stepIdx + 1}_${opt.origIdx + 1}.webp?v=261`
              : "";
          const optHasPhoto = Boolean(imgPath);
          const svgHtml = getPpeSvgStub(opt.label);
          const card = document.createElement("div");
          card.className = "ppe-opt-card";
          card.innerHTML = `
            <button type="button" class="ppe-opt-select">
              <div class="ppe-opt-photo">
                ${
                  optHasPhoto
                    ? `<img src="${imgPath}" alt="${esc(opt.label)}" loading="lazy" width="220" height="160" onerror="this.style.display='none'; this.nextElementSibling.style.display='flex'; const cardEl=this.closest('.ppe-opt-card'); const zb=cardEl && cardEl.querySelector('.ppe-opt-zoom-btn'); if(zb) zb.style.display='none';">
                       <div class="ppe-svg-stub" style="display:none;">${svgHtml}</div>`
                    : `<div class="ppe-svg-stub">${svgHtml}</div>`
                }
              </div>
              <div class="ppe-opt-label">${esc(opt.label)}</div>
            </button>
            ${
              optHasPhoto
                ? `<button type="button" class="ppe-opt-zoom-btn" title="Увеличить фото СИЗ" aria-label="Увеличить фото">
                     <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/><line x1="11" y1="8" x2="11" y2="14"/><line x1="8" y1="11" x2="14" y2="11"/></svg>
                   </button>`
                : ""
            }
          `;
          const selectBtn = card.querySelector(".ppe-opt-select");
          const zoomBtn = card.querySelector(".ppe-opt-zoom-btn");
          if (zoomBtn) {
            zoomBtn.addEventListener("click", (e) => {
              e.stopPropagation();
              if (!imageZoomDialog || !zoomImage) return;
              zoomImage.src = imgPath;
              zoomImage.alt = opt.label;
              if (zoomCaption) zoomCaption.textContent = opt.label;
              imageZoomDialog.showModal();
            });
          }
          if (selectBtn) {
            selectBtn.addEventListener("click", () => {
              const allCards = grid.querySelectorAll(".ppe-opt-card");
              const allBtns = grid.querySelectorAll(".ppe-opt-select");
              allBtns.forEach((b) => (b.disabled = true));
              if (opt.correct) {
                card.classList.add("correct");
                solvedCount++;
                if (scoreEl) scoreEl.textContent = `${solvedCount} / ${tasks.length}`;
                fb.className = "ppe-task-feedback ok";
                fb.innerHTML = `<strong>&#10003; Правильно:</strong> ${esc(opt.note)}`;
              } else {
                card.classList.add("wrong");
                allCards.forEach((cEl, bIdx) => {
                  if (indexedOpts[bIdx].correct) cEl.classList.add("correct");
                });
                fb.className = "ppe-task-feedback err";
                fb.innerHTML = `<strong>&#10060; Ошибка:</strong> ${esc(opt.note)}`;
              }
              fb.hidden = false;
              nextRow.hidden = false;
              if (window.innerWidth <= 820) {
                requestAnimationFrame(() => {
                  nextRow.scrollIntoView({ behavior: "smooth", block: "nearest" });
                });
              }
            });
          }
          grid.appendChild(card);
        });

        const bottomSlot = document.createElement("div");
        bottomSlot.className = "trainer-bottom-slot";
        bottomSlot.appendChild(fb);
        bottomSlot.appendChild(nextRow);

        overlay.appendChild(qPill);
        overlay.appendChild(grid);
        overlay.appendChild(bottomSlot);
      }

      drawStep();
    }

    return { renderPpeTrainer, getPpeSvgStub };
  };
})();
