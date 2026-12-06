/**
 * Сервер-посредник (Cloudflare Worker) для ИИ-помощника портала «Инструктажи по ОТ».
 *
 * Зачем он нужен:
 *   Сайт работает на GitHub Pages, поэтому его JavaScript-код виден любому пользователю.
 *   Если положить Google Gemini API-ключ прямо на сайт — его украдут.
 *   Этот Worker принимает вопрос от сайта, сам подставляет секретный ключ из настроек
 *   Cloudflare (env.GEMINI_API_KEY) и возвращает ответ обратно на сайт.
 *
 * Как развернуть:
 *   1. На сайте https://dash.cloudflare.com открыть Workers & Pages -> Create -> Start with Hello World!
 *   2. Заменить весь код на содержимое этого файла и нажать Deploy.
 *   3. В настройках Worker (Settings -> Variables and Secrets) добавить Secret:
 *      Имя: GEMINI_API_KEY
 *      Значение: ваш ключ из Google AI Studio (https://aistudio.google.com/apikey)
 */

// Разрешённые адреса сайтов, которым можно обращаться к этому посреднику.
// Это защищает ваш ключ: чужой сайт не сможет пользоваться вашим Worker'ом.
const ALLOWED_ORIGINS = [
  "https://ot1ze.github.io",
  "http://localhost",
  "http://127.0.0.1"
];

// Основная (самая быстрая) и запасная модели Google Gemini для бесплатного тарифа
const DEFAULT_MODEL = "gemini-3.5-flash-lite";
const FALLBACK_MODEL = "gemini-flash-latest";

// Проверяем, разрешён ли запрос с данного адреса (Origin)
function getCorsOrigin(origin) {
  if (!origin) return "*";
  const allowed = ALLOWED_ORIGINS.some(
    (prefix) => origin === prefix || origin.startsWith(prefix + ":")
  );
  return allowed ? origin : "";
}

// Формируем заголовки CORS, чтобы браузер разрешил сайту читать ответ посредника
function buildCorsHeaders(origin) {
  const allowedOrigin = getCorsOrigin(origin);
  return {
    "Access-Control-Allow-Origin": allowedOrigin || "https://ot1ze.github.io",
    "Access-Control-Allow-Methods": "POST, OPTIONS, GET",
    "Access-Control-Allow-Headers": "Content-Type",
    "Access-Control-Max-Age": "86400",
    Vary: "Origin"
  };
}

// Вспомогательная функция для отправки JSON-ответа
function jsonResponse(data, status, corsHeaders) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      ...corsHeaders
    }
  });
}

// Запрос к Google Gemini REST API
async function callGemini(apiKey, model, payload) {
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    model
  )}:generateContent`;

  return fetch(endpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-goog-api-key": apiKey
    },
    body: JSON.stringify(payload)
  });
}

export default {
  async fetch(request, env) {
    const origin = request.headers.get("Origin") || "";
    const corsHeaders = buildCorsHeaders(origin);

    // 1. Обработка предварительного CORS-запроса от браузера (preflight)
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: corsHeaders });
    }

    // 2. Простая проверка работы, если открыть URL воркера прямо в браузере
    if (request.method === "GET") {
      return jsonResponse(
        {
          ok: true,
          service: "Severstal OT AI Proxy",
          hasApiKey: Boolean(env && env.GEMINI_API_KEY)
        },
        200,
        corsHeaders
      );
    }

    // 3. Принимаем только POST-запросы от чат-виджета
    if (request.method !== "POST") {
      return jsonResponse({ error: "Разрешены только POST-запросы." }, 405, corsHeaders);
    }

    // Проверяем, что запрос пришёл именно с нашего сайта (или локального сервера)
    if (origin && !getCorsOrigin(origin)) {
      return jsonResponse({ error: "Доступ с этого домена запрещён." }, 403, corsHeaders);
    }

    // Проверяем, добавлен ли секретный ключ в настройках Cloudflare
    const apiKey = env && env.GEMINI_API_KEY ? String(env.GEMINI_API_KEY).trim() : "";
    if (!apiKey) {
      return jsonResponse(
        { error: "На сервере не настроен секрет GEMINI_API_KEY." },
        500,
        corsHeaders
      );
    }

    // Читаем тело запроса от сайта
    let body;
    try {
      body = await request.json();
    } catch {
      return jsonResponse({ error: "Некорректный JSON в запросе." }, 400, corsHeaders);
    }

    const message = String(body.message || "").trim();
    const context = String(body.context || "").trim().slice(0, 18000);
    const currentProfession = String(body.currentProfession || "").trim().slice(0, 120);
    const history = Array.isArray(body.history) ? body.history.slice(-6) : [];

    if (!message) {
      return jsonResponse({ error: "Пустой вопрос." }, 400, corsHeaders);
    }
    if (message.length > 1500) {
      return jsonResponse({ error: "Вопрос слишком длинный (максимум 1500 символов)." }, 400, corsHeaders);
    }

    // Системная инструкция: задаёт роль, стиль и строгую опору на материалы сайта
    const systemPrompt = [
      "Ты — встроенный ИИ-помощник учебного веб-портала «Инструктажи по охране труда» (студенческий проект ЧГУ для ПАО «Северсталь»).",
      "Твоя задача — быстро, понятно и кратко подсказывать работникам и студентам информацию с этого сайта: по 6 профессиям (Сталевар, Вальцовщик ПГА, Слесарь-ремонтник ГПМ, Горновой, Электромонтёр, Водитель БелАЗ), обязательным СИЗ, рискам, запретам, действиям при авариях/ЧС, бирочной системе (LOTO), правилам БПСЖ, Стоп-праву, SOS-телефонам и первой помощи.",
      "Правила ответа и оформления:",
      "1. Опирайся в первую очередь на блок «Материалы с сайта и PDF-инструкций», переданный ниже. Не придумывай номера телефонов, номера ИОТ, пункты и нормы, которых нет в материалах.",
      "2. Если ответ взят из PDF-инструкции, один раз укажи название инструкции и номер страницы в начале ответа (например: «По ИОТ 107-2-02-25 Сталевар 8 р. (стр. 146)...»). НЕ повторяй ссылку на страницу в конце каждого пункта и никогда не пиши технические метки вроде [PDF-1] или [S5].",
      "3. Оформляй текст чисто и читабельно:",
      "   - Вводный ответ пиши обычным абзацем БЕЗ маркеров списка.",
      "   - Подзаголовки выделяй отдельной строкой в формате ### Заголовок (БЕЗ маркеров списка перед ними).",
      "   - Списки (1. 2. 3. для шагов по порядку или - для перечисления требований) используй ТОЛЬКО для реального перечисления, не оборачивай весь текст в буллиты.",
      "   - Важные слова выделяй двойными звёздочками **вот так**, не используй одиночные звёздочки для курсива.",
      "   - Если есть важное предупреждение об ошибке или опасности, вынеси его отдельной строкой, начинающейся с ⚠️.",
      "4. Если нужной информации нет в материалах — честно скажи об этом и предложи уточнить профессию или открыть оригинальный PDF-документ в разделе «Документы».",
      "5. При вопросах об угрозе жизни, аварии, ожогах, токе или газе добавь в конце короткую строку с 🚨 и экстренными контактами (112, скорая +7 (8202) 53-11-39, пожарная +7 (8202) 56-56-70).",
      currentProfession ? `Сейчас у пользователя открыта профессия: «${currentProfession}».` : "",
      context ? `\nМатериалы с сайта и PDF-инструкций по теме вопроса:\n${context}` : ""
    ]
      .filter(Boolean)
      .join("\n");

    // Собираем историю диалога в формате Gemini API
    const contents = [];
    for (const item of history) {
      const role = item && item.role === "model" ? "model" : "user";
      const text = String((item && item.text) || "").trim().slice(0, 1200);
      if (text) {
        contents.push({ role, parts: [{ text }] });
      }
    }
    contents.push({ role: "user", parts: [{ text: message }] });

    const payload = {
      systemInstruction: {
        parts: [{ text: systemPrompt }]
      },
      contents,
      generationConfig: {
        temperature: 0.3,
        maxOutputTokens: 1100,
        thinkingConfig: {
          thinkingLevel: "low"
        }
      }
    };

    const primaryModel = (env && env.GEMINI_MODEL) || DEFAULT_MODEL;

    try {
      let geminiRes = await callGemini(apiKey, primaryModel, payload);

      // Если основная модель временно недоступна или не найдена — пробуем запасную
      if (!geminiRes.ok && (geminiRes.status === 404 || geminiRes.status === 503)) {
        geminiRes = await callGemini(apiKey, FALLBACK_MODEL, payload);
      }

      const geminiData = await geminiRes.json().catch(() => ({}));

      if (!geminiRes.ok) {
        const errMsg =
          (geminiData && geminiData.error && geminiData.error.message) ||
          `Ошибка Gemini API (код ${geminiRes.status})`;
        const userFriendly =
          geminiRes.status === 429
            ? "Превышен бесплатный лимит запросов к ИИ. Подождите минуту и попробуйте снова."
            : `Не удалось получить ответ от ИИ: ${errMsg}`;
        return jsonResponse({ error: userFriendly }, geminiRes.status, corsHeaders);
      }

      // Извлекаем текст ответа из структуры Gemini API
      const parts =
        geminiData &&
        geminiData.candidates &&
        geminiData.candidates[0] &&
        geminiData.candidates[0].content &&
        geminiData.candidates[0].content.parts;

      const reply = Array.isArray(parts)
        ? parts
            .map((p) => (p && typeof p.text === "string" ? p.text : ""))
            .join("")
            .trim()
        : "";

      if (!reply) {
        return jsonResponse(
          { error: "ИИ вернул пустой ответ. Попробуйте переформулировать вопрос." },
          502,
          corsHeaders
        );
      }

      return jsonResponse({ reply }, 200, corsHeaders);
    } catch (err) {
      return jsonResponse(
        { error: "Ошибка соединения с Google Gemini API. Попробуйте чуть позже." },
        502,
        corsHeaders
      );
    }
  }
};
