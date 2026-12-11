// Модуль: интерактивный «Тренажёр знаков, сигналов и LOTO» (6 раундов + пазл 5 шагов LOTO)
(function () {
  window.OTModules = window.OTModules || {};

  // Перемешивание Фишера–Йетса (возвращает новую копию массива)
  function shuffleArr(arr) {
    const copy = arr.slice();
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
  }

  // Ситуации для раунда по цветовой маркировке трубопроводов (ГОСТ)
  const PIPE_SCENARIOS = [
    {
      match: "Пар",
      prompt: "На участке замечен свищ и парение из трубопровода высокого давления. Каким цветом по ГОСТ промаркирован паропровод?"
    },
    {
      match: "Горючие газы",
      prompt: "В зоне доменного и природного газа обязателен газоанализатор CO. Каким цветом маркируют трубопроводы горючих газов?"
    },
    {
      match: "Кислород",
      prompt: "Рядом с арматурой кислородопровода запрещены масло и замасленная ветошь (риск взрыва). Какой цвет у кислородопроводов?"
    },
    {
      match: "Вода",
      prompt: "При падении давления в системе охлаждения печи и фурм нужен немедленный доклад мастеру. Каким цветом отмечены трубы технической воды?"
    }
  ];

  // Ситуации для раунда по цеховым звуковым и световым сигналам
  const SIGNAL_SCENARIOS = [
    {
      match: "крана",
      prompt: "Над участком раздался предупредительный звонок мостового крана. Какие ваши действия?"
    },
    {
      match: "газоанализатора",
      prompt: "Внезапно сработала звуковая и световая сигнализация вашего переносного газоанализатора CO. Что делать?"
    },
    {
      match: "БелАЗа",
      prompt: "Вы слышите звуковой сигнал приближающегося БелАЗа, сталевоза или тепловоза. Как нужно поступить?"
    },
    {
      match: "сирена",
      prompt: "В цеху включилась непрерывная сирена эвакуации по плану ликвидации аварий (ПЛА). Ваши действия?"
    }
  ];

  // Подсказки для пазла 5 шагов LOTO при ошибочном выборе порядка
  const LOTO_HINTS = [
    "Шаг 1: сначала всегда согласуйте остановку оборудования с мастером и оформите наряд-допуск!",
    "Шаг 2: сначала нужно полностью отключить источники энергии (электричество, газ, пар, воду), а уже потом вешать замок!",
    "Шаг 3: после отключения энергии установите свой личный замок и бирку (ключ только у вас)!",
    "Шаг 4: перед проверкой «ноля» нужно сбросить остаточную энергию (давление, заряд, выбег механизмов)!",
    "Шаг 5: финальный шаг — обязательно проверьте отсутствие энергии («ноль») перед касанием руками!"
  ];

  window.OTModules.initSignsTrainer = function initSignsTrainer({
    data,
    esc,
    getProgress,
    saveProgress,
    onProgressUpdated
  }) {
    const rootEl = document.getElementById("signsTrainerBox");
    const sidebarBadgeEl = document.getElementById("sidebarSignsTrainerBadge");

    let rounds = [];
    let currentIdx = 0;
    let score = 0;
    let answered = false;

    // Состояние пазла LOTO (Раунд 6)
    let lotoStepsOrdered = [];
    let lotoPool = [];
    let lotoPicked = [];
    let lotoMistakes = 0;

    function updateTabBadge() {
      if (!sidebarBadgeEl) return;
      const prog = typeof getProgress === "function" ? getProgress() : null;
      const passed = Boolean(prog && prog.passedSignsTrainer);
      sidebarBadgeEl.textContent = passed ? "✓ 6/6" : "0/6";
      sidebarBadgeEl.classList.toggle("side-badge-ok", passed);
      sidebarBadgeEl.classList.toggle("side-badge-warn", !passed);
    }

    // Формирует новую случайную партию из 6 раундов: 3 знака ГОСТ + 1 труба + 1 сигнал + пазл 5 шагов LOTO
    function buildSessionRounds() {
      const st = data && data.safetyStandards;
      if (!st) return [];

      const session = [];

      // Раунды 1–3: 3 случайных знака ГОСТ из 15
      const signsPool = shuffleArr(st.signs || []);
      const pickedSigns = signsPool.slice(0, 3);
      pickedSigns.forEach((correctSign) => {
        const distractors = shuffleArr(
          (st.signs || []).filter((s) => s.title !== correctSign.title)
        ).slice(0, 2);
        const options = shuffleArr([correctSign, ...distractors]).map((s) => ({
          label: s.title,
          badge: s.code,
          kind: s.kind,
          correct: s.title === correctSign.title
        }));
        session.push({
          type: "sign",
          badge: "Раунд: Знак ГОСТ",
          question: "Что означает этот знак безопасности?",
          img: correctSign.img ? `${correctSign.img}?v=216` : "",
          explanation: correctSign.text || "",
          options
        });
      });

      // Раунд 4: случайная ситуация по цвету трубопровода
      const pipes = st.pipes || [];
      if (pipes.length >= 3) {
        const sc = shuffleArr(PIPE_SCENARIOS)[0];
        const correctPipe = pipes.find((p) => p.name.includes(sc.match)) || pipes[0];
        const distractors = shuffleArr(pipes.filter((p) => p.name !== correctPipe.name)).slice(0, 2);
        const options = shuffleArr([correctPipe, ...distractors]).map((p) => ({
          label: p.name,
          sub: p.meaning,
          pipeColor: p.color,
          correct: p.name === correctPipe.name
        }));
        session.push({
          type: "pipe",
          badge: "Раунд: Трубопроводы ГОСТ",
          question: sc.prompt,
          explanation: `${correctPipe.name}: ${correctPipe.rule}`,
          options
        });
      }

      // Раунд 5: случайная ситуация по цеховым сигналам
      const signals = st.signals || [];
      if (signals.length >= 3) {
        const sc = shuffleArr(SIGNAL_SCENARIOS)[0];
        const correctSig = signals.find((s) => s.title.toLowerCase().includes(sc.match.toLowerCase())) || signals[0];
        const distractors = shuffleArr(signals.filter((s) => s.title !== correctSig.title)).slice(0, 2);
        const options = shuffleArr([correctSig, ...distractors]).map((s) => ({
          label: s.action,
          badge: s.badge,
          correct: s.title === correctSig.title
        }));
        session.push({
          type: "signal",
          badge: "Раунд: Сигналы в цеху",
          question: sc.prompt,
          explanation: `${correctSig.title}: ${correctSig.action}`,
          options
        });
      }

      // Раунд 6: интерактивный пазл 5 шагов LOTO
      if (Array.isArray(st.lotoSteps) && st.lotoSteps.length >= 5) {
        session.push({
          type: "loto",
          badge: "Финальный пазл: 5 шагов LOTO",
          question: "Соберите 5 обязательных шагов бирочной системы (LOTO) в правильной последовательности от 1 до 5:",
          steps: st.lotoSteps.slice(0, 5)
        });
      }

      return session;
    }

    function startNewGame() {
      rounds = buildSessionRounds();
      currentIdx = 0;
      score = 0;
      answered = false;
      renderCurrentRound();
    }

    function renderCurrentRound() {
      if (!rootEl) return;
      updateTabBadge();

      if (!rounds.length) {
        rootEl.innerHTML = '<p class="muted">Данные для тренажёра загружаются...</p>';
        return;
      }

      if (currentIdx >= rounds.length) {
        renderFinalScreen();
        return;
      }

      const round = rounds[currentIdx];
      const total = rounds.length;
      const pct = Math.round((currentIdx / total) * 100);
      answered = false;

      if (round.type === "loto") {
        renderLotoPuzzleRound(round, total, pct);
        return;
      }

      rootEl.innerHTML = `
        <div class="st-card">
          <div class="st-head">
            <div class="st-head-meta">
              <span class="st-round-pill">Раунд ${currentIdx + 1} из ${total}</span>
              <span class="st-type-tag">${esc(round.badge)}</span>
            </div>
            <div class="st-score-pill">Счёт: <strong>${score}</strong> / ${total}</div>
          </div>
          <div class="st-progress-track" aria-hidden="true">
            <div class="st-progress-fill" style="width:${pct}%"></div>
          </div>

          <h4 class="st-question">${esc(round.question)}</h4>

          ${
            round.type === "sign" && round.img
              ? `<div class="st-sign-stage">
                   <div class="st-sign-crop" id="stSignCrop">
                     <img src="${esc(round.img)}" alt="Пиктограмма знака безопасности ГОСТ — угадайте значение" class="st-sign-img" width="240" height="320">
                   </div>
                   <div class="st-sign-crop-hint" id="stSignCropHint">Текст и рамка скрыты — определите знак по пиктограмме</div>
                 </div>`
              : ""
          }

          <div class="st-options" id="stOptionsWrap">
            ${round.options
              .map(
                (opt, i) => `
              <button type="button" class="st-opt-btn" data-opt-idx="${i}">
                <span class="st-opt-content">
                  <strong>${esc(opt.label)}</strong>
                  ${opt.sub ? `<span class="st-opt-sub">${esc(opt.sub)}</span>` : ""}
                </span>
              </button>
            `
              )
              .join("")}
          </div>

          <div id="stFeedback" class="st-feedback" hidden></div>

          <div class="st-footer-actions" id="stNextWrap" hidden>
            <button type="button" id="stNextBtn" class="btn btn-primary-sm">
              ${currentIdx + 1 < total ? "Следующий раунд &rarr;" : "Показать результат &rarr;"}
            </button>
          </div>
        </div>
      `;

      const optBtns = Array.from(rootEl.querySelectorAll(".st-opt-btn"));
      const fbEl = rootEl.querySelector("#stFeedback");
      const nextWrap = rootEl.querySelector("#stNextWrap");
      const nextBtn = rootEl.querySelector("#stNextBtn");

      optBtns.forEach((btn) => {
        btn.addEventListener("click", () => {
          if (answered) return;
          answered = true;
          const idx = Number(btn.dataset.optIdx);
          const chosen = round.options[idx];
          const isRight = Boolean(chosen && chosen.correct);
          if (isRight) score += 1;

          optBtns.forEach((b, i) => {
            b.disabled = true;
            if (round.options[i].correct) b.classList.add("is-correct");
            else if (i === idx && !isRight) b.classList.add("is-wrong");
          });

          // После ответа плавно открываем полный знак ГОСТ с текстом для визуального закрепления
          const cropEl = rootEl.querySelector("#stSignCrop");
          if (cropEl) cropEl.classList.add("is-revealed");
          const cropHintEl = rootEl.querySelector("#stSignCropHint");
          if (cropHintEl) cropHintEl.hidden = true;

          if (fbEl) {
            fbEl.className = `st-feedback ${isRight ? "is-ok" : "is-err"}`;
            fbEl.innerHTML = `
              <strong>${isRight ? "Верно!" : "Неверно — запомните правило:"}</strong>
              <p>${esc(round.explanation)}</p>
            `;
            fbEl.hidden = false;
          }
          const scoreEl = rootEl.querySelector(".st-score-pill strong");
          if (scoreEl) scoreEl.textContent = String(score);
          if (nextWrap) nextWrap.hidden = false;
        });
      });

      if (nextBtn) {
        nextBtn.addEventListener("click", () => {
          currentIdx += 1;
          renderCurrentRound();
        });
      }
    }

    function renderLotoPuzzleRound(round, total, pct) {
      lotoStepsOrdered = round.steps.slice();
      lotoPicked = [];
      lotoMistakes = 0;

      // Перемешиваем так, чтобы не совпало с исходным порядком 1-2-3-4-5
      let shuffled = shuffleArr(lotoStepsOrdered);
      if (shuffled.every((s, idx) => s.num === lotoStepsOrdered[idx].num)) {
        shuffled.reverse();
      }
      lotoPool = shuffled;

      function drawPuzzle() {
        const isDone = lotoPicked.length === lotoStepsOrdered.length;
        const passedRound = isDone && lotoMistakes <= 1;

        rootEl.innerHTML = `
          <div class="st-card">
            <div class="st-head">
              <div class="st-head-meta">
                <span class="st-round-pill">Раунд ${currentIdx + 1} из ${total}</span>
                <span class="st-type-tag">${esc(round.badge)}</span>
              </div>
              <div class="st-score-pill">Ошибок в пазле: <strong>${lotoMistakes}</strong></div>
            </div>
            <div class="st-progress-track" aria-hidden="true">
              <div class="st-progress-fill" style="width:${pct}%"></div>
            </div>

            <h4 class="st-question">${esc(round.question)}</h4>
            <p class="muted st-loto-sub">Нажимайте карточки по порядку — от Шага 1 до Шага 5 (допускается не более 1 подсказки).</p>

            <div class="st-loto-chain" aria-live="polite">
              <div class="st-loto-chain-head">Собранная цепочка (${lotoPicked.length} / ${lotoStepsOrdered.length}):</div>
              ${
                lotoPicked.length
                  ? lotoPicked
                      .map(
                        (st, idx) => `
                    <div class="st-loto-done-item">
                      <span class="st-loto-num">${idx + 1}</span>
                      <div>
                        <strong>${esc(st.title)}</strong>
                        <div class="st-opt-sub">${esc(st.desc)}</div>
                      </div>
                    </div>
                  `
                      )
                      .join("")
                  : '<div class="st-loto-empty">Нажмите на первый шаг в списке ниже &darr;</div>'
              }
            </div>

            <div id="stLotoHint" class="st-feedback is-err" hidden></div>

            ${
              !isDone
                ? `<div class="st-loto-pool">
                     ${lotoPool
                       .map((st) => {
                         const alreadyPicked = lotoPicked.some((p) => p.num === st.num);
                         if (alreadyPicked) return "";
                         return `
                           <button type="button" class="st-loto-card" data-step-num="${esc(st.num)}">
                             <strong>${esc(st.title)}</strong>
                             <span class="st-opt-sub">${esc(st.desc)}</span>
                           </button>
                         `;
                       })
                       .join("")}
                   </div>`
                : `<div class="st-feedback ${passedRound ? "is-ok" : "is-err"}">
                     <strong>${
                       passedRound
                         ? "Отлично! Цепочка LOTO собрана верно!"
                         : `Цепочка собрана, но было ${lotoMistakes} ошибок (для зачёта раунда нужно ≤ 1).`
                     }</strong>
                     <p>Запомните порядок: Остановка &rarr; Отключение энергии &rarr; Личный замок и бирка &rarr; Сброс остаточной энергии &rarr; Проверка «ноля».</p>
                   </div>
                   <div class="st-footer-actions">
                     <button type="button" id="stFinishBtn" class="btn btn-primary-sm">Показать итог &rarr;</button>
                   </div>`
            }
          </div>
        `;

        if (!isDone) {
          const hintEl = rootEl.querySelector("#stLotoHint");
          rootEl.querySelectorAll(".st-loto-card").forEach((btn) => {
            btn.addEventListener("click", () => {
              const expectedStep = lotoStepsOrdered[lotoPicked.length];
              const clickedNum = btn.dataset.stepNum;
              if (clickedNum === String(expectedStep.num)) {
                lotoPicked.push(expectedStep);
                if (lotoPicked.length === lotoStepsOrdered.length && lotoMistakes <= 1) {
                  score += 1;
                }
                drawPuzzle();
              } else {
                lotoMistakes += 1;
                btn.classList.remove("is-shake-wrong");
                void btn.offsetWidth;
                btn.classList.add("is-shake-wrong");
                const errCounter = rootEl.querySelector(".st-score-pill strong");
                if (errCounter) errCounter.textContent = String(lotoMistakes);
                if (hintEl) {
                  hintEl.innerHTML = `<strong>Не тот порядок!</strong><p>${esc(
                    LOTO_HINTS[lotoPicked.length] || "Подумайте, какой шаг идёт следующим по правилам LOTO."
                  )}</p>`;
                  hintEl.hidden = false;
                }
              }
            });
          });
        } else {
          const finishBtn = rootEl.querySelector("#stFinishBtn");
          if (finishBtn) {
            finishBtn.addEventListener("click", () => {
              currentIdx += 1;
              renderCurrentRound();
            });
          }
        }
      }

      drawPuzzle();
    }

    function renderFinalScreen() {
      const total = rounds.length;
      const isPassed = score >= Math.max(1, total - 1); // минимум 5 из 6

      if (isPassed && typeof getProgress === "function") {
        const prog = getProgress();
        if (prog && !prog.passedSignsTrainer) {
          prog.passedSignsTrainer = true;
          if (typeof saveProgress === "function") saveProgress(prog);
        }
        if (typeof onProgressUpdated === "function") onProgressUpdated();
      }
      updateTabBadge();

      rootEl.innerHTML = `
        <div class="st-card st-final-card">
          <div class="st-final-badge ${isPassed ? "is-ok" : "is-warn"}">
            ${isPassed ? "✓ Тренажёр пройден" : "Попробуйте ещё раз"}
          </div>
          <h4 class="st-final-title">Результат: ${score} из ${total}</h4>
          <p class="muted st-final-text">
            ${
              isPassed
                ? "Отличное знание знаков безопасности ГОСТ, цветовой маркировки трубопроводов, сигналов цеха и 5 шагов бирочной системы LOTO! Отметка сохранена в вашем профиле."
                : "Для зачёта тренажёра нужно набрать минимум 5 из 6. Знаки и ситуации каждый раз перемешиваются — попробуйте снова!"
            }
          </p>
          <div class="st-final-actions">
            <button type="button" id="stRestartBtn" class="btn btn-primary-sm">Пройти с новыми знаками</button>
          </div>
        </div>
      `;

      const restartBtn = rootEl.querySelector("#stRestartBtn");
      if (restartBtn) {
        restartBtn.addEventListener("click", startNewGame);
      }
    }

    updateTabBadge();

    return {
      renderSignsTrainer: () => {
        if (!rounds.length || currentIdx >= rounds.length) startNewGame();
        else updateTabBadge();
      },
      restartSignsTrainer: startNewGame,
      refreshSignsTrainerBadge: updateTabBadge
    };
  };
})();
