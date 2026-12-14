// Модуль: интерактивные гиды по главной странице и внутри карточки профессии
(function () {
  window.OTModules = window.OTModules || {};

  window.OTModules.initOnboarding = function initOnboarding({
    getActiveAccount,
    getProgress,
    saveProgress
  }) {
    const homeScreen = document.getElementById("homeScreen");
    const professionScreen = document.getElementById("professionScreen");

    const onboardingTopSlot = document.getElementById("onboardingTopSlot");
    const onboardingArchiveSlot = document.getElementById("onboardingArchiveSlot");
    const onbStepPill = document.getElementById("onbStepPill");
    const onbTitle = document.getElementById("onbTitle");
    const onbDesc = document.getElementById("onbDesc");
    const onbHintLine = document.getElementById("onbHintLine");
    const onbPrevBtn = document.getElementById("onbPrevBtn");
    const onbNextBtn = document.getElementById("onbNextBtn");
    const onbSkipBtn = document.getElementById("onbSkipBtn");
    const restartOnboardingBtn = document.getElementById("restartOnboardingBtn");

    const profOnboardingSlot = document.getElementById("profOnboardingSlot");
    const profOnbStepPill = document.getElementById("profOnbStepPill");
    const profOnbTitle = document.getElementById("profOnbTitle");
    const profOnbDesc = document.getElementById("profOnbDesc");
    const profOnbHintLine = document.getElementById("profOnbHintLine");
    const profOnbPrevBtn = document.getElementById("profOnbPrevBtn");
    const profOnbNextBtn = document.getElementById("profOnbNextBtn");
    const profOnbSkipBtn = document.getElementById("profOnbSkipBtn");
    const restartProfOnboardingBtn = document.getElementById("restartProfOnboardingBtn");

    const ONBOARDING_STEPS = [
      {
        targetSelector: ".header-actions",
        pointerText: "↑ Шапка: SOS, поиск, настройки и профиль",
        title: "1. Верхнее меню: SOS, поиск, настройки и профиль",
        desc: "Здесь всегда под рукой: SOS (экстренные телефоны и форма «Сообщить об опасности» с фото), быстрый поиск (Ctrl+K), Настройки (темы Авто / Светлая / Тёмная под Windows и телефон + режим «В цеху») и Личный кабинет с 6 достижениями и демо-входом.",
        hint: "Подсвечено верхнее меню ↑"
      },
      {
        getTarget: () => {
          const d = document.getElementById("heroDashboard");
          return d && !d.hidden ? d : document.getElementById("heroGuestBox");
        },
        pointerText: "↓ Статус, контроль и сигналы",
        title: "2. Персональная панель по вашей роли",
        desc: "После входа здесь виден статус по вашей роли. У Работника — 4 модуля готовности: Тренажёр СИЗ, Тренажёр знаков и LOTO, Экзамен (30 дн.) и Чек-лист смены. У Мастера и ОТиПБ: контроль допусков, аналитика «Слабые места бригады», умная «Пятиминутка», лента сигналов с фото и Электронный журнал.",
        hint: "Подсвечена главная панель ↓"
      },
      {
        targetSelector: "#riskFilterBar",
        pointerText: "↓ Фильтры рисков",
        title: "3. Быстрый отбор по ключевым рискам",
        desc: "Нажимайте на нужный риск (расплав, газ CO, электроток, высота, механизмы, спецтехника) или вводите название цеха, профессии или номер ИОТ в строку поиска справа.",
        hint: "Подсвечена панель фильтров ↓"
      },
      {
        targetSelector: "#professionsGrid",
        pointerText: "↓ 6 профессий и кнопка «?»",
        title: "4. Каталог из 6 профессий с реальными ИОТ",
        desc: "В базе собрано 6 специальностей, 210 вопросов, 60 сценариев ЧС и 30 ситуаций по СИЗ. Выбранная профессия Работника и Мастера выделена синей рамкой и идёт первой в списке. Кнопка «?» раскрывает цех, номер ИОТ и краткое описание.",
        hint: "Подсвечен каталог профессий ↓"
      },
      {
        getTarget: () => document.getElementById("aiFab") || document.querySelector(".ai-fab"),
        pointerText: "↓ ИИ-помощник по ОТ",
        title: "5. ИИ-помощник по охране труда 24/7",
        desc: "Нажмите «Помощник ОТ» в правом нижнем углу, чтобы задать вопрос своими словами про СИЗ, риски, бирочную систему LOTO, действия при ЧС или конкретную ИОТ — помощник ответит и даст ссылки на нужные разделы и PDF.",
        hint: "Подсвечена кнопка ИИ-помощника ↓"
      },
      {
        targetSelector: ".feedback-banner",
        pointerText: "↓ Оценка и информация о проекте",
        title: "6. Оценка, обратная связь и технологии",
        desc: "После работы с порталом можно поставить оценку от 1 до 5★ и оставить предложение. Внизу страницы есть кнопка «О проекте и технологиях» с описанием офлайн-режима PWA и защиты данных.",
        hint: "Подсвечен блок оценки и футер ↓"
      }
    ];

    const PROF_ONBOARDING_STEPS = [
      {
        getTarget: () => document.querySelector(".prof-header-card"),
        pointerText: "↓ Шапка профессии",
        title: "1. Профессия, разряд и справка по ИОТ",
        desc: "Здесь указана выбранная специальность, разряд, кнопка «О профессии и ИОТ» и схема рабочего места (нажмите на неё, чтобы приблизить). На компьютере эта панель остаётся удобной точкой возврата.",
        hint: "Подсвечена шапка профессии ↓"
      },
      {
        getTarget: () => {
          const btns = document.getElementById("briefingButtons");
          return btns && !btns.closest(".stage-panel")?.hidden ? btns : document.querySelector(".content-stage");
        },
        pointerText: "↓ 5 видов инструктажа (в «Видео»)",
        title: "2. Виды инструктажа по ГОСТ 12.0.004",
        desc: "Во вкладке «Видео-инструктаж» собраны 5 программ (Вводный, Первичный, Повторный, Внеплановый, Целевой), а также кнопки «Когда и кто проводит» и «Главный акцент».",
        hint: "Подсвечена панель инструктажей ↓"
      },
      {
        getTarget: () =>
          window.innerWidth <= 820 ? document.getElementById("mobileBottomNav") || document.querySelector(".mobile-drawer-bar") : document.getElementById("sidebarNav"),
        pointerText: "↓ Меню всех разделов",
        title: "3. Меню разделов: Изучить, Проверить и Материалы",
        desc: "«Изучить»: Видео, СИЗ, Риски и БПСЖ (с кнопкой «Сообщить об опасности»), Знаки и бирки (LOTO), Ошибки и 10 сценариев ЧС. «Проверить себя»: Тренажёр СИЗ, Тренажёр знаков и LOTO, Чек-лист смены и Тест и журнал. «Материалы»: Плакат A3/A4/A5, Официальные ИОТ (PDF) и Глоссарий. На телефоне снизу закреплены быстрые вкладки.",
        hint: "Подсвечено меню разделов ↓"
      },
      {
        getTarget: () => document.querySelector(".content-stage"),
        pointerText: "↓ Два интерактивных тренажёра",
        title: "4. Два тренажёра: СИЗ + Знаки, сигналы и LOTO",
        desc: "В «Тренажёре СИЗ» вы подбираете защиту для 5 реальных рабочих ситуаций. В «Тренажёре знаков и LOTO» — 6 раундов: знаки ГОСТ, цвета трубопроводов, цеховые сигналы и пазл из 5 шагов LOTO. Оба тренажёра идут в «Статус обучения» и открывают значки достижений.",
        hint: "Подсвечена рабочая область ↓"
      },
      {
        getTarget: () => document.querySelector(".content-stage"),
        pointerText: "↓ Чек-лист, тест и экзамен",
        title: "5. Чек-лист смены, экзамен (30 дн.) и «Стоп-право»",
        desc: "Чек-лист смены обновляется каждый день. В тесте 35 вопросов (билет 20 + кейсы «Стоп-право»): в «Режиме обучения» сразу виден разбор со ссылкой на ИОТ, а «Режим экзамена» идёт в зачёт допуска на 30 дней и позволяет сформировать протокол.",
        hint: "Подсвечена рабочая область ↓"
      },
      {
        getTarget: () => document.getElementById("copyDeepLinkBtn") || document.getElementById("backToHomeBtn"),
        pointerText: "↑ Ссылка на раздел и ИИ-помощник",
        title: "6. Прямая ссылка, ИИ-помощник и возврат",
        desc: "Нажмите «Ссылка», чтобы отправить коллеге прямой адрес текущего раздела, или «← Все профессии» для возврата на главную. А кнопка «Помощник ОТ» справа внизу уже знает открытую профессию и подскажет по её ИОТ.",
        hint: "Подсвечены кнопки навигации ↑"
      }
    ];

    let onbStepIndex = 0;
    let profOnbStepIndex = 0;
    let manualHomeOnboardingOpen = false;
    let manualProfOnboardingOpen = false;
    let onbHighlightedEl = null;
    let activePointerLabel = "";
    let pointerRafPending = false;

    const onbPointerEl = document.createElement("div");
    onbPointerEl.className = "onb-pointer";
    onbPointerEl.hidden = true;
    document.body.appendChild(onbPointerEl);

    function syncStickyOnboardingOffset() {
      const headerEl = document.querySelector(".header");
      const topPx = (headerEl ? headerEl.offsetHeight : 76) + 8;
      if (onboardingTopSlot) onboardingTopSlot.style.top = `${topPx}px`;
      if (profOnboardingSlot) profOnboardingSlot.style.top = `${topPx}px`;
    }

    function schedulePointerUpdate() {
      if (pointerRafPending) return;
      pointerRafPending = true;
      requestAnimationFrame(() => {
        pointerRafPending = false;
        positionOnboardingPointer();
      });
    }

    function positionOnboardingPointer() {
      const homeActive = onboardingTopSlot && !onboardingTopSlot.hidden && homeScreen && !homeScreen.hidden;
      const profActive = profOnboardingSlot && !profOnboardingSlot.hidden && professionScreen && !professionScreen.hidden;
      if (!onbHighlightedEl || (!homeActive && !profActive)) {
        onbPointerEl.hidden = true;
        return;
      }
      const rect = onbHighlightedEl.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) {
        onbPointerEl.hidden = true;
        return;
      }
      onbPointerEl.hidden = false;
      onbPointerEl.textContent = activePointerLabel;
      const pointerWidth = onbPointerEl.offsetWidth || 160;
      const pointerHeight = onbPointerEl.offsetHeight || 28;
      const activeCard = homeActive ? onboardingTopSlot : profOnboardingSlot;
      const cardRect = activeCard.getBoundingClientRect();

      let left = Math.min(
        Math.max(10, rect.left + rect.width / 2 - pointerWidth / 2),
        window.innerWidth - pointerWidth - 10
      );
      let top;
      let sideMode = false;

      if (onbHighlightedEl.closest(".header")) {
        top = rect.bottom + 8;
      } else if (rect.top - pointerHeight - 10 >= cardRect.bottom + 4) {
        top = rect.top - pointerHeight - 10;
      } else if (
        onbHighlightedEl.id === "sidebarNav" &&
        rect.right + pointerWidth + 18 < window.innerWidth
      ) {
        // Фикс P2 (пункт 13): ставим указатель справа от бокового меню, чтобы он не перекрывал заголовок «РАЗДЕЛЫ ИНСТРУКТАЖА»
        sideMode = true;
        left = rect.right + 12;
        top = Math.min(window.innerHeight - pointerHeight - 10, Math.max(cardRect.bottom + 12, rect.top + 14));
      } else if (rect.bottom + 10 + pointerHeight <= window.innerHeight - 10 && rect.bottom + 10 >= cardRect.bottom + 4) {
        top = rect.bottom + 10;
      } else {
        top = Math.min(window.innerHeight - pointerHeight - 10, Math.max(cardRect.bottom + 6, rect.top + 8));
      }

      const isBelowElement = !sideMode && top >= rect.bottom - 2;
      let displayLabel = activePointerLabel;
      if (sideMode) {
        displayLabel = displayLabel.replace(/^[↓↑]/, "←");
      } else {
        displayLabel = isBelowElement ? displayLabel.replace(/^↓/, "↑") : displayLabel.replace(/^↑/, "↓");
      }
      onbPointerEl.textContent = displayLabel;
      onbPointerEl.style.left = `${left}px`;
      onbPointerEl.style.top = `${top}px`;
    }

    function clearOnboardingHighlight() {
      if (onbHighlightedEl) {
        onbHighlightedEl.classList.remove("onb-highlight");
        onbHighlightedEl = null;
      }
      onbPointerEl.hidden = true;
    }

    function renderOnboardingState(shouldScroll = false) {
      clearOnboardingHighlight();
      if (!homeScreen || homeScreen.hidden || !manualHomeOnboardingOpen) {
        if (onboardingTopSlot) onboardingTopSlot.hidden = true;
        if (onboardingArchiveSlot) onboardingArchiveSlot.hidden = true;
        return;
      }
      if (onboardingArchiveSlot) onboardingArchiveSlot.hidden = true;
      if (onboardingTopSlot) onboardingTopSlot.hidden = false;

      const total = ONBOARDING_STEPS.length;
      if (onbStepIndex < 0) onbStepIndex = 0;
      if (onbStepIndex >= total) onbStepIndex = total - 1;
      const step = ONBOARDING_STEPS[onbStepIndex];

      onbStepPill.textContent = `Шаг ${onbStepIndex + 1} из ${total}`;
      onbTitle.textContent = step.title;
      onbDesc.textContent = step.desc;
      onbHintLine.textContent = step.hint;
      onbPrevBtn.hidden = onbStepIndex === 0;
      onbNextBtn.textContent = onbStepIndex === total - 1 ? "Всё понятно, завершить ✓" : "Далее →";

      const targetEl = typeof step.getTarget === "function" ? step.getTarget() : document.querySelector(step.targetSelector);
      if (targetEl && !targetEl.hidden) {
        onbHighlightedEl = targetEl;
        activePointerLabel = step.pointerText;
        targetEl.classList.add("onb-highlight");
        if (shouldScroll) {
          const isFixedTarget = window.getComputedStyle(targetEl).position === "fixed";
          if (isFixedTarget) {
            // Фиксированные элементы (например, плавающая кнопка ИИ) уже на экране — скроллить не нужно
          } else if (onbStepIndex === 0) {
            window.scrollTo({ top: 0, behavior: "smooth" });
          } else {
            const headerEl = document.querySelector(".header");
            const topOffset = (headerEl ? headerEl.offsetHeight : 76) + onboardingTopSlot.offsetHeight + 48;
            const targetTop = targetEl.getBoundingClientRect().top + window.scrollY;
            window.scrollTo({ top: Math.max(0, targetTop - topOffset), behavior: "smooth" });
          }
        }
        positionOnboardingPointer();
        if (shouldScroll) setTimeout(positionOnboardingPointer, 340);
      }
    }

    function finishOnboarding() {
      manualHomeOnboardingOpen = false;
      const acc = getActiveAccount();
      if (acc) {
        const prog = getProgress();
        if (prog) {
          prog.onboardingDone = true;
          saveProgress();
        }
      }
      clearOnboardingHighlight();
      renderOnboardingState(false);
    }

    function renderProfOnboardingState(shouldScroll = false) {
      if (!professionScreen || professionScreen.hidden) {
        if (profOnboardingSlot) profOnboardingSlot.hidden = true;
        if (restartProfOnboardingBtn) restartProfOnboardingBtn.hidden = true;
        return;
      }
      clearOnboardingHighlight();
      if (!manualProfOnboardingOpen) {
        if (profOnboardingSlot) profOnboardingSlot.hidden = true;
        if (restartProfOnboardingBtn) restartProfOnboardingBtn.hidden = false;
        return;
      }

      if (restartProfOnboardingBtn) restartProfOnboardingBtn.hidden = true;
      if (profOnboardingSlot) profOnboardingSlot.hidden = false;

      const total = PROF_ONBOARDING_STEPS.length;
      if (profOnbStepIndex < 0) profOnbStepIndex = 0;
      if (profOnbStepIndex >= total) profOnbStepIndex = total - 1;
      const step = PROF_ONBOARDING_STEPS[profOnbStepIndex];

      profOnbStepPill.textContent = `Гид по профессии ${profOnbStepIndex + 1} из ${total}`;
      profOnbTitle.textContent = step.title;
      profOnbDesc.textContent = step.desc;
      profOnbHintLine.textContent = step.hint;
      profOnbPrevBtn.hidden = profOnbStepIndex === 0;
      profOnbNextBtn.textContent = profOnbStepIndex === total - 1 ? "Всё понятно, завершить ✓" : "Далее →";

      const targetEl = step.getTarget();
      if (targetEl && !targetEl.hidden) {
        onbHighlightedEl = targetEl;
        activePointerLabel = step.pointerText;
        targetEl.classList.add("onb-highlight");
        if (shouldScroll) {
          const isFixedTarget = window.getComputedStyle(targetEl).position === "fixed";
          if (isFixedTarget) {
            // Фиксированный элемент (например, нижняя панель на телефоне) уже виден
          } else if (profOnbStepIndex === 0 || profOnbStepIndex === 5) {
            window.scrollTo({ top: 0, behavior: "smooth" });
          } else {
            const headerEl = document.querySelector(".header");
            const topOffset = (headerEl ? headerEl.offsetHeight : 76) + profOnboardingSlot.offsetHeight + 48;
            const targetTop = targetEl.getBoundingClientRect().top + window.scrollY;
            window.scrollTo({ top: Math.max(0, targetTop - topOffset), behavior: "smooth" });
          }
        }
        positionOnboardingPointer();
        if (shouldScroll) setTimeout(positionOnboardingPointer, 340);
      }
    }

    function finishProfOnboarding() {
      manualProfOnboardingOpen = false;
      const acc = getActiveAccount();
      if (acc) {
        const prog = getProgress();
        if (prog) {
          prog.profOnboardingDone = true;
          saveProgress();
        }
      }
      clearOnboardingHighlight();
      renderProfOnboardingState(false);
    }

    if (onbPrevBtn) onbPrevBtn.addEventListener("click", () => {
      if (onbStepIndex > 0) { onbStepIndex--; renderOnboardingState(true); }
    });
    if (onbNextBtn) onbNextBtn.addEventListener("click", () => {
      if (onbStepIndex < ONBOARDING_STEPS.length - 1) { onbStepIndex++; renderOnboardingState(true); }
      else finishOnboarding();
    });
    if (onbSkipBtn) onbSkipBtn.addEventListener("click", finishOnboarding);
    if (restartOnboardingBtn) restartOnboardingBtn.addEventListener("click", () => {
      manualHomeOnboardingOpen = true;
      onbStepIndex = 0;
      renderOnboardingState(true);
    });

    if (profOnbPrevBtn) profOnbPrevBtn.addEventListener("click", () => {
      if (profOnbStepIndex > 0) { profOnbStepIndex--; renderProfOnboardingState(true); }
    });
    if (profOnbNextBtn) profOnbNextBtn.addEventListener("click", () => {
      if (profOnbStepIndex < PROF_ONBOARDING_STEPS.length - 1) { profOnbStepIndex++; renderProfOnboardingState(true); }
      else finishProfOnboarding();
    });
    if (profOnbSkipBtn) profOnbSkipBtn.addEventListener("click", finishProfOnboarding);
    if (restartProfOnboardingBtn) restartProfOnboardingBtn.addEventListener("click", () => {
      manualProfOnboardingOpen = true;
      profOnbStepIndex = 0;
      renderProfOnboardingState(true);
    });

    window.addEventListener("scroll", schedulePointerUpdate, { passive: true });
    window.addEventListener("resize", () => {
      syncStickyOnboardingOffset();
      schedulePointerUpdate();
    });

    return {
      renderOnboardingState,
      renderProfOnboardingState,
      clearOnboardingHighlight,
      syncStickyOnboardingOffset
    };
  };
})();
