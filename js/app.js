// Основная логика веб-приложения ПАО «Северсталь» (v16)

document.addEventListener("DOMContentLoaded", () => {
  const data = window.SAFETY_DATA;
  const { getTodayISO, formatShortDateRU, esc, plural, sha256, showAppAlert, showAppConfirm } = window.SAFETY_UTILS;
  const JOURNAL_KEY = "severstal_demo_journal_v1";
  const FEEDBACK_KEY = "severstal_demo_feedback_v1";
  const DOCS_UNLOCK_KEY = "severstal_docs_unlocked_v1";
  const DOCS_BYPASS_KEY = "severstal_admin_docs_bypass_v1";
  const ACCOUNTS_KEY = "severstal_worker_accounts_v1";
  const ACTIVE_ACC_KEY = "severstal_active_account_id_v1";
  const ACC_PROGRESS_KEY = "severstal_account_progress_v1";
  const ADMIN_SESSION_KEY = "severstal_admin_session_v1";
  const HAZARDS_KEY = "severstal_hazard_reports_v1";
  const SYSTEM_HAZARDS_ID = "__system_hazards__";
  const EXAM_VALID_DAYS = 30;
  let heroDueIdx = 0;
  let heroHazardIdx = 0;
  let pendingHazardPhotos = [];
  // Хэши SHA-256 администратора и доступа к файлам ИОТ
  const ADMIN_PASS_HASH = "ec95e177f99cec044567e838340bae7a4c89371963d7c72bb9b3a48b3bf0ac04";
  const DOCS_PASS_HASH = "25e41fe823700e204bedef5118c42054bf7606d2f3a94df0458042bda8755644";

  const ROLE_LABELS = {
    worker: "Работник",
    master: "Мастер",
    ot: "Специалист ОТиПБ",
    admin: "Администратор"
  };

  function getAccountRole(acc) {
    return acc && (acc.role === "master" || acc.role === "ot") ? acc.role : "worker";
  }

  function isAccountApproved(acc) {
    if (!acc) return false;
    return getAccountRole(acc) === "worker" ? true : Boolean(acc.approved);
  }

  function isAdminSession() {
    try {
      return localStorage.getItem(ADMIN_SESSION_KEY) === "1";
    } catch {
      return false;
    }
  }

  function setAdminSession(active) {
    try {
      if (active) localStorage.setItem(ADMIN_SESSION_KEY, "1");
      else localStorage.removeItem(ADMIN_SESSION_KEY);
    } catch {}
  }

  function ensureDailyChecklist(prog) {
    if (!prog || typeof prog !== "object") return false;
    const today = getTodayISO();
    if (prog.checkDate !== today) {
      prog.checks = {};
      prog.checkDate = today;
      return true;
    }
    return false;
  }

  function getExamCycleInfo(accProg, profId) {
    const rawPassed = Boolean(accProg && accProg.passedQuizzes && accProg.passedQuizzes[profId]);
    if (!rawPassed) {
      return { passed: false, expired: false, passedAt: 0, nextAt: 0, daysLeft: 0 };
    }
    const ts = accProg && accProg.examDates ? Number(accProg.examDates[profId] || 0) : 0;
    if (!ts || !Number.isFinite(ts)) {
      return { passed: true, expired: false, passedAt: 0, nextAt: 0, daysLeft: EXAM_VALID_DAYS };
    }
    const nextAt = ts + EXAM_VALID_DAYS * 86400000;
    const diffMs = nextAt - Date.now();
    const daysLeft = Math.ceil(diffMs / 86400000);
    const expired = diffMs <= 0;
    return {
      passed: !expired,
      expired,
      passedAt: ts,
      nextAt,
      daysLeft: Math.max(0, daysLeft)
    };
  }

  function buildProgressWithMeta(acc, prog) {
    const base = prog && typeof prog === "object" ? { ...prog } : {};
    base.checks = base.checks || {};
    base.passedQuizzes = base.passedQuizzes || {};
    base.passedTrainers = base.passedTrainers || {};
    base.examDates = base.examDates || {};
    if (!base.checkDate) base.checkDate = getTodayISO();
    base._meta = {
      role: getAccountRole(acc),
      approved: isAccountApproved(acc)
    };
    return base;
  }

  // Облачная БД Supabase (общая синхронизация аккаунтов, прогресса, прав на PDF и отзывов)
  const SUPABASE_URL = "https://tciamdbjtowgszhtpmxv.supabase.co";
  const SUPABASE_KEY = "sb_publishable_9OXj_DBXXLC39lzJeG5C5A_dYPITKHG";

  async function sbFetch(path, options = {}) {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
      ...options,
      headers: {
        apikey: SUPABASE_KEY,
        Authorization: `Bearer ${SUPABASE_KEY}`,
        "Content-Type": "application/json",
        ...(options.headers || {})
      }
    });
    const text = await res.text();
    if (!res.ok) {
      let msg = `HTTP ${res.status}`;
      try {
        const parsed = JSON.parse(text);
        if (parsed && parsed.message) msg = parsed.message;
      } catch {}
      throw new Error(msg);
    }
    return text ? JSON.parse(text) : null;
  }

  function mapRowToAccount(row) {
    const meta = row.progress && typeof row.progress === "object" ? row.progress._meta : null;
    const role = meta && (meta.role === "master" || meta.role === "ot") ? meta.role : "worker";
    const approved = role === "worker" ? true : Boolean(meta && meta.approved);
    return {
      id: row.id,
      fullName: row.full_name,
      tabNum: row.tab_num || "",
      profId: row.prof_id,
      passHash: row.pass_hash,
      canAccessDocs: Boolean(row.can_access_docs),
      role,
      approved,
      createdAt: row.created_at
    };
  }

  function loadHazardReports() {
    try {
      const arr = JSON.parse(localStorage.getItem(HAZARDS_KEY));
      return Array.isArray(arr) ? arr : [];
    } catch {
      return [];
    }
  }

  const HAZARDS_PENDING_KEY = "severstal_hazards_pending_v1";

  function hasPendingHazardsSync() {
    try {
      return localStorage.getItem(HAZARDS_PENDING_KEY) === "1";
    } catch {
      return false;
    }
  }

  function setPendingHazardsSync(flag) {
    try {
      if (flag) localStorage.setItem(HAZARDS_PENDING_KEY, "1");
      else localStorage.removeItem(HAZARDS_PENDING_KEY);
    } catch {}
    const notice = document.getElementById("hazardOfflineNotice");
    if (notice) notice.hidden = !flag;
  }

  function saveHazardReports(list) {
    try {
      localStorage.setItem(HAZARDS_KEY, JSON.stringify((list || []).slice(0, 30)));
    } catch {}
  }

  async function syncHazardsToCloud(list) {
    if (navigator.onLine === false) {
      setPendingHazardsSync(true);
      return false;
    }
    try {
      await sbFetch("worker_accounts?on_conflict=id", {
        method: "POST",
        headers: { Prefer: "resolution=merge-duplicates" },
        body: JSON.stringify({
          id: SYSTEM_HAZARDS_ID,
          full_name: "Сигналы об опасностях",
          tab_num: "__hazards__",
          prof_id: "steelmaker",
          pass_hash: "system",
          can_access_docs: false,
          progress: { reports: (list || []).slice(0, 30) }
        })
      });
      setPendingHazardsSync(false);
      return true;
    } catch {
      setPendingHazardsSync(true);
      return false;
    }
  }

  async function flushPendingHazardsSync() {
    if (navigator.onLine === false || !hasPendingHazardsSync()) return;
    await syncHazardsToCloud(loadHazardReports());
  }

  async function syncAccountsFromCloud() {
    try {
      const rows = await sbFetch("worker_accounts?select=*&order=created_at.asc");
      if (!Array.isArray(rows)) return false;
      const hazRow = rows.find((r) => r.id === SYSTEM_HAZARDS_ID);
      if (hazRow && hazRow.progress && Array.isArray(hazRow.progress.reports) && !hasPendingHazardsSync()) {
        saveHazardReports(hazRow.progress.reports);
      }
      const userRows = rows.filter((r) => r.id !== SYSTEM_HAZARDS_ID);
      const accounts = userRows.map(mapRowToAccount);
      const progMap = {};
      userRows.forEach((r) => {
        progMap[r.id] = r.progress && typeof r.progress === "object" ? r.progress : { checks: {}, passedQuizzes: {} };
      });
      saveAccounts(accounts);
      localStorage.setItem(ACC_PROGRESS_KEY, JSON.stringify(progMap));
      return true;
    } catch {
      return false;
    }
  }

  async function cloudInsertAccount(acc, accProg) {
    try {
      await sbFetch("worker_accounts", {
        method: "POST",
        body: JSON.stringify({
          id: acc.id,
          full_name: acc.fullName,
          tab_num: acc.tabNum || "",
          prof_id: acc.profId,
          pass_hash: acc.passHash,
          can_access_docs: Boolean(acc.canAccessDocs),
          progress: buildProgressWithMeta(acc, accProg)
        })
      });
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err && err.message ? err.message : "Ошибка сети" };
    }
  }

  async function cloudUpsertAccount(acc, accProg) {
    try {
      await sbFetch("worker_accounts?on_conflict=id", {
        method: "POST",
        headers: { Prefer: "resolution=merge-duplicates" },
        body: JSON.stringify({
          id: acc.id,
          full_name: acc.fullName,
          tab_num: acc.tabNum || "",
          prof_id: acc.profId,
          pass_hash: acc.passHash,
          can_access_docs: Boolean(acc.canAccessDocs),
          progress: buildProgressWithMeta(acc, accProg)
        })
      });
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err && err.message ? err.message : "Ошибка сети" };
    }
  }

  async function cloudDeleteAccount(accId) {
    try {
      await sbFetch(`worker_accounts?id=eq.${encodeURIComponent(accId)}`, { method: "DELETE" });
    } catch {}
  }

  const GUEST_PROGRESS_KEY = "severstal_guest_progress_v1";

  function loadGuestProgress() {
    const fallback = { checks: {}, checkDate: getTodayISO(), passedQuizzes: {}, passedTrainers: {}, examDates: {} };
    try {
      const raw = JSON.parse(localStorage.getItem(GUEST_PROGRESS_KEY));
      if (!raw || typeof raw !== "object") return fallback;
      const p = {
        checks: raw.checks || {},
        checkDate: raw.checkDate || "",
        passedQuizzes: raw.passedQuizzes || {},
        passedTrainers: raw.passedTrainers || {},
        examDates: raw.examDates || {}
      };
      ensureDailyChecklist(p);
      return p;
    } catch {
      return fallback;
    }
  }

  const guestProgress = loadGuestProgress();

  function loadAccounts() {
    try {
      const parsed = JSON.parse(localStorage.getItem(ACCOUNTS_KEY));
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  function saveAccounts(list) {
    try {
      localStorage.setItem(ACCOUNTS_KEY, JSON.stringify(list));
    } catch {}
  }

  // Локальные демо-профили для быстрого ознакомления на съезде (без паролей, работают и офлайн)
  const DEMO_PROF_KEY = "severstal_demo_prof_v1";
  const DEMO_ACCOUNTS = [
    { id: "demo_worker", fullName: "Соколов Дмитрий Сергеевич", tabNum: "Демо-01", profId: "steelmaker", role: "worker", approved: true, canAccessDocs: true, isDemo: true },
    { id: "demo_master", fullName: "Кузнецов Андрей Николаевич", tabNum: "Демо-02", profId: "steelmaker", role: "master", approved: true, canAccessDocs: true, isDemo: true },
    { id: "demo_ot", fullName: "Морозова Елена Викторовна", tabNum: "Демо-03", profId: "steelmaker", role: "ot", approved: true, canAccessDocs: true, isDemo: true }
  ];

  function getActiveAccount() {
    try {
      const id = localStorage.getItem(ACTIVE_ACC_KEY);
      if (!id) return null;
      const demo = DEMO_ACCOUNTS.find((d) => d.id === id);
      if (demo) {
        let savedProf = demo.profId;
        try {
          const p = localStorage.getItem(DEMO_PROF_KEY);
          if (p && data.professions.some((item) => item.id === p)) savedProf = p;
        } catch {}
        return { ...demo, profId: savedProf };
      }
      return loadAccounts().find((a) => a.id === id) || null;
    } catch {
      return null;
    }
  }

  function setActiveAccountId(id) {
    try {
      if (id) localStorage.setItem(ACTIVE_ACC_KEY, id);
      else localStorage.removeItem(ACTIVE_ACC_KEY);
    } catch {}
  }

  function loadAllAccProgress() {
    try {
      return JSON.parse(localStorage.getItem(ACC_PROGRESS_KEY)) || {};
    } catch {
      return {};
    }
  }

  function getAccountProgress(accId) {
    const map = loadAllAccProgress();
    const p = map[accId] || { checks: {}, checkDate: getTodayISO(), passedQuizzes: {}, passedTrainers: {}, examDates: {} };
    if (!p.checks) p.checks = {};
    if (!p.passedQuizzes) p.passedQuizzes = {};
    if (!p.passedTrainers) p.passedTrainers = {};
    if (!p.examDates) p.examDates = {};
    ensureDailyChecklist(p);
    return p;
  }

  function loadProgress() {
    const acc = getActiveAccount();
    return acc ? getAccountProgress(acc.id) : guestProgress;
  }

  let progress = loadProgress();

  function saveProgress() {
    const acc = getActiveAccount();
    if (!acc) {
      try {
        localStorage.setItem(GUEST_PROGRESS_KEY, JSON.stringify(guestProgress));
      } catch {}
      return;
    }
    const payload = buildProgressWithMeta(acc, progress);
    progress = payload;
    try {
      const map = loadAllAccProgress();
      map[acc.id] = payload;
      localStorage.setItem(ACC_PROGRESS_KEY, JSON.stringify(map));
    } catch {}
    if (acc.isDemo) return;
    sbFetch(`worker_accounts?id=eq.${encodeURIComponent(acc.id)}`, {
      method: "PATCH",
      body: JSON.stringify({ progress: payload })
    }).catch(() => {});
  }

  async function hashWorkerPass(str) {
    if (window.crypto && window.crypto.subtle) {
      return "s:" + (await sha256(str));
    }
    let h = 2166136261;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return "f:" + (h >>> 0).toString(16);
  }

  // Элементы экранов, дашборда и поиска
  const homeScreen = document.getElementById("homeScreen");
  const professionScreen = document.getElementById("professionScreen");
  const professionsGrid = document.getElementById("professionsGrid");
  const profSearchInput = document.getElementById("profSearchInput");
  const riskFilterBar = document.getElementById("riskFilterBar");

  const openAccountBtn = document.getElementById("openAccountBtn");
  const headerAccountLabel = document.getElementById("headerAccountLabel");
  const heroGuestBox = document.getElementById("heroGuestBox");
  const heroDashboard = document.getElementById("heroDashboard");
  const heroCreateAccBtn = document.getElementById("heroCreateAccBtn");
  const heroLoginAccBtn = document.getElementById("heroLoginAccBtn");

  const dashProfTitle = document.getElementById("dashProfTitle");
  const dashProfEmblem = document.getElementById("dashProfEmblem");
  const dashWorkerMeta = document.getElementById("dashWorkerMeta");
  const dashReadyBadge = document.getElementById("dashReadyBadge");
  const dashProgressFill = document.getElementById("dashProgressFill");
  const dashTestStatus = document.getElementById("dashTestStatus");
  const dashTrainerStatus = document.getElementById("dashTrainerStatus");
  const dashChecksCount = document.getElementById("dashChecksCount");
  const dashJournalMini = document.getElementById("dashJournalMini");
  const dashIotLine = document.getElementById("dashIotLine");
  const dashNextStep = document.getElementById("dashNextStep");
  const dashNextStepLong = document.getElementById("dashNextStepLong");
  const dashNextStepShort = document.getElementById("dashNextStepShort");
  const dashNextStepIco = document.getElementById("dashNextStepIco");
  const DASH_STEP_ICONS = {
    trainer: '<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg>',
    quiz: '<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 5H7a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-2"/><rect x="9" y="3" width="6" height="4" rx="1"/><polyline points="9 14 11 16 15 12"/></svg>',
    checklist: '<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 11 12 14 22 4"/><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/></svg>',
    done: '<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg>'
  };
  const dashOpenMyProfBtn = document.getElementById("dashOpenMyProfBtn");
  const dashManageAccBtn = document.getElementById("dashManageAccBtn");

  const checklistSubtitle = document.getElementById("checklistSubtitle");
  const checklistGuestHint = document.getElementById("checklistGuestHint");
  const quizGuestHint = document.getElementById("quizGuestHint");

  // Элементы интерактивного обучения (онбординга)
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

  // Элементы полноэкранного описания портала и гида внутри профессии
  const aboutFullScreen = document.getElementById("aboutFullScreen");
  const aboutHideBtn = document.getElementById("aboutHideBtn");
  const aboutScrollProfsBtn = document.getElementById("aboutScrollProfsBtn");
  const aboutCompactSlot = document.getElementById("aboutCompactSlot");
  const aboutShowBtn = document.getElementById("aboutShowBtn");

  const profOnboardingSlot = document.getElementById("profOnboardingSlot");
  const profOnbStepPill = document.getElementById("profOnbStepPill");
  const profOnbTitle = document.getElementById("profOnbTitle");
  const profOnbDesc = document.getElementById("profOnbDesc");
  const profOnbHintLine = document.getElementById("profOnbHintLine");
  const profOnbPrevBtn = document.getElementById("profOnbPrevBtn");
  const profOnbNextBtn = document.getElementById("profOnbNextBtn");
  const profOnbSkipBtn = document.getElementById("profOnbSkipBtn");
  const restartProfOnboardingBtn = document.getElementById("restartProfOnboardingBtn");

  const heroQuickVideoBtn = document.getElementById("heroQuickVideoBtn");
  const quickVideoDialog = document.getElementById("quickVideoDialog");
  const quickVideoPlayer = document.getElementById("quickVideoPlayer");
  const closeQuickVideoBtn = document.getElementById("closeQuickVideoBtn");

  // Элементы экрана профессии
  const backToHomeBtn = document.getElementById("backToHomeBtn");
  const profBadge = document.getElementById("profBadge");
  const profIotBadge = document.getElementById("profIotBadge");
  const profHeaderEmblem = document.getElementById("profHeaderEmblem");
  const profHeaderSceneBtn = document.getElementById("profHeaderSceneBtn");
  const profHeaderSceneImg = document.getElementById("profHeaderSceneImg");
  const ppeShowcaseBox = document.getElementById("ppeShowcaseBox");
  const profTitle = document.getElementById("profTitle");
  const profDesc = document.getElementById("profDesc");
  const briefingButtons = document.getElementById("briefingButtons");
  const metaPeriod = document.getElementById("metaPeriod");
  const metaInstructor = document.getElementById("metaInstructor");
  const briefingTitle = document.getElementById("briefingTitle");
  const briefingStatusPill = document.getElementById("briefingStatusPill");
  const briefingSummary = document.getElementById("briefingSummary");
  const briefingFocusBox = document.getElementById("briefingFocusBox");

  // Левое боковое меню, мобильный Drawer (☰) и панели разделов
  const sideButtons = document.querySelectorAll(".side-btn");
  const sidebarNav = document.getElementById("sidebarNav");
  const openDrawerBtn = document.getElementById("openDrawerBtn");
  const headerDrawerBtn = document.getElementById("headerDrawerBtn");
  const closeDrawerBtn = document.getElementById("closeDrawerBtn");
  const drawerBackdrop = document.getElementById("drawerBackdrop");
  const mobileCurrentSectionLabel = document.getElementById("mobileCurrentSectionLabel");
  const sectionPanels = {
    video: document.getElementById("secPanelVideo"),
    ppe: document.getElementById("secPanelPpe"),
    risks: document.getElementById("secPanelRisks"),
    mistakes: document.getElementById("secPanelMistakes"),
    trainer: document.getElementById("secPanelTrainer"),
    emergency: document.getElementById("secPanelEmergency"),
    checklist: document.getElementById("secPanelChecklist"),
    poster: document.getElementById("secPanelPoster"),
    quiz: document.getElementById("secPanelQuiz"),
    docs: document.getElementById("secPanelDocs"),
    safety: document.getElementById("secPanelSafety"),
    glossary: document.getElementById("secPanelGlossary")
  };

  const videoPlayerWrap = document.getElementById("videoPlayerWrap");
  const videoPlaceholderWrap = document.getElementById("videoPlaceholderWrap");
  const briefingVideo = document.getElementById("briefingVideo");
  const videoPlaceholderText = document.getElementById("videoPlaceholderText");
  const videoTranscriptBox = document.getElementById("videoTranscriptBox");
  const videoTranscriptBody = document.getElementById("videoTranscriptBody");
  const posterContainer = document.getElementById("posterContainer");
  const printPosterBtn = document.getElementById("printPosterBtn");
  const ppeTabCards = document.getElementById("ppeTabCards");
  const emergencyCasesList = document.getElementById("emergencyCasesList");
  const checklistItems = document.getElementById("checklistItems");
  const checklistProgress = document.getElementById("checklistProgress");
  const sidebarCheckBadge = document.getElementById("sidebarCheckBadge");
  const sidebarTrainerBadge = document.getElementById("sidebarTrainerBadge");
  const sidebarQuizBadge = document.getElementById("sidebarQuizBadge");
  const mobileBottomNav = document.getElementById("mobileBottomNav");
  const mbnMenuBtn = document.getElementById("mbnMenuBtn");
  const mbnSectionBtns = Array.from(document.querySelectorAll(".mbn-btn[data-section]"));
  const quizContainer = document.getElementById("quizContainer");
  const resetQuizBtn = document.getElementById("resetQuizBtn");
  const docsDownloadList = document.getElementById("docsDownloadList");

  // Элементы замка и просмотрщика PDF
  const docsLockBox = document.getElementById("docsLockBox");
  const docsUnlockedBox = document.getElementById("docsUnlockedBox");
  const docsPassInput = document.getElementById("docsPassInput");
  const docsUnlockBtn = document.getElementById("docsUnlockBtn");
  const docsPassError = document.getElementById("docsPassError");
  const docsLockAgainBtn = document.getElementById("docsLockAgainBtn");
  const docsAccessSourceLabel = document.getElementById("docsAccessSourceLabel");
  const pdfViewerDialog = document.getElementById("pdfViewerDialog");
  const pdfViewerTitle = document.getElementById("pdfViewerTitle");
  const pdfViewerFrame = document.getElementById("pdfViewerFrame");
  const pdfOpenTabLink = document.getElementById("pdfOpenTabLink");
  const pdfDownloadLink = document.getElementById("pdfDownloadLink");
  const closePdfViewerBtn = document.getElementById("closePdfViewerBtn");

  // Модальные окна
  const glossaryDialog = document.getElementById("glossaryDialog");
  const closeGlossaryBtn = document.getElementById("closeGlossaryBtn");
  const glossarySearch = document.getElementById("glossarySearch");
  const glossaryList = document.getElementById("glossaryList");

  const masterDialog = document.getElementById("masterDialog");
  const openMasterBtn = document.getElementById("openMasterBtn");
  const closeMasterBtn = document.getElementById("closeMasterBtn");
  const masterGuideList = document.getElementById("masterGuideList");

  const sosDialog = document.getElementById("sosDialog");
  const openSosBtn = document.getElementById("openSosBtn");
  const openSosFromTabBtn = document.getElementById("openSosFromTabBtn");
  const closeSosBtn = document.getElementById("closeSosBtn");
  const sosBody = document.getElementById("sosBody");

  const imageZoomDialog = document.getElementById("imageZoomDialog");
  const zoomImage = document.getElementById("zoomImage");
  const zoomCaption = document.getElementById("zoomCaption");
  const closeZoomBtn = document.getElementById("closeZoomBtn");

  const journalAllBody = document.getElementById("journalAllBody");
  const clearJournalBtn = document.getElementById("clearJournalBtn");

  let currentProfession = null;
  let currentBriefing = data.briefingTypes[0];
  let currentSection = "video";
  let currentRiskFilter = "all";

  // Расчёт персонального статуса обучения для конкретной специальности работника
  function computeAccountStatus(acc) {
    const prof = data.professions.find((p) => p.id === acc.profId) || data.professions[0];
    const accProg = getAccountProgress(acc.id);
    const totalChecks = prof.checklist.length;
    const isToday = accProg.checkDate === getTodayISO();
    const doneChecks = isToday
      ? prof.checklist.filter((_, idx) => Boolean(accProg.checks[`${prof.id}_${idx}`])).length
      : 0;
    const examInfo = getExamCycleInfo(accProg, prof.id);
    const testPassed = examInfo.passed;
    const trainerPassed = Boolean(accProg.passedTrainers && accProg.passedTrainers[prof.id]);
    // Готовность = среднее трёх модулей: чек-лист, тренажёр СИЗ и тест
    const pct = Math.round(
      ((doneChecks / Math.max(1, totalChecks) + (trainerPassed ? 1 : 0) + (testPassed ? 1 : 0)) / 3) * 100
    );
    const myRecords = getJournalHistory().filter((it) =>
      it.accountId ? it.accountId === acc.id && it.profId === prof.id : it.prof === prof.title
    );
    const myProtocols = myRecords.length;
    return {
      prof,
      totalChecks,
      doneChecks,
      testPassed,
      examInfo,
      trainerPassed,
      pct,
      myProtocols,
      lastRecord: myRecords[0] || null
    };
  }

  // Расчёт ориентировочной даты следующего повторного инструктажа (раз в 3 мес. по ГОСТ 12.0.004 для опасных профессий)
  function getNextBriefingDateLabel(acc) {
    const baseTs = acc && acc.createdAt ? new Date(acc.createdAt).getTime() : Date.now();
    const baseDate = Number.isFinite(baseTs) ? new Date(baseTs) : new Date();
    const nextDate = new Date(baseDate);
    nextDate.setMonth(nextDate.getMonth() + 3);
    return nextDate.toLocaleDateString("ru-RU");
  }

  function updateSidebarBadges() {
    if (!currentProfession) return;
    const pid = currentProfession.id;
    const examInfo = getExamCycleInfo(progress, pid);
    const quizPassed = examInfo.passed;
    const trainerPassed = Boolean(progress.passedTrainers && progress.passedTrainers[pid]);
    if (sidebarTrainerBadge) {
      const tTotal = (currentProfession.ppeTrainer || []).length || 3;
      sidebarTrainerBadge.textContent = trainerPassed ? `✓ ${tTotal}/${tTotal}` : `0/${tTotal}`;
      sidebarTrainerBadge.classList.toggle("side-badge-ok", trainerPassed);
      sidebarTrainerBadge.classList.toggle("side-badge-warn", !trainerPassed);
    }
    if (sidebarQuizBadge) {
      sidebarQuizBadge.textContent = quizPassed ? "✓ Сдан" : examInfo.expired ? "Просрочен" : `0/${currentProfession.quiz.length}`;
      sidebarQuizBadge.classList.toggle("side-badge-ok", quizPassed);
      sidebarQuizBadge.classList.toggle("side-badge-warn", !quizPassed);
    }
  }

  function formatShortWorkerName(fullName) {
    const parts = String(fullName || "").trim().split(/\s+/).filter(Boolean);
    if (!parts.length) return "Профиль";
    if (parts.length === 1) return parts[0];
    if (parts.length === 2) return `${parts[0]} ${parts[1][0]}.`;
    return `${parts[0]} ${parts[1][0]}.${parts[2][0]}.`;
  }

  function updateAccountUI() {
    const acc = getActiveAccount();
    const adminActive = isAdminSession() && !acc;
    progress = loadProgress();
    if (acc) {
      const role = getAccountRole(acc);
      const roleShort = role === "master" ? "Мастер" : role === "ot" ? "ОТиПБ" : "";
      headerAccountLabel.textContent = roleShort
        ? `${roleShort}: ${formatShortWorkerName(acc.fullName)}`
        : formatShortWorkerName(acc.fullName);
      openAccountBtn.classList.add("signed-in");
      checklistGuestHint.hidden = true;
      quizGuestHint.hidden = true;
      checklistSubtitle.textContent = "Отметки обновляются ежедневно и сохраняются в вашем профиле";
    } else if (adminActive) {
      headerAccountLabel.textContent = "Админ (ot1ze)";
      openAccountBtn.classList.add("signed-in");
      checklistGuestHint.hidden = true;
      quizGuestHint.hidden = true;
      checklistSubtitle.textContent = "Режим администратора";
    } else {
      headerAccountLabel.textContent = "Аккаунт";
      openAccountBtn.classList.remove("signed-in");
      checklistGuestHint.hidden = false;
      quizGuestHint.hidden = false;
      checklistSubtitle.textContent = "Гостевой режим (для сохранения статуса войдите в аккаунт)";
    }
    updateHomeDashboard();
    renderAboutScreenState();
    renderOnboardingState();
    if (currentProfession) {
      renderProfOnboardingState();
      updateSidebarBadges();
    }
  }

  const aboutTopStrip = document.getElementById("aboutTopStrip");
  const aboutTopOpenBtn = document.getElementById("aboutTopOpenBtn");
  const aboutAccordionWrap = document.getElementById("aboutAccordionWrap");
  let aboutExpandedByUser = false;

  function renderAboutScreenState() {
    if (aboutAccordionWrap) aboutAccordionWrap.classList.toggle("open", aboutExpandedByUser);
    if (aboutTopStrip) aboutTopStrip.hidden = false;
    if (aboutTopOpenBtn) {
      aboutTopOpenBtn.innerHTML = aboutExpandedByUser ? "Свернуть описание &#9652;" : "Зачем нужен сайт? &#9662;";
    }
    aboutCompactSlot.hidden = true;
    aboutHideBtn.hidden = true;
  }

  function openAboutPanelAnimated() {
    aboutExpandedByUser = true;
    renderAboutScreenState();
  }

  function closeAboutPanelAnimated() {
    aboutExpandedByUser = false;
    renderAboutScreenState();
  }

  if (aboutTopOpenBtn) {
    aboutTopOpenBtn.addEventListener("click", () => {
      if (aboutExpandedByUser) closeAboutPanelAnimated();
      else openAboutPanelAnimated();
    });
  }

  aboutShowBtn.addEventListener("click", () => {
    openAboutPanelAnimated();
    window.scrollTo({ top: 0, behavior: "smooth" });
  });

  aboutHideBtn.addEventListener("click", closeAboutPanelAnimated);

  aboutScrollProfsBtn.addEventListener("click", () => {
    const target = document.getElementById("riskFilterBar") || professionsGrid;
    if (target) {
      const top = target.getBoundingClientRect().top + window.scrollY - 90;
      window.scrollTo({ top: Math.max(0, top), behavior: "smooth" });
    }
  });

  // Интерактивное краткое обучение по сайту (с подсветкой и стрелками)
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

  let onbStepIndex = 0;
  let onbHighlightedEl = null;
  const onbPointerEl = document.createElement("div");
  onbPointerEl.className = "onb-pointer";
  onbPointerEl.hidden = true;
  document.body.appendChild(onbPointerEl);

  let activePointerLabel = "";

  function syncStickyOnboardingOffset() {
    const headerEl = document.querySelector(".header");
    const topPx = (headerEl ? headerEl.offsetHeight : 76) + 8;
    onboardingTopSlot.style.top = `${topPx}px`;
    profOnboardingSlot.style.top = `${topPx}px`;
  }

  let pointerRafPending = false;

  function schedulePointerUpdate() {
    if (pointerRafPending) return;
    pointerRafPending = true;
    requestAnimationFrame(() => {
      pointerRafPending = false;
      positionOnboardingPointer();
    });
  }

  function positionOnboardingPointer() {
    const homeActive = !onboardingTopSlot.hidden && !homeScreen.hidden;
    const profActive = !profOnboardingSlot.hidden && !professionScreen.hidden;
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
      // Для шапки ставим метку сразу под подсвеченными кнопками шапки
      top = rect.bottom + 8;
      left = Math.min(Math.max(10, rect.left + rect.width / 2 - pointerWidth / 2), window.innerWidth - pointerWidth - 10);
    } else if (rect.top - pointerHeight - 10 >= cardRect.bottom + 4) {
      top = rect.top - pointerHeight - 10;
    } else if (rect.bottom + 10 + pointerHeight <= window.innerHeight - 10 && rect.bottom + 10 >= cardRect.bottom + 4) {
      top = rect.bottom + 10;
    } else {
      top = Math.min(window.innerHeight - pointerHeight - 10, Math.max(cardRect.bottom + 6, rect.top + 8));
    }

    // Синхронизируем направление стрелки, чтобы она всегда указывала на элемент
    const isBelowElement = top >= rect.bottom - 2;
    let displayLabel = activePointerLabel;
    if (isBelowElement) {
      displayLabel = displayLabel.replace(/^↓/, "↑");
    } else {
      displayLabel = displayLabel.replace(/^↑/, "↓");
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

  let manualHomeOnboardingOpen = false;

  function renderOnboardingState(shouldScroll = false) {
    clearOnboardingHighlight();

    if (homeScreen.hidden || !manualHomeOnboardingOpen) {
      onboardingTopSlot.hidden = true;
      onboardingArchiveSlot.hidden = true;
      return;
    }

    onboardingArchiveSlot.hidden = true;
    onboardingTopSlot.hidden = false;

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
      progress.onboardingDone = true;
      saveProgress();
    }
    clearOnboardingHighlight();
    renderOnboardingState(false);
  }

  onbPrevBtn.addEventListener("click", () => {
    if (onbStepIndex > 0) {
      onbStepIndex--;
      renderOnboardingState(true);
    }
  });

  onbNextBtn.addEventListener("click", () => {
    if (onbStepIndex < ONBOARDING_STEPS.length - 1) {
      onbStepIndex++;
      renderOnboardingState(true);
    } else {
      finishOnboarding();
    }
  });

  onbSkipBtn.addEventListener("click", finishOnboarding);

  restartOnboardingBtn.addEventListener("click", () => {
    manualHomeOnboardingOpen = true;
    onbStepIndex = 0;
    renderOnboardingState(true);
  });

  // Интерактивный гид внутри вкладки специальности (что где находится и что внутри разделов)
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

  let profOnbStepIndex = 0;
  let manualProfOnboardingOpen = false;

  function renderProfOnboardingState(shouldScroll = false) {
    if (professionScreen.hidden) {
      profOnboardingSlot.hidden = true;
      restartProfOnboardingBtn.hidden = true;
      return;
    }

    clearOnboardingHighlight();

    if (!manualProfOnboardingOpen) {
      profOnboardingSlot.hidden = true;
      restartProfOnboardingBtn.hidden = false;
      return;
    }

    restartProfOnboardingBtn.hidden = true;
    profOnboardingSlot.hidden = false;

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
      progress.profOnboardingDone = true;
      saveProgress();
    }
    clearOnboardingHighlight();
    renderProfOnboardingState(false);
  }

  profOnbPrevBtn.addEventListener("click", () => {
    if (profOnbStepIndex > 0) {
      profOnbStepIndex--;
      renderProfOnboardingState(true);
    }
  });

  profOnbNextBtn.addEventListener("click", () => {
    if (profOnbStepIndex < PROF_ONBOARDING_STEPS.length - 1) {
      profOnbStepIndex++;
      renderProfOnboardingState(true);
    } else {
      finishProfOnboarding();
    }
  });

  profOnbSkipBtn.addEventListener("click", finishProfOnboarding);

  restartProfOnboardingBtn.addEventListener("click", () => {
    manualProfOnboardingOpen = true;
    profOnbStepIndex = 0;
    renderProfOnboardingState(true);
  });

  window.addEventListener("scroll", schedulePointerUpdate, { passive: true });
  window.addEventListener("resize", () => {
    syncStickyOnboardingOffset();
    schedulePointerUpdate();
  });

  function refreshAllAfterAccountChange() {
    updateAccountUI();
    renderProfessions(profSearchInput.value);
    if (currentProfession) {
      renderChecklist();
      renderQuiz(currentProfession.quiz);
      renderDocsState();
    }
  }

  // Живой дашборд статуса обучения: скрыт для гостя, персонализирован под роль и специальность после входа
  function setDashboardMetricLabels(l1, l2, l3, openBtnLong, openBtnShort, ariaLabels = null) {
    const tiles = heroDashboard ? heroDashboard.querySelectorAll(".dash-metric") : [];
    const texts = [l1, l2, l3];
    tiles.forEach((tile, idx) => {
      const lbl = tile.querySelector(":scope > span:last-child");
      if (lbl && texts[idx]) lbl.textContent = texts[idx];
      const aria = (ariaLabels && ariaLabels[idx]) || texts[idx];
      if (aria) tile.setAttribute("aria-label", aria);
    });
    if (dashOpenMyProfBtn) {
      const longEl = dashOpenMyProfBtn.querySelector(".lbl-long");
      const shortEl = dashOpenMyProfBtn.querySelector(".lbl-short");
      if (longEl && openBtnLong) longEl.textContent = openBtnLong;
      if (shortEl && openBtnShort) shortEl.textContent = openBtnShort;
    }
  }

  function updateHomeDashboard() {
    const acc = getActiveAccount();
    const adminActive = isAdminSession() && !acc;
    const dashTitleLine = document.getElementById("dashTitleLine");
    const dashIotFlag = document.getElementById("dashIotFlag");
    const splitHero = document.getElementById("splitHero");
    const heroMainIntro = document.getElementById("heroMainIntro");
    const heroManagerLeft = document.getElementById("heroManagerLeft");
    const dashManagerTools = document.getElementById("dashManagerTools");

    const isRoleManager = Boolean(
      adminActive || (acc && (getAccountRole(acc) === "master" || getAccountRole(acc) === "ot"))
    );

    if (splitHero) splitHero.classList.toggle("is-manager-mode", isRoleManager);
    if (heroMainIntro) heroMainIntro.hidden = isRoleManager;
    if (heroManagerLeft) heroManagerLeft.hidden = !isRoleManager;
    if (dashManagerTools) dashManagerTools.hidden = !isRoleManager;

    if (!acc && !adminActive) {
      heroGuestBox.hidden = false;
      heroDashboard.hidden = true;
      return;
    }

    heroGuestBox.hidden = true;
    heroDashboard.hidden = false;

    if (adminActive) {
      const allAccs = loadAccounts();
      const pendingCount = allAccs.filter((a) => getAccountRole(a) !== "worker" && !isAccountApproved(a)).length;
      const workerCount = allAccs.filter((a) => getAccountRole(a) === "worker").length;
      setDashboardMetricLabels(
        "Работников",
        "Заявки на роль",
        "Всего аккаунтов",
        "Управление и заявки \u2192",
        "Админка \u2192",
        [
          "Открыть профиль администратора: Работников",
          "Открыть профиль администратора: Заявки на роль",
          "Открыть профиль администратора: Всего аккаунтов"
        ]
      );
      if (dashTitleLine) dashTitleLine.textContent = "Администрирование";
      dashProfTitle.textContent = "Панель администратора";
      if (dashProfEmblem) {
        dashProfEmblem.className = "dash-prof-emblem dash-emblem-admin";
        dashProfEmblem.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><circle cx="12" cy="11" r="2.5"/></svg>`;
      }
      dashWorkerMeta.textContent = "ot1ze • Управление ролями, заявками и KPI";
      dashIotLine.textContent = pendingCount ? `Заявок на роль: ${pendingCount}` : "Новых заявок на роль нет";
      if (dashIotFlag) dashIotFlag.hidden = true;
      if (dashJournalMini) dashJournalMini.hidden = true;
      dashReadyBadge.textContent = "Админ";
      dashProgressFill.style.width = "100%";
      dashTrainerStatus.textContent = `${workerCount} чел.`;
      dashTestStatus.textContent = pendingCount ? `${pendingCount} ждёт` : "0 ждёт";
      dashChecksCount.textContent = `${allAccs.length} акк.`;
      dashNextStep.hidden = true;
      if (typeof renderHeroDueWorkers === "function") renderHeroDueWorkers();
      if (typeof renderHeroHazardsFeed === "function") renderHeroHazardsFeed();
      return;
    }

    const role = getAccountRole(acc);
    const approved = isAccountApproved(acc);

    if (role === "master" || role === "ot") {
      const allWorkers = loadAccounts().filter((w) => getAccountRole(w) === "worker");
      const scopedWorkers = role === "master" ? allWorkers.filter((w) => w.profId === acc.profId) : allWorkers;
      const readyCount = scopedWorkers.filter((w) => {
        const st = computeAccountStatus(w);
        return st.testPassed && st.doneChecks === st.totalChecks;
      }).length;
      const profObj = data.professions.find((p) => p.id === acc.profId) || data.professions[0];
      const { name: cleanProfName } = splitProfTitleRank(profObj.title);
      setDashboardMetricLabels(
        "В зоне контроля",
        "Допущены сегодня",
        "Без допуска",
        role === "ot" ? "Контроль ОТиПБ \u2192" : "Открыть мою профессию \u2192",
        role === "ot" ? "Контроль \u2192" : "Профессия \u2192",
        [
          "Открыть список работников: В зоне контроля",
          "Открыть список работников: Допущены сегодня",
          "Открыть список работников: Без допуска"
        ]
      );

      if (dashTitleLine) dashTitleLine.textContent = role === "ot" ? "Контроль ОТиПБ" : "Контроль участка";
      dashProfTitle.textContent = role === "ot" ? "Охрана труда и промбезопасность" : `Мастер: ${cleanProfName}`;
      if (dashProfEmblem) {
        if (role === "ot") {
          dashProfEmblem.className = "dash-prof-emblem dash-emblem-ot";
          dashProfEmblem.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><polyline points="9 12 11 14 15 10"/></svg>`;
        } else {
          dashProfEmblem.className = `dash-prof-emblem prof-theme-${profObj.id}`;
          dashProfEmblem.innerHTML = getProfVisual(profObj.id).svg;
        }
      }
      dashWorkerMeta.textContent = `${acc.fullName} • ${ROLE_LABELS[role]}${approved ? "" : " (ожидает одобрения)"}`;
      dashIotLine.textContent = approved
        ? role === "ot"
          ? "Доступ ко всем 6 специальностям предприятия"
          : `${cleanProfName} • ${profObj.iotNumber}`
        : "Доступ закрыт до подтверждения администратором";
      if (dashIotFlag) dashIotFlag.hidden = true;
      if (dashJournalMini) dashJournalMini.hidden = true;
      dashReadyBadge.textContent = approved ? `${readyCount}/${scopedWorkers.length}` : "Ожидает";
      dashProgressFill.style.width = approved && scopedWorkers.length ? `${Math.round((readyCount / scopedWorkers.length) * 100)}%` : "0%";
      dashTrainerStatus.textContent = approved ? `${scopedWorkers.length} чел.` : "Закрыто";
      dashTestStatus.textContent = approved ? `${readyCount} доп.` : "Закрыто";
      dashChecksCount.textContent = approved ? `${scopedWorkers.length - readyCount} не доп.` : "—";

      if (!approved) {
        dashNextStep.hidden = false;
        dashNextStepLong.textContent = "Аккаунт ждёт одобрения администратора — открыть профиль →";
        dashNextStepShort.textContent = "Ожидает одобрения →";
        dashNextStepIco.innerHTML = DASH_STEP_ICONS.checklist;
        dashNextStep.dataset.sec = "__open_profile__";
        dashNextStep.classList.remove("is-done");
      } else {
        dashNextStep.hidden = true;
      }
      if (typeof renderHeroDueWorkers === "function") renderHeroDueWorkers();
      if (typeof renderHeroHazardsFeed === "function") renderHeroHazardsFeed();
      return;
    }

    dashNextStep.hidden = false;
    if (dashTitleLine) dashTitleLine.textContent = "Статус обучения";
    if (dashIotFlag) dashIotFlag.hidden = false;
    if (dashJournalMini) dashJournalMini.hidden = false;

    setDashboardMetricLabels(
      "Тренажёр СИЗ",
      "Экзамен (30 дн.)",
      "Чек-лист сегодня",
      "Открыть мою профессию \u2192",
      "Профессия \u2192",
      [
        "Открыть тренажёр СИЗ",
        "Открыть тест по профессии",
        "Открыть чек-лист смены"
      ]
    );
    const status = computeAccountStatus(acc);
    const { name: cleanProfName, rank: cleanProfRank } = splitProfTitleRank(status.prof.title);
    dashProfTitle.textContent = cleanProfRank ? `${cleanProfName} (${cleanProfRank})` : cleanProfName;
    if (dashProfEmblem) {
      dashProfEmblem.className = `dash-prof-emblem prof-theme-${status.prof.id}`;
      dashProfEmblem.innerHTML = getProfVisual(status.prof.id).svg;
    }
    dashWorkerMeta.textContent = acc.tabNum ? `${acc.fullName} • Таб.\u00A0№${acc.tabNum}` : acc.fullName;
    dashIotLine.textContent = status.prof.iotNumber;
    dashReadyBadge.textContent = `${status.pct}%`;
    dashProgressFill.style.width = `${status.pct}%`;
    dashTrainerStatus.textContent = status.trainerPassed ? "Пройден" : "Не пройден";
    dashTestStatus.textContent = status.testPassed
      ? `Сдан (${status.examInfo.daysLeft} дн.)`
      : status.examInfo.expired
        ? "Просрочен"
        : "Не сдан";
    dashChecksCount.textContent = `${status.doneChecks} / ${status.totalChecks}`;
    dashJournalMini.textContent = status.myProtocols
      ? `Мои протоколы: ${status.myProtocols}`
      : "Протоколов нет";

    const remainingChecks = status.totalChecks - status.doneChecks;
    if (!status.trainerPassed) {
      dashNextStepLong.textContent = "Следующий шаг: пройдите тренажёр СИЗ \u2192";
      dashNextStepShort.textContent = "Тренажёр СИЗ \u2192";
      dashNextStepIco.innerHTML = DASH_STEP_ICONS.trainer;
      dashNextStep.dataset.sec = "trainer";
      dashNextStep.classList.remove("is-done");
    } else if (!status.testPassed) {
      dashNextStepLong.textContent = status.examInfo.expired
        ? "Срок экзамена (30 дн.) истёк — пересдайте экзамен \u2192"
        : "Следующий шаг: сдайте экзамен по профессии \u2192";
      dashNextStepShort.textContent = status.examInfo.expired ? "Пересдать экзамен \u2192" : "Экзамен \u2192";
      dashNextStepIco.innerHTML = DASH_STEP_ICONS.quiz;
      dashNextStep.dataset.sec = "quiz";
      dashNextStep.classList.remove("is-done");
    } else if (remainingChecks > 0) {
      const checksWord = plural(remainingChecks, "пункт", "пункта", "пунктов");
      dashNextStepLong.textContent = `Следующий шаг: отметьте ${remainingChecks} ${checksWord} чек-листа \u2192`;
      dashNextStepShort.textContent = `Чек-лист: осталось ${remainingChecks} \u2192`;
      dashNextStepIco.innerHTML = DASH_STEP_ICONS.checklist;
      dashNextStep.dataset.sec = "checklist";
      dashNextStep.classList.remove("is-done");
    } else {
      dashNextStepLong.textContent = "Все модули пройдены — допуск к смене \u2713";
      dashNextStepShort.textContent = "Всё пройдено \u2713";
      dashNextStepIco.innerHTML = DASH_STEP_ICONS.done;
      dashNextStep.dataset.sec = "";
      dashNextStep.classList.add("is-done");
    }
  }

  // Полоса фильтров ключевых рисков
  function renderRiskFilters() {
    riskFilterBar.innerHTML = data.riskFilters
      .map(
        (f) =>
          `<button type="button" class="risk-chip${f.id === currentRiskFilter ? " active" : ""}" data-risk="${f.id}">${f.label}</button>`
      )
      .join("");

    riskFilterBar.querySelectorAll(".risk-chip").forEach((btn) => {
      btn.addEventListener("click", () => {
        currentRiskFilter = btn.dataset.risk;
        renderRiskFilters();
        renderProfessions(profSearchInput.value);
      });
    });
  }

  // Кнопка «Вводный ролик о сайте»: открывает обзорный видеоролик о возможностях портала
  heroQuickVideoBtn.addEventListener("click", () => {
    quickVideoDialog.showModal();
  });
  closeQuickVideoBtn.addEventListener("click", () => {
    quickVideoPlayer.pause();
    quickVideoDialog.close();
  });
  quickVideoDialog.addEventListener("click", (e) => {
    if (e.target === quickVideoDialog) {
      quickVideoPlayer.pause();
      quickVideoDialog.close();
    }
  });

  // Минималистичные SVG-эмблемы и акценты для каждой профессии (чтобы карточки сразу различались)
  const PROFESSION_VISUALS = {
    steelmaker: {
      tag: "Расплав 1600 °C",
      sub: "Конвертер и ковш",
      svg: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
        <path d="M5 7h10l-1.5 7.5a3 3 0 0 1-3 2.5H8.5a3 3 0 0 1-3-2.5L4 7z"/>
        <path d="M15 8h2.5a2 2 0 0 1 0 4H14.2"/>
        <path d="M9.5 17v3"/>
        <path d="M18.5 14c1.3 1.5 2 2.7 2 3.8a2 2 0 1 1-4 0c0-1.1.7-2.3 2-3.8z"/>
        <path d="M8 3.5c0 .9.8 1.2.8 2M11 3c0 .9.8 1.2.8 2"/>
      </svg>`
    },
    roller: {
      tag: "Прокатный стан",
      sub: "Валки и стальная полоса",
      svg: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
        <circle cx="12" cy="7" r="3.5"/>
        <circle cx="12" cy="17" r="3.5"/>
        <line x1="2.5" y1="12" x2="21.5" y2="12"/>
        <polyline points="18.5 9.5 21.5 12 18.5 14.5"/>
      </svg>`
    },
    mechanic: {
      tag: "Механизмы и ГПМ",
      sub: "Монтаж и LOTO",
      svg: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
        <path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z"/>
      </svg>`
    },
    blast_furnace: {
      tag: "Доменная печь • CO",
      sub: "Выпуск чугуна и шлака",
      svg: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
        <path d="M9 3h6l2 8 1.5 9h-13L7 11l2-8z"/>
        <line x1="7" y1="11" x2="17" y2="11"/>
        <path d="M12 14.5c1.2 1.2 1.8 2.2 1.8 3.2a1.8 1.8 0 1 1-3.6 0c0-1 .6-2 1.8-3.2z"/>
        <path d="M7.5 5.5H4.5V9"/>
      </svg>`
    },
    electrician: {
      tag: "Электроустановки",
      sub: "До и свыше 1000 В",
      svg: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
        <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>
        <polygon points="13 7 8.5 13 12 13 11 17 15.5 11 12 11 13 7"/>
      </svg>`
    },
    belaz: {
      tag: "Карьерный самосвал",
      sub: "БелАЗ 130+ т",
      svg: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
        <path d="M3 7h11l2 5h4.5a1.5 1.5 0 0 1 1.5 1.5V16h-2"/>
        <path d="M3 7l1.2 9h3.3"/>
        <path d="M11.5 16h5"/>
        <path d="M15 9.5h3.5l1.5 2.5"/>
        <circle cx="7.5" cy="17.5" r="2.5"/>
        <circle cx="17.5" cy="17.5" r="2.5"/>
      </svg>`
    }
  };

  function getProfVisual(profId) {
    return PROFESSION_VISUALS[profId] || PROFESSION_VISUALS.mechanic;
  }

  // 1. Отрисовка информативных карточек профессий (поиск + фильтр рисков)
  function renderProfessions(filter = "") {
    const q = filter.trim().toLowerCase();
    const list = data.professions.filter((p) => {
      const matchesText =
        p.title.toLowerCase().includes(q) ||
        p.department.toLowerCase().includes(q) ||
        p.iotNumber.toLowerCase().includes(q) ||
        p.description.toLowerCase().includes(q);
      const matchesRisk = currentRiskFilter === "all" || (p.riskTags && p.riskTags.includes(currentRiskFilter));
      return matchesText && matchesRisk;
    });

    professionsGrid.innerHTML = "";
    if (!list.length) {
      professionsGrid.innerHTML = '<p class="muted">По выбранному фильтру профессия не найдена.</p>';
      return;
    }

    const acc = getActiveAccount();
    const adminActive = isAdminSession() && !acc;
    const role = acc ? getAccountRole(acc) : "guest";
    const hasPriorityProf = Boolean(acc && !adminActive && (role === "worker" || role === "master"));

    const orderedList = hasPriorityProf
      ? [...list].sort((a, b) => (a.id === acc.profId ? -1 : b.id === acc.profId ? 1 : 0))
      : list;

    orderedList.forEach((prof) => {
      const isMine = hasPriorityProf && acc.profId === prof.id;
      const isPassed = Boolean(hasPriorityProf && progress.passedQuizzes[prof.id]);
      const statusBadges = hasPriorityProf && isPassed ? '<span class="prof-card-done">&#10003; Сдано</span>' : "";
      const visual = getProfVisual(prof.id);

      const { name: cleanTitle, rank: profRank } = splitProfTitleRank(prof.title);
      const card = document.createElement("div");
      card.className = `prof-card prof-card-anim${isMine ? " prof-card-mine" : ""}`;
      card.innerHTML = `
        <div class="prof-card-cover prof-theme-${prof.id}" aria-hidden="true">
          <div class="prof-emblem-box">${visual.svg}</div>
          <div class="prof-cover-meta">
            <span class="prof-cover-tag">${visual.tag}</span>
            <span class="prof-cover-sub">${visual.sub}</span>
          </div>
        </div>
        <div class="prof-card-head-row">
          <div class="prof-card-head-text">
            <span class="prof-card-title">${cleanTitle}</span>
            ${profRank ? `<span class="prof-rank-badge">${profRank}</span>` : ""}
          </div>
          <button type="button" class="prof-card-help" aria-expanded="false" aria-label="Показать цех, ИОТ и описание" title="Цех, ИОТ и описание">?</button>
        </div>
        <div class="prof-card-details">
          <div class="prof-card-details-inner">
            <div class="prof-card-details-box">
              <div class="prof-card-details-badges">
                <span class="prof-card-dept">${prof.department}</span>
                <span class="prof-card-iot mono">${prof.iotNumber}</span>
              </div>
              <span class="prof-card-desc">${prof.description}</span>
            </div>
          </div>
        </div>
        <div class="prof-card-footer-row">
          <button type="button" class="prof-card-cta">Открыть инструктаж &rarr;</button>
          ${statusBadges ? `<div class="prof-card-badges">${statusBadges}</div>` : ""}
        </div>
      `;
      const helpBtn = card.querySelector(".prof-card-help");
      helpBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        const expanded = card.classList.toggle("prof-card-open");
        helpBtn.setAttribute("aria-expanded", String(expanded));
      });
      card.addEventListener("click", () => openProfession(prof, "video", true));
      professionsGrid.appendChild(card);
    });
    updateHomeDashboard();
  }

  profSearchInput.addEventListener("input", (e) => renderProfessions(e.target.value));

  // Выделяет разряд из названия профессии в отдельный аккуратный бейдж
  function splitProfTitleRank(rawTitle) {
    const match = String(rawTitle || "").match(/\(([^)]*\sр\.)\)/i);
    if (!match) return { name: rawTitle, rank: "" };
    const clean = rawTitle.replace(match[0], "").replace(/\s{2,}/g, " ").trim();
    const rankNum = match[1].replace(/\s*р\.?/i, "").trim();
    return { name: clean, rank: `${rankNum} разряд` };
  }

  const profRankBadge = document.getElementById("profRankBadge");
  const profHeaderDeptBadge = document.getElementById("profHeaderDeptBadge");
  const profDetailsToggleBtn = document.getElementById("profDetailsToggleBtn");
  const profHeaderDetailsWrap = document.getElementById("profHeaderDetailsWrap");
  const toggleBriefingMetaBtn = document.getElementById("toggleBriefingMetaBtn");
  const toggleBriefingFocusBtn = document.getElementById("toggleBriefingFocusBtn");
  const briefingMetaWrap = document.getElementById("briefingMetaWrap");
  const briefingFocusWrap = document.getElementById("briefingFocusWrap");

  function setupToggleButton(btn, wrap) {
    if (!btn || !wrap) return;
    btn.addEventListener("click", () => {
      const willOpen = !wrap.classList.contains("open");
      wrap.classList.toggle("open", willOpen);
      btn.setAttribute("aria-expanded", String(willOpen));
      btn.classList.toggle("is-open", willOpen);
    });
  }
  setupToggleButton(profDetailsToggleBtn, profHeaderDetailsWrap);
  setupToggleButton(toggleBriefingMetaBtn, briefingMetaWrap);
  setupToggleButton(toggleBriefingFocusBtn, briefingFocusWrap);

  // 2. Открытие профессии (с поддержкой кнопки «Назад» через History API)
  function openProfession(prof, section = "video", pushHistory = true) {
    currentProfession = prof;
    currentBriefing = data.briefingTypes[0];

    const { name: cleanTitle, rank: profRank } = splitProfTitleRank(prof.title);
    profBadge.textContent = prof.department;
    if (profHeaderDeptBadge) profHeaderDeptBadge.textContent = prof.department;
    profIotBadge.textContent = `На базе ${prof.iotNumber}`;
    if (typeof refreshSiteBg === "function") refreshSiteBg();
    profHeaderEmblem.className = `prof-header-emblem prof-theme-${prof.id}`;
    profHeaderEmblem.innerHTML = getProfVisual(prof.id).svg;
    profHeaderSceneImg.src = `media/professions/${prof.id}.webp`;
    profHeaderSceneImg.alt = `${cleanTitle} - схема рабочего места`;
    profTitle.textContent = cleanTitle;
    if (profRankBadge) {
      profRankBadge.textContent = profRank;
      profRankBadge.hidden = !profRank;
    }
    profDesc.textContent = prof.description;

    // Сворачиваем второстепенные справочные блоки по умолчанию
    [
      [profDetailsToggleBtn, profHeaderDetailsWrap],
      [toggleBriefingMetaBtn, briefingMetaWrap],
      [toggleBriefingFocusBtn, briefingFocusWrap],
    ].forEach(([btn, wrap]) => {
      if (wrap) wrap.classList.remove("open");
      if (btn) {
        btn.setAttribute("aria-expanded", "false");
        btn.classList.remove("is-open");
      }
    });

    homeScreen.hidden = true;
    professionScreen.hidden = false;
    headerDrawerBtn.hidden = false;
    if (mobileBottomNav) mobileBottomNav.hidden = false;
    document.body.classList.add("has-bottom-nav");
    clearOnboardingHighlight();

    switchSection(section, false);
    renderBriefingButtons();
    renderBriefingContent();
    renderPoster();
    renderPpeTab();
    renderPpeTrainer();
    renderEmergencyCases();
    renderQuiz(currentProfession.quiz);
    renderDocsState();
    updateSidebarBadges();
    renderProfOnboardingState(false);

    if (pushHistory) {
      try {
        history.pushState({ screen: "prof", profId: prof.id, section }, "", `?prof=${prof.id}`);
      } catch {}
    }

    document.documentElement.classList.remove("boot-prof");
    window.scrollTo({ top: 0, behavior: pushHistory ? "smooth" : "instant" });
  }

  // Возврат на главную (визуально)
  function showHomeScreen(pushHistory = false) {
    briefingVideo.pause();
    professionScreen.hidden = true;
    homeScreen.hidden = false;
    headerDrawerBtn.hidden = true;
    if (mobileBottomNav) mobileBottomNav.hidden = true;
    document.body.classList.remove("has-bottom-nav");
    closeDrawer();
    clearOnboardingHighlight();
    profOnboardingSlot.hidden = true;
    restartProfOnboardingBtn.hidden = true;
    currentProfession = null;
    if (typeof refreshSiteBg === "function") refreshSiteBg();
    renderProfessions(profSearchInput.value);
    renderOnboardingState();
    document.documentElement.classList.remove("boot-prof");
    window.scrollTo({ top: 0, behavior: pushHistory ? "smooth" : "instant" });
  }

  // Кнопка "Все профессии" и логотип
  function goHome(pushHistory = true) {
    if (pushHistory && !professionScreen.hidden) {
      try {
        history.pushState({ screen: "home" }, "", window.location.pathname);
      } catch {}
    }
    showHomeScreen(pushHistory);
  }

  backToHomeBtn.addEventListener("click", () => goHome(true));
  document.getElementById("brandHomeBtn").addEventListener("click", () => goHome(true));

  // Обработка системной кнопки «Назад» в браузере / на телефоне
  window.addEventListener("popstate", (e) => {
    const state = e.state;
    const params = new URLSearchParams(window.location.search);
    const profId = (state && state.profId) || params.get("prof");

    if (profId) {
      const found = data.professions.find((p) => p.id === profId);
      if (found) {
        if (!currentProfession || currentProfession.id !== found.id) {
          openProfession(found, (state && state.section) || "video", false);
        } else if (state && state.section) {
          switchSection(state.section, false);
        }
        return;
      }
    }
    showHomeScreen();
  });

  // 3. Переключение разделов левого бокового меню + мобильный Drawer (☰)
  function openDrawer() {
    sidebarNav.classList.add("open");
    drawerBackdrop.hidden = false;
    document.body.classList.add("drawer-open");
    openDrawerBtn.setAttribute("aria-expanded", "true");
  }

  function closeDrawer() {
    sidebarNav.classList.remove("open");
    drawerBackdrop.hidden = true;
    document.body.classList.remove("drawer-open");
    openDrawerBtn.setAttribute("aria-expanded", "false");
  }

  openDrawerBtn.addEventListener("click", openDrawer);
  headerDrawerBtn.addEventListener("click", openDrawer);
  closeDrawerBtn.addEventListener("click", closeDrawer);
  drawerBackdrop.addEventListener("click", closeDrawer);

  // Если меню открыли на телефоне и расширили окно до ПК — автоматически убираем затемнение
  const desktopDrawerMq = window.matchMedia && window.matchMedia("(min-width: 821px)");
  if (desktopDrawerMq) {
    const syncDrawerOnDesktop = (e) => {
      if (e.matches) closeDrawer();
    };
    if (desktopDrawerMq.addEventListener) desktopDrawerMq.addEventListener("change", syncDrawerOnDesktop);
    else if (desktopDrawerMq.addListener) desktopDrawerMq.addListener(syncDrawerOnDesktop);
  }

  function scrollToContentStage() {
    requestAnimationFrame(() => {
      const stage = document.querySelector(".content-stage");
      if (!stage) return;
      const headerEl = document.querySelector(".header");
      const headerH = headerEl ? headerEl.getBoundingClientRect().height : 76;
      const profCardEl = document.querySelector(".prof-header-card");
      let stickyProfH = 0;
      if (profCardEl && window.innerWidth >= 821) {
        const st = window.getComputedStyle(profCardEl);
        if (st.position === "sticky") stickyProfH = profCardEl.getBoundingClientRect().height;
      }
      const y = stage.getBoundingClientRect().top + window.scrollY - headerH - stickyProfH - 16;
      window.scrollTo({ top: Math.max(0, y), behavior: "smooth" });
    });
  }

  function switchSection(target, pushHistory = true) {
    currentSection = target;
    if (target !== "video") {
      briefingVideo.pause();
    }
    sideButtons.forEach((b) => {
      const isActive = b.dataset.section === target;
      b.classList.toggle("active", isActive);
      b.setAttribute("aria-selected", String(isActive));
      if (isActive && mobileCurrentSectionLabel) {
        const labelSpan = b.querySelector("span:nth-child(2)");
        if (labelSpan) mobileCurrentSectionLabel.textContent = labelSpan.textContent;
      }
    });
    Object.keys(sectionPanels).forEach((key) => {
      if (!sectionPanels[key]) return;
      const active = key === target;
      sectionPanels[key].hidden = !active;
      sectionPanels[key].classList.toggle("active", active);
    });
    if (target === "safety" && typeof renderSafetyRulesContent === "function") {
      renderSafetyRulesContent();
    }
    if (target === "glossary" && typeof renderGlossaryTab === "function") {
      renderGlossaryTab();
    }
    mbnSectionBtns.forEach((b) => {
      b.classList.toggle("active", b.dataset.section === target);
    });
    closeDrawer();

    if (pushHistory) {
      scrollToContentStage();
    }

    if (pushHistory && currentProfession) {
      try {
        history.pushState(
          { screen: "prof", profId: currentProfession.id, section: target },
          "",
          `?prof=${currentProfession.id}&sec=${target}`
        );
      } catch {}
    }
  }

  sideButtons.forEach((btn) => {
    btn.addEventListener("click", () => switchSection(btn.dataset.section, true));
  });

  // 4. 5 кнопок видов инструктажей (с явной маркировкой: есть видео / только текст)
  function renderBriefingButtons() {
    briefingButtons.innerHTML = "";
    data.briefingTypes.forEach((bType) => {
      const hasVideo = bType.id === "vvodny";
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className =
        "briefing-btn" +
        (bType.id === currentBriefing.id ? " active" : "") +
        (!hasVideo ? " briefing-btn-textonly" : "");
      btn.innerHTML = `
        <span>${bType.name}</span>
        <span class="briefing-badge ${hasVideo ? "has-video" : "text-only"}">
          ${hasVideo ? "&#9654; Есть видео" : "Только текст"}
        </span>
      `;
      btn.addEventListener("click", () => {
        currentBriefing = bType;
        renderBriefingButtons();
        renderBriefingContent();
      });
      briefingButtons.appendChild(btn);
    });
  }

  // 5. Заполнение контента выбранного инструктажа
  const briefingContentWrap = document.getElementById("briefingContentWrap");
  function renderBriefingContent() {
    if (briefingContentWrap) {
      briefingContentWrap.classList.remove("briefing-anim");
      void briefingContentWrap.offsetWidth;
      briefingContentWrap.classList.add("briefing-anim");
    }
    metaPeriod.textContent = currentBriefing.period;
    metaInstructor.textContent = currentBriefing.instructor;

    briefingTitle.textContent = `${currentBriefing.name} инструктаж`;
    briefingSummary.textContent = `${currentBriefing.desc}`;
    const focusText = currentProfession.briefingFocus[currentBriefing.id] || "";
    briefingFocusBox.innerHTML = `<strong>Главный акцент этого инструктажа:</strong> ${focusText}`;

    if (currentBriefing.id === "vvodny") {
      briefingStatusPill.textContent = "Видеоролик доступен";
      const videoSrc = "media/videos/vvodny.mp4?v=149";
      const posterSrc = `media/scenes/${currentProfession.id}.webp`;
      if (briefingVideo.getAttribute("poster") !== posterSrc) {
        briefingVideo.setAttribute("poster", posterSrc);
      }
      if (briefingVideo.getAttribute("src") !== videoSrc) {
        briefingVideo.setAttribute("src", videoSrc);
      }
      videoPlayerWrap.hidden = false;
      videoPlaceholderWrap.hidden = true;
      videoTranscriptBox.hidden = false;
      videoTranscriptBody.innerHTML = data.vvodnyTranscript.map((line) => `<p>${line}</p>`).join("");
    } else {
      briefingStatusPill.textContent = "Памятка, ЧС и тест готовы • видео в разработке";
      briefingVideo.pause();
      videoPlayerWrap.hidden = true;
      videoPlaceholderWrap.hidden = false;
      videoTranscriptBox.hidden = true;
      videoPlaceholderText.textContent = `Видео для: "${currentProfession.title}" (${currentBriefing.name} инструктаж).`;
    }

    document.getElementById("risksList").innerHTML = currentProfession.risks.map((r) => `<li>${r}</li>`).join("");
    document.getElementById("forbiddenList").innerHTML = currentProfession.forbidden.map((f) => `<li>${f}</li>`).join("");
    document.getElementById("emergencyList").innerHTML = currentProfession.emergency.map((e) => `<li>${e}</li>`).join("");

    document.getElementById("mistakesList").innerHTML = currentProfession.mistakes
      .map(
        (m) => `
      <div class="consequence-card">
        <div class="consequence-action">&#10060; Ошибка: ${m.action}</div>
        <div class="consequence-result">&rarr; <strong>Последствие:</strong> ${m.consequence}</div>
      </div>
    `
      )
      .join("");

    renderChecklist();
  }

  const ppeTrainerBox = document.getElementById("ppeTrainerBox");
  const goToTrainerFromPpeBtn = document.getElementById("goToTrainerFromPpeBtn");

  if (goToTrainerFromPpeBtn) {
    goToTrainerFromPpeBtn.addEventListener("click", () => switchSection("trainer", true));
  }

  function renderPpeTrainer() {
    if (!ppeTrainerBox || !currentProfession) return;
    const tasks = currentProfession.ppeTrainer || [];
    if (!tasks.length) {
      ppeTrainerBox.innerHTML = '<p class="muted">Задания тренажёра для этой специальности скоро появятся.</p>';
      return;
    }

    let stepIdx = 0;
    let solvedCount = 0;
    const sceneUrl = `media/scenes/${currentProfession.id}.webp?v=149`;

    // Новая попытка: снимаем прошлый зачёт, чтобы статус в профиле честно обнулился
    function resetTrainerAttempt() {
      if (progress.passedTrainers && progress.passedTrainers[currentProfession.id]) {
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
          </div>
        </div>
        <div class="trainer-scene-stage">
          <img class="trainer-scene-bg" src="${sceneUrl}" alt="" aria-hidden="true">
          <div class="trainer-scene-overlay" id="trainerSceneOverlay"></div>
        </div>
      `;

      const resetBtn = ppeTrainerBox.querySelector("#ppeTrainerResetBtn");
      if (resetBtn) resetBtn.addEventListener("click", resetTrainerAttempt);

      const overlay = ppeTrainerBox.querySelector("#trainerSceneOverlay");
      const scoreEl = ppeTrainerBox.querySelector("#ppeTrainerScore");
      if (!overlay) return;

      if (isFinished) {
        const allOk = solvedCount === tasks.length;
        // Статус тренажёра выставляется по итогу каждой попытки:
        // успешное перепрохождение подтверждает зачёт, неудачное — снимает его
        if (!progress.passedTrainers) progress.passedTrainers = {};
        progress.passedTrainers[currentProfession.id] = allOk;
        saveProgress();
        updateSidebarBadges();
        updateHomeDashboard();
        overlay.innerHTML = `
          <div class="trainer-summary-card fade-in">
            <h4>${allOk ? "Отлично! Все СИЗ подобраны верно" : "Тренажёр завершён"}</h4>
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
        // Показываем фото для всех вариантов, у которых задано поле img (или для Сталевара по индексу)
        const imgPath = opt.img
          ? `${opt.img}?v=149`
          : currentProfession.id === "steelmaker"
            ? `media/ppe_trainer/${currentProfession.id}_${stepIdx + 1}_${opt.origIdx + 1}.webp?v=149`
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
            zoomImage.src = imgPath;
            zoomImage.alt = opt.label;
            zoomCaption.textContent = opt.label;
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

  // Подбор тематической SVG-иконки СИЗ по названию (для профессий без фото без лишних 404-запросов)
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

  // Вкладка СИЗ с зумом (включая обзорную иллюстрацию рабочего в экипировке)
  function renderPpeTab() {
    const sqPath = `media/professions_square/${currentProfession.id}.webp`;
    ppeShowcaseBox.innerHTML = `
      <img src="${sqPath}" alt="${esc(currentProfession.title)} - экипировка" class="ppe-showcase-img" loading="lazy" width="120" height="120">
      <div class="ppe-showcase-text">
        <h4>Экипировка и рабочая зона: ${esc(currentProfession.title)}</h4>
        <p>Полный комплект СИЗ по ${esc(currentProfession.iotNumber)} (${currentProfession.ppe.length} обязательные позиции). Нажмите на иллюстрацию, чтобы приблизить детали.</p>
      </div>
    `;
    const showcaseImg = ppeShowcaseBox.querySelector("img");
    if (showcaseImg) {
      showcaseImg.addEventListener("click", () => {
        zoomImage.src = showcaseImg.src;
        zoomImage.alt = showcaseImg.alt;
        zoomCaption.textContent = `${currentProfession.title} - экипировка`;
        imageZoomDialog.showModal();
      });
    }

    const READY_PPE_KEYS = new Set([
      "steelmaker_1", "steelmaker_2", "steelmaker_3", "steelmaker_4",
      "roller_1", "roller_2", "roller_3", "roller_4",
      "mechanic_1", "mechanic_2", "mechanic_3", "mechanic_4",
      "blast_furnace_1", "blast_furnace_2", "blast_furnace_3", "blast_furnace_4",
      "electrician_1", "electrician_2", "electrician_3", "electrician_4",
      "belaz_1", "belaz_2", "belaz_3", "belaz_4"
    ]);

    ppeTabCards.innerHTML = currentProfession.ppe
      .map((item, idx) => {
        const conseq = currentProfession.ppeConsequences[idx];
        const key = `${currentProfession.id}_${idx + 1}`;
        const imgPath = `media/ppe/${key}.webp?v=149`;
        const svgHtml = getPpeSvgStub(item);
        const hasPhoto = READY_PPE_KEYS.has(key);
        return `
        <div class="ppe-card">
          <div class="ppe-card-photo">
            ${
              hasPhoto
                ? `<img src="${imgPath}" alt="${esc(item)}" loading="lazy" width="220" height="160" data-zoom-title="${esc(item)}" onerror="this.style.display='none'; this.nextElementSibling.style.display='flex';">
                   <div class="ppe-svg-stub" style="display:none;">${svgHtml}</div>`
                : `<div class="ppe-svg-stub">${svgHtml}</div>`
            }
          </div>
          <div class="ppe-card-title">${esc(item)}</div>
          ${conseq ? `<div class="ppe-card-conseq"><strong>Если не надеть:</strong> ${esc(conseq.consequence)}</div>` : ""}
        </div>
      `;
      })
      .join("");

    ppeTabCards.querySelectorAll("img").forEach((img) => {
      img.addEventListener("click", () => {
        zoomImage.src = img.src;
        zoomImage.alt = img.alt;
        zoomCaption.textContent = img.dataset.zoomTitle || "Просмотр СИЗ";
        imageZoomDialog.showModal();
      });
    });
  }

  profHeaderSceneBtn.addEventListener("click", () => {
    if (!currentProfession || !profHeaderSceneImg.getAttribute("src")) return;
    zoomImage.src = profHeaderSceneImg.src;
    zoomImage.alt = profHeaderSceneImg.alt;
    zoomCaption.textContent = `${currentProfession.title} - схема рабочего места`;
    imageZoomDialog.showModal();
  });

  closeZoomBtn.addEventListener("click", () => imageZoomDialog.close());
  imageZoomDialog.addEventListener("click", (e) => {
    if (e.target === imageZoomDialog) imageZoomDialog.close();
  });

  // Аварии / ЧС (6 подробных кейсов — аккордеон + кликабельные телефоны)
  function linkifyEmergencyPhones(text) {
    return String(text || "").replace(/\b(\d{2})-(\d{2})-(\d{2})\b/g, '<a class="emerg-tel-link" href="tel:+78202$1$2$3">$1-$2-$3</a>');
  }

  function renderEmergencyCases() {
    const cases = currentProfession.emergencies || [];
    emergencyCasesList.innerHTML = cases
      .map(
        (c, idx) => `
      <div class="emerg-case-card${idx === 0 ? " is-open" : ""}">
        <button type="button" class="emerg-case-toggle" aria-expanded="${idx === 0 ? "true" : "false"}">
          <span class="emerg-case-title">${c.title}</span>
          <span class="emerg-case-chevron" aria-hidden="true">&#9660;</span>
        </button>
        <div class="emerg-case-body">
          <div class="emerg-case-cause"><strong>Причина:</strong> ${linkifyEmergencyPhones(c.cause)}</div>
          <ol>${c.steps.map((s) => `<li>${linkifyEmergencyPhones(s)}</li>`).join("")}</ol>
        </div>
      </div>
    `
      )
      .join("");

    emergencyCasesList.querySelectorAll(".emerg-case-toggle").forEach((btn) => {
      btn.addEventListener("click", () => {
        const card = btn.closest(".emerg-case-card");
        if (!card) return;
        const nextOpen = !card.classList.contains("is-open");
        card.classList.toggle("is-open", nextOpen);
        btn.setAttribute("aria-expanded", nextOpen ? "true" : "false");
      });
    });
  }

  // Режим «Перед сменой» + чек-лист (выделение критичных пунктов и таймер смены)
  const shiftModeBar = document.getElementById("shiftModeBar");
  const shiftModeTitle = document.getElementById("shiftModeTitle");
  const shiftTimeMeta = document.getElementById("shiftTimeMeta");
  const shiftActionBtn = document.getElementById("shiftActionBtn");

  function isCriticalChecklistItem(text, idx) {
    if (idx === 0) return true;
    return /сиз|газоанализ|огражден|тормоз|заземл|допуск|дистанц|блокировк|костюм|каск/i.test(text);
  }

  function formatShiftTime(ts) {
    if (!ts) return "";
    return new Date(ts).toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit" });
  }

  function renderShiftBar(checkedCount, total) {
    if (!shiftModeBar || !currentProfession) return;
    if (!progress.shiftSessions) progress.shiftSessions = {};
    const session = progress.shiftSessions[currentProfession.id] || {};

    if (!session.startedAt) {
      shiftModeBar.classList.remove("shift-done");
      shiftModeTitle.textContent = "Режим «Перед сменой» (30-60 сек)";
      shiftTimeMeta.textContent = "Отметьте первый пункт или нажмите «Начать проверку», чтобы зафиксировать время начала смены.";
      shiftActionBtn.textContent = "Начать проверку";
      shiftActionBtn.className = "btn btn-primary-sm";
      return;
    }

    if (checkedCount === total && total > 0) {
      if (!session.finishedAt) {
        session.finishedAt = Date.now();
        progress.shiftSessions[currentProfession.id] = session;
        saveProgress();
      }
      const sec = Math.max(1, Math.round((session.finishedAt - session.startedAt) / 1000));
      shiftModeBar.classList.add("shift-done");
      shiftModeTitle.textContent = "Допуск к смене подтверждён";
      shiftTimeMeta.innerHTML = `
        <span class="shift-time-badge">Начата: ${formatShiftTime(session.startedAt)}</span>
        <span class="shift-time-badge done">Завершена: ${formatShiftTime(session.finishedAt)} (${sec} сек)</span>
      `;
      shiftActionBtn.textContent = "Начать новую смену";
      shiftActionBtn.className = "btn btn-secondary btn-sm";
    } else {
      if (session.finishedAt) {
        delete session.finishedAt;
        progress.shiftSessions[currentProfession.id] = session;
        saveProgress();
      }
      shiftModeBar.classList.remove("shift-done");
      shiftModeTitle.textContent = `Проверка перед сменой: ${checkedCount} из ${total}`;
      shiftTimeMeta.innerHTML = `<span class="shift-time-badge">Проверка начата: ${formatShiftTime(session.startedAt)}</span>`;
      shiftActionBtn.textContent = "Сбросить и начать заново";
      shiftActionBtn.className = "btn btn-secondary btn-sm";
    }
  }

  if (shiftActionBtn) {
    shiftActionBtn.addEventListener("click", () => {
      if (!currentProfession) return;
      if (!progress.shiftSessions) progress.shiftSessions = {};
      const session = progress.shiftSessions[currentProfession.id];

      if (!session || !session.startedAt) {
        progress.shiftSessions[currentProfession.id] = { startedAt: Date.now() };
      } else {
        // Сброс прошлых отметок для новой смены
        currentProfession.checklist.forEach((_, idx) => {
          progress.checks[`${currentProfession.id}_${idx}`] = false;
        });
        progress.shiftSessions[currentProfession.id] = { startedAt: Date.now() };
      }
      saveProgress();
      renderChecklist();
      updateHomeDashboard();
    });
  }

  function renderChecklist() {
    if (ensureDailyChecklist(progress)) saveProgress();
    checklistItems.innerHTML = "";
    const total = currentProfession.checklist.length;
    let checkedCount = 0;

    currentProfession.checklist.forEach((item, idx) => {
      const key = `${currentProfession.id}_${idx}`;
      const isChecked = Boolean(progress.checks[key]);
      if (isChecked) checkedCount++;
      const isCritical = isCriticalChecklistItem(item, idx);

      const li = document.createElement("li");
      const id = `chk-${key}`;
      li.innerHTML = `
        <input type="checkbox" id="${id}" ${isChecked ? "checked" : ""}>
        <label for="${id}">${item}${isCritical ? '<span class="chk-critical-badge">Критично</span>' : ""}</label>
      `;
      const checkbox = li.querySelector("input");
      li.addEventListener("click", (e) => {
        if (e.target.tagName !== "INPUT" && e.target.tagName !== "LABEL") {
          checkbox.checked = !checkbox.checked;
          checkbox.dispatchEvent(new Event("change"));
        }
      });
      checkbox.addEventListener("change", () => {
        ensureDailyChecklist(progress);
        if (checkbox.checked) {
          if (!progress.shiftSessions) progress.shiftSessions = {};
          if (!progress.shiftSessions[currentProfession.id] || !progress.shiftSessions[currentProfession.id].startedAt) {
            progress.shiftSessions[currentProfession.id] = { startedAt: Date.now() };
          }
        }
        progress.checks[key] = checkbox.checked;
        saveProgress();
        updateChecklistCounter();
        updateHomeDashboard();
      });
      checklistItems.appendChild(li);
    });

    checklistProgress.textContent = `${checkedCount} / ${total}`;
    sidebarCheckBadge.textContent = `${checkedCount}/${total}`;
    renderShiftBar(checkedCount, total);
  }

  const resetChecklistBtn = document.getElementById("resetChecklistBtn");
  if (resetChecklistBtn) {
    resetChecklistBtn.addEventListener("click", () => {
      if (!currentProfession) return;
      currentProfession.checklist.forEach((_, idx) => {
        delete progress.checks[`${currentProfession.id}_${idx}`];
      });
      if (progress.shiftSessions) delete progress.shiftSessions[currentProfession.id];
      saveProgress();
      renderChecklist();
      updateHomeDashboard();
    });
  }

  function updateChecklistCounter() {
    const total = currentProfession.checklist.length;
    let checkedCount = 0;
    currentProfession.checklist.forEach((_, idx) => {
      if (progress.checks[`${currentProfession.id}_${idx}`]) checkedCount++;
    });
    checklistProgress.textContent = `${checkedCount} / ${total}`;
    sidebarCheckBadge.textContent = `${checkedCount}/${total}`;
    renderShiftBar(checkedCount, total);
  }

  // Плакат с QR-кодом и выбором формата (A3 / A4 / A5)
  let posterFormat = "A4";
  let posterPageStyleEl = document.getElementById("posterPrintPageStyle");
  if (!posterPageStyleEl) {
    posterPageStyleEl = document.createElement("style");
    posterPageStyleEl.id = "posterPrintPageStyle";
    document.head.appendChild(posterPageStyleEl);
  }

  function syncPosterPageRule(fmt) {
    // margin: 0 убирает системные колонтитулы браузера (дату, время и URL-ссылку) при печати
    posterPageStyleEl.textContent = `@media print { @page { size: ${fmt} portrait; margin: 0; } }`;
  }

  function renderPoster() {
    if (!currentProfession) return;
    const fmtLower = posterFormat.toLowerCase();
    posterContainer.className = `poster-sheet poster-format-${fmtLower}`;
    syncPosterPageRule(posterFormat);

    // В зависимости от формата подбираем объём текста (A5 - краткая выжимка, A3/A4 - полный состав)
    const maxItems = posterFormat === "A5" ? 3 : 10;
    const risks = currentProfession.risks.slice(0, maxItems);
    const ppe = currentProfession.ppe.slice(0, maxItems);
    const forbidden = currentProfession.forbidden.slice(0, maxItems);
    const emergency = currentProfession.emergency.slice(0, maxItems);
    const checklist = posterFormat === "A5"
      ? currentProfession.checklist.slice(0, 2)
      : currentProfession.checklist;

    posterContainer.innerHTML = `
      <div class="poster-head poster-head-light">
        <div class="poster-head-left">
          <img src="media/brand/logo_color.png" alt="Северсталь" class="poster-logo">
          <div>
            <div class="poster-iot-label">ПАМЯТКА ПО ОХРАНЕ ТРУДА (${posterFormat}) • ${currentProfession.iotNumber}</div>
            <h4 class="poster-title">${currentProfession.title}</h4>
          </div>
        </div>
        <div class="poster-head-right">
          <img src="media/professions_square/${currentProfession.id}.webp" alt="" class="poster-prof-img">
          <span class="poster-risk-badge">КЛЮЧЕВЫЕ РИСКИ</span>
        </div>
      </div>
      <div class="poster-grid">
        <div class="poster-box poster-box-risk">
          <h5><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" style="vertical-align:-2px;margin-right:4px;"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>Главные опасности</h5>
          <ul>${risks.map((r) => `<li>${r}</li>`).join("")}</ul>
        </div>
        <div class="poster-box poster-box-ppe">
          <h5><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" style="vertical-align:-2px;margin-right:4px;"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg>Обязательные СИЗ</h5>
          <ul>${ppe.map((p) => `<li>${p}</li>`).join("")}</ul>
        </div>
        <div class="poster-box poster-box-forbidden">
          <h5><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" style="vertical-align:-2px;margin-right:4px;"><circle cx="12" cy="12" r="10"/><line x1="4.93" y1="4.93" x2="19.07" y2="19.07"/></svg>Запрещено (ИОТ)</h5>
          <ul>${forbidden.map((f) => `<li>${f}</li>`).join("")}</ul>
        </div>
        <div class="poster-box poster-box-emergency">
          <h5><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" style="vertical-align:-2px;margin-right:4px;"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></svg>Действия при ЧС</h5>
          <ol>${emergency.map((e) => `<li>${e}</li>`).join("")}</ol>
        </div>
      </div>
      <div class="poster-footer-qr">
        <div>
          <strong>Чек-лист перед сменой:</strong> ${checklist.join(" • ")}
        </div>
        <div class="poster-qr-box">
          <img src="media/qr/${currentProfession.id}.png" alt="QR-код инструктажа" class="poster-qr-img">
          <div style="font-size: 0.74rem; color: var(--muted); max-width: 120px;">
            Сканируйте для видео и теста с телефона
          </div>
        </div>
      </div>
    `;
  }

  document.querySelectorAll(".poster-fmt-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      const fmt = btn.getAttribute("data-format");
      if (!fmt) return;
      posterFormat = fmt;
      document.querySelectorAll(".poster-fmt-btn").forEach((b) => {
        b.classList.toggle("active", b === btn);
      });
      renderPoster();
    });
  });

  printPosterBtn.addEventListener("click", () => {
    syncPosterPageRule(posterFormat);
    window.print();
  });

  // Раздел PDF с защитой паролем и правами от администратора
  function getDocsAccessReason() {
    try {
      if (localStorage.getItem(DOCS_BYPASS_KEY) === "1") return "admin_global";
    } catch {}
    const acc = getActiveAccount();
    if (acc && acc.canAccessDocs) return "account";
    try {
      if (sessionStorage.getItem(DOCS_UNLOCK_KEY) === "1") return "password";
    } catch {}
    return null;
  }

  function isDocsUnlocked() {
    return Boolean(getDocsAccessReason());
  }

  function renderDocsState() {
    const reason = getDocsAccessReason();
    const unlocked = Boolean(reason);
    docsLockBox.hidden = unlocked;
    docsUnlockedBox.hidden = !unlocked;
    docsPassError.hidden = true;
    if (unlocked) {
      if (reason === "admin_global") {
        docsAccessSourceLabel.textContent = "Доступ открыт администратором для всех на устройстве";
        docsLockAgainBtn.hidden = true;
      } else if (reason === "account") {
        docsAccessSourceLabel.textContent = "Доступ без пароля открыт администратором для вашего профиля";
        docsLockAgainBtn.hidden = true;
      } else {
        docsAccessSourceLabel.textContent = "Доступ открыт по паролю";
        docsLockAgainBtn.hidden = false;
      }
      renderDocsList();
    }
  }

  function renderDocsList() {
    const docs = currentProfession.docs || [];
    // Карточка изменений ИОТ (например, для БелАЗа — Изменения №1–5)
    const changes = currentProfession.docChanges || [];
    const changesHtml = changes.length
      ? `
      <div class="doc-changes-card">
        <div class="doc-changes-head">&#128203; ${currentProfession.docChangesNote || "Изменения к инструкции"}</div>
        <div class="doc-changes-list">
          ${changes
            .map(
              (c) => `
            <div class="doc-change-item">
              <div class="doc-change-top">
                <strong>${c.num}</strong>
                <span class="doc-change-status">&#10003; ${c.status}</span>
              </div>
              <div class="muted">${c.summary}</div>
            </div>
          `
            )
            .join("")}
        </div>
      </div>
    `
      : "";

    docsDownloadList.innerHTML = changesHtml + docs
      .map(
        (d, idx) => `
      <div class="doc-card-row">
        <div class="doc-card-top">
          <span>&#128196; ${d.title}</span>
          <span class="doc-size-tag">${d.size}</span>
        </div>
        <div class="doc-card-actions">
          <button type="button" class="btn btn-primary-sm doc-view-btn" data-doc-idx="${idx}">
            &#128065; Открыть на сайте
          </button>
          <a class="btn btn-secondary btn-sm" href="${d.file}" target="_blank" rel="noopener" style="text-decoration:none;">
            Открыть во весь экран
          </a>
          <button type="button" class="btn btn-secondary btn-sm doc-offline-btn" data-doc-idx="${idx}">
            Сохранить офлайн
          </button>
          <a class="btn btn-secondary btn-sm" href="${d.file}" download style="text-decoration:none;">
            &#128229; Скачать PDF
          </a>
        </div>
      </div>
    `
      )
      .join("");

    docsDownloadList.querySelectorAll(".doc-view-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        const doc = docs[Number(btn.dataset.docIdx)];
        if (!doc) return;
        pdfViewerTitle.textContent = doc.title;
        pdfViewerFrame.src = doc.file;
        pdfOpenTabLink.href = doc.file;
        pdfDownloadLink.href = doc.file;
        pdfViewerDialog.showModal();
      });
    });

    const DOCS_CACHE = "severstal-ot-docs-v1";
    const offlineBtns = Array.from(docsDownloadList.querySelectorAll(".doc-offline-btn"));
    if (!("caches" in window)) {
      offlineBtns.forEach((b) => (b.hidden = true));
    } else {
      caches.open(DOCS_CACHE).then(async (cache) => {
        for (const btn of offlineBtns) {
          const doc = docs[Number(btn.dataset.docIdx)];
          if (!doc) continue;
          const absUrl = new URL(doc.file, window.location.href).href;
          const match = await cache.match(absUrl, { ignoreSearch: true });
          const isCached = Boolean(match);
          btn.classList.toggle("is-cached", isCached);
          btn.textContent = isCached ? "✓ Сохранено офлайн" : "Сохранить офлайн";
          btn.addEventListener("click", async () => {
            btn.disabled = true;
            try {
              const cur = await cache.match(absUrl, { ignoreSearch: true });
              if (cur) {
                await cache.delete(absUrl);
                btn.classList.remove("is-cached");
                btn.textContent = "Сохранить офлайн";
              } else {
                btn.textContent = "Сохранение...";
                const res = await fetch(absUrl);
                if (!res || !res.ok) throw new Error("fetch");
                await cache.put(absUrl, res);
                btn.classList.add("is-cached");
                btn.textContent = "✓ Сохранено офлайн";
              }
            } catch {
              btn.textContent = "Ошибка сети";
              setTimeout(() => {
                btn.textContent = btn.classList.contains("is-cached") ? "✓ Сохранено офлайн" : "Сохранить офлайн";
              }, 1600);
            } finally {
              btn.disabled = false;
            }
          });
        }
      }).catch(() => {
        offlineBtns.forEach((b) => (b.hidden = true));
      });
    }
  }

  docsUnlockBtn.addEventListener("click", async () => {
    const hash = await sha256(docsPassInput.value);
    if (hash === DOCS_PASS_HASH) {
      try {
        sessionStorage.setItem(DOCS_UNLOCK_KEY, "1");
      } catch {}
      docsPassInput.value = "";
      renderDocsState();
    } else {
      docsPassError.hidden = false;
    }
  });

  docsPassInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter") docsUnlockBtn.click();
  });

  docsLockAgainBtn.addEventListener("click", () => {
    try {
      sessionStorage.removeItem(DOCS_UNLOCK_KEY);
    } catch {}
    renderDocsState();
  });

  closePdfViewerBtn.addEventListener("click", () => {
    pdfViewerFrame.src = "";
    pdfViewerDialog.close();
  });
  pdfViewerDialog.addEventListener("click", (e) => {
    if (e.target === pdfViewerDialog) {
      pdfViewerFrame.src = "";
      pdfViewerDialog.close();
    }
  });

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

  // Равномерное перемешивание вариантов ответа (алгоритм Фишера–Йейтса)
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

  // Хранение результата последней попытки теста (включая режим обучения / экзамена) для протокола
  let lastQuizResult = null;

  function shuffleArray(list) {
    const arr = [...(list || [])];
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
  }

  // Тест (18 заданий: 15 вопросов + 3 кейса): выбор режима (Обучение / Экзамен) + пошаговое прохождение
  function renderQuiz(questions, isRetryWrong = false, forcedMode = null) {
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
    quizContainer.innerHTML = "";
    const isStopMode = mode === "stop";
    if (!isStopMode) lastQuizResult = null;
    const isExam = mode === "exam";
    const modeTitle = isStopMode ? "Блиц: Стоп-право" : isExam ? "Режим экзамена" : "Режим обучения";

    // Перемешиваем вопросы и варианты ответов для каждого вопроса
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
    const userAnswers = []; // { item, chosenIdx, isCorrect }

    function renderStep() {
      const item = prepared[currentIdx];
      const total = prepared.length;
      const pct = Math.round(((currentIdx) / total) * 100);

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
            // В режиме экзамена просто выделяем выбор и даём нажать «Ответить и далее»
            selectedIdx = idx;
            allBtns.forEach((b, bIdx) => b.classList.toggle("selected", bIdx === idx));
            nextBtn.disabled = false;
            return;
          }

          // В режиме обучения сразу проверяем ответ и показываем разбор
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

      if (examCredited) {
        if (!progress.passedQuizzes) progress.passedQuizzes = {};
        if (!progress.examDates) progress.examDates = {};
        progress.passedQuizzes[currentProfession.id] = true;
        progress.examDates[currentProfession.id] = Date.now();
        saveProgress();
        updateSidebarBadges();
        updateHomeDashboard();
      }
    }

    renderStep();
  }

  resetQuizBtn.addEventListener("click", () => {
    if (currentProfession) renderQuiz(currentProfession.quiz, false, null);
  });

  // Глоссарий (и на вкладке в профессии, и в резервном модальном окне)
  const glossaryTabSearch = document.getElementById("glossaryTabSearch");
  const glossaryTabList = document.getElementById("glossaryTabList");

  function buildGlossaryHtml(filter = "") {
    const q = filter.trim().toLowerCase();
    const items = data.glossary.filter(
      (g) => g.term.toLowerCase().includes(q) || g.desc.toLowerCase().includes(q)
    );
    return items.length
      ? items
          .map(
            (g) => `
          <div class="glossary-item">
            <strong>${g.term}</strong><br>
            <span class="muted">${g.desc}</span>
          </div>
        `
          )
          .join("")
      : '<p class="muted">Ничего не найдено.</p>';
  }

  function renderGlossary(filter = "") {
    if (glossaryList) glossaryList.innerHTML = buildGlossaryHtml(filter);
  }

  function renderGlossaryTab(filter = glossaryTabSearch ? glossaryTabSearch.value : "") {
    if (glossaryTabList) glossaryTabList.innerHTML = buildGlossaryHtml(filter);
  }

  function openGlossaryModal() {
    if (currentProfession) {
      switchSection("glossary", true);
      return;
    }
    if (glossarySearch) glossarySearch.value = "";
    renderGlossary();
    if (glossaryDialog) glossaryDialog.showModal();
  }

  if (glossarySearch) glossarySearch.addEventListener("input", (e) => renderGlossary(e.target.value));
  if (glossaryTabSearch) glossaryTabSearch.addEventListener("input", (e) => renderGlossaryTab(e.target.value));
  const topGuideBtn = document.getElementById("topGuideBtn");

  if (topGuideBtn) {
    topGuideBtn.addEventListener("click", () => {
      restartOnboardingBtn.click();
    });
  }
  if (closeGlossaryBtn && glossaryDialog) {
    closeGlossaryBtn.addEventListener("click", () => glossaryDialog.close());
    glossaryDialog.addEventListener("click", (e) => {
      if (e.target === glossaryDialog) glossaryDialog.close();
    });
  }

  // Памятка мастеру + генератор «Пятиминутки безопасности»
  masterGuideList.innerHTML = data.masterGuide
    .map(
      (m) => `
      <div class="glossary-item">
        <strong>${m.step}</strong><br>
        <span class="muted">${m.text}</span>
      </div>
    `
    )
    .join("");

  const fiveMinProfSelect = document.getElementById("fiveMinProfSelect");
  const fiveMinGenerateBtn = document.getElementById("fiveMinGenerateBtn");
  const fiveMinCopyBtn = document.getElementById("fiveMinCopyBtn");
  const fiveMinCard = document.getElementById("fiveMinCard");
  let fiveMinVariantOffset = 0;

  if (fiveMinProfSelect) {
    fiveMinProfSelect.innerHTML = data.professions
      .map((p) => `<option value="${p.id}">${p.title}</option>`)
      .join("");
  }

  function buildFiveMinuteText(prof, risk, mistake, ppeA, ppeB, q1, q2) {
    return [
      `ПЯТИМИНУТКА БЕЗОПАСНОСТИ (${prof.title}, ${prof.iotNumber})`,
      `1. Тема дня (ключевой риск): ${risk}`,
      `2. Разбор ошибки: ${mistake.action} -> Последствие: ${mistake.consequence}`,
      `3. Проверить СИЗ перед сменой: ${ppeA}; ${ppeB}`,
      `4. Вопрос 1: ${q1.question} (Ответ: ${q1.options[q1.correctIndex]})`,
      `5. Вопрос 2: ${q2.question} (Ответ: ${q2.options[q2.correctIndex]})`
    ].join("\n");
  }

  let currentFiveMinPlainText = "";

  function renderFiveMinBriefing() {
    if (!fiveMinProfSelect || !fiveMinCard) return;
    const prof = data.professions.find((p) => p.id === fiveMinProfSelect.value) || data.professions[0];
    if (!prof) return;
    const rIdx = fiveMinVariantOffset % prof.risks.length;
    const mIdx = fiveMinVariantOffset % prof.mistakes.length;
    const qIdx1 = (fiveMinVariantOffset * 2) % prof.quiz.length;
    const qIdx2 = (fiveMinVariantOffset * 2 + 1) % prof.quiz.length;

    const risk = prof.risks[rIdx];
    const mistake = prof.mistakes[mIdx];
    const ppeA = prof.ppe[0] || "";
    const ppeB = prof.ppe[1] || prof.ppe[0] || "";
    const q1 = prof.quiz[qIdx1];
    const q2 = prof.quiz[qIdx2];

    currentFiveMinPlainText = buildFiveMinuteText(prof, risk, mistake, ppeA, ppeB, q1, q2);

    fiveMinCard.innerHTML = `
      <div><strong>Профессия:</strong> ${prof.title} (${prof.iotNumber})</div>
      <div><strong>1. Тема дня (риск):</strong> ${risk}</div>
      <div><strong>2. Частая ошибка:</strong> ${mistake.action} &rarr; <em>${mistake.consequence}</em></div>
      <div><strong>3. Проверить СИЗ сегодня:</strong> ${ppeA}; ${ppeB}</div>
      <div class="five-min-q">
        <strong>4. Блиц-вопрос 1:</strong> ${q1.question}
        <details style="margin-top:4px;"><summary class="link-btn">Показать ответ</summary><div style="margin-top:3px; color:var(--success); font-weight:700;">${q1.options[q1.correctIndex]}</div></details>
      </div>
      <div class="five-min-q">
        <strong>5. Блиц-вопрос 2:</strong> ${q2.question}
        <details style="margin-top:4px;"><summary class="link-btn">Показать ответ</summary><div style="margin-top:3px; color:var(--success); font-weight:700;">${q2.options[q2.correctIndex]}</div></details>
      </div>
    `;
  }

  if (fiveMinProfSelect) {
    fiveMinProfSelect.addEventListener("change", () => {
      fiveMinVariantOffset = 0;
      renderFiveMinBriefing();
    });
  }
  if (fiveMinGenerateBtn) {
    fiveMinGenerateBtn.addEventListener("click", () => {
      fiveMinVariantOffset++;
      renderFiveMinBriefing();
    });
  }
  if (fiveMinCopyBtn) {
    fiveMinCopyBtn.addEventListener("click", async () => {
      if (!currentFiveMinPlainText) return;
      try {
        await navigator.clipboard.writeText(currentFiveMinPlainText);
      } catch {}
      const prev = fiveMinCopyBtn.textContent;
      fiveMinCopyBtn.textContent = "✓ Скопировано";
      setTimeout(() => {
        fiveMinCopyBtn.textContent = prev;
      }, 1600);
    });
  }
  const fiveMinShareBtn = document.getElementById("fiveMinShareBtn");
  if (fiveMinShareBtn) {
    fiveMinShareBtn.addEventListener("click", async () => {
      if (!currentFiveMinPlainText) return;
      if (navigator.share) {
        try {
          await navigator.share({
            title: "Пятиминутка безопасности — ПАО «Северсталь»",
            text: currentFiveMinPlainText
          });
          return;
        } catch {}
      }
      try {
        await navigator.clipboard.writeText(currentFiveMinPlainText);
      } catch {}
      const prev = fiveMinShareBtn.textContent;
      fiveMinShareBtn.textContent = "✓ Скопировано";
      setTimeout(() => {
        fiveMinShareBtn.textContent = prev;
      }, 1600);
    });
  }

  const teamMonitorDialog = document.getElementById("teamMonitorDialog");
  const teamMonitorTitle = document.getElementById("teamMonitorTitle");
  const closeTeamMonitorBtn = document.getElementById("closeTeamMonitorBtn");
  const masterTabGuideBtn = document.getElementById("masterTabGuideBtn");
  const masterTabJournalBtn = document.getElementById("masterTabJournalBtn");
  const masterPaneGuide = document.getElementById("masterPaneGuide");
  const masterPaneJournal = document.getElementById("masterPaneJournal");
  const masterPaneTeam = document.getElementById("masterPaneTeam");
  const dashOpenGuideBtn = document.getElementById("dashOpenGuideBtn");
  const dashOpenJournalBtn = document.getElementById("dashOpenJournalBtn");

  let teamFilterSpec = "all";
  let teamFilterStatus = "all";
  let teamSearchQuery = "";
  let teamFilterOwnerKey = "";

  // Сбрасываем фильтры таблицы работников при смене аккаунта или роли
  function resetTeamFilters(ownerKey = "") {
    teamFilterSpec = "all";
    teamFilterStatus = "all";
    teamSearchQuery = "";
    teamFilterOwnerKey = ownerKey;
  }

  function renderTeamWorkersRows(scopedWorkers) {
    const wrap = document.getElementById("teamWorkersRows");
    const countEl = document.getElementById("teamFilteredCount");
    if (!wrap) return;

    const q = teamSearchQuery.trim().toLowerCase();
    const filtered = scopedWorkers.filter((w) => {
      if (teamFilterSpec !== "all" && w.profId !== teamFilterSpec) return false;
      const st = computeAccountStatus(w);
      const ready = st.testPassed && st.doneChecks === st.totalChecks;
      if (teamFilterStatus === "ready" && !ready) return false;
      if (teamFilterStatus === "not_ready" && ready) return false;
      if (teamFilterStatus === "expired" && !st.examInfo.expired && st.testPassed) return false;
      if (q) {
        const hay = `${w.fullName || ""} ${w.tabNum || ""} ${st.prof.title || ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    if (countEl) countEl.textContent = String(filtered.length);

    if (!filtered.length) {
      wrap.innerHTML = `<p class="muted" style="font-size:0.86rem; margin: 10px 0;">По выбранным фильтрам работников не найдено.</p>`;
      return;
    }

    wrap.innerHTML = filtered
      .map((w) => {
        const st = computeAccountStatus(w);
        const { name: profName, rank: profRank } = splitProfTitleRank(st.prof.title);
        const ready = st.testPassed && st.doneChecks === st.totalChecks;
        const ex = st.examInfo;
        let examHtml = `<span class="team-pill is-bad">Не сдан</span>`;
        if (ex.passed) {
          const passedStr = ex.passedAt ? formatShortDateRU(ex.passedAt) : "—";
          const nextStr = ex.nextAt ? formatShortDateRU(ex.nextAt) : "через 30 дн.";
          examHtml = `<span class="team-pill is-ok">Сдан</span><div class="team-sub-note">Сдан: ${passedStr} • Пересдача: ${nextStr} (ост. ${ex.daysLeft} дн.)</div>`;
        } else if (ex.expired) {
          examHtml = `<span class="team-pill is-warn">Просрочен</span><div class="team-sub-note">Прошлый экзамен: ${formatShortDateRU(ex.passedAt)} (&gt;30 дн.)</div>`;
        }
        const checkOk = st.doneChecks === st.totalChecks;
        return `
          <div class="team-worker-card ${ready ? "is-ready" : "is-pending"}">
            <div class="team-worker-top">
              <div>
                <div class="team-worker-name">${esc(w.fullName)}</div>
                <div class="team-worker-meta mono">Таб. №${esc(w.tabNum || "—")} • ${esc(profName)}${profRank ? ` (${esc(profRank)})` : ""}</div>
              </div>
              <span class="team-admission-pill ${ready ? "is-ok" : "is-bad"}">
                ${ready ? "Допущен ✓" : "Не допущен"}
              </span>
            </div>
            <div class="team-worker-metrics">
              <div class="team-metric-cell">
                <span class="team-metric-lbl">Тренажёр СИЗ</span>
                <span class="team-pill ${st.trainerPassed ? "is-ok" : "is-bad"}">${st.trainerPassed ? "Пройден" : "Не пройден"}</span>
              </div>
              <div class="team-metric-cell">
                <span class="team-metric-lbl">Экзамен (30 дн.)</span>
                <div>${examHtml}</div>
              </div>
              <div class="team-metric-cell">
                <span class="team-metric-lbl">Чек-лист сегодня</span>
                <span class="team-pill ${checkOk ? "is-ok" : "is-warn"} mono">${st.doneChecks} / ${st.totalChecks}</span>
              </div>
            </div>
          </div>
        `;
      })
      .join("");
  }

  function renderMasterTeamPane() {
    if (!masterPaneTeam) return;
    const adminActive = isAdminSession() && !getActiveAccount();
    const acc = getActiveAccount();
    const role = adminActive ? "admin" : acc ? getAccountRole(acc) : "guest";
    const approved = adminActive ? true : acc ? isAccountApproved(acc) : false;

    if (!adminActive && role !== "master" && role !== "ot") {
      masterPaneTeam.innerHTML = `
        <div class="team-lock-card">
          <h4>Доступ к мониторингу работников</h4>
          <p class="muted">
            Просматривать список работников, статус сегодняшнего чек-листа и сроки пересдачи экзамена могут только
            <strong>Мастера участков</strong> (по своей специальности) и <strong>специалисты ОТиПБ</strong> (по всему предприятию).
          </p>
          <button type="button" class="btn btn-primary-sm" id="teamOpenAccBtn">Войти / зарегистрироваться в Профиле</button>
        </div>
      `;
      const btn = document.getElementById("teamOpenAccBtn");
      if (btn) {
        btn.addEventListener("click", () => {
          if (teamMonitorDialog) teamMonitorDialog.close();
          document.getElementById("openAccountBtn").click();
        });
      }
      return;
    }

    if (!approved) {
      masterPaneTeam.innerHTML = `
        <div class="team-lock-card is-waiting">
          <h4>Аккаунт ожидает подтверждения</h4>
          <p>
            Вы зарегистрированы как <strong>${ROLE_LABELS[role]}</strong> (${esc(acc.fullName)}).
            Администратор должен подтвердить ваши права в своём профиле, после чего здесь откроется список работников.
          </p>
        </div>
      `;
      return;
    }

    const allWorkers = loadAccounts().filter((w) => getAccountRole(w) === "worker");
    const ownerKey = adminActive ? "admin" : acc ? `${acc.id}:${role}` : "guest";
    if (teamFilterOwnerKey !== ownerKey) {
      resetTeamFilters(ownerKey);
    }
    const isMaster = role === "master" && Boolean(acc);
    if (isMaster) teamFilterSpec = acc.profId;
    const scopedWorkers = isMaster ? allWorkers.filter((w) => w.profId === acc.profId) : allWorkers;
    const profObj = (acc && data.professions.find((p) => p.id === acc.profId)) || data.professions[0];

    const readyCount = scopedWorkers.filter((w) => {
      const st = computeAccountStatus(w);
      return st.testPassed && st.doneChecks === st.totalChecks;
    }).length;
    const expiredCount = scopedWorkers.filter((w) => computeAccountStatus(w).examInfo.expired).length;
    const noCheckCount = scopedWorkers.filter((w) => {
      const st = computeAccountStatus(w);
      return st.doneChecks < st.totalChecks;
    }).length;

    masterPaneTeam.innerHTML = `
      <div class="team-scope-head">
        <div>
          <strong>${
            role === "admin"
              ? "Контроль всех работников (Администратор)"
              : role === "ot"
                ? "Контроль ОТиПБ (все специальности)"
                : `Мои работники: ${esc(splitProfTitleRank(profObj.title).name)}`
          }</strong>
          <div class="muted" style="font-size:0.8rem;">
            ${isMaster ? `Специальность мастера: ${esc(profObj.title)} (${esc(profObj.department)})` : "Сводка по экзаменам (цикл 30 дн.) и сегодняшним чек-листам"}
          </div>
        </div>
        <div class="team-head-btns">
          <button type="button" id="teamSyncCloudBtn" class="btn btn-secondary btn-sm">Обновить</button>
          <button type="button" id="teamExportCsvBtn" class="btn btn-secondary btn-sm">CSV</button>
        </div>
      </div>

      <div class="team-kpi-row">
        <div class="team-kpi-card"><strong>${scopedWorkers.length}</strong><span>Всего работников</span></div>
        <div class="team-kpi-card is-ok"><strong>${readyCount}</strong><span>Допущены сегодня</span></div>
        <div class="team-kpi-card is-warn"><strong>${expiredCount}</strong><span>Экзамен просрочен</span></div>
        <div class="team-kpi-card"><strong>${noCheckCount}</strong><span>Без чек-листа</span></div>
      </div>

      <div class="team-filters-bar">
        <input type="search" id="teamSearchInput" value="${esc(teamSearchQuery)}" placeholder="Поиск по ФИО или табельному №...">
        ${
          !isMaster
            ? `<select id="teamSpecSelect" aria-label="Фильтр по специальности">
                <option value="all"${teamFilterSpec === "all" ? " selected" : ""}>Все специальности</option>
                ${data.professions
                  .map(
                    (p) =>
                      `<option value="${p.id}"${teamFilterSpec === p.id ? " selected" : ""}>${esc(splitProfTitleRank(p.title).name)}</option>`
                  )
                  .join("")}
              </select>`
            : ""
        }
        <select id="teamStatusSelect" aria-label="Фильтр по статусу">
          <option value="all"${teamFilterStatus === "all" ? " selected" : ""}>Все статусы</option>
          <option value="not_ready"${teamFilterStatus === "not_ready" ? " selected" : ""}>Только не допущенные</option>
          <option value="expired"${teamFilterStatus === "expired" ? " selected" : ""}>Экзамен не сдан / просрочен</option>
          <option value="ready"${teamFilterStatus === "ready" ? " selected" : ""}>Допущенные сегодня</option>
        </select>
      </div>

      <div class="muted" style="font-size:0.8rem; margin-bottom:8px;">
        Показано: <strong id="teamFilteredCount">${scopedWorkers.length}</strong> • Чек-лист сбрасывается ежедневно (${getTodayISO()})
      </div>
      <div id="teamWorkersRows" class="team-workers-list"></div>
    `;

    renderTeamWorkersRows(scopedWorkers);

    const searchEl = document.getElementById("teamSearchInput");
    const specEl = document.getElementById("teamSpecSelect");
    const statusEl = document.getElementById("teamStatusSelect");
    const syncBtn = document.getElementById("teamSyncCloudBtn");
    const csvBtn = document.getElementById("teamExportCsvBtn");

    if (searchEl) {
      searchEl.addEventListener("input", () => {
        teamSearchQuery = searchEl.value;
        renderTeamWorkersRows(scopedWorkers);
      });
    }
    if (specEl) {
      specEl.addEventListener("change", () => {
        teamFilterSpec = specEl.value;
        renderTeamWorkersRows(scopedWorkers);
      });
    }
    if (statusEl) {
      statusEl.addEventListener("change", () => {
        teamFilterStatus = statusEl.value;
        renderTeamWorkersRows(scopedWorkers);
      });
    }
    if (syncBtn) {
      syncBtn.addEventListener("click", async () => {
        syncBtn.disabled = true;
        syncBtn.textContent = "Синхр...";
        await syncAccountsFromCloud();
        refreshAllAfterAccountChange();
        renderMasterTeamPane();
      });
    }
    if (csvBtn) {
      csvBtn.addEventListener("click", () => {
        const rows = [
          ["ФИО", "Табельный №", "Специальность", "Тренажёр СИЗ", "Экзамен", "Дата экзамена", "Следующая пересдача", "Чек-лист сегодня", "Допуск"],
          ...scopedWorkers.map((w) => {
            const st = computeAccountStatus(w);
            const ex = st.examInfo;
            const ready = st.testPassed && st.doneChecks === st.totalChecks;
            return [
              w.fullName,
              w.tabNum || "",
              st.prof.title,
              st.trainerPassed ? "Пройден" : "Не пройден",
              ex.passed ? "Сдан" : ex.expired ? "Просрочен" : "Не сдан",
              ex.passedAt ? formatShortDateRU(ex.passedAt) : "",
              ex.nextAt ? formatShortDateRU(ex.nextAt) : "",
              `${st.doneChecks}/${st.totalChecks}`,
              ready ? "Допущен" : "Не допущен"
            ];
          })
        ];
        const csv = "\uFEFF" + rows.map((r) => r.map((v) => `"${String(v || "").replace(/"/g, '""')}"`).join(";")).join("\n");
        const a = document.createElement("a");
        a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8;" }));
        a.download = `workers_status_${getTodayISO()}.csv`;
        a.click();
      });
    }
  }

  function switchMasterTab(tab) {
    const isGuide = tab === "guide";
    const isJournal = tab === "journal";
    if (masterTabGuideBtn) {
      masterTabGuideBtn.classList.toggle("active", isGuide);
      masterTabGuideBtn.setAttribute("aria-selected", String(isGuide));
    }
    if (masterTabJournalBtn) {
      masterTabJournalBtn.classList.toggle("active", isJournal);
      masterTabJournalBtn.setAttribute("aria-selected", String(isJournal));
    }
    if (masterPaneGuide) masterPaneGuide.hidden = !isGuide;
    if (masterPaneJournal) masterPaneJournal.hidden = !isJournal;
    if (isJournal) renderAllJournal();
  }

  function openMasterModal(preferredTab = "guide") {
    const acc = typeof getActiveAccount === "function" ? getActiveAccount() : null;
    const targetProfId = currentProfession ? currentProfession.id : acc && acc.profId ? acc.profId : "";
    if (targetProfId && fiveMinProfSelect) fiveMinProfSelect.value = targetProfId;
    renderFiveMinBriefing();
    renderAllJournal();
    switchMasterTab(preferredTab === "journal" ? "journal" : "guide");
    if (masterDialog && !masterDialog.open) masterDialog.showModal();
  }

  function openTeamMonitorModal() {
    renderMasterTeamPane();
    if (teamMonitorTitle) {
      const adminActive = isAdminSession() && !getActiveAccount();
      const acc = getActiveAccount();
      const role = adminActive ? "admin" : acc ? getAccountRole(acc) : "guest";
      teamMonitorTitle.textContent =
        role === "admin"
          ? "Контроль всех работников"
          : role === "ot"
            ? "Контроль ОТиПБ (все специальности)"
            : "Мои работники";
    }
    if (teamMonitorDialog && !teamMonitorDialog.open) teamMonitorDialog.showModal();
    syncAccountsFromCloud().then((ok) => {
      if (ok) {
        renderMasterTeamPane();
        updateHomeDashboard();
      }
    });
  }

  if (masterTabGuideBtn) masterTabGuideBtn.addEventListener("click", () => switchMasterTab("guide"));
  if (masterTabJournalBtn) masterTabJournalBtn.addEventListener("click", () => switchMasterTab("journal"));
  if (dashOpenGuideBtn) dashOpenGuideBtn.addEventListener("click", () => openMasterModal("guide"));
  if (dashOpenJournalBtn) dashOpenJournalBtn.addEventListener("click", () => openMasterModal("journal"));

  if (openMasterBtn) openMasterBtn.addEventListener("click", () => openMasterModal("guide"));
  if (closeMasterBtn) closeMasterBtn.addEventListener("click", () => masterDialog.close());
  if (masterDialog) {
    masterDialog.addEventListener("click", (e) => {
      if (e.target === masterDialog) masterDialog.close();
    });
  }
  if (closeTeamMonitorBtn && teamMonitorDialog) {
    closeTeamMonitorBtn.addEventListener("click", () => teamMonitorDialog.close());
    teamMonitorDialog.addEventListener("click", (e) => {
      if (e.target === teamMonitorDialog) teamMonitorDialog.close();
    });
  }

  // SOS-модалка (с кликабельными tel:-ссылками + быстрым переходом к сообщению об опасности)
  function openSosModal() {
    const phonesHtml = data.sosGuide.phones
      .map((p) => {
        const cleanTel = p.tel || String(p.number || "").replace(/[^+\d]/g, "");
        return `
      <a href="tel:${cleanTel}" class="sos-phone-card sos-phone-link" title="Позвонить: ${p.number}">
        <div style="font-size:0.78rem; color:var(--muted);">${p.name}</div>
        <div class="sos-phone-call-row">
          <span class="sos-phone-num mono">${p.number}</span>
          <span class="sos-call-pill">
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z"/></svg>
            Вызов
          </span>
        </div>
      </a>
    `;
      })
      .join("");

    const cardsHtml = data.sosGuide.cards
      .map(
        (c) => `
      <div class="emerg-case-card" style="margin-bottom:10px;">
        <div class="emerg-case-title">${c.title}</div>
        <ol>${c.steps.map((s) => `<li>${s}</li>`).join("")}</ol>
      </div>
    `
      )
      .join("");

    sosBody.innerHTML = `
      <div style="display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; gap:8px; margin-bottom:10px; padding:10px 12px; border-radius:8px; border:1px solid #fecaca; background:rgba(220,38,38,0.06);">
        <span style="font-size:0.84rem; font-weight:700;">Заметили нарушение или опасную зону?</span>
        <button type="button" id="sosOpenHazardBtn" class="btn btn-primary-sm">Сообщить об опасности &rarr;</button>
      </div>
      <h4 class="sos-emerg-head">Экстренные телефоны</h4>
      <div class="sos-hint-banner">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z"/></svg>
        <span><strong>На телефоне можно позвонить сразу:</strong> просто нажмите на нужный номер ниже - откроется набор вызова.</span>
      </div>
      <div class="sos-phones-grid">${phonesHtml}</div>
      <h4 class="sos-subhead">Первая помощь в первые 60 секунд</h4>
      ${cardsHtml}
    `;
    const sosHazardBtn = sosBody.querySelector("#sosOpenHazardBtn");
    if (sosHazardBtn) {
      sosHazardBtn.addEventListener("click", () => {
        sosDialog.close();
        openHazardModal();
      });
    }
    sosDialog.showModal();
  }

  openSosBtn.addEventListener("click", openSosModal);
  openSosFromTabBtn.addEventListener("click", openSosModal);
  closeSosBtn.addEventListener("click", () => sosDialog.close());
  sosDialog.addEventListener("click", (e) => {
    if (e.target === sosDialog) sosDialog.close();
  });

  // Сводный Электронный журнал
  function getJournalHistory() {
    try {
      return JSON.parse(localStorage.getItem(JOURNAL_KEY)) || [];
    } catch {
      return [];
    }
  }

  function renderAllJournal() {
    const items = getJournalHistory();
    if (!items.length) {
      journalAllBody.innerHTML =
        '<p class="muted">Записей пока нет. Откройте любую профессию &rarr; «Тест (18) и журнал» &rarr; «Сформировать протокол».</p>';
      return;
    }
    journalAllBody.innerHTML = `
      <div style="overflow-x:auto;">
        <table class="journal-table">
          <thead>
            <tr>
              <th>№ записи</th>
              <th>Дата</th>
              <th>Работник</th>
              <th>Профессия</th>
              <th>Инструктаж</th>
              <th>Итог</th>
            </tr>
          </thead>
          <tbody>
            ${items
              .map(
                (it) => `
              <tr>
                <td><strong>${esc(it.id)}</strong></td>
                <td>${esc(it.date)}</td>
                <td>${esc(it.worker)}</td>
                <td>${esc(it.prof)}</td>
                <td>${esc(it.briefing)}</td>
                <td>${esc(it.result)}</td>
              </tr>
            `
              )
              .join("")}
          </tbody>
        </table>
      </div>
    `;
  }

  clearJournalBtn.addEventListener("click", () => {
    localStorage.removeItem(JOURNAL_KEY);
    renderAllJournal();
    updateHomeDashboard();
  });

  // Демо-протокол из раздела Тест
  (function initProtocolDialog() {
    const openBtn = document.getElementById("openProtocolBtn");
    const closeBtn = document.getElementById("closeProtocolBtn");
    const genBtn = document.getElementById("generateProtocolBtn");
    const printBtn = document.getElementById("printProtocolBtn");
    const dialog = document.getElementById("protocolDialog");
    const preview = document.getElementById("protocolPreview");
    const actions = document.getElementById("protocolActions");
    const histWrap = document.getElementById("journalHistoryWrap");
    const histList = document.getElementById("journalHistoryList");

    function renderHistory() {
      const items = getJournalHistory();
      if (!items.length) {
        histWrap.hidden = true;
        return;
      }
      histWrap.hidden = false;
      histList.innerHTML = items
        .map((it) => `<li><strong>${esc(it.id)}</strong> • ${esc(it.date)} • ${esc(it.worker)} (${esc(it.prof)}): ${esc(it.result)}</li>`)
        .join("");
    }

    function buildProtocol(saveToJournal) {
      const worker = document.getElementById("protoWorkerName").value.trim() || "Иванов Иван Иванович";
      const tabNum = document.getElementById("protoTabNum").value.trim() || "48291";
      const master = document.getElementById("protoMasterName").value.trim() || "Петров А.С.";
      const profTitleText = profTitle.textContent;
      const dept = profBadge.textContent;
      const iot = profIotBadge.textContent;
      const briefing = briefingTitle.textContent;
      const chk = checklistProgress.textContent;
      const quizScoreText = document.querySelector(".quiz-score:not([hidden])")?.textContent;

      const now = new Date();
      const dateStr = now.toLocaleDateString("ru-RU") + " " + now.toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit" });
      const recordId = "SEV-" + now.getFullYear() + "-" + String(Math.floor(1000 + Math.random() * 9000));
      const quizModeStr = lastQuizResult
        ? lastQuizResult.mode === "exam"
          ? "Режим экзамена (контрольный)"
          : "Режим обучения (с разбором)"
        : "Тест не завершён";
      const resultLabel = lastQuizResult
        ? `${lastQuizResult.modeTitle}: ${lastQuizResult.score} из ${lastQuizResult.total} (${lastQuizResult.pct}%)`
        : "Демо-режим (тест не завершён)";
      const isOk = Boolean(lastQuizResult && lastQuizResult.passed);

      preview.innerHTML = `
        <div class="protocol-sheet-head">
          <img src="media/brand/logo_color.png" alt="Северсталь" style="height: 36px;">
          <span class="protocol-demo-stamp">ДЕМО-ПРОТОКОЛ (ПРИМЕР)</span>
        </div>
        <div style="font-weight: 700; color: var(--primary); margin-bottom: 6px;">
          ПРОТОКОЛ № ${esc(recordId)} ПРОХОЖДЕНИЯ ИНСТРУКТАЖА ПО ОХРАНЕ ТРУДА
        </div>
        <table class="protocol-table">
          <tr><td>Дата и время</td><td><strong>${esc(dateStr)}</strong></td></tr>
          <tr><td>Работник</td><td><strong>${esc(worker)}</strong> (таб. № ${esc(tabNum)})</td></tr>
          <tr><td>Подразделение</td><td>${esc(dept)}</td></tr>
          <tr><td>Профессия</td><td>${esc(profTitleText)}</td></tr>
          <tr><td>Вид инструктажа</td><td><strong>${esc(briefing)}</strong></td></tr>
          <tr><td>Основание</td><td>${esc(iot)}</td></tr>
          <tr><td>Чек-лист СИЗ</td><td>Отмечено пунктов: <strong>${esc(chk)}</strong></td></tr>
          <tr><td>Режим тестирования</td><td><strong>${esc(quizModeStr)}</strong></td></tr>
          <tr><td>Проверка знаний</td><td><span class="${isOk ? "protocol-status-ok" : "protocol-status-pending"}">${esc(resultLabel)}</span></td></tr>
          <tr><td>Инструктирующий</td><td>${esc(master)} (подтверждено в системе)</td></tr>
        </table>
        <div style="font-size: 0.76rem; color: var(--muted); margin-top: 8px;">
          * Учебный демонстрационный образец для защиты проекта ЧГУ.
        </div>
      `;
      actions.hidden = false;

      if (saveToJournal) {
        const acc = getActiveAccount();
        const history = getJournalHistory();
        history.unshift({
          id: recordId,
          date: dateStr,
          worker,
          prof: profTitleText,
          profId: currentProfession ? currentProfession.id : null,
          accountId: acc ? acc.id : null,
          briefing,
          result: resultLabel
        });
        try {
          localStorage.setItem(JOURNAL_KEY, JSON.stringify(history.slice(0, 20)));
        } catch {}
        renderHistory();
        updateHomeDashboard();
      }
    }

    openBtn.addEventListener("click", () => {
      const acc = getActiveAccount();
      if (acc) {
        document.getElementById("protoWorkerName").value = acc.fullName;
        if (acc.tabNum) document.getElementById("protoTabNum").value = acc.tabNum;
      }
      buildProtocol(false);
      renderHistory();
      dialog.showModal();
    });
    genBtn.addEventListener("click", () => buildProtocol(true));
    printBtn.addEventListener("click", () => window.print());
    // Кнопки быстрого демо-входа (Работник / Мастер / ОТиПБ) для зала
    dialog.querySelectorAll(".acc-demo-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        const demoId = btn.dataset.demoId;
        const demoAcc = DEMO_ACCOUNTS.find((d) => d.id === demoId);
        if (!demoAcc) return;
        setAdminSession(false);
        setActiveAccountId(demoAcc.id);
        if (loginError) loginError.hidden = true;
        if (regError) regError.hidden = true;
        resetTeamFilters("");
        refreshAllAfterAccountChange();
        dialog.close();
      });
    });

    closeBtn.addEventListener("click", () => dialog.close());
    dialog.addEventListener("click", (e) => {
      if (e.target === dialog) dialog.close();
    });
  })();

  // Обратная связь (оценка проекта и отправка отзыва)
  (function initFeedback() {
    const dialog = document.getElementById("feedbackDialog");
    const openBtns = [document.getElementById("openFeedbackBtn"), document.getElementById("footerFeedbackBtn")];
    const closeBtn = document.getElementById("closeFeedbackBtn");

    const starBtns = document.querySelectorAll(".star-btn");
    const formWrap = document.getElementById("feedbackFormWrap");
    const commentInput = document.getElementById("feedbackComment");
    const authorInput = document.getElementById("feedbackAuthor");
    const sendBtn = document.getElementById("sendFeedbackBtn");
    const statusBox = document.getElementById("feedbackStatus");

    let selectedRating = 0;

    openBtns.forEach((b) => {
      if (b) {
        b.addEventListener("click", () => {
          statusBox.hidden = true;
          dialog.showModal();
        });
      }
    });
    // Кнопки быстрого демо-входа (Работник / Мастер / ОТиПБ) для зала
    dialog.querySelectorAll(".acc-demo-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        const demoId = btn.dataset.demoId;
        const demoAcc = DEMO_ACCOUNTS.find((d) => d.id === demoId);
        if (!demoAcc) return;
        setAdminSession(false);
        setActiveAccountId(demoAcc.id);
        if (loginError) loginError.hidden = true;
        if (regError) regError.hidden = true;
        resetTeamFilters("");
        refreshAllAfterAccountChange();
        dialog.close();
      });
    });

    closeBtn.addEventListener("click", () => dialog.close());
    dialog.addEventListener("click", (e) => {
      if (e.target === dialog) dialog.close();
    });

    starBtns.forEach((btn) => {
      btn.addEventListener("click", () => {
        selectedRating = Number(btn.dataset.val);
        starBtns.forEach((s) => s.classList.toggle("selected", Number(s.dataset.val) === selectedRating));
        formWrap.hidden = false;
        statusBox.hidden = true;
      });
    });

    sendBtn.addEventListener("click", async () => {
      if (!selectedRating) return;
      const comment = commentInput.value.trim() || "Без комментария";
      const author = authorInput.value.trim() || "Анонимный участник";
      const entry = { rating: selectedRating, comment, author, date: new Date().toLocaleString("ru-RU") };

      sendBtn.disabled = true;
      sendBtn.textContent = "Сохранение...";

      try {
        const list = JSON.parse(localStorage.getItem(FEEDBACK_KEY) || "[]");
        list.unshift(entry);
        localStorage.setItem(FEEDBACK_KEY, JSON.stringify(list));
      } catch {}

      try {
        await sbFetch("safety_reviews", {
          method: "POST",
          body: JSON.stringify(entry)
        });
      } catch {}

      statusBox.textContent = `Спасибо! Ваша оценка (${selectedRating} ★) сохранена.`;
      statusBox.hidden = false;
      sendBtn.disabled = false;
      sendBtn.textContent = "Отправить отзыв";
      commentInput.value = "";
    });
  })();

  // Личный кабинет (Работник / Мастер / ОТиПБ / Администратор ot1ze)
  (function initAccountSystem() {
    const AUTH_USER = "ot1ze";
    const dialog = document.getElementById("accountDialog");
    const dialogTitle = document.getElementById("accountDialogTitle");
    const closeBtn = document.getElementById("closeAccountBtn");
    const authPane = document.getElementById("accountAuthPane");
    const profilePane = document.getElementById("accountProfilePane");
    const adminPane = document.getElementById("accAdminPane");

    const tabCreateBtn = document.getElementById("accTabCreateBtn");
    const tabLoginBtn = document.getElementById("accTabLoginBtn");
    const createForm = document.getElementById("accCreateForm");
    const loginForm = document.getElementById("accLoginForm");

    const regRole = document.getElementById("accRegRole");
    const regRoleHint = document.getElementById("accRegRoleHint");
    const regName = document.getElementById("accRegName");
    const regTabNum = document.getElementById("accRegTabNum");
    const regProfWrap = document.getElementById("accRegProfWrap");
    const regProf = document.getElementById("accRegProf");
    const regPass = document.getElementById("accRegPass");
    const regError = document.getElementById("accRegError");

    const loginId = document.getElementById("accLoginId");
    const loginPass = document.getElementById("accLoginPass");
    const loginError = document.getElementById("accLoginError");

    const pendingBanner = document.getElementById("accPendingBanner");
    const profFullName = document.getElementById("accProfFullName");
    const profRoleBadge = document.getElementById("accProfRoleBadge");
    const profTabMeta = document.getElementById("accProfTabMeta");
    const profStatusBadge = document.getElementById("accProfStatusBadge");
    const profSpecName = document.getElementById("accProfSpecName");
    const profSummaryStats = document.getElementById("accProfSummaryStats");
    const accProgressFill = document.getElementById("accProgressFill");
    const accPhotoImg = document.getElementById("accPhotoImg");
    const accPhotoInput = document.getElementById("accPhotoInput");
    const accPhotoUploadBtn = document.getElementById("accPhotoUploadBtn");
    const accPhotoResetBtn = document.getElementById("accPhotoResetBtn");
    const changeProfWrap = document.getElementById("accChangeProfWrap");
    const changeProfSelect = document.getElementById("accChangeProfSelect");
    const saveProfBtn = document.getElementById("accSaveProfBtn");
    const saveProfMsg = document.getElementById("accSaveProfMsg");
    const teamMonitorBtn = document.getElementById("accTeamMonitorBtn");
    const goMyProfBtn = document.getElementById("accGoMyProfBtn");
    const logoutBtn = document.getElementById("accLogoutBtn");
    const deleteBtn = document.getElementById("accDeleteBtn");

    // Элементы панели администратора внутри #accountDialog
    const adminOpenTeamBtn = document.getElementById("adminOpenTeamBtn");
    const devLogoutBtn = document.getElementById("devLogoutBtn");
    const adminTabAccountsBtn = document.getElementById("adminTabAccountsBtn");
    const adminTabReviewsBtn = document.getElementById("adminTabReviewsBtn");
    const adminAccountsSection = document.getElementById("adminAccountsSection");
    const adminReviewsSection = document.getElementById("adminReviewsSection");

    const adminPendingSection = document.getElementById("adminPendingSection");
    const adminPendingCount = document.getElementById("adminPendingCount");
    const adminPendingList = document.getElementById("adminPendingList");

    const adminGlobalDocsBypass = document.getElementById("adminGlobalDocsBypass");
    const adminAccountsCount = document.getElementById("adminAccountsCount");
    const adminOpenCreateAccBtn = document.getElementById("adminOpenCreateAccBtn");
    const adminAccForm = document.getElementById("adminAccForm");
    const adminAccFormTitle = document.getElementById("adminAccFormTitle");
    const adminAccName = document.getElementById("adminAccName");
    const adminAccTab = document.getElementById("adminAccTab");
    const adminAccRole = document.getElementById("adminAccRole");
    const adminAccProfWrap = document.getElementById("adminAccProfWrap");
    const adminAccProf = document.getElementById("adminAccProf");
    const adminAccPassLabel = document.getElementById("adminAccPassLabel");
    const adminAccPass = document.getElementById("adminAccPass");
    const adminAccApproved = document.getElementById("adminAccApproved");
    const adminAccDocsAccess = document.getElementById("adminAccDocsAccess");
    const adminAccFormError = document.getElementById("adminAccFormError");
    const adminAccCancelBtn = document.getElementById("adminAccCancelBtn");
    const adminAccountsList = document.getElementById("adminAccountsList");

    const refreshReviewsBtn = document.getElementById("refreshReviewsBtn");
    const exportReviewsCsvBtn = document.getElementById("exportReviewsCsvBtn");
    const adminKpiCards = document.getElementById("adminKpiCards");
    const adminReviewsList = document.getElementById("adminReviewsList");

    let cachedReviews = [];
    let editingAccountId = null;

    const PHOTO_STORAGE_KEY = "severstal_ot_photos_v1";
    function loadPhotoMap() {
      try {
        return JSON.parse(localStorage.getItem(PHOTO_STORAGE_KEY) || "{}");
      } catch {
        return {};
      }
    }
    function savePhotoForAccount(acc, dataUrl) {
      const map = loadPhotoMap();
      const key = acc.tabNum || acc.id;
      if (dataUrl) map[key] = dataUrl;
      else delete map[key];
      try {
        localStorage.setItem(PHOTO_STORAGE_KEY, JSON.stringify(map));
      } catch {}
    }
    function getPhotoForAccount(acc) {
      const map = loadPhotoMap();
      return map[acc.tabNum || acc.id] || "";
    }

    if (accPhotoUploadBtn && accPhotoInput) {
      accPhotoUploadBtn.addEventListener("click", () => accPhotoInput.click());
      accPhotoInput.addEventListener("change", () => {
        const file = accPhotoInput.files && accPhotoInput.files[0];
        const acc = getActiveAccount();
        if (!file || !acc) return;
        const reader = new FileReader();
        reader.onload = () => {
          const img = new Image();
          img.onload = () => {
            const size = 240;
            const canvas = document.createElement("canvas");
            canvas.width = size;
            canvas.height = size;
            const ctx = canvas.getContext("2d");
            const minSide = Math.min(img.width, img.height);
            const sx = (img.width - minSide) / 2;
            const sy = (img.height - minSide) / 2;
            ctx.drawImage(img, sx, sy, minSide, minSide, 0, 0, size, size);
            const compressed = canvas.toDataURL("image/jpeg", 0.82);
            savePhotoForAccount(acc, compressed);
            renderProfileView(acc);
          };
          img.src = reader.result;
        };
        reader.readAsDataURL(file);
        accPhotoInput.value = "";
      });
    }
    if (accPhotoResetBtn) {
      accPhotoResetBtn.addEventListener("click", () => {
        const acc = getActiveAccount();
        if (!acc) return;
        savePhotoForAccount(acc, "");
        renderProfileView(acc);
      });
    }

    function fillProfessionSelects() {
      const optionsHtml = data.professions
        .map((p) => `<option value="${p.id}">${p.title} (${p.department})</option>`)
        .join("");
      regProf.innerHTML = optionsHtml;
      changeProfSelect.innerHTML = optionsHtml;
      if (adminAccProf) adminAccProf.innerHTML = optionsHtml;
    }
    fillProfessionSelects();

    function syncRegRoleFields() {
      const role = regRole ? regRole.value : "worker";
      const isOt = role === "ot";
      if (regProfWrap) regProfWrap.hidden = isOt;
      if (regProf) regProf.required = !isOt;
      if (regRoleHint) regRoleHint.hidden = role === "worker";
    }
    if (regRole) {
      regRole.addEventListener("change", syncRegRoleFields);
      syncRegRoleFields();
    }

    function syncAdminAccRoleFields() {
      if (!adminAccRole) return;
      const role = adminAccRole.value;
      const isOt = role === "ot";
      if (adminAccProfWrap) adminAccProfWrap.hidden = isOt;
      if (adminAccProf) adminAccProf.required = !isOt;
    }
    if (adminAccRole) {
      adminAccRole.addEventListener("change", syncAdminAccRoleFields);
    }

    function switchAuthTab(mode) {
      const isCreate = mode === "create";
      tabCreateBtn.classList.toggle("active", isCreate);
      tabCreateBtn.setAttribute("aria-selected", String(isCreate));
      tabLoginBtn.classList.toggle("active", !isCreate);
      tabLoginBtn.setAttribute("aria-selected", String(!isCreate));
      createForm.hidden = !isCreate;
      loginForm.hidden = isCreate;
      regError.hidden = true;
      loginError.hidden = true;
    }

    function switchAdminTab(tab) {
      const isAcc = tab === "accounts";
      adminTabAccountsBtn.classList.toggle("active", isAcc);
      adminTabAccountsBtn.setAttribute("aria-selected", String(isAcc));
      adminTabReviewsBtn.classList.toggle("active", !isAcc);
      adminTabReviewsBtn.setAttribute("aria-selected", String(!isAcc));
      adminAccountsSection.hidden = !isAcc;
      adminReviewsSection.hidden = isAcc;
      if (isAcc) {
        renderAdminAccounts();
        syncAccountsFromCloud().then((ok) => {
          if (ok) {
            renderAdminAccounts();
            refreshAllAfterAccountChange();
          }
        });
      } else {
        loadAllReviews();
      }
    }

    function openAdminAccForm(acc = null) {
      editingAccountId = acc ? acc.id : null;
      adminAccForm.hidden = false;
      adminAccFormError.hidden = true;
      if (acc) {
        const role = getAccountRole(acc);
        adminAccFormTitle.textContent = "Изменить аккаунт";
        adminAccName.value = acc.fullName || "";
        adminAccTab.value = acc.tabNum || "";
        if (adminAccRole) adminAccRole.value = role;
        adminAccProf.value = acc.profId || data.professions[0].id;
        adminAccPassLabel.textContent = "Новый пароль (оставьте пустым, чтобы не менять)";
        adminAccPass.value = "";
        if (adminAccApproved) adminAccApproved.checked = isAccountApproved(acc);
        adminAccDocsAccess.checked = Boolean(acc.canAccessDocs);
      } else {
        adminAccFormTitle.textContent = "Создать аккаунт";
        adminAccName.value = "";
        adminAccTab.value = "";
        if (adminAccRole) adminAccRole.value = "worker";
        adminAccProf.value = data.professions[0].id;
        adminAccPassLabel.textContent = "Пароль / PIN (от 4 симв.) *";
        adminAccPass.value = "";
        if (adminAccApproved) adminAccApproved.checked = true;
        adminAccDocsAccess.checked = false;
      }
      syncAdminAccRoleFields();
      adminAccName.focus();
    }

    function renderAdminAccounts() {
      const list = loadAccounts();
      const activeAcc = getActiveAccount();
      adminAccountsCount.textContent = String(list.length);
      try {
        adminGlobalDocsBypass.checked = localStorage.getItem(DOCS_BYPASS_KEY) === "1";
      } catch {
        adminGlobalDocsBypass.checked = false;
      }

      // 1. Блок заявок (Мастер / ОТиПБ, ожидающие одобрения)
      const pending = list.filter((a) => getAccountRole(a) !== "worker" && !isAccountApproved(a));
      if (adminPendingSection && adminPendingList && adminPendingCount) {
        adminPendingCount.textContent = String(pending.length);
        adminPendingSection.hidden = pending.length === 0;
        adminPendingList.innerHTML = "";
        pending.forEach((acc) => {
          const role = getAccountRole(acc);
          const profObj = data.professions.find((p) => p.id === acc.profId) || data.professions[0];
          const card = document.createElement("div");
          card.className = "admin-acc-card admin-pending-card";
          card.innerHTML = `
            <div class="admin-acc-head">
              <div>
                <strong>${esc(acc.fullName)}</strong>
                ${acc.tabNum ? `<span class="muted mono" style="font-size:0.78rem;"> • Таб. №${esc(acc.tabNum)}</span>` : ""}
                <div class="muted" style="font-size:0.8rem; margin-top:2px;">
                  Запрашиваемая роль: <strong>${ROLE_LABELS[role]}</strong>${role === "master" ? ` (${esc(profObj.title)})` : " (все специальности)"}
                </div>
              </div>
              <span class="admin-badge is-pending">Ожидает одобрения</span>
            </div>
            <div class="admin-acc-actions">
              <button type="button" class="btn btn-primary-sm adm-approve-btn">Одобрить права</button>
              <button type="button" class="btn btn-secondary btn-sm adm-reject-btn" style="color:var(--accent);">Отклонить и удалить</button>
            </div>
          `;
          card.querySelector(".adm-approve-btn").addEventListener("click", async () => {
            const accounts = loadAccounts();
            const target = accounts.find((x) => x.id === acc.id);
            if (!target) return;
            target.approved = true;
            saveAccounts(accounts);
            await cloudUpsertAccount(target, getAccountProgress(target.id));
            renderAdminAccounts();
            refreshAllAfterAccountChange();
          });
          card.querySelector(".adm-reject-btn").addEventListener("click", async () => {
            if (!(await showAppConfirm(`Отклонить заявку и удалить аккаунт «${acc.fullName}»?`, "Отклонение заявки", "Отклонить и удалить"))) return;
            const remaining = loadAccounts().filter((x) => x.id !== acc.id);
            saveAccounts(remaining);
            cloudDeleteAccount(acc.id);
            renderAdminAccounts();
            refreshAllAfterAccountChange();
          });
          adminPendingList.appendChild(card);
        });
      }

      if (!list.length) {
        adminAccountsList.innerHTML =
          '<p class="muted" style="font-size:0.86rem;">Созданных аккаунтов пока нет. Нажмите «+ Создать аккаунт».</p>';
        return;
      }

      adminAccountsList.innerHTML = "";
      list.forEach((acc) => {
        const status = computeAccountStatus(acc);
        const role = getAccountRole(acc);
        const approved = isAccountApproved(acc);
        const isActive = Boolean(activeAcc && activeAcc.id === acc.id);
        const card = document.createElement("div");
        card.className = `admin-acc-card${isActive ? " active-session" : ""}`;
        const specLine = role === "ot" ? "Контроль всех специальностей (ОТиПБ)" : `${status.prof.title} (${status.prof.department})`;
        const progressLine =
          role === "worker"
            ? ` • Готовность: <strong>${status.pct}%</strong> (экз: ${status.testPassed ? "сдан" : status.examInfo.expired ? "просрочен" : "нет"}, чек: ${status.doneChecks}/${status.totalChecks})`
            : "";

        card.innerHTML = `
          <div class="admin-acc-head">
            <div>
              <strong>${esc(acc.fullName)}</strong>
              ${acc.tabNum ? `<span class="muted mono" style="font-size:0.78rem;"> • Таб. №${esc(acc.tabNum)}</span>` : ""}
              <div class="muted" style="font-size:0.8rem; margin-top:2px;">
                ${esc(specLine)}${progressLine}
              </div>
            </div>
            <div class="admin-acc-badges">
              <span class="admin-badge role-${role}">${ROLE_LABELS[role]}</span>
              ${
                role !== "worker"
                  ? `<span class="admin-badge ${approved ? "pdf-ok" : "is-pending"}">${approved ? "Одобрен" : "Ожидает"}</span>`
                  : ""
              }
              <span class="admin-badge ${acc.canAccessDocs ? "pdf-ok" : "pdf-lock"}">
                ${acc.canAccessDocs ? "PDF: открыт" : "PDF: пароль"}
              </span>
            </div>
          </div>
          <div class="admin-acc-actions">
            ${
              role !== "worker"
                ? `<button type="button" class="btn btn-secondary btn-sm adm-toggle-approve">${
                    approved ? "Заморозить права" : "Одобрить роль ✓"
                  }</button>`
                : ""
            }
            <button type="button" class="btn btn-secondary btn-sm adm-toggle-pdf">${
              acc.canAccessDocs ? "Закрыть PDF" : "Открыть PDF"
            }</button>
            <button type="button" class="btn btn-secondary btn-sm adm-edit">Изменить</button>
            <button type="button" class="btn btn-secondary btn-sm adm-switch">Войти</button>
            <button type="button" class="btn btn-secondary btn-sm adm-del" style="color:var(--accent);">Удалить</button>
          </div>
        `;

        const approveBtn = card.querySelector(".adm-toggle-approve");
        if (approveBtn) {
          approveBtn.addEventListener("click", async () => {
            const accounts = loadAccounts();
            const target = accounts.find((x) => x.id === acc.id);
            if (!target) return;
            target.approved = !isAccountApproved(target);
            saveAccounts(accounts);
            await cloudUpsertAccount(target, getAccountProgress(target.id));
            renderAdminAccounts();
            refreshAllAfterAccountChange();
          });
        }

        card.querySelector(".adm-toggle-pdf").addEventListener("click", () => {
          const accounts = loadAccounts();
          const target = accounts.find((x) => x.id === acc.id);
          if (!target) return;
          target.canAccessDocs = !target.canAccessDocs;
          saveAccounts(accounts);
          cloudUpsertAccount(target, getAccountProgress(target.id));
          renderAdminAccounts();
          refreshAllAfterAccountChange();
        });

        card.querySelector(".adm-edit").addEventListener("click", () => openAdminAccForm(acc));

        card.querySelector(".adm-switch").addEventListener("click", () => {
          setAdminSession(false);
          setActiveAccountId(acc.id);
          refreshAllAfterAccountChange();
          openAccountModal("profile");
        });

        card.querySelector(".adm-del").addEventListener("click", async () => {
          if (!(await showAppConfirm(`Удалить аккаунт «${acc.fullName}»?`, "Удаление аккаунта", "Удалить"))) return;
          const remaining = loadAccounts().filter((x) => x.id !== acc.id);
          saveAccounts(remaining);
          cloudDeleteAccount(acc.id);
          try {
            const map = loadAllAccProgress();
            delete map[acc.id];
            localStorage.setItem(ACC_PROGRESS_KEY, JSON.stringify(map));
          } catch {}
          if (activeAcc && activeAcc.id === acc.id) setActiveAccountId(null);
          if (editingAccountId === acc.id) {
            adminAccForm.hidden = true;
            editingAccountId = null;
          }
          renderAdminAccounts();
          refreshAllAfterAccountChange();
        });

        adminAccountsList.appendChild(card);
      });
    }

    function getLocalReviews() {
      try {
        return JSON.parse(localStorage.getItem(FEEDBACK_KEY) || "[]");
      } catch {
        return [];
      }
    }

    function saveLocalReviews(list) {
      try {
        localStorage.setItem(FEEDBACK_KEY, JSON.stringify(list));
      } catch {}
    }

    async function loadAllReviews() {
      let list = getLocalReviews();
      try {
        const remote = await sbFetch("safety_reviews?select=*&order=id.desc");
        if (Array.isArray(remote)) list = remote;
      } catch {}
      cachedReviews = list;
      renderAdminReviews(list);
    }

    function renderAdminReviews(list) {
      const total = list.length;
      const avg = total ? (list.reduce((s, r) => s + Number(r.rating || 0), 0) / total).toFixed(1) : "-";
      const positive = total ? Math.round((list.filter((r) => Number(r.rating) >= 4).length / total) * 100) : 0;

      adminKpiCards.innerHTML = `
        <div class="admin-kpi-card">
          <div class="admin-kpi-val">${total}</div>
          <div class="admin-kpi-lbl">Всего отзывов</div>
        </div>
        <div class="admin-kpi-card">
          <div class="admin-kpi-val">${avg} &#9733;</div>
          <div class="admin-kpi-lbl">Средняя оценка</div>
        </div>
        <div class="admin-kpi-card">
          <div class="admin-kpi-val">${total ? positive + "%" : "-"}</div>
          <div class="admin-kpi-lbl">Положительных (KPI &ge; 80%)</div>
        </div>
      `;

      if (!total) {
        adminReviewsList.innerHTML = '<p class="muted">Отзывов пока нет.</p>';
        return;
      }

      adminReviewsList.innerHTML = `
        <div id="adminRevEditWrap" class="admin-rev-edit-form" hidden>
          <h4>Редактировать отзыв</h4>
          <div class="protocol-form-row">
            <label class="fb-label">
              <span>Оценка</span>
              <select id="admRevEditRating">
                <option value="5">5 ★</option>
                <option value="4">4 ★</option>
                <option value="3">3 ★</option>
                <option value="2">2 ★</option>
                <option value="1">1 ★</option>
              </select>
            </label>
            <label class="fb-label">
              <span>Автор</span>
              <input type="text" id="admRevEditAuthor" placeholder="Автор">
            </label>
          </div>
          <label class="fb-label">
            <span>Комментарий</span>
            <textarea id="admRevEditComment" rows="2"></textarea>
          </label>
          <div style="display:flex; gap:8px; flex-wrap:wrap;">
            <button type="button" id="admRevSaveBtn" class="btn btn-primary-sm">Сохранить</button>
            <button type="button" id="admRevCancelBtn" class="btn btn-secondary btn-sm">Отмена</button>
          </div>
        </div>
        <table class="journal-table" style="margin-top:8px;">
          <thead>
            <tr>
              <th>Дата</th>
              <th>Оценка</th>
              <th>Автор</th>
              <th>Комментарий</th>
              <th>Действия</th>
            </tr>
          </thead>
          <tbody>
            ${list
              .map(
                (r, idx) => `
              <tr>
                <td>${esc(r.date || "")}</td>
                <td><strong>${esc(String(r.rating))} &#9733;</strong></td>
                <td>${esc(r.author || "Аноним")}</td>
                <td>${esc(r.comment || "")}</td>
                <td>
                  <div class="admin-rev-actions">
                    <button type="button" class="btn btn-secondary btn-sm adm-rev-edit" data-idx="${idx}">Изменить</button>
                    <button type="button" class="btn btn-secondary btn-sm adm-rev-del" data-idx="${idx}" style="color:var(--accent);">Удалить</button>
                  </div>
                </td>
              </tr>
            `
              )
              .join("")}
          </tbody>
        </table>
      `;

      const editWrap = document.getElementById("adminRevEditWrap");
      const editRating = document.getElementById("admRevEditRating");
      const editAuthor = document.getElementById("admRevEditAuthor");
      const editComment = document.getElementById("admRevEditComment");
      const saveBtn = document.getElementById("admRevSaveBtn");
      const cancelBtn = document.getElementById("admRevCancelBtn");
      let editingIdx = -1;

      adminReviewsList.querySelectorAll(".adm-rev-edit").forEach((btn) => {
        btn.addEventListener("click", () => {
          editingIdx = Number(btn.dataset.idx);
          const item = list[editingIdx];
          if (!item || !editWrap) return;
          editRating.value = String(item.rating || 5);
          editAuthor.value = item.author || "";
          editComment.value = item.comment || "";
          editWrap.hidden = false;
          editComment.focus();
        });
      });

      if (cancelBtn && editWrap) {
        cancelBtn.addEventListener("click", () => {
          editWrap.hidden = true;
          editingIdx = -1;
        });
      }

      if (saveBtn) {
        saveBtn.addEventListener("click", async () => {
          if (editingIdx < 0 || !list[editingIdx]) return;
          const target = list[editingIdx];
          const newRating = Number(editRating.value) || 5;
          const newAuthor = editAuthor.value.trim() || "Анонимный участник";
          const newComment = editComment.value.trim() || "Без комментария";

          saveBtn.disabled = true;
          saveBtn.textContent = "Сохранение...";

          const localList = getLocalReviews();
          const localMatch = localList.find((x) => (target.id && x.id === target.id) || (x.date === target.date && x.comment === target.comment));
          if (localMatch) {
            localMatch.rating = newRating;
            localMatch.author = newAuthor;
            localMatch.comment = newComment;
            saveLocalReviews(localList);
          }

          if (target.id) {
            try {
              await sbFetch(`safety_reviews?id=eq.${encodeURIComponent(target.id)}`, {
                method: "PATCH",
                body: JSON.stringify({ rating: newRating, author: newAuthor, comment: newComment })
              });
            } catch {}
          }

          target.rating = newRating;
          target.author = newAuthor;
          target.comment = newComment;
          cachedReviews = list;
          renderAdminReviews(list);
        });
      }

      adminReviewsList.querySelectorAll(".adm-rev-del").forEach((btn) => {
        btn.addEventListener("click", async () => {
          const idx = Number(btn.dataset.idx);
          const target = list[idx];
          if (!target) return;
          if (!(await showAppConfirm(`Удалить отзыв от «${target.author || "Аноним"}»?`, "Удаление отзыва", "Удалить"))) return;

          const localFiltered = getLocalReviews().filter(
            (x) => !((target.id && x.id === target.id) || (x.date === target.date && x.comment === target.comment))
          );
          saveLocalReviews(localFiltered);

          if (target.id) {
            try {
              await sbFetch(`safety_reviews?id=eq.${encodeURIComponent(target.id)}`, { method: "DELETE" });
            } catch {}
          }

          const updated = list.filter((_, i) => i !== idx);
          cachedReviews = updated;
          renderAdminReviews(updated);
        });
      });
    }

    if (adminTabAccountsBtn) adminTabAccountsBtn.addEventListener("click", () => switchAdminTab("accounts"));
    if (adminTabReviewsBtn) adminTabReviewsBtn.addEventListener("click", () => switchAdminTab("reviews"));

    if (adminGlobalDocsBypass) {
      adminGlobalDocsBypass.addEventListener("change", () => {
        try {
          if (adminGlobalDocsBypass.checked) localStorage.setItem(DOCS_BYPASS_KEY, "1");
          else localStorage.removeItem(DOCS_BYPASS_KEY);
        } catch {}
        if (currentProfession) renderDocsState();
      });
    }

    if (adminOpenCreateAccBtn) adminOpenCreateAccBtn.addEventListener("click", () => openAdminAccForm(null));
    if (adminAccCancelBtn) {
      adminAccCancelBtn.addEventListener("click", () => {
        adminAccForm.hidden = true;
        editingAccountId = null;
      });
    }

    if (adminAccForm) {
      adminAccForm.addEventListener("submit", async (e) => {
        e.preventDefault();
        const fullName = adminAccName.value.trim();
        const tabNum = adminAccTab.value.trim();
        const role = adminAccRole ? adminAccRole.value : "worker";
        const profId = role === "ot" ? data.professions[0].id : adminAccProf.value;
        const pass = adminAccPass.value;
        const approved = role === "worker" ? true : Boolean(adminAccApproved && adminAccApproved.checked);
        const canAccessDocs = adminAccDocsAccess.checked;

        if (fullName.length < 2) {
          adminAccFormError.textContent = "Введите ФИО.";
          adminAccFormError.hidden = false;
          return;
        }
        if (!tabNum) {
          adminAccFormError.textContent = "Укажите табельный номер - он должен быть уникальным.";
          adminAccFormError.hidden = false;
          return;
        }
        if (!editingAccountId && pass.length < 4) {
          adminAccFormError.textContent = "Для нового аккаунта задайте пароль от 4 символов.";
          adminAccFormError.hidden = false;
          return;
        }
        if (editingAccountId && pass && pass.length < 4) {
          adminAccFormError.textContent = "Новый пароль должен быть не короче 4 символов.";
          adminAccFormError.hidden = false;
          return;
        }

        const synced = await syncAccountsFromCloud();
        if (!synced) {
          adminAccFormError.textContent = "Не удалось проверить базу данных. Проверьте интернет и попробуйте снова.";
          adminAccFormError.hidden = false;
          return;
        }

        const accounts = loadAccounts();
        const tabTaken = accounts.find(
          (x) => x.id !== editingAccountId && x.tabNum && x.tabNum.trim().toLowerCase() === tabNum.toLowerCase()
        );
        if (tabTaken) {
          adminAccFormError.textContent = `Аккаунт с табельным № «${tabNum}» уже существует (${tabTaken.fullName}). Измените табельный номер.`;
          adminAccFormError.hidden = false;
          return;
        }

        let savedAcc = null;
        let cloudRes = { ok: true };
        if (editingAccountId) {
          const target = accounts.find((x) => x.id === editingAccountId);
          if (target) {
            target.fullName = fullName;
            target.tabNum = tabNum;
            target.role = role;
            target.approved = approved;
            target.profId = profId;
            target.canAccessDocs = canAccessDocs;
            if (pass) target.passHash = await hashWorkerPass(pass);
            savedAcc = target;
            cloudRes = await cloudUpsertAccount(savedAcc, getAccountProgress(savedAcc.id));
          }
        } else {
          savedAcc = {
            id: "acc_" + Date.now() + "_" + Math.floor(100 + Math.random() * 900),
            fullName,
            tabNum,
            role,
            approved,
            profId,
            canAccessDocs,
            passHash: await hashWorkerPass(pass),
            createdAt: new Date().toISOString()
          };
          cloudRes = await cloudInsertAccount(savedAcc, { checks: {}, checkDate: getTodayISO(), passedQuizzes: {}, examDates: {} });
          if (cloudRes.ok) accounts.push(savedAcc);
        }

        if (!cloudRes.ok) {
          adminAccFormError.textContent = `Ошибка базы данных: ${cloudRes.error}`;
          adminAccFormError.hidden = false;
          return;
        }
        saveAccounts(accounts);
        adminAccForm.hidden = true;
        editingAccountId = null;
        renderAdminAccounts();
        refreshAllAfterAccountChange();
      });
    }

    if (refreshReviewsBtn) refreshReviewsBtn.addEventListener("click", loadAllReviews);
    if (exportReviewsCsvBtn) {
      exportReviewsCsvBtn.addEventListener("click", () => {
        if (!cachedReviews.length) return;
        const rows = [["Дата", "Оценка", "Автор", "Комментарий"], ...cachedReviews.map((r) => [r.date, r.rating, r.author, r.comment])];
        const csv = "\uFEFF" + rows.map((row) => row.map((v) => `"${String(v || "").replace(/"/g, '""')}"`).join(";")).join("\n");
        const a = document.createElement("a");
        a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8;" }));
        a.download = "reviews_severstal.csv";
        a.click();
      });
    }
    if (adminOpenTeamBtn) {
      adminOpenTeamBtn.addEventListener("click", () => {
        dialog.close();
        openTeamMonitorModal();
      });
    }
    if (devLogoutBtn) {
      devLogoutBtn.addEventListener("click", () => {
        setAdminSession(false);
        resetTeamFilters("");
        refreshAllAfterAccountChange();
        dialog.close();
      });
    }

    function renderProfileView(acc) {
      const role = getAccountRole(acc);
      const approved = isAccountApproved(acc);
      const status = computeAccountStatus(acc);
      const { name: cleanTitle, rank: profRank } = splitProfTitleRank(status.prof.title);

      profFullName.textContent = acc.fullName;
      if (profRoleBadge) {
        profRoleBadge.textContent = ROLE_LABELS[role];
        profRoleBadge.className = `acc-role-badge role-${role}`;
      }
      profTabMeta.textContent = acc.tabNum ? `Табельный № ${acc.tabNum}` : "Табельный № не указан";

      if (pendingBanner) {
        if (role !== "worker" && !approved) {
          pendingBanner.hidden = false;
          pendingBanner.innerHTML = `
            <strong>Ожидает подтверждения администратора</strong>
            <span>Аккаунт с ролью «${ROLE_LABELS[role]}» создан. Просмотр списка работников и их статусов откроется сразу после одобрения администратором.</span>
          `;
        } else {
          pendingBanner.hidden = true;
        }
      }

      if (role === "ot") {
        profStatusBadge.textContent = approved ? "ОТиПБ ✓" : "Ожидает";
        if (accProgressFill) accProgressFill.style.width = approved ? "100%" : "0%";
      } else {
        profStatusBadge.textContent = `${status.pct}%`;
        if (accProgressFill) accProgressFill.style.width = `${status.pct}%`;
      }

      const customPhoto = getPhotoForAccount(acc);
      if (accPhotoImg) {
        if (customPhoto) {
          accPhotoImg.src = customPhoto;
          accPhotoImg.alt = acc.fullName;
        } else if (role === "ot") {
          const otSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#3b82f6"/><stop offset="100%" stop-color="#6d28d9"/></linearGradient></defs><rect width="120" height="120" rx="20" fill="url(#g)"/><path d="M60 22l28 11v23c0 19-12 35-28 42-16-7-28-23-28-42V33l28-11z" fill="none" stroke="#ffffff" stroke-width="5" stroke-linejoin="round"/><polyline points="48 60 56 68 74 50" fill="none" stroke="#ffffff" stroke-width="5.5" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
          accPhotoImg.src = "data:image/svg+xml;utf8," + encodeURIComponent(otSvg);
          accPhotoImg.alt = "Специалист ОТиПБ";
        } else if (role === "master") {
          const masterSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#002f6c"/><stop offset="100%" stop-color="#2563eb"/></linearGradient></defs><rect width="120" height="120" rx="20" fill="url(#g)"/><path d="M36 70h48v9a4 4 0 0 1-4 4H40a4 4 0 0 1-4-4v-9z" fill="none" stroke="#ffffff" stroke-width="4.8"/><path d="M40 70a20 20 0 0 1 40 0" fill="none" stroke="#ffffff" stroke-width="4.8"/><line x1="60" y1="36" x2="60" y2="50" stroke="#ffffff" stroke-width="4.8" stroke-linecap="round"/></svg>`;
          accPhotoImg.src = "data:image/svg+xml;utf8," + encodeURIComponent(masterSvg);
          accPhotoImg.alt = "Мастер участка";
        } else {
          accPhotoImg.src = `media/professions_square/${status.prof.id}.webp`;
          accPhotoImg.alt = cleanTitle;
        }
        accPhotoImg.classList.toggle("is-custom-photo", Boolean(customPhoto));
      }
      if (accPhotoResetBtn) accPhotoResetBtn.hidden = !customPhoto;

      if (role === "ot") {
        profSpecName.innerHTML = `
          <span class="acc-spec-chip">ОТиПБ • Все 6 специальностей</span>
          <span class="acc-dept-sub">Контроль допусков и сроков экзаменов</span>
        `;
      } else {
        profSpecName.innerHTML = `
          <span class="acc-spec-chip">${esc(cleanTitle)}${profRank ? ` • ${esc(profRank)}` : ""}</span>
          <span class="acc-dept-sub">${esc(status.prof.department)}</span>
        `;
      }

      if (role === "master" || role === "ot") {
        const allWorkers = loadAccounts().filter((w) => getAccountRole(w) === "worker");
        const scopedWorkers = role === "master" ? allWorkers.filter((w) => w.profId === acc.profId) : allWorkers;
        const readyWorkers = scopedWorkers.filter((w) => {
          const st = computeAccountStatus(w);
          return st.testPassed && st.doneChecks === st.totalChecks;
        }).length;

        profSummaryStats.innerHTML = approved
          ? `
            <div class="acc-status-grid">
              <div class="acc-status-tile">
                <span>В зоне контроля</span>
                <strong>${scopedWorkers.length} чел.</strong>
              </div>
              <div class="acc-status-tile is-ok">
                <span>Допущены сегодня</span>
                <strong>${readyWorkers} чел.</strong>
              </div>
              <div class="acc-status-tile">
                <span>Требуют внимания</span>
                <strong>${scopedWorkers.length - readyWorkers} чел.</strong>
              </div>
            </div>
            <div class="acc-meta-pills">
              <span class="acc-meta-pill">Статус прав: <strong>Подтверждён ✓</strong></span>
              <span class="acc-meta-pill">ИОТ PDF: <strong>${acc.canAccessDocs ? "Открыты" : "По паролю"}</strong></span>
            </div>
          `
          : `
            <div class="acc-meta-pills">
              <span class="acc-meta-pill">Статус прав: <strong>Ожидает администратора</strong></span>
            </div>
          `;

        const permitCard = document.getElementById("accPermitCard");
        if (permitCard) {
          permitCard.innerHTML = `
            <div class="acc-permit-title">Права доступа руководителя</div>
            <div>Уровень: <strong>${role === "ot" ? "Все подразделения предприятия (ОТиПБ)" : `Специальность «${esc(cleanTitle)}»`}</strong></div>
            <div>Статус аккаунта: <span class="${approved ? "acc-permit-ok" : "acc-permit-wait"}">${
              approved
                ? role === "ot"
                  ? "Активен — открыт раздел «Контроль ОТиПБ»"
                  : "Активен — открыт раздел «Мои работники»"
                : "Заблокирован до одобрения администратором"
            }</span></div>
          `;
        }
      } else {
        const ex = status.examInfo;
        const examLabel = ex.passed
          ? `Сдан (${ex.daysLeft} дн.)`
          : ex.expired
            ? "Просрочен"
            : "Не сдан";

        profSummaryStats.innerHTML = `
          <div class="acc-status-grid">
            <div class="acc-status-tile ${status.trainerPassed ? "is-ok" : ""}">
              <span>Тренажёр СИЗ</span>
              <strong>${status.trainerPassed ? "Пройден ✓" : "Не пройден"}</strong>
            </div>
            <div class="acc-status-tile ${status.testPassed ? "is-ok" : ""}">
              <span>Экзамен (30 дн.)</span>
              <strong>${examLabel}</strong>
            </div>
            <div class="acc-status-tile ${status.doneChecks === status.totalChecks ? "is-ok" : ""}">
              <span>Чек-лист сегодня</span>
              <strong class="mono">${status.doneChecks} / ${status.totalChecks}</strong>
            </div>
          </div>
          <div class="acc-meta-pills">
            <span class="acc-meta-pill">Протоколов: <strong>${status.myProtocols}</strong></span>
            <span class="acc-meta-pill">ИОТ PDF: <strong>${acc.canAccessDocs ? "Открыты" : "По паролю"}</strong></span>
          </div>
        `;
        const permitCard = document.getElementById("accPermitCard");
        if (permitCard) {
          const nextBriefDate = getNextBriefingDateLabel(acc);
          const readyToWork = status.testPassed && status.doneChecks === status.totalChecks;
          const examDateLine = ex.passed
            ? `Экзамен сдан: <strong>${ex.passedAt ? formatShortDateRU(ex.passedAt) : "зачтён"}</strong> • Следующая пересдача: <strong>${ex.nextAt ? formatShortDateRU(ex.nextAt) : "через 30 дн."}</strong>`
            : ex.expired
              ? `Прошлый экзамен (<strong>${formatShortDateRU(ex.passedAt)}</strong>) просрочен — требуется сдать «Режим экзамена».`
              : `В зачёт идёт только <strong>Режим экзамена</strong> (срок действия 30 дней).`;
          permitCard.innerHTML = `
            <div class="acc-permit-title">Электронный вкладыш по ОТ (Демо)</div>
            <div>Статус допуска: <span class="${readyToWork ? "acc-permit-ok" : "acc-permit-wait"}">${
              readyToWork ? "Готов к допуску (экзамен и чек-лист выполнены)" : "Требуется завершить чек-лист дня и экзамен"
            }</span></div>
            <div>${examDateLine}</div>
            <div>Чек-лист смены: <strong>сбрасывается ежедневно</strong> (${getTodayISO()})</div>
            <div>Базовая инструкция: <strong>${status.prof.iotNumber}</strong> • Инструктаж (3 мес.): <strong>${nextBriefDate}</strong></div>
          `;
        }
      }

      if (changeProfWrap) changeProfWrap.hidden = role === "ot";
      if (goMyProfBtn) goMyProfBtn.hidden = role === "ot";
      if (deleteBtn) deleteBtn.hidden = Boolean(acc && acc.isDemo);
      if (teamMonitorBtn) {
        teamMonitorBtn.hidden = !(approved && (role === "master" || role === "ot"));
        teamMonitorBtn.textContent = role === "ot" ? "Контроль ОТиПБ" : "Мои работники";
      }

      changeProfSelect.value = status.prof.id;
      saveProfMsg.hidden = true;
    }

    function openAccountModal(preferredMode = "create") {
      const acc = getActiveAccount();
      const adminActive = isAdminSession() && !acc;
      if (adminActive) {
        dialogTitle.textContent = "Профиль администратора";
        authPane.hidden = true;
        profilePane.hidden = true;
        if (adminPane) adminPane.hidden = false;
        switchAdminTab("accounts");
      } else if (acc) {
        dialogTitle.textContent = getAccountRole(acc) === "worker" ? "Профиль работника" : `Профиль (${ROLE_LABELS[getAccountRole(acc)]})`;
        authPane.hidden = true;
        profilePane.hidden = false;
        if (adminPane) adminPane.hidden = true;
        renderProfileView(acc);
      } else {
        dialogTitle.textContent = "Личный кабинет";
        authPane.hidden = false;
        profilePane.hidden = true;
        if (adminPane) adminPane.hidden = true;
        switchAuthTab(preferredMode === "login" ? "login" : "create");
      }
      if (!dialog.open) dialog.showModal();
    }

    tabCreateBtn.addEventListener("click", () => switchAuthTab("create"));
    tabLoginBtn.addEventListener("click", () => switchAuthTab("login"));

    openAccountBtn.addEventListener("click", () => openAccountModal(loadAccounts().length ? "login" : "create"));
    heroCreateAccBtn.addEventListener("click", () => openAccountModal("create"));
    heroLoginAccBtn.addEventListener("click", () => openAccountModal("login"));
    dashManageAccBtn.addEventListener("click", () => openAccountModal("profile"));
    document.querySelectorAll(".guest-open-acc-btn").forEach((btn) => {
      btn.addEventListener("click", () => openAccountModal("create"));
    });

    dashOpenMyProfBtn.addEventListener("click", () => {
      if (isAdminSession() && !getActiveAccount()) {
        openAccountModal("admin");
        return;
      }
      const acc = getActiveAccount();
      if (!acc) return;
      if (getAccountRole(acc) === "ot") {
        openTeamMonitorModal();
        return;
      }
      const myProf = data.professions.find((p) => p.id === acc.profId);
      if (myProf) openProfession(myProf, "video", true);
    });

    dashNextStep.addEventListener("click", () => {
      const targetSec = dashNextStep.dataset.sec || "";
      if (targetSec === "__open_admin__") {
        openAccountModal("admin");
        return;
      }
      if (targetSec === "__open_profile__") {
        openAccountModal("profile");
        return;
      }
      if (targetSec === "__open_team__") {
        openTeamMonitorModal();
        return;
      }
      const acc = getActiveAccount();
      if (!acc) return;
      const myProf = data.professions.find((p) => p.id === acc.profId);
      if (myProf) openProfession(myProf, targetSec || "video", true);
    });

    document.querySelectorAll(".dash-metric[data-sec]").forEach((tile) => {
      tile.addEventListener("click", () => {
        if (isAdminSession() && !getActiveAccount()) {
          openAccountModal("admin");
          return;
        }
        const acc = getActiveAccount();
        if (!acc) return;
        const role = getAccountRole(acc);
        if (role === "master" || role === "ot") {
          openTeamMonitorModal();
          return;
        }
        const myProf = data.professions.find((p) => p.id === acc.profId);
        if (myProf) openProfession(myProf, tile.dataset.sec || "video", true);
      });
    });

    if (teamMonitorBtn) {
      teamMonitorBtn.addEventListener("click", () => {
        dialog.close();
        openTeamMonitorModal();
      });
    }

    goMyProfBtn.addEventListener("click", () => {
      const acc = getActiveAccount();
      if (!acc) return;
      const myProf = data.professions.find((p) => p.id === acc.profId);
      dialog.close();
      if (myProf) openProfession(myProf, "video", true);
    });

    [regName, regTabNum, regPass].forEach((inp) => {
      inp.addEventListener("input", () => {
        regError.hidden = true;
      });
    });
    [loginId, loginPass].forEach((inp) => {
      inp.addEventListener("input", () => {
        loginError.hidden = true;
      });
    });

    createForm.addEventListener("submit", async (e) => {
      e.preventDefault();
      const role = regRole ? regRole.value : "worker";
      const fullName = regName.value.trim();
      const tabNum = regTabNum.value.trim();
      const profId = role === "ot" ? data.professions[0].id : regProf.value;
      const pass = regPass.value;

      if (fullName.length < 2) {
        regError.textContent = "Укажите ФИО (минимум 2 символа).";
        regError.hidden = false;
        return;
      }
      if (!tabNum) {
        regError.textContent = "Укажите табельный номер - он нужен для входа и должен быть уникальным.";
        regError.hidden = false;
        return;
      }
      if (tabNum.toLowerCase() === AUTH_USER) {
        regError.textContent = "Этот идентификатор зарезервирован для администратора.";
        regError.hidden = false;
        return;
      }
      if (pass.length < 4) {
        regError.textContent = "Пароль должен содержать минимум 4 символа.";
        regError.hidden = false;
        return;
      }

      const submitBtn = createForm.querySelector('button[type="submit"]');
      if (submitBtn) {
        submitBtn.disabled = true;
        submitBtn.textContent = "Проверка и создание...";
      }

      try {
        const synced = await syncAccountsFromCloud();
        if (!synced) {
          regError.textContent = "Не удалось проверить базу данных. Проверьте интернет и попробуйте ещё раз.";
          regError.hidden = false;
          return;
        }
        const accounts = loadAccounts();
        const duplicate = accounts.find(
          (a) => a.tabNum && a.tabNum.trim().toLowerCase() === tabNum.toLowerCase()
        );
        if (duplicate) {
          regError.textContent = `Аккаунт с табельным № «${tabNum}» уже зарегистрирован! Перейдите во вкладку «Войти в аккаунт».`;
          regError.hidden = false;
          return;
        }

        const approved = role === "worker";
        const newAcc = {
          id: "acc_" + Date.now() + "_" + Math.floor(100 + Math.random() * 900),
          fullName,
          tabNum,
          profId,
          role,
          approved,
          canAccessDocs: false,
          passHash: await hashWorkerPass(pass),
          createdAt: new Date().toISOString()
        };
        const initProg = { checks: {}, checkDate: getTodayISO(), passedQuizzes: {}, examDates: {} };
        const cloudRes = await cloudInsertAccount(newAcc, initProg);
        if (!cloudRes.ok) {
          const msg = String(cloudRes.error || "");
          regError.textContent = msg.includes("duplicate") || msg.includes("unique")
            ? `Аккаунт с табельным № «${tabNum}» уже существует! Перейдите во вкладку «Войти в аккаунт».`
            : `Не удалось создать аккаунт в базе: ${msg}`;
          regError.hidden = false;
          return;
        }
        accounts.push(newAcc);
        saveAccounts(accounts);
        setAdminSession(false);
        setActiveAccountId(newAcc.id);

        createForm.reset();
        syncRegRoleFields();
        regError.hidden = true;
        refreshAllAfterAccountChange();
        if (role !== "worker") {
          openAccountModal("profile");
        } else {
          dialog.close();
        }
      } finally {
        if (submitBtn) {
          submitBtn.disabled = false;
          submitBtn.textContent = "Создать аккаунт и открыть статус";
        }
      }
    });

    loginForm.addEventListener("submit", async (e) => {
      e.preventDefault();
      const rawQuery = loginId.value.trim();
      const query = rawQuery.toLowerCase();
      const pass = loginPass.value;

      if (!query) {
        loginError.textContent = "Введите табельный номер или логин.";
        loginError.hidden = false;
        return;
      }
      if (!pass) {
        loginError.textContent = "Введите пароль или PIN-код.";
        loginError.hidden = false;
        return;
      }

      const submitBtn = loginForm.querySelector('button[type="submit"]');
      if (submitBtn) {
        submitBtn.disabled = true;
        submitBtn.textContent = "Проверка данных...";
      }

      try {
        // Прямой вход в профиль администратора (ot1ze)
        if (query === AUTH_USER) {
          const adminHash = await sha256(pass);
          if (adminHash !== ADMIN_PASS_HASH) {
            loginError.textContent = "Неверный пароль администратора.";
            loginError.hidden = false;
            return;
          }
          setActiveAccountId(null);
          setAdminSession(true);
          loginForm.reset();
          loginError.hidden = true;
          await syncAccountsFromCloud();
          refreshAllAfterAccountChange();
          openAccountModal("admin");
          return;
        }

        const synced = await syncAccountsFromCloud();
        const accounts = loadAccounts();
        if (!synced && !accounts.length) {
          loginError.textContent = "Нет связи с базой данных. Проверьте интернет и попробуйте снова.";
          loginError.hidden = false;
          return;
        }
        const found = accounts.find(
          (a) => a.tabNum && a.tabNum.trim().toLowerCase() === query
        );
        if (!found) {
          loginError.textContent = `Аккаунт с табельным № «${rawQuery}» не найден. Проверьте номер или создайте профиль во вкладке «Создать аккаунт».`;
          loginError.hidden = false;
          return;
        }
        const hash = await hashWorkerPass(pass);
        if (hash !== found.passHash) {
          loginError.textContent = `Неверный пароль для табельного № «${found.tabNum}». Проверьте раскладку или Caps Lock и попробуйте ещё раз.`;
          loginError.hidden = false;
          return;
        }
        setAdminSession(false);
        setActiveAccountId(found.id);
        loginForm.reset();
        loginError.hidden = true;
        refreshAllAfterAccountChange();
        if (getAccountRole(found) !== "worker" && !isAccountApproved(found)) {
          openAccountModal("profile");
        } else {
          dialog.close();
        }
      } finally {
        if (submitBtn) {
          submitBtn.disabled = false;
          submitBtn.textContent = "Войти в личный кабинет";
        }
      }
    });

    saveProfBtn.addEventListener("click", () => {
      const acc = getActiveAccount();
      if (!acc) return;
      if (acc.isDemo) {
        try {
          localStorage.setItem(DEMO_PROF_KEY, changeProfSelect.value);
        } catch {}
        const updatedDemo = getActiveAccount();
        if (updatedDemo) renderProfileView(updatedDemo);
        saveProfMsg.hidden = false;
        refreshAllAfterAccountChange();
        return;
      }
      const accounts = loadAccounts();
      const target = accounts.find((a) => a.id === acc.id);
      if (!target) return;
      target.profId = changeProfSelect.value;
      saveAccounts(accounts);
      cloudUpsertAccount(target, getAccountProgress(target.id));
      renderProfileView(target);
      saveProfMsg.hidden = false;
      refreshAllAfterAccountChange();
    });

    logoutBtn.addEventListener("click", () => {
      setActiveAccountId(null);
      setAdminSession(false);
      resetTeamFilters("");
      refreshAllAfterAccountChange();
      dialog.close();
    });

    deleteBtn.addEventListener("click", async () => {
      const acc = getActiveAccount();
      if (!acc) return;
      if (!(await showAppConfirm(`Удалить аккаунт «${acc.fullName}» и его статус обучения с этого устройства?`, "Удаление профиля", "Удалить"))) return;
      const remaining = loadAccounts().filter((a) => a.id !== acc.id);
      saveAccounts(remaining);
      cloudDeleteAccount(acc.id);
      try {
        const map = loadAllAccProgress();
        delete map[acc.id];
        localStorage.setItem(ACC_PROGRESS_KEY, JSON.stringify(map));
      } catch {}
      setActiveAccountId(null);
      resetTeamFilters("");
      refreshAllAfterAccountChange();
      dialog.close();
    });

    // Кнопки быстрого демо-входа (Работник / Мастер / ОТиПБ) для зала
    dialog.querySelectorAll(".acc-demo-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        const demoId = btn.dataset.demoId;
        const demoAcc = DEMO_ACCOUNTS.find((d) => d.id === demoId);
        if (!demoAcc) return;
        setAdminSession(false);
        setActiveAccountId(demoAcc.id);
        if (loginError) loginError.hidden = true;
        if (regError) regError.hidden = true;
        resetTeamFilters("");
        refreshAllAfterAccountChange();
        dialog.close();
      });
    });

    closeBtn.addEventListener("click", () => dialog.close());
    dialog.addEventListener("click", (e) => {
      if (e.target === dialog) dialog.close();
    });
  })();

  // Старт приложения + инициализация аккаунта, фильтров, дашборда и QR-ссылок (?prof=...&sec=...)
  updateAccountUI();
  renderRiskFilters();
  renderProfessions();
  syncAccountsFromCloud().then((ok) => {
    if (ok) refreshAllAfterAccountChange();
  });
  const params = new URLSearchParams(window.location.search);
  const hashParams = new URLSearchParams(window.location.hash ? window.location.hash.replace(/^#/, "") : "");
  const startProfId = params.get("prof") || hashParams.get("prof");
  const startSec = params.get("sec") || hashParams.get("sec") || "video";

  // Автономный режим PWA: индикатор офлайна, догрузка отложенных сигналов и регистрация Service Worker
  const offlineBanner = document.getElementById("offlineBanner");
  function syncOfflineBanner() {
    if (offlineBanner) offlineBanner.hidden = navigator.onLine !== false;
    if (navigator.onLine !== false && typeof flushPendingHazardsSync === "function") {
      flushPendingHazardsSync();
    }
  }
  syncOfflineBanner();
  window.addEventListener("online", syncOfflineBanner);
  window.addEventListener("offline", syncOfflineBanner);

  // Прямая ссылка на текущий раздел профессии (Deep Linking)
  const copyDeepLinkBtn = document.getElementById("copyDeepLinkBtn");
  if (copyDeepLinkBtn) {
    copyDeepLinkBtn.addEventListener("click", async () => {
      if (!currentProfession) return;
      const url = `${window.location.origin}${window.location.pathname}?prof=${currentProfession.id}&sec=${currentSection}`;
      try {
        await navigator.clipboard.writeText(url);
      } catch {
        const tmp = document.createElement("textarea");
        tmp.value = url;
        document.body.appendChild(tmp);
        tmp.select();
        document.execCommand("copy");
        document.body.removeChild(tmp);
      }
      const prevText = copyDeepLinkBtn.innerHTML;
      copyDeepLinkBtn.textContent = "✓ Скопировано";
      setTimeout(() => {
        copyDeepLinkBtn.innerHTML = prevText;
      }, 1800);
    });
  }

  // Глобальный мгновенный офлайн-поиск по всему порталу (Ctrl+K или /)
  const openGlobalSearchBtn = document.getElementById("openGlobalSearchBtn");
  const globalSearchDialog = document.getElementById("globalSearchDialog");
  const closeGlobalSearchBtn = document.getElementById("closeGlobalSearchBtn");
  const globalSearchInput = document.getElementById("globalSearchInput");
  const globalSearchResults = document.getElementById("globalSearchResults");

  // Переход из глобального поиска во вкладку «Знаки и бирки LOTO»
  function openSafetySectionTab(tab = "signs", preferredProfId = null) {
    const targetProf = preferredProfId
      ? data.professions.find((p) => p.id === preferredProfId)
      : null;
    if (targetProf && (!currentProfession || currentProfession.id !== targetProf.id)) {
      openProfession(targetProf, "safety", true);
    } else if (currentProfession) {
      switchSection("safety", true);
    } else {
      const acc = typeof getActiveAccount === "function" ? getActiveAccount() : null;
      const fallbackProf = (acc && data.professions.find((p) => p.id === acc.profId)) || data.professions[0];
      if (fallbackProf) openProfession(fallbackProf, "safety", true);
    }
    if (typeof switchSafetyTab === "function") {
      switchSafetyTab(tab === "loto" || tab === "bpszh" ? tab : "signs");
    }
  }

  function buildSearchIndex() {
    const entries = [];
    data.professions.forEach((p) => {
      entries.push({
        badge: `${p.title} · Профессия`,
        title: `${p.title} (${p.department})`,
        text: `${p.description} ${p.iotNumber}`,
        action: () => openProfession(p, "video")
      });
      (p.ppe || []).forEach((item) => {
        entries.push({
          badge: `${p.title} · СИЗ`,
          title: item,
          text: item,
          action: () => openProfession(p, "ppe")
        });
      });
      (p.ppeConsequences || []).forEach((d) => {
        entries.push({
          badge: `${p.title} · СИЗ`,
          title: d.item,
          text: d.consequence,
          action: () => openProfession(p, "ppe")
        });
      });
      (p.risks || []).forEach((r) => {
        entries.push({
          badge: `${p.title} · Ключевые риски`,
          title: "Опасность из ИОТ",
          text: r,
          action: () => openProfession(p, "risks")
        });
      });
      (p.forbidden || []).forEach((f) => {
        entries.push({
          badge: `${p.title} · Запреты`,
          title: "Категорически запрещено",
          text: f,
          action: () => openProfession(p, "risks")
        });
      });
      (p.mistakes || []).forEach((m) => {
        entries.push({
          badge: `${p.title} · Ошибки`,
          title: m.action,
          text: `Последствие: ${m.consequence}`,
          action: () => openProfession(p, "mistakes")
        });
      });
      (p.emergencies || []).forEach((ec) => {
        entries.push({
          badge: `${p.title} · Аварии и ЧС`,
          title: ec.title,
          text: `${ec.cause ? `${ec.cause} ` : ""}${(ec.steps || []).join(" ")}`,
          action: () => openProfession(p, "emergency")
        });
      });
      (p.checklist || []).forEach((item) => {
        entries.push({
          badge: `${p.title} · Чек-лист`,
          title: item,
          text: item,
          action: () => openProfession(p, "checklist")
        });
      });
      (p.docChanges || []).forEach((c) => {
        entries.push({
          badge: `${p.title} · Изменения ИОТ`,
          title: c.num,
          text: `${c.status} ${c.summary}`,
          action: () => openProfession(p, "docs")
        });
      });
      // Добавляем формулировки вопросов теста (без правильного ответа, чтобы поиск не работал как шпаргалка)
      (p.quiz || []).forEach((qItem) => {
        entries.push({
          badge: `${p.title} · Тест`,
          title: qItem.isCase ? "Ситуационный кейс" : "Вопрос теста",
          text: qItem.question,
          action: () => openProfession(p, "quiz")
        });
      });
    });

    (data.masterGuide || []).forEach((m) => {
      entries.push({
        badge: "Памятка мастеру · Пятиминутка",
        title: m.step,
        text: m.text,
        action: () => masterDialog && masterDialog.showModal()
      });
    });

    if (data.safetyStandards) {
      (data.safetyStandards.pipes || []).forEach((p) => {
        entries.push({
          badge: "Знаки и трубы цеха",
          title: p.name,
          text: `${p.meaning}. ${p.rule}`,
          action: () => openSafetySectionTab("signs")
        });
      });
      (data.safetyStandards.signals || []).forEach((s) => {
        entries.push({
          badge: "Сигналы в цеху",
          title: s.title,
          text: s.action,
          action: () => openSafetySectionTab("signs")
        });
      });
      (data.safetyStandards.lotoSteps || []).forEach((st) => {
        entries.push({
          badge: "Бирочная система",
          title: `Шаг ${st.num}: ${st.title}`,
          text: st.desc,
          action: () => openSafetySectionTab("loto")
        });
      });
      (data.safetyStandards.lotoProfExamples || []).forEach((ex) => {
        entries.push({
          badge: "Бирочная система",
          title: ex.title,
          text: ex.detail,
          action: () => openSafetySectionTab("loto", ex.profId || null)
        });
      });
      (data.safetyStandards.bpszhRules || []).forEach((b) => {
        entries.push({
          badge: `Кардинальные правила · БПСЖ (${b.tag})`,
          title: `БПСЖ ${b.num}: ${b.title}`,
          text: `${b.rule} (${b.profs})`,
          action: () => openSafetySectionTab("bpszh")
        });
      });
      (data.safetyStandards.stopRightCases || []).forEach((c) => {
        entries.push({
          badge: `Стоп-право · ${c.profTag}`,
          title: "Право на отказ от опасной работы",
          text: `${c.question} ${c.explanation}`,
          action: () => {
            if (currentProfession) switchSection("quiz", true);
            else openProfession(data.professions[0], "quiz", true);
            const stopCases = (data.safetyStandards && data.safetyStandards.stopRightCases) || [];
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
          }
        });
      });
    }

    (data.glossary || []).forEach((g) => {
      entries.push({
        badge: "Глоссарий",
        title: g.term,
        text: g.desc,
        action: () => {
          openGlossaryModal();
          glossarySearch.value = g.term;
          renderGlossary(g.term);
        }
      });
    });

    ((data.sosGuide && data.sosGuide.cards) || []).forEach((fa) => {
      entries.push({
        badge: "SOS · Первая помощь",
        title: fa.title,
        text: (fa.steps || []).join(" "),
        action: () => openSosModal()
      });
    });

    ((data.sosGuide && data.sosGuide.phones) || []).forEach((ph) => {
      entries.push({
        badge: "SOS · Экстренный телефон",
        title: ph.name,
        text: ph.number,
        action: () => openSosModal()
      });
    });

    return entries;
  }

  let cachedSearchIndex = null;

  function highlightMatch(text, q) {
    const safe = String(text || "").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    if (!q) return safe;
    const escaped = q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return safe.replace(new RegExp(`(${escaped})`, "gi"), "<mark>$1</mark>");
  }

  function renderGlobalSearchResults(rawQuery = "") {
    if (!globalSearchResults) return;
    if (!cachedSearchIndex) cachedSearchIndex = buildSearchIndex();
    const q = rawQuery.trim().toLowerCase();

    if (!q) {
      globalSearchResults.innerHTML =
        '<p class="muted" style="font-size:0.86rem;">Введите слово для поиска по всем профессиям, СИЗ, рискам, ЧС, чек-листам, изменениям ИОТ, тестам, памятке мастеру и глоссарию. Например: <em>ожог</em>, <em>газ</em>, <em>каска</em>, <em>перчатки</em>.</p>';
      return;
    }

    const matches = cachedSearchIndex
      .filter((e) => e.title.toLowerCase().includes(q) || e.text.toLowerCase().includes(q) || e.badge.toLowerCase().includes(q))
      .slice(0, 20);

    if (!matches.length) {
      globalSearchResults.innerHTML = '<p class="muted">По этому запросу ничего не найдено.</p>';
      return;
    }

    globalSearchResults.innerHTML = "";
    matches.forEach((m) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "global-search-item";
      btn.innerHTML = `
        <div class="global-search-top">
          <span class="global-search-title">${highlightMatch(m.title, rawQuery.trim())}</span>
          <span class="global-search-badge">${esc(m.badge)}</span>
        </div>
        <div class="global-search-snippet">${highlightMatch(m.text, rawQuery.trim())}</div>
      `;
      btn.addEventListener("click", () => {
        globalSearchDialog.close();
        m.action();
      });
      globalSearchResults.appendChild(btn);
    });
  }

  function openGlobalSearch() {
    if (!globalSearchDialog) return;
    globalSearchInput.value = "";
    renderGlobalSearchResults("");
    globalSearchDialog.showModal();
    setTimeout(() => globalSearchInput.focus(), 40);
  }

  if (openGlobalSearchBtn && globalSearchDialog) {
    openGlobalSearchBtn.addEventListener("click", openGlobalSearch);
    closeGlobalSearchBtn.addEventListener("click", () => globalSearchDialog.close());
    globalSearchDialog.addEventListener("click", (e) => {
      if (e.target === globalSearchDialog) globalSearchDialog.close();
    });
    globalSearchInput.addEventListener("input", (e) => renderGlobalSearchResults(e.target.value));
    document.addEventListener("keydown", (e) => {
      const tag = (e.target && e.target.tagName) || "";
      const isTyping = tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        openGlobalSearch();
      } else if (!isTyping && e.key === "/" && !document.querySelector("dialog[open]")) {
        e.preventDefault();
        openGlobalSearch();
      }
    });
  }

  if ("serviceWorker" in navigator && (window.location.protocol === "https:" || window.location.hostname === "localhost")) {
    navigator.serviceWorker.register("./sw.js").catch(() => {});
  }

  // Установка PWA «Добавить на главный экран» в меню «Ещё»
  const moreInstallPwaBtn = document.getElementById("moreInstallPwaBtn");
  let deferredInstallPrompt = null;
  const isStandalonePwa =
    window.matchMedia("(display-mode: standalone)").matches || window.navigator.standalone === true;

  if (moreInstallPwaBtn && isStandalonePwa) {
    moreInstallPwaBtn.hidden = true;
  }

  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    deferredInstallPrompt = e;
    if (moreInstallPwaBtn) moreInstallPwaBtn.hidden = false;
  });

  window.addEventListener("appinstalled", () => {
    deferredInstallPrompt = null;
    if (moreInstallPwaBtn) moreInstallPwaBtn.hidden = true;
  });

  if (moreInstallPwaBtn) {
    moreInstallPwaBtn.addEventListener("click", async () => {
      if (deferredInstallPrompt) {
        deferredInstallPrompt.prompt();
        const choice = await deferredInstallPrompt.userChoice;
        if (choice && choice.outcome === "accepted") {
          moreInstallPwaBtn.hidden = true;
        }
        deferredInstallPrompt = null;
        return;
      }
      const isIos = /iphone|ipad|ipod/i.test(navigator.userAgent);
      if (isIos) {
        showAppAlert("Чтобы добавить на главный экран iPhone/iPad: нажмите «Поделиться» (квадрат со стрелкой вверх) и выберите «На экран «Домой»».");
      } else {
        showAppAlert("Чтобы установить приложение на телефон: откройте меню браузера (⋮) и выберите «Добавить на главный экран» или «Установить приложение».");
      }
    });
  }

  // Режим «В цеху»: высокий контраст и крупный шрифт
  const WORKSHOP_MODE_KEY = "severstal_workshop_mode";

  function applyWorkshopMode(enabled) {
    document.documentElement.classList.toggle("workshop-mode", enabled);
    const wToggle = document.getElementById("settingWorkshopToggle");
    if (wToggle) wToggle.checked = enabled;
    if (typeof refreshSiteBg === "function") refreshSiteBg();
  }

  try {
    applyWorkshopMode(localStorage.getItem(WORKSHOP_MODE_KEY) === "1");
  } catch {}

  // Нижняя мобильная панель быстрого доступа внутри профессии
  mbnSectionBtns.forEach((btn) => {
    btn.addEventListener("click", () => {
      if (!currentProfession) return;
      switchSection(btn.dataset.section, true);
    });
  });
  if (mbnMenuBtn) {
    mbnMenuBtn.addEventListener("click", openDrawer);
  }

  // Модуль: Знаки цеха и бирочная система (вкладка внутри профессии)
  const openSafetyFromRisksBtn = document.getElementById("openSafetyFromRisksBtn");
  const safetyTabBtns = Array.from(document.querySelectorAll("#secPanelSafety .safety-tab-btn"));
  const safetyTabSigns = document.getElementById("safetyTabSigns");
  const safetyTabLoto = document.getElementById("safetyTabLoto");
  const safetyTabBpszh = document.getElementById("safetyTabBpszh");
  const stopRightQuizBody = document.getElementById("stopRightQuizBody");

  function renderSafetyRulesContent() {
    const st = data.safetyStandards;
    if (!st) return;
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
                  ? `<button type="button" class="sign-thumb-btn" data-sign-src="${sg.img}?v=149" data-sign-title="${esc(sg.title)}" title="Увеличить знак безопасности" aria-label="Увеличить знак: ${esc(sg.title)}">
                      <img src="${sg.img}?v=149" alt="${esc(sg.title)}" loading="lazy" width="120" height="160">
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
      `;
      // Клик по миниатюре или лупе открывает знак на весь экран в существующем окне зума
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
      const curId = currentProfession ? currentProfession.id : "";
      const sortedLoto = [...st.lotoProfExamples].sort((a, b) => (a.profId === curId ? -1 : b.profId === curId ? 1 : 0));
      safetyTabLoto.innerHTML = `
        <h4 class="safety-subhead">5 обязательных шагов бирочной системы и блокировки</h4>
        <div class="loto-steps-list">
          ${st.lotoSteps
            .map(
              (step) => `
            <div class="loto-step-item">
              <div class="loto-step-num">${step.num}</div>
              <div>
                <strong style="font-size:0.88rem;">${step.title}</strong>
                <div class="muted" style="font-size:0.82rem;">${step.desc}</div>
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
      `;
    }

    if (safetyTabBpszh && st.bpszhRules) {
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
        <div class="bpszh-stop-banner">
          <div>
            <strong>Право на отказ от опасной работы («Стоп-право»)</strong>
            <div class="muted" style="font-size:0.82rem; margin-top:2px;">
              Если нарушено хотя бы одно из правил БПСЖ — вы обязаны остановить работу и доложить руководителю.
            </div>
          </div>
          <div class="bpszh-stop-actions">
            <button type="button" id="bpszhGoStopBtn" class="btn btn-primary-sm">Пройти 4 кейса «Стоп-право» &rarr;</button>
            <button type="button" id="bpszhReportHazardBtn" class="btn btn-secondary btn-sm">Сообщить об опасности</button>
          </div>
        </div>
      `;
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
    stopRightQuizBody.innerHTML = `
      <p class="muted" style="font-size:0.84rem; margin-top:0;">
        Работник ПАО «Северсталь» имеет право и обязан отказаться от выполнения работы при непосредственной угрозе жизни и здоровью. Проверьте себя на 4 ситуациях:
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
  renderStopRightCases();
  renderSafetyRulesContent();

  function switchSafetyTab(tab) {
    safetyTabBtns.forEach((b) => {
      const active = b.dataset.stab === tab;
      b.classList.toggle("active", active);
      b.setAttribute("aria-selected", String(active));
    });
    if (safetyTabSigns) safetyTabSigns.hidden = tab !== "signs";
    if (safetyTabLoto) safetyTabLoto.hidden = tab !== "loto";
    if (safetyTabBpszh) safetyTabBpszh.hidden = tab !== "bpszh";
  }

  safetyTabBtns.forEach((b) => {
    b.addEventListener("click", () => switchSafetyTab(b.dataset.stab));
  });
  if (openSafetyFromRisksBtn) {
    openSafetyFromRisksBtn.addEventListener("click", () => {
      switchSection("safety", true);
      switchSafetyTab("loto");
    });
  }

  // Модуль: Сообщить об опасности («Охота на риски» с фото и синхронизацией)
  const hazardDialog = document.getElementById("hazardDialog");
  const closeHazardBtn = document.getElementById("closeHazardBtn");
  const openHazardFromRisksBtn = document.getElementById("openHazardFromRisksBtn");
  const hazardForm = document.getElementById("hazardForm");
  const hazardAreaSelect = document.getElementById("hazardAreaSelect");
  const hazardTypeSelect = document.getElementById("hazardTypeSelect");
  const hazardDescInput = document.getElementById("hazardDescInput");
  const hazardUrgentCheck = document.getElementById("hazardUrgentCheck");
  const hazardPhotoInput = document.getElementById("hazardPhotoInput");
  const hazardPhotoBtn = document.getElementById("hazardPhotoBtn");
  const hazardPhotoPreviewWrap = document.getElementById("hazardPhotoPreviewWrap");
  const hazardPhotoPreview = document.getElementById("hazardPhotoPreview");
  const hazardPhotoClearBtn = document.getElementById("hazardPhotoClearBtn");
  const hazardList = document.getElementById("hazardList");
  const hazardCountBadge = document.getElementById("hazardCountBadge");
  const clearHazardsBtn = document.getElementById("clearHazardsBtn");
  const heroHazardsList = document.getElementById("heroHazardsList");
  const heroHazardsSub = document.getElementById("heroHazardsSub");
  const heroHazardOpenAllBtn = document.getElementById("heroHazardOpenAllBtn");
  const heroHazardRefreshBtn = document.getElementById("heroHazardRefreshBtn");
  const heroDueRefreshBtn = document.getElementById("heroDueRefreshBtn");
  const heroDueOpenAllBtn = document.getElementById("heroDueOpenAllBtn");
  const hazardPhotoCountLbl = document.getElementById("hazardPhotoCountLbl");

  const MAX_HAZARD_PHOTOS = 10;

  function renderHazardPhotoPreviews() {
    if (hazardPhotoCountLbl) {
      hazardPhotoCountLbl.textContent = `${pendingHazardPhotos.length}/${MAX_HAZARD_PHOTOS}`;
    }
    if (hazardPhotoBtn) {
      hazardPhotoBtn.disabled = pendingHazardPhotos.length >= MAX_HAZARD_PHOTOS;
    }
    if (!hazardPhotoPreviewWrap) return;
    if (!pendingHazardPhotos.length) {
      hazardPhotoPreviewWrap.innerHTML = "";
      hazardPhotoPreviewWrap.hidden = true;
      return;
    }
    hazardPhotoPreviewWrap.hidden = false;
    hazardPhotoPreviewWrap.innerHTML = "";
    pendingHazardPhotos.forEach((src, idx) => {
      const box = document.createElement("div");
      box.className = "hazard-photo-preview-wrap";
      box.innerHTML = `
        <img class="hazard-photo-preview" src="${src}" alt="Фото ${idx + 1}">
        <button type="button" class="hazard-photo-clear" title="Убрать фото">&times;</button>
      `;
      box.querySelector(".hazard-photo-clear").addEventListener("click", () => {
        pendingHazardPhotos.splice(idx, 1);
        renderHazardPhotoPreviews();
      });
      hazardPhotoPreviewWrap.appendChild(box);
    });
  }

  function clearHazardPhoto() {
    pendingHazardPhotos = [];
    if (hazardPhotoInput) hazardPhotoInput.value = "";
    renderHazardPhotoPreviews();
  }

  function compressHazardFile(file) {
    return new Promise((resolve) => {
      const reader = new FileReader();
      reader.onload = () => {
        const img = new Image();
        img.onload = () => {
          const maxSide = 520;
          const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
          const canvas = document.createElement("canvas");
          canvas.width = Math.max(1, Math.round(img.width * scale));
          canvas.height = Math.max(1, Math.round(img.height * scale));
          const ctx = canvas.getContext("2d");
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          resolve(canvas.toDataURL("image/jpeg", 0.65));
        };
        img.onerror = () => resolve("");
        img.src = reader.result;
      };
      reader.onerror = () => resolve("");
      reader.readAsDataURL(file);
    });
  }

  if (hazardPhotoBtn && hazardPhotoInput) {
    hazardPhotoBtn.addEventListener("click", () => {
      if (pendingHazardPhotos.length < MAX_HAZARD_PHOTOS) hazardPhotoInput.click();
    });
    hazardPhotoInput.addEventListener("change", async () => {
      const files = Array.from(hazardPhotoInput.files || []);
      const freeSlots = MAX_HAZARD_PHOTOS - pendingHazardPhotos.length;
      const toProcess = files.slice(0, Math.max(0, freeSlots));
      for (const file of toProcess) {
        const dataUrl = await compressHazardFile(file);
        if (dataUrl) pendingHazardPhotos.push(dataUrl);
      }
      hazardPhotoInput.value = "";
      renderHazardPhotoPreviews();
    });
  }

  if (hazardAreaSelect) {
    hazardAreaSelect.innerHTML =
      data.professions.map((p) => `<option value="${p.department} (${p.title})">${p.department} (${p.title})</option>`).join("") +
      '<option value="Общезаводская территория / проходы">Общезаводская территория / проходы</option>';
  }

  function openHazardZoom(photoSrc, caption) {
    if (!imageZoomDialog || !zoomImage) return;
    zoomImage.src = photoSrc;
    zoomCaption.textContent = caption || "Фото нарушения";
    imageZoomDialog.showModal();
  }

  function getHazardItemPhotos(item) {
    if (Array.isArray(item.photos) && item.photos.length) return item.photos;
    if (item.photo) return [item.photo];
    return [];
  }

  function buildHazardCardEl(item, compactHero = false) {
    const photos = getHazardItemPhotos(item);
    const card = document.createElement("div");
    card.className = "hazard-card" + (item.urgent ? " urgent" : "") + (item.resolved ? " resolved" : "") + (compactHero ? " is-hero-card" : "");
    card.innerHTML = `
      <div class="hazard-card-top">
        <strong>${esc(item.area)}</strong>
        <span class="hazard-status-pill">${item.resolved ? "Устранено" : item.urgent ? "Критично • Стоп-право" : "Новый сигнал"}</span>
      </div>
      <div class="hazard-type-line">${esc(item.type)}</div>
      ${item.unionCopy ? '<div class="hazard-union-badge">Копия: уполномоченный по ОТ (профсоюз)</div>' : ""}
      <div class="hazard-desc-txt">${esc(item.desc)}</div>
      ${
        photos.length
          ? `<div class="hazard-card-thumbs">
              ${photos
                .map(
                  (src, idx) => `
                <button type="button" class="hazard-photo-thumb-btn" data-pidx="${idx}" title="Открыть фото ${idx + 1}">
                  <img src="${src}" alt="Фото ${idx + 1}" class="hazard-photo-thumb">
                </button>`
                )
                .join("")}
            </div>`
          : ""
      }
      <div class="hazard-meta-row">
        <span class="muted" style="font-size:0.74rem;">${esc(item.date)} • ${esc(item.author)}</span>
        <div class="hazard-card-btns">
          ${
            !item.resolved
              ? `<button type="button" class="btn btn-secondary btn-sm hazard-resolve-btn">Устранено</button>`
              : ""
          }
          <button type="button" class="btn btn-secondary btn-sm hazard-del-btn" title="Удалить сигнал">&times;</button>
        </div>
      </div>
    `;
    card.querySelectorAll(".hazard-photo-thumb-btn").forEach((btn) => {
      const idx = Number(btn.dataset.pidx);
      if (photos[idx]) {
        btn.addEventListener("click", () => openHazardZoom(photos[idx], `${item.area} — фото ${idx + 1}/${photos.length}`));
      }
    });
    const resBtn = card.querySelector(".hazard-resolve-btn");
    if (resBtn) {
      resBtn.addEventListener("click", () => {
        const all = loadHazardReports();
        const target = all.find((x) => x.id === item.id);
        if (target) {
          target.resolved = true;
          saveHazardReports(all);
          syncHazardsToCloud(all);
          renderHazardReports();
          renderHeroHazardsFeed();
        }
      });
    }
    const delBtn = card.querySelector(".hazard-del-btn");
    if (delBtn) {
      delBtn.addEventListener("click", () => {
        const all = loadHazardReports().filter((x) => x.id !== item.id);
        saveHazardReports(all);
        syncHazardsToCloud(all);
        renderHazardReports();
        renderHeroHazardsFeed();
      });
    }
    return card;
  }

  function buildHeroPager(total, currentIdx, onChange) {
    if (total <= 1) return null;
    const bar = document.createElement("div");
    bar.className = "hero-pager";
    bar.innerHTML = `
      <button type="button" class="hero-pager-btn" data-dir="-1" aria-label="Предыдущий">&lsaquo;</button>
      <span class="hero-pager-count mono">${currentIdx + 1} / ${total}</span>
      <button type="button" class="hero-pager-btn" data-dir="1" aria-label="Следующий">&rsaquo;</button>
    `;
    bar.querySelectorAll(".hero-pager-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        const dir = Number(btn.dataset.dir);
        const next = (currentIdx + dir + total) % total;
        onChange(next);
      });
    });
    return bar;
  }

  function renderHeroDueWorkers() {
    const listEl = document.getElementById("heroDueList");
    const subEl = document.getElementById("heroDueSub");
    if (!listEl) return;

    const acc = getActiveAccount();
    const adminActive = isAdminSession() && !acc;
    const role = adminActive ? "admin" : acc ? getAccountRole(acc) : "guest";
    const approved = adminActive ? true : acc ? isAccountApproved(acc) : false;

    if (!approved && (role === "master" || role === "ot")) {
      if (subEl) subEl.textContent = "Список откроется после подтверждения роли";
      listEl.innerHTML = `<div class="hero-hazards-empty">Ожидает одобрения администратора.</div>`;
      return;
    }

    const allWorkers = loadAccounts().filter((w) => getAccountRole(w) === "worker");
    const scoped = role === "master" && acc ? allWorkers.filter((w) => w.profId === acc.profId) : allWorkers;

    const dueItems = [];
    scoped.forEach((w) => {
      const st = computeAccountStatus(w);
      const ex = st.examInfo;
      const reasons = [];
      let priority = 3;

      if (ex.expired) {
        reasons.push("Экзамен просрочен");
        priority = 0;
      } else if (!ex.passed) {
        reasons.push("Экзамен не сдан");
        priority = 1;
      } else if (ex.daysLeft <= 7) {
        reasons.push(`Пересдача через ${ex.daysLeft} дн.`);
        priority = 2;
      }

      if (!st.trainerPassed) reasons.push("Тренажёр СИЗ");
      if (st.doneChecks < st.totalChecks) reasons.push(`Чек-лист ${st.doneChecks}/${st.totalChecks}`);

      if (reasons.length) {
        dueItems.push({ worker: w, st, reasons, priority });
      }
    });

    dueItems.sort((a, b) => a.priority - b.priority);
    if (subEl) {
      subEl.textContent = dueItems.length
        ? `Нужно обучение / проверка: ${dueItems.length} из ${scoped.length}`
        : `Все ${scoped.length} работников допущены на сегодня ✓`;
    }

    const pagerSlot = document.getElementById("heroDuePagerSlot");
    if (pagerSlot) pagerSlot.innerHTML = "";
    listEl.innerHTML = "";
    if (!dueItems.length) {
      listEl.innerHTML = `<div class="hero-hazards-empty">Все работники прошли обучение и отметили чек-лист на сегодня.</div>`;
      return;
    }

    if (heroDueIdx >= dueItems.length) heroDueIdx = 0;
    const { worker, st, reasons, priority } = dueItems[heroDueIdx];
    const profName = splitProfTitleRank(st.prof.title).name;
    const badgeCls = priority <= 1 ? "is-bad" : "is-warn";

    const row = document.createElement("div");
    row.className = "hero-due-row";
    row.innerHTML = `
      <div class="hero-due-main">
        <strong>${esc(worker.fullName)}</strong>
        <span class="hero-due-meta mono">Таб. №${esc(worker.tabNum || "—")} • ${esc(profName)}</span>
      </div>
      <span class="hero-due-pill ${badgeCls}">${esc(reasons.join(" · "))}</span>
    `;
    listEl.appendChild(row);

    const pager = buildHeroPager(dueItems.length, heroDueIdx, (next) => {
      heroDueIdx = next;
      renderHeroDueWorkers();
    });
    if (pager) {
      if (pagerSlot) pagerSlot.appendChild(pager);
      else listEl.appendChild(pager);
    }
  }

  if (heroDueOpenAllBtn) {
    heroDueOpenAllBtn.addEventListener("click", openTeamMonitorModal);
  }

  function renderHeroHazardsFeed() {
    const listEl = document.getElementById("heroHazardsList");
    const subEl = document.getElementById("heroHazardsSub");
    if (!listEl) return;
    const acc = getActiveAccount();
    const adminActive = isAdminSession() && !acc;
    const role = adminActive ? "admin" : acc ? getAccountRole(acc) : "guest";
    const approved = adminActive ? true : acc ? isAccountApproved(acc) : false;

    if (!approved && (role === "master" || role === "ot")) {
      if (subEl) subEl.textContent = "Лента сигналов откроется после подтверждения роли";
      listEl.innerHTML = `<div class="hero-hazards-empty">Ожидает одобрения администратора — после подтверждения здесь появятся сигналы с участков и фото нарушений.</div>`;
      return;
    }

    let list = loadHazardReports();
    if (role === "master" && acc) {
      const profObj = data.professions.find((p) => p.id === acc.profId);
      const dept = profObj ? profObj.department : "";
      if (subEl) subEl.textContent = `Участок: ${dept || "ваша специальность"} (и общие сигналы)`;
      list = list.filter((it) => !it.profId || it.profId === acc.profId || (dept && String(it.area || "").includes(dept)) || String(it.area || "").includes("Общезаводская"));
    } else if (subEl) {
      const openCount = list.filter((x) => !x.resolved).length;
      subEl.textContent = `Активных сигналов: ${openCount} • Всего: ${list.length}`;
    }

    const pagerSlot = document.getElementById("heroHazardPagerSlot");
    if (pagerSlot) pagerSlot.innerHTML = "";
    listEl.innerHTML = "";
    if (!list.length) {
      listEl.innerHTML = `<div class="hero-hazards-empty">Нарушений и опасных зон пока не зафиксировано. Добавить сигнал можно через SOS или кнопку «Все сигналы».</div>`;
      return;
    }
    if (heroHazardIdx >= list.length) heroHazardIdx = 0;
    listEl.appendChild(buildHazardCardEl(list[heroHazardIdx], true));
    const pager = buildHeroPager(list.length, heroHazardIdx, (next) => {
      heroHazardIdx = next;
      renderHeroHazardsFeed();
    });
    if (pager) {
      if (pagerSlot) pagerSlot.appendChild(pager);
      else listEl.appendChild(pager);
    }
  }

  function canManageHazardClear() {
    const acc = getActiveAccount();
    if (isAdminSession() && !acc) return true;
    const role = acc ? getAccountRole(acc) : "guest";
    return Boolean(acc && isAccountApproved(acc) && (role === "ot" || role === "master"));
  }

  function renderHazardReports() {
    if (!hazardList) return;
    const notice = document.getElementById("hazardOfflineNotice");
    if (notice) notice.hidden = !hasPendingHazardsSync();
    if (clearHazardsBtn) clearHazardsBtn.hidden = !canManageHazardClear();
    const list = loadHazardReports();
    if (hazardCountBadge) hazardCountBadge.textContent = String(list.length);
    if (!list.length) {
      hazardList.innerHTML = '<p class="muted" style="font-size:0.84rem;">Пока нет отправленных сигналов. Если увидели нарушение или опасную зону — зафиксируйте здесь.</p>';
      return;
    }
    hazardList.innerHTML = "";
    list.forEach((item) => {
      hazardList.appendChild(buildHazardCardEl(item, false));
    });
  }

  function openHazardModal() {
    if (!hazardDialog) return;
    if (currentProfession && hazardAreaSelect) {
      const optVal = `${currentProfession.department} (${currentProfession.title})`;
      if ([...hazardAreaSelect.options].some((o) => o.value === optVal)) {
        hazardAreaSelect.value = optVal;
      }
    }
    clearHazardPhoto();
    renderHazardReports();
    hazardDialog.showModal();
  }

  async function refreshHeroManagerFeeds(btn) {
    if (btn) {
      btn.disabled = true;
      btn.classList.add("is-spinning");
    }
    await syncAccountsFromCloud();
    renderHeroDueWorkers();
    renderHeroHazardsFeed();
    if (btn) {
      btn.disabled = false;
      btn.classList.remove("is-spinning");
    }
  }

  if (heroHazardOpenAllBtn) {
    heroHazardOpenAllBtn.addEventListener("click", openHazardModal);
  }
  if (heroHazardRefreshBtn) {
    heroHazardRefreshBtn.addEventListener("click", () => refreshHeroManagerFeeds(heroHazardRefreshBtn));
  }
  if (heroDueRefreshBtn) {
    heroDueRefreshBtn.addEventListener("click", () => refreshHeroManagerFeeds(heroDueRefreshBtn));
  }

  if (hazardForm) {
    hazardForm.addEventListener("submit", (e) => {
      e.preventDefault();
      const desc = hazardDescInput.value.trim();
      if (!desc) return;
      const acc = getActiveAccount();
      const matchedProf = data.professions.find((p) => hazardAreaSelect && hazardAreaSelect.value.includes(p.department));
      const hazardUnionCheck = document.getElementById("hazardUnionCheck");
      const list = loadHazardReports();
      list.unshift({
        id: "hz_" + Date.now(),
        area: hazardAreaSelect.value,
        profId: matchedProf ? matchedProf.id : "",
        type: hazardTypeSelect.value,
        desc,
        photos: [...pendingHazardPhotos],
        urgent: Boolean(hazardUrgentCheck && hazardUrgentCheck.checked),
        unionCopy: Boolean(hazardUnionCheck && hazardUnionCheck.checked),
        resolved: false,
        author: acc ? formatShortWorkerName(acc.fullName) : "Работник (гость)",
        date: new Date().toLocaleString("ru-RU", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })
      });
      saveHazardReports(list);
      syncHazardsToCloud(list);
      hazardDescInput.value = "";
      if (hazardUrgentCheck) hazardUrgentCheck.checked = false;
      if (hazardUnionCheck) hazardUnionCheck.checked = false;
      clearHazardPhoto();
      renderHazardReports();
      renderHeroHazardsFeed();
    });
  }
  const exportHazardsCsvBtn = document.getElementById("exportHazardsCsvBtn");
  if (exportHazardsCsvBtn) {
    exportHazardsCsvBtn.addEventListener("click", () => {
      const list = loadHazardReports();
      if (!list.length) return;
      const rows = [
        ["Дата", "Участок / Цех", "Категория риска", "Описание", "Критичность", "Уполномоченный ОТ (профсоюз)", "Статус", "Автор", "Фото (шт.)"],
        ...list.map((it) => [
          it.date || "",
          it.area || "",
          it.type || "",
          it.desc || "",
          it.urgent ? "Критично (Стоп-право)" : "Обычный",
          it.unionCopy ? "Да" : "Нет",
          it.resolved ? "Устранено" : "Открыт",
          it.author || "",
          String(getHazardItemPhotos(it).length)
        ])
      ];
      const csv = "\uFEFF" + rows.map((r) => r.map((v) => `"${String(v || "").replace(/"/g, '""')}"`).join(";")).join("\n");
      const a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8;" }));
      a.download = `hazards_severstal_${getTodayISO()}.csv`;
      a.click();
    });
  }
  if (clearHazardsBtn) {
    clearHazardsBtn.addEventListener("click", async () => {
      if (!canManageHazardClear()) return;
      if (!(await showAppConfirm("Очистить весь журнал сигналов об опасностях? Отменить действие будет нельзя.", "Очистка журнала", "Очистить всё"))) return;
      saveHazardReports([]);
      syncHazardsToCloud([]);
      renderHazardReports();
      renderHeroHazardsFeed();
    });
  }
  if (closeHazardBtn && hazardDialog) {
    closeHazardBtn.addEventListener("click", () => hazardDialog.close());
    hazardDialog.addEventListener("click", (e) => {
      if (e.target === hazardDialog) hazardDialog.close();
    });
  }
  if (openHazardFromRisksBtn) {
    openHazardFromRisksBtn.addEventListener("click", openHazardModal);
  }

  // Глобальный интерактивный Canvas-фон (главная + профессии) + окно настроек (тёмная тема и отключение фона)
  const DARK_THEME_KEY = "severstal_dark_theme";
  const BG_FX_KEY = "severstal_bg_fx";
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

  // Фон мягкий и низкоконтрастный, поэтому рисуем его в CSS-пикселях (1×), без удвоения под HiDPI:
  // на экранах 2× это вчетверо меньше пикселей и в разы дешевле растеризация сетки и частиц.
  function resizeBgCanvas() {
    if (!siteBgCanvas) return;
    bgW = window.innerWidth;
    bgH = window.innerHeight;
    siteBgCanvas.width = bgW;
    siteBgCanvas.height = bgH;
    if (!bgParticles.length) initBgParticles();
  }

  // Частицы дрейфуют медленно: 30 кадров в секунду визуально неотличимы от 60,
  // но вдвое снижают постоянную нагрузку на процессор и графику слабых ноутбуков.
  const BG_FRAME_INTERVAL = 32;
  let bgLastFrameTs = 0;

  function drawBgFrame(ts) {
    if (!siteBgCanvas || !bgFxEnabled || document.documentElement.classList.contains("workshop-mode")) {
      bgAnimId = null;
      return;
    }
    // Если вкладка скрыта или окно не в фокусе — полностью останавливаем цикл до возврата пользователя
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

    // 1. Чертёжная инженерная сетка, движущаяся вместе со страницей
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

    // 3. Плавающие частицы/искры с параллаксом скролла и отталкиванием от курсора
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

    // 4. Тонкие связующие линии между близкими частицами и курсором (сначала быстрый квадрат расстояния)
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
    // На телефонах и планшетах анимацию не видно за карточками — не тратим батарею и кадры
    const isNarrow = window.matchMedia && window.matchMedia("(max-width: 820px)").matches;
    const key = currentProfession ? currentProfession.id : "home";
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
    // Пересчитываем и ширину canvas, и допустимость анимации (поворот телефона, изменение окна)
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
  (function initAboutTech() {
    const dialog = document.getElementById("aboutTechDialog");
    const openBtn = document.getElementById("footerAboutTechBtn");
    const closeBtn = document.getElementById("closeAboutTechBtn");
    if (!dialog || !openBtn) return;
    openBtn.addEventListener("click", () => dialog.showModal());
    if (closeBtn) closeBtn.addEventListener("click", () => dialog.close());
    dialog.addEventListener("click", (e) => {
      if (e.target === dialog) dialog.close();
    });
  })();

  // Deep Link (?prof=...&sec=...) открываем после объявления всех модулей,
  // иначе openProfession -> refreshSiteBg попадает в TDZ и роняет весь старт приложения
  if (startProfId) {
    const found = data.professions.find((p) => p.id === startProfId);
    if (found) {
      try {
        history.replaceState({ screen: "home" }, "", window.location.pathname);
        history.pushState({ screen: "prof", profId: found.id, section: startSec }, "", `?prof=${found.id}`);
      } catch {}
      openProfession(found, startSec, false);
    }
  } else {
    document.documentElement.classList.remove("boot-prof");
    window.scrollTo(0, 0);
    try {
      history.replaceState({ screen: "home" }, "", window.location.pathname);
    } catch {}
  }
});
