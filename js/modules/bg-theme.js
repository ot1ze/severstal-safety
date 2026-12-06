// Модуль: Тёмная тема, режим «В цеху», окно настроек и панель «О проекте и технологиях»
// Фон страницы реализован чистым CSS (.site-full-bg) без Canvas и без нагрузки на процессор/видеокарту.
(function () {
  window.OTModules = window.OTModules || {};

  window.OTModules.initBgTheme = function initBgTheme() {
    const DARK_THEME_KEY = "severstal_dark_theme";
    const WORKSHOP_MODE_KEY = "severstal_workshop_mode";

    const openSettingsBtn = document.getElementById("openSettingsBtn");
    const settingsDialog = document.getElementById("settingsDialog");
    const closeSettingsBtn = document.getElementById("closeSettingsBtn");
    const settingDarkThemeToggle = document.getElementById("settingDarkThemeToggle");
    const settingWorkshopToggle = document.getElementById("settingWorkshopToggle");

    function applyWorkshopMode(enabled) {
      document.documentElement.classList.toggle("workshop-mode", enabled);
      if (settingWorkshopToggle) settingWorkshopToggle.checked = enabled;
    }

    function applyDarkTheme(enabled) {
      document.documentElement.classList.toggle("dark-theme", enabled);
      if (settingDarkThemeToggle) settingDarkThemeToggle.checked = enabled;
    }

    try {
      applyWorkshopMode(localStorage.getItem(WORKSHOP_MODE_KEY) === "1");
      applyDarkTheme(localStorage.getItem(DARK_THEME_KEY) === "1");
    } catch {}

    if (openSettingsBtn && settingsDialog) {
      openSettingsBtn.addEventListener("click", () => {
        if (settingWorkshopToggle) {
          settingWorkshopToggle.checked = document.documentElement.classList.contains("workshop-mode");
        }
        if (settingDarkThemeToggle) {
          settingDarkThemeToggle.checked = document.documentElement.classList.contains("dark-theme");
        }
        settingsDialog.showModal();
      });
      if (closeSettingsBtn) closeSettingsBtn.addEventListener("click", () => settingsDialog.close());
      settingsDialog.addEventListener("click", (e) => {
        if (e.target === settingsDialog) settingsDialog.close();
      });
    }

    if (settingDarkThemeToggle) {
      settingDarkThemeToggle.addEventListener("change", () => {
        const enabled = settingDarkThemeToggle.checked;
        // Включение тёмной темы автоматически отключает светлый режим «В цеху», чтобы переключатели не конфликтовали
        if (enabled && document.documentElement.classList.contains("workshop-mode")) {
          applyWorkshopMode(false);
          try { localStorage.setItem(WORKSHOP_MODE_KEY, "0"); } catch {}
        }
        applyDarkTheme(enabled);
        try {
          localStorage.setItem(DARK_THEME_KEY, enabled ? "1" : "0");
        } catch {}
      });
    }

    if (settingWorkshopToggle) {
      settingWorkshopToggle.addEventListener("change", () => {
        const next = settingWorkshopToggle.checked;
        // Включение режима «В цеху» автоматически отключает тёмную тему, чтобы интерфейс был единым и контрастным
        if (next && document.documentElement.classList.contains("dark-theme")) {
          applyDarkTheme(false);
          try { localStorage.setItem(DARK_THEME_KEY, "0"); } catch {}
        }
        applyWorkshopMode(next);
        try {
          localStorage.setItem(WORKSHOP_MODE_KEY, next ? "1" : "0");
        } catch {}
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
      applyBgFx: () => {},
      applyWorkshopMode
    };
  };
})();
