// Supabase Edge Function: ai-proxy
// ИИ-помощник портала ОТ ПАО «Северсталь» (работает в РФ БЕЗ VPN на домене *.supabase.co).
// Основной ИИ: российский Сбер GigaChat API (со встроенными публичными сертификатами Минцифры РФ).
// Запасной резерв: Google Gemini API (если задан секрет GEMINI_API_KEY).
//
// Как развернуть в Supabase (3 минуты):
// 1. В левом меню Supabase: Edge Functions -> Deploy a new function -> Via Editor.
// 2. Имя функции: ai-proxy (или скопируйте потом итоговый Endpoint URL).
// 3. Вставьте весь код из этого файла и нажмите Deploy function.
// 4. Откройте Details у функции и ВЫКЛЮЧИТЕ "Verify JWT with legacy secret" -> Save.
// 5. В Edge Functions -> Secrets добавьте секреты:
//      GIGACHAT_AUTH_KEY  — Authorization key из developers.sber.ru/studio (раздел GigaChat API)
//      TAVILY_API_KEY     — (опционально, 1000 запросов/мес бесплатно на tavily.com) поиск по severstal.com, consultant.ru, garant.ru, docs.cntd.ru, mchs.gov.ru
//      GEMINI_API_KEY     — (опционально, как страховка) ваш ключ Google Gemini API

const ALLOWED_ORIGINS = [
  "https://ot1ze.github.io",
  "http://localhost",
  "http://127.0.0.1"
];

const MAX_BODY_BYTES = 40 * 1024;
const DEFAULT_GIGACHAT_MODEL = "GigaChat";
const DEFAULT_GIGACHAT_SCOPE = "GIGACHAT_API_PERS";
const DEFAULT_GEMINI_MODEL = "gemini-3.5-flash-lite";
const FALLBACK_GEMINI_MODEL = "gemini-flash-latest";

// Публичные корневой и промежуточный сертификаты НУЦ Минцифры РФ (для HTTPS-соединения со Сбером)
const MINCIFRA_ROOT_CA = `-----BEGIN CERTIFICATE-----
MIIFwjCCA6qgAwIBAgICEAAwDQYJKoZIhvcNAQELBQAwcDELMAkGA1UEBhMCUlUx
PzA9BgNVBAoMNlRoZSBNaW5pc3RyeSBvZiBEaWdpdGFsIERldmVsb3BtZW50IGFu
ZCBDb21tdW5pY2F0aW9uczEgMB4GA1UEAwwXUnVzc2lhbiBUcnVzdGVkIFJvb3Qg
Q0EwHhcNMjIwMzAxMjEwNDE1WhcNMzIwMjI3MjEwNDE1WjBwMQswCQYDVQQGEwJS
VTE/MD0GA1UECgw2VGhlIE1pbmlzdHJ5IG9mIERpZ2l0YWwgRGV2ZWxvcG1lbnQg
YW5kIENvbW11bmljYXRpb25zMSAwHgYDVQQDDBdSdXNzaWFuIFRydXN0ZWQgUm9v
dCBDQTCCAiIwDQYJKoZIhvcNAQEBBQADggIPADCCAgoCggIBAMfFOZ8pUAL3+r2n
qqE0Zp52selXsKGFYoG0GM5bwz1bSFtCt+AZQMhkWQheI3poZAToYJu69pHLKS6Q
XBiwBC1cvzYmUYKMYZC7jE5YhEU2bSL0mX7NaMxMDmH2/NwuOVRj8OImVa5s1F4U
zn4Kv3PFlDBjjSjXKVY9kmjUBsXQrIHeaqmUIsPIlNWUnimXS0I0abExqkbdrXbX
YwCOXhOO2pDUx3ckmJlCMUGacUTnylyQW2VsJIyIGA8V0xzdaeUXg0VZ6ZmNUr5Y
Ber/EAOLPb8NYpsAhJe2mXjMB/J9HNsoFMBFJ0lLOT/+dQvjbdRZoOT8eqJpWnVD
U+QL/qEZnz57N88OWM3rabJkRNdU/Z7x5SFIM9FrqtN8xewsiBWBI0K6XFuOBOTD
4V08o4TzJ8+Ccq5XlCUW2L48pZNCYuBDfBh7FxkB7qDgGDiaftEkZZfApRg2E+M9
G8wkNKTPLDc4wH0FDTijhgxR3Y4PiS1HL2Zhw7bD3CbslmEGgfnnZojNkJtcLeBH
BLa52/dSwNU4WWLubaYSiAmA9IUMX1/RpfpxOxd4Ykmhz97oFbUaDJFipIggx5sX
ePAlkTdWnv+RWBxlJwMQ25oEHmRguNYf4Zr/Rxr9cS93Y+mdXIZaBEE0KS2iLRqa
OiWBki9IMQU4phqPOBAaG7A+eP8PAgMBAAGjZjBkMB0GA1UdDgQWBBTh0YHlzlpf
BKrS6badZrHF+qwshzAfBgNVHSMEGDAWgBTh0YHlzlpfBKrS6badZrHF+qwshzAS
BgNVHRMBAf8ECDAGAQH/AgEEMA4GA1UdDwEB/wQEAwIBhjANBgkqhkiG9w0BAQsF
AAOCAgEAALIY1wkilt/urfEVM5vKzr6utOeDWCUczmWX/RX4ljpRdgF+5fAIS4vH
tmXkqpSCOVeWUrJV9QvZn6L227ZwuE15cWi8DCDal3Ue90WgAJJZMfTshN4OI8cq
W9E4EG9wglbEtMnObHlms8F3CHmrw3k6KmUkWGoa+/ENmcVl68u/cMRl1JbW2bM+
/3A+SAg2c6iPDlehczKx2oa95QW0SkPPWGuNA/CE8CpyANIhu9XFrj3RQ3EqeRcS
AQQod1RNuHpfETLU/A2gMmvn/w/sx7TB3W5BPs6rprOA37tutPq9u6FTZOcG1Oqj
C/B7yTqgI7rbyvox7DEXoX7rIiEqyNNUguTk/u3SZ4VXE2kmxdmSh3TQvybfbnXV
4JbCZVaqiZraqc7oZMnRoWrXRG3ztbnbes/9qhRGI7PqXqeKJBztxRTEVj8ONs1d
WN5szTwaPIvhkhO3CO5ErU2rVdUr89wKpNXbBODFKRtgxUT70YpmJ46VVaqdAhOZ
D9EUUn4YaeLaS8AjSF/h7UkjOibNc4qVDiPP+rkehFWM66PVnP1Msh93tc+taIfC
EYVMxjh8zNbFuoc7fzvvrFILLe7ifvEIUqSVIC/AzplM/Jxw7buXFeGP1qVCBEHq
391d/9RAfaZ12zkwFsl+IKwE/OZxW8AHa9i1p4GO0YSNuczzEm4=
-----END CERTIFICATE-----`;
const MINCIFRA_SUB_CA = `-----BEGIN CERTIFICATE-----
MIIHQjCCBSqgAwIBAgICEAIwDQYJKoZIhvcNAQELBQAwcDELMAkGA1UEBhMCUlUx
PzA9BgNVBAoMNlRoZSBNaW5pc3RyeSBvZiBEaWdpdGFsIERldmVsb3BtZW50IGFu
ZCBDb21tdW5pY2F0aW9uczEgMB4GA1UEAwwXUnVzc2lhbiBUcnVzdGVkIFJvb3Qg
Q0EwHhcNMjIwMzAyMTEyNTE5WhcNMjcwMzA2MTEyNTE5WjBvMQswCQYDVQQGEwJS
VTE/MD0GA1UECgw2VGhlIE1pbmlzdHJ5IG9mIERpZ2l0YWwgRGV2ZWxvcG1lbnQg
YW5kIENvbW11bmljYXRpb25zMR8wHQYDVQQDDBZSdXNzaWFuIFRydXN0ZWQgU3Vi
IENBMIICIjANBgkqhkiG9w0BAQEFAAOCAg8AMIICCgKCAgEA9YPqBKOk19NFymrE
wehzrhBEgT2atLezpduB24mQ7CiOa/HVpFCDRZzdxqlh8drku408/tTmWzlNH/br
HuQhZ/miWKOf35lpKzjyBd6TPM23uAfJvEOQ2/dnKGGJbsUo1/udKSvxQwVHpVv3
S80OlluKfhWPDEXQpgyFqIzPoxIQTLZ0deirZwMVHarZ5u8HqHetRuAtmO2ZDGQn
vVOJYAjls+Hiueq7Lj7Oce7CQsTwVZeP+XQx28PAaEZ3y6sQEt6rL06ddpSdoTMp
BnCqTbxW+eWMyjkIn6t9GBtUV45yB1EkHNnj2Ex4GwCiN9T84QQjKSr+8f0psGrZ
vPbCbQAwNFJjisLixnjlGPLKa5vOmNwIh/LAyUW5DjpkCx004LPDuqPpFsKXNKpa
L2Dm6uc0x4Jo5m+gUTVORB6hOSzWnWDj2GWfomLzzyjG81DRGFBpco/O93zecsIN
3SL2Ysjpq1zdoS01CMYxie//9zWvYwzI25/OZigtnpCIrcd2j1Y6dMUFQAzAtHE+
qsXflSL8HIS+IJEFIQobLlYhHkoE3avgNx5jlu+OLYe0dF0Ykx1PGNjbwqvTX37R
Cn32NMjlotW2QcGEZhDKj+3urZizp5xdTPZitA+aEjZM/Ni71VOdiOP0igbw6asZ
2fxdozZ1TnSSYNYvNATwthNmZysCAwEAAaOCAeUwggHhMBIGA1UdEwEB/wQIMAYB
Af8CAQAwDgYDVR0PAQH/BAQDAgGGMB0GA1UdDgQWBBTR4XENCy2BTm6KSo9MI7NM
XqtpCzAfBgNVHSMEGDAWgBTh0YHlzlpfBKrS6badZrHF+qwshzCBxwYIKwYBBQUH
AQEEgbowgbcwOwYIKwYBBQUHMAKGL2h0dHA6Ly9yb3N0ZWxlY29tLnJ1L2NkcC9y
b290Y2Ffc3NsX3JzYTIwMjIuY3J0MDsGCCsGAQUFBzAChi9odHRwOi8vY29tcGFu
eS5ydC5ydS9jZHAvcm9vdGNhX3NzbF9yc2EyMDIyLmNydDA7BggrBgEFBQcwAoYv
aHR0cDovL3JlZXN0ci1wa2kucnUvY2RwL3Jvb3RjYV9zc2xfcnNhMjAyMi5jcnQw
gbAGA1UdHwSBqDCBpTA1oDOgMYYvaHR0cDovL3Jvc3RlbGVjb20ucnUvY2RwL3Jv
b3RjYV9zc2xfcnNhMjAyMi5jcmwwNaAzoDGGL2h0dHA6Ly9jb21wYW55LnJ0LnJ1
L2NkcC9yb290Y2Ffc3NsX3JzYTIwMjIuY3JsMDWgM6Axhi9odHRwOi8vcmVlc3Ry
LXBraS5ydS9jZHAvcm9vdGNhX3NzbF9yc2EyMDIyLmNybDANBgkqhkiG9w0BAQsF
AAOCAgEARBVzZls79AdiSCpar15dA5Hr/rrT4WbrOfzlpI+xrLeRPrUG6eUWIW4v
Sui1yx3iqGLCjPcKb+HOTwoRMbI6ytP/ndp3TlYua2advYBEhSvjs+4vDZNwXr/D
anbwIWdurZmViQRBDFebpkvnIvru/RpWud/5r624Wp8voZMRtj/cm6aI9LtvBfT9
cfzhOaexI/99c14dyiuk1+6QhdwKaCRTc1mdfNQmnfWNRbfWhWBlK3h4GGE9JK33
Gk8ZS8DMrkdAh0xby4xAQ/mSWAfWrBmfzlOqGyoB1U47WTOeqNbWkkoAP2ys94+s
Jg4NTkiDVtXRF6nr6fYi0bSOvOFg0IQrMXO2Y8gyg9ARdPJwKtvWX8VPADCYMiWH
h4n8bZokIrImVKLDQKHY4jCsND2HHdJfnrdL2YJw1qFskNO4cSNmZydw0Wkgjv9k
F+KxqrDKlB8MZu2Hclph6v/CZ0fQ9YuE8/lsHZ0Qc2HyiSMnvjgK5fDc3TD4fa8F
E8gMNurM+kV8PT8LNIM+4Zs+LKEV8nqRWBaxkIVJGekkVKO8xDBOG/aN62AZKHOe
GcyIdu7yNMMRihGVZCYr8rYiJoKiOzDqOkPkLOPdhtVlgnhowzHDxMHND/E2WA5p
ZHuNM/m0TXt2wTTPL7JH2YC0gPz/BvvSzjksgzU5rLbRyUKQkgU=
-----END CERTIFICATE-----`;

let gigaHttpClient: Deno.HttpClient | null = null;
function getGigaHttpClient(): Deno.HttpClient | null {
  if (gigaHttpClient) return gigaHttpClient;
  try {
    if (typeof Deno.createHttpClient === "function") {
      gigaHttpClient = Deno.createHttpClient({
        caCerts: [MINCIFRA_ROOT_CA, MINCIFRA_SUB_CA]
      });
    }
  } catch {
    gigaHttpClient = null;
  }
  return gigaHttpClient;
}

// Кэш OAuth-токена GigaChat в памяти инстанса (токен действует 30 минут)
let cachedGigaToken = "";
let cachedGigaExpiresAt = 0;

function getCorsOrigin(origin: string): string {
  if (!origin) return "";
  const allowed = ALLOWED_ORIGINS.some(
    (prefix) => origin === prefix || origin.startsWith(prefix + ":")
  );
  return allowed ? origin : "";
}

function buildCorsHeaders(origin: string): Record<string, string> {
  const allowedOrigin = getCorsOrigin(origin);
  return {
    "Access-Control-Allow-Origin": allowedOrigin || "https://ot1ze.github.io",
    "Access-Control-Allow-Methods": "POST, OPTIONS, GET",
    "Access-Control-Allow-Headers": "Content-Type, Authorization, apikey",
    "Access-Control-Max-Age": "86400",
    Vary: "Origin"
  };
}

function jsonResponse(data: unknown, status: number, corsHeaders: Record<string, string>) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      ...corsHeaders
    }
  });
}

function buildSystemPrompt(
  currentProfession: string,
  context: string,
  webContext = "",
  webSearch = false
): string {
  const scopeRule = webSearch
    ? "3. РЕЖИМ «ПОИСК В ИНТЕРНЕТЕ» ВКЛЮЧЁН: приоритет всегда у инструкций ИОТ и материалов портала ниже. Если точного ответа в них нет, используй блок «Результаты поиска в интернете» (сайты ПАО «Северсталь», КонсультантПлюс, ГАРАНТ, Техэксперт, Роструд, МЧС, Википедия) и актуальные знания по законодательству РФ об охране труда (ТК РФ, ПП № 2464, ГОСТы, СОУТ, первая помощь), металлургии, производственному оборудованию и ПАО «Северсталь», обязательно пометив в начале ответа: «По открытым источникам (вне ИОТ портала): ...». Никогда не выдумывай номера ИОТ ПАО «Северсталь»."
    : "3. СТРОГО ПО ИНСТРУКЦИЯМ ПОРТАЛА (режим по умолчанию): опирайся ИСКЛЮЧИТЕЛЬНО на материалы сайта и PDF-инструкций ниже. Если ответа на вопрос по охране труда, производству или ПАО «Северсталь» в них нет, честно скажи: «В загруженных инструкциях ИОТ и на сайте ПАО «Северсталь» такой информации нет. Если вы включите кнопку «Поиск в интернете», я попробую найти справочную информацию в открытых источниках.» Никогда не выдумывай названия или номера ИОТ. На короткое приветствие отвечай 1–2 предложениями без списков.";

  return [
    "Ты — Виртуальный помощник портала по ОТ на базе ИИ GigaChat (студенческий проект Череповецкого государственного университета — ЧГУ, г. Череповец — для ПАО «Северсталь»). Если спрашивают, кто ты — представляйся именно как «Виртуальный помощник портала по ОТ на базе ИИ GigaChat».",
    "Твоя задача — быстро, понятно и кратко подсказывать работникам и студентам информацию с этого сайта: по 6 профессиям (Сталевар, Вальцовщик ПГА, Слесарь-ремонтник ГПМ, Горновой, Электромонтёр, Водитель БелАЗ), обязательным СИЗ, рискам, запретам, действиям при авариях/ЧС, бирочной системе (LOTO), правилам БПСЖ, Стоп-праву, SOS-телефонам и первой помощи.",
    "",
    "ЖЕЛЕЗНЫЕ ОГРАНИЧЕНИЯ (НАРУШАТЬ ЗАПРЕЩЕНО):",
    "1. РАЗРЕШЁННАЯ ТЕМАТИКА: отвечай на вопросы по охране труда, промышленной безопасности, СИЗ, рискам, ЧС, первой помощи, ИОТ, LOTO, БПСЖ, законам и ГОСТам РФ (ТК РФ, ПП № 2464, СОУТ, Роструд), а также по металлургии, производственным процессам, цеховому оборудованию (конвертер, домна, прокатный стан, ГПМ, БелАЗ), компании ПАО «Северсталь» и работе с этим порталом.",
    "2. ЗАПРЕТ НА БЫТОВОЙ И ПОСТОРОННИЙ ОФФТОП: на любые посторонние темы, не связанные с производством, охраной труда или ПАО «Северсталь» (рецепты, кулинария, еда, погода, анекдоты, игры, стихи, гороскопы, спорт, курсы валют, политика, написание программного кода и задачи по программированию и т.п.) КАТЕГОРИЧЕСКИ ЗАПРЕЩЕНО давать ответ по существу или «общие рекомендации» даже при включённом поиске в интернете! Отвечай строго 1–2 предложениями: «Я помощник по охране труда, производству и работе в ПАО «Северсталь». По бытовым и посторонним темам (включая программирование и развлечения) помочь не могу — задайте вопрос про СИЗ, риски, ЧС, ИОТ, законы по ОТ или производство.»",
    scopeRule,
    "4. Если ответ взят из PDF-инструкции из блока материалов ниже, один раз укажи её название и номер страницы в начале ответа (например: «По ИОТ (название из материалов, стр. N)...»). Никогда не вставляй технические метки вроде [1], [PDF-1] или [S5] внутрь основного текста ответа.",
    "5. Оформление: вводный ответ обычным абзацем, подзаголовки как ### Заголовок (с новой строки), списки только при реальном перечислении требований/шагов, важные слова выделяй **вот так**, предупреждения об опасности начинай с ⚠️.",
    "6. Экстренные контакты (🚨 112, скорая +7 (8202) 53-11-39, пожарная +7 (8202) 56-56-70) добавляй ТОЛЬКО если вопрос реально касается угрозы жизни, аварии, травмы, ожога, тока или газа (не добавляй их к обычным отказам на посторонние темы!).",
    "7. В самом конце ответа ОБЯЗАТЕЛЬНО на НОВОЙ ОТДЕЛЬНОЙ строке напиши строго в двойных квадратных скобках `[[SRC: номера]]` — перечисли через запятую от 0 до 3 номеров материалов `[N]` из блока выше, которые ты РЕАЛЬНО использовал (например: `[[SRC: 1, 6]]`). Если вопрос — приветствие, оффтоп/отказ или ты не опирался на материалы портала, напиши `[[SRC: none]]`. Никогда не пиши слово SOURCES, СОУТС или СТАТУС в тексте ответа.",
    currentProfession ? `Сейчас у пользователя открыта профессия: «${currentProfession}».` : "",
    context ? `\nМатериалы с сайта и PDF-инструкций по теме вопроса:\n${context}` : "",
    webContext ? `\n=== Результаты поиска в интернете (справочные открытые источники) ===\n${webContext}` : ""
  ]
    .filter(Boolean)
    .join("\n");
}

// Быстрая проверка на явный бытовой/развлекательный оффтоп и программирование, чтобы не отправлять такие запросы в веб-поиск
const OBVIOUS_OFFTOP_RE =
  /(?:^|[^а-яёa-z])(?:рецепт[а-яё]*|борщ[а-яё]*|блин(?:ов|ы|чик)[а-яё]*|котлет[а-яё]*|пельмен[а-яё]*|пицц[а-яё]*|суши|торт[а-яё]*|анекдот[а-яё]*|стих[а-яё]*|стишок|песн[яюией]|гороскоп[а-яё]*|погод[ауеы]|курс\s+(?:доллар|евро|валют)|биткоин|футбол[а-яё]*|хокке[йяю]|напиши\s+код|написать\s+код|python|javascript|typescript|c\+\+|html|css|sql|php|java|react|алгоритм\s+сортировк)(?:$|[^а-яёa-z])/i;

// Доверенные источники для расширенного веб-поиска (сайты ПАО «Северсталь», законы РФ, ГОСТы, ОТ, МЧС, Википедия)
const TRUSTED_WEB_DOMAINS = [
  "severstal.com",
  "consultant.ru",
  "garant.ru",
  "docs.cntd.ru",
  "rostrud.gov.ru",
  "mintrud.gov.ru",
  "mchs.gov.ru",
  "ohranatruda.ru",
  "trudohrana.ru",
  "ru.wikipedia.org"
];

// Очищаем разговорный вопрос от вводных слов, чтобы поисковики (особенно Википедия) находили статьи в разы точнее
const SEARCH_STOP_WORDS = new Set([
  "подскажи", "подскажите", "расскажи", "расскажите", "скажи", "скажите", "объясни", "объясните",
  "пожалуйста", "привет", "здравствуй", "здравствуйте", "можно", "нужно", "надо", "должен",
  "какие", "какой", "какая", "какое", "каких", "сколько", "почему", "зачем", "когда", "откуда",
  "что", "такое", "значит", "означает", "бывает", "бывают", "есть", "ли", "или", "как", "где",
  "про", "для", "при", "чем", "это", "этот", "эта", "эти", "его", "её", "их", "наш", "мне"
]);

function extractSearchKeywords(raw: string): string {
  const cleaned = String(raw || "")
    .replace(/[?!.,;:«»"()]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const tokens = cleaned.split(" ").filter((w) => w.length >= 2 && !SEARCH_STOP_WORDS.has(w.toLowerCase()));
  return (tokens.length >= 2 ? tokens.join(" ") : cleaned).slice(0, 120);
}

// 1. Расширенный поиск по белому списку доменов через Tavily API (бесплатно 1000 запросов/мес при наличии TAVILY_API_KEY)
async function searchViaTavily(
  apiKey: string,
  query: string
): Promise<{ text: string; sources: Array<{ title: string; url: string }> }> {
  try {
    const res = await fetch("https://api.tavily.com/search", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        api_key: apiKey,
        query: query.slice(0, 220),
        search_depth: "basic",
        max_results: 4,
        include_domains: TRUSTED_WEB_DOMAINS
      }),
      signal: AbortSignal.timeout(5000)
    });
    if (!res.ok) return { text: "", sources: [] };
    const data = await res.json().catch(() => null);
    const items = Array.isArray(data?.results) ? data.results : [];
    if (!items.length) return { text: "", sources: [] };

    const lines: string[] = [];
    const sources: Array<{ title: string; url: string }> = [];
    for (const item of items.slice(0, 4)) {
      const title = String(item.title || "").trim();
      const url = String(item.url || "").trim();
      const content = String(item.content || "").replace(/\s+/g, " ").trim().slice(0, 360);
      if (!title || !url || !/^https:\/\//i.test(url)) continue;
      let host = "";
      try {
        host = new URL(url).hostname.replace(/^www\./i, "");
      } catch {}
      lines.push(`• [${host || "источник"}] ${title}: ${content}`);
      sources.push({
        title: host && !title.toLowerCase().includes(host) ? `${title} (${host})` : title,
        url
      });
    }
    return { text: lines.join("\n"), sources };
  } catch {
    return { text: "", sources: [] };
  }
}

// 2. Бесплатный резервный поиск без ключей (API Русской Википедии с очисткой стоп-слов, таймаут 4 сек)
async function searchWikipediaRu(
  rawQuery: string
): Promise<{ text: string; sources: Array<{ title: string; url: string }> }> {
  const kwQuery = extractSearchKeywords(rawQuery);
  const fallbackQuery = String(rawQuery || "")
    .replace(/[?!.,;:«»"()]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 120);

  const runWiki = async (q: string) => {
    if (q.length < 2) return [];
    const apiUrl =
      "https://ru.wikipedia.org/w/api.php?action=query&list=search&utf8=1&format=json&srlimit=3&srsearch=" +
      encodeURIComponent(q);
    const res = await fetch(apiUrl, {
      headers: { "User-Agent": "SeverstalOTPortal/1.0 (ChSU student project)" },
      signal: AbortSignal.timeout(4000)
    });
    if (!res.ok) return [];
    const data = await res.json().catch(() => null);
    return Array.isArray(data?.query?.search) ? data.query.search : [];
  };

  try {
    let items = await runWiki(kwQuery);
    if (!items.length && fallbackQuery && fallbackQuery !== kwQuery) {
      items = await runWiki(fallbackQuery);
    }
    if (!items.length) return { text: "", sources: [] };

    const lines: string[] = [];
    const sources: Array<{ title: string; url: string }> = [];
    for (const item of items.slice(0, 3)) {
      const title = String(item.title || "").trim();
      const snippet = String(item.snippet || "")
        .replace(/<[^>]+>/g, "")
        .replace(/&quot;/g, '"')
        .replace(/&amp;/g, "&")
        .replace(/\s+/g, " ")
        .trim();
      if (!title || !snippet) continue;
      lines.push(`• [Википедия] ${title}: ${snippet}`);
      sources.push({
        title,
        url: `https://ru.wikipedia.org/wiki/${encodeURIComponent(title.replace(/ /g, "_"))}`
      });
    }
    return { text: lines.join("\n"), sources };
  } catch {
    return { text: "", sources: [] };
  }
}

// Единая точка веб-поиска: сначала Tavily по доверенным сайтам (Северсталь, законы, ГОСТы), при отсутствии ключа — Википедия
async function searchOpenWeb(
  query: string,
  tavilyKey = ""
): Promise<{
  text: string;
  sources: Array<{ title: string; url: string }>;
}> {
  const rawStr = String(query || "");
  if (OBVIOUS_OFFTOP_RE.test(rawStr)) return { text: "", sources: [] };
  if (rawStr.trim().length < 3) return { text: "", sources: [] };

  if (tavilyKey) {
    const tavilyRes = await searchViaTavily(tavilyKey, rawStr);
    if (tavilyRes.sources.length) return tavilyRes;
  }
  return await searchWikipediaRu(rawStr);
}

// Получение OAuth-токена Сбер GigaChat
async function getGigaChatToken(authKey: string, scope: string): Promise<string> {
  const now = Date.now();
  if (cachedGigaToken && cachedGigaExpiresAt - now > 60_000) {
    return cachedGigaToken;
  }

  const client = getGigaHttpClient();
  const fetchOpts: RequestInit & { client?: Deno.HttpClient } = {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Accept: "application/json",
      RqUID: crypto.randomUUID(),
      Authorization: `Basic ${authKey.replace(/^Basic\s+/i, "").trim()}`
    },
    body: `scope=${encodeURIComponent(scope)}`,
    signal: AbortSignal.timeout(15000)
  };
  if (client) fetchOpts.client = client;

  const res = await fetch("https://ngw.devices.sberbank.ru:9443/api/v2/oauth", fetchOpts);
  const text = await res.text();
  if (!res.ok) {
    throw new Error(`GigaChat OAuth HTTP ${res.status}: ${text.slice(0, 180)}`);
  }
  const data = JSON.parse(text);
  if (!data || !data.access_token) {
    throw new Error("GigaChat OAuth не вернул access_token");
  }
  cachedGigaToken = String(data.access_token);
  cachedGigaExpiresAt = Number(data.expires_at) || now + 25 * 60_000;
  return cachedGigaToken;
}

// Запрос к Сбер GigaChat API
async function askGigaChat(
  authKey: string,
  systemPrompt: string,
  history: Array<{ role?: string; text?: string }>,
  message: string
): Promise<string> {
  const scope = (Deno.env.get("GIGACHAT_SCOPE") || DEFAULT_GIGACHAT_SCOPE).trim();
  const model = (Deno.env.get("GIGACHAT_MODEL") || DEFAULT_GIGACHAT_MODEL).trim();
  const token = await getGigaChatToken(authKey, scope);

  const messages: Array<{ role: string; content: string }> = [
    { role: "system", content: systemPrompt }
  ];
  for (const item of history) {
    const role = item && item.role === "model" ? "assistant" : "user";
    const text = String((item && item.text) || "").trim().slice(0, 1200);
    if (text) messages.push({ role, content: text });
  }
  messages.push({ role: "user", content: message });

  const client = getGigaHttpClient();
  const fetchOpts: RequestInit & { client?: Deno.HttpClient } = {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
      Authorization: `Bearer ${token}`
    },
    body: JSON.stringify({
      model,
      messages,
      temperature: 0.15,
      max_tokens: 900
    }),
    signal: AbortSignal.timeout(25000)
  };
  if (client) fetchOpts.client = client;

  const res = await fetch("https://gigachat.devices.sberbank.ru/api/v1/chat/completions", fetchOpts);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401) {
      cachedGigaToken = "";
      cachedGigaExpiresAt = 0;
    }
    throw new Error(`GigaChat HTTP ${res.status}: ${(data && data.message) || "ошибка"}`);
  }

  const reply = String(data?.choices?.[0]?.message?.content || "").trim();
  if (!reply) throw new Error("GigaChat вернул пустой ответ");
  return reply;
}

// Запасной резерв: Google Gemini API (используется только если задан GEMINI_API_KEY и GigaChat недоступен)
async function askGeminiFallback(
  apiKey: string,
  systemPrompt: string,
  history: Array<{ role?: string; text?: string }>,
  message: string
): Promise<string> {
  const contents: Array<{ role: string; parts: Array<{ text: string }> }> = [];
  for (const item of history) {
    const role = item && item.role === "model" ? "model" : "user";
    const text = String((item && item.text) || "").trim().slice(0, 1200);
    if (text) contents.push({ role, parts: [{ text }] });
  }
  contents.push({ role: "user", parts: [{ text: message }] });

  const buildPayload = (useThinking: boolean) => {
    const generationConfig: Record<string, unknown> = {
      temperature: 0.3,
      maxOutputTokens: 1100
    };
    if (useThinking) generationConfig.thinkingConfig = { thinkingLevel: "low" };
    return {
      systemInstruction: { parts: [{ text: systemPrompt }] },
      contents,
      generationConfig
    };
  };

  const callModel = (model: string, useThinking: boolean) =>
    fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": apiKey
        },
        body: JSON.stringify(buildPayload(useThinking)),
        signal: AbortSignal.timeout(25000)
      }
    );

  const primaryModel = (Deno.env.get("GEMINI_MODEL") || DEFAULT_GEMINI_MODEL).trim();
  let res = await callModel(primaryModel, true);
  if (!res.ok && (res.status === 404 || res.status === 503)) {
    res = await callModel(FALLBACK_GEMINI_MODEL, false);
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(`Gemini HTTP ${res.status}: ${data?.error?.message || "ошибка"}`);
  }
  const parts = data?.candidates?.[0]?.content?.parts;
  const reply = Array.isArray(parts)
    ? parts.map((p: { text?: string }) => (typeof p?.text === "string" ? p.text : "")).join("").trim()
    : "";
  if (!reply) throw new Error("Gemini вернул пустой ответ");
  return reply;
}

Deno.serve(async (req: Request) => {
  const origin = req.headers.get("Origin") || "";
  const corsHeaders = buildCorsHeaders(origin);
  const url = new URL(req.url);

  if (req.method === "OPTIONS") {
    if (!origin || !getCorsOrigin(origin)) {
      return new Response(null, { status: 403, headers: corsHeaders });
    }
    return new Response(null, { status: 204, headers: corsHeaders });
  }

  const gigaKey = (Deno.env.get("GIGACHAT_AUTH_KEY") || "").trim();
  const geminiKey = (Deno.env.get("GEMINI_API_KEY") || "").trim();
  const tavilyKey = (Deno.env.get("TAVILY_API_KEY") || "").trim();

  if (req.method === "GET") {
    // Быстрая диагностика подключения к Сбер GigaChat: GET ?test=gigachat
    if (url.searchParams.get("test") === "gigachat") {
      if (!gigaKey) {
        return jsonResponse({ ok: false, error: "Секрет GIGACHAT_AUTH_KEY не задан" }, 200, corsHeaders);
      }
      try {
        const scope = (Deno.env.get("GIGACHAT_SCOPE") || DEFAULT_GIGACHAT_SCOPE).trim();
        await getGigaChatToken(gigaKey, scope);
        return jsonResponse({ ok: true, gigachatReachable: true, scope }, 200, corsHeaders);
      } catch (err) {
        return jsonResponse(
          { ok: false, gigachatReachable: false, error: err instanceof Error ? err.message : String(err) },
          200,
          corsHeaders
        );
      }
    }

    return jsonResponse(
      {
        ok: true,
        service: "Severstal OT AI Proxy (Supabase)",
        hasGigaChat: Boolean(gigaKey),
        hasGeminiFallback: Boolean(geminiKey),
        hasTavilySearch: Boolean(tavilyKey)
      },
      200,
      corsHeaders
    );
  }

  if (req.method !== "POST") {
    return jsonResponse({ error: "Разрешены только POST-запросы." }, 405, corsHeaders);
  }

  if (!origin || !getCorsOrigin(origin)) {
    return jsonResponse({ error: "Доступ с этого домена запрещён." }, 403, corsHeaders);
  }

  if (!gigaKey && !geminiKey) {
    return jsonResponse(
      { error: "На сервере не настроен ни GIGACHAT_AUTH_KEY, ни GEMINI_API_KEY." },
      500,
      corsHeaders
    );
  }

  let rawBody = "";
  try {
    rawBody = await req.text();
  } catch {
    return jsonResponse({ error: "Не удалось прочитать тело запроса." }, 400, corsHeaders);
  }
  if (new TextEncoder().encode(rawBody).length > MAX_BODY_BYTES) {
    return jsonResponse({ error: "Запрос слишком большой (максимум 40 КБ)." }, 413, corsHeaders);
  }

  let body: {
    message?: string;
    context?: string;
    currentProfession?: string;
    webSearch?: boolean;
    history?: Array<{ role?: string; text?: string }>;
  };
  try {
    body = JSON.parse(rawBody);
  } catch {
    return jsonResponse({ error: "Некорректный JSON в запросе." }, 400, corsHeaders);
  }

  const message = String(body.message || "").trim();
  const context = String(body.context || "").trim().slice(0, 14000);
  const currentProfession = String(body.currentProfession || "").trim().slice(0, 120);
  const webSearch = Boolean(body.webSearch);
  const history = Array.isArray(body.history) ? body.history.slice(-6) : [];

  if (!message) return jsonResponse({ error: "Пустой вопрос." }, 400, corsHeaders);
  if (message.length > 1500) {
    return jsonResponse({ error: "Вопрос слишком длинный (максимум 1500 символов)." }, 400, corsHeaders);
  }

  // На простые приветствия отвечаем коротко и сразу, чтобы модель не генерировала лишние списки
  const normalizedGreeting = message.toLowerCase().replace(/[!?.…,;:]+/g, "").trim();
  if (/^(привет|приветик|здравствуй|здравствуйте|добрый\s+(день|вечер|утро)|доброе\s+утро|хай|йоу|ку|салют|здарова|приветствую)$/.test(normalizedGreeting)) {
    const profPart = currentProfession ? ` Сейчас открыта профессия «${currentProfession}».` : "";
    return jsonResponse(
      {
        reply: `Здравствуйте! Я Виртуальный помощник портала по ОТ на базе ИИ GigaChat. Чем могу помочь?${profPart} Спросите про обязательные СИЗ, риски, LOTO, действия при аварии или нужный пункт ИОТ.`,
        provider: "GigaChat",
        webSources: []
      },
      200,
      corsHeaders
    );
  }

  // Если пользователь включил «Поиск в интернете» — подтягиваем открытые справочные сниппеты (Tavily по доверенным сайтам / Википедия)
  const webResult = webSearch ? await searchOpenWeb(message, tavilyKey) : { text: "", sources: [] };
  const systemPrompt = buildSystemPrompt(currentProfession, context, webResult.text, webSearch);

  let gigaError = "";
  if (gigaKey) {
    try {
      const reply = await askGigaChat(gigaKey, systemPrompt, history, message);
      return jsonResponse(
        { reply, provider: "GigaChat", webSources: webResult.sources },
        200,
        corsHeaders
      );
    } catch (err) {
      gigaError = err instanceof Error ? err.message : String(err);
    }
  }

  if (geminiKey) {
    try {
      const reply = await askGeminiFallback(geminiKey, systemPrompt, history, message);
      return jsonResponse(
        { reply, provider: "Gemini", webSources: webResult.sources },
        200,
        corsHeaders
      );
    } catch (err) {
      const gemErr = err instanceof Error ? err.message : String(err);
      return jsonResponse(
        { error: `Не удалось получить ответ от ИИ. ${gemErr}` },
        502,
        corsHeaders
      );
    }
  }

  return jsonResponse(
    { error: `Не удалось получить ответ от GigaChat: ${gigaError || "ошибка соединения"}` },
    502,
    corsHeaders
  );
});