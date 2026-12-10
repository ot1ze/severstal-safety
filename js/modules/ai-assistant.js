// Модуль: встроенный ИИ-помощник (виджет справа снизу) с поиском по базе знаний портала
// Общается с российским Сбер GigaChat через Supabase Edge Function (работает в РФ без VPN),
// а при отсутствии сети работает в локальном режиме и находит нужные разделы прямо на сайте.

(function () {
  window.OTModules = window.OTModules || {};

  // =========================================================================
  // АДРЕС ИИ-ПОСРЕДНИКА (Supabase Edge Function -> Сбер GigaChat API, РФ без VPN)
  // =========================================================================
  const DEFAULT_PROXY_URL = "https://tciamdbjtowgszhtpmxv.supabase.co/functions/v1/ai-proxy";
  const STORAGE_URL_KEY = "severstal_ai_proxy_url";

  // Частые служебные слова и приветствия, которые не должны запускать поиск по инструкциям
  const STOP_WORDS = new Set([
    "как", "что", "где", "кто", "при", "для", "или", "под", "над", "без", "про",
    "это", "вот", "мне", "мой", "моя", "наш", "ваш", "есть", "надо", "нужно",
    "если", "когда", "какие", "какой", "какая", "почему", "зачем", "сколько",
    "можно", "нельзя", "скажите", "подскажи", "подскажите", "расскажи",
    "расскажите", "помоги", "помогите", "найди", "найти", "информация", "сайте",
    "привет", "здравствуй", "здравствуйте", "добрый", "день", "вечер", "утро",
    "спасибо", "благодарю", "пока", "хорошо", "понятно", "ясно", "ок", "ладно",
    "реши", "задачу", "посчитай", "сколько", "будет", "ты", "вы", "тебя", "такой"
  ]);

  // Ключевые слова для быстрого выбора нужного PDF-индекса по вопросу пользователя
  const PROF_KEYWORDS = {
    steelmaker: ["сталев", "конвертер", "подручн", "разливк", "плавк", "фурм", "ковш", "кислород"],
    roller: ["вальцов", "прокат", "пга", "полос", "рулон", "клеть", "валк", "стан"],
    mechanic: ["слесар", "ремонт", "гпм", "кран", "строп", "таль", "редуктор", "лебедк"],
    blast_furnace: ["горнов", "домен", "чугун", "летк", "шлак", "желоб", "литей"],
    electrician: ["электр", "напряж", "щит", "кабел", "заземл", "рубильн", "ток", "трансформатор", "узо", "щитов"],
    belaz: ["белаз", "самосвал", "водител", "карьер", "отвал", "шин", "колес", "рулев", "тормоз", "атц"]
  };

  const ALL_PROF_IDS = Object.keys(PROF_KEYWORDS);

  window.OTModules.initAiAssistant = function initAiAssistant({
    data,
    esc,
    getCurrentProfession,
    isAdminSession,
    openProfession,
    openSafetySectionTab,
    openGlossaryWithTerm,
    openSosModal,
    openPdfDoc
  }) {
    let knowledgeIndex = null;
    const pdfIndexCache = new Map();
    let chatHistory = [];
    let isSending = false;
    let isOpen = false;
    let hasGreeted = false;

    function isAdmin() {
      return typeof isAdminSession === "function" && Boolean(isAdminSession());
    }

    function normalizeUrl(raw) {
      let cleaned = String(raw || "").trim().replace(/\/+$/, "");
      if (cleaned && !/^https?:\/\//i.test(cleaned)) {
        cleaned = "https://" + cleaned;
      }
      return cleaned;
    }

    // Читаем адрес посредника: сначала из DEFAULT_PROXY_URL, иначе из настроек админа
    function getProxyUrl() {
      const hardcoded = normalizeUrl(DEFAULT_PROXY_URL);
      if (hardcoded) return hardcoded;
      try {
        return normalizeUrl(localStorage.getItem(STORAGE_URL_KEY));
      } catch {
        return "";
      }
    }

    function saveProxyUrl(url) {
      if (!isAdmin()) return;
      const cleaned = normalizeUrl(url);
      try {
        if (cleaned) localStorage.setItem(STORAGE_URL_KEY, cleaned);
        else localStorage.removeItem(STORAGE_URL_KEY);
      } catch {}
      updateConnectionBadge();
    }

    // -----------------------------------------------------------------------
    // 1. СБОР БАЗЫ ЗНАНИЙ САЙТА (из window.SAFETY_DATA)
    // -----------------------------------------------------------------------
    function buildKnowledgeIndex() {
      const entries = [];
      if (!data) return entries;

      // Профессии и все их разделы
      (data.professions || []).forEach((p) => {
        entries.push({
          profId: p.id,
          badge: `${p.title} · Обзор`,
          btnLabel: `${p.title}`,
          title: `${p.title} (${p.department})`,
          text: `${p.description || ""} Номер ИОТ: ${p.iotNumber || "—"}.`,
          action: () => openProfession(p, "video")
        });

        if (p.ppe && p.ppe.length) {
          entries.push({
            profId: p.id,
            badge: `${p.title} · СИЗ`,
            btnLabel: `${p.title}: СИЗ`,
            title: `Обязательные СИЗ (${p.title})`,
            text: p.ppe.join("; "),
            action: () => openProfession(p, "ppe")
          });
        }

        (p.ppeConsequences || []).forEach((d) => {
          entries.push({
            profId: p.id,
            badge: `${p.title} · СИЗ`,
            btnLabel: `${p.title}: СИЗ`,
            title: `СИЗ «${d.item}» — если не надеть`,
            text: d.consequence || "",
            action: () => openProfession(p, "ppe")
          });
        });

        if (p.risks && p.risks.length) {
          entries.push({
            profId: p.id,
            badge: `${p.title} · Риски`,
            btnLabel: `${p.title}: Риски`,
            title: `Ключевые опасности (${p.title})`,
            text: p.risks.join("; "),
            action: () => openProfession(p, "risks")
          });
        }

        if (p.forbidden && p.forbidden.length) {
          entries.push({
            profId: p.id,
            badge: `${p.title} · Запреты`,
            btnLabel: `${p.title}: Запреты`,
            title: `Категорически запрещено (${p.title})`,
            text: p.forbidden.join("; "),
            action: () => openProfession(p, "risks")
          });
        }

        (p.mistakes || []).forEach((m) => {
          entries.push({
            profId: p.id,
            badge: `${p.title} · Ошибки`,
            btnLabel: `${p.title}: Ошибки`,
            title: `Типовая ошибка: ${m.action}`,
            text: `Последствие: ${m.consequence}`,
            action: () => openProfession(p, "mistakes")
          });
        });

        (p.emergencies || []).forEach((ec) => {
          entries.push({
            profId: p.id,
            badge: `${p.title} · Аварии и ЧС`,
            btnLabel: `${p.title}: ЧС`,
            title: ec.title,
            text: `${ec.cause ? `Причина: ${ec.cause}. ` : ""}Действия: ${(ec.steps || []).join(" ")}`,
            action: () => openProfession(p, "emergency")
          });
        });

        if (p.checklist && p.checklist.length) {
          entries.push({
            profId: p.id,
            badge: `${p.title} · Чек-лист`,
            btnLabel: `${p.title}: Чек-лист`,
            title: `Чек-лист перед сменой (${p.title})`,
            text: p.checklist.join("; "),
            action: () => openProfession(p, "checklist")
          });
        }
      });

      // Виды инструктажей
      (data.briefingTypes || []).forEach((b) => {
        entries.push({
          profId: null,
          badge: "Виды инструктажей",
          btnLabel: "Виды инструктажей",
          title: `${b.name} инструктаж`,
          text: `Периодичность: ${b.period}. Проводит: ${b.instructor}. ${b.desc}`,
          action: null
        });
      });

      // SOS: телефоны и первая помощь
      if (data.sosGuide) {
        if (data.sosGuide.phones && data.sosGuide.phones.length) {
          entries.push({
            profId: null,
            badge: "SOS · Телефоны",
            btnLabel: "Открыть SOS",
            title: "Экстренные телефоны ЧерМК и 112",
            text: data.sosGuide.phones.map((ph) => `${ph.name}: ${ph.number}`).join("; "),
            action: () => openSosModal && openSosModal()
          });
        }
        (data.sosGuide.cards || []).forEach((fa) => {
          entries.push({
            profId: null,
            badge: "SOS · Первая помощь",
            btnLabel: "SOS: Первая помощь",
            title: fa.title,
            text: (fa.steps || []).join(" "),
            action: () => openSosModal && openSosModal()
          });
        });
      }

      // Стандарты: трубы, сигналы, LOTO, БПСЖ
      if (data.safetyStandards) {
        (data.safetyStandards.pipes || []).forEach((pipe) => {
          entries.push({
            profId: null,
            badge: "Знаки и трубы",
            btnLabel: "Знаки и трубы",
            title: `Трубопровод: ${pipe.name}`,
            text: `${pipe.meaning}. ${pipe.rule}`,
            action: () => openSafetySectionTab && openSafetySectionTab("signs")
          });
        });

        (data.safetyStandards.signals || []).forEach((sig) => {
          entries.push({
            profId: null,
            badge: "Сигналы в цеху",
            btnLabel: "Сигналы в цеху",
            title: sig.title,
            text: sig.action,
            action: () => openSafetySectionTab && openSafetySectionTab("signs")
          });
        });

        if (data.safetyStandards.lotoSteps && data.safetyStandards.lotoSteps.length) {
          entries.push({
            profId: null,
            badge: "Бирочная система (LOTO)",
            btnLabel: "Раздел LOTO",
            title: "Шаги бирочной системы (LOTO)",
            text: data.safetyStandards.lotoSteps
              .map((st) => `Шаг ${st.num} (${st.title}): ${st.desc}`)
              .join(" "),
            action: () => openSafetySectionTab && openSafetySectionTab("loto")
          });
        }

        (data.safetyStandards.bpszhRules || []).forEach((rule) => {
          entries.push({
            profId: null,
            badge: `БПСЖ · ${rule.tag}`,
            btnLabel: "Правила БПСЖ",
            title: `БПСЖ ${rule.num}: ${rule.title}`,
            text: `${rule.rule} (${rule.profs})`,
            action: () => openSafetySectionTab && openSafetySectionTab("bpszh")
          });
        });
      }

      // Глоссарий терминов
      (data.glossary || []).forEach((g) => {
        entries.push({
          profId: null,
          badge: "Глоссарий",
          btnLabel: `Глоссарий: ${g.term}`,
          title: g.term,
          text: g.desc,
          action: () => openGlossaryWithTerm && openGlossaryWithTerm(g.term)
        });
      });

      // Подготавливаем нижний регистр один раз для быстрого поиска
      entries.forEach((e) => {
        e._haystack = `${e.badge} ${e.title} ${e.text}`.toLowerCase();
        e._titleLow = `${e.badge} ${e.title}`.toLowerCase();
      });

      return entries;
    }

    // Разбиваем вопрос на значимые слова и корни для нечёткого поиска по русским окончаниям
    function extractQueryTokens(query) {
      const cleaned = String(query || "")
        .toLowerCase()
        .replace(/[^a-zа-яё0-9.-]+/gi, " ")
        .trim();
      const rawWords = cleaned.split(/\s+/).filter((w) => {
        if (STOP_WORDS.has(w)) return false;
        // Одиночные цифры (вроде "3" в "3 + 3 * 3") не используем для поиска по инструкциям
        if (/^\d$/.test(w)) return false;
        return w.length >= 2;
      });
      return rawWords.map((w) => {
        // Простая обрезка русских окончаний для слов от 5 букв (например, "сталевару" -> "сталев")
        const stem = w.length >= 7 ? w.slice(0, -2) : w.length >= 5 ? w.slice(0, -1) : w;
        return { word: w, stem };
      });
    }

    // Ищем самые подходящие фрагменты базы знаний под вопрос пользователя
    function findRelevantEntries(query, limit = 7) {
      if (!knowledgeIndex) knowledgeIndex = buildKnowledgeIndex();
      const tokens = extractQueryTokens(query);
      const curProf = typeof getCurrentProfession === "function" ? getCurrentProfession() : null;

      if (!tokens.length) return [];

      const scored = [];
      for (const entry of knowledgeIndex) {
        let score = 0;
        let matchedWords = 0;
        for (const { word, stem } of tokens) {
          if (entry._titleLow.includes(word)) {
            score += 6;
            matchedWords += 1;
          } else if (stem.length >= 4 && entry._titleLow.includes(stem)) {
            score += 4;
            matchedWords += 1;
          } else if (entry._haystack.includes(word)) {
            score += 3;
            matchedWords += 1;
          } else if (stem.length >= 4 && entry._haystack.includes(stem)) {
            score += 2;
            matchedWords += 1;
          }
        }
        if (matchedWords === 0) continue;
        score += (matchedWords - 1) * 4;
        // Небольшой приоритет текущей открытой профессии, если уже есть совпадения
        if (curProf && entry.profId === curProf.id) {
          score += 2;
        }
        scored.push({ entry: { ...entry, _score: score, _matchedWords: matchedWords }, score });
      }

      scored.sort((a, b) => b.score - a.score);
      return scored.slice(0, limit).map((s) => s.entry);
    }

    // -----------------------------------------------------------------------
    // 1.5. ЛЕНИВАЯ ЗАГРУЗКА И ПОИСК ПО ОФИЦИАЛЬНЫМ PDF-ИНСТРУКЦИЯМ (15 ИОТ)
    // -----------------------------------------------------------------------
    function detectTargetProfIds(query) {
      const low = String(query || "").toLowerCase();
      const detected = [];
      for (const profId of ALL_PROF_IDS) {
        if (PROF_KEYWORDS[profId].some((kw) => low.includes(kw))) {
          detected.push(profId);
        }
      }
      return detected;
    }

    // Подгружает лёгкий JSON-индекс конкретной профессии один раз и кэширует в памяти
    async function loadPdfIndex(profId) {
      if (pdfIndexCache.has(profId)) return pdfIndexCache.get(profId);
      try {
        const res = await fetch(`js/data/pdf-index/${profId}.json`, { cache: "force-cache" });
        if (!res.ok) {
          pdfIndexCache.set(profId, null);
          return null;
        }
        const json = await res.json();
        const docs = Array.isArray(json.docs) ? json.docs : [];
        const chunks = Array.isArray(json.chunks)
          ? json.chunks.map((c) => ({
              docIdx: c[0],
              page: c[1],
              text: c[2],
              _low: String(c[2] || "").toLowerCase()
            }))
          : [];
        const parsed = { profId, docs, chunks };
        pdfIndexCache.set(profId, parsed);
        return parsed;
      } catch {
        return null;
      }
    }

    // Ищет самые точные фрагменты внутри уже загруженных PDF-индексов
    function scorePdfIndexes(indexes, tokens, curProfId, limit = 5) {
      if (!tokens.length) return [];
      const scored = [];

      for (const idx of indexes) {
        if (!idx || !idx.chunks.length) continue;
        for (const ch of idx.chunks) {
          let score = 0;
          let distinctMatched = 0;

          for (const { word, stem } of tokens) {
            if (ch._low.includes(word)) {
              score += /^\d/.test(word) ? 8 : 5;
              distinctMatched += 1;
            } else if (stem.length >= 3 && ch._low.includes(stem)) {
              score += 3;
              distinctMatched += 1;
            }
          }

          if (distinctMatched === 0) continue;
          // Большой бонус, если в одном абзаце совпали сразу несколько разных слов из вопроса
          score += (distinctMatched - 1) * 6;
          if (curProfId && idx.profId === curProfId) score += 2;

          const doc = idx.docs[ch.docIdx];
          if (!doc) continue;

          scored.push({
            score,
            distinctMatched,
            entry: {
              profId: idx.profId,
              isPdf: true,
              pdfPage: ch.page,
              _score: score,
              _matchedWords: distinctMatched,
              badge: `PDF · ${doc.t} · стр. ${ch.page}`,
              btnLabel: `${doc.t.split(" ").slice(0, 3).join(" ")} (стр. ${ch.page})`,
              title: `${doc.t}, стр. ${ch.page}`,
              text: ch.text,
              action: openPdfDoc ? () => openPdfDoc(doc.t, doc.f, ch.page) : null
            }
          });
        }
      }

      scored.sort((a, b) => b.score - a.score);

      // Не берём подряд несколько одинаковых страниц одного документа, чтобы дать больше пользы
      const picked = [];
      const usedPages = new Set();
      for (const item of scored) {
        const key = `${item.entry.title}`;
        if (usedPages.has(key)) continue;
        usedPages.add(key);
        picked.push(item.entry);
        if (picked.length >= limit) break;
      }
      return picked;
    }

    async function findRelevantPdfEntries(query, limit = 5) {
      const tokens = extractQueryTokens(query);
      if (!tokens.length) return [];

      const curProf = typeof getCurrentProfession === "function" ? getCurrentProfession() : null;
      const curProfId = curProf ? curProf.id : null;
      const detected = detectTargetProfIds(query);

      // Сначала определяем приоритетные профессии, чтобы не качать лишние файлы
      let firstWaveIds;
      if (detected.length) {
        firstWaveIds = detected;
      } else if (curProfId) {
        firstWaveIds = [curProfId];
      } else {
        firstWaveIds = ALL_PROF_IDS;
      }

      const firstIndexes = await Promise.all(firstWaveIds.map((id) => loadPdfIndex(id)));
      let results = scorePdfIndexes(firstIndexes, tokens, curProfId, limit);

      // Если искали только в текущей профессии и совпадений мало — расширяем поиск на все PDF
      if (results.length < 2 && firstWaveIds.length < ALL_PROF_IDS.length) {
        const restIds = ALL_PROF_IDS.filter((id) => !firstWaveIds.includes(id));
        const restIndexes = await Promise.all(restIds.map((id) => loadPdfIndex(id)));
        results = scorePdfIndexes([...firstIndexes, ...restIndexes], tokens, curProfId, limit);
      }

      return results;
    }

    // Оставляем под ответом ИИ ТОЛЬКО те кнопки-источники, которые реально относятся к ответу
    function filterSourcesForReply(matchedPdf, matchedSite, replyText) {
      const replyLow = String(replyText || "").toLowerCase();
      const picked = [];

      // 1. PDF-кнопки: показываем, если в ответе упомянута эта страница, ИЛИ совпало >= 2 слов из вопроса и ответ по теме ИОТ
      for (const pdf of matchedPdf) {
        const pageMentioned =
          pdf.pdfPage &&
          new RegExp(`(?:стр\\.?|страниц[а-я]*)\\s*${pdf.pdfPage}\\b`, "i").test(replyLow);
        const strongMatch = (pdf._matchedWords || 0) >= 2 && (pdf._score || 0) >= 12;
        const replyMentionsDoc =
          replyLow.includes("иот") ||
          replyLow.includes("инструкц") ||
          replyLow.includes("карт") ||
          (pdf.btnLabel && replyLow.includes(pdf.btnLabel.split(" ")[0].toLowerCase()));

        if (pageMentioned || (strongMatch && replyMentionsDoc)) {
          picked.push(pdf);
        }
        if (picked.length >= 2) break;
      }

      // 2. Кнопки разделов сайта: показываем только при уверенном совпадении с вопросом и ответом
      for (const site of matchedSite) {
        const strongSite = (site._score || 0) >= 6;
        const titleWords = extractQueryTokens(`${site.badge} ${site.title}`);
        const mentionedInReply = titleWords.some(
          ({ stem }) => stem.length >= 4 && replyLow.includes(stem)
        );
        if (strongSite && mentionedInReply) {
          picked.push(site);
        }
        if (picked.length >= 3) break;
      }

      return picked;
    }

    // -----------------------------------------------------------------------
    // 2. СОЗДАНИЕ ИНТЕРФЕЙСА ВИДЖЕТА (HTML в DOM)
    // -----------------------------------------------------------------------
    const fabBtn = document.createElement("button");
    fabBtn.type = "button";
    fabBtn.id = "aiAssistantFab";
    fabBtn.className = "ai-fab";
    fabBtn.setAttribute("aria-expanded", "false");
    fabBtn.setAttribute("aria-controls", "aiAssistantPanel");
    fabBtn.setAttribute("aria-label", "Открыть виртуальный помощник портала по охране труда");
    fabBtn.innerHTML = `
      <svg class="ai-fab-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>
        <path d="M9.5 9.5h.01"/><path d="M14.5 9.5h.01"/>
        <path d="M9 13c.8.8 2 1.2 3 1.2s2.2-.4 3-1.2"/>
      </svg>
      <span class="ai-fab-label">Помощник ОТ</span>
      <span class="ai-fab-dot" aria-hidden="true"></span>
    `;

    const panel = document.createElement("section");
    panel.id = "aiAssistantPanel";
    panel.className = "ai-chat-panel";
    panel.setAttribute("role", "dialog");
    panel.setAttribute("aria-labelledby", "aiChatTitle");
    panel.hidden = true;
    panel.innerHTML = `
      <div class="ai-chat-header">
        <div class="ai-chat-title-wrap">
          <div class="ai-chat-avatar" aria-hidden="true">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <path d="M12 2a4 4 0 0 1 4 4v2h2a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2h2V6a4 4 0 0 1 4-4z"/>
              <circle cx="9.5" cy="14" r="1"/><circle cx="14.5" cy="14" r="1"/>
            </svg>
          </div>
          <div class="ai-chat-title-text">
            <h2 id="aiChatTitle" class="ai-chat-title">Виртуальный помощник портала по ОТ</h2>
            <p class="ai-chat-status" id="aiChatStatus">
              <span class="ai-status-dot" id="aiStatusDot" aria-hidden="true"></span>
              <span id="aiStatusText">Помощник на базе ИИ GigaChat</span>
            </p>
          </div>
        </div>
        <div class="ai-chat-header-actions">
          <button type="button" id="aiConfigToggleBtn" class="ai-icon-btn" title="Настройки сервера ИИ (только администратор)" aria-label="Настроить сервер ИИ" hidden>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <circle cx="12" cy="12" r="3"/>
              <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.6.85 1 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/>
            </svg>
          </button>
          <button type="button" id="aiExpandBtn" class="ai-icon-btn ai-expand-btn" title="Развернуть окно" aria-label="Развернуть окно помощника" aria-pressed="false">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <polyline points="15 3 21 3 21 9"/><polyline points="9 21 3 21 3 15"/>
              <line x1="21" y1="3" x2="14" y2="10"/><line x1="3" y1="21" x2="10" y2="14"/>
            </svg>
          </button>
          <button type="button" id="aiClearBtn" class="ai-icon-btn" title="Очистить историю чата" aria-label="Очистить историю">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <polyline points="3 6 5 6 21 6"/>
              <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/>
              <path d="M10 11v6"/><path d="M14 11v6"/>
            </svg>
          </button>
          <button type="button" id="aiCloseBtn" class="ai-icon-btn" title="Свернуть помощника (Esc)" aria-label="Закрыть помощника">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>
            </svg>
          </button>
        </div>
      </div>

      <div id="aiConfigBar" class="ai-config-bar" hidden>
        <label for="aiProxyUrlInput">Адрес ИИ-посредника (Supabase Edge Function):</label>
        <div class="ai-config-row">
          <input type="url" id="aiProxyUrlInput" class="ai-config-input" placeholder="https://проект.supabase.co/functions/v1/ai-proxy">
          <button type="button" id="aiProxySaveBtn" class="ai-config-save">Сохранить</button>
        </div>
        <p class="ai-config-hint">
          Чтобы бот работал у всех посетителей сайта, вставьте этот же адрес в <code>DEFAULT_PROXY_URL</code> в файле <code>js/modules/ai-assistant.js</code>.
        </p>
      </div>

      <div id="aiChatMessages" class="ai-chat-messages" aria-live="polite" aria-relevant="additions"></div>

      <form id="aiChatForm" class="ai-chat-form">
        <label for="aiChatInput" class="ai-visually-hidden">Ваш вопрос по охране труда</label>
        <textarea
          id="aiChatInput"
          class="ai-chat-input"
          rows="1"
          maxlength="1200"
          placeholder="Задайте вопрос по ОТ..."
        ></textarea>
        <button type="submit" id="aiSendBtn" class="ai-send-btn" aria-label="Отправить сообщение">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <line x1="22" y1="2" x2="11" y2="13"/>
            <polygon points="22 2 15 22 11 13 2 9 22 2"/>
          </svg>
        </button>
      </form>
    `;

    document.body.appendChild(fabBtn);
    document.body.appendChild(panel);

    const messagesEl = panel.querySelector("#aiChatMessages");
    const formEl = panel.querySelector("#aiChatForm");
    const inputEl = panel.querySelector("#aiChatInput");
    const sendBtn = panel.querySelector("#aiSendBtn");
    const closeBtn = panel.querySelector("#aiCloseBtn");
    const expandBtn = panel.querySelector("#aiExpandBtn");
    const clearBtn = panel.querySelector("#aiClearBtn");
    const configToggleBtn = panel.querySelector("#aiConfigToggleBtn");
    const configBar = panel.querySelector("#aiConfigBar");
    const proxyUrlInput = panel.querySelector("#aiProxyUrlInput");
    const proxySaveBtn = panel.querySelector("#aiProxySaveBtn");
    const statusDot = panel.querySelector("#aiStatusDot");
    const statusText = panel.querySelector("#aiStatusText");

    // -----------------------------------------------------------------------
    // 3. ОФОРМЛЕНИЕ СООБЩЕНИЙ И СТАТУСА
    // -----------------------------------------------------------------------
    function syncAdminAccess() {
      const admin = isAdmin();
      configToggleBtn.hidden = !admin;
      if (!admin) configBar.hidden = true;
    }

    function updateConnectionBadge() {
      const hasUrl = Boolean(getProxyUrl());
      const online = navigator.onLine !== false;

      if (hasUrl && online) {
        statusDot.classList.remove("is-local");
        statusText.textContent = "Помощник на базе ИИ GigaChat";
        fabBtn.dataset.status = "online";
      } else if (!online) {
        statusDot.classList.add("is-local");
        statusText.textContent = "Офлайн-режим · локальный поиск";
        fabBtn.dataset.status = "offline";
      } else {
        statusDot.classList.add("is-local");
        statusText.textContent = "Локальный поиск по порталу";
        fabBtn.dataset.status = "offline";
      }
    }

    // Безопасное и красивое форматирование ответа от ИИ (сначала экранируем весь HTML!)
    function formatRichText(rawText) {
      let cleaned = String(rawText || "").trim();
      // Убираем технические теги контекста вроде [S5], [PDF-1], [PDF-1, стр. 146], если модель их повторила
      cleaned = cleaned
        .replace(/\s*\[(?:PDF-\d+|S\d+)(?:,\s*([^\]]+))?\]/gi, (_, extra) => (extra ? ` (${extra.trim()})` : ""))
        .replace(/\s+\./g, ".");

      const safe = esc(cleaned);
      const lines = safe.split(/\r?\n/);

      function applyInlineFormatting(str) {
        return (
          str
            // Жирный текст **...**
            .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
            // Курсив *...* (только когда внутри не пробелы по краям)
            .replace(/(^|[\s(«"'—–-])\*([^*\s][^*]*?[^*\s]|[^*\s])\*(?=[\s.,:;!?»"')—–-]|$)/g, "$1<em>$2</em>")
            // Моноширинный `код`
            .replace(/`([^`]+)`/g, "<code>$1</code>")
            // Подчищаем случайные одиночные незакрытые звёздочки **
            .replace(/\*\*/g, "")
        );
      }

      let html = "";
      let listType = null; // "ul" | "ol" | null

      function closeList() {
        if (listType) {
          html += `</${listType}>`;
          listType = null;
        }
      }

      for (const rawLine of lines) {
        const trimmed = rawLine.trim();
        if (!trimmed) {
          closeList();
          continue;
        }

        // 1. Заголовки Markdown (### Заголовок)
        if (/^#{1,4}\s+/.test(trimmed)) {
          closeList();
          const headText = trimmed.replace(/^#{1,4}\s+/, "").replace(/\*\*/g, "");
          html += `<div class="ai-msg-subhead">${applyInlineFormatting(headText)}</div>`;
          continue;
        }

        // 2. Блоки предупреждений и SOS (строки с ⚠️ или 🚨)
        if (/^(?:⚠️|⚠|🚨)\s*/.test(trimmed)) {
          closeList();
          const isSos = trimmed.startsWith("🚨");
          const calloutCls = isSos ? "ai-callout ai-callout-sos" : "ai-callout ai-callout-warn";
          html += `<div class="${calloutCls}">${applyInlineFormatting(trimmed)}</div>`;
          continue;
        }

        // 3. Строка-подзаголовок (например «**Основные правила:**» или «- **Основные правила:**»)
        const withoutBullet = trimmed.replace(/^([-•*]|\d+\.)\s+/, "");
        const isHeadingLine =
          /^\*\*[^*]{3,90}:\*\*$/.test(withoutBullet) ||
          (/^\*\*[^*]{3,90}\*\*:$/.test(withoutBullet));
        if (isHeadingLine) {
          closeList();
          const cleanHead = withoutBullet.replace(/\*\*/g, "");
          html += `<div class="ai-msg-subhead">${cleanHead}</div>`;
          continue;
        }

        // 4. Нумерованный список (1. ... 2. ...)
        if (/^\d+\.\s+/.test(trimmed)) {
          if (listType !== "ol") {
            closeList();
            html += '<ol class="ai-list-ol">';
            listType = "ol";
          }
          const itemText = trimmed.replace(/^\d+\.\s+/, "");
          html += `<li>${applyInlineFormatting(itemText)}</li>`;
          continue;
        }

        // 5. Маркированный список (- / • / *)
        if (/^[-•*]\s+/.test(trimmed)) {
          if (listType !== "ul") {
            closeList();
            html += '<ul class="ai-list-ul">';
            listType = "ul";
          }
          const itemText = trimmed.replace(/^[-•*]\s+/, "");
          html += `<li>${applyInlineFormatting(itemText)}</li>`;
          continue;
        }

        // 6. Обычный абзац
        closeList();
        html += `<p>${applyInlineFormatting(trimmed)}</p>`;
      }

      closeList();
      return html || `<p>${safe}</p>`;
    }

    function scrollToBottom() {
      messagesEl.scrollTop = messagesEl.scrollHeight;
    }

    // Добавляем сообщение в ленту чата
    function appendMessage(role, text, { sources = [], isError = false } = {}) {
      const bubble = document.createElement("div");
      bubble.className = `ai-msg ${role === "user" ? "ai-msg-user" : "ai-msg-bot"}${
        isError ? " ai-msg-error" : ""
      }`;

      if (role === "user") {
        bubble.textContent = text;
      } else {
        bubble.innerHTML = formatRichText(text);

        // Добавляем до 3 уникальных кнопок быстрого перехода к разделам сайта
        const seenLabels = new Set();
        const uniqueSources = [];
        for (const src of sources) {
          if (!src || !src.action || !src.btnLabel) continue;
          if (seenLabels.has(src.btnLabel)) continue;
          seenLabels.add(src.btnLabel);
          uniqueSources.push(src);
          if (uniqueSources.length >= 3) break;
        }

        if (uniqueSources.length) {
          const srcWrap = document.createElement("div");
          srcWrap.className = "ai-sources";
          uniqueSources.forEach((src) => {
            const btn = document.createElement("button");
            btn.type = "button";
            btn.className = `ai-source-btn${src.isPdf ? " ai-source-pdf" : ""}`;
            btn.textContent = src.isPdf ? `📄 ${src.btnLabel}` : `↗ ${src.btnLabel}`;
            btn.addEventListener("click", () => {
              src.action();
              // На узких экранах сворачиваем чат, чтобы сразу видеть открытый раздел
              if (window.innerWidth <= 768) toggleChat(false);
            });
            srcWrap.appendChild(btn);
          });
          bubble.appendChild(srcWrap);
        }
      }

      messagesEl.appendChild(bubble);
      scrollToBottom();
      return bubble;
    }

    function showTypingIndicator() {
      const el = document.createElement("div");
      el.className = "ai-typing";
      el.setAttribute("role", "progressbar");
      el.setAttribute("aria-label", "ИИ-помощник формирует ответ");
      el.innerHTML =
        '<span class="ai-typing-dot"></span><span class="ai-typing-dot"></span><span class="ai-typing-dot"></span>';
      messagesEl.appendChild(el);
      scrollToBottom();
      return el;
    }

    function showGreeting() {
      messagesEl.innerHTML = "";
      chatHistory = [];
      const curProf = typeof getCurrentProfession === "function" ? getCurrentProfession() : null;
      const profNote = curProf
        ? `\nСейчас у вас открыта профессия **${curProf.title}** — можно спрашивать прямо по ней или по любому другому разделу.`
        : "";
      appendMessage(
        "bot",
        `Привет! Я **Виртуальный помощник портала по ОТ** на базе ИИ GigaChat.${profNote}\nСпросите меня про СИЗ, опасности, действия при ЧС, LOTO, правила БПСЖ, экстренные телефоны или **конкретные пункты из PDF-инструкций ИОТ** — я найду ответ и дам прямую ссылку на раздел или страницу документа.`
      );
      hasGreeted = true;
    }

    // Локальный ответ, если нет сети или пока не подключён Cloudflare Worker
    function buildLocalFallbackReply(query, matched, reason) {
      if (!matched.length) {
        return (
          `${reason}\n\nПо запросу «${query}» в базе портала точных совпадений не нашлось. ` +
          "Попробуйте переформулировать вопрос (например: *СИЗ сталевара*, *ожог*, *газ*, *LOTO*, *SOS*) или воспользуйтесь глобальным поиском (`Ctrl+K`)."
        );
      }

      const lines = [reason, "", "Вот что удалось найти в материалах сайта:"];
      matched.slice(0, 3).forEach((m) => {
        const shortText = m.text.length > 220 ? m.text.slice(0, 217) + "..." : m.text;
        lines.push(`- **${m.title}** (${m.badge}): ${shortText}`);
      });
      return lines.join("\n");
    }

    // -----------------------------------------------------------------------
    // 4. ОТПРАВКА ВОПРОСА В CLOUDFLARE WORKER (GEMINI API)
    // -----------------------------------------------------------------------
    async function handleUserQuestion(rawQuestion) {
      const question = String(rawQuestion || "").trim();
      if (!question || isSending) return;

      isSending = true;
      sendBtn.disabled = true;
      inputEl.value = "";
      autoResizeInput();

      appendMessage("user", question);

      // Показываем индикатор сразу, пока идёт поиск по сайту, PDF-инструкциям и запрос к ИИ
      const typingEl = showTypingIndicator();

      // 1. Находим релевантные разделы на сайте и точные выдержки в официальных PDF-инструкциях
      const matchedSite = findRelevantEntries(question, 5);
      const matchedPdf = await findRelevantPdfEntries(question, 5);
      const combinedSources = [...matchedPdf.slice(0, 2), ...matchedSite.slice(0, 2)];

      const contextBlocks = [];
      if (matchedSite.length) {
        contextBlocks.push(
          "=== Краткие разделы сайта ===\n" +
            matchedSite.map((m) => `• (${m.badge}) ${m.title}: ${m.text}`).join("\n")
        );
      }
      if (matchedPdf.length) {
        contextBlocks.push(
          "=== Выдержки из официальных PDF-инструкций ИОТ ===\n" +
            matchedPdf.map((m) => `• (${m.badge}): ${m.text}`).join("\n")
        );
      }
      const contextText = contextBlocks.join("\n\n");

      const curProf = typeof getCurrentProfession === "function" ? getCurrentProfession() : null;
      const proxyUrl = getProxyUrl();

      // 2. Если офлайн или посредник ещё не настроен — отвечаем локально без падения
      if (navigator.onLine === false) {
        typingEl.remove();
        const localText = buildLocalFallbackReply(
          question,
          [...matchedSite, ...matchedPdf],
          "**Офлайн-режим:** нет связи с интернетом, поэтому отвечаю напрямую по локальной базе портала."
        );
        appendMessage("bot", localText, { sources: combinedSources });
        isSending = false;
        sendBtn.disabled = false;
        return;
      }

      if (!proxyUrl) {
        typingEl.remove();
        const localText = buildLocalFallbackReply(
          question,
          [...matchedSite, ...matchedPdf],
          "**Сервер ИИ пока не подключён.** Показываю результаты локального поиска по порталу и PDF:"
        );
        appendMessage("bot", localText, { sources: combinedSources });
        isSending = false;
        sendBtn.disabled = false;
        return;
      }

      // 3. Отправляем запрос к нашему серверу-посреднику с таймаутом 40 сек
      const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
      const timeoutId = controller ? setTimeout(() => controller.abort(), 40000) : null;

      try {
        const res = await fetch(proxyUrl, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          signal: controller ? controller.signal : undefined,
          body: JSON.stringify({
            message: question,
            context: contextText,
            currentProfession: curProf ? curProf.title : "",
            history: chatHistory.slice(-6)
          })
        });

        const payload = await res.json().catch(() => ({}));
        typingEl.remove();

        if (!res.ok || !payload.reply) {
          const errText =
            payload.error || `Не удалось связаться с сервером ИИ (код ${res.status}).`;
          appendMessage("bot", errText, { sources: combinedSources, isError: true });
        } else {
          chatHistory.push({ role: "user", text: question });
          chatHistory.push({ role: "model", text: payload.reply });
          if (chatHistory.length > 10) chatHistory = chatHistory.slice(-10);

          const relevantSources = filterSourcesForReply(matchedPdf, matchedSite, payload.reply);
          appendMessage("bot", payload.reply, { sources: relevantSources });
        }
      } catch (err) {
        typingEl.remove();
        const isTimeout = err && err.name === "AbortError";
        const allMatched = [...matchedSite, ...matchedPdf];
        const fallback = buildLocalFallbackReply(
          question,
          allMatched,
          isTimeout
            ? "Сервер ИИ отвечает слишком долго. Показываю результаты локального поиска по порталу:"
            : "Не удалось подключиться к серверу ИИ. Показываю результаты локального поиска по порталу:"
        );
        appendMessage("bot", fallback, { sources: combinedSources, isError: !allMatched.length });
      } finally {
        if (timeoutId) clearTimeout(timeoutId);
        isSending = false;
        sendBtn.disabled = false;
        focusInputOnDesktop();
      }
    }

    // -----------------------------------------------------------------------
    // 5. УПРАВЛЕНИЕ ОКНОМ И СОБЫТИЯМИ
    // -----------------------------------------------------------------------
    // На телефонах и планшетах не вызываем inputEl.focus() автоматически, чтобы клавиатура не перекрывала чат
    function focusInputOnDesktop() {
      const isTouchOrSmall =
        window.matchMedia("(max-width: 820px)").matches ||
        window.matchMedia("(pointer: coarse)").matches;
      if (!isTouchOrSmall) inputEl.focus();
    }

    function autoResizeInput() {
      inputEl.style.height = "auto";
      inputEl.style.height = Math.min(inputEl.scrollHeight, 110) + "px";
    }

    function toggleChat(forceState) {
      const next = typeof forceState === "boolean" ? forceState : !isOpen;
      isOpen = next;
      panel.hidden = !next;
      fabBtn.setAttribute("aria-expanded", String(next));

      if (next) {
        syncAdminAccess();
        updateConnectionBadge();
        if (!hasGreeted) showGreeting();
        setTimeout(() => focusInputOnDesktop(), 40);
      } else {
        fabBtn.focus();
      }
    }

    fabBtn.addEventListener("click", () => toggleChat());
    closeBtn.addEventListener("click", () => toggleChat(false));
    if (expandBtn) {
      const EXPAND_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="15 3 21 3 21 9"/><polyline points="9 21 3 21 3 15"/><line x1="21" y1="3" x2="14" y2="10"/><line x1="3" y1="21" x2="10" y2="14"/></svg>';
      const SHRINK_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="4 14 10 14 10 20"/><polyline points="20 10 14 10 14 4"/><line x1="14" y1="10" x2="21" y2="3"/><line x1="3" y1="21" x2="10" y2="14"/></svg>';
      expandBtn.addEventListener("click", () => {
        const expanded = panel.classList.toggle("is-expanded");
        expandBtn.setAttribute("aria-pressed", String(expanded));
        expandBtn.title = expanded ? "Свернуть окно" : "Развернуть окно";
        expandBtn.setAttribute("aria-label", expanded ? "Свернуть окно помощника" : "Развернуть окно помощника");
        expandBtn.innerHTML = expanded ? SHRINK_SVG : EXPAND_SVG;
      });
    }
    clearBtn.addEventListener("click", () => {
      showGreeting();
      focusInputOnDesktop();
    });

    configToggleBtn.addEventListener("click", () => {
      if (!isAdmin()) return;
      const willOpen = configBar.hidden;
      configBar.hidden = !willOpen;
      if (willOpen) {
        proxyUrlInput.value = getProxyUrl();
        proxyUrlInput.focus();
      }
    });

    proxySaveBtn.addEventListener("click", () => {
      const val = proxyUrlInput.value.trim();
      saveProxyUrl(val);
      configBar.hidden = true;
      appendMessage(
        "bot",
        val
          ? `Адрес посредника сохранён: \`${val}\`. Теперь можно задавать вопросы ИИ!`
          : "Адрес посредника очищен. Бот переведён в локальный режим поиска по сайту."
      );
      focusInputOnDesktop();
    });

    formEl.addEventListener("submit", (e) => {
      e.preventDefault();
      handleUserQuestion(inputEl.value);
    });

    // Enter отправляет сообщение, Shift+Enter переносит строку
    inputEl.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && !e.shiftKey) {
        e.preventDefault();
        handleUserQuestion(inputEl.value);
      }
    });

    inputEl.addEventListener("input", autoResizeInput);

    // Закрытие окна по клавише Escape
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && isOpen) {
        e.preventDefault();
        toggleChat(false);
      }
    });

    window.addEventListener("online", updateConnectionBadge);
    window.addEventListener("offline", updateConnectionBadge);
    syncAdminAccess();
    updateConnectionBadge();

    return {
      openAiAssistant: () => toggleChat(true),
      closeAiAssistant: () => toggleChat(false),
      refreshAiAdminUI: syncAdminAccess,
      preloadPdfIndex: (profId) => (profId ? loadPdfIndex(profId) : Promise.resolve(null))
    };
  };
})();
