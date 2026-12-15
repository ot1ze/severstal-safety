// Основная логика веб-приложения ПАО «Северсталь» (v16)

document.addEventListener("DOMContentLoaded", () => {
  const data = window.SAFETY_DATA;
  const { getTodayISO, formatShortDateRU, esc, plural, sha256, showAppAlert, showAppConfirm } = window.SAFETY_UTILS;
  const JOURNAL_KEY = "severstal_demo_journal_v1";
  const FEEDBACK_KEY = "severstal_demo_feedback_v1";
  const DOCS_UNLOCK_KEY = "severstal_docs_unlocked_v1";
  const DOCS_PASS_SESSION_KEY = "severstal_docs_pass_v1";
  const DOCS_BYPASS_KEY = "severstal_admin_docs_bypass_v1";
  const DOCS_EDGE_URL = "https://tciamdbjtowgszhtpmxv.supabase.co/functions/v1/bright-endpoint";
  const pdfBlobCache = new Map();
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
  // Хэш SHA-256 администратора (пароль к PDF проверяется на сервере в Cloudflare Worker)
  const ADMIN_PASS_HASH = "ec95e177f99cec044567e838340bae7a4c89371963d7c72bb9b3a48b3bf0ac04";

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
    const timeoutMs = Number(options.timeoutMs) > 0 ? Number(options.timeoutMs) : 20000;
    const controller = !options.signal && typeof AbortController !== "undefined" ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
    try {
      const res = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
        ...options,
        signal: options.signal || (controller ? controller.signal : undefined),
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
    } finally {
      if (timer) clearTimeout(timer);
    }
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
  const HAZARDS_DELETED_KEY = "severstal_hazards_deleted_v1";

  function loadDeletedHazardIds() {
    try {
      const arr = JSON.parse(localStorage.getItem(HAZARDS_DELETED_KEY));
      return Array.isArray(arr) ? arr : [];
    } catch {
      return [];
    }
  }

  function saveDeletedHazardIds(ids) {
    try {
      const unique = Array.from(new Set((ids || []).filter(Boolean))).slice(0, 60);
      if (unique.length) localStorage.setItem(HAZARDS_DELETED_KEY, JSON.stringify(unique));
      else localStorage.removeItem(HAZARDS_DELETED_KEY);
    } catch {}
  }

  function extractHazardTs(item) {
    if (!item) return 0;
    if (typeof item.createdAt === "number") return item.createdAt;
    const m = String(item.id || "").match(/^hz_(\d+)/);
    return m ? Number(m[1]) || 0 : 0;
  }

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

  function stripOldHazardPhotos(list, keepPhotosCount) {
    return list.map((item, idx) => {
      if (idx < keepPhotosCount) return item;
      const copy = { ...item };
      if (Array.isArray(copy.photos) && copy.photos.length) copy.photos = [];
      if (copy.photo) delete copy.photo;
      return copy;
    });
  }

  // Сохранение сигналов с защитой от переполнения localStorage (QuotaExceededError)
  function saveHazardReports(list) {
    const trimmed = (list || []).slice(0, 30);
    try {
      localStorage.setItem(HAZARDS_KEY, JSON.stringify(trimmed));
      return true;
    } catch {}
    // Шаг 1: оставляем фото только у последних 8 сигналов
    try {
      localStorage.setItem(HAZARDS_KEY, JSON.stringify(stripOldHazardPhotos(trimmed, 8)));
      return true;
    } catch {}
    // Шаг 2: оставляем фото только у последнего сигнала
    try {
      localStorage.setItem(HAZARDS_KEY, JSON.stringify(stripOldHazardPhotos(trimmed, 1)));
      return true;
    } catch {}
    // Шаг 3: сохраняем текст сигналов без фото и предупреждаем пользователя
    try {
      localStorage.setItem(HAZARDS_KEY, JSON.stringify(stripOldHazardPhotos(trimmed, 0)));
    } catch {}
    if (typeof showAppAlert === "function") {
      showAppAlert("Память браузера заполнена: старые фото очищены из локального кэша (сигналы сохранены в облаке).");
    }
    return false;
  }

  // Лёгкий запрос только строки сигналов из Supabase (не скачивает все аккаунты)
  async function fetchCloudHazards() {
    try {
      const rows = await sbFetch(`worker_accounts?id=eq.${SYSTEM_HAZARDS_ID}&select=progress`);
      if (!Array.isArray(rows) || !rows.length) return { reports: [], deletedIds: [] };
      const prog = rows[0] && rows[0].progress && typeof rows[0].progress === "object" ? rows[0].progress : {};
      return {
        reports: Array.isArray(prog.reports) ? prog.reports : [],
        deletedIds: Array.isArray(prog.deletedIds) ? prog.deletedIds : []
      };
    } catch {
      return null;
    }
  }

  // Безопасное слияние локального и облачного списков сигналов по id
  function mergeHazardLists(localList, cloudList, deletedSet) {
    const byId = new Map();
    const put = (item) => {
      if (!item || !item.id || deletedSet.has(item.id)) return;
      const existing = byId.get(item.id);
      if (!existing) {
        byId.set(item.id, item);
        return;
      }
      const exUpd = Number(existing.updatedAt) || extractHazardTs(existing);
      const itUpd = Number(item.updatedAt) || extractHazardTs(item);
      const newer = itUpd >= exUpd ? item : existing;
      const older = itUpd >= exUpd ? existing : item;
      byId.set(item.id, {
        ...older,
        ...newer,
        resolved: Boolean(existing.resolved || item.resolved),
        updatedAt: Math.max(exUpd, itUpd)
      });
    };
    (cloudList || []).forEach(put);
    (localList || []).forEach(put);
    return Array.from(byId.values())
      .sort((a, b) => extractHazardTs(b) - extractHazardTs(a))
      .slice(0, 30);
  }

  async function syncHazardsToCloud(list, options = {}) {
    const forceReplace = Boolean(options && options.forceReplace);
    if (options && options.deletedId) {
      saveDeletedHazardIds([options.deletedId, ...loadDeletedHazardIds()]);
    }
    if (forceReplace) {
      saveDeletedHazardIds([]);
    }

    if (navigator.onLine === false) {
      setPendingHazardsSync(true);
      return false;
    }
    try {
      let finalReports = (list || []).slice(0, 30);
      let finalDeletedIds = [];

      if (!forceReplace) {
        const cloud = await fetchCloudHazards();
        const localDeleted = loadDeletedHazardIds();
        if (cloud) {
          finalDeletedIds = Array.from(new Set([...localDeleted, ...cloud.deletedIds])).slice(0, 60);
          finalReports = mergeHazardLists(finalReports, cloud.reports, new Set(finalDeletedIds));
        } else {
          finalDeletedIds = localDeleted;
        }
      }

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
          progress: { reports: finalReports, deletedIds: finalDeletedIds }
        })
      });
      saveHazardReports(finalReports);
      saveDeletedHazardIds([]);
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
        const cloudDeleted = Array.isArray(hazRow.progress.deletedIds) ? hazRow.progress.deletedIds : [];
        const merged = mergeHazardLists([], hazRow.progress.reports, new Set(cloudDeleted));
        saveHazardReports(merged);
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
        passedSignsTrainer: Boolean(raw.passedSignsTrainer),
        passedStopRight: Boolean(raw.passedStopRight),
        reportedHazard: Boolean(raw.reportedHazard),
        topicStats: raw.topicStats && typeof raw.topicStats === "object" ? raw.topicStats : {},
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
    { id: "demo_worker", fullName: "Соколов Дмитрий Сергеевич", tabNum: "Демо-01", profId: "steelmaker", role: "worker", approved: true, canAccessDocs: false, isDemo: true },
    { id: "demo_master", fullName: "Кузнецов Андрей Николаевич", tabNum: "Демо-02", profId: "steelmaker", role: "master", approved: true, canAccessDocs: false, isDemo: true },
    { id: "demo_ot", fullName: "Морозова Елена Викторовна", tabNum: "Демо-03", profId: "steelmaker", role: "ot", approved: true, canAccessDocs: false, isDemo: true }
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
    // sha256() из utils.js автоматически использует встроенный JS-резерв на HTTP, поэтому хэш единый везде
    return "s:" + (await sha256(str));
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
  const dashRingWrap = document.getElementById("dashRingWrap");
  const dashRingArc = document.getElementById("dashRingArc");
  const dashProgressFill = document.getElementById("dashProgressFill");
  const DASH_RING_CIRCUMFERENCE = 2 * Math.PI * 34;

  // Обновление кругового SVG-кольца готовности (0–100%) и цветовых индикаторов
  function setDashRingProgress(pct, isTextMode = false) {
    const clamped = Math.max(0, Math.min(100, Number(pct) || 0));
    if (dashProgressFill) dashProgressFill.style.width = `${clamped}%`;
    if (dashRingArc) {
      const offset = DASH_RING_CIRCUMFERENCE * (1 - clamped / 100);
      dashRingArc.style.strokeDasharray = `${DASH_RING_CIRCUMFERENCE.toFixed(1)}`;
      dashRingArc.style.strokeDashoffset = `${offset.toFixed(1)}`;
      dashRingArc.classList.toggle("is-complete", clamped >= 100);
      dashRingArc.classList.toggle("is-partial", clamped > 0 && clamped < 100);
    }
    if (dashRingWrap) {
      dashRingWrap.classList.toggle("is-text-mode", Boolean(isTextMode));
      dashRingWrap.setAttribute("aria-label", `Готовность: ${clamped}%`);
    }
  }

  // Подсветка статуса каждой плитки метрик (зелёная точка — выполнено, красная — осталось)
  function syncDashMetricStates(states) {
    if (!dashMetricsGrid) return;
    dashMetricsGrid.querySelectorAll(".dash-metric").forEach((btn) => {
      const sec = btn.dataset.sec;
      const done = Boolean(states && states[sec]);
      btn.classList.toggle("is-done", done);
    });
  }
  const dashTestStatus = document.getElementById("dashTestStatus");
  const dashMetricsGrid = document.getElementById("dashMetricsGrid");
  const dashSignsMetric = document.getElementById("dashSignsMetric");
  const dashSignsStatus = document.getElementById("dashSignsStatus");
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
    signs_trainer: '<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>',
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
    signs_trainer: document.getElementById("secPanelSignsTrainer"),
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
  const emergSubtitle = document.getElementById("emergSubtitle");
  const toggleAllEmergBtn = document.getElementById("toggleAllEmergBtn");
  const sidebarEmergLabel = document.getElementById("sidebarEmergLabel");
  const headerProfChip = document.getElementById("headerProfChip");
  const profHeaderCard = document.querySelector(".prof-header-card");
  const checklistItems = document.getElementById("checklistItems");
  const checklistProgress = document.getElementById("checklistProgress");
  const sidebarCheckBadge = document.getElementById("sidebarCheckBadge");
  const sidebarTrainerBadge = document.getElementById("sidebarTrainerBadge");
  const sidebarSignsTrainerBadge = document.getElementById("sidebarSignsTrainerBadge");
  const sidebarQuizLabel = document.getElementById("sidebarQuizLabel");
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
  const pdfMobileFallback = document.getElementById("pdfMobileFallback");
  const pdfFallbackOpenBtn = document.getElementById("pdfFallbackOpenBtn");
  const pdfFallbackDownloadBtn = document.getElementById("pdfFallbackDownloadBtn");
  const closePdfViewerBtn = document.getElementById("closePdfViewerBtn");

  function getDocsEndpointUrl() {
    return DOCS_EDGE_URL;
  }

  function getStoredDocsPass() {
    try {
      return sessionStorage.getItem(DOCS_PASS_SESSION_KEY) || "";
    } catch {
      return "";
    }
  }

  function clearPdfBlobCache() {
    pdfBlobCache.forEach((url) => {
      try {
        URL.revokeObjectURL(url);
      } catch {}
    });
    pdfBlobCache.clear();
  }

  async function fetchProtectedPdfBlobUrl(file) {
    if (!file) return null;
    const fileName = String(file).split("/").pop().split("?")[0];
    if (pdfBlobCache.has(fileName)) {
      return { url: pdfBlobCache.get(fileName), fileName };
    }

    // 1. Проверяем локальный офлайн-кэш браузера
    if ("caches" in window) {
      try {
        const cache = await caches.open("severstal-ot-docs-v1");
        const absUrl = new URL(file, window.location.href).href;
        const cached = await cache.match(absUrl, { ignoreSearch: true });
        if (cached) {
          const blob = await cached.blob();
          const blobUrl = URL.createObjectURL(blob);
          pdfBlobCache.set(fileName, blobUrl);
          return { url: blobUrl, fileName };
        }
      } catch {}
    }

    // 2. Запрашиваем защищённый PDF через Supabase Edge Function по сохранённому паролю
    const pass = getStoredDocsPass();
    if (pass) {
      const ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
      const timer = ctrl ? setTimeout(() => ctrl.abort(), 20000) : null;
      let res;
      try {
        res = await fetch(getDocsEndpointUrl(), {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "file", file: fileName, password: pass }),
          signal: ctrl ? ctrl.signal : undefined
        });
      } finally {
        if (timer) clearTimeout(timer);
      }
      if (res.status === 403) {
        try {
          sessionStorage.removeItem(DOCS_UNLOCK_KEY);
          sessionStorage.removeItem(DOCS_PASS_SESSION_KEY);
        } catch {}
        clearPdfBlobCache();
        renderDocsState();
        throw new Error("Неверный пароль доступа к ИОТ.");
      }
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error((errData && errData.error) || `Ошибка загрузки PDF (${res.status}).`);
      }
      const blob = await res.blob();
      const blobUrl = URL.createObjectURL(blob);
      pdfBlobCache.set(fileName, blobUrl);
      return { url: blobUrl, fileName };
    }

    // 3. Резерв для локального стенда (localhost), если PDF лежат рядом на диске
    const isLocalHost =
      window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1";
    if (isLocalHost) {
      try {
        const localRes = await fetch(file);
        if (localRes.ok) {
          const blob = await localRes.blob();
          const blobUrl = URL.createObjectURL(blob);
          pdfBlobCache.set(fileName, blobUrl);
          return { url: blobUrl, fileName };
        }
      } catch {}
    }

    return null;
  }

  // Единое открытие PDF-инструкций (на телефоне в новой вкладке, на ПК во встроенном окне)
  async function openPdfDocument(title, file, page) {
    if (!file) return;
    let resolved = null;
    try {
      resolved = await fetchProtectedPdfBlobUrl(file);
    } catch (err) {
      showAppAlert((err && err.message) || "Не удалось загрузить PDF-инструкцию.");
      return;
    }

    if (!resolved) {
      if (currentProfession) switchSection("docs");
      if (docsPassInput) docsPassInput.focus();
      showAppAlert("Введите пароль доступа к ИОТ в разделе «Документы», чтобы открыть оригинал инструкции.");
      return;
    }

    const url = page ? `${resolved.url}#page=${page}` : resolved.url;
    const fullTitle = page ? `${title} · стр. ${page}` : title;
    const isMobilePdf =
      window.matchMedia("(max-width: 820px)").matches ||
      /android|iphone|ipad|ipod/i.test(navigator.userAgent);

    if (isMobilePdf) {
      const win = window.open(url, "_blank", "noopener");
      if (win) return;
    }

    if (!pdfViewerDialog || !pdfViewerFrame) return;
    pdfViewerTitle.textContent = fullTitle;
    if (pdfOpenTabLink) pdfOpenTabLink.href = url;
    if (pdfDownloadLink) {
      pdfDownloadLink.href = resolved.url;
      pdfDownloadLink.download = resolved.fileName;
    }
    if (pdfFallbackOpenBtn) pdfFallbackOpenBtn.href = url;
    if (pdfFallbackDownloadBtn) {
      pdfFallbackDownloadBtn.href = resolved.url;
      pdfFallbackDownloadBtn.download = resolved.fileName;
    }

    if (isMobilePdf && pdfMobileFallback) {
      pdfViewerFrame.src = "";
      pdfViewerFrame.hidden = true;
      pdfMobileFallback.hidden = false;
    } else {
      if (pdfMobileFallback) pdfMobileFallback.hidden = true;
      pdfViewerFrame.hidden = false;
      pdfViewerFrame.src = url;
    }
    pdfViewerDialog.showModal();
  }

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
    const signsTrainerPassed = Boolean(accProg.passedSignsTrainer);
    // Готовность = среднее четырёх модулей: чек-лист, тренажёр СИЗ, тренажёр знаков и LOTO, экзамен
    const pct = Math.round(
      ((doneChecks / Math.max(1, totalChecks) + (trainerPassed ? 1 : 0) + (signsTrainerPassed ? 1 : 0) + (testPassed ? 1 : 0)) / 4) * 100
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
      signsTrainerPassed,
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
    if (sidebarSignsTrainerBadge) {
      const signsPassed = Boolean(progress && progress.passedSignsTrainer);
      sidebarSignsTrainerBadge.textContent = signsPassed ? "✓ 6/6" : "0/6";
      sidebarSignsTrainerBadge.classList.toggle("side-badge-ok", signsPassed);
      sidebarSignsTrainerBadge.classList.toggle("side-badge-warn", !signsPassed);
    }
    const qTotal = (currentProfession.quiz || []).length;
    const ticketSize = Math.min(20, qTotal || 20);
    if (sidebarQuizLabel) {
      const quizLabel = "Тест и журнал";
      sidebarQuizLabel.textContent = quizLabel;
      if (currentSection === "quiz" && mobileCurrentSectionLabel) {
        mobileCurrentSectionLabel.textContent = quizLabel;
      }
    }
    if (sidebarQuizBadge) {
      sidebarQuizBadge.textContent = quizPassed ? "✓ Сдан" : examInfo.expired ? "Просрочен" : `0/${ticketSize}`;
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
      aboutTopOpenBtn.innerHTML = aboutExpandedByUser ? "Свернуть описание &#9652;" : "О портале &#9662;";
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

  // Интерактивные гиды (главная и профессия) вынесены в js/modules/onboarding.js
  var {
    renderOnboardingState,
    renderProfOnboardingState,
    clearOnboardingHighlight,
    syncStickyOnboardingOffset
  } = window.OTModules.initOnboarding({
    getActiveAccount,
    getProgress: () => progress,
    saveProgress
  });

  function refreshAllAfterAccountChange() {
    updateAccountUI();
    if (typeof refreshAiAdminUI === "function") refreshAiAdminUI();
    renderProfessions(profSearchInput.value);
    if (currentProfession) {
      renderChecklist();
      renderQuiz(currentProfession.quiz);
      renderDocsState();
    }
  }

  // Живой дашборд статуса обучения: скрыт для гостя, персонализирован под роль и специальность после входа
  function setDashboardMetricLabels(l1, l2, l3, openBtnLong, openBtnShort, ariaLabels = null) {
    const tiles = heroDashboard ? heroDashboard.querySelectorAll(".dash-metric:not(.dash-metric-signs)") : [];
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
      if (dashSignsMetric) dashSignsMetric.hidden = true;
      if (dashMetricsGrid) dashMetricsGrid.classList.remove("has-4-metrics");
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
      setDashRingProgress(100, true);
      syncDashMetricStates(null);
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

      if (dashSignsMetric) dashSignsMetric.hidden = true;
      if (dashMetricsGrid) dashMetricsGrid.classList.remove("has-4-metrics");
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
      const managerPct = approved && scopedWorkers.length ? Math.round((readyCount / scopedWorkers.length) * 100) : 0;
      setDashRingProgress(managerPct, true);
      syncDashMetricStates(null);
      dashTrainerStatus.textContent = approved ? `${scopedWorkers.length} чел.` : "Закрыто";
      dashTestStatus.textContent = approved ? `${readyCount} доп.` : "Закрыто";
      dashChecksCount.textContent = approved ? `${scopedWorkers.length - readyCount} не доп.` : "—";

      if (!approved) {
        if (dashSignsMetric) dashSignsMetric.hidden = false;
    if (dashMetricsGrid) dashMetricsGrid.classList.add("has-4-metrics");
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

    if (dashSignsMetric) dashSignsMetric.hidden = false;
    if (dashMetricsGrid) dashMetricsGrid.classList.add("has-4-metrics");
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
    setDashRingProgress(status.pct, false);
    syncDashMetricStates({
      trainer: status.trainerPassed,
      signs_trainer: status.signsTrainerPassed,
      quiz: status.testPassed,
      checklist: status.totalChecks > 0 && status.doneChecks >= status.totalChecks
    });
    dashTrainerStatus.textContent = status.trainerPassed ? "Пройден" : "Не пройден";
    if (dashSignsStatus) dashSignsStatus.textContent = status.signsTrainerPassed ? "Пройден" : "Не пройден";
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
    } else if (!status.signsTrainerPassed) {
      dashNextStepLong.textContent = "Следующий шаг: пройдите тренажёр знаков и LOTO \u2192";
      dashNextStepShort.textContent = "Знаки и LOTO \u2192";
      dashNextStepIco.innerHTML = DASH_STEP_ICONS.signs_trainer;
      dashNextStep.dataset.sec = "signs_trainer";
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
      dashNextStepLong.textContent = "Готовность к смене (учебный протокол) \u2713";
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

    orderedList.forEach((prof, cardIdx) => {
      const isMine = hasPriorityProf && acc.profId === prof.id;
      const isPassed = Boolean(hasPriorityProf && progress.passedQuizzes[prof.id]);
      const extraVideos = prof.briefingVideos ? Object.keys(prof.briefingVideos).length : 0;
      const totalVideos = 1 + extraVideos;
      const videoBadge = `<span class="prof-video-badge${extraVideos > 0 ? " is-featured" : ""}" title="Доступно видеоинструктажей">&#9654; ${totalVideos} видео</span>`;
      const statusBadges = `${videoBadge}${hasPriorityProf && isPassed ? '<span class="prof-card-done">&#10003; Сдано</span>' : ""}`;
      const visual = getProfVisual(prof.id);

      const { name: cleanTitle, rank: profRank } = splitProfTitleRank(prof.title);
      const card = document.createElement("div");
      card.className = `prof-card prof-card-${prof.id} prof-card-anim${isMine ? " prof-card-mine" : ""}`;
      card.style.setProperty("--card-idx", String(cardIdx));
      card.innerHTML = `
        <div class="prof-card-cover has-3d-cover prof-theme-${prof.id}" aria-hidden="true">
          <img class="prof-cover-img" src="media/professions_covers/${prof.id}.webp?v=264" alt="" loading="lazy" width="840" height="472">
          <div class="prof-cover-top-row">
            <span class="prof-cover-tag">${visual.tag}</span>
            ${isMine ? '<span class="prof-mine-pill">Моя профессия</span>' : ""}
          </div>
        </div>
        <div class="prof-card-head-row">
          <div class="prof-card-head-text">
            <span class="prof-card-title">${cleanTitle}</span>
            <span class="prof-card-sub">${visual.sub}</span>
          </div>
          <button type="button" class="prof-card-help" aria-expanded="false" aria-label="Показать разряд, цех, ИОТ и описание" title="Разряд, цех, ИОТ и описание">?</button>
        </div>
        <div class="prof-card-details">
          <div class="prof-card-details-inner">
            <div class="prof-card-details-box">
              <div class="prof-card-details-badges">
                ${profRank ? `<span class="prof-rank-badge">${profRank}</span>` : ""}
                <span class="prof-card-dept">${prof.department}</span>
                <span class="prof-card-iot mono">${prof.iotNumber}</span>
              </div>
              <span class="prof-card-desc">${prof.description}</span>
            </div>
          </div>
        </div>
        <div class="prof-card-footer-row">
          <button type="button" class="prof-card-cta"><span>Открыть инструктаж</span> <span class="cta-arrow" aria-hidden="true">&rarr;</span></button>
          <div class="prof-card-badges">${statusBadges}</div>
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

    // Инициализация фирменного видеоплеера V3 поверх любого нативного <video> (основного и обзорного в модалке)
    let syncV3PlayerTitle = null;
    function attachV3VideoPlayer(wrapEl, videoEl, defaultTitle = "Видеоинструктаж") {
      if (!wrapEl || !videoEl || wrapEl.dataset.v3PlayerInit === "1") return null;
      wrapEl.dataset.v3PlayerInit = "1";
      wrapEl.classList.add("v3-player");
      videoEl.controls = false;

      const formatSec = (sec) => {
        if (!Number.isFinite(sec) || sec < 0) return "00:00";
        const s = Math.floor(sec);
        const m = Math.floor(s / 60);
        const r = s % 60;
        return `${String(m).padStart(2, "0")}:${String(r).padStart(2, "0")}`;
      };

      const overlay = document.createElement("div");
      overlay.className = "v3p-ui";
      overlay.innerHTML = `
        <div class="v3p-top-bar">
          <span class="v3p-badge-title">${esc(defaultTitle)}</span>
          <span class="v3p-badge-dur mono">--:--</span>
        </div>
        <button type="button" class="v3p-big-play" aria-label="Воспроизвести видео">
          <svg width="32" height="32" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><polygon points="6 4 20 12 6 20 6 4"/></svg>
        </button>
        <div class="v3p-loader" hidden aria-live="polite">
          <span class="v3p-spinner" aria-hidden="true"></span>
          <span class="v3p-loader-txt">Загрузка видео...</span>
        </div>
        <div class="v3p-error" hidden role="alert">
          <div class="v3p-error-txt">Не удалось загрузить видео. Если включён VPN, попробуйте отключить его и нажать «Повторить».</div>
          <button type="button" class="v3p-retry-btn">Повторить</button>
        </div>
        <div class="v3p-controls">
          <input type="range" class="v3p-scrub" min="0" max="1000" value="0" aria-label="Позиция воспроизведения">
          <div class="v3p-bar-row">
            <div class="v3p-left">
              <button type="button" class="v3p-btn v3p-play" aria-label="Воспроизведение / Пауза" title="Воспроизведение / Пауза (Пробел)"></button>
              <button type="button" class="v3p-btn v3p-btn-txt v3p-back10 mono" aria-label="Назад на 10 секунд" title="Назад 10 сек">-10</button>
              <button type="button" class="v3p-btn v3p-btn-txt v3p-fwd10 mono" aria-label="Вперёд на 10 секунд" title="Вперёд 10 сек">+10</button>
              <span class="v3p-time mono">00:00 / 00:00</span>
            </div>
            <div class="v3p-right">
              <button type="button" class="v3p-btn v3p-btn-txt v3p-speed mono" aria-label="Скорость воспроизведения" title="Скорость видео">1×</button>
              <div class="v3p-vol-wrap">
                <button type="button" class="v3p-btn v3p-mute" aria-label="Звук" title="Включить / выключить звук (M)"></button>
                <input type="range" class="v3p-vol-range" min="0" max="100" step="1" value="25" aria-label="Громкость звука" title="Громкость: 25%">
                <span class="v3p-vol-pct mono" aria-hidden="true">25%</span>
              </div>
              <button type="button" class="v3p-btn v3p-fs" aria-label="Полный экран" title="На весь экран (F)">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 3 21 3 21 9"/><polyline points="9 21 3 21 3 15"/><line x1="21" y1="3" x2="14" y2="10"/><line x1="3" y1="21" x2="10" y2="14"/></svg>
              </button>
            </div>
          </div>
        </div>
      `;
      wrapEl.appendChild(overlay);

      const ICO_PLAY = '<svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><polygon points="6 4 20 12 6 20 6 4"/></svg>';
      const ICO_PAUSE = '<svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="4" width="4" height="16" rx="1"/><rect x="14" y="4" width="4" height="16" rx="1"/></svg>';
      const ICO_VOL = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/><path d="M19.07 4.93a10 10 0 0 1 0 14.14"/></svg>';
      const ICO_MUTE = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><line x1="23" y1="9" x2="17" y2="15"/><line x1="17" y1="9" x2="23" y2="15"/></svg>';

      const titleBadge = overlay.querySelector(".v3p-badge-title");
      const durBadge = overlay.querySelector(".v3p-badge-dur");
      const bigPlay = overlay.querySelector(".v3p-big-play");
      const loaderEl = overlay.querySelector(".v3p-loader");
      const errorEl = overlay.querySelector(".v3p-error");
      const retryBtn = overlay.querySelector(".v3p-retry-btn");
      const playBtn = overlay.querySelector(".v3p-play");
      const back10Btn = overlay.querySelector(".v3p-back10");
      const fwd10Btn = overlay.querySelector(".v3p-fwd10");
      const scrub = overlay.querySelector(".v3p-scrub");
      const timeEl = overlay.querySelector(".v3p-time");
      const speedBtn = overlay.querySelector(".v3p-speed");
      const muteBtn = overlay.querySelector(".v3p-mute");
      const volRange = overlay.querySelector(".v3p-vol-range");
      const volPct = overlay.querySelector(".v3p-vol-pct");
      const fsBtn = overlay.querySelector(".v3p-fs");

      const VOL_STORAGE_KEY = "severstal_video_volume";
      const DEFAULT_VOL = 0.25;
      const getSavedVol = () => {
        try {
          const raw = localStorage.getItem(VOL_STORAGE_KEY);
          if (raw !== null) {
            const num = Number(raw);
            if (Number.isFinite(num) && num >= 0 && num <= 1) return num;
          }
        } catch {}
        return DEFAULT_VOL;
      };
      let lastNonZeroVol = getSavedVol() > 0 ? getSavedVol() : DEFAULT_VOL;
      try {
        videoEl.volume = getSavedVol();
      } catch {}

      const speeds = [1, 1.25, 1.5];
      let speedIdx = 0;
      let hideTimer = null;
      let isScrubbing = false;

      const syncScrubVars = (val) => {
        scrub.style.setProperty("--attr-min", "0");
        scrub.style.setProperty("--attr-max", "1000");
        scrub.style.setProperty("--control-value", String(val));
        scrub.style.setProperty("--slider-progress", `${(val / 10).toFixed(2)}%`);
      };

      const revealControls = () => {
        wrapEl.classList.remove("is-idle");
        if (hideTimer) clearTimeout(hideTimer);
        if (!videoEl.paused) {
          hideTimer = setTimeout(() => {
            if (!videoEl.paused) wrapEl.classList.add("is-idle");
          }, 2600);
        }
      };

      const syncUI = () => {
        const playing = !videoEl.paused && !videoEl.ended;
        wrapEl.classList.toggle("is-playing", playing);
        if (playing || (videoEl.currentTime || 0) > 0) {
          wrapEl.classList.add("is-started");
        }
        playBtn.innerHTML = playing ? ICO_PAUSE : ICO_PLAY;
        const effectiveVol = videoEl.muted ? 0 : Math.round((videoEl.volume ?? DEFAULT_VOL) * 100);
        muteBtn.innerHTML = videoEl.muted || videoEl.volume === 0 ? ICO_MUTE : ICO_VOL;
        if (volRange) {
          volRange.value = String(effectiveVol);
          volRange.style.setProperty("--slider-progress", `${effectiveVol}%`);
          volRange.title = `Громкость: ${effectiveVol}%`;
          volRange.setAttribute("aria-valuetext", `${effectiveVol}%`);
        }
        if (volPct) volPct.textContent = `${effectiveVol}%`;
        const dur = videoEl.duration || 0;
        const cur = videoEl.currentTime || 0;
        if (!isScrubbing) {
          const val = dur > 0 ? Math.round((cur / dur) * 1000) : 0;
          scrub.value = String(val);
          syncScrubVars(val);
        }
        scrub.setAttribute("aria-valuetext", `${formatSec(cur)} из ${formatSec(dur)}`);
        timeEl.textContent = `${formatSec(cur)} / ${formatSec(dur)}`;
        if (dur > 0 && durBadge) durBadge.textContent = formatSec(dur);
        if (!playing) wrapEl.classList.remove("is-idle");
      };

      const seekToSec = (targetSec) => {
        const dur = videoEl.duration;
        if (!Number.isFinite(dur) || dur <= 0) return;
        const clamped = Math.max(0, Math.min(dur - 0.1, targetSec));
        try {
          videoEl.currentTime = clamped;
        } catch {}
        syncUI();
        revealControls();
      };

      const setLoading = (on) => {
        if (loaderEl) loaderEl.hidden = !on;
        wrapEl.classList.toggle("is-loading", Boolean(on));
      };

      const setError = (on) => {
        if (errorEl) errorEl.hidden = !on;
        if (on) setLoading(false);
      };

      const togglePlay = () => {
        setError(false);
        if (videoEl.paused || videoEl.ended) {
          if (videoEl.readyState < 3) setLoading(true);
          videoEl.play().catch(() => {
            setLoading(false);
          });
        } else {
          videoEl.pause();
          setLoading(false);
        }
        revealControls();
      };

      if (retryBtn) {
        retryBtn.addEventListener("click", (e) => {
          e.stopPropagation();
          setError(false);
          setLoading(true);
          try {
            videoEl.load();
            videoEl.play().catch(() => setLoading(false));
          } catch {
            setLoading(false);
          }
        });
      }

      const toggleFullscreen = () => {
        if (document.fullscreenElement === wrapEl) {
          document.exitFullscreen().catch(() => {});
        } else if (wrapEl.requestFullscreen) {
          wrapEl.requestFullscreen().catch(() => {
            if (typeof videoEl.webkitEnterFullscreen === "function") videoEl.webkitEnterFullscreen();
          });
        } else if (typeof videoEl.webkitEnterFullscreen === "function") {
          videoEl.webkitEnterFullscreen();
        }
      };

      bigPlay.addEventListener("click", togglePlay);
      playBtn.addEventListener("click", togglePlay);
      videoEl.addEventListener("click", togglePlay);
      videoEl.addEventListener("dblclick", toggleFullscreen);

      back10Btn.addEventListener("click", () => {
        seekToSec((videoEl.currentTime || 0) - 10);
      });
      fwd10Btn.addEventListener("click", () => {
        seekToSec((videoEl.currentTime || 0) + 10);
      });

      scrub.addEventListener("pointerdown", () => {
        isScrubbing = true;
      });
      scrub.addEventListener("pointerup", () => {
        isScrubbing = false;
      });
      scrub.addEventListener("input", () => {
        const val = Number(scrub.value) || 0;
        syncScrubVars(val);
        if (Number.isFinite(videoEl.duration) && videoEl.duration > 0) {
          const target = (val / 1000) * videoEl.duration;
          timeEl.textContent = `${formatSec(target)} / ${formatSec(videoEl.duration)}`;
          seekToSec(target);
        }
      });
      scrub.addEventListener("change", () => {
        isScrubbing = false;
        const val = Number(scrub.value) || 0;
        if (Number.isFinite(videoEl.duration) && videoEl.duration > 0) {
          seekToSec((val / 1000) * videoEl.duration);
        }
      });

      speedBtn.addEventListener("click", () => {
        speedIdx = (speedIdx + 1) % speeds.length;
        const rate = speeds[speedIdx];
        videoEl.playbackRate = rate;
        speedBtn.textContent = `${rate}×`;
        revealControls();
      });

      const toggleMute = () => {
        if (videoEl.muted || videoEl.volume === 0) {
          videoEl.muted = false;
          if (videoEl.volume === 0) videoEl.volume = lastNonZeroVol || DEFAULT_VOL;
        } else {
          if (videoEl.volume > 0) lastNonZeroVol = videoEl.volume;
          videoEl.muted = true;
        }
        syncUI();
        revealControls();
      };

      muteBtn.addEventListener("click", toggleMute);

      if (volRange) {
        volRange.addEventListener("input", () => {
          const pct = Math.max(0, Math.min(100, Number(volRange.value) || 0));
          const vol = pct / 100;
          videoEl.volume = vol;
          videoEl.muted = pct === 0;
          if (vol > 0) lastNonZeroVol = vol;
          try {
            localStorage.setItem(VOL_STORAGE_KEY, String(vol));
          } catch {}
          syncUI();
          revealControls();
        });
      }

      fsBtn.addEventListener("click", toggleFullscreen);

      ["play", "pause", "ended", "timeupdate", "loadedmetadata", "volumechange"].forEach((ev) => {
        videoEl.addEventListener(ev, syncUI);
      });
      videoEl.addEventListener("waiting", () => {
        if (!videoEl.paused) setLoading(true);
      });
      videoEl.addEventListener("playing", () => {
        setError(false);
        setLoading(false);
      });
      videoEl.addEventListener("canplay", () => setLoading(false));
      videoEl.addEventListener("pause", () => setLoading(false));
      videoEl.addEventListener("ended", () => setLoading(false));
      videoEl.addEventListener("error", () => {
        if (videoEl.getAttribute("src") || videoEl.currentSrc) setError(true);
      });
      videoEl.addEventListener("loadedmetadata", () => {
        // Если пользователь не менял громкость на текущем ролике, подхватываем актуальное сохранённое значение (по умолчанию 25%)
        const saved = getSavedVol();
        if (Math.abs(videoEl.volume - saved) > 0.01 && !videoEl.muted) {
          try { videoEl.volume = saved; } catch {}
        }
        syncUI();
      });
      wrapEl.addEventListener("mousemove", revealControls);
      wrapEl.addEventListener("touchstart", revealControls, { passive: true });
      wrapEl.setAttribute("tabindex", "0");
      wrapEl.addEventListener("keydown", (e) => {
        if (e.target && e.target.tagName === "INPUT") return;
        if (e.code === "Space" || e.key === "k" || e.key === "K") {
          e.preventDefault();
          togglePlay();
        } else if (e.code === "ArrowLeft") {
          e.preventDefault();
          seekToSec((videoEl.currentTime || 0) - 5);
        } else if (e.code === "ArrowRight") {
          e.preventDefault();
          seekToSec((videoEl.currentTime || 0) + 5);
        } else if (e.key === "m" || e.key === "M") {
          toggleMute();
        } else if (e.code === "ArrowUp") {
          e.preventDefault();
          const nextVol = Math.min(1, (videoEl.muted ? 0 : videoEl.volume) + 0.1);
          videoEl.muted = false;
          videoEl.volume = nextVol;
          lastNonZeroVol = nextVol;
          try { localStorage.setItem(VOL_STORAGE_KEY, String(nextVol)); } catch {}
          syncUI();
          revealControls();
        } else if (e.code === "ArrowDown") {
          e.preventDefault();
          const nextVol = Math.max(0, (videoEl.muted ? 0 : videoEl.volume) - 0.1);
          videoEl.volume = nextVol;
          videoEl.muted = nextVol === 0;
          if (nextVol > 0) lastNonZeroVol = nextVol;
          try { localStorage.setItem(VOL_STORAGE_KEY, String(nextVol)); } catch {}
          syncUI();
          revealControls();
        } else if (e.key === "f" || e.key === "F") {
          toggleFullscreen();
        }
      });

      syncUI();
      return {
        setTitle(title) {
          wrapEl.classList.remove("is-started");
          if (titleBadge) titleBadge.textContent = title || defaultTitle;
          if (durBadge) durBadge.textContent = "--:--";
          syncUI();
        }
      };
    }

    const mainV3Player = attachV3VideoPlayer(videoPlayerWrap, briefingVideo, "Видеоинструктаж");
    if (mainV3Player) syncV3PlayerTitle = mainV3Player.setTitle;
    attachV3VideoPlayer(
      document.getElementById("quickVideoWrap"),
      document.getElementById("quickVideoPlayer"),
      "Обзорный ролик о портале"
    );

    // 2. Открытие профессии (с поддержкой кнопки «Назад» через History API)
  function openProfession(prof, section = "video", pushHistory = true) {
    currentProfession = prof;
    currentBriefing = data.briefingTypes[0];

    // При переходе в другую специальность всегда сбрасываем плеер на 00:00 и ставим на паузу
    if (briefingVideo) {
      briefingVideo.pause();
      try {
        briefingVideo.currentTime = 0;
      } catch {}
    }

    const { name: cleanTitle, rank: profRank } = splitProfTitleRank(prof.title);
    profBadge.textContent = prof.department;
    if (profHeaderDeptBadge) profHeaderDeptBadge.textContent = prof.department;
    profIotBadge.textContent = `На базе ${prof.iotNumber}`;
    if (typeof refreshSiteBg === "function") refreshSiteBg();
    profHeaderEmblem.className = `prof-header-emblem prof-theme-${prof.id}`;
    profHeaderEmblem.innerHTML = getProfVisual(prof.id).svg;
    // Компактная шапка профессии со значком (большую 3D-картинку не выводим, чтобы не занимать пол-экрана)
    profHeaderSceneImg.src = `media/professions_covers/${prof.id}.webp`;
    profHeaderSceneImg.alt = `${cleanTitle} - схема рабочего места`;
    if (profHeaderSceneBtn) profHeaderSceneBtn.hidden = true;
    profTitle.textContent = cleanTitle;
    if (headerProfChip) {
      headerProfChip.textContent = cleanTitle;
      headerProfChip.hidden = true;
    }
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

    // Фоновая предзагрузка PDF-индекса профессии для офлайн-работы ИИ-помощника
    if (prof && prof.id && navigator.onLine !== false && typeof preloadAiPdfIndex === "function") {
      const runPreload = () => {
        if (typeof preloadAiPdfIndex === "function") preloadAiPdfIndex(prof.id);
      };
      if (typeof window.requestIdleCallback === "function") {
        window.requestIdleCallback(runPreload, { timeout: 2500 });
      } else {
        setTimeout(runPreload, 1500);
      }
    }
  }

  // Возврат на главную (визуально)
  function showHomeScreen(pushHistory = false) {
    if (window.OTFocusMode) window.OTFocusMode.exit();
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
    if (headerProfChip) {
      headerProfChip.hidden = true;
      headerProfChip.textContent = "";
    }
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
      const headerH = headerEl ? headerEl.getBoundingClientRect().height : 58;
      let extraStickyH = 0;
      if (window.innerWidth <= 820) {
        // На телефоне учитываем липкую плашку «Раздел: ...», чтобы край раздела был ровно под ней
        const drawerBar = document.querySelector(".mobile-drawer-bar");
        if (drawerBar) extraStickyH = drawerBar.getBoundingClientRect().height;
      } else {
        const profCardEl = document.querySelector(".prof-header-card");
        if (profCardEl) {
          const st = window.getComputedStyle(profCardEl);
          if (st.position === "sticky") extraStickyH = profCardEl.getBoundingClientRect().height;
        }
      }
      const gap = window.innerWidth <= 820 ? 6 : 16;
      const y = stage.getBoundingClientRect().top + window.scrollY - headerH - extraStickyH - gap;
      window.scrollTo({ top: Math.max(0, y), behavior: "smooth" });
    });
  }

  // Полноэкранный режим фокусировки (Focus Mode) для тренажёров и теста на телефоне
  const focusPanels = ["secPanelTrainer", "secPanelSignsTrainer", "secPanelQuiz"];
  window.OTFocusMode = {
    isMobile: () => window.innerWidth <= 820,
    enter(panelEl) {
      if (!panelEl || window.innerWidth > 820) return;
      focusPanels.forEach((id) => {
        const el = document.getElementById(id);
        if (el && el !== panelEl) el.classList.remove("is-mobile-focus");
      });
      panelEl.classList.add("is-mobile-focus");
      document.documentElement.classList.add("mobile-focus-active");
      panelEl.scrollTop = 0;
    },
    exit() {
      focusPanels.forEach((id) => {
        const el = document.getElementById(id);
        if (el) el.classList.remove("is-mobile-focus");
      });
      document.documentElement.classList.remove("mobile-focus-active");
    }
  };

  document.querySelectorAll(".mobile-focus-exit-btn").forEach((btn) => {
    btn.addEventListener("click", () => window.OTFocusMode.exit());
  });
  document.querySelectorAll(".mobile-focus-enter-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      const panel = btn.closest(".stage-panel");
      if (panel) window.OTFocusMode.enter(panel);
    });
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && document.documentElement.classList.contains("mobile-focus-active")) {
      window.OTFocusMode.exit();
    }
  });

  function switchSection(target, pushHistory = true) {
    if (window.OTFocusMode) window.OTFocusMode.exit();
    // Поддержка коротких псевдонимов в URL (?sec=loto -> safety) и защита от пустого экрана при опечатке
    const rawTarget = target;
    const sectionAliases = { loto: "safety", signs: "safety", bpszh: "risks" };
    if (sectionAliases[target]) target = sectionAliases[target];
    if (!sectionPanels[target]) target = "video";

    currentSection = target;
    if (target !== "video") {
      briefingVideo.pause();
    }
    if (target === "signs_trainer" && signsTrainerApi && typeof signsTrainerApi.renderSignsTrainer === "function") {
      signsTrainerApi.renderSignsTrainer();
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
      sectionPanels[key].classList.remove("sev-panel-anim");
      if (active) {
        void sectionPanels[key].offsetWidth;
        sectionPanels[key].classList.add("sev-panel-anim");
      }
    });
    if ((target === "safety" || target === "risks") && typeof renderSafetyRulesContent === "function") {
      renderSafetyRulesContent();
    }
    if (target === "glossary" && typeof renderGlossaryTab === "function") {
      renderGlossaryTab();
    }
    mbnSectionBtns.forEach((b) => {
      b.classList.toggle("active", b.dataset.section === target);
    });
    closeDrawer();

    // На телефоне тренажёры сразу открываются в полноэкранном адаптивном режиме
    if ((target === "trainer" || target === "signs_trainer") && window.OTFocusMode && window.OTFocusMode.isMobile()) {
      window.OTFocusMode.enter(sectionPanels[target]);
    } else if (pushHistory) {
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

  // Фоллбек индикатора прогресса прокрутки для браузеров без нативной поддержки CSS scroll()
  (function initScrollProgressFallback() {
    const bar = document.getElementById("scrollProgressBar");
    if (!bar) return;
    const reduced = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduced || (window.CSS && CSS.supports("animation-timeline", "scroll()"))) return;
    let rafId = 0;
    const updateBar = () => {
      rafId = 0;
      const scrollable = document.documentElement.scrollHeight - window.innerHeight;
      const ratio = scrollable > 0 ? Math.min(1, Math.max(0, window.scrollY / scrollable)) : 0;
      bar.style.transform = `scaleX(${ratio})`;
    };
    window.addEventListener(
      "scroll",
      () => {
        if (!rafId) rafId = requestAnimationFrame(updateBar);
      },
      { passive: true }
    );
    updateBar();
  })();

  // Вспомогательная функция: возвращает путь к видео для выбранного вида инструктажа и профессии
  function getBriefingVideo(prof, briefingId) {
    if (prof && prof.briefingVideos && prof.briefingVideos[briefingId]) {
      return `${prof.briefingVideos[briefingId]}?v=264`;
    }
    if (briefingId === "vvodny") {
      return "media/videos/vvodny.mp4?v=264";
    }
    return null;
  }

  // 4. 5 кнопок видов инструктажей (с явной маркировкой: есть видео / только текст)
  function renderBriefingButtons() {
    briefingButtons.innerHTML = "";
    data.briefingTypes.forEach((bType) => {
      const hasVideo = Boolean(getBriefingVideo(currentProfession, bType.id));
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

  // Полоска смертельных рисков профессии и плашка КББ во вкладке «Риски и запреты ИОТ» (v155)
  function renderProfFatalAndKbb() {
    const fatalBox = document.getElementById("profFatalRisksBox");
    const kbbBox = document.getElementById("profKbbBox");
    if (!currentProfession) return;

    if (fatalBox) {
      const allFatal = (data.safetyStandards && data.safetyStandards.fatalRisksTop10) || [];
      const profIds = Array.isArray(currentProfession.fatalRiskIds) ? currentProfession.fatalRiskIds : null;
      const profFatal = allFatal.filter((r) =>
        profIds ? profIds.includes(r.id) : Array.isArray(r.profs) && r.profs.includes(currentProfession.id)
      );

      if (profFatal.length) {
        fatalBox.hidden = false;
        fatalBox.innerHTML = `
          <div class="fatal-risks-strip-head">
            <span class="fatal-risks-strip-title">Смертельные риски этой профессии (из ИОТ):</span>
            <button type="button" id="openAllFatalRisksBtn" class="btn btn-secondary btn-sm fatal-risks-all-btn">Все 10 рисков ЧерМК &rarr;</button>
          </div>
          <div class="fatal-risk-chips">
            ${profFatal
              .map(
                (r) =>
                  `<span class="fatal-risk-chip" title="${esc(r.rule)}"><span class="fatal-chip-num">${esc(r.num)}</span>${esc(r.title)}</span>`
              )
              .join("")}
          </div>
        `;
        const allBtn = fatalBox.querySelector("#openAllFatalRisksBtn");
        if (allBtn) {
          allBtn.addEventListener("click", () => {
            const bpszhBtn = document.querySelector('#secPanelRisks .risk-tab-btn[data-rtab="bpszh"]');
            if (bpszhBtn) bpszhBtn.click();
          });
        }
      } else {
        fatalBox.hidden = true;
        fatalBox.innerHTML = "";
      }
    }

    if (kbbBox) {
      const note = currentProfession.kbbNote;
      const checklist = Array.isArray(currentProfession.kbbChecklist) ? currentProfession.kbbChecklist : [];
      if (note || checklist.length) {
        kbbBox.hidden = false;
        kbbBox.innerHTML = `
          <div class="kbb-info-title">Критические барьеры безопасности (КББ)</div>
          ${note ? `<p class="kbb-info-note">${esc(note)}</p>` : ""}
          ${checklist.length ? `<ul class="kbb-checklist">${checklist.map((item) => `<li>${esc(item)}</li>`).join("")}</ul>` : ""}
        `;
      } else {
        kbbBox.hidden = true;
        kbbBox.innerHTML = "";
      }
    }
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

    const videoSrc = getBriefingVideo(currentProfession, currentBriefing.id);
    if (videoSrc) {
      briefingStatusPill.textContent = "Видеоролик доступен";
      const posterSrc = `media/scenes/${currentProfession.id}.webp`;
      if (briefingVideo.getAttribute("poster") !== posterSrc) {
        briefingVideo.setAttribute("poster", posterSrc);
      }
      if (briefingVideo.getAttribute("src") !== videoSrc) {
        briefingVideo.pause();
        briefingVideo.setAttribute("src", videoSrc);
        briefingVideo.load();
      }
      videoPlayerWrap.hidden = false;
      videoPlaceholderWrap.hidden = true;
      if (typeof syncV3PlayerTitle === "function") {
        syncV3PlayerTitle(`${currentBriefing.name} инструктаж`);
      }

      // Текстовая расшифровка видео (профессиональная для первичного или общая для вводного)
      const profTranscript =
        currentProfession.briefingTranscripts &&
        currentProfession.briefingTranscripts[currentBriefing.id];
      const transcriptLines = profTranscript || (currentBriefing.id === "vvodny" ? data.vvodnyTranscript : null);
      if (Array.isArray(transcriptLines) && transcriptLines.length) {
        videoTranscriptBox.hidden = false;
        videoTranscriptBody.innerHTML = transcriptLines.map((line) => `<p>${line}</p>`).join("");
      } else {
        videoTranscriptBox.hidden = true;
      }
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
    renderProfFatalAndKbb();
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

  // Тренажёр СИЗ и SVG-заглушки вынесены в js/modules/ppe-trainer.js
  var { renderPpeTrainer, getPpeSvgStub } = window.OTModules.initPpeTrainer({
    esc,
    getCurrentProfession: () => currentProfession,
    getProgress: () => progress,
    saveProgress,
    updateSidebarBadges,
    updateHomeDashboard
  });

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
        const imgPath = `media/ppe/${key}.webp?v=264`;
        const svgHtml = getPpeSvgStub(item);
        const hasPhoto = READY_PPE_KEYS.has(key);
        return `
        <div class="ppe-card" data-ppe-idx="${idx}" tabindex="0" role="button" aria-label="${esc(item)} — открыть подробнее">
          <div class="ppe-card-photo">
            ${
              hasPhoto
                ? `<img src="${imgPath}" alt="${esc(item)}" loading="lazy" width="220" height="160" data-zoom-title="${esc(item)}" onerror="this.style.display='none'; this.nextElementSibling.style.display='flex';">
                   <div class="ppe-svg-stub" style="display:none;">${svgHtml}</div>`
                : `<div class="ppe-svg-stub">${svgHtml}</div>`
            }
          </div>
          <div class="ppe-card-title">${esc(item)}</div>
          ${conseq ? `<div class="ppe-card-conseq"><strong>Последствия неприменения:</strong> ${esc(conseq.consequence)}</div>` : ""}
          <div class="ppe-card-tap-hint" aria-hidden="true">Подробнее &rsaquo;</div>
        </div>
      `;
      })
      .join("");

    const zoomConseqEl = document.getElementById("zoomConseq");
    const openPpeCardModal = (cardEl) => {
      const idx = Number(cardEl.dataset.ppeIdx);
      const itemTitle = (currentProfession.ppe && currentProfession.ppe[idx]) || "Просмотр СИЗ";
      const conseq = currentProfession.ppeConsequences && currentProfession.ppeConsequences[idx];
      const img = cardEl.querySelector("img");
      if (img && img.style.display !== "none" && img.getAttribute("src")) {
        zoomImage.hidden = false;
        zoomImage.src = img.src;
        zoomImage.alt = img.alt || itemTitle;
      } else {
        zoomImage.hidden = true;
        zoomImage.removeAttribute("src");
      }
      zoomCaption.textContent = itemTitle;
      if (zoomConseqEl) {
        if (conseq && conseq.consequence) {
          zoomConseqEl.innerHTML = `<strong>Последствия неприменения:</strong> ${esc(conseq.consequence)}`;
          zoomConseqEl.hidden = false;
        } else {
          zoomConseqEl.innerHTML = "";
          zoomConseqEl.hidden = true;
        }
      }
      imageZoomDialog.showModal();
    };

    ppeTabCards.querySelectorAll(".ppe-card").forEach((cardEl) => {
      cardEl.addEventListener("click", () => openPpeCardModal(cardEl));
      cardEl.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          openPpeCardModal(cardEl);
        }
      });
    });
  }

  profHeaderSceneBtn.addEventListener("click", () => {
    if (!currentProfession || !profHeaderSceneImg.getAttribute("src")) return;
    const zoomConseqEl = document.getElementById("zoomConseq");
    if (zoomConseqEl) zoomConseqEl.hidden = true;
    zoomImage.hidden = false;
    zoomImage.src = profHeaderSceneImg.src;
    zoomImage.alt = profHeaderSceneImg.alt;
    zoomCaption.textContent = `${currentProfession.title} - схема рабочего места`;
    imageZoomDialog.showModal();
  });

  closeZoomBtn.addEventListener("click", () => imageZoomDialog.close());
  imageZoomDialog.addEventListener("close", () => {
    const zoomConseqEl = document.getElementById("zoomConseq");
    if (zoomConseqEl) {
      zoomConseqEl.hidden = true;
      zoomConseqEl.innerHTML = "";
    }
    zoomImage.hidden = false;
  });
  imageZoomDialog.addEventListener("click", (e) => {
    if (e.target === imageZoomDialog) imageZoomDialog.close();
  });

  // Компактный чип текущей профессии в шапке при прокрутке мимо карточки профессии (v154)
  if (headerProfChip) {
    headerProfChip.addEventListener("click", () => {
      window.scrollTo({ top: 0, behavior: "smooth" });
    });
  }

  if (headerProfChip && profHeaderCard && typeof IntersectionObserver === "function") {
    const profHeaderObserver = new IntersectionObserver(
      (entries) => {
        if (!currentProfession || professionScreen.hidden) {
          headerProfChip.hidden = true;
          return;
        }
        const entry = entries[0];
        // Показываем чип только когда карточка профессии уехала вверх за шапку сайта
        const scrolledPast = !entry.isIntersecting && entry.boundingClientRect.top < 80;
        headerProfChip.hidden = !scrolledPast;
      },
      { rootMargin: "-76px 0px 0px 0px", threshold: 0 }
    );
    profHeaderObserver.observe(profHeaderCard);
  }

  // Аварии / ЧС (динамическое число сценариев, 1-колоночный аккордеон, «Раскрыть все / Свернуть все»)
  function linkifyEmergencyPhones(text) {
    return esc(text).replace(/\b(\d{2})-(\d{2})-(\d{2})\b/g, '<a class="emerg-tel-link" href="tel:+78202$1$2$3">$1-$2-$3</a>');
  }

  function syncToggleAllEmergBtn() {
    if (!toggleAllEmergBtn || !emergencyCasesList) return;
    const cards = Array.from(emergencyCasesList.querySelectorAll(".emerg-case-card"));
    toggleAllEmergBtn.hidden = cards.length === 0;
    const allOpen = cards.length > 0 && cards.every((card) => card.classList.contains("is-open"));
    toggleAllEmergBtn.textContent = allOpen ? "Свернуть все" : "Раскрыть все";
    toggleAllEmergBtn.setAttribute("aria-pressed", allOpen ? "true" : "false");
  }

  if (toggleAllEmergBtn && emergencyCasesList) {
    toggleAllEmergBtn.addEventListener("click", () => {
      const cards = Array.from(emergencyCasesList.querySelectorAll(".emerg-case-card"));
      if (!cards.length) return;
      const allOpen = cards.every((card) => card.classList.contains("is-open"));
      const nextOpen = !allOpen;
      cards.forEach((card) => {
        card.classList.toggle("is-open", nextOpen);
        const btn = card.querySelector(".emerg-case-toggle");
        if (btn) btn.setAttribute("aria-expanded", nextOpen ? "true" : "false");
      });
      syncToggleAllEmergBtn();
    });
  }

  function renderEmergencyCases() {
    const cases = currentProfession.emergencies || [];
    const emergCount = cases.length;

    // Обновляем название раздела ЧС в боковом меню, мобильной панели и подзаголовок раздела
    const emergLabel = "Аварии и ЧС";
    if (sidebarEmergLabel) sidebarEmergLabel.textContent = emergLabel;
    if (currentSection === "emergency" && mobileCurrentSectionLabel) {
      mobileCurrentSectionLabel.textContent = emergLabel;
    }
    if (emergSubtitle) {
      const situationWord = plural(
        emergCount,
        "наиболее вероятная нештатная ситуация",
        "наиболее вероятные нештатные ситуации",
        "наиболее вероятных нештатных ситуаций"
      );
      emergSubtitle.textContent = `Базовый порядок действий из ИОТ и ${emergCount} ${situationWord}.`;
    }

    emergencyCasesList.innerHTML = cases
      .map(
        (c, idx) => `
      <div class="emerg-case-card${idx === 0 ? " is-open" : ""}" data-case-num="${idx + 1}">
        <div class="emerg-case-head">
          <button type="button" class="emerg-case-toggle" aria-expanded="${idx === 0 ? "true" : "false"}">
            <span class="emerg-case-title">${esc(c.title)}</span>
            <span class="emerg-case-chevron" aria-hidden="true">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"/></svg>
            </span>
          </button>
          <button type="button" class="emerg-copy-link-btn" data-case-num="${idx + 1}" title="Скопировать QR-ссылку на этот сценарий ЧС" aria-label="Скопировать ссылку на сценарий ${idx + 1}">
            &#128279; <span class="emerg-copy-lbl">Ссылка</span>
          </button>
        </div>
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
        syncToggleAllEmergBtn();
      });
    });

    emergencyCasesList.querySelectorAll(".emerg-copy-link-btn").forEach((btn) => {
      btn.addEventListener("click", async () => {
        if (!currentProfession) return;
        const caseNum = btn.dataset.caseNum || "1";
        const url = `${window.location.origin}${window.location.pathname}?prof=${currentProfession.id}&sec=emergency&case=${caseNum}`;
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
        const prevHtml = btn.innerHTML;
        btn.textContent = "✓";
        btn.classList.add("is-copied");
        setTimeout(() => {
          btn.innerHTML = prevHtml;
          btn.classList.remove("is-copied");
        }, 1800);
      });
    });

    syncToggleAllEmergBtn();
  }

  function focusEmergencyCase(caseParam) {
    if (!emergencyCasesList) return;
    const cards = Array.from(emergencyCasesList.querySelectorAll(".emerg-case-card"));
    if (!cards.length) return;
    const num = Number(caseParam);
    if (!Number.isFinite(num)) return;
    const targetIdx = num >= 1 ? Math.min(cards.length - 1, Math.floor(num) - 1) : 0;
    const targetCard = cards[targetIdx];
    if (!targetCard) return;

    cards.forEach((c, idx) => {
      const open = idx === targetIdx;
      c.classList.toggle("is-open", open);
      c.classList.toggle("is-deep-highlight", open);
      const tgl = c.querySelector(".emerg-case-toggle");
      if (tgl) tgl.setAttribute("aria-expanded", open ? "true" : "false");
    });
    syncToggleAllEmergBtn();
    setTimeout(() => {
      targetCard.scrollIntoView({ behavior: "smooth", block: "center" });
    }, 120);
    setTimeout(() => {
      targetCard.classList.remove("is-deep-highlight");
    }, 3600);
  }

  // Режим «Перед сменой» + чек-лист (выделение критичных пунктов и таймер смены)
  const shiftModeBar = document.getElementById("shiftModeBar");
  const shiftModeTitle = document.getElementById("shiftModeTitle");
  const shiftTimeMeta = document.getElementById("shiftTimeMeta");
  const shiftActionBtn = document.getElementById("shiftActionBtn");
  const resetChecklistBtn = document.getElementById("resetChecklistBtn");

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
      // Скрываем кнопку сброса, если ничего ещё не отмечено, чтобы не плодить пустые кнопки
      if (resetChecklistBtn) resetChecklistBtn.hidden = checkedCount === 0;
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
      shiftModeTitle.textContent = "Готовность к смене (учебный протокол)";
      shiftTimeMeta.innerHTML = `
        <span class="shift-time-badge">Начата: ${formatShiftTime(session.startedAt)}</span>
        <span class="shift-time-badge done">Завершена: ${formatShiftTime(session.finishedAt)} (${sec} сек)</span>
      `;
      shiftActionBtn.textContent = "Начать новую смену";
      shiftActionBtn.className = "btn btn-secondary btn-sm";
      if (resetChecklistBtn) resetChecklistBtn.hidden = false;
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
      // Прячем дублирующую кнопку «Сбросить», когда основная кнопка уже предлагает «Сбросить и начать заново»
      if (resetChecklistBtn) resetChecklistBtn.hidden = true;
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

    // В зависимости от формата подбираем объём текста, чтобы плакат ровно помещался на 1 лист
    // A5 — краткая карманная выжимка (3), A4 — сбалансированный лист (4), A3 — расширенный цеховой (6)
    const maxItems = posterFormat === "A5" ? 3 : posterFormat === "A3" ? 6 : 4;
    const risks = currentProfession.risks.slice(0, maxItems);
    const ppe = currentProfession.ppe.slice(0, maxItems);
    const forbidden = currentProfession.forbidden.slice(0, maxItems);
    const emergency = currentProfession.emergency.slice(0, maxItems);
    const extraRisks = Math.max(0, currentProfession.risks.length - risks.length);
    const extraForbidden = Math.max(0, currentProfession.forbidden.length - forbidden.length);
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
          <ul>${risks.map((r) => `<li>${esc(r)}</li>`).join("")}</ul>
          ${extraRisks > 0 ? `<div class="poster-more-note">И ещё ${extraRisks} в полном разделе на портале (по QR-коду)</div>` : ""}
        </div>
        <div class="poster-box poster-box-ppe">
          <h5><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" style="vertical-align:-2px;margin-right:4px;"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg>Обязательные СИЗ</h5>
          <ul>${ppe.map((p) => `<li>${esc(p)}</li>`).join("")}</ul>
        </div>
        <div class="poster-box poster-box-forbidden">
          <h5><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" style="vertical-align:-2px;margin-right:4px;"><circle cx="12" cy="12" r="10"/><line x1="4.93" y1="4.93" x2="19.07" y2="19.07"/></svg>Запрещено (ИОТ)</h5>
          <ul>${forbidden.map((f) => `<li>${esc(f)}</li>`).join("")}</ul>
          ${extraForbidden > 0 ? `<div class="poster-more-note">И ещё ${extraForbidden} в полном разделе на портале (по QR-коду)</div>` : ""}
        </div>
        <div class="poster-box poster-box-emergency">
          <h5><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" style="vertical-align:-2px;margin-right:4px;"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></svg>Действия при ЧС</h5>
          <ol>${emergency.map((e) => `<li>${esc(e)}</li>`).join("")}</ol>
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

  // Раздел PDF с серверной проверкой пароля через Cloudflare Worker
  function getDocsAccessReason() {
    const isLocalHost =
      window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1";
    try {
      if (sessionStorage.getItem(DOCS_UNLOCK_KEY) === "1" && getStoredDocsPass()) return "password";
    } catch {}
    if (isLocalHost) {
      try {
        if (localStorage.getItem(DOCS_BYPASS_KEY) === "1") return "admin_global";
      } catch {}
      const acc = getActiveAccount();
      if (acc && acc.canAccessDocs) return "account";
    }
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
    const docChangeQuestions = (currentProfession.quiz || []).filter((q) => q && q.isDocChange);
    const changesHtml = changes.length
      ? `
      <div class="doc-changes-card">
        <div class="doc-changes-head">&#128203; ${esc(currentProfession.docChangesNote || "Изменения к инструкции")}</div>
        <div class="doc-changes-list">
          ${changes
            .map(
              (c) => `
            <div class="doc-change-item">
              <div class="doc-change-top">
                <strong>${esc(c.num)}</strong>
                <span class="doc-change-status">&#10003; ${esc(c.status)}</span>
              </div>
              <div class="muted">${esc(c.summary)}</div>
            </div>
          `
            )
            .join("")}
        </div>
        ${
          docChangeQuestions.length
            ? `<div class="doc-changes-actions">
                <button type="button" class="btn btn-primary-sm doc-changes-quiz-btn">
                  Пройти мини-тест по изменениям (${docChangeQuestions.length} вопр.)
                </button>
              </div>`
            : ""
        }
      </div>
    `
      : "";

    docsDownloadList.innerHTML = changesHtml + docs
      .map(
        (d, idx) => `
      <div class="doc-card-row">
        <div class="doc-card-top">
          <span>&#128196; ${esc(d.title)}</span>
          <span class="doc-size-tag">${esc(d.size)}</span>
        </div>
        <div class="doc-card-actions">
          <button type="button" class="btn btn-primary-sm doc-view-btn" data-doc-idx="${idx}">
            &#128065; Открыть на сайте
          </button>
          <button type="button" class="btn btn-secondary btn-sm doc-tab-btn" data-doc-idx="${idx}">
            Открыть во весь экран
          </button>
          <button type="button" class="btn btn-secondary btn-sm doc-offline-btn" data-doc-idx="${idx}">
            Сохранить офлайн
          </button>
          <button type="button" class="btn btn-secondary btn-sm doc-download-btn" data-doc-idx="${idx}">
            &#128229; Скачать PDF
          </button>
        </div>
      </div>
    `
      )
      .join("");

    const docChangesQuizBtn = docsDownloadList.querySelector(".doc-changes-quiz-btn");
    if (docChangesQuizBtn && docChangeQuestions.length) {
      docChangesQuizBtn.addEventListener("click", () => {
        switchSection("quiz", true);
        startQuizSession(docChangeQuestions, "learn", false, "doc_changes");
      });
    }

    docsDownloadList.querySelectorAll(".doc-view-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        const doc = docs[Number(btn.dataset.docIdx)];
        if (!doc) return;
        openPdfDocument(doc.title, doc.file);
      });
    });

    docsDownloadList.querySelectorAll(".doc-tab-btn").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const doc = docs[Number(btn.dataset.docIdx)];
        if (!doc) return;
        btn.disabled = true;
        try {
          const res = await fetchProtectedPdfBlobUrl(doc.file);
          if (!res) {
            showAppAlert("Введите пароль доступа к ИОТ, чтобы открыть документ.");
            return;
          }
          const win = window.open(res.url, "_blank", "noopener");
          if (!win) openPdfDocument(doc.title, doc.file);
        } catch (err) {
          showAppAlert((err && err.message) || "Не удалось открыть документ.");
        } finally {
          btn.disabled = false;
        }
      });
    });

    docsDownloadList.querySelectorAll(".doc-download-btn").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const doc = docs[Number(btn.dataset.docIdx)];
        if (!doc) return;
        btn.disabled = true;
        try {
          const res = await fetchProtectedPdfBlobUrl(doc.file);
          if (!res) {
            showAppAlert("Введите пароль доступа к ИОТ, чтобы скачать документ.");
            return;
          }
          const a = document.createElement("a");
          a.href = res.url;
          a.download = res.fileName;
          document.body.appendChild(a);
          a.click();
          a.remove();
        } catch (err) {
          showAppAlert((err && err.message) || "Не удалось скачать документ.");
        } finally {
          btn.disabled = false;
        }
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
                const resolved = await fetchProtectedPdfBlobUrl(doc.file);
                if (!resolved) throw new Error("auth");
                const blobRes = await fetch(resolved.url);
                const pdfBlob = await blobRes.blob();
                const cacheRes = new Response(pdfBlob, {
                  status: 200,
                  headers: { "Content-Type": "application/pdf" }
                });
                await cache.put(absUrl, cacheRes);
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
    const pass = docsPassInput.value;
    if (!pass) {
      docsPassError.textContent = "Введите пароль доступа.";
      docsPassError.hidden = false;
      return;
    }
    docsUnlockBtn.disabled = true;
    docsUnlockBtn.textContent = "Проверка...";
    docsPassError.hidden = true;
    try {
      const ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
      const timer = ctrl ? setTimeout(() => ctrl.abort(), 12000) : null;
      let res;
      try {
        res = await fetch(getDocsEndpointUrl(), {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "verify", password: pass }),
          signal: ctrl ? ctrl.signal : undefined
        });
      } finally {
        if (timer) clearTimeout(timer);
      }
      if (res.ok) {
        try {
          sessionStorage.setItem(DOCS_UNLOCK_KEY, "1");
          sessionStorage.setItem(DOCS_PASS_SESSION_KEY, pass);
        } catch {}
        docsPassInput.value = "";
        renderDocsState();
      } else {
        const errData = await res.json().catch(() => ({}));
        docsPassError.textContent =
          res.status === 403 && errData && errData.error
            ? errData.error
            : "Ошибка сервера проверки. Попробуйте позже.";
        docsPassError.hidden = false;
      }
    } catch {
      docsPassError.textContent = "Нет связи с сервером проверки. Проверьте интернет.";
      docsPassError.hidden = false;
    } finally {
      docsUnlockBtn.disabled = false;
      docsUnlockBtn.textContent = "Разблокировать";
    }
  });

  docsPassInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter") docsUnlockBtn.click();
  });

  docsLockAgainBtn.addEventListener("click", () => {
    try {
      sessionStorage.removeItem(DOCS_UNLOCK_KEY);
      sessionStorage.removeItem(DOCS_PASS_SESSION_KEY);
    } catch {}
    clearPdfBlobCache();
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

  // Модуль тестирования (Обучение / Экзамен / Стоп-право) вынесен в js/modules/quiz.js
  var {
    renderQuiz,
    startQuizSession,
    shuffleQuestionOptions,
    getLastQuizResult
  } = window.OTModules.initQuiz({
    data,
    esc,
    getCurrentProfession: () => currentProfession,
    getProgress: () => progress,
    saveProgress,
    updateSidebarBadges,
    updateHomeDashboard,
    switchSection,
    openHazardModal: () => openHazardModal()
  });

  // Модуль Глоссария и SOS вынесен в js/modules/glossary-sos.js
  var { renderGlossary, renderGlossaryTab, openGlossaryModal, openSosModal } = window.OTModules.initGlossarySos({
    data,
    getCurrentProfession: () => currentProfession,
    switchSection,
    openHazardModal: () => openHazardModal()
  });

  const topGuideBtn = document.getElementById("topGuideBtn");
  if (topGuideBtn) {
    topGuideBtn.addEventListener("click", () => {
      restartOnboardingBtn.click();
    });
  }

  // Модуль Кабинета мастера, 5-минутки и Мониторинга бригады вынесен в js/modules/master-team.js
  var { renderFiveMinBriefing, renderMasterTeamPane, openMasterModal, openTeamMonitorModal, resetTeamFilters } = window.OTModules.initMasterTeam({
    data,
    esc,
    getTodayISO,
    formatShortDateRU,
    ROLE_LABELS,
    getCurrentProfession: () => currentProfession,
    getActiveAccount,
    getAccountRole,
    isAccountApproved,
    isAdminSession,
    loadAccounts,
    getAccountProgress,
    computeAccountStatus,
    splitProfTitleRank,
    syncAccountsFromCloud,
    refreshAllAfterAccountChange,
    updateHomeDashboard,
    renderAllJournal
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
        '<p class="muted">Записей пока нет. Откройте любую профессию &rarr; «Тест и журнал» &rarr; «Сформировать протокол».</p>';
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
      const lastQuizResult = getLastQuizResult();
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
          * Учебный демонстрационный протокол (защита проекта ЧГУ). Официальный допуск оформляется в журнале предприятия.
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

    closeBtn.addEventListener("click", () => dialog.close());
    dialog.addEventListener("click", (e) => {
      if (e.target === dialog) dialog.close();
    });
  })();

  // 10 стандартных вопросов методики SUS (для формы оценки и детальной аналитики админа)
  const SUS_ITEMS_SHARED = [
    "Я хотел(а) бы пользоваться этим порталом регулярно.",
    "Портал показался мне излишне сложным.",
    "С порталом было легко и просто работать.",
    "Мне потребовалась бы помощь специалиста, чтобы разобраться в портале.",
    "Различные разделы портала хорошо связаны между собой.",
    "В портале слишком много несогласованностей.",
    "Думаю, большинство коллег быстро научатся пользоваться этим порталом.",
    "Портал показался мне громоздким и неудобным.",
    "Я чувствовал(а) себя уверенно при работе с порталом.",
    "Мне пришлось изучить много нового, прежде чем я смог(ла) работать с порталом."
  ];

  // Извлекает из комментария итоговый балл SUS и (если есть) 10 конкретных ответов 1..5
  function parseSusFromComment(rawComment) {
    const src = String(rawComment || "");
    const m = src.match(/\[SUS:\s*(\d{1,3})\/100(?:\s*\|\s*([1-5](?:,[1-5]){9}))?\]/i);
    if (!m) return { cleanComment: src, susScore: null, susAnswers: null };
    const susScore = Number(m[1]);
    const susAnswers = m[2] ? m[2].split(",").map((n) => Number(n)) : null;
    const cleanComment = src.replace(m[0], "").trim();
    return { cleanComment, susScore, susAnswers };
  }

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
    const susQuestionsList = document.getElementById("susQuestionsList");
    const susScoreBox = document.getElementById("susScoreBox");
    const susDetails = document.getElementById("susSurveyDetails");

    const SUS_ITEMS = SUS_ITEMS_SHARED;
    let susAnswers = new Array(SUS_ITEMS.length).fill(0);
    let currentSusScore = null;

    function updateSusScore() {
      if (!susScoreBox) return;
      if (susAnswers.some((v) => !v)) {
        currentSusScore = null;
        susScoreBox.hidden = true;
        return;
      }
      let sum = 0;
      susAnswers.forEach((val, idx) => {
        // Нечётные вопросы (idx 0,2,4,6,8): val - 1; чётные (idx 1,3,5,7,9): 5 - val
        sum += idx % 2 === 0 ? val - 1 : 5 - val;
      });
      currentSusScore = Math.round(sum * 2.5);
      const level =
        currentSusScore >= 80
          ? "отличное удобство"
          : currentSusScore >= 68
            ? "выше среднего"
            : "требует доработки";
      susScoreBox.innerHTML = `Итоговый балл SUS: <strong>${currentSusScore}/100</strong> (${level})`;
      susScoreBox.hidden = false;
    }

    function renderSusQuestions() {
      if (!susQuestionsList) return;
      susQuestionsList.innerHTML = SUS_ITEMS.map(
        (text, idx) => `
        <div class="sus-q-item">
          <div class="sus-q-text">${idx + 1}. ${esc(text)}</div>
          <div class="sus-scale-row" role="radiogroup" aria-label="Вопрос ${idx + 1}">
            ${[1, 2, 3, 4, 5]
              .map(
                (v) => `
              <button type="button" class="sus-scale-btn${susAnswers[idx] === v ? " active" : ""}" data-qidx="${idx}" data-val="${v}">${v}</button>
            `
              )
              .join("")}
          </div>
        </div>
      `
      ).join("");

      susQuestionsList.querySelectorAll(".sus-scale-btn").forEach((btn) => {
        btn.addEventListener("click", () => {
          const qIdx = Number(btn.dataset.qidx);
          const val = Number(btn.dataset.val);
          susAnswers[qIdx] = val;
          susQuestionsList.querySelectorAll(`.sus-scale-btn[data-qidx="${qIdx}"]`).forEach((b) => {
            b.classList.toggle("active", Number(b.dataset.val) === val);
          });
          updateSusScore();
        });
      });
    }
    renderSusQuestions();

    let selectedRating = 0;

    openBtns.forEach((b) => {
      if (b) {
        b.addEventListener("click", () => {
          statusBox.hidden = true;
          dialog.showModal();
        });
      }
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
      const rawComment = commentInput.value.trim();
      const susTag =
        currentSusScore !== null ? `[SUS: ${currentSusScore}/100 | ${susAnswers.join(",")}]` : "";
      const comment = susTag
        ? rawComment
          ? `${rawComment} ${susTag}`
          : susTag
        : rawComment || "Без комментария";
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
        const resRows = await sbFetch("safety_reviews", {
          method: "POST",
          headers: { Prefer: "return=representation" },
          body: JSON.stringify(entry)
        });
        if (Array.isArray(resRows) && resRows[0] && resRows[0].id) {
          const cur = JSON.parse(localStorage.getItem(FEEDBACK_KEY) || "[]");
          if (cur[0] && cur[0].date === entry.date && !cur[0].id) {
            cur[0].id = resRows[0].id;
            localStorage.setItem(FEEDBACK_KEY, JSON.stringify(cur));
          }
        }
      } catch {}

      statusBox.textContent = currentSusScore !== null
        ? `Спасибо! Оценка (${selectedRating} ★) и анкета SUS (${currentSusScore}/100) сохранены.`
        : `Спасибо! Ваша оценка (${selectedRating} ★) сохранена.`;
      statusBox.hidden = false;
      sendBtn.disabled = false;
      sendBtn.textContent = "Отправить отзыв";
      commentInput.value = "";
      susAnswers = new Array(SUS_ITEMS.length).fill(0);
      currentSusScore = null;
      if (susScoreBox) susScoreBox.hidden = true;
      if (susDetails) susDetails.open = false;
      renderSusQuestions();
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
      if (list.length) {
        cachedReviews = list;
        renderAdminReviews(list);
      } else if (adminReviewsList) {
        adminReviewsList.innerHTML = '<p class="muted">Загрузка отзывов из облака...</p>';
      }
      if (refreshReviewsBtn) {
        refreshReviewsBtn.disabled = true;
        refreshReviewsBtn.textContent = "Загрузка...";
      }
      let cloudErr = "";
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          const remote = await sbFetch("safety_reviews?select=*&order=id.desc", { timeoutMs: 20000 });
          if (Array.isArray(remote)) {
            // Сохраняем локальные отзывы без id (не успевшие улететь в облако) и объединяем с базой
            const unsynced = getLocalReviews().filter((x) => !x.id);
            list = [...unsynced, ...remote];
            saveLocalReviews(list);
          }
          cloudErr = "";
          break;
        } catch (err) {
          const msg = (err && err.message) || "Нет ответа от сервера";
          cloudErr = /abort/i.test(msg)
            ? "Сервер Supabase не ответил вовремя (проверьте интернет или VPN)"
            : msg;
        }
      }
      if (refreshReviewsBtn) {
        refreshReviewsBtn.disabled = false;
        refreshReviewsBtn.textContent = "Обновить";
      }
      cachedReviews = list;
      renderAdminReviews(list, cloudErr);
    }

    function renderAdminReviews(list, cloudErr = "") {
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
        adminReviewsList.innerHTML = cloudErr
          ? `<p class="muted" style="color:var(--accent);">Не удалось загрузить отзывы из облака (${esc(cloudErr)}). Нажмите «Обновить».</p>`
          : '<p class="muted">Отзывов пока нет.</p>';
        return;
      }

      // Сводная аналитика по конкретным вопросам SUS (если есть анкеты с 10 ответами)
      const detailedSusList = list
        .map((r) => parseSusFromComment(r.comment))
        .filter((p) => Array.isArray(p.susAnswers) && p.susAnswers.length === SUS_ITEMS_SHARED.length);

      let susSummaryHtml = "";
      if (detailedSusList.length > 0) {
        const avgSus = Math.round(
          detailedSusList.reduce((acc, p) => acc + (p.susScore || 0), 0) / detailedSusList.length
        );
        const qStats = SUS_ITEMS_SHARED.map((text, qIdx) => {
          const isPositive = qIdx % 2 === 0;
          const avgRaw =
            detailedSusList.reduce((s, p) => s + p.susAnswers[qIdx], 0) / detailedSusList.length;
          // Индекс удобства вопроса 0..100% (для позитивных: (avg-1)/4, для негативных: (5-avg)/4)
          const comfortPct = Math.round(((isPositive ? avgRaw - 1 : 5 - avgRaw) / 4) * 100);
          return { qIdx, text, isPositive, avgRaw: avgRaw.toFixed(1), comfortPct };
        }).sort((a, b) => a.comfortPct - b.comfortPct);

        susSummaryHtml = `
          <details class="sus-admin-summary">
            <summary>
              <span>Аналитика ответов SUS (${detailedSusList.length} анк., средний балл: <strong>${avgSus}/100</strong>) — проблемные вопросы сверху</span>
            </summary>
            <div class="sus-summary-list">
              ${qStats
                .map(
                  (q) => `
                <div class="sus-summary-row${q.comfortPct < 60 ? " is-issue" : ""}">
                  <div class="sus-summary-q">
                    <span class="mono sus-q-num">Q${q.qIdx + 1}</span>
                    <span>${esc(q.text)}</span>
                  </div>
                  <div class="sus-summary-meta">
                    <span class="mono">ср. ${q.avgRaw}/5</span>
                    <span class="sus-comfort-pill mono ${q.comfortPct < 60 ? "is-bad" : q.comfortPct >= 80 ? "is-ok" : "is-mid"}">${q.comfortPct}%</span>
                  </div>
                </div>
              `
                )
                .join("")}
            </div>
          </details>
        `;
      }

      adminReviewsList.innerHTML = `
        ${susSummaryHtml}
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
              <th>Комментарий и SUS</th>
              <th>Действия</th>
            </tr>
          </thead>
          <tbody>
            ${list
              .map((r, idx) => {
                const parsed = parseSusFromComment(r.comment);
                const commentHtml = parsed.cleanComment
                  ? `<div>${esc(parsed.cleanComment)}</div>`
                  : parsed.susScore === null
                    ? '<div class="muted">Без комментария</div>'
                    : "";
                let susBadgeHtml = "";
                let susDetailRowHtml = "";
                if (parsed.susScore !== null) {
                  const scoreCls = parsed.susScore >= 80 ? "is-ok" : parsed.susScore >= 68 ? "is-mid" : "is-bad";
                  if (parsed.susAnswers) {
                    susBadgeHtml = `<button type="button" class="sus-detail-toggle mono ${scoreCls}" data-sus-idx="${idx}" aria-expanded="false">SUS: ${parsed.susScore}/100 · Ответы ▾</button>`;
                    susDetailRowHtml = `
                      <tr class="sus-detail-row" id="susDetailRow_${idx}" hidden>
                        <td colspan="5">
                          <div class="sus-detail-panel">
                            <div class="sus-detail-head">Конкретные ответы по методике SUS (шкала 1–5):</div>
                            <div class="sus-detail-grid">
                              ${parsed.susAnswers
                                .map((val, qIdx) => {
                                  const isPos = qIdx % 2 === 0;
                                  const isIssue = isPos ? val <= 2 : val >= 4;
                                  return `
                                    <div class="sus-detail-item${isIssue ? " is-issue" : ""}">
                                      <span class="sus-detail-q"><strong class="mono">Q${qIdx + 1}.</strong> ${esc(SUS_ITEMS_SHARED[qIdx])}</span>
                                      <span class="sus-detail-val mono">${val} / 5${isIssue ? " · Проблема" : ""}</span>
                                    </div>
                                  `;
                                })
                                .join("")}
                            </div>
                          </div>
                        </td>
                      </tr>
                    `;
                  } else {
                    susBadgeHtml = `<span class="sus-score-pill mono ${scoreCls}">SUS: ${parsed.susScore}/100</span>`;
                  }
                }
                return `
              <tr>
                <td>${esc(r.date || "")}</td>
                <td><strong>${esc(String(r.rating))} &#9733;</strong></td>
                <td>${esc(r.author || "Аноним")}</td>
                <td>${commentHtml}${susBadgeHtml}</td>
                <td>
                  <div class="admin-rev-actions">
                    <button type="button" class="btn btn-secondary btn-sm adm-rev-edit" data-idx="${idx}">Изменить</button>
                    <button type="button" class="btn btn-secondary btn-sm adm-rev-del" data-idx="${idx}" style="color:var(--accent);">Удалить</button>
                  </div>
                </td>
              </tr>
              ${susDetailRowHtml}
            `;
              })
              .join("")}
          </tbody>
        </table>
      `;

      adminReviewsList.querySelectorAll(".sus-detail-toggle").forEach((btn) => {
        btn.addEventListener("click", () => {
          const row = document.getElementById(`susDetailRow_${btn.dataset.susIdx}`);
          if (!row) return;
          const willOpen = row.hidden;
          row.hidden = !willOpen;
          btn.setAttribute("aria-expanded", String(willOpen));
          btn.textContent = btn.textContent.replace(/[▾▴]/, willOpen ? "▴" : "▾");
        });
      });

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
        const rows = [
          ["Дата", "Оценка", "Автор", "Комментарий", "SUS (балл)", "SUS ответы (Q1..Q10)"],
          ...cachedReviews.map((r) => {
            const p = parseSusFromComment(r.comment);
            return [
              r.date,
              r.rating,
              r.author,
              p.cleanComment || "",
              p.susScore !== null ? p.susScore : "",
              p.susAnswers ? p.susAnswers.join(",") : ""
            ];
          })
        ];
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

    // Генерация и скачивание .ics файла-напоминания в календарь за 3 дня до пересдачи экзамена
    function downloadExamReminderIcs(profTitle, nextAtTs) {
      if (!nextAtTs) return;
      const remindTs = Math.max(Date.now() + 60_000, nextAtTs - 3 * 24 * 60 * 60 * 1000);
      const pad2 = (n) => String(n).padStart(2, "0");
      const toIcsDate = (ts) => {
        const d = new Date(ts);
        return `${d.getUTCFullYear()}${pad2(d.getUTCMonth() + 1)}${pad2(d.getUTCDate())}T090000Z`;
      };
      const toIcsEnd = (ts) => {
        const d = new Date(ts);
        return `${d.getUTCFullYear()}${pad2(d.getUTCMonth() + 1)}${pad2(d.getUTCDate())}T093000Z`;
      };
      const uid = `severstal-ot-${nextAtTs}@ot1ze.github.io`;
      const portalUrl = `${window.location.origin}${window.location.pathname}`;
      const ics = [
        "BEGIN:VCALENDAR",
        "VERSION:2.0",
        "PRODID:-//Severstal OT Portal//ChSU//RU",
        "CALSCALE:GREGORIAN",
        "BEGIN:VEVENT",
        `UID:${uid}`,
        `DTSTAMP:${toIcsDate(Date.now())}`,
        `DTSTART:${toIcsDate(remindTs)}`,
        `DTEND:${toIcsEnd(remindTs)}`,
        `SUMMARY:Пересдача экзамена по ОТ — ${String(profTitle || "").replace(/[\r\n,;]+/g, " ")}`,
        `DESCRIPTION:Через 3 дня истекает срок действия учебного допуска по ОТ (${formatShortDateRU(nextAtTs)}). Пройдите «Режим экзамена» на портале: ${portalUrl}`,
        `URL:${portalUrl}`,
        "END:VEVENT",
        "END:VCALENDAR"
      ].join("\r\n");

      const blob = new Blob([ics], { type: "text/calendar;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "severstal-ot-exam-reminder.ics";
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 1000);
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

      const accRingArc = document.getElementById("accRingArc");
      const accRingWrap = document.getElementById("accRingWrap");
      const syncAccRing = (pctVal, textMode) => {
        if (!accRingArc) return;
        const circ = 213.6;
        const clamped = Math.max(0, Math.min(100, Number(pctVal) || 0));
        accRingArc.style.strokeDashoffset = String(circ - (circ * clamped) / 100);
        accRingArc.classList.toggle("is-complete", clamped >= 100);
        accRingArc.classList.toggle("is-partial", clamped > 0 && clamped < 100);
        if (accRingWrap) accRingWrap.classList.toggle("is-text-mode", Boolean(textMode));
      };

      if (role === "ot") {
        profStatusBadge.textContent = approved ? "ОТиПБ" : "Ждёт";
        if (accProgressFill) accProgressFill.style.width = approved ? "100%" : "0%";
        syncAccRing(approved ? 100 : 0, true);
      } else {
        profStatusBadge.textContent = `${status.pct}%`;
        if (accProgressFill) accProgressFill.style.width = `${status.pct}%`;
        syncAccRing(status.pct, false);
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
        const achBox = document.getElementById("accAchievementsBox");
        if (achBox) achBox.hidden = true;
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
            <div class="acc-status-tile ${status.signsTrainerPassed ? "is-ok" : ""}">
              <span>Знаки и LOTO</span>
              <strong>${status.signsTrainerPassed ? "Пройден ✓" : "Не пройден"}</strong>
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
          const examSoonWarn =
            ex.passed && typeof ex.daysLeft === "number" && ex.daysLeft <= 7
              ? `<div class="acc-exam-soon-warn">⚠️ До окончания срока допуска осталось <strong>${ex.daysLeft} дн.</strong> — запланируйте пересдачу «Режима экзамена».</div>`
              : "";
          const examDateLine = ex.passed
            ? `Экзамен сдан: <strong>${ex.passedAt ? formatShortDateRU(ex.passedAt) : "зачтён"}</strong> • Следующая пересдача: <strong>${ex.nextAt ? formatShortDateRU(ex.nextAt) : "через 30 дн."}</strong>`
            : ex.expired
              ? `Прошлый экзамен (<strong>${formatShortDateRU(ex.passedAt)}</strong>) просрочен — требуется сдать «Режим экзамена».`
              : `В зачёт идёт только <strong>Режим экзамена</strong> (срок действия 30 дней).`;
          permitCard.innerHTML = `
            <div class="acc-permit-title">Электронный вкладыш по ОТ (Демо)</div>
            <div>Учебная готовность: <span class="${readyToWork ? "acc-permit-ok" : "acc-permit-wait"}">${
              readyToWork ? "Готовность к смене (учебный протокол): экзамен и чек-лист выполнены" : "Требуется завершить чек-лист дня и экзамен"
            }</span></div>
            <div>${examDateLine}</div>
            ${examSoonWarn}
            <div>Чек-лист смены: <strong>сбрасывается ежедневно</strong> (${getTodayISO()})</div>
            <div>Базовая инструкция: <strong>${status.prof.iotNumber}</strong> • Инструктаж (3 мес.): <strong>${nextBriefDate}</strong></div>
            ${
              ex.passed && ex.nextAt
                ? `<div class="acc-ics-row">
                     <button type="button" id="accDownloadIcsBtn" class="btn btn-secondary btn-sm">📅 Добавить напоминание в календарь (.ics)</button>
                   </div>`
                : ""
            }
          `;
          const icsBtn = permitCard.querySelector("#accDownloadIcsBtn");
          if (icsBtn) {
            icsBtn.addEventListener("click", () => downloadExamReminderIcs(cleanTitle, ex.nextAt));
          }
        }

        // Блок «Достижения по охране труда» (6 корпоративных значков, сетка 3×2)
        const achBox = document.getElementById("accAchievementsBox");
        if (achBox) {
          const accProg = getAccountProgress(acc.id);
          const achievements = [
            {
              title: "Экипирован по ИОТ",
              hint: "Пройдите Тренажёр СИЗ",
              done: Boolean(accProg.passedTrainers && accProg.passedTrainers[status.prof.id]),
              ico: "🦺"
            },
            {
              title: "Знаток знаков и LOTO",
              hint: "Пройдите Тренажёр знаков и LOTO",
              done: Boolean(accProg.passedSignsTrainer),
              ico: "🚧"
            },
            {
              title: "Готов к смене",
              hint: "Закройте чек-лист смены сегодня",
              done: status.totalChecks > 0 && status.doneChecks === status.totalChecks,
              ico: "✅"
            },
            {
              title: "Экзамен сдан",
              hint: "Сдайте «Режим экзамена»",
              done: Boolean(ex.passed),
              ico: "🎓"
            },
            {
              title: "Хранитель Стоп-права",
              hint: "Пройдите кейсы «Стоп-право»",
              done: Boolean(accProg.passedStopRight),
              ico: "🛑"
            },
            {
              title: "Охотник на риски",
              hint: "Отправьте сигнал об опасности",
              done: Boolean(accProg.reportedHazard),
              ico: "🛡️"
            }
          ];
          const doneCount = achievements.filter((a) => a.done).length;
          achBox.hidden = false;
          achBox.innerHTML = `
            <div class="acc-ach-head">
              <strong>Достижения по охране труда</strong>
              <span class="acc-ach-counter">Достижения: <strong>${doneCount} из ${achievements.length}</strong></span>
            </div>
            <div class="acc-ach-grid">
              ${achievements
                .map(
                  (a) => `
                <div class="acc-ach-item ${a.done ? "is-unlocked" : "is-locked"}" title="${esc(a.done ? "Получено" : a.hint)}">
                  <div class="acc-ach-top">
                    <span class="acc-ach-ico" aria-hidden="true">${a.ico}</span>
                    ${a.done ? '<span class="acc-ach-check" aria-label="Получено">✓</span>' : ""}
                  </div>
                  <strong class="acc-ach-title">${esc(a.title)}</strong>
                  <span class="acc-ach-hint">${esc(a.done ? "Выполнено" : a.hint)}</span>
                </div>
              `
                )
                .join("")}
            </div>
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
        const httpWarn = document.getElementById("accHttpWarn");
        if (httpWarn) {
          const isInsecureHttp =
            window.location.protocol === "http:" &&
            window.location.hostname !== "localhost" &&
            window.location.hostname !== "127.0.0.1";
          httpWarn.hidden = !isInsecureHttp;
        }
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
        try {
          refreshAllAfterAccountChange();
        } catch {}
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
  const startCase = params.get("case") || hashParams.get("case");
  const startTab = params.get("tab") || hashParams.get("tab");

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

  // Переход из глобального поиска во вкладку «Знаки и бирки LOTO» или «Риски и БПСЖ»
  function openSafetySectionTab(tab = "signs", preferredProfId = null) {
    const isBpszh = tab === "bpszh";
    const targetSec = isBpszh ? "risks" : "safety";
    const targetProf = preferredProfId
      ? data.professions.find((p) => p.id === preferredProfId)
      : null;
    if (targetProf && (!currentProfession || currentProfession.id !== targetProf.id)) {
      openProfession(targetProf, targetSec, true);
    } else if (currentProfession) {
      switchSection(targetSec, true);
    } else {
      const acc = typeof getActiveAccount === "function" ? getActiveAccount() : null;
      const fallbackProf = (acc && data.professions.find((p) => p.id === acc.profId)) || data.professions[0];
      if (fallbackProf) openProfession(fallbackProf, targetSec, true);
    }
    if (tab === "trainer") {
      switchSection("signs_trainer", true);
      return;
    }
    if (isBpszh) {
      if (typeof switchRisksTab === "function") switchRisksTab("bpszh");
    } else if (typeof switchSafetyTab === "function") {
      switchSafetyTab(tab === "loto" ? "loto" : "signs");
    }
  }

  // Глобальный поиск вынесен в js/modules/global-search.js
  var { openGlobalSearch } = window.OTModules.initGlobalSearch({
    data,
    esc,
    getCurrentProfession: () => currentProfession,
    openProfession,
    switchSection,
    openSafetySectionTab,
    startQuizSession,
    openMasterDialog: () => masterDialog && masterDialog.showModal(),
    openGlossaryWithTerm: (term) => {
      openGlossaryModal();
      if (glossarySearch) glossarySearch.value = term;
      renderGlossary(term);
    },
    openSosModal
  });

  // Виджет ИИ-помощника (справа снизу) вынесен в js/modules/ai-assistant.js
  var refreshAiAdminUI = null;
  var preloadAiPdfIndex = null;
  if (window.OTModules && typeof window.OTModules.initAiAssistant === "function") {
    var aiApi = window.OTModules.initAiAssistant({
      data,
      esc,
      getCurrentProfession: () => currentProfession,
      isAdminSession,
      openProfession,
      openSafetySectionTab,
      openGlossaryWithTerm: (term) => {
        openGlossaryModal();
        if (glossarySearch) glossarySearch.value = term;
        renderGlossary(term);
      },
      openSosModal,
      openPdfDoc: (title, file, page) => openPdfDocument(title, file, page)
    });
    if (aiApi && typeof aiApi.refreshAiAdminUI === "function") {
      refreshAiAdminUI = aiApi.refreshAiAdminUI;
    }
    if (aiApi && typeof aiApi.preloadPdfIndex === "function") {
      preloadAiPdfIndex = aiApi.preloadPdfIndex;
    }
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

  // Режим «В цеху» перенесён в js/modules/bg-theme.js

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

  // Модуль «Тренажёр знаков, сигналов и LOTO» вынесен в js/modules/signs-trainer.js
  var signsTrainerApi =
    window.OTModules && typeof window.OTModules.initSignsTrainer === "function"
      ? window.OTModules.initSignsTrainer({
          data,
          esc,
          getProgress: () => progress,
          saveProgress,
          onProgressUpdated: () => {
            updateHomeDashboard();
            updateAccountUI();
            updateSidebarBadges();
          }
        })
      : null;

  // Модуль «Знаки, LOTO, БПСЖ и Стоп-право» вынесен в js/modules/safety-standards.js
  var { renderSafetyRulesContent, renderStopRightCases, switchSafetyTab, switchRisksTab } = window.OTModules.initSafetyStandards({
    data,
    esc,
    getCurrentProfession: () => currentProfession,
    switchSection,
    startQuizSession,
    openHazardModal: () => openHazardModal(),
    shuffleQuestionOptions
  });

  // Модуль «Охота на риски» и лент Мастера/ОТиПБ вынесен в js/modules/hazards.js
  var {
    renderHeroDueWorkers,
    renderHeroHazardsFeed,
    renderHazardReports,
    openHazardModal,
    refreshHeroManagerFeeds
  } = window.OTModules.initHazards({
    data,
    esc,
    getTodayISO,
    showAppConfirm,
    getCurrentProfession: () => currentProfession,
    getActiveAccount,
    getAccountRole,
    isAccountApproved,
    isAdminSession,
    loadAccounts,
    getAccountProgress,
    computeAccountStatus,
    splitProfTitleRank,
    formatShortWorkerName,
    loadHazardReports,
    saveHazardReports,
    syncHazardsToCloud,
    hasPendingHazardsSync,
    syncAccountsFromCloud,
    openTeamMonitorModal,
    onHazardSubmitted: () => {
      if (progress && !progress.reportedHazard) {
        progress.reportedHazard = true;
        saveProgress();
        updateHomeDashboard();
      }
    }
  });

  // Первичная отрисовка лент Мастера/ОТиПБ, если аккаунт уже был активен при загрузке страницы
  renderHeroDueWorkers();
  renderHeroHazardsFeed();

  // Модуль Canvas-фона, тем, настроек и окна «О проекте» вынесен в js/modules/bg-theme.js
  var { refreshSiteBg, applyDarkTheme, applyBgFx, applyWorkshopMode } = window.OTModules.initBgTheme({
    getCurrentProfession: () => currentProfession
  });

  // Deep Link (?prof=...&sec=...) открываем после объявления всех модулей,
  // иначе openProfession -> refreshSiteBg попадает в TDZ и роняет весь старт приложения
  if (startProfId) {
    const found = data.professions.find((p) => p.id === startProfId);
    if (found) {
      const qs = new URLSearchParams({ prof: found.id });
      if (startSec && startSec !== "video") qs.set("sec", startSec);
      if (startTab) qs.set("tab", startTab);
      if (startCase) qs.set("case", startCase);
      try {
        history.replaceState({ screen: "home" }, "", window.location.pathname);
        history.pushState({ screen: "prof", profId: found.id, section: startSec }, "", `?${qs.toString()}`);
      } catch {}
      openProfession(found, startSec, false);
      if (startSec === "safety" && startTab === "trainer") {
        switchSection("signs_trainer", false);
      } else if (startSec === "safety" && startTab === "loto" && typeof switchSafetyTab === "function") {
        switchSafetyTab("loto");
      } else if (startSec === "risks" && startTab === "bpszh" && typeof switchRisksTab === "function") {
        switchRisksTab("bpszh");
      } else if (startSec === "emergency" && startCase !== null && startCase !== "") {
        focusEmergencyCase(startCase);
      }
    }
  } else {
    document.documentElement.classList.remove("boot-prof");
    window.scrollTo(0, 0);
    try {
      history.replaceState({ screen: "home" }, "", window.location.pathname);
    } catch {}
  }
});
