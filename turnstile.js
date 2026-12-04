// Cloudflare Turnstile for protected requests.
// Every request needs a fresh single-use token, sent as the X-Turnstile-Token header.
var TURNSTILE_SITEKEY = "0x4AAAAAAGclzHrR5VtJ673f";
var TURNSTILE_CONTAINER_ID = "ts-groq";

function tsEnsureContainer() {
  var el = document.getElementById(TURNSTILE_CONTAINER_ID);
  if (!el) {
    el = document.createElement("div");
    el.id = TURNSTILE_CONTAINER_ID;
    el.style.position = "fixed";
    el.style.bottom = "8px";
    el.style.right = "8px";
    el.style.zIndex = "1000";
    document.body.appendChild(el);
  }
  return el;
}

// Resolves with a fresh token. Rejects if the challenge fails or times out.
function getTurnstileToken() {
  return new Promise(function (resolve, reject) {
    var widgetId;
    var settled = false;
    var timeout;

    function finish(error, token) {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      if (widgetId !== undefined) window.turnstile.remove(widgetId);
      if (error) {
        error.name = "TurnstileError";
        reject(error);
      } else {
        resolve(token);
      }
    }

    function go() {
      try {
        tsEnsureContainer();
        widgetId = window.turnstile.render("#" + TURNSTILE_CONTAINER_ID, {
          sitekey: TURNSTILE_SITEKEY,
          size: "invisible",
          callback: function (token) { finish(null, token); },
          "error-callback": function () { finish(new Error("Turnstile challenge failed")); },
          "expired-callback": function () { finish(new Error("Turnstile token expired")); }
        });
        timeout = setTimeout(function () { finish(new Error("Turnstile challenge timed out")); }, 120000);
        window.turnstile.execute(widgetId);
      } catch (e) {
        finish(e instanceof Error ? e : new Error("Turnstile challenge failed"));
      }
    }
    if (window.turnstile) return go();
    // api.js is loaded async; wait for it.
    var tries = 0;
    var t = setInterval(function () {
      tries++;
      if (window.turnstile) { clearInterval(t); go(); }
      else if (tries > 100) { clearInterval(t); reject(new Error("Turnstile failed to load")); }
    }, 100);
  });
}

// Adds a fresh token to every protected request.
function turnstileFetch(url, init) {
  return getTurnstileToken().then(function (token) {
    var headers = Object.assign({}, (init && init.headers) || {}, { "X-Turnstile-Token": token });
    return fetch(url, Object.assign({}, init, { headers: headers }));
  });
}

// Drop-in replacement for fetch() to the Groq proxy.
function groqFetch(url, init) {
  return turnstileFetch(url, init);
}
