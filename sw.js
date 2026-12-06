// Service Worker для автономной работы портала (v88)
// Кэширует интерфейс, данные инструкций, картинки СИЗ и QR-коды.
// Тяжёлые видео и PDF не кэшируются заранее, чтобы не перегружать память телефона.

const CACHE_NAME = "severstal-ot-v175";
const DOCS_CACHE_NAME = "severstal-ot-docs-v1";

const CORE_ASSETS = [
  "./",
  "./index.html",
  "./manifest.json",
  "./css/01-base-layout.css?v=175",
  "./css/02-profession-features.css?v=175",
  "./css/03-workshop-mode.css?v=175",
  "./css/04-dark-theme-mobile.css?v=175",
  "./css/05-roles-and-polish.css?v=175",
  "./css/components.css?v=175",
  "./css/06-severstal-digital.css?v=175",
  "./css/07-ai-assistant.css?v=175",
  "./js/utils.js?v=175",
  "./js/data/base.js?v=175",
  "./js/data/steelmaker.js?v=175",
  "./js/data/roller.js?v=175",
  "./js/data/mechanic.js?v=175",
  "./js/data/blast_furnace.js?v=175",
  "./js/data/electrician.js?v=175",
  "./js/data/belaz.js?v=175",
  "./js/data/standards.js?v=175",
  "./js/modules/bg-theme.js?v=175",
  "./js/modules/global-search.js?v=175",
  "./js/modules/safety-standards.js?v=175",
  "./js/modules/onboarding.js?v=175",
  "./js/modules/ppe-trainer.js?v=175",
  "./js/modules/quiz.js?v=175",
  "./js/modules/glossary-sos.js?v=175",
  "./js/modules/master-team.js?v=175",
  "./js/modules/hazards.js?v=175",
  "./js/modules/ai-assistant.js?v=175",
  "./js/app.js?v=175",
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
  "./media/ppe_trainer/steelmaker_1_1.webp",
  "./media/ppe_trainer/steelmaker_1_2.webp",
  "./media/ppe_trainer/steelmaker_1_3.webp",
  "./media/ppe_trainer/steelmaker_2_1.webp",
  "./media/ppe_trainer/steelmaker_2_2.webp",
  "./media/ppe_trainer/steelmaker_2_3.webp",
  "./media/ppe_trainer/steelmaker_3_1.webp",
  "./media/ppe_trainer/steelmaker_3_2.webp",
  "./media/ppe_trainer/steelmaker_3_3.webp",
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
      Promise.all(keys.filter((k) => k !== CACHE_NAME && k !== DOCS_CACHE_NAME).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;

  const url = new URL(req.url);
  // Не перехватываем внешние API (Supabase, Google Fonts) и видео-потоки
  if (url.origin !== self.location.origin) return;
  if (url.pathname.endsWith(".mp4")) return;

  // Для HTML/CSS/JS — сначала сеть (чтобы получать свежие версии), при потере сети — кэш
  const isCodeOrDoc =
    req.mode === "navigate" ||
    url.pathname.endsWith(".html") ||
    url.pathname.endsWith(".css") ||
    url.pathname.endsWith(".js");

  if (isCodeOrDoc) {
    event.respondWith(
      fetch(req)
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
            if (req.mode === "navigate") return caches.match("./index.html");
            return new Response("", { status: 504 });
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
