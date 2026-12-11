// Базовые утилиты, хэширование SHA-256 и фирменные диалоги подтверждения/уведомления (v130)
(function () {
  "use strict";

  // Текущая дата в формате ГГГГ-ММ-ДД
  function getTodayISO() {
    const d = new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return `${y}-${m}-${day}`;
  }

  // Короткая дата ДД.ММ.ГГГГ
  function formatShortDateRU(tsOrIso) {
    if (!tsOrIso) return "—";
    const d = new Date(tsOrIso);
    return Number.isFinite(d.getTime()) ? d.toLocaleDateString("ru-RU") : "—";
  }

  // Универсальное экранирование HTML для пользовательского ввода
  function esc(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  // Русское склонение числительных: 1 протокол, 2 протокола, 5 протоколов
  function plural(n, one, few, many) {
    const m10 = n % 10;
    const m100 = n % 100;
    if (m10 === 1 && m100 !== 11) return one;
    if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return few;
    return many;
  }

  // Чистый JS-резерв SHA-256 (на случай открытия без HTTPS/crypto.subtle, без хранения открытых паролей)
  function sha256PureJS(str) {
    const utf8 = unescape(encodeURIComponent(str));
    const words = [];
    for (let i = 0; i < utf8.length; i++) {
      words[i >> 2] |= utf8.charCodeAt(i) << (24 - (i % 4) * 8);
    }
    words[utf8.length >> 2] |= 0x80 << (24 - (utf8.length % 4) * 8);
    const bitLen = utf8.length * 8;
    const totalWords = (((utf8.length + 8) >> 6) + 1) * 16;
    words.length = totalWords;
    words[totalWords - 1] = bitLen;

    const K = [
      0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
      0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
      0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
      0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
      0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
      0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
      0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
      0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
    ];
    let H = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
    const rotr = (x, n) => (x >>> n) | (x << (32 - n));

    for (let i = 0; i < words.length; i += 16) {
      const w = new Array(64);
      for (let t = 0; t < 16; t++) w[t] = words[i + t] | 0;
      for (let t = 16; t < 64; t++) {
        const s0 = rotr(w[t - 15], 7) ^ rotr(w[t - 15], 18) ^ (w[t - 15] >>> 3);
        const s1 = rotr(w[t - 2], 17) ^ rotr(w[t - 2], 19) ^ (w[t - 2] >>> 10);
        w[t] = (w[t - 16] + s0 + w[t - 7] + s1) | 0;
      }
      let [a, b, c, d, e, f, g, h] = H;
      for (let t = 0; t < 64; t++) {
        const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
        const ch = (e & f) ^ (~e & g);
        const temp1 = (h + S1 + ch + K[t] + w[t]) | 0;
        const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
        const maj = (a & b) ^ (a & c) ^ (b & c);
        const temp2 = (S0 + maj) | 0;
        h = g; g = f; f = e; e = (d + temp1) | 0;
        d = c; c = b; b = a; a = (temp1 + temp2) | 0;
      }
      H = [
        (H[0] + a) | 0, (H[1] + b) | 0, (H[2] + c) | 0, (H[3] + d) | 0,
        (H[4] + e) | 0, (H[5] + f) | 0, (H[6] + g) | 0, (H[7] + h) | 0
      ];
    }
    return H.map((v) => (v >>> 0).toString(16).padStart(8, "0")).join("");
  }

  async function sha256(str) {
    if (window.crypto && window.crypto.subtle) {
      const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(str));
      return Array.from(new Uint8Array(buf))
        .map((b) => b.toString(16).padStart(2, "0"))
        .join("");
    }
    return sha256PureJS(str);
  }

  // Единое фирменное модальное окно вместо системных alert / confirm
  function ensureSystemDialog() {
    let dlg = document.getElementById("appSystemDialog");
    if (dlg) return dlg;
    dlg = document.createElement("dialog");
    dlg.id = "appSystemDialog";
    dlg.className = "dialog app-system-dialog";
    dlg.innerHTML = `
      <div class="dialog-header">
        <h3 id="appSysDlgTitle">Подтверждение</h3>
        <button type="button" id="appSysDlgClose" class="btn-close" aria-label="Закрыть">&times;</button>
      </div>
      <div class="dialog-body app-sys-dlg-body">
        <p id="appSysDlgMsg" class="app-sys-dlg-msg"></p>
        <div class="app-sys-dlg-actions">
          <button type="button" id="appSysDlgCancel" class="btn btn-secondary">Отмена</button>
          <button type="button" id="appSysDlgOk" class="btn btn-primary-sm">Понятно</button>
        </div>
      </div>
    `;
    document.body.appendChild(dlg);
    return dlg;
  }

  function showAppDialog({ title = "Уведомление", message = "", isConfirm = false, confirmText = "Продолжить", cancelText = "Отмена", danger = false }) {
    return new Promise((resolve) => {
      const dlg = ensureSystemDialog();
      const titleEl = dlg.querySelector("#appSysDlgTitle");
      const msgEl = dlg.querySelector("#appSysDlgMsg");
      const okBtn = dlg.querySelector("#appSysDlgOk");
      const cancelBtn = dlg.querySelector("#appSysDlgCancel");
      const closeBtn = dlg.querySelector("#appSysDlgClose");

      titleEl.textContent = title;
      msgEl.textContent = message;
      okBtn.textContent = confirmText;
      okBtn.className = danger ? "btn btn-sos" : "btn btn-primary-sm";
      cancelBtn.textContent = cancelText;
      cancelBtn.hidden = !isConfirm;

      let settled = false;
      const done = (val) => {
        if (settled) return;
        settled = true;
        okBtn.removeEventListener("click", onOk);
        cancelBtn.removeEventListener("click", onCancel);
        closeBtn.removeEventListener("click", onCancel);
        dlg.removeEventListener("cancel", onDialogCancel);
        dlg.removeEventListener("click", onBackdrop);
        if (dlg.open) dlg.close();
        resolve(val);
      };
      const onOk = () => done(true);
      const onCancel = () => done(false);
      const onDialogCancel = (e) => {
        e.preventDefault();
        done(false);
      };
      const onBackdrop = (e) => {
        if (e.target === dlg) done(false);
      };

      okBtn.addEventListener("click", onOk);
      cancelBtn.addEventListener("click", onCancel);
      closeBtn.addEventListener("click", onCancel);
      dlg.addEventListener("cancel", onDialogCancel);
      dlg.addEventListener("click", onBackdrop);

      dlg.showModal();
    });
  }

  function showAppAlert(message, title = "Подсказка") {
    return showAppDialog({ title, message, isConfirm: false, confirmText: "Понятно", danger: false });
  }

  function showAppConfirm(message, title = "Подтвердите действие", confirmText = "Удалить", danger = true) {
    return showAppDialog({ title, message, isConfirm: true, confirmText, cancelText: "Отмена", danger });
  }

  // Создание контроллера голосового ввода (Web Speech API, ru-RU)
  // Возвращает null, если браузер не поддерживает распознавание речи
  function createVoiceInput({ onStart, onInterim, onFinal, onEnd, onError } = {}) {
    const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRec) return null;

    let recognition = null;
    let isListening = false;

    const ERROR_MESSAGES = {
      "not-allowed": "Доступ к микрофону запрещён. Разрешите микрофон в настройках браузера.",
      "service-not-allowed": "Голосовой ввод заблокирован настройками браузера.",
      "no-speech": "Речь не распознана. Попробуйте говорить ближе к микрофону.",
      "audio-capture": "Микрофон не найден. Проверьте подключение гарнитуры или микрофона.",
      "network": "Ошибка сети при распознавании речи. Проверьте подключение к интернету."
    };

    function stop() {
      if (recognition && isListening) {
        try {
          recognition.stop();
        } catch {}
      }
    }

    function start() {
      if (isListening) {
        stop();
        return false;
      }

      recognition = new SpeechRec();
      recognition.lang = "ru-RU";
      recognition.interimResults = true;
      recognition.continuous = false;
      recognition.maxAlternatives = 1;

      recognition.onstart = () => {
        isListening = true;
        if (typeof onStart === "function") onStart();
      };

      recognition.onresult = (event) => {
        let interimText = "";
        let finalText = "";
        for (let i = event.resultIndex; i < event.results.length; i++) {
          const transcript = String(event.results[i][0]?.transcript || "").trim();
          if (!transcript) continue;
          if (event.results[i].isFinal) {
            finalText += (finalText ? " " : "") + transcript;
          } else {
            interimText += (interimText ? " " : "") + transcript;
          }
        }
        if (interimText && typeof onInterim === "function") onInterim(interimText);
        if (finalText && typeof onFinal === "function") onFinal(finalText);
      };

      recognition.onerror = (event) => {
        const code = event && event.error ? String(event.error) : "unknown";
        if (code === "aborted") return;
        const msg = ERROR_MESSAGES[code] || "Не удалось распознать речь. Попробуйте ещё раз.";
        if (typeof onError === "function") onError(msg, code);
      };

      recognition.onend = () => {
        isListening = false;
        recognition = null;
        if (typeof onEnd === "function") onEnd();
      };

      try {
        recognition.start();
        return true;
      } catch {
        isListening = false;
        recognition = null;
        if (typeof onError === "function") {
          onError("Не удалось запустить микрофон. Попробуйте ещё раз.", "start-failed");
        }
        return false;
      }
    }

    return {
      start,
      stop,
      isListening: () => isListening
    };
  }

  window.SAFETY_UTILS = {
    getTodayISO,
    formatShortDateRU,
    esc,
    plural,
    sha256,
    showAppAlert,
    showAppConfirm,
    createVoiceInput
  };
})();
