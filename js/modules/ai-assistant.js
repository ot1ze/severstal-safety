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
    "реши", "задачу", "посчитай", "будет", "ты", "вы", "тебя", "такой", "делать"
  ]);

  // Общие слова из заголовков, которые слишком часто встречаются в ответах ИИ и не должны срабатывать в fallback-фильтре
  const TITLE_STOP_WORDS = new Set([
    "сталев", "вальцов", "слесар", "горнов", "электр", "белаз", "водител",
    "опасн", "обязат", "правил", "действ", "работ", "инструкц", "раздел",
    "ошибк", "авари", "риск", "запрет", "обзор", "ситуац", "случа", "требован",
    "безопасн", "труд", "охран", "смен", "поряд", "типов", "ключев", "основн"
  ]);

  // Точные регулярные выражения с проверкой границ слова для определения целевой профессии
  // Исключают ложные подстрочные совпадения вроде «протокол» (ток), «остановить»/«дистанция» (стан), «машина» (шин)
  const PROF_PATTERNS = {
    steelmaker: /(?:^|[^а-яёa-z])(?:сталев[а-яё]*|конвертер[а-яё]*|подручн[а-яё]*|цвкс(?:$|[^а-яё])|сталевоз[а-яё]*|шлаковоз[а-яё]*|млфк(?:$|[^а-яё])|bobcat|пневмопочт[а-яё]*|мпк(?:$|[^а-яё]))/i,
    roller: /(?:^|[^а-яёa-z])(?:вальцов[а-яё]*|прокат[а-яё]*|пга(?:$|[^а-яё])|полос[а-яё]*|рулон[а-яё]*|клет[иьяе][а-яё]*|валк[а-яё]*|штрипс[а-яё]*|бурежк[а-яё]*|тэса(?:$|[^а-яё])|вчс(?:$|[^а-яё])|шок(?:$|[^а-яё])|прокатного\s+стан[а-яё]*|прокатн[а-яё]*\s+стан[а-яё]*|летуч[а-яё]*\s+пил[а-яё]*)/i,
    mechanic: /(?:^|[^а-яёa-z])(?:слесар[а-яё]*|гпм(?:$|[^а-яё])|мостов[а-яё]*\s+кран[а-яё]*|строп[а-яё]*|тал[иьей](?:$|[^а-яё])|редуктор[а-яё]*|лебедк[а-яё]*|тупиков[а-яё]*\s+упор[а-яё]*)/i,
    blast_furnace: /(?:^|[^а-яёa-z])(?:горнов[а-яё]*|домен[а-яё]*|чугун[а-яё]*|летк[а-яё]*|желоб[а-яё]*|жёлоб[а-яё]*|литей[а-яё]*|мвчл(?:$|[^а-яё])|мзчл(?:$|[^а-яё])|миксеровоз[а-яё]*|кадп(?:$|[^а-яё])|цпч(?:$|[^а-яё]))/i,
    electrician: /(?:^|[^а-яёa-z])(?:ток[ауеом]?(?:$|[^а-яё])|электроток[а-яё]*|напряж[а-яё]*|электр(?:омон|ик|оустан|оинстр|одуг|ощит|одвиг|отехн|оцеп|оснаб)[а-яё]*|заземл[а-яё]*|электрощит[а-яё]*|щитов[а-яё]*|рубильн[а-яё]*|кабел[а-яё]*|мегаом[а-яё]*|узо(?:$|[^а-яё])|трансформатор[а-яё]*|рэм(?:$|[^а-яё])|ктп(?:$|[^а-яё]))/i,
    belaz: /(?:^|[^а-яёa-z])(?:белаз[а-яё]*|самосвал[а-яё]*|водител[а-яё]*|карьер[а-яё]*|отвал[а-яё]*|шин[аыуеой]?(?:$|[^а-яё])|колес[а-яё]*|колёс[а-яё]*|рулев[а-яё]*|тормоз[а-яё]*|атц(?:$|[^а-яё])|кузов[а-яё]*|разнос[а-яё]*|сонливост[а-яё]*|ул\.?\s*западн[а-яё]*)/i
  };

  const ALL_PROF_IDS = Object.keys(PROF_PATTERNS);

  // Нормализация текста: нижний регистр, единая буква «е» вместо «ё» и замена подстрочных цифр в формулах (H₂→h2, O₂→o2, N₂→n2)
  function normalizeText(str) {
    return String(str || "")
      .toLowerCase()
      .replace(/ё/g, "е")
      .replace(/₀/g, "0")
      .replace(/₁/g, "1")
      .replace(/₂/g, "2")
      .replace(/₃/g, "3")
      .replace(/₄/g, "4");
  }

  // Мягкая обрезка русских окончаний для слов длиной от 5 символов
  function stemWord(w) {
    if (w.length >= 7) {
      // Приводим однокоренные слова на -ость/-остн- («скорость» ↔ «скоростной», «опасность» ↔ «опасный») к общей основе
      if (/(?:остн[а-я]*|ост[ьиюя]?)$/.test(w) && w.length >= 8) {
        const base = w.replace(/(?:остн[а-я]*|ост[ьиюя]?)$/, "");
        if (base.length >= 4) return base;
      }
      return w.slice(0, -2);
    }
    if (w.length >= 5) return w.slice(0, -1);
    return w;
  }

  // Разбивает текст на массив слов (сохраняя числа с запятой/точкой/дефисом вроде 0,42 или 56-56-70)
  function tokenizeText(str) {
    const cleaned = normalizeText(str)
      .replace(/[^a-zа-я0-9,.-]+/g, " ")
      .trim();
    if (!cleaned) return [];
    const raw = cleaned.split(/\s+/);
    const out = [];
    for (const part of raw) {
      const trimmed = part.replace(/^[.,-]+|[.,-]+$/g, "");
      if (!trimmed || trimmed.length < 2) continue;
      if (/^\d$/.test(trimmed)) continue;
      if (STOP_WORDS.has(trimmed)) continue;
      out.push(trimmed);
      // Если токен составной (например, «56-56-70» или «107-2-02-25»), добавляем и его части >= 2 символов
      if (/[.,-]/.test(trimmed)) {
        const subParts = trimmed.split(/[.,-]+/);
        for (const sp of subParts) {
          if (sp.length >= 2 && !/^\d$/.test(sp) && !STOP_WORDS.has(sp)) {
            out.push(sp);
          }
        }
      }
    }
    return out;
  }

  // Подготавливает частотную карту слов и стемов для BM25-поиска по документу
  function buildDocStats(text, titleText) {
    const tokens = tokenizeText(text);
    const tf = new Map();
    const stemTf = new Map();
    for (const w of tokens) {
      tf.set(w, (tf.get(w) || 0) + 1);
      if (w.length >= 4) {
        const st = stemWord(w);
        stemTf.set(st, (stemTf.get(st) || 0) + 1);
      }
    }
    const titleSet = new Set();
    if (titleText) {
      for (const w of tokenizeText(titleText)) {
        titleSet.add(w);
        if (w.length >= 4) titleSet.add(stemWord(w));
      }
    }
    return { tf, stemTf, titleSet, len: Math.max(tokens.length, 1) };
  }

  // Строит таблицу IDF (редкости слов) для коллекции документов
  function buildIdfTable(docs) {
    const N = docs.length;
    const df = new Map();
    let totalLen = 0;
    for (const d of docs) {
      totalLen += d._len;
      const seen = new Set();
      for (const w of d._tf.keys()) {
        if (!seen.has(w)) {
          seen.add(w);
          df.set(w, (df.get(w) || 0) + 1);
        }
      }
      for (const st of d._stemTf.keys()) {
        const key = "s:" + st;
        if (!seen.has(key)) {
          seen.add(key);
          df.set(key, (df.get(key) || 0) + 1);
        }
      }
    }
    const idf = new Map();
    for (const [term, count] of df.entries()) {
      idf.set(term, Math.log(1 + N / (1 + count)));
    }
    return { idf, avgdl: N ? totalLen / N : 1 };
  }

  // Вычисляет BM25-скор одного документа по токенам вопроса
  function computeBm25(doc, tokens, idf, avgdl) {
    const k1 = 1.2;
    const b = 0.75;
    const dlNorm = 1 - b + b * (doc._len / (avgdl || 1));
    let score = 0;
    let matchedWords = 0;

    for (const { word, stem } of tokens) {
      let tfVal = 0;
      let idfVal = 0;
      let matchWeight = 1.0;

      // 1. Точное совпадение слова (с границами слова, т.к. _tf хранит целые токены)
      if (doc._tf.has(word)) {
        tfVal = doc._tf.get(word);
        idfVal = idf.get(word) || 1.2;
        matchWeight = 1.0;
      } else if (word.length <= 4) {
        // Для коротких слов (<=4 букв) проверяем строго начало слова (чтобы «газ» не матчил «магазин», а «ток» — «протокол»)
        for (const [docWord, count] of doc._tf.entries()) {
          if (docWord.startsWith(word) && docWord.length <= word.length + 3) {
            tfVal += count;
          }
        }
        if (tfVal > 0) {
          idfVal = idf.get(word) || 1.1;
          matchWeight = 0.85;
        }
      } else if (stem.length >= 4 && doc._stemTf.has(stem)) {
        // 2. Совпадение по стему для слов от 5 букв
        tfVal = doc._stemTf.get(stem);
        idfVal = idf.get("s:" + stem) || 1.0;
        matchWeight = 0.75;
      }

      if (tfVal > 0) {
        matchedWords += 1;
        let termScore = idfVal * ((tfVal * (k1 + 1)) / (tfVal + k1 * dlNorm)) * matchWeight;
        // Числовые нормативы (0,42, 15, 56-56-70) имеют повышенную значимость
        if (/^\d/.test(word)) termScore *= 1.4;
        // Совпадение в заголовке/бейдже усиливает релевантность
        if (doc._titleSet && (doc._titleSet.has(word) || (stem.length >= 4 && doc._titleSet.has(stem)))) {
          termScore *= 1.55;
        }
        score += termScore;
      }
    }

    // Бонус за совпадение нескольких разных слов из вопроса в одном документе
    if (matchedWords > 1) {
      score *= 1 + (matchedWords - 1) * 0.25;
    }

    return { score, matchedWords };
  }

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
    let siteIdf = null;
    let siteAvgDl = 1;
    const pdfIndexCache = new Map();
    let chatHistory = [];
    let isSending = false;
    let isOpen = false;
    let hasGreeted = false;
    let webSearchEnabled = false;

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
    // 1. СБОР ПОЛНОЙ БАЗЫ ЗНАНИЙ САЙТА (из window.SAFETY_DATA) + BM25-ИНДЕКС
    // -----------------------------------------------------------------------
    function buildKnowledgeIndex() {
      const entries = [];
      if (!data) return entries;

      // Профессии и все их разделы (включая КББ, Изменения ИОТ и Тренажёр СИЗ)
      (data.professions || []).forEach((p) => {
        entries.push({
          profId: p.id,
          topicTag: "overview",
          badge: `${p.title} · Обзор`,
          btnLabel: `${p.title}`,
          title: `${p.title} (${p.department})`,
          text: `${p.description || ""} Номер ИОТ: ${p.iotNumber || "—"}.`,
          action: () => openProfession(p, "video")
        });

        if (p.ppe && p.ppe.length) {
          entries.push({
            profId: p.id,
            topicTag: "ppe",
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
            topicTag: "ppe",
            badge: `${p.title} · СИЗ`,
            btnLabel: `${p.title}: СИЗ`,
            title: `СИЗ «${d.item}» — последствия неприменения`,
            text: d.consequence || "",
            action: () => openProfession(p, "ppe")
          });
        });

        (p.ppeTrainer || []).forEach((tr) => {
          const trainerText = (tr.options || [])
            .map((o) => `${o.label}${o.correct ? " (Верно)" : ""}: ${o.note || ""}`)
            .join(" ");
          entries.push({
            profId: p.id,
            topicTag: "ppe",
            badge: `${p.title} · Тренажёр СИЗ`,
            btnLabel: `${p.title}: СИЗ`,
            title: `Тренажёр СИЗ: ${tr.title}`,
            text: trainerText,
            action: () => openProfession(p, "ppe")
          });
        });

        if (p.risks && p.risks.length) {
          entries.push({
            profId: p.id,
            topicTag: "risks",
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
            topicTag: "risks",
            badge: `${p.title} · Запреты`,
            btnLabel: `${p.title}: Запреты`,
            title: `Категорически запрещено (${p.title})`,
            text: p.forbidden.join("; "),
            action: () => openProfession(p, "risks")
          });
        }

        // Критические барьеры безопасности (КББ)
        if (p.kbbNote || (p.kbbChecklist && p.kbbChecklist.length)) {
          entries.push({
            profId: p.id,
            topicTag: "risks",
            badge: `${p.title} · КББ`,
            btnLabel: `${p.title}: КББ и риски`,
            title: `Критические барьеры безопасности КББ (${p.title})`,
            text: `${p.kbbNote || ""} ${(p.kbbChecklist || []).join("; ")}`.trim(),
            action: () => openProfession(p, "risks")
          });
        }

        // Изменения ИОТ (например, Изменения №1–5 к ИОТ БелАЗ)
        (p.docChanges || []).forEach((chg) => {
          entries.push({
            profId: p.id,
            topicTag: "docs",
            badge: `${p.title} · Изменения ИОТ`,
            btnLabel: `Изменения ИОТ (${p.title})`,
            title: `${chg.num} (${p.iotNumber || p.title})`,
            text: `${chg.summary || ""}${chg.status ? ` [${chg.status}]` : ""}`,
            action: () => openProfession(p, "docs")
          });
        });

        (p.mistakes || []).forEach((m) => {
          entries.push({
            profId: p.id,
            topicTag: "mistakes",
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
            topicTag: "emergency",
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
            topicTag: "checklist",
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
          topicTag: "overview",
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
            topicTag: "sos",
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
            topicTag: "sos",
            badge: "SOS · Первая помощь",
            btnLabel: "SOS: Первая помощь",
            title: fa.title,
            text: (fa.steps || []).join(" "),
            action: () => openSosModal && openSosModal()
          });
        });
      }

      // Стандарты: знаки ГОСТ, трубы, сигналы, LOTO, 10 смертельных рисков, БПСЖ, Стоп-право
      if (data.safetyStandards) {
        (data.safetyStandards.signs || []).forEach((sign) => {
          entries.push({
            profId: null,
            topicTag: "signs",
            badge: `Знаки безопасности · ${sign.code}`,
            btnLabel: "Знаки безопасности",
            title: `Знак ГОСТ: ${sign.title}`,
            text: sign.text || "",
            action: () => openSafetySectionTab && openSafetySectionTab("signs")
          });
        });

        (data.safetyStandards.pipes || []).forEach((pipe) => {
          entries.push({
            profId: null,
            topicTag: "signs",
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
            topicTag: "signs",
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
            topicTag: "loto",
            badge: "Бирочная система (LOTO)",
            btnLabel: "Раздел LOTO",
            title: "Шаги бирочной системы (LOTO)",
            text: data.safetyStandards.lotoSteps
              .map((st) => `Шаг ${st.num} (${st.title}): ${st.desc}`)
              .join(" "),
            action: () => openSafetySectionTab && openSafetySectionTab("loto")
          });
        }

        (data.safetyStandards.lotoProfExamples || []).forEach((ex) => {
          entries.push({
            profId: ex.profId || null,
            topicTag: "loto",
            badge: "Бирочная система (LOTO)",
            btnLabel: "Раздел LOTO",
            title: `LOTO: ${ex.title}`,
            text: ex.detail || "",
            action: () => openSafetySectionTab && openSafetySectionTab("loto", ex.profId || null)
          });
        });

        (data.safetyStandards.fatalRisksTop10 || []).forEach((fr) => {
          entries.push({
            profId: null,
            topicTag: "bpszh",
            badge: "10 смертельных рисков",
            btnLabel: "10 смертельных рисков",
            title: `Смертельный риск №${fr.num}: ${fr.title}`,
            text: fr.rule || "",
            action: () => openSafetySectionTab && openSafetySectionTab("bpszh")
          });
        });

        (data.safetyStandards.bpszhRules || []).forEach((rule) => {
          entries.push({
            profId: null,
            topicTag: "bpszh",
            badge: `БПСЖ · ${rule.tag}`,
            btnLabel: "Правила БПСЖ",
            title: `БПСЖ ${rule.num}: ${rule.title}`,
            text: `${rule.rule} (${rule.profs})`,
            action: () => openSafetySectionTab && openSafetySectionTab("bpszh")
          });
        });

        (data.safetyStandards.stopRightCases || []).forEach((sc) => {
          const correctOpt = (sc.options || [])[sc.correctIndex] || "";
          entries.push({
            profId: null,
            topicTag: "stop",
            badge: `Стоп-право · ${sc.profTag}`,
            btnLabel: "Кейсы «Стоп-право»",
            title: `Стоп-право (${sc.profTag})`,
            text: `${sc.question || ""} Верное действие: ${correctOpt}. ${sc.explanation || ""}`.trim(),
            action: () => openSafetySectionTab && openSafetySectionTab("loto")
          });
        });
      }

      // Глоссарий терминов
      (data.glossary || []).forEach((g) => {
        entries.push({
          profId: null,
          topicTag: "glossary",
          badge: "Глоссарий",
          btnLabel: `Глоссарий: ${g.term}`,
          title: g.term,
          text: g.desc,
          action: () => openGlossaryWithTerm && openGlossaryWithTerm(g.term)
        });
      });

      // Подготавливаем BM25-статистику один раз для быстрого и точного ранжирования
      entries.forEach((e) => {
        const titleCombined = `${e.badge} ${e.title}`;
        const fullCombined = `${titleCombined} ${e.text}`;
        const stats = buildDocStats(fullCombined, titleCombined);
        e._tf = stats.tf;
        e._stemTf = stats.stemTf;
        e._titleSet = stats.titleSet;
        e._len = stats.len;
      });

      const idfInfo = buildIdfTable(entries);
      siteIdf = idfInfo.idf;
      siteAvgDl = idfInfo.avgdl;

      return entries;
    }

    // Разбиваем вопрос на уникальные значимые слова и стемы
    function extractQueryTokens(query) {
      const words = tokenizeText(query);
      const seen = new Set();
      const result = [];
      for (const w of words) {
        if (seen.has(w)) continue;
        seen.add(w);
        result.push({ word: w, stem: stemWord(w) });
      }
      return result;
    }

    // Определяет целевые профессии по точным регулярным выражениям (без ложных подстрочных срабатываний)
    function detectTargetProfIds(query) {
      const text = String(query || "");
      const detected = [];
      for (const profId of ALL_PROF_IDS) {
        if (PROF_PATTERNS[profId].test(text)) {
          detected.push(profId);
        }
      }
      return detected;
    }

    // Ищем самые подходящие фрагменты базы знаний под вопрос пользователя (BM25 + строгая изоляция профессий)
    function findRelevantEntries(query, limit = 5, preDetectedProfs = null) {
      if (!knowledgeIndex) knowledgeIndex = buildKnowledgeIndex();
      const tokens = extractQueryTokens(query);
      if (!tokens.length) return [];

      const detectedProfs = Array.isArray(preDetectedProfs) ? preDetectedProfs : detectTargetProfIds(query);
      const curProf = typeof getCurrentProfession === "function" ? getCurrentProfession() : null;
      const curProfId = curProf ? curProf.id : null;

      const scored = [];
      for (const entry of knowledgeIndex) {
        // Строгая изоляция: если в вопросе явно указана профессия, записи ДРУГИХ профессий не попадают в выдачу
        if (detectedProfs.length > 0 && entry.profId !== null && !detectedProfs.includes(entry.profId)) {
          continue;
        }

        const { score: rawScore, matchedWords } = computeBm25(entry, tokens, siteIdf, siteAvgDl);
        if (matchedWords === 0) continue;

        let score = rawScore;
        // Приоритет открытой профессии даём только если в вопросе не указана другая профессия
        if (curProfId && entry.profId === curProfId && (detectedProfs.length === 0 || detectedProfs.includes(curProfId))) {
          score *= 1.15;
        }
        // Небольшой приоритет явно запрошенным профессиям
        if (detectedProfs.length > 0 && entry.profId && detectedProfs.includes(entry.profId)) {
          score *= 1.2;
        }

        scored.push({
          entry: { ...entry, _score: score, _matchedWords: matchedWords },
          score
        });
      }

      scored.sort((a, b) => b.score - a.score);
      return scored.slice(0, limit).map((s) => s.entry);
    }

    // -----------------------------------------------------------------------
    // 1.5. ЛЕНИВАЯ ЗАГРУЗКА И BM25-ПОИСК ПО ОФИЦИАЛЬНЫМ PDF-ИНСТРУКЦИЯМ (15 ИОТ)
    // -----------------------------------------------------------------------
    // Аккуратная короткая подпись PDF-кнопки без обрыва предлогов («Изменение №5 к ИОТ-141-09-23» -> «Изменение №5 ИОТ-141-09-23»)
    function formatPdfBtnLabel(docTitle, page) {
      const words = String(docTitle || "").trim().split(/\s+/).filter(Boolean);
      let take = Math.min(3, words.length);
      while (take < words.length && take < 5 && /^(?:к|по|и|в|на|от|из|для|с|со|№)$/i.test(words[take - 1])) {
        take += 1;
      }
      return `${words.slice(0, take).join(" ")} (стр. ${page})`;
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
          ? json.chunks.map((c) => {
              const docTitle = (docs[c[0]] && docs[c[0]].t) || "";
              const stats = buildDocStats(c[2], docTitle);
              return {
                docIdx: c[0],
                page: c[1],
                text: c[2],
                _tf: stats.tf,
                _stemTf: stats.stemTf,
                _titleSet: stats.titleSet,
                _len: stats.len
              };
            })
          : [];
        const idfInfo = buildIdfTable(chunks);
        const parsed = { profId, docs, chunks, idf: idfInfo.idf, avgdl: idfInfo.avgdl };
        pdfIndexCache.set(profId, parsed);
        return parsed;
      } catch {
        return null;
      }
    }

    // Ищет самые точные фрагменты внутри уже загруженных PDF-индексов с помощью BM25
    function scorePdfIndexes(indexes, tokens, curProfId, detectedProfs = [], limit = 5) {
      if (!tokens.length) return [];
      const scored = [];

      for (const idx of indexes) {
        if (!idx || !idx.chunks.length) continue;
        // Строгая изоляция: не оцениваем PDF других профессий, если в вопросе указана конкретная
        if (detectedProfs.length > 0 && !detectedProfs.includes(idx.profId)) continue;

        for (const ch of idx.chunks) {
          const { score: rawScore, matchedWords } = computeBm25(ch, tokens, idx.idf, idx.avgdl);
          if (matchedWords === 0) continue;

          let score = rawScore;
          if (curProfId && idx.profId === curProfId && (detectedProfs.length === 0 || detectedProfs.includes(curProfId))) {
            score *= 1.15;
          }

          const doc = idx.docs[ch.docIdx];
          if (!doc) continue;

          scored.push({
            score,
            matchedWords,
            entry: {
              profId: idx.profId,
              topicTag: "docs",
              isPdf: true,
              pdfPage: ch.page,
              _score: score,
              _matchedWords: matchedWords,
              badge: `PDF · ${doc.t} · стр. ${ch.page}`,
              btnLabel: formatPdfBtnLabel(doc.t, ch.page),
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

    async function findRelevantPdfEntries(query, limit = 5, preDetectedProfs = null, siteHints = []) {
      const tokens = extractQueryTokens(query);
      if (!tokens.length) return [];

      const curProf = typeof getCurrentProfession === "function" ? getCurrentProfession() : null;
      const curProfId = curProf ? curProf.id : null;
      const detected = Array.isArray(preDetectedProfs) ? preDetectedProfs : detectTargetProfIds(query);

      // Если профессия явно указана в вопросе — ищем СТРОГО в её PDF-индексах
      if (detected.length > 0) {
        const targetIndexes = await Promise.all(detected.map((id) => loadPdfIndex(id)));
        return scorePdfIndexes(targetIndexes, tokens, curProfId, detected, limit);
      }

      // Собираем приоритетные профессии: текущая открытая + профессии из топ-совпадений по базе сайта!
      // Это гарантирует, что редкий норматив другой профессии (например, «30 секунд кожух пилы» или «H2 в КББ»)
      // сразу подгрузит нужный PDF, даже если открыт другой специалист.
      const waveSet = new Set();
      if (curProfId) waveSet.add(curProfId);
      if (Array.isArray(siteHints)) {
        for (const sh of siteHints.slice(0, 3)) {
          if (sh && sh.profId) waveSet.add(sh.profId);
        }
      }

      const firstWaveIds = waveSet.size > 0 ? [...waveSet] : ALL_PROF_IDS;
      const firstIndexes = await Promise.all(firstWaveIds.map((id) => loadPdfIndex(id)));
      let results = scorePdfIndexes(firstIndexes, tokens, curProfId, [], limit);

      // Расширяем поиск на остальные PDF, если совпадений мало ИЛИ совпало меньше половины слов вопроса
      const bestMatched = results.length ? results[0]._matchedWords || 0 : 0;
      const needExpand =
        firstWaveIds.length < ALL_PROF_IDS.length &&
        (results.length < 2 || (tokens.length >= 2 && bestMatched < Math.min(2, tokens.length)));

      if (needExpand) {
        const restIds = ALL_PROF_IDS.filter((id) => !firstWaveIds.includes(id));
        const restIndexes = await Promise.all(restIds.map((id) => loadPdfIndex(id)));
        results = scorePdfIndexes([...firstIndexes, ...restIndexes], tokens, curProfId, [], limit);
      }

      return results;
    }

    // Определяет, является ли ответ бота отказом по оффтопу, сообщением об отсутствии данных или коротким приветствием (тогда 0 кнопок!)
    function isRefusalOrGreeting(replyText) {
      const low = normalizeText(replyText).trim();
      if (!low) return true;

      const refusalPhrases = [
        "по посторонним темам помочь не могу",
        "по бытовым и посторонним темам",
        "помощник только по охране труда",
        "помощник по охране труда, производству",
        "отвечаю только на вопросы по",
        "консультирую только по",
        "задайте вопрос про сиз",
        "задайте вопрос по инструкц",
        "задайте вопрос по охран",
        "задайте вопрос конкретно",
        "не относится к охране труда",
        "выходит за рамки охраны труда",
        "не входит в мои задачи",
        "не входит в мою компетенц",
        "по вопросам кулинарии",
        "сочинение стихов",
        "в загруженных инструкциях иот портала этой информации нет",
        "в инструкциях портала этой информации нет"
      ];
      if (refusalPhrases.some((ph) => low.includes(ph))) return true;

      // Общий шаблон отказа при коротком ответе
      if (
        low.length < 380 &&
        /(?:помочь не могу|не могу помочь|не помогу|не отвечаю|не консультирую)/.test(low)
      ) {
        return true;
      }

      // Короткое приветствие без фактов по ОТ
      if (
        low.length < 280 &&
        /^(здравствуйте|привет|добрый\s+(?:день|вечер)|доброе\s+утро)/.test(low) &&
        /(чем могу помочь|спросите про|задайте вопрос)/.test(low)
      ) {
        return true;
      }

      return false;
    }

    // Улучшенный fallback-фильтр на случай, если модель не вернула строку `SOURCES: ...`
    function filterSourcesFallback(matchedPdf, matchedSite, replyText, detectedProfs = []) {
      const replyLow = normalizeText(replyText);
      const replyTokens = new Set(tokenizeText(replyLow));
      const replyStems = new Set([...replyTokens].filter((w) => w.length >= 4).map(stemWord));
      const picked = [];

      const bestPdfScore = matchedPdf.length ? matchedPdf[0]._score || 0 : 0;
      const bestSiteScore = matchedSite.length ? matchedSite[0]._score || 0 : 0;

      // 1. PDF-кнопки: страница упомянута напрямую ИЛИ сильный относительный скор (>=65% от лучшего) + упоминание ИОТ
      for (const pdf of matchedPdf) {
        if (detectedProfs.length > 0 && pdf.profId && !detectedProfs.includes(pdf.profId)) continue;

        const pageMentioned =
          pdf.pdfPage &&
          new RegExp(`(?:стр\\.?|страниц[а-я]*)\\s*${pdf.pdfPage}(?:$|[^0-9])`, "i").test(replyLow);
        const strongRelative =
          bestPdfScore > 0 &&
          (pdf._score || 0) >= bestPdfScore * 0.65 &&
          (pdf._matchedWords || 0) >= 2 &&
          (pdf._score || 0) >= 4;
        const replyMentionsDoc =
          replyLow.includes("иот") ||
          replyLow.includes("инструкц") ||
          replyLow.includes("карт") ||
          (pdf.btnLabel && replyLow.includes(normalizeText(pdf.btnLabel.split(" ")[0])));

        if (pageMentioned || (strongRelative && replyMentionsDoc)) {
          picked.push(pdf);
        }
        if (picked.length >= 2) break;
      }

      // 2. Разделы сайта: требуем высокий относительный скор (>=65% от лучшего) и >=2 уникальных значимых слова в ответе
      for (const site of matchedSite) {
        if (detectedProfs.length > 0 && site.profId && !detectedProfs.includes(site.profId)) continue;
        if (bestSiteScore <= 0 || (site._score || 0) < bestSiteScore * 0.65 || (site._score || 0) < 3) {
          continue;
        }

        const candidateWords = extractQueryTokens(`${site.title} ${site.text.slice(0, 180)}`).filter(
          ({ word, stem }) => !TITLE_STOP_WORDS.has(word) && !TITLE_STOP_WORDS.has(stem)
        );
        let uniqueHits = 0;
        for (const { word, stem } of candidateWords) {
          if (replyTokens.has(word) || (stem.length >= 4 && replyStems.has(stem))) {
            uniqueHits += 1;
            if (uniqueHits >= 2) break;
          }
        }

        if (uniqueHits >= 2) {
          picked.push(site);
        }
        if (picked.length >= 3) break;
      }

      return picked.slice(0, 3);
    }

    // Разбирает ответ ИИ: вырезает техническую строку `SOURCES: ...` (даже в конце строки через пробел) и подбирает строго релевантные кнопки
    function parseReplyAndSources(rawReply, candidateSources, matchedPdf, matchedSite, detectedProfs = []) {
      let text = String(rawReply || "").trim();
      let parsedSourceSpec = null;

      // Ищем SOURCES / СОУТС / СОУРС / ИСТОЧНИКИ / СТАТУС / [[SRC: ...]] (включая [["SRC": 1]], в **жирном** или `коде`)
      const sourceTagRe =
        /(?:^|\r?\n|\s+)[*`_~]*(?:\[\[\s*["']?SRC["']?\s*:\s*([^\]]+)\]\]|(?:SOURCES?|ИСТОЧНИКИ?|СОУТС?|СОУРС|СТАТУС|STATUS)\s*:\s*(none|нет|пусто|0|-|—|[\d,\s\[\]]+))[*`_~]*\.?\s*(?=\r?\n|$)/gi;
      text = text
        .replace(sourceTagRe, (_, bracketVal, plainVal) => {
          parsedSourceSpec = String(bracketVal || plainVal || "").trim();
          return "";
        })
        .replace(/^\s*(?:СОУТС?|СОУРС|SOURCES?|СТАТУС|STATUS)\s*:\s*[^\r\n]*\r?\n?/gi, "")
        .replace(/\[\[\s*["']?SRC["']?\s*:[^\]]*\]\]/gi, "")
        .trim();

      // 1. Жёсткая защита: при отказе по оффтопу или приветствии НИКОГДА не показываем кнопки
      if (isRefusalOrGreeting(text)) {
        return { cleanReply: text, sources: [] };
      }

      // 2. Если модель вернула строку `SOURCES: ...`, используем строго её выбор
      if (parsedSourceSpec !== null) {
        if (/^(?:none|нет|пусто|0|-|—)$/i.test(parsedSourceSpec)) {
          return { cleanReply: text, sources: [] };
        }
        const nums = parsedSourceSpec.match(/\d+/g) || [];
        const usedIdx = new Set();
        const selected = [];
        for (const numStr of nums) {
          const idx = Number(numStr) - 1;
          if (!Number.isInteger(idx) || idx < 0 || idx >= candidateSources.length) continue;
          if (usedIdx.has(idx)) continue;
          usedIdx.add(idx);

          const src = candidateSources[idx];
          // Дополнительная страховка изоляции профессий
          if (detectedProfs.length > 0 && src.profId && !detectedProfs.includes(src.profId)) {
            continue;
          }
          selected.push(src);
          if (selected.length >= 3) break;
        }
        return { cleanReply: text, sources: selected };
      }

      // 3. Если модель забыла строку SOURCES — включаем строгий fallback-фильтр
      const fallbackSources = filterSourcesFallback(matchedPdf, matchedSite, text, detectedProfs);
      return { cleanReply: text, sources: fallbackSources };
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
              <span id="aiStatusText">На базе ИИ GigaChat</span>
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

      <div class="ai-mode-bar">
        <button
          type="button"
          id="aiWebSearchBtn"
          class="ai-web-toggle"
          role="switch"
          aria-checked="false"
          title="По стандарту нейросеть обращается исключительно к инструкциям и материалам портала. Включите поиск в интернете, чтобы искать законы РФ (ТК РФ, ГОСТы), информацию о производстве и сайтах ПАО «Северсталь»."
        >
          <svg class="ai-web-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <circle cx="12" cy="12" r="10"/>
            <line x1="2" y1="12" x2="22" y2="12"/>
            <path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/>
          </svg>
          <span>Поиск в интернете</span>
          <span class="ai-web-state" id="aiWebSearchState">Выкл</span>
        </button>
        <span class="ai-mode-hint" id="aiModeHint">По стандарту ИИ обращается только к инструкциям</span>
      </div>

      <div id="aiVoiceToast" class="ai-voice-toast" hidden role="status"></div>

      <form id="aiChatForm" class="ai-chat-form">
        <label for="aiChatInput" class="ai-visually-hidden">Ваш вопрос по охране труда</label>
        <textarea
          id="aiChatInput"
          class="ai-chat-input"
          rows="1"
          maxlength="1200"
          placeholder="Вопрос по ОТ..."
        ></textarea>
        <button
          type="button"
          id="aiVoiceBtn"
          class="ai-voice-btn"
          title="Голосовой ввод вопроса"
          aria-label="Надиктовать вопрос голосом"
          aria-pressed="false"
          hidden
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z"/>
            <path d="M19 10v2a7 7 0 0 1-14 0v-2"/>
            <line x1="12" y1="19" x2="12" y2="23"/>
            <line x1="8" y1="23" x2="16" y2="23"/>
          </svg>
        </button>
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

    // Визуальное облачко-приветствие над кнопкой «Помощник ОТ» (появляется с задержкой 2.5 сек один раз за сессию)
    const nudgeEl = document.createElement("div");
    nudgeEl.id = "aiNudgeBubble";
    nudgeEl.className = "ai-nudge-bubble";
    nudgeEl.setAttribute("role", "status");
    nudgeEl.hidden = true;
    nudgeEl.innerHTML = `
      <button type="button" class="ai-nudge-body" id="aiNudgeOpenBtn">
        <strong>Есть вопросы?</strong>
        <span>Спросите виртуального помощника</span>
      </button>
      <button type="button" class="ai-nudge-close" id="aiNudgeCloseBtn" aria-label="Скрыть подсказку">&times;</button>
    `;
    document.body.appendChild(nudgeEl);

    const nudgeOpenBtn = nudgeEl.querySelector("#aiNudgeOpenBtn");
    const nudgeCloseBtn = nudgeEl.querySelector("#aiNudgeCloseBtn");
    let nudgeHideTimer = null;
    let chimePlayed = false;
    let pendingChimeOnGesture = false;

    // Мягкий корпоративный двухтоновый звук уведомления через Web Audio API (без внешних файлов)
    async function playSoftChime() {
      if (chimePlayed) return true;
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return false;
      let ctx = null;
      try {
        ctx = new AudioCtx();
        if (ctx.state === "suspended") {
          await ctx.resume();
        }
        if (ctx.state !== "running") {
          ctx.close().catch(() => {});
          return false;
        }
        const now = ctx.currentTime;
        const notes = [587.33, 880.0]; // D5 -> A5 (мягкая чистая квинта)
        notes.forEach((freq, idx) => {
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = "sine";
          osc.frequency.setValueAtTime(freq, now + idx * 0.1);
          gain.gain.setValueAtTime(0.0001, now + idx * 0.1);
          gain.gain.exponentialRampToValueAtTime(0.15, now + idx * 0.1 + 0.02);
          gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.1 + 0.28);
          osc.connect(gain);
          gain.connect(ctx.destination);
          osc.start(now + idx * 0.1);
          osc.stop(now + idx * 0.1 + 0.3);
        });
        chimePlayed = true;
        pendingChimeOnGesture = false;
        setTimeout(() => ctx && ctx.close().catch(() => {}), 700);
        return true;
      } catch {
        if (ctx) ctx.close().catch(() => {});
        return false;
      }
    }

    // Если браузер заблокировал автозапуск звука до первого клика — проигрываем при первом клике, только пока облачко ещё видно
    function unlockChimeOnFirstGesture() {
      if (!pendingChimeOnGesture || chimePlayed || nudgeEl.hidden) return;
      playSoftChime();
    }
    document.addEventListener("pointerdown", unlockChimeOnFirstGesture, { passive: true });
    document.addEventListener("keydown", unlockChimeOnFirstGesture, { passive: true });

    function hideNudge() {
      if (nudgeHideTimer) {
        clearTimeout(nudgeHideTimer);
        nudgeHideTimer = null;
      }
      nudgeEl.hidden = true;
      fabBtn.classList.remove("has-nudge");
    }

    if (nudgeOpenBtn) {
      nudgeOpenBtn.addEventListener("click", () => {
        hideNudge();
        playSoftChime();
        toggleChat(true);
      });
    }
    if (nudgeCloseBtn) {
      nudgeCloseBtn.addEventListener("click", () => hideNudge());
    }

    // Показываем приветственное уведомление через 2.5 сек после открытия сайта (1 раз за сессию)
    const NUDGE_SESSION_KEY = "severstal_ai_nudge_shown";
    let alreadyNudged = false;
    try {
      alreadyNudged = sessionStorage.getItem(NUDGE_SESSION_KEY) === "1";
    } catch {}
    if (!alreadyNudged) {
      setTimeout(async () => {
        if (isOpen) return;
        try {
          sessionStorage.setItem(NUDGE_SESSION_KEY, "1");
        } catch {}
        nudgeEl.hidden = false;
        fabBtn.classList.add("has-nudge");
        const ok = await playSoftChime();
        if (!ok) pendingChimeOnGesture = true;
        nudgeHideTimer = setTimeout(() => hideNudge(), 9000);
      }, 10000);
    }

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
    const webSearchBtn = panel.querySelector("#aiWebSearchBtn");
    const webSearchState = panel.querySelector("#aiWebSearchState");
    const modeHintEl = panel.querySelector("#aiModeHint");
    const voiceBtn = panel.querySelector("#aiVoiceBtn");
    const voiceToastEl = panel.querySelector("#aiVoiceToast");

    let activeSpeakBtn = null;
    let voiceToastTimer = null;

    function showVoiceToast(msg, isError = false) {
      if (!voiceToastEl) return;
      if (voiceToastTimer) clearTimeout(voiceToastTimer);
      voiceToastEl.textContent = msg;
      voiceToastEl.classList.toggle("is-error", Boolean(isError));
      voiceToastEl.hidden = false;
      voiceToastTimer = setTimeout(() => {
        voiceToastEl.hidden = true;
      }, 3600);
    }

    function stopSpeaking() {
      if ("speechSynthesis" in window) {
        try {
          window.speechSynthesis.cancel();
        } catch {}
      }
      if (activeSpeakBtn) {
        activeSpeakBtn.classList.remove("is-speaking");
        activeSpeakBtn.textContent = "🔊 Озвучить";
        activeSpeakBtn.setAttribute("aria-pressed", "false");
        activeSpeakBtn = null;
      }
    }

    function cleanTextForSpeech(rawText) {
      return String(rawText || "")
        .replace(/#{1,6}\s*/g, "")
        .replace(/\*\*(.+?)\*\*/g, "$1")
        .replace(/\*(.+?)\*/g, "$1")
        .replace(/`([^`]+)`/g, "$1")
        .replace(/[⚠️⚠🚨📄↗🌐🔊⏹🎤]/g, " ")
        .replace(/\s+/g, " ")
        .trim();
    }

    function toggleSpeakMessage(rawText, btnEl) {
      if (!("speechSynthesis" in window)) return;
      if (activeSpeakBtn === btnEl) {
        stopSpeaking();
        return;
      }
      stopSpeaking();
      const plain = cleanTextForSpeech(rawText);
      if (!plain) return;

      const utter = new SpeechSynthesisUtterance(plain);
      utter.lang = "ru-RU";
      utter.rate = 1.05;
      utter.onend = () => {
        if (activeSpeakBtn === btnEl) stopSpeaking();
      };
      utter.onerror = () => {
        if (activeSpeakBtn === btnEl) stopSpeaking();
      };

      activeSpeakBtn = btnEl;
      btnEl.classList.add("is-speaking");
      btnEl.textContent = "⏹ Стоп";
      btnEl.setAttribute("aria-pressed", "true");
      window.speechSynthesis.speak(utter);
    }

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
        statusText.textContent = "На базе ИИ GigaChat";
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
      // Вырезаем любые служебные строки SOURCES / СОУТС / СТАТУС / [[SRC:...]] даже в начале, в скобках или конце ответа
      cleaned = cleaned
        .replace(
          /(?:^|\r?\n|\s+)[*`_~]*\(?\s*(?:\[\[\s*["']?SRC["']?\s*:[^\]]*\]\]|(?:SOURCES?|ИСТОЧНИКИ?|СОУТС?|СОУРС|СТАТУС|STATUS)\s*:\s*(?:none|нет|пусто|0|-|—|[\d,\s\[\]]+))\s*\)?[*`_~]*\.?\s*(?=\r?\n|$)/gi,
          ""
        )
        .replace(/^\s*(?:СОУТС?|СОУРС|SOURCES?|СТАТУС|STATUS)\s*:\s*[^\r\n]*\r?\n?/gi, "")
        .replace(/\(?\s*\[\[\s*["']?SRC["']?\s*:[^\]]*\]\]\s*\)?/gi, "")
        .trim();
      // Убираем технические теги контекста вроде [1], [2], [S5], [PDF-1], [PDF-1, стр. 146] и пустые скобки после них
      cleaned = cleaned
        .replace(/\s*\[(?:\d{1,2}|PDF-\d+|S\d+)(?:,\s*([^\]]+))?\]/gi, (_, extra) => (extra ? ` (${extra.trim()})` : ""))
        .replace(/\(\s*\)|\[\s*\]/g, "")
        .replace(/\s+\./g, ".")
        .trim();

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

      for (let idx = 0; idx < lines.length; idx++) {
        const trimmed = lines[idx].trim();
        if (!trimmed) {
          // Не разрываем список пустой строкой, если следующая непустая строка продолжает тот же тип списка (чтобы нумерация 1, 2, 3 не сбрасывалась на 1, 1, 1)
          if (listType) {
            let nextNonEmpty = "";
            for (let j = idx + 1; j < lines.length; j++) {
              const cand = lines[j].trim();
              if (cand) {
                nextNonEmpty = cand;
                break;
              }
            }
            const keepsOl = listType === "ol" && /^\d+\.\s+/.test(nextNonEmpty);
            const keepsUl = listType === "ul" && /^[-•*]\s+/.test(nextNonEmpty);
            if (keepsOl || keepsUl) continue;
          }
          closeList();
          continue;
        }

        // 0. Пропускаем одиночные маркеры заголовков, разделителей (###, ---, ***) и пустые скобки
        if (/^(?:#{1,6}|[-_*]{3,}|[()\[\]\s.,;:]+)\s*$/.test(trimmed)) {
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

    // Проверяет, сообщил ли бот об отсутствии данных в ИОТ/на сайте (но это не бытовой оффтоп)
    function isMissingInPortalDocs(replyText) {
      const low = normalizeText(replyText).trim();
      if (!low) return false;
      // Для оффтопа и других компаний кнопку поиска в интернете НЕ предлагаем
      if (/(?:по посторонним темам|по вопросам других компаний|помощник только по охране труда|не относится к охране труда)/.test(low)) {
        return false;
      }
      return /(?:этой информации нет|такой информации нет|нет в загруженных|не найдено в (?:инструкц|иот|материалах)|отсутствует в (?:инструкц|иот|материалах)|поиск в интернете|не удалось найти в инструкц)/.test(low);
    }

    function setWebSearchMode(enabled) {
      webSearchEnabled = Boolean(enabled);
      if (webSearchBtn) {
        webSearchBtn.setAttribute("aria-checked", String(webSearchEnabled));
        webSearchBtn.classList.toggle("is-active", webSearchEnabled);
      }
      if (webSearchState) webSearchState.textContent = webSearchEnabled ? "Вкл" : "Выкл";
      if (modeHintEl) {
        modeHintEl.textContent = webSearchEnabled
          ? "Инструкции + поиск в интернете"
          : "По стандарту ИИ обращается только к инструкциям";
      }
    }

    // Добавляем сообщение в ленту чата
    function appendMessage(role, text, { sources = [], isError = false, offerWebRetryQuestion = "" } = {}) {
      const bubble = document.createElement("div");
      bubble.className = `ai-msg ${role === "user" ? "ai-msg-user" : "ai-msg-bot"}${
        isError ? " ai-msg-error" : ""
      }`;

      if (role === "user") {
        bubble.textContent = text;
      } else {
        bubble.innerHTML = formatRichText(text);

        // Если в ИОТ и на сайте ответа нет, а «Поиск в интернете» выключен — предлагаем повторить в 1 клик
        if (offerWebRetryQuestion && !webSearchEnabled) {
          const retryWrap = document.createElement("div");
          retryWrap.className = "ai-web-retry-wrap";
          const retryBtn = document.createElement("button");
          retryBtn.type = "button";
          retryBtn.className = "ai-web-retry-btn";
          retryBtn.textContent = "🌐 Включить поиск в интернете и повторить вопрос";
          retryBtn.addEventListener("click", () => {
            retryBtn.disabled = true;
            retryBtn.textContent = "Поиск в интернете включён...";
            setWebSearchMode(true);
            handleUserQuestion(offerWebRetryQuestion);
          });
          retryWrap.appendChild(retryBtn);
          bubble.appendChild(retryWrap);
        }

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
            btn.className = `ai-source-btn${
              src.isWeb ? " ai-source-web" : src.isPdf ? " ai-source-pdf" : ""
            }`;
            btn.textContent = src.isWeb
              ? `🌐 ${src.btnLabel}`
              : src.isPdf
                ? `📄 ${src.btnLabel}`
                : `↗ ${src.btnLabel}`;
            btn.addEventListener("click", () => {
              src.action();
              // На узких экранах сворачиваем чат, чтобы сразу видеть открытый раздел
              if (!src.isWeb && window.innerWidth <= 768) toggleChat(false);
            });
            srcWrap.appendChild(btn);
          });
          bubble.appendChild(srcWrap);
        }

        if ("speechSynthesis" in window && !isError) {
          const actionsRow = document.createElement("div");
          actionsRow.className = "ai-msg-actions";
          const speakBtn = document.createElement("button");
          speakBtn.type = "button";
          speakBtn.className = "ai-speak-btn";
          speakBtn.textContent = "🔊 Озвучить";
          speakBtn.setAttribute("aria-pressed", "false");
          speakBtn.title = "Прослушать ответ голосом";
          speakBtn.addEventListener("click", () => toggleSpeakMessage(text, speakBtn));
          actionsRow.appendChild(speakBtn);
          bubble.appendChild(actionsRow);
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
      stopSpeaking();
      messagesEl.innerHTML = "";
      chatHistory = [];
      const curProf = typeof getCurrentProfession === "function" ? getCurrentProfession() : null;
      const profNote = curProf
        ? `\nСейчас у вас открыта профессия **${curProf.title}** — можно спрашивать прямо по ней или по любому другому разделу.`
        : "";
      appendMessage(
        "bot",
        `Здравствуйте! Я **Виртуальный помощник портала по ОТ** на базе ИИ GigaChat.${profNote}\nСпросите меня про СИЗ, опасности, действия при ЧС, LOTO, правила БПСЖ, экстренные телефоны или **конкретные пункты из PDF-инструкций ИОТ** — я найду ответ и дам прямую ссылку на раздел или страницу документа.`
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

      stopSpeaking();
      if (voiceController && voiceController.isListening()) voiceController.stop();

      isSending = true;
      sendBtn.disabled = true;
      inputEl.value = "";
      autoResizeInput();

      appendMessage("user", question);

      // Показываем индикатор сразу, пока идёт поиск по сайту, PDF-инструкциям и запрос к ИИ
      const typingEl = showTypingIndicator();

      // 1. Один раз определяем целевую профессию и ищем релевантные разделы сайта и PDF-инструкций через BM25
      const detectedProfs = detectTargetProfIds(question);
      const matchedSite = findRelevantEntries(question, 5, detectedProfs);
      const matchedPdf = await findRelevantPdfEntries(question, 5, detectedProfs, matchedSite);
      const combinedSources = [...matchedPdf.slice(0, 2), ...matchedSite.slice(0, 2)];

      // Единый пронумерованный список кандидатов [1]..[N] для протокола SOURCES в ответе ИИ
      const candidateSources = [...matchedSite, ...matchedPdf];
      const contextBlocks = [];
      let numCursor = 1;
      if (matchedSite.length) {
        const siteLines = matchedSite.map((m) => `[${numCursor++}] (${m.badge}) ${m.title}: ${m.text}`);
        contextBlocks.push("=== Краткие разделы сайта ===\n" + siteLines.join("\n"));
      }
      if (matchedPdf.length) {
        const pdfLines = matchedPdf.map((m) => `[${numCursor++}] (${m.badge}): ${m.text}`);
        contextBlocks.push("=== Выдержки из официальных PDF-инструкций ИОТ ===\n" + pdfLines.join("\n"));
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
            webSearch: webSearchEnabled,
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
          const { cleanReply, sources: relevantSources } = parseReplyAndSources(
            payload.reply,
            candidateSources,
            matchedPdf,
            matchedSite,
            detectedProfs
          );

          // Если включён «Поиск в интернете» и ответ не является отказом — добавляем до 3 ссылок на открытые источники
          const finalSources = [...relevantSources];
          if (
            webSearchEnabled &&
            !isRefusalOrGreeting(cleanReply) &&
            Array.isArray(payload.webSources) &&
            payload.webSources.length
          ) {
            for (const ws of payload.webSources.slice(0, 3)) {
              if (!ws || !ws.title || !ws.url || !/^https:\/\//i.test(ws.url)) continue;
              if (finalSources.length >= 3) break;
              finalSources.push({
                isWeb: true,
                btnLabel: ws.title.length > 38 ? ws.title.slice(0, 35) + "..." : ws.title,
                action: () => window.open(ws.url, "_blank", "noopener,noreferrer")
              });
            }
          }

          // Если по теме ОТ нет ответа в ИОТ/на сайте и поиск в интернете выключен — подсказываем и добавляем кнопку
          let displayReply = cleanReply;
          let retryWebQ = "";
          if (!webSearchEnabled && isMissingInPortalDocs(displayReply)) {
            retryWebQ = question;
            if (!/поиск в интернете/i.test(displayReply)) {
              displayReply +=
                "\n\nВ загруженных инструкциях ИОТ и на сайте этой информации нет. Нажмите кнопку **«Поиск в интернете»** ниже — я попробую найти справочную информацию в открытых источниках.";
            }
          }

          chatHistory.push({ role: "user", text: question });
          chatHistory.push({ role: "model", text: displayReply });
          if (chatHistory.length > 10) chatHistory = chatHistory.slice(-10);

          appendMessage("bot", displayReply, {
            sources: finalSources,
            offerWebRetryQuestion: retryWebQ
          });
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
        hideNudge();
        syncAdminAccess();
        updateConnectionBadge();
        if (!hasGreeted) showGreeting();
        setTimeout(() => focusInputOnDesktop(), 40);
      } else {
        stopSpeaking();
        if (voiceController && voiceController.isListening()) voiceController.stop();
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

    if (webSearchBtn) {
      webSearchBtn.addEventListener("click", () => {
        setWebSearchMode(!webSearchEnabled);
      });
    }

    // Голосовой ввод вопроса (Web Speech API, ru-RU)
    const defaultInputPlaceholder = inputEl.placeholder;
    let voiceBaseText = "";
    let voiceRecognizedAny = false;
    const voiceController =
      voiceBtn && window.SAFETY_UTILS && typeof window.SAFETY_UTILS.createVoiceInput === "function"
        ? window.SAFETY_UTILS.createVoiceInput({
            onStart: () => {
              voiceBaseText = inputEl.value.trim();
              voiceRecognizedAny = false;
              voiceBtn.classList.add("is-recording");
              voiceBtn.setAttribute("aria-pressed", "true");
              inputEl.placeholder = "Слушаю... говорите вопрос";
            },
            onInterim: (text) => {
              inputEl.value = voiceBaseText ? `${voiceBaseText} ${text}` : text;
              autoResizeInput();
            },
            onFinal: (text) => {
              voiceRecognizedAny = true;
              inputEl.value = voiceBaseText ? `${voiceBaseText} ${text}` : text;
              voiceBaseText = inputEl.value.trim();
              autoResizeInput();
            },
            onEnd: () => {
              voiceBtn.classList.remove("is-recording");
              voiceBtn.setAttribute("aria-pressed", "false");
              inputEl.placeholder = defaultInputPlaceholder;
              if (voiceRecognizedAny && inputEl.value.trim()) {
                showVoiceToast("Текст распознан — проверьте и нажмите «Отправить»");
                sendBtn.focus();
              }
            },
            onError: (humanMessage) => {
              showVoiceToast(humanMessage, true);
            }
          })
        : null;

    if (voiceBtn && voiceController) {
      voiceBtn.hidden = false;
      voiceBtn.addEventListener("click", () => voiceController.start());
    }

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
      preloadPdfIndex: (profId) => (profId ? loadPdfIndex(profId) : Promise.resolve(null)),
      _debug: {
        detectTargetProfIds,
        findRelevantEntries,
        findRelevantPdfEntries,
        isRefusalOrGreeting,
        parseReplyAndSources,
        filterSourcesFallback
      }
    };
  };
})();
