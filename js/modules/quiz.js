// Модуль: тестирование (Обучение, Экзамен 18 заданий, Стоп-право) и разбор ошибок
(function () {
  window.OTModules = window.OTModules || {};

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
    let lastQuizResult = null;

    function guessQuizSection(questionText) {
      const t = (questionText || "").toLowerCase();
      if (/сиз|костюм|каск|очк|краг|перчат|респиратор|щиток|жилет|сапог|боты/i.test(t)) {
        return { sec: "ppe", label: "Открыть раздел «Обязательные СИЗ»" };
      }
      if (/авар|чс|газоанализ|пожар|возгоран|пла|отключен|пострадавш|первая помощь|разнос|утечк/i.test(t)) {
        return { sec: "emergency", label: "Открыть раздел «Аварии и ЧС»" };
      }
      if (/ошиб|последств/i.test(t)) {
        return { sec: "mistakes", label: "Открыть раздел «Популярные ошибки»" };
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

    function renderQuiz(questions, isRetryWrong = false, forcedMode = null) {
      if (!quizContainer) return;
      quizContainer.innerHTML = "";
      lastQuizResult = null;
      if (!questions || !questions.length) return;

      if (!forcedMode && !isRetryWrong) {
        const stopCases = (data.safetyStandards && data.safetyStandards.stopRightCases) || [];
        const picker = document.createElement("div");
        picker.className = "quiz-mode-picker";
        picker.innerHTML = `
          <div class="quiz-mode-intro">
            <strong>Выберите режим проверки знаний</strong>
            <span>${questions.length} заданий — порядок вопросов и вариантов ответа каждый раз перемешивается.</span>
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
              <p>Без подсказок во время прохождения. Баллы и разбор ошибок — в самом конце.</p>
              <span class="quiz-mode-cta">Сдать экзамен &rarr;</span>
            </button>
            ${
              stopCases.length
                ? `<button type="button" class="quiz-mode-card quiz-mode-stop" data-mode="stop">
                    <span class="quiz-mode-badge quiz-mode-badge-stop">Стоп-право · ${stopCases.length}</span>
                    <strong>Стоп-право (${stopCases.length} кейса)</strong>
                    <p>Право на отказ от опасной работы: разбор 4 реальных ситуаций ПАО «Северсталь».</p>
                    <span class="quiz-mode-cta">Разобрать кейсы &rarr;</span>
                  </button>`
                : ""
            }
          </div>
        `;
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
            } else {
              startQuizSession(questions, btn.dataset.mode, false);
            }
          });
        });
        quizContainer.appendChild(picker);
        return;
      }

      startQuizSession(questions, forcedMode || "learn", isRetryWrong);
    }

    function startQuizSession(rawQuestions, mode = "learn", isRetryWrong = false) {
      if (!quizContainer) return;
      quizContainer.innerHTML = "";
      const isStopMode = mode === "stop";
      if (!isStopMode) lastQuizResult = null;
      const isExam = mode === "exam";
      const modeTitle = isStopMode ? "Блиц: Стоп-право" : isExam ? "Режим экзамена" : "Режим обучения";

      const prepared = shuffleArray(rawQuestions).map((q) => {
        const shuffled = shuffleQuestionOptions(q.options, q.correctIndex);
        return {
          raw: q,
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

      function renderStep() {
        const item = prepared[currentIdx];
        const total = prepared.length;
        const pct = Math.round((currentIdx / total) * 100);

        quizContainer.innerHTML = `
          <div class="quiz-step-card">
            <div class="quiz-step-top">
              <span class="quiz-step-counter mono">Вопрос ${currentIdx + 1} из ${total}</span>
              <span class="quiz-step-mode-pill ${isExam ? "is-exam" : "is-learn"}">${modeTitle}</span>
            </div>
            <div class="quiz-progress-track" aria-hidden="true">
              <div class="quiz-progress-fill" style="width: ${pct}%;"></div>
            </div>
            ${item.isCase ? '<div class="quiz-case-badge" style="margin-top: 10px;">Ситуационный кейс</div>' : ""}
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
              const refInfo = guessQuizSection(item.question);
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
          ? "Блиц «Стоп-право»: "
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
                : "Отлично! Экзамен сдан и зачтён в профиль на 30 дней."
              : "Тренировка завершена. Внимание: в статус и допуск засчитывается только «Режим экзамена»!"
          : isRetryWrong
            ? "Для зачёта исправьте все оставшиеся ошибки или пройдите тест заново."
            : `Для зачёта нужно минимум ${passThreshold} правильных ответа.`;

        quizContainer.innerHTML = `
          <div class="quiz-summary-wrap">
            <div class="quiz-score ${passed ? "is-passed" : "is-failed"}">
              <div class="quiz-score-top">
                <span class="quiz-step-mode-pill ${isExam ? "is-exam" : "is-learn"}">${modeTitle}</span>
                <span class="quiz-score-badge">${resultBadgeText}</span>
              </div>
              <div class="quiz-score-main">${modeLabel}<strong>${score} из ${total}</strong> (${pct}%).</div>
              <div class="quiz-score-hint">${resultHint}</div>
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
            const refInfo = guessQuizSection(item.question);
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
      shuffleQuestionOptions,
      getLastQuizResult: () => lastQuizResult
    };
  };
})();
