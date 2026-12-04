// Модуль: интерактивный Canvas-фон, Тёмная тема, режим «В цеху», окно настроек и панель «О проекте и технологиях»
(function () {
  window.OTModules = window.OTModules || {};

  window.OTModules.initBgTheme = function initBgTheme({ getCurrentProfession }) {
    const DARK_THEME_KEY = "severstal_dark_theme";
    const BG_FX_KEY = "severstal_bg_fx";
    const WORKSHOP_MODE_KEY = "severstal_workshop_mode";

    const siteBgCanvas = document.getElementById("siteBgCanvas");
    const openSettingsBtn = document.getElementById("openSettingsBtn");
    const settingsDialog = document.getElementById("settingsDialog");
    const closeSettingsBtn = document.getElementById("closeSettingsBtn");
    const settingDarkThemeToggle = document.getElementById("settingDarkThemeToggle");
    const settingBgFxToggle = document.getElementById("settingBgFxToggle");
    const settingWorkshopToggle = document.getElementById("settingWorkshopToggle");

    const SITE_BG_LIGHT = {
      home: { primary: "0, 47, 108", secondary: "197, 59, 64", grid: "148, 163, 184" },
      steelmaker: { primary: "220, 38, 38", secondary: "249, 115, 22", grid: "148, 163, 184" },
      roller: { primary: "2, 132, 199", secondary: "0, 47, 108", grid: "148, 163, 184" },
      mechanic: { primary: "15, 118, 110", secondary: "13, 148, 136", grid: "148, 163, 184" },
      blast_furnace: { primary: "234, 88, 12", secondary: "217, 119, 6", grid: "148, 163, 184" },
      electrician: { primary: "79, 70, 229", secondary: "37, 99, 235", grid: "148, 163, 184" },
      belaz: { primary: "217, 119, 6", secondary: "0, 47, 108", grid: "148, 163, 184" }
    };

    const SITE_BG_DARK = {
      home: { primary: "56, 189, 248", secondary: "248, 113, 113", grid: "71, 85, 105" },
      steelmaker: { primary: "248, 113, 113", secondary: "251, 146, 60", grid: "71, 85, 105" },
      roller: { primary: "56, 189, 248", secondary: "96, 165, 250", grid: "71, 85, 105" },
      mechanic: { primary: "45, 212, 191", secondary: "56, 189, 248", grid: "71, 85, 105" },
      blast_furnace: { primary: "251, 146, 60", secondary: "251, 191, 36", grid: "71, 85, 105" },
      electrician: { primary: "129, 140, 248", secondary: "56, 189, 248", grid: "71, 85, 105" },
      belaz: { primary: "251, 191, 36", secondary: "96, 165, 250", grid: "71, 85, 105" }
    };

    let bgAnimId = null;
    let bgFxEnabled = true;
    let bgTheme = SITE_BG_LIGHT.home;
    let bgParticles = [];
    let bgW = 0;
    let bgH = 0;
    const bgMouse = { x: -9999, y: -9999, active: false };
    const BG_FRAME_INTERVAL = 32;
    let bgLastFrameTs = 0;

    function initBgParticles() {
      const count = bgW < 700 ? 32 : 56;
      bgParticles = Array.from({ length: count }, (_, i) => ({
        x: Math.random() * bgW,
        y: Math.random() * bgH,
        vx: (Math.random() - 0.5) * 0.45,
        vy: (Math.random() - 0.5) * 0.45 - 0.12,
        r: 2 + Math.random() * 3.2,
        depth: 0.25 + (i % 3) * 0.28,
        warm: i % 3 === 0
      }));
    }

    function resizeBgCanvas() {
      if (!siteBgCanvas) return;
      bgW = window.innerWidth;
      bgH = window.innerHeight;
      siteBgCanvas.width = bgW;
      siteBgCanvas.height = bgH;
      if (!bgParticles.length) initBgParticles();
    }

    function drawBgFrame(ts) {
      if (!siteBgCanvas || !bgFxEnabled || document.documentElement.classList.contains("workshop-mode")) {
        bgAnimId = null;
        return;
      }
      if (document.hidden || !document.hasFocus()) {
        bgAnimId = null;
        return;
      }
      const now = typeof ts === "number" ? ts : performance.now();
      if (now - bgLastFrameTs < BG_FRAME_INTERVAL) {
        bgAnimId = requestAnimationFrame(drawBgFrame);
        return;
      }
      bgLastFrameTs = now;
      const ctx = siteBgCanvas.getContext("2d");
      if (!ctx) return;

      ctx.clearRect(0, 0, bgW, bgH);
      const sy = window.scrollY || 0;

      // 1. Чертёжная инженерная сетка
      const cell = 48;
      const offsetY = -(sy * 0.45) % cell;
      ctx.strokeStyle = `rgba(${bgTheme.grid}, 0.18)`;
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let x = 0; x <= bgW; x += cell) {
        ctx.moveTo(x, 0);
        ctx.lineTo(x, bgH);
      }
      for (let y = offsetY; y <= bgH; y += cell) {
        ctx.moveTo(0, y);
        ctx.lineTo(bgW, y);
      }
      ctx.stroke();

      // 2. Мягкое свечение вокруг курсора
      if (bgMouse.active) {
        const grad = ctx.createRadialGradient(bgMouse.x, bgMouse.y, 0, bgMouse.x, bgMouse.y, 190);
        grad.addColorStop(0, `rgba(${bgTheme.primary}, 0.16)`);
        grad.addColorStop(1, `rgba(${bgTheme.primary}, 0)`);
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(bgMouse.x, bgMouse.y, 190, 0, Math.PI * 2);
        ctx.fill();
      }

      // 3. Плавающие частицы с параллаксом скролла и отталкиванием от курсора
      for (let i = 0; i < bgParticles.length; i++) {
        const p = bgParticles[i];
        p.x += p.vx;
        p.y += p.vy;
        if (p.x < -20) p.x = bgW + 20;
        if (p.x > bgW + 20) p.x = -20;
        if (p.y < -20) p.y = bgH + 20;
        if (p.y > bgH + 20) p.y = -20;

        let drawY = (p.y - sy * p.depth) % (bgH + 40);
        if (drawY < -20) drawY += bgH + 40;
        let drawX = p.x;

        if (bgMouse.active) {
          const dx = drawX - bgMouse.x;
          const dy = drawY - bgMouse.y;
          const dist = Math.hypot(dx, dy);
          if (dist > 1 && dist < 130) {
            const push = (1 - dist / 130) * 18;
            drawX += (dx / dist) * push;
            drawY += (dy / dist) * push;
          }
        }
        p._dx = drawX;
        p._dy = drawY;

        const col = p.warm ? bgTheme.secondary : bgTheme.primary;
        ctx.fillStyle = `rgba(${col}, ${0.24 + p.depth * 0.25})`;
        ctx.beginPath();
        ctx.arc(drawX, drawY, p.r, 0, Math.PI * 2);
        ctx.fill();
      }

      // 4. Связующие линии между близкими частицами и курсором
      const linkDist = bgW < 700 ? 95 : 125;
      const linkDistSq = linkDist * linkDist;
      ctx.lineWidth = 1;
      for (let i = 0; i < bgParticles.length; i++) {
        const a = bgParticles[i];
        for (let j = i + 1; j < bgParticles.length; j++) {
          const b = bgParticles[j];
          const dx = a._dx - b._dx;
          const dy = a._dy - b._dy;
          const dSq = dx * dx + dy * dy;
          if (dSq < linkDistSq) {
            const d = Math.sqrt(dSq);
            ctx.strokeStyle = `rgba(${bgTheme.primary}, ${((1 - d / linkDist) * 0.22).toFixed(3)})`;
            ctx.beginPath();
            ctx.moveTo(a._dx, a._dy);
            ctx.lineTo(b._dx, b._dy);
            ctx.stroke();
          }
        }
        if (bgMouse.active) {
          const mdx = a._dx - bgMouse.x;
          const mdy = a._dy - bgMouse.y;
          const dmSq = mdx * mdx + mdy * mdy;
          if (dmSq < 22500) {
            const dm = Math.sqrt(dmSq);
            ctx.strokeStyle = `rgba(${bgTheme.secondary}, ${((1 - dm / 150) * 0.35).toFixed(3)})`;
            ctx.beginPath();
            ctx.moveTo(a._dx, a._dy);
            ctx.lineTo(bgMouse.x, bgMouse.y);
            ctx.stroke();
          }
        }
      }

      bgAnimId = requestAnimationFrame(drawBgFrame);
    }

    function refreshSiteBg() {
      if (!siteBgCanvas) return;
      const isDark = document.documentElement.classList.contains("dark-theme");
      const isWorkshop = document.documentElement.classList.contains("workshop-mode");
      const reduced = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      const isNarrow = window.matchMedia && window.matchMedia("(max-width: 820px)").matches;
      const curProf = typeof getCurrentProfession === "function" ? getCurrentProfession() : null;
      const key = curProf ? curProf.id : "home";
      const map = isDark ? SITE_BG_DARK : SITE_BG_LIGHT;
      bgTheme = map[key] || map.home;

      if (!bgFxEnabled || isWorkshop || reduced || isNarrow) {
        if (bgAnimId) {
          cancelAnimationFrame(bgAnimId);
          bgAnimId = null;
        }
        const ctx = siteBgCanvas.getContext("2d");
        if (ctx) ctx.clearRect(0, 0, siteBgCanvas.width, siteBgCanvas.height);
        return;
      }
      resizeBgCanvas();
      if (!bgAnimId) bgAnimId = requestAnimationFrame(drawBgFrame);
    }

    function applyWorkshopMode(enabled) {
      document.documentElement.classList.toggle("workshop-mode", enabled);
      if (settingWorkshopToggle) settingWorkshopToggle.checked = enabled;
      refreshSiteBg();
    }

    function applyDarkTheme(enabled) {
      document.documentElement.classList.toggle("dark-theme", enabled);
      if (settingDarkThemeToggle) settingDarkThemeToggle.checked = enabled;
      refreshSiteBg();
    }

    function applyBgFx(enabled) {
      bgFxEnabled = Boolean(enabled);
      if (settingBgFxToggle) settingBgFxToggle.checked = bgFxEnabled;
      refreshSiteBg();
    }

    try {
      applyWorkshopMode(localStorage.getItem(WORKSHOP_MODE_KEY) === "1");
      const savedDark = localStorage.getItem(DARK_THEME_KEY) === "1";
      const savedBg = localStorage.getItem(BG_FX_KEY);
      applyDarkTheme(savedDark);
      applyBgFx(savedBg === null ? true : savedBg === "1");
    } catch {
      refreshSiteBg();
    }

    if (openSettingsBtn && settingsDialog) {
      openSettingsBtn.addEventListener("click", () => {
        if (settingWorkshopToggle) {
          settingWorkshopToggle.checked = document.documentElement.classList.contains("workshop-mode");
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
        applyDarkTheme(enabled);
        try {
          localStorage.setItem(DARK_THEME_KEY, enabled ? "1" : "0");
        } catch {}
      });
    }

    if (settingBgFxToggle) {
      settingBgFxToggle.addEventListener("change", () => {
        const enabled = settingBgFxToggle.checked;
        applyBgFx(enabled);
        try {
          localStorage.setItem(BG_FX_KEY, enabled ? "1" : "0");
        } catch {}
      });
    }

    if (settingWorkshopToggle) {
      settingWorkshopToggle.addEventListener("change", () => {
        const next = settingWorkshopToggle.checked;
        applyWorkshopMode(next);
        try {
          localStorage.setItem(WORKSHOP_MODE_KEY, next ? "1" : "0");
        } catch {}
      });
    }

    window.addEventListener("resize", () => {
      if (bgFxEnabled) refreshSiteBg();
    });
    window.addEventListener("focus", () => {
      if (bgFxEnabled) refreshSiteBg();
    });
    document.addEventListener("visibilitychange", () => {
      if (!document.hidden && bgFxEnabled) refreshSiteBg();
    });
    window.addEventListener(
      "mousemove",
      (e) => {
        bgMouse.x = e.clientX;
        bgMouse.y = e.clientY;
        bgMouse.active = true;
      },
      { passive: true }
    );
    window.addEventListener(
      "mouseleave",
      () => {
        bgMouse.active = false;
      },
      { passive: true }
    );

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

    return { refreshSiteBg, applyDarkTheme, applyBgFx, applyWorkshopMode };
  };
})();
