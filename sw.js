// Service Worker для автономной работы портала (v88)
// Кэширует интерфейс, данные инструкций, картинки СИЗ и QR-коды.
// Тяжёлые видео и PDF не кэшируются заранее, чтобы не перегружать память телефона.

const CACHE_NAME = "severstal-ot-v262";
const DOCS_CACHE_NAME = "severstal-ot-docs-v1";
const PDF_INDEX_CACHE = "severstal-ot-pdf-index-v1";

const CORE_ASSETS = [
  "./",
  "./index.html",
  "./manifest.json",
  "./css/01-base-layout.css?v=262",
  "./css/02-profession-features.css?v=262",
  "./css/03-workshop-mode.css?v=262",
  "./css/04-dark-theme-mobile.css?v=262",
  "./css/05-roles-and-polish.css?v=262",
  "./css/components.css?v=262",
  "./css/06-severstal-digital.css?v=262",
  "./css/07-ai-assistant.css?v=262",
  "./css/08-stitch-home-v3.css?v=262",
  "./css/09-stitch-system-v3.css?v=262",
  "./css/10-stitch-tabs-v3.css?v=262",
  "./css/11-stitch-modals-ai-v3.css?v=262",
  "./js/utils.js?v=262",
  "./js/data/base.js?v=262",
  "./js/data/steelmaker.js?v=262",
  "./js/data/roller.js?v=262",
  "./js/data/mechanic.js?v=262",
  "./js/data/blast_furnace.js?v=262",
  "./js/data/electrician.js?v=262",
  "./js/data/belaz.js?v=262",
  "./js/data/standards.js?v=262",
  "./js/modules/bg-theme.js?v=262",
  "./js/modules/global-search.js?v=262",
  "./js/modules/safety-standards.js?v=262",
  "./js/modules/signs-trainer.js?v=262",
  "./js/modules/onboarding.js?v=262",
  "./js/modules/ppe-trainer.js?v=262",
  "./js/modules/quiz.js?v=262",
  "./js/modules/glossary-sos.js?v=262",
  "./js/modules/master-team.js?v=262",
  "./js/modules/hazards.js?v=262",
  "./js/modules/ai-assistant.js?v=262",
  "./js/app.js?v=262",
  "./media/brand/logo_color.png",
  "./media/brand/logo_white.png",
  "./media/brand/symbol_red.png",
  "./media/brand/symbol_white.png",
  "./media/brand/unity_blue.png",
  "./media/brand/unity_white.png",
  "./media/brand/app_icon_192.png",
  "./media/brand/app_icon_512.png",
  "./media/scenes/steelmaker.webp",
  "./media/scenes/roller.webp",
  "./media/scenes/mechanic.webp",
  "./media/scenes/blast_furnace.webp",
  "./media/scenes/electrician.webp",
  "./media/scenes/belaz.webp",
  "./media/professions/steelmaker.webp",
  "./media/professions/roller.webp",
  "./media/professions/mechanic.webp",
  "./media/professions/blast_furnace.webp",
  "./media/professions/electrician.webp",
  "./media/professions/belaz.webp",
  "./media/professions_covers/steelmaker.webp",
  "./media/professions_covers/roller.webp",
  "./media/professions_covers/mechanic.webp",
  "./media/professions_covers/blast_furnace.webp",
  "./media/professions_covers/electrician.webp",
  "./media/professions_covers/belaz.webp",
  "./media/professions_square/steelmaker.webp",
  "./media/professions_square/roller.webp",
  "./media/professions_square/mechanic.webp",
  "./media/professions_square/blast_furnace.webp",
  "./media/professions_square/electrician.webp",
  "./media/professions_square/belaz.webp",
  "./media/ppe/steelmaker_1.webp",
  "./media/ppe/steelmaker_2.webp",
  "./media/ppe/steelmaker_3.webp",
  "./media/ppe/steelmaker_4.webp",
  "./media/ppe/roller_1.webp",
  "./media/ppe/roller_2.webp",
  "./media/ppe/roller_3.webp",
  "./media/ppe/roller_4.webp",
  "./media/ppe/mechanic_1.webp",
  "./media/ppe/mechanic_2.webp",
  "./media/ppe/mechanic_3.webp",
  "./media/ppe/mechanic_4.webp",
  "./media/ppe/blast_furnace_1.webp",
  "./media/ppe/blast_furnace_2.webp",
  "./media/ppe/blast_furnace_3.webp",
  "./media/ppe/blast_furnace_4.webp",
  "./media/ppe/electrician_1.webp",
  "./media/ppe/electrician_2.webp",
  "./media/ppe/electrician_3.webp",
  "./media/ppe/electrician_4.webp",
  "./media/ppe/belaz_1.webp",
  "./media/ppe/belaz_2.webp",
  "./media/ppe/belaz_3.webp",
  "./media/ppe/belaz_4.webp",
  "./media/qr/steelmaker.png",
  "./media/qr/roller.png",
  "./media/qr/mechanic.png",
  "./media/qr/blast_furnace.png",
  "./media/qr/electrician.png",
  "./media/qr/belaz.png",
  "./media/signs/sign_stop_people.webp",
  "./media/signs/sign_danger_zone.webp",
  "./media/signs/sign_ppe_required.webp",
  "./media/signs/sign_no_fire.svg",
  "./media/signs/sign_electric_shock.svg",
  "./media/signs/sign_crane_transport.svg",
  "./media/signs/sign_ear_protection.svg",
  "./media/signs/sign_exit.svg",
  "./media/signs/sign_first_aid.svg",
  "./media/signs/sign_hot_surface.svg",
  "./media/signs/sign_gas_hazard.svg",
  "./media/signs/sign_no_entry.svg",
  "./media/signs/sign_no_phone.svg",
  "./media/signs/sign_gloves_required.svg",
  "./media/signs/sign_harness_required.svg",
  "./media/ppe_trainer/steelmaker_1_1.webp",
  "./media/ppe_trainer/steelmaker_1_2.webp",
  "./media/ppe_trainer/steelmaker_1_3.webp",
  "./media/ppe_trainer/steelmaker_2_1.webp",
  "./media/ppe_trainer/steelmaker_2_2.webp",
  "./media/ppe_trainer/steelmaker_2_3.webp",
  "./media/ppe_trainer/steelmaker_3_1.webp",
  "./media/ppe_trainer/steelmaker_3_2.webp",
  "./media/ppe_trainer/steelmaker_3_3.webp",
  "./media/ppe_trainer/steelmaker_4_1.webp",
  "./media/ppe_trainer/steelmaker_4_2.webp",
  "./media/ppe_trainer/steelmaker_4_3.webp",
  "./media/ppe_trainer/steelmaker_5_1.webp",
  "./media/ppe_trainer/steelmaker_5_2.webp",
  "./media/ppe_trainer/steelmaker_5_3.webp",
  "./media/ppe_trainer/roller_1_1.webp",
  "./media/ppe_trainer/roller_1_3.webp",
  "./media/ppe_trainer/roller_2_1.webp",
  "./media/ppe_trainer/roller_3_1.webp",
  "./media/ppe_trainer/roller_3_2.webp",
  "./media/ppe_trainer/mechanic_1_1.webp",
  "./media/ppe_trainer/mechanic_1_2.webp",
  "./media/ppe_trainer/mechanic_1_3.webp",
  "./media/ppe_trainer/mechanic_2_1.webp",
  "./media/ppe_trainer/mechanic_2_2.webp",
  "./media/ppe_trainer/mechanic_3_1.webp",
  "./media/ppe_trainer/mechanic_3_2.webp",
  "./media/ppe_trainer/blast_furnace_1_1.webp",
  "./media/ppe_trainer/blast_furnace_2_1.webp",
  "./media/ppe_trainer/blast_furnace_3_1.webp"
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      // Кэшируем файлы по одному, чтобы случайная ошибка одного ресурса не сорвала установку
      return Promise.allSettled(CORE_ASSETS.map((url) => cache.add(url)));
    })
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((k) => k !== CACHE_NAME && k !== DOCS_CACHE_NAME && k !== PDF_INDEX_CACHE)
          .map((k) => caches.delete(k))
      )
    )
  );
  self.clients.claim();
});

// Запрос к сети с ограничением ожидания (по умолчанию 3 секунды для слабого интернета в цеху)
function fetchWithTimeout(req, ms = 3000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  return fetch(req, { signal: controller.signal }).finally(() => clearTimeout(timer));
}

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;

  const url = new URL(req.url);
  // Не перехватываем внешние API (Supabase, Google Fonts) и видео-потоки
  if (url.origin !== self.location.origin) return;
  if (url.pathname.endsWith(".mp4")) return;

  // Для HTML/CSS/JS — сначала сеть с таймаутом 3 сек, при задержке или потере сети — кэш
  const isCodeOrDoc =
    req.mode === "navigate" ||
    url.pathname.endsWith(".html") ||
    url.pathname.endsWith(".css") ||
    url.pathname.endsWith(".js");

  if (isCodeOrDoc) {
    event.respondWith(
      fetchWithTimeout(req, 3000)
        .then((networkRes) => {
          if (networkRes && networkRes.ok) {
            const copy = networkRes.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(req, copy));
          }
          return networkRes;
        })
        .catch(() =>
          caches.match(req, { ignoreSearch: true }).then((cached) => {
            if (cached) return cached;
            // При самом первом визите, если файла ещё нет в кэше, не обрываем медленный 3G насовсем
            return fetch(req)
              .then((fallbackRes) => {
                if (fallbackRes && fallbackRes.ok) {
                  const copy = fallbackRes.clone();
                  caches.open(CACHE_NAME).then((cache) => cache.put(req, copy));
                }
                return fallbackRes;
              })
              .catch(() => {
                if (req.mode === "navigate") return caches.match("./index.html");
                return new Response("", { status: 504 });
              });
          })
        )
    );
    return;
  }

  // Лёгкие JSON-индексы ИОТ храним в отдельном постоянном кэше, чтобы они не стирались при обновлении версии
  if (url.pathname.includes("/js/data/pdf-index/") && url.pathname.endsWith(".json")) {
    event.respondWith(
      caches.open(PDF_INDEX_CACHE).then((cache) =>
        cache.match(req, { ignoreSearch: true }).then((cached) => {
          if (cached) return cached;
          return fetch(req).then((networkRes) => {
            if (networkRes && networkRes.ok) {
              cache.put(req, networkRes.clone());
            }
            return networkRes;
          });
        })
      )
    );
    return;
  }

  // Для картинок и QR-кодов — сначала кэш, затем сеть
  event.respondWith(
    caches.match(req, { ignoreSearch: true }).then((cached) => {
      if (cached) return cached;
      return fetch(req).then((networkRes) => {
        if (networkRes && networkRes.ok && !url.pathname.endsWith(".pdf")) {
          const copy = networkRes.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(req, copy));
        }
        return networkRes;
      });
    })
  );
});
