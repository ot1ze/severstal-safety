// Модуль: тестирование (Обучение по блокам, Экзамен, Стоп-право) и разбор ошибок
(function () {
  window.OTModules = window.OTModules || {};

  // 7 тематических блоков теста с квотами для формирования сбалансированного билета
  const QUIZ_TOPICS = {
    video:     { label: "Видео-инструктаж и допуск", short: "Видео и допуск", sec: "video",     secLabel: "Открыть «Видео-инструктаж»",       quota: 2 },
    ppe:       { label: "Обязательные СИЗ",          short: "СИЗ",            sec: "ppe",       secLabel: "Открыть «Обязательные СИЗ»",       quota: 2 },
    risks:     { label: "Риски, запреты и БПСЖ",     short: "Риски и БПСЖ",   sec: "risks",     secLabel: "Открыть «Риски, запреты и БПСЖ»",  quota: 4 },
    signs:     { label: "Знаки, сигналы и LOTO",     short: "Знаки и LOTO",   sec: "safety",    secLabel: "Открыть «Знаки и бирки (LOTO)»",   quota: 2 },
    mistakes:  { label: "Типовые нарушения",         short: "Нарушения",      sec: "mistakes",  secLabel: "Открыть «Типовые нарушения»",      quota: 3 },
    emergency: { label: "Аварии и ЧС",               short: "Аварии и ЧС",    sec: "emergency", secLabel: "Открыть «Аварии и ЧС»",            quota: 4 },
    cases:     { label: "Ситуационный кейс",         short: "Кейсы",          sec: "risks",     secLabel: "Повторить требования ИОТ",         quota: 3 }
  };
  const QUIZ_TOPIC_ORDER = Object.keys(QUIZ_TOPICS);

  window.OTModules.initQuiz = function initQuiz({
    data,
    esc,
    getCurrentProfession,
    getProgress,
    saveProgress,
    updateSidebarBadges,
    updateHomeDashboard,
    switchSection,
    openHazardModal
  }) {
    const quizContainer = document.getElementById("quizContainer");
    const resetQuizBtn = document.getElementById("resetQuizBtn");
    const quizPanelTitle = document.getElementById("quizPanelTitle");
    let lastQuizResult = null;

    function getQuestionRefInfo(item) {
      const topicMeta = item && item.topic ? QUIZ_TOPICS[item.topic] : null;
      if (topicMeta) {
        return { sec: topicMeta.sec, label: topicMeta.secLabel };
      }
      return guessQuizSection(item ? item.question : "");
    }

    function guessQuizSection(questionText) {
      const t = (questionText || "").toLowerCase();
      if (/сиз|костюм|каск|очк|краг|перчат|респиратор|щиток|жилет|сапог|боты/i.test(t)) {
        return { sec: "ppe", label: "Открыть раздел «Обязательные СИЗ»" };
      }
      if (/авар|чс|газоанализ|пожар|возгоран|пла|отключен|пострадавш|первая помощь|разнос|утечк/i.test(t)) {
        return { sec: "emergency", label: "Открыть раздел «Аварии и ЧС»" };
      }
      if (/ошиб|наруш|последств/i.test(t)) {
        return { sec: "mistakes", label: "Открыть раздел «Типовые нарушения»" };
      }
      if (/иот|допуск|категор|sap|торо|кбб/i.test(t)) {
        return { sec: "docs", label: "Открыть «Официальные ИОТ»" };
      }
      return { sec: "risks", label: "Открыть раздел «Риски и запреты ИОТ»" };
    }

    function shuffleQuestionOptions(options, correctIndex) {
      const tagged = (options || []).map((text, idx) => ({
        text,
        isCorrect: idx === correctIndex
      }));
      for (let i = tagged.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [tagged[i], tagged[j]] = [tagged[j], tagged[i]];
      }
      return {
        options: tagged.map((x) => x.text),
        correctIndex: tagged.findIndex((x) => x.isCorrect)
      };
    }

    function shuffleArray(list) {
      const arr = [...(list || [])];
      for (let i = arr.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [arr[i], arr[j]] = [arr[j], arr[i]];
      }
      return arr;
    }

    // Формирует сбалансированный билет по 7 тематическим блокам (или перемешивает всё, если topic не задан)
    function buildQuizTicket(questions) {
      const list = Array.isArray(questions) ? questions : [];
      const hasTopics = list.some((q) => q && q.topic && QUIZ_TOPICS[q.topic]);
      if (!hasTopics) return shuffleArray(list);

      const grouped = {};
      const untagged = [];
      QUIZ_TOPIC_ORDER.forEach((key) => {
        grouped[key] = [];
      });

      list.forEach((q) => {
        if (q && q.topic && grouped[q.topic]) {
          grouped[q.topic].push(q);
        } else {
          untagged.push(q);
        }
      });

      const ticket = [];
      QUIZ_TOPIC_ORDER.forEach((key) => {
        const quota = QUIZ_TOPICS[key].quota;
        const picked = shuffleArray(grouped[key]).slice(0, quota);
        ticket.push(...picked);
      });

      if (untagged.length) {
        ticket.push(...shuffleArray(untagged));
      }

      return shuffleArray(ticket);
    }

    function renderQuiz(questions, isRetryWrong = false, forcedMode = null) {
      if (!quizContainer) return;
      quizContainer.innerHTML = "";
      lastQuizResult = null;
      if (!questions || !questions.length) return;

      if (quizPanelTitle && !isRetryWrong) {
        const ticketPreview = buildQuizTicket(questions);
        quizPanelTitle.textContent =
          questions.length > ticketPreview.length
            ? `Проверка знаний (билет ${ticketPreview.length} из ${questions.length} вопросов банка)`
            : `Проверка знаний (${ticketPreview.length} заданий)`;
      }

      if (!forcedMode && !isRetryWrong) {
        const stopCases = (data.safetyStandards && data.safetyStandards.stopRightCases) || [];
        const ticketQuestions = buildQuizTicket(questions);
        const topicCounts = {};
        QUIZ_TOPIC_ORDER.forEach((key) => {
          topicCounts[key] = questions.filter((q) => q && q.topic === key).length;
        });
        const hasTopicChips = QUIZ_TOPIC_ORDER.some((key) => topicCounts[key] > 0);
        let selectedLearnTopic = "all";

        const picker = document.createElement("div");
        picker.className = "quiz-mode-picker";
        picker.innerHTML = `
          <div class="quiz-mode-intro">
            <strong>Выберите режим проверки знаний</strong>
            <span>${
              questions.length > ticketQuestions.length
                ? `Билет из ${ticketQuestions.length} заданий формируется случайно из банка ${questions.length} вопросов ИОТ — порядок вопросов и ответов каждый раз новый.`
                : `${ticketQuestions.length} заданий в билете — порядок вопросов и вариантов ответа каждый раз перемешивается.`
            }</span>
          </div>
          <div class="quiz-mode-grid quiz-mode-grid-3">
            <button type="button" class="quiz-mode-card quiz-mode-learn" data-mode="learn">
              <span class="quiz-mode-badge">Обучение</span>
              <strong>Режим обучения</strong>
              <p>После каждого ответа сразу видно правильный вариант и пояснение из ИОТ.</p>
              <span class="quiz-mode-cta">Начать обучение &rarr;</span>
            </button>
            <button type="button" class="quiz-mode-card quiz-mode-exam" data-mode="exam">
              <span class="quiz-mode-badge quiz-mode-badge-exam">Экзамен</span>
              <strong>Режим экзамена</strong>
              <p>Случайный билет из ${ticketQuestions.length} заданий (банк: ${questions.length} вопросов ИОТ) без подсказок. Баллы и разбор — в конце.</p>
              <span class="quiz-mode-cta">Сдать экзамен &rarr;</span>
            </button>
            ${
              stopCases.length
                ? `<button type="button" class="quiz-mode-card quiz-mode-stop" data-mode="stop">
                    <span class="quiz-mode-badge quiz-mode-badge-stop">Стоп-право · ${stopCases.length}</span>
                    <strong>Стоп-право (${stopCases.length} ${stopCases.length === 1 ? "кейс" : stopCases.length >= 2 && stopCases.length <= 4 ? "кейса" : "кейсов"})</strong>
                    <p>Право на отказ от опасной работы: разбор ${stopCases.length} реальных ситуаций ПАО «Северсталь».</p>
                    <span class="quiz-mode-cta">Разобрать кейсы &rarr;</span>
                  </button>`
                : ""
            }
          </div>
          ${
            hasTopicChips
              ? `<div class="quiz-topic-picker">
                  <div class="quiz-topic-picker-label">Для «Режима обучения» можно выбрать конкретный блок:</div>
                  <div class="quiz-topic-chips" role="group" aria-label="Тематические блоки для обучения">
                    <button type="button" class="quiz-topic-chip active" data-topic="all">Все вопросы банка (${questions.length})</button>
                    ${QUIZ_TOPIC_ORDER.filter((key) => topicCounts[key] > 0)
                      .map(
                        (key) =>
                          `<button type="button" class="quiz-topic-chip" data-topic="${key}">${esc(QUIZ_TOPICS[key].short)} (${topicCounts[key]})</button>`
                      )
                      .join("")}
                  </div>
                </div>`
              : ""
          }
        `;

        picker.querySelectorAll(".quiz-topic-chip").forEach((chip) => {
          chip.addEventListener("click", () => {
            selectedLearnTopic = chip.dataset.topic || "all";
            picker.querySelectorAll(".quiz-topic-chip").forEach((c) => c.classList.toggle("active", c === chip));
          });
        });

        picker.querySelectorAll(".quiz-mode-card").forEach((btn) => {
          btn.addEventListener("click", () => {
            if (btn.dataset.mode === "stop") {
              const stopQ = stopCases.map((sc) => ({
                question: `${sc.profTag ? `[${sc.profTag}] ` : ""}${sc.question}`,
                options: sc.options,
                correctIndex: sc.correctIndex,
                explanation: sc.explanation,
                isCase: true,
                isStopRight: true
              }));
              startQuizSession(stopQ, "stop", false);
            } else if (btn.dataset.mode === "learn" && selectedLearnTopic !== "all") {
              const topicPool = questions.filter((q) => q && q.topic === selectedLearnTopic);
              startQuizSession(topicPool.length ? topicPool : ticketQuestions, "learn", false, selectedLearnTopic);
            } else if (btn.dataset.mode === "learn") {
              startQuizSession(shuffleArray(questions), "learn", false);
            } else {
              startQuizSession(buildQuizTicket(questions), btn.dataset.mode, false);
            }
          });
        });
        quizContainer.appendChild(picker);
        return;
      }

      startQuizSession(isRetryWrong ? questions : buildQuizTicket(questions), forcedMode || "learn", isRetryWrong);
    }

    function startQuizSession(rawQuestions, mode = "learn", isRetryWrong = false, practiceTopic = null) {
      if (!quizContainer) return;
      quizContainer.innerHTML = "";
      const isStopMode = mode === "stop";
      if (!isStopMode) lastQuizResult = null;
      const isExam = mode === "exam";
      const isDocChanges = practiceTopic === "doc_changes";
      const topicMetaMode = practiceTopic && QUIZ_TOPICS[practiceTopic] ? QUIZ_TOPICS[practiceTopic] : null;
      const modeTitle = isStopMode
        ? "Практикум: Стоп-право"
        : isExam
          ? "Режим экзамена"
          : isDocChanges
            ? "Внеплановый: Изменения ИОТ"
            : topicMetaMode
              ? `Обучение: ${topicMetaMode.short}`
              : "Режим обучения";

      const prepared = shuffleArray(rawQuestions).map((q) => {
        const shuffled = shuffleQuestionOptions(q.options, q.correctIndex);
        return {
          raw: q,
          topic: q.topic || null,
          question: q.question,
          isCase: Boolean(q.isCase),
          explanation: q.explanation,
          iotRef: q.iotRef,
          options: shuffled.options,
          correctIndex: shuffled.correctIndex
        };
      });

      let currentIdx = 0;
      const userAnswers = [];

      // На телефоне при старте теста автоматически включаем полноэкранный режим фокусировки
      if (window.OTFocusMode && window.OTFocusMode.isMobile()) {
        const quizPanel = document.getElementById("secPanelQuiz");
        if (quizPanel) window.OTFocusMode.enter(quizPanel);
      }

      function renderStep() {
        const item = prepared[currentIdx];
        const total = prepared.length;
        const pct = Math.round((currentIdx / total) * 100);
        const topicMeta = item.topic ? QUIZ_TOPICS[item.topic] : null;
        let topicBadgeHtml = "";
        if (topicMeta) {
          const badgeText = item.topic === "cases" ? topicMeta.label : `Блок: ${topicMeta.label}`;
          topicBadgeHtml = `<div class="quiz-topic-badge topic-${esc(item.topic)}">${esc(badgeText)}</div>`;
        } else if (item.isCase) {
          topicBadgeHtml = `<div class="quiz-case-badge" style="margin-top: 10px;">Ситуационный кейс</div>`;
        }

        quizContainer.innerHTML = `
          <div class="quiz-step-card">
            <div class="quiz-step-top">
              <span class="quiz-step-counter mono">Вопрос ${currentIdx + 1} из ${total}</span>
              <span class="quiz-step-mode-pill ${isExam ? "is-exam" : "is-learn"}">${esc(modeTitle)}</span>
            </div>
            <div class="quiz-progress-track" aria-hidden="true">
              <div class="quiz-progress-fill" style="width: ${pct}%;"></div>
            </div>
            ${topicBadgeHtml}
            <h4 class="quiz-step-question">${currentIdx + 1}. ${esc(item.question)}</h4>
            <div class="quiz-step-options" role="radiogroup" aria-label="Варианты ответа"></div>
            <div class="quiz-case-explain" hidden></div>
            <div class="quiz-step-actions">
              <button type="button" class="btn btn-primary-sm quiz-next-btn" disabled>
                ${currentIdx + 1 === total ? (isExam ? "Завершить экзамен" : "Показать результат") : (isExam ? "Ответить и далее \u2192" : "Следующий вопрос \u2192")}
              </button>
            </div>
          </div>
        `;

        const optWrap = quizContainer.querySelector(".quiz-step-options");
        const explainBox = quizContainer.querySelector(".quiz-case-explain");
        const nextBtn = quizContainer.querySelector(".quiz-next-btn");
        let selectedIdx = null;
        let locked = false;

        item.options.forEach((optText, idx) => {
          const btn = document.createElement("button");
          btn.type = "button";
          btn.className = "quiz-option";
          btn.textContent = optText;
          btn.addEventListener("click", () => {
            if (locked) return;
            const allBtns = optWrap.querySelectorAll(".quiz-option");

            if (isExam) {
              selectedIdx = idx;
              allBtns.forEach((b, bIdx) => b.classList.toggle("selected", bIdx === idx));
              nextBtn.disabled = false;
              return;
            }

            locked = true;
            selectedIdx = idx;
            allBtns.forEach((b) => (b.disabled = true));
            const isCorrect = idx === item.correctIndex;
            if (isCorrect) {
              btn.classList.add("correct");
            } else {
              btn.classList.add("wrong");
              allBtns[item.correctIndex].classList.add("correct");
            }

            if (item.raw && item.raw.isStopRight) {
              explainBox.innerHTML = `
                <div><strong>${isCorrect ? "Верно!" : "Ошибка."} Разбор по «Стоп-праву»:</strong> ${esc(item.explanation || "")}</div>
                <button type="button" class="quiz-ref-btn stop-report-hazard-btn">Сообщить об опасности &rarr;</button>
              `;
              const repBtn = explainBox.querySelector(".stop-report-hazard-btn");
              if (repBtn) repBtn.addEventListener("click", openHazardModal);
            } else {
              const refInfo = getQuestionRefInfo(item);
              explainBox.innerHTML = `
                <div><strong>${isCorrect ? "Верно!" : "Ошибка."}</strong> ${
                  item.explanation
                    ? esc(item.explanation)
                    : `Правильный ответ: ${esc(item.options[item.correctIndex])}`
                }</div>
                ${item.iotRef ? `<div class="quiz-case-ref">Источник: ${esc(item.iotRef)}</div>` : ""}
                ${!isCorrect ? `<button type="button" class="quiz-ref-btn" data-sec="${refInfo.sec}">&rarr; ${esc(refInfo.label)}</button>` : ""}
              `;
              const refBtn = explainBox.querySelector(".quiz-ref-btn");
              if (refBtn) {
                refBtn.addEventListener("click", () => switchSection(refBtn.dataset.sec, true));
              }
            }
            explainBox.hidden = false;
            nextBtn.disabled = false;
          });
          optWrap.appendChild(btn);
        });

        nextBtn.addEventListener("click", () => {
          if (selectedIdx === null) return;
          userAnswers.push({
            item,
            chosenIdx: selectedIdx,
            isCorrect: selectedIdx === item.correctIndex
          });
          currentIdx++;
          if (currentIdx < total) {
            renderStep();
          } else {
            renderQuizSummary();
          }
        });
      }

      function renderQuizSummary() {
        // По завершении теста выходим из полноэкранного режима, чтобы свободно смотреть разбор и ссылки на разделы
        if (window.OTFocusMode) window.OTFocusMode.exit();
        const currentProfession = getCurrentProfession();
        const total = prepared.length;
        const score = userAnswers.filter((a) => a.isCorrect).length;
        const pct = Math.round((score / total) * 100);
        const wrongItems = userAnswers.filter((a) => !a.isCorrect);
        const wrongRawQuestions = wrongItems.map((a) => a.item.raw);
        const passThreshold = isRetryWrong ? total : Math.ceil(total * 0.8);
        const passed = score >= passThreshold;

        if (!isStopMode) {
          lastQuizResult = {
            mode,
            modeTitle,
            score,
            total,
            pct,
            passed,
            isRetryWrong
          };
        }

        const modeLabel = isStopMode
          ? "Практикум «Стоп-право»: "
          : isRetryWrong
            ? "Работа над ошибками: "
            : isExam
              ? "Итог экзамена: "
              : "Итог обучения: ";
        const examCredited = passed && !isStopMode && isExam;
        const resultBadgeText = isStopMode
          ? (passed ? "Зачтено \u2713" : "Не зачтено")
          : isExam
            ? (passed ? "Экзамен сдан \u2713" : "Не сдан")
            : (passed ? "Обучение пройдено" : "Нужно повторить");
        const resultHint = passed
          ? isStopMode
            ? "Кейсы «Стоп-права» разобраны верно."
            : isExam
              ? isRetryWrong
                ? "Все ошибки исправлены — экзамен зачтён на 30 дней!"
                : "Экзамен сдан и зачтён в профиль на 30 дней."
              : "Тренировка завершена. Внимание: в статус и допуск засчитывается только «Режим экзамена»!"
          : isRetryWrong
            ? "Для зачёта исправьте все оставшиеся ошибки или пройдите тест заново."
            : `Для зачёта нужно минимум ${passThreshold} правильных ответа.`;

        const topicBreakdown = QUIZ_TOPIC_ORDER.map((key) => {
          const items = userAnswers.filter((a) => a.item && a.item.topic === key);
          if (!items.length) return null;
          const okCount = items.filter((a) => a.isCorrect).length;
          return {
            key,
            key,
            label: QUIZ_TOPICS[key].short,
            ok: okCount,
            total: items.length,
            isPerfect: okCount === items.length
          };
        }).filter(Boolean);

        const topicBreakdownHtml = topicBreakdown.length
          ? `<div class="quiz-topic-summary">
              ${topicBreakdown
                .map(
                  (tb) =>
                    `<span class="quiz-topic-stat ${tb.isPerfect ? "is-ok" : "is-warn"}">${esc(tb.label)}: ${tb.ok}/${tb.total} ${tb.isPerfect ? "\u2713" : "— повторить"}</span>`
                )
                .join("")}
            </div>`
          : "";

        quizContainer.innerHTML = `
          <div class="quiz-summary-wrap">
            <div class="quiz-score ${passed ? "is-passed" : "is-failed"}">
              <div class="quiz-score-top">
                <span class="quiz-step-mode-pill ${isExam ? "is-exam" : "is-learn"}">${esc(modeTitle)}</span>
                <span class="quiz-score-badge">${resultBadgeText}</span>
              </div>
              <div class="quiz-score-main">${modeLabel}<strong>${score} из ${total}</strong> (${pct}%).</div>
              <div class="quiz-score-hint">${resultHint}</div>
              ${topicBreakdownHtml}
              <div class="quiz-score-actions">
                ${
                  wrongItems.length > 0
                    ? `<button type="button" class="btn btn-primary-sm quiz-retry-wrong-btn">Пересдать только ошибки (${wrongItems.length})</button>`
                    : ""
                }
                <button type="button" class="btn btn-secondary btn-sm quiz-full-reset-btn">Выбрать режим и пройти заново</button>
              </div>
            </div>
            ${
              wrongItems.length > 0
                ? `<div class="quiz-errors-review">
                    <h4>Разбор ошибок (${wrongItems.length}):</h4>
                    <div class="quiz-errors-list"></div>
                  </div>`
                : `<div class="quiz-perfect-note">Ни одной ошибки — отличный результат! Можно сформировать демо-протокол ниже.</div>`
            }
          </div>
        `;

        const errList = quizContainer.querySelector(".quiz-errors-list");
        if (errList) {
          wrongItems.forEach(({ item, chosenIdx }, idx) => {
            const refInfo = getQuestionRefInfo(item);
            const card = document.createElement("div");
            card.className = "quiz-error-card";
            card.innerHTML = `
              <div class="quiz-error-q">${idx + 1}. ${esc(item.question)}</div>
              <div class="quiz-error-ans is-wrong">Ваш ответ: <span>${esc(item.options[chosenIdx])}</span></div>
              <div class="quiz-error-ans is-correct">Правильный ответ: <span>${esc(item.options[item.correctIndex])}</span></div>
              ${item.explanation ? `<div class="quiz-error-explain">${esc(item.explanation)}</div>` : ""}
              ${item.iotRef ? `<div class="quiz-case-ref">Источник: ${esc(item.iotRef)}</div>` : ""}
              <button type="button" class="quiz-ref-btn" data-sec="${refInfo.sec}">&rarr; ${esc(refInfo.label)}</button>
            `;
            const refBtn = card.querySelector(".quiz-ref-btn");
            if (refBtn) {
              refBtn.addEventListener("click", () => switchSection(refBtn.dataset.sec, true));
            }
            errList.appendChild(card);
          });
        }

        const retryBtn = quizContainer.querySelector(".quiz-retry-wrong-btn");
        if (retryBtn) {
          retryBtn.addEventListener("click", () => renderQuiz(wrongRawQuestions, true, mode));
        }
        const fullBtn = quizContainer.querySelector(".quiz-full-reset-btn");
        if (fullBtn && currentProfession) {
          fullBtn.addEventListener("click", () => renderQuiz(currentProfession.quiz, false, null));
        }

        // Сохраняем агрегированную статистику ошибок по темам (для аналитики «Слабые места бригады» в D1)
        if (!isStopMode && currentProfession && topicBreakdown.length) {
          const progress = getProgress();
          if (progress) {
            if (!progress.topicStats || typeof progress.topicStats !== "object") progress.topicStats = {};
            if (!progress.topicStats[currentProfession.id] || typeof progress.topicStats[currentProfession.id] !== "object") {
              progress.topicStats[currentProfession.id] = {};
            }
            const profStats = progress.topicStats[currentProfession.id];
            topicBreakdown.forEach((tb) => {
              const prev = profStats[tb.key] || { total: 0, wrong: 0 };
              profStats[tb.key] = {
                total: (Number(prev.total) || 0) + tb.total,
                wrong: (Number(prev.wrong) || 0) + (tb.total - tb.ok)
              };
            });
            saveProgress();
          }
        }

        if (examCredited && currentProfession) {
          const progress = getProgress();
          if (progress) {
            if (!progress.passedQuizzes) progress.passedQuizzes = {};
            if (!progress.examDates) progress.examDates = {};
            progress.passedQuizzes[currentProfession.id] = true;
            progress.examDates[currentProfession.id] = Date.now();
            saveProgress();
            updateSidebarBadges();
            updateHomeDashboard();
          }
        }

        if (mode === "stop" && passed) {
          const progress = getProgress();
          if (progress && !progress.passedStopRight) {
            progress.passedStopRight = true;
            saveProgress();
            updateHomeDashboard();
          }
        }
      }

      renderStep();
    }

    if (resetQuizBtn) {
      resetQuizBtn.addEventListener("click", () => {
        const currentProfession = getCurrentProfession();
        if (currentProfession) renderQuiz(currentProfession.quiz, false, null);
      });
    }

    return {
      renderQuiz,
      startQuizSession,
      buildQuizTicket,
      shuffleQuestionOptions,
      getLastQuizResult: () => lastQuizResult
    };
  };
})();
