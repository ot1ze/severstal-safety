/**
 * Сервер-посредник (Cloudflare Worker) для ИИ-помощника и защищённого доступа к PDF ИОТ.
 *
 * Секретные переменные в Cloudflare (Settings -> Variables and Secrets):
 *   - GEMINI_API_KEY            — ключ Google Gemini API
 *   - DOCS_PASSWORD             — пароль для доступа к оригиналам PDF ИОТ
 *   - SUPABASE_URL              — URL проекта Supabase (без / в конце)
 *   - SUPABASE_SERVICE_ROLE_KEY — секретный ключ service_role для чтения приватного bucket iot-docs
 */

// Разрешённые адреса сайтов, которым можно обращаться к этому посреднику.
const ALLOWED_ORIGINS = [
  "https://ot1ze.github.io",
  "http://localhost",
  "http://127.0.0.1"
];

// Основная (самая быстрая) и запасная модели Google Gemini для бесплатного тарифа
const DEFAULT_MODEL = "gemini-3.5-flash-lite";
const FALLBACK_MODEL = "gemini-flash-latest";
const MAX_AI_BODY_BYTES = 40 * 1024; // 40 КБ
const SUPABASE_DOCS_BUCKET = "iot-docs";

// Проверяем, разрешён ли запрос с данного адреса (Origin)
function getCorsOrigin(origin) {
  if (!origin) return "";
  const allowed = ALLOWED_ORIGINS.some(
    (prefix) => origin === prefix || origin.startsWith(prefix + ":")
  );
  return allowed ? origin : "";
}

// Формируем заголовки CORS
function buildCorsHeaders(origin) {
  const allowedOrigin = getCorsOrigin(origin);
  return {
    "Access-Control-Allow-Origin": allowedOrigin || "https://ot1ze.github.io",
    "Access-Control-Allow-Methods": "POST, OPTIONS, GET",
    "Access-Control-Allow-Headers": "Content-Type, X-Docs-Password",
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

// Сравнение строк без раннего выхода по времени
function timingSafeEqualStrings(a, b) {
  const strA = String(a || "");
  const strB = String(b || "");
  const maxLen = Math.max(strA.length, strB.length);
  let diff = strA.length ^ strB.length;
  for (let i = 0; i < maxLen; i++) {
    const codeA = i < strA.length ? strA.charCodeAt(i) : 0;
    const codeB = i < strB.length ? strB.charCodeAt(i) : 0;
    diff |= codeA ^ codeB;
  }
  return diff === 0;
}

// Проверка пароля для PDF-документов (принимает пароль из JSON-тела или заголовка X-Docs-Password)
function verifyDocsPassword(request, env, bodyPassword = "") {
  const expected = env && env.DOCS_PASSWORD ? String(env.DOCS_PASSWORD) : "";
  if (!expected) {
    return { ok: false, status: 500, error: "На сервере не настроен секрет DOCS_PASSWORD." };
  }
  const provided = bodyPassword ? String(bodyPassword) : request.headers.get("X-Docs-Password") || "";
  if (!provided || !timingSafeEqualStrings(provided, expected)) {
    return { ok: false, status: 403, error: "Неверный пароль доступа к ИОТ." };
  }
  return { ok: true };
}

// Сборка тела запроса для Gemini (для запасной модели отключаем thinkingConfig)
function buildGeminiPayload(systemPrompt, contents, useThinking) {
  const generationConfig = {
    temperature: 0.3,
    maxOutputTokens: 1100
  };
  if (useThinking) {
    generationConfig.thinkingConfig = { thinkingLevel: "low" };
  }
  return {
    systemInstruction: {
      parts: [{ text: systemPrompt }]
    },
    contents,
    generationConfig
  };
}

// Запрос к Google Gemini REST API с таймаутом 25 секунд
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
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(25000)
  });
}

// Обработка выдачи приватного PDF из Supabase Storage
async function handleDocsFileRequest(request, env, corsHeaders) {
  let bodyText = "";
  try {
    bodyText = await request.text();
  } catch {
    return jsonResponse({ error: "Не удалось прочитать тело запроса." }, 400, corsHeaders);
  }
  if (new TextEncoder().encode(bodyText).length > 4096) {
    return jsonResponse({ error: "Слишком большой запрос." }, 413, corsHeaders);
  }

  let body;
  try {
    body = JSON.parse(bodyText);
  } catch {
    return jsonResponse({ error: "Некорректный JSON в запросе." }, 400, corsHeaders);
  }

  const authCheck = verifyDocsPassword(request, env, body && body.password ? body.password : "");
  if (!authCheck.ok) {
    return jsonResponse({ error: authCheck.error }, authCheck.status, corsHeaders);
  }

  const supabaseUrl = env && env.SUPABASE_URL ? String(env.SUPABASE_URL).trim().replace(/\/+$/, "") : "";
  const serviceKey = env && env.SUPABASE_SERVICE_ROLE_KEY ? String(env.SUPABASE_SERVICE_ROLE_KEY).trim() : "";
  if (!supabaseUrl || !serviceKey) {
    return jsonResponse(
      { error: "На сервере не настроены секреты SUPABASE_URL или SUPABASE_SERVICE_ROLE_KEY." },
      500,
      corsHeaders
    );
  }

  const rawFile = String((body && body.file) || "").trim();
  const fileName = rawFile.split("/").pop().split("?")[0];
  if (!/^[a-z0-9_-]+\.pdf$/i.test(fileName)) {
    return jsonResponse({ error: "Недопустимое имя PDF-файла." }, 400, corsHeaders);
  }

  try {
    const storageUrl = `${supabaseUrl}/storage/v1/object/${SUPABASE_DOCS_BUCKET}/${encodeURIComponent(fileName)}`;
    const supaRes = await fetch(storageUrl, {
      method: "GET",
      headers: {
        apikey: serviceKey,
        Authorization: `Bearer ${serviceKey}`
      },
      signal: AbortSignal.timeout(20000)
    });

    if (!supaRes.ok) {
      const status = supaRes.status === 404 || supaRes.status === 400 ? 404 : supaRes.status;
      return jsonResponse(
        { error: status === 404 ? "PDF-файл не найден в закрытом хранилище." : "Ошибка загрузки PDF из хранилища." },
        status,
        corsHeaders
      );
    }

    return new Response(supaRes.body, {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `inline; filename="${fileName}"`,
        "Cache-Control": "no-store",
        ...corsHeaders
      }
    });
  } catch {
    return jsonResponse({ error: "Таймаут или ошибка соединения с хранилищем PDF." }, 502, corsHeaders);
  }
}

export default {
  async fetch(request, env) {
    const origin = request.headers.get("Origin") || "";
    const corsHeaders = buildCorsHeaders(origin);
    const url = new URL(request.url);

    // 1. Обработка предварительного CORS-запроса от браузера (preflight)
    if (request.method === "OPTIONS") {
      if (!origin || !getCorsOrigin(origin)) {
        return new Response(null, { status: 403, headers: corsHeaders });
      }
      return new Response(null, { status: 204, headers: corsHeaders });
    }

    // 2. Простая проверка работы, если открыть URL воркера прямо в браузере
    if (request.method === "GET") {
      return jsonResponse(
        {
          ok: true,
          service: "Severstal OT AI & Docs Proxy",
          hasApiKey: Boolean(env && env.GEMINI_API_KEY),
          hasDocsAuth: Boolean(env && env.DOCS_PASSWORD && env.SUPABASE_URL && env.SUPABASE_SERVICE_ROLE_KEY)
        },
        200,
        corsHeaders
      );
    }

    // 3. Принимаем только POST-запросы
    if (request.method !== "POST") {
      return jsonResponse({ error: "Разрешены только POST-запросы." }, 405, corsHeaders);
    }

    // Строгая проверка Origin: запросы без Origin или с чужого домена блокируются
    if (!origin || !getCorsOrigin(origin)) {
      return jsonResponse({ error: "Доступ запрещён." }, 403, corsHeaders);
    }

    // Маршрут проверки пароля к PDF ИОТ
    if (url.pathname === "/docs/verify") {
      let bodyPass = "";
      try {
        const raw = await request.text();
        if (raw && raw.length <= 2048) {
          const parsed = JSON.parse(raw);
          if (parsed && typeof parsed.password === "string") bodyPass = parsed.password;
        }
      } catch {}
      const authCheck = verifyDocsPassword(request, env, bodyPass);
      if (!authCheck.ok) {
        return jsonResponse({ ok: false, error: authCheck.error }, authCheck.status, corsHeaders);
      }
      return jsonResponse({ ok: true }, 200, corsHeaders);
    }

    // Маршрут безопасной выдачи PDF-файла из приватного Supabase Storage
    if (url.pathname === "/docs/file") {
      return handleDocsFileRequest(request, env, corsHeaders);
    }

    // 4. Основной маршрут: ИИ-помощник
    const apiKey = env && env.GEMINI_API_KEY ? String(env.GEMINI_API_KEY).trim() : "";
    if (!apiKey) {
      return jsonResponse(
        { error: "На сервере не настроен секрет GEMINI_API_KEY." },
        500,
        corsHeaders
      );
    }

    // Читаем и ограничиваем размер тела запроса до парсинга JSON
    let rawBody = "";
    try {
      rawBody = await request.text();
    } catch {
      return jsonResponse({ error: "Не удалось прочитать тело запроса." }, 400, corsHeaders);
    }
    if (new TextEncoder().encode(rawBody).length > MAX_AI_BODY_BYTES) {
      return jsonResponse({ error: "Запрос слишком большой (максимум 40 КБ)." }, 413, corsHeaders);
    }

    let body;
    try {
      body = JSON.parse(rawBody);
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

    const systemPrompt = [
      "Ты — встроенный ИИ-помощник учебного веб-портала «Инструктажи по охране труда» (студенческий проект Череповецкого государственного университета — ЧГУ, г. Череповец — для ПАО «Северсталь»).",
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

    const contents = [];
    for (const item of history) {
      const role = item && item.role === "model" ? "model" : "user";
      const text = String((item && item.text) || "").trim().slice(0, 1200);
      if (text) {
        contents.push({ role, parts: [{ text }] });
      }
    }
    contents.push({ role: "user", parts: [{ text: message }] });

    const primaryModel = (env && env.GEMINI_MODEL) || DEFAULT_MODEL;

    try {
      const primaryPayload = buildGeminiPayload(systemPrompt, contents, true);
      let geminiRes = await callGemini(apiKey, primaryModel, primaryPayload);

      // Если основная модель временно недоступна — пробуем запасную без thinkingConfig
      if (!geminiRes.ok && (geminiRes.status === 404 || geminiRes.status === 503)) {
        const fallbackPayload = buildGeminiPayload(systemPrompt, contents, false);
        geminiRes = await callGemini(apiKey, FALLBACK_MODEL, fallbackPayload);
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
