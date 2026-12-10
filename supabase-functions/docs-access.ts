// Supabase Edge Function: docs-access
// Серверная проверка пароля и безопасная выдача PDF ИОТ из приватного bucket `iot-docs`.
// Работает на домене *.supabase.co (доступно в РФ без VPN).
//
// Как развернуть в панели Supabase (2 минуты):
// 1. В левом меню Supabase: Edge Functions -> Deploy a new function -> Via Editor.
// 2. Имя функции: docs-access
// 3. Вставить этот код и нажать Deploy.
// 4. В настройках функции (Details) ВЫКЛЮЧИТЬ "Verify JWT with legacy secret" (Enforce JWT = OFF).
// 5. В разделе Edge Functions -> Secrets добавить 1 секрет:
//      Name:  DOCS_PASSWORD
//      Value: ваш пароль для доступа к PDF
//    (Переменные SUPABASE_URL и SUPABASE_SERVICE_ROLE_KEY в Supabase доступны автоматически!)

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const ALLOWED_ORIGINS = [
  "https://ot1ze.github.io",
  "http://localhost",
  "http://127.0.0.1"
];

const BUCKET_NAME = "iot-docs";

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

function timingSafeEqualStrings(a: string, b: string): boolean {
  const maxLen = Math.max(a.length, b.length);
  let diff = a.length ^ b.length;
  for (let i = 0; i < maxLen; i++) {
    const codeA = i < a.length ? a.charCodeAt(i) : 0;
    const codeB = i < b.length ? b.charCodeAt(i) : 0;
    diff |= codeA ^ codeB;
  }
  return diff === 0;
}

Deno.serve(async (req: Request) => {
  const origin = req.headers.get("Origin") || "";
  const corsHeaders = buildCorsHeaders(origin);

  // 1. CORS preflight
  if (req.method === "OPTIONS") {
    if (!origin || !getCorsOrigin(origin)) {
      return new Response(null, { status: 403, headers: corsHeaders });
    }
    return new Response(null, { status: 204, headers: corsHeaders });
  }

  // 2. Простая проверка статуса при открытии в браузере
  if (req.method === "GET") {
    const hasPass = Boolean(Deno.env.get("DOCS_PASSWORD"));
    return jsonResponse({ ok: true, service: "Severstal OT Docs (Supabase)", hasDocsPass: hasPass }, 200, corsHeaders);
  }

  if (req.method !== "POST") {
    return jsonResponse({ error: "Разрешены только POST-запросы." }, 405, corsHeaders);
  }

  if (!origin || !getCorsOrigin(origin)) {
    return jsonResponse({ error: "Доступ с этого домена запрещён." }, 403, corsHeaders);
  }

  const expectedPass = Deno.env.get("DOCS_PASSWORD") || "";
  if (!expectedPass) {
    return jsonResponse({ error: "В Supabase Secrets не задан DOCS_PASSWORD." }, 500, corsHeaders);
  }

  let body: { action?: string; password?: string; file?: string };
  try {
    body = await req.json();
  } catch {
    return jsonResponse({ error: "Некорректный JSON в запросе." }, 400, corsHeaders);
  }

  const providedPass = String((body && body.password) || "");
  if (!providedPass || !timingSafeEqualStrings(providedPass, expectedPass)) {
    return jsonResponse({ ok: false, error: "Неверный пароль доступа к ИОТ." }, 403, corsHeaders);
  }

  const action = String((body && body.action) || "verify");
  if (action === "verify") {
    return jsonResponse({ ok: true }, 200, corsHeaders);
  }

  if (action === "file") {
    const rawFile = String((body && body.file) || "").trim();
    const fileName = rawFile.split("/").pop()?.split("?")[0] || "";
    if (!/^[a-z0-9_-]+\.pdf$/i.test(fileName)) {
      return jsonResponse({ error: "Недопустимое имя PDF-файла." }, 400, corsHeaders);
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL") || "";
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
    const supabase = createClient(supabaseUrl, serviceKey);

    const { data, error } = await supabase.storage.from(BUCKET_NAME).download(fileName);
    if (error || !data) {
      return jsonResponse({ error: "PDF-файл не найден в закрытом хранилище." }, 404, corsHeaders);
    }

    return new Response(data, {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `inline; filename="${fileName}"`,
        "Cache-Control": "no-store",
        ...corsHeaders
      }
    });
  }

  return jsonResponse({ error: "Неизвестное действие." }, 400, corsHeaders);
});
