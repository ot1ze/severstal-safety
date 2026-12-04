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
        desc: "Здесь под рукой: SOS (экстренные телефоны и форма «Сообщить об опасности» с фото), быстрый поиск (Ctrl+K), Настройки (светлая, тёмная и цеховая темы, фон) и Личный кабинет с быстрым демо-входом для гостей.",
        hint: "Подсвечено верхнее меню ↑"
      },
      {
        getTarget: () => {
          const d = document.getElementById("heroDashboard");
          return d && !d.hidden ? d : document.getElementById("heroGuestBox");
        },
        pointerText: "↓ Статус, контроль и сигналы",
        title: "2. Персональная панель по вашей роли",
        desc: "После входа здесь виден статус по вашей роли. У Работника: тренажёр СИЗ, экзамен на 30 дней и чек-лист смены. У Мастера и ОТиПБ: контроль допусков бригады, лента сигналов с фото, Методичка и Электронный журнал.",
        hint: "Подсвечена главная панель ↓"
      },
      {
        targetSelector: "#riskFilterBar",
        pointerText: "↓ Фильтры рисков",
        title: "3. Быстрый отбор по ключевым рискам",
        desc: "Нажимайте на нужный риск (расплав, газ CO, электроток, высота) или вводите название цеха, профессии или номер ИОТ в строку поиска справа.",
        hint: "Подсвечена панель фильтров ↓"
      },
      {
        targetSelector: "#professionsGrid",
        pointerText: "↓ 6 профессий и кнопка «?»",
        title: "4. Каталог из 6 профессий с реальными ИОТ",
        desc: "Выбранная профессия Работника и Мастера выделена синей рамкой и идёт первой в списке (у ОТиПБ и Админа приоритета нет). Кнопка «?» раскрывает цех, номер ИОТ и краткое описание.",
        hint: "Подсвечен каталог профессий ↓"
      },
      {
        targetSelector: ".feedback-banner",
        pointerText: "↓ Оценка и информация о проекте",
        title: "5. Оценка, обратная связь и технологии",
        desc: "После работы с порталом можно поставить оценку от 1 до 5★ и оставить предложение. Внизу страницы рядом с оценкой есть кнопка «О проекте и технологиях» с описанием офлайн-режима и защиты данных.",
        hint: "Подсвечен блок оценки и футер ↓"
      }
    ];

    const PROF_ONBOARDING_STEPS = [
      {
        getTarget: () => document.querySelector(".prof-header-card"),
        pointerText: "↓ Шапка профессии",
        title: "1. Профессия, разряд и справка по ИОТ",
        desc: "Здесь указана выбранная специальность, разряд, кнопка «О профессии и ИОТ» и схема рабочего места (нажмите на неё, чтобы приблизить). На компьютере эта строка остаётся закреплённой сверху при прокрутке.",
        hint: "Подсвечена шапка профессии ↓"
      },
      {
        getTarget: () => {
          const btns = document.getElementById("briefingButtons");
          return btns && !btns.closest(".stage-panel")?.hidden ? btns : document.querySelector(".content-stage");
        },
        pointerText: "↓ 5 видов инструктажа (в «Видео»)",
        title: "2. Виды инструктажа по ГОСТ 12.0.004",
        desc: "Во вкладке «Видео-инструктаж» собраны 5 программ (Вводный с видеороликом, Первичный, Повторный, Внеплановый, Целевой), а также кнопки «Когда и кто проводит» и «Главный акцент».",
        hint: "Подсвечена панель инструктажей ↓"
      },
      {
        getTarget: () =>
          window.innerWidth <= 820 ? document.getElementById("mobileBottomNav") || document.querySelector(".mobile-drawer-bar") : document.getElementById("sidebarNav"),
        pointerText: "↓ Меню всех разделов",
        title: "3. Меню разделов: Изучить, Проверить и Материалы",
        desc: "«Изучить»: Видео, СИЗ, Риски (и кнопка «Сообщить об опасности»), Ошибки и Аварии (6). «Проверить себя»: Тренажёр СИЗ, Чек-лист смены и Тест (18 заданий + кейсы «Стоп-право»). «Материалы»: Плакат A3/A4/A5, Официальные ИОТ (просмотр и сохранение офлайн), 9 знаков безопасности по ГОСТ, бирки LOTO, БПСЖ и Глоссарий. На телефоне снизу закреплены 5 быстрых вкладок.",
        hint: "Подсвечено меню разделов ↓"
      },
      {
        getTarget: () => document.querySelector(".content-stage"),
        pointerText: "↓ Рабочая область",
        title: "4. Тренировка, ежедневный чек-лист и экзамен на 30 дней",
        desc: "Картинки СИЗ и знаки увеличиваются по клику. Чек-лист смены обновляется каждый день. В зачёт допуска идёт «Режим экзамена» (действует 30 дней), а в «Режиме обучения» сразу виден разбор со ссылкой на ИОТ.",
        hint: "Подсвечена рабочая область ↓"
      },
      {
        getTarget: () => document.getElementById("copyDeepLinkBtn") || document.getElementById("backToHomeBtn"),
        pointerText: "↑ Ссылка на раздел и возврат",
        title: "5. Прямая ссылка и возврат к списку",
        desc: "Нажмите «Ссылка», чтобы отправить коллеге прямой адрес этого раздела, или «← Все профессии», чтобы вернуться на главную.",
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

      if (onbHighlightedEl.closest(".header")) {
        top = rect.bottom + 8;
      } else if (rect.top - pointerHeight - 10 >= cardRect.bottom + 4) {
        top = rect.top - pointerHeight - 10;
      } else if (rect.bottom + 10 + pointerHeight <= window.innerHeight - 10 && rect.bottom + 10 >= cardRect.bottom + 4) {
        top = rect.bottom + 10;
      } else {
        top = Math.min(window.innerHeight - pointerHeight - 10, Math.max(cardRect.bottom + 6, rect.top + 8));
      }

      const isBelowElement = top >= rect.bottom - 2;
      let displayLabel = activePointerLabel;
      displayLabel = isBelowElement ? displayLabel.replace(/^↓/, "↑") : displayLabel.replace(/^↑/, "↓");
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
          if (onbStepIndex === 0) {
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
          if (profOnbStepIndex === 3) {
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
