// Модуль: Тёмная/светлая/авто тема, режим «В цеху», окно настроек и панель «О проекте и технологиях»
// Фон страницы реализован чистым CSS (.site-full-bg) без Canvas и без нагрузки на процессор/видеокарту.
(function () {
  window.OTModules = window.OTModules || {};

  window.OTModules.initBgTheme = function initBgTheme() {
    const THEME_MODE_KEY = "severstal_theme_mode";
    const LEGACY_DARK_KEY = "severstal_dark_theme";
    const WORKSHOP_MODE_KEY = "severstal_workshop_mode";
    const UI_SCALE_KEY = "severstal_ui_scale";

    const openSettingsBtn = document.getElementById("openSettingsBtn");
    const settingsDialog = document.getElementById("settingsDialog");
    const closeSettingsBtn = document.getElementById("closeSettingsBtn");
    const themeModeBtns = Array.from(document.querySelectorAll(".theme-mode-btn[data-theme-mode]"));
    const themeModeHint = document.getElementById("themeModeHint");
    const uiScaleBtns = Array.from(document.querySelectorAll(".ui-scale-btn[data-ui-scale]"));
    const uiScaleHint = document.getElementById("uiScaleHint");
    const settingWorkshopToggle = document.getElementById("settingWorkshopToggle");

    // Отслеживаем системную тему Windows / телефона
    const darkMql = window.matchMedia ? window.matchMedia("(prefers-color-scheme: dark)") : null;

    function getSavedThemeMode() {
      try {
        const saved = localStorage.getItem(THEME_MODE_KEY);
        if (saved === "auto" || saved === "light" || saved === "dark") return saved;
        const legacy = localStorage.getItem(LEGACY_DARK_KEY);
        if (legacy === "1") return "dark";
        if (legacy === "0") return "light";
      } catch {}
      return "auto";
    }

    let currentThemeMode = getSavedThemeMode();

    function syncThemeButtons() {
      const sysIsDark = !!(darkMql && darkMql.matches);
      themeModeBtns.forEach((btn) => {
        const active = btn.dataset.themeMode === currentThemeMode;
        btn.classList.toggle("active", active);
        btn.setAttribute("aria-checked", String(active));
      });
      if (themeModeHint) {
        if (currentThemeMode === "auto") {
          themeModeHint.textContent = `Авто: сейчас в системе ${sysIsDark ? "тёмная" : "светлая"} тема`;
        } else if (currentThemeMode === "dark") {
          themeModeHint.textContent = "Тёмная тема включена вручную";
        } else {
          themeModeHint.textContent = "Светлая тема включена вручную";
        }
      }
    }

    function applyEffectiveTheme() {
      const workshopOn = document.documentElement.classList.contains("workshop-mode");
      const sysIsDark = !!(darkMql && darkMql.matches);
      const shouldBeDark = !workshopOn && (currentThemeMode === "dark" || (currentThemeMode === "auto" && sysIsDark));
      document.documentElement.classList.toggle("dark-theme", shouldBeDark);
      syncThemeButtons();
    }

    function setThemeMode(mode) {
      if (mode !== "auto" && mode !== "light" && mode !== "dark") mode = "auto";
      currentThemeMode = mode;
      // При явном выборе темы отключаем режим «В цеху», чтобы изменения сразу были видны
      if (document.documentElement.classList.contains("workshop-mode")) {
        applyWorkshopMode(false);
        try { localStorage.setItem(WORKSHOP_MODE_KEY, "0"); } catch {}
      }
      try {
        localStorage.setItem(THEME_MODE_KEY, mode);
        localStorage.removeItem(LEGACY_DARK_KEY);
      } catch {}
      applyEffectiveTheme();
    }

    function applyWorkshopMode(enabled) {
      document.documentElement.classList.toggle("workshop-mode", enabled);
      if (settingWorkshopToggle) settingWorkshopToggle.checked = enabled;
      applyEffectiveTheme();
    }

    function applyDarkTheme(enabled) {
      setThemeMode(enabled ? "dark" : "light");
    }

    // Масштаб интерфейса (x1 — компактный, x2 — базовый, x3 — крупный)
    function getSavedUiScale() {
      try {
        const saved = localStorage.getItem(UI_SCALE_KEY);
        if (saved === "1" || saved === "2" || saved === "3") return saved;
      } catch {}
      return "2";
    }

    let currentUiScale = getSavedUiScale();

    function syncUiScaleButtons() {
      uiScaleBtns.forEach((btn) => {
        const active = btn.dataset.uiScale === currentUiScale;
        btn.classList.toggle("active", active);
        btn.setAttribute("aria-checked", String(active));
      });
      if (uiScaleHint) {
        if (currentUiScale === "1") {
          uiScaleHint.textContent = "x1 (компактный): больше информации помещается на экране";
        } else if (currentUiScale === "3") {
          uiScaleHint.textContent = "x3 (крупный): увеличенный шрифт и кнопки для удобного чтения";
        } else {
          uiScaleHint.textContent = "x2 (базовый): оптимальный размер шрифта и кнопок";
        }
      }
    }

    function applyUiScale(scale) {
      if (scale !== "1" && scale !== "2" && scale !== "3") scale = "2";
      currentUiScale = scale;
      document.documentElement.dataset.uiScale = scale;
      try {
        localStorage.setItem(UI_SCALE_KEY, scale);
      } catch {}
      syncUiScaleButtons();
    }

    // Применяем сохранённые настройки при загрузке
    try {
      const workshopSaved = localStorage.getItem(WORKSHOP_MODE_KEY) === "1";
      document.documentElement.classList.toggle("workshop-mode", workshopSaved);
      if (settingWorkshopToggle) settingWorkshopToggle.checked = workshopSaved;
    } catch {}
    document.documentElement.dataset.uiScale = currentUiScale;
    syncUiScaleButtons();
    applyEffectiveTheme();

    // Мгновенно реагируем, если пользователь сменил тему в Windows или на телефоне
    if (darkMql) {
      const onSystemThemeChange = () => {
        if (currentThemeMode === "auto") applyEffectiveTheme();
      };
      if (typeof darkMql.addEventListener === "function") {
        darkMql.addEventListener("change", onSystemThemeChange);
      } else if (typeof darkMql.addListener === "function") {
        darkMql.addListener(onSystemThemeChange);
      }
    }

    if (openSettingsBtn && settingsDialog) {
      openSettingsBtn.addEventListener("click", () => {
        if (settingWorkshopToggle) {
          settingWorkshopToggle.checked = document.documentElement.classList.contains("workshop-mode");
        }
        syncThemeButtons();
        syncUiScaleButtons();
        settingsDialog.showModal();
      });
      if (closeSettingsBtn) closeSettingsBtn.addEventListener("click", () => settingsDialog.close());
      settingsDialog.addEventListener("click", (e) => {
        if (e.target === settingsDialog) settingsDialog.close();
      });
    }

    themeModeBtns.forEach((btn) => {
      btn.addEventListener("click", () => {
        setThemeMode(btn.dataset.themeMode);
      });
    });

    uiScaleBtns.forEach((btn) => {
      btn.addEventListener("click", () => {
        applyUiScale(btn.dataset.uiScale);
      });
    });

    if (settingWorkshopToggle) {
      settingWorkshopToggle.addEventListener("change", () => {
        const next = settingWorkshopToggle.checked;
        applyWorkshopMode(next);
        try {
          localStorage.setItem(WORKSHOP_MODE_KEY, next ? "1" : "0");
        } catch {}
      });
    }

    // Кнопка сброса локальных демо-данных для чистого показа комиссии
    const resetDemoBtn = document.getElementById("resetDemoDataBtn");
    if (resetDemoBtn) {
      resetDemoBtn.addEventListener("click", async () => {
        const confirmFn = window.SAFETY_UTILS && window.SAFETY_UTILS.showAppConfirm;
        if (typeof confirmFn === "function") {
          const ok = await confirmFn(
            "Сбросить локальный демо-прогресс (гостя, демо-профилей и демо-журнала) на этом устройстве? Облачные аккаунты и настройки темы останутся.",
            "Сброс демо-данных",
            "Сбросить"
          );
          if (!ok) return;
        }
        try {
          localStorage.removeItem("severstal_guest_progress_v1");
          localStorage.removeItem("severstal_demo_journal_v1");
          localStorage.removeItem("severstal_demo_prof_v1");

          const activeId = localStorage.getItem("severstal_active_account_id_v1");
          if (activeId && activeId.startsWith("demo_")) {
            localStorage.removeItem("severstal_active_account_id_v1");
          }

          const rawAccProg = localStorage.getItem("severstal_account_progress_v1");
          if (rawAccProg) {
            const parsed = JSON.parse(rawAccProg);
            if (parsed && typeof parsed === "object") {
              delete parsed.demo_worker;
              delete parsed.demo_master;
              delete parsed.demo_ot;
              localStorage.setItem("severstal_account_progress_v1", JSON.stringify(parsed));
            }
          }
        } catch {}
        window.location.reload();
      });
    }

    // Панель «О проекте и технологиях» (кнопка в футере)
    const aboutDialog = document.getElementById("aboutTechDialog");
    const aboutOpenBtn = document.getElementById("footerAboutTechBtn");
    const aboutCloseBtn = document.getElementById("closeAboutTechBtn");
    if (aboutDialog && aboutOpenBtn) {
      aboutOpenBtn.addEventListener("click", () => aboutDialog.showModal());
      if (aboutCloseBtn) aboutCloseBtn.addEventListener("click", () => aboutDialog.close());
      aboutDialog.addEventListener("click", (e) => {
        if (e.target === aboutDialog) aboutDialog.close();
      });
    }

    return {
      refreshSiteBg: () => {},
      applyDarkTheme,
      setThemeMode,
      applyBgFx: () => {},
      applyWorkshopMode
    };
  };
})();
