// Модуль: «Охота на риски» (фото, сжатие, офлайн-очередь, CSV) и ленты Мастера/ОТиПБ на главной
(function () {
  window.OTModules = window.OTModules || {};

  window.OTModules.initHazards = function initHazards({
    data,
    esc,
    getTodayISO,
    showAppConfirm,
    getCurrentProfession,
    getActiveAccount,
    getAccountRole,
    isAccountApproved,
    isAdminSession,
    loadAccounts,
    computeAccountStatus,
    splitProfTitleRank,
    formatShortWorkerName,
    loadHazardReports,
    saveHazardReports,
    syncHazardsToCloud,
    hasPendingHazardsSync,
    syncAccountsFromCloud,
    openTeamMonitorModal,
    onHazardSubmitted
  }) {
    const hazardDialog = document.getElementById("hazardDialog");
    const closeHazardBtn = document.getElementById("closeHazardBtn");
    const openHazardFromRisksBtn = document.getElementById("openHazardFromRisksBtn");
    const hazardForm = document.getElementById("hazardForm");
    const hazardAreaSelect = document.getElementById("hazardAreaSelect");
    const hazardTypeSelect = document.getElementById("hazardTypeSelect");
    const hazardDescInput = document.getElementById("hazardDescInput");
    const hazardVoiceBtn = document.getElementById("hazardVoiceBtn");
    const hazardVoiceStatus = document.getElementById("hazardVoiceStatus");
    const hazardUrgentCheck = document.getElementById("hazardUrgentCheck");
    const hazardPhotoInput = document.getElementById("hazardPhotoInput");
    const hazardPhotoBtn = document.getElementById("hazardPhotoBtn");
    const hazardPhotoPreviewWrap = document.getElementById("hazardPhotoPreviewWrap");
    const hazardList = document.getElementById("hazardList");
    const hazardCountBadge = document.getElementById("hazardCountBadge");
    const clearHazardsBtn = document.getElementById("clearHazardsBtn");
    const heroHazardOpenAllBtn = document.getElementById("heroHazardOpenAllBtn");
    const heroHazardRefreshBtn = document.getElementById("heroHazardRefreshBtn");
    const heroDueRefreshBtn = document.getElementById("heroDueRefreshBtn");
    const heroDueOpenAllBtn = document.getElementById("heroDueOpenAllBtn");
    const hazardPhotoCountLbl = document.getElementById("hazardPhotoCountLbl");
    const imageZoomDialog = document.getElementById("imageZoomDialog");
    const zoomImage = document.getElementById("zoomImage");
    const zoomCaption = document.getElementById("zoomCaption");

    const MAX_HAZARD_PHOTOS = 5;
    let pendingHazardPhotos = [];
    let heroDueIdx = 0;
    let heroHazardIdx = 0;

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
            const tight = pendingHazardPhotos.length >= 3;
            const maxSide = tight ? 480 : 520;
            const quality = tight ? 0.6 : 0.65;
            const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
            const canvas = document.createElement("canvas");
            canvas.width = Math.max(1, Math.round(img.width * scale));
            canvas.height = Math.max(1, Math.round(img.height * scale));
            const ctx = canvas.getContext("2d");
            ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
            resolve(canvas.toDataURL("image/jpeg", quality));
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

    // Голосовой ввод для поля описания опасной ситуации (дописывает в конец, не затирая текст)
    if (
      hazardVoiceBtn &&
      hazardDescInput &&
      window.SAFETY_UTILS &&
      typeof window.SAFETY_UTILS.createVoiceInput === "function"
    ) {
      let hazardBaseText = "";
      const hazardVoice = window.SAFETY_UTILS.createVoiceInput({
        onStart: () => {
          hazardBaseText = hazardDescInput.value.trim();
          hazardVoiceBtn.classList.add("is-recording");
          hazardVoiceBtn.setAttribute("aria-pressed", "true");
          hazardVoiceBtn.textContent = "⏹ Стоп";
          if (hazardVoiceStatus) {
            hazardVoiceStatus.textContent = "Слушаю... говорите описание риска";
            hazardVoiceStatus.classList.remove("is-error");
            hazardVoiceStatus.hidden = false;
          }
        },
        onInterim: (text) => {
          hazardDescInput.value = hazardBaseText ? `${hazardBaseText} ${text}` : text;
        },
        onFinal: (text) => {
          hazardDescInput.value = hazardBaseText ? `${hazardBaseText} ${text}` : text;
          hazardBaseText = hazardDescInput.value.trim();
        },
        onEnd: () => {
          hazardVoiceBtn.classList.remove("is-recording");
          hazardVoiceBtn.setAttribute("aria-pressed", "false");
          hazardVoiceBtn.textContent = "🎤 Продиктовать";
          if (hazardVoiceStatus && !hazardVoiceStatus.classList.contains("is-error")) {
            hazardVoiceStatus.hidden = true;
          }
        },
        onError: (msg) => {
          if (hazardVoiceStatus) {
            hazardVoiceStatus.textContent = msg;
            hazardVoiceStatus.classList.add("is-error");
            hazardVoiceStatus.hidden = false;
          }
        }
      });

      if (hazardVoice) {
        hazardVoiceBtn.hidden = false;
        hazardVoiceBtn.addEventListener("click", () => hazardVoice.start());
      }
    }

    if (hazardAreaSelect) {
      hazardAreaSelect.innerHTML =
        data.professions.map((p) => `<option value="${p.department} (${p.title})">${p.department} (${p.title})</option>`).join("") +
        '<option value="Общезаводская территория / проходы">Общезаводская территория / проходы</option>';
    }

    function openHazardZoom(photoSrc, caption) {
      if (!imageZoomDialog || !zoomImage) return;
      zoomImage.src = photoSrc;
      if (zoomCaption) zoomCaption.textContent = caption || "Фото нарушения";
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
        resBtn.addEventListener("click", async () => {
          const all = loadHazardReports();
          const target = all.find((x) => x.id === item.id);
          if (target) {
            target.resolved = true;
            target.updatedAt = Date.now();
            saveHazardReports(all);
            renderHazardReports();
            renderHeroHazardsFeed();
            await syncHazardsToCloud(all);
            renderHazardReports();
            renderHeroHazardsFeed();
          }
        });
      }
      const delBtn = card.querySelector(".hazard-del-btn");
      if (delBtn) {
        delBtn.addEventListener("click", async () => {
          const all = loadHazardReports().filter((x) => x.id !== item.id);
          saveHazardReports(all);
          renderHazardReports();
          renderHeroHazardsFeed();
          await syncHazardsToCloud(all, { deletedId: item.id });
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
      const currentProfession = getCurrentProfession();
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

    if (heroHazardOpenAllBtn) heroHazardOpenAllBtn.addEventListener("click", openHazardModal);
    if (heroHazardRefreshBtn) heroHazardRefreshBtn.addEventListener("click", () => refreshHeroManagerFeeds(heroHazardRefreshBtn));
    if (heroDueRefreshBtn) heroDueRefreshBtn.addEventListener("click", () => refreshHeroManagerFeeds(heroDueRefreshBtn));

    if (hazardForm) {
      hazardForm.addEventListener("submit", (e) => {
        e.preventDefault();
        const desc = hazardDescInput.value.trim();
        if (!desc) return;
        const acc = getActiveAccount();
        const matchedProf = data.professions.find((p) => hazardAreaSelect && hazardAreaSelect.value.includes(p.department));
        const hazardUnionCheck = document.getElementById("hazardUnionCheck");
        const list = loadHazardReports();
        const nowTs = Date.now();
        list.unshift({
          id: "hz_" + nowTs + "_" + Math.random().toString(36).slice(2, 6),
          createdAt: nowTs,
          updatedAt: nowTs,
          area: hazardAreaSelect.value,
          profId: matchedProf ? matchedProf.id : "",
          type: hazardTypeSelect.value,
          desc,
          photos: [...pendingHazardPhotos],
          urgent: Boolean(hazardUrgentCheck && hazardUrgentCheck.checked),
          unionCopy: Boolean(hazardUnionCheck && hazardUnionCheck.checked),
          resolved: false,
          author: acc ? formatShortWorkerName(acc.fullName) : "Работник (гость)",
          date: new Date(nowTs).toLocaleString("ru-RU", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })
        });
        saveHazardReports(list);
        if (typeof onHazardSubmitted === "function") onHazardSubmitted();
        hazardDescInput.value = "";
        if (hazardUrgentCheck) hazardUrgentCheck.checked = false;
        if (hazardUnionCheck) hazardUnionCheck.checked = false;
        clearHazardPhoto();
        renderHazardReports();
        renderHeroHazardsFeed();
        syncHazardsToCloud(list).then(() => {
          renderHazardReports();
          renderHeroHazardsFeed();
        });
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
        renderHazardReports();
        renderHeroHazardsFeed();
        await syncHazardsToCloud([], { forceReplace: true });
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

    return {
      renderHeroDueWorkers,
      renderHeroHazardsFeed,
      renderHazardReports,
      openHazardModal,
      refreshHeroManagerFeeds
    };
  };
})();
