// Модуль: памятка мастеру, генератор «Пятиминутки безопасности» и мониторинг бригады (Мастер / ОТиПБ / Админ)
(function () {
  window.OTModules = window.OTModules || {};

  window.OTModules.initMasterTeam = function initMasterTeam({
    data,
    esc,
    getTodayISO,
    formatShortDateRU,
    ROLE_LABELS,
    getCurrentProfession,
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
  }) {
    const masterDialog = document.getElementById("masterDialog");
    const openMasterBtn = document.getElementById("openMasterBtn");
    const closeMasterBtn = document.getElementById("closeMasterBtn");
    const masterGuideList = document.getElementById("masterGuideList");
    const fiveMinProfSelect = document.getElementById("fiveMinProfSelect");
    const fiveMinGenerateBtn = document.getElementById("fiveMinGenerateBtn");
    const fiveMinWeakBtn = document.getElementById("fiveMinWeakBtn");
    const fiveMinCopyBtn = document.getElementById("fiveMinCopyBtn");
    const fiveMinShareBtn = document.getElementById("fiveMinShareBtn");
    const fiveMinCard = document.getElementById("fiveMinCard");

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

    if (masterGuideList && data.masterGuide) {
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
    }

    if (fiveMinProfSelect) {
      fiveMinProfSelect.innerHTML = data.professions
        .map((p) => `<option value="${p.id}">${p.title}</option>`)
        .join("");
    }

    const WEAK_TOPIC_LABELS = {
      video: "Видео-инструктаж и допуск",
      ppe: "Обязательные СИЗ",
      risks: "Риски, запреты и БПСЖ",
      signs: "Знаки, сигналы и LOTO",
      mistakes: "Типовые нарушения",
      emergency: "Аварии и ЧС",
      cases: "Ситуационные кейсы"
    };
    const WEAK_TOPIC_ORDER = Object.keys(WEAK_TOPIC_LABELS);
    const DEMO_WEAK_PROFILE = [
      { key: "emergency", errorPct: 42, total: 12, wrong: 5 },
      { key: "risks", errorPct: 31, total: 16, wrong: 5 },
      { key: "signs", errorPct: 25, total: 8, wrong: 2 },
      { key: "mistakes", errorPct: 17, total: 12, wrong: 2 },
      { key: "cases", errorPct: 14, total: 14, wrong: 2 },
      { key: "ppe", errorPct: 10, total: 10, wrong: 1 },
      { key: "video", errorPct: 5, total: 10, wrong: 0 }
    ];

    // Агрегация слабых мест по результатам тестов работников (topicStats)
    function computeWeakTopics(accounts, filterProfId = "all") {
      const sums = {};
      WEAK_TOPIC_ORDER.forEach((k) => {
        sums[k] = { total: 0, wrong: 0 };
      });
      const list = (accounts || []).filter((w) => {
        if (filterProfId && filterProfId !== "all") return w.profId === filterProfId;
        return true;
      });
      list.forEach((w) => {
        const prog = typeof getAccountProgress === "function" ? getAccountProgress(w.id) : null;
        const ts = prog && prog.topicStats && typeof prog.topicStats === "object" ? prog.topicStats : null;
        if (!ts) return;
        const profKeys = filterProfId && filterProfId !== "all" ? [filterProfId] : Object.keys(ts);
        profKeys.forEach((pid) => {
          const profStats = ts[pid];
          if (!profStats || typeof profStats !== "object") return;
          WEAK_TOPIC_ORDER.forEach((topicKey) => {
            const entry = profStats[topicKey];
            if (!entry) return;
            sums[topicKey].total += Number(entry.total) || 0;
            sums[topicKey].wrong += Number(entry.wrong) || 0;
          });
        });
      });

      const realTopics = WEAK_TOPIC_ORDER
        .filter((k) => sums[k].total > 0)
        .map((k) => ({
          key: k,
          label: WEAK_TOPIC_LABELS[k],
          total: sums[k].total,
          wrong: sums[k].wrong,
          errorPct: Math.round((sums[k].wrong / sums[k].total) * 100)
        }))
        .sort((a, b) => b.errorPct - a.errorPct || b.wrong - a.wrong);

      if (!realTopics.length) {
        return {
          isDemo: true,
          topics: DEMO_WEAK_PROFILE.map((d) => ({
            ...d,
            label: WEAK_TOPIC_LABELS[d.key]
          }))
        };
      }
      return { isDemo: false, topics: realTopics };
    }

    let fiveMinVariantOffset = 0;
    let fiveMinWeakMode = false;
    let currentFiveMinPlainText = "";

    function buildFiveMinuteText(prof, risk, mistake, ppeA, ppeB, q1, q2, weakBannerText) {
      const lines = [`ПЯТИМИНУТКА БЕЗОПАСНОСТИ (${prof.title}, ${prof.iotNumber})`];
      if (weakBannerText) lines.push(weakBannerText);
      lines.push(
        `1. Тема дня (ключевой риск): ${risk}`,
        `2. Разбор ошибки: ${mistake.action} -> Последствие: ${mistake.consequence}`,
        `3. Проверить СИЗ перед сменой: ${ppeA}; ${ppeB}`,
        `4. Вопрос 1: ${q1.question} (Ответ: ${q1.options[q1.correctIndex]})`,
        `5. Вопрос 2: ${q2.question} (Ответ: ${q2.options[q2.correctIndex]})`
      );
      return lines.join("\n");
    }

    function renderFiveMinBriefing(options = {}) {
      if (!fiveMinProfSelect || !fiveMinCard) return;
      if (typeof options.weakMode === "boolean") fiveMinWeakMode = options.weakMode;
      const prof = data.professions.find((p) => p.id === fiveMinProfSelect.value) || data.professions[0];
      if (!prof) return;

      let rIdx = fiveMinVariantOffset % prof.risks.length;
      let mIdx = fiveMinVariantOffset % prof.mistakes.length;
      let q1 = prof.quiz[(fiveMinVariantOffset * 2) % prof.quiz.length];
      let q2 = prof.quiz[(fiveMinVariantOffset * 2 + 1) % prof.quiz.length];
      let weakBannerHtml = "";
      let weakBannerText = "";

      if (fiveMinWeakMode) {
        const workers = loadAccounts().filter((w) => getAccountRole(w) === "worker");
        const weakData = computeWeakTopics(workers, prof.id);
        const topWeak = weakData.topics[0];
        if (topWeak) {
          const topicQuestions = prof.quiz.filter((q) => q.topic === topWeak.key);
          const pool = topicQuestions.length >= 2 ? topicQuestions : prof.quiz;
          q1 = pool[(fiveMinVariantOffset * 2) % pool.length];
          q2 = pool[(fiveMinVariantOffset * 2 + 1) % pool.length];
          if (topWeak.key === "emergency" && prof.emergencies && prof.emergencies.length) {
            const em = prof.emergencies[fiveMinVariantOffset % prof.emergencies.length];
            rIdx = prof.risks.findIndex((r) => /авар|пожар|газ|ток|ожог|взрыв|разнос/i.test(r));
            if (rIdx < 0) rIdx = 0;
            if (em && em.cause) {
              // Направляем внимание на реальную причину ЧС
            }
          } else if (topWeak.key === "ppe") {
            const ppeRiskIdx = prof.risks.findIndex((r) => /сиз|ожог|глаз|каск|щиток|респиратор|костюм/i.test(r));
            if (ppeRiskIdx >= 0) rIdx = ppeRiskIdx;
          } else if (topWeak.key === "signs") {
            const signRiskIdx = prof.risks.findIndex((r) => /loto|бирк|знак|сигнал|блокир/i.test(r));
            if (signRiskIdx >= 0) rIdx = signRiskIdx;
          }
          const demoTag = weakData.isDemo ? " (демо-статистика)" : ` (${topWeak.errorPct}% ошибок)`;
          weakBannerText = `Собрано по аналитике ошибок бригады: блок «${topWeak.label}»${demoTag}`;
          weakBannerHtml = `<div class="five-min-weak-banner">&#127919; Собрано по аналитике ошибок бригады: блок <strong>«${esc(topWeak.label)}»</strong>${weakData.isDemo ? " <span class=\"muted\">(демо-статистика)</span>" : ` <strong>(${topWeak.errorPct}% ошибок)</strong>`}</div>`;
        }
      }

      if (fiveMinWeakBtn) {
        fiveMinWeakBtn.classList.toggle("is-active", fiveMinWeakMode);
      }

      const risk = prof.risks[rIdx];
      const mistake = prof.mistakes[mIdx];
      const ppeA = prof.ppe[0] || "";
      const ppeB = prof.ppe[1] || prof.ppe[0] || "";

      currentFiveMinPlainText = buildFiveMinuteText(prof, risk, mistake, ppeA, ppeB, q1, q2, weakBannerText);

      fiveMinCard.innerHTML = `
        ${weakBannerHtml}
        <div><strong>Профессия:</strong> ${esc(prof.title)} (${esc(prof.iotNumber)})</div>
        <div><strong>1. Тема дня (риск):</strong> ${esc(risk)}</div>
        <div><strong>2. Частая ошибка:</strong> ${esc(mistake.action)} &rarr; <em>${esc(mistake.consequence)}</em></div>
        <div><strong>3. Проверить СИЗ сегодня:</strong> ${esc(ppeA)}; ${esc(ppeB)}</div>
        <div class="five-min-q">
          <strong>4. Контрольный вопрос 1:</strong> ${esc(q1.question)}
          <details style="margin-top:4px;"><summary class="link-btn">Показать ответ</summary><div style="margin-top:3px; color:var(--success); font-weight:700;">${esc(q1.options[q1.correctIndex])}</div></details>
        </div>
        <div class="five-min-q">
          <strong>5. Контрольный вопрос 2:</strong> ${esc(q2.question)}
          <details style="margin-top:4px;"><summary class="link-btn">Показать ответ</summary><div style="margin-top:3px; color:var(--success); font-weight:700;">${esc(q2.options[q2.correctIndex])}</div></details>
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
        renderFiveMinBriefing({ weakMode: false });
      });
    }
    if (fiveMinWeakBtn) {
      fiveMinWeakBtn.addEventListener("click", () => {
        fiveMinVariantOffset = fiveMinWeakMode ? fiveMinVariantOffset + 1 : 0;
        renderFiveMinBriefing({ weakMode: true });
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

    let teamFilterSpec = "all";
    let teamFilterStatus = "all";
    let teamSearchQuery = "";
    let teamFilterOwnerKey = "";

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
                  <span class="team-metric-lbl">Знаки и LOTO</span>
                  <span class="team-pill ${st.signsTrainerPassed ? "is-ok" : "is-bad"}">${st.signsTrainerPassed ? "Пройден" : "Не пройден"}</span>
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
            const openAcc = document.getElementById("openAccountBtn");
            if (openAcc) openAcc.click();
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

        <div id="teamWeakTopicsWrap"></div>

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

      function renderTeamWeakTopics(filterProfId) {
        const weakWrap = document.getElementById("teamWeakTopicsWrap");
        if (!weakWrap) return;
        const weakData = computeWeakTopics(allWorkers, filterProfId);
        const top3 = weakData.topics.slice(0, 3);
        const targetProf = filterProfId && filterProfId !== "all" ? filterProfId : profObj.id;
        weakWrap.innerHTML = `
          <div class="weak-topics-card">
            <div class="weak-topics-head">
              <div>
                <strong>&#128202; Слабые места бригады (Топ-3 по ошибкам)</strong>
                <div class="weak-topics-sub">
                  ${weakData.isDemo ? "Демо-статистика (обновится после первых экзаменов бригады)" : "Агрегировано по тестам работников выбранного участка"}
                </div>
              </div>
              <button type="button" id="teamWeakFiveMinBtn" class="btn btn-primary-sm">&#9889; Провести 5-минутку по слабой теме &rarr;</button>
            </div>
            <div class="weak-topics-bars">
              ${top3
                .map((t) => {
                  const sev = t.errorPct >= 35 ? "is-high" : t.errorPct >= 20 ? "is-mid" : "is-low";
                  const statText = weakData.isDemo ? `${t.errorPct}% ошибок` : `${t.errorPct}% (${t.wrong}/${t.total})`;
                  return `
                    <div class="weak-topic-row">
                      <div class="weak-topic-meta">
                        <span class="weak-topic-name">${esc(t.label)}</span>
                        <span class="weak-topic-pct mono ${sev}">${statText}</span>
                      </div>
                      <div class="weak-topic-track">
                        <div class="weak-topic-fill ${sev}" style="width: ${Math.max(4, Math.min(100, t.errorPct))}%"></div>
                      </div>
                    </div>
                  `;
                })
                .join("")}
            </div>
          </div>
        `;
        const weakBtn = document.getElementById("teamWeakFiveMinBtn");
        if (weakBtn) {
          weakBtn.addEventListener("click", () => {
            if (teamMonitorDialog && teamMonitorDialog.open) teamMonitorDialog.close();
            openMasterModal("guide", { weakMode: true, profId: targetProf });
            const box = masterPaneGuide ? masterPaneGuide.querySelector(".five-min-box") : null;
            if (box) box.scrollIntoView({ behavior: "smooth", block: "start" });
          });
        }
      }

      renderTeamWeakTopics(teamFilterSpec);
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
          renderTeamWeakTopics(teamFilterSpec);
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

    function openMasterModal(preferredTab = "guide", opts = {}) {
      const acc = typeof getActiveAccount === "function" ? getActiveAccount() : null;
      const curProf = getCurrentProfession();
      const targetProfId = opts.profId || (curProf ? curProf.id : acc && acc.profId ? acc.profId : "");
      if (targetProfId && fiveMinProfSelect) fiveMinProfSelect.value = targetProfId;
      fiveMinVariantOffset = 0;
      renderFiveMinBriefing({ weakMode: Boolean(opts.weakMode) });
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
    if (closeMasterBtn && masterDialog) closeMasterBtn.addEventListener("click", () => masterDialog.close());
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

    return { renderFiveMinBriefing, renderMasterTeamPane, openMasterModal, openTeamMonitorModal, resetTeamFilters };
  };
})();
