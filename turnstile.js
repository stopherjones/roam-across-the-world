// Cloudflare Turnstile for the Groq proxy.
// Every proxy request needs a fresh single-use token, sent as the X-Turnstile-Token header.
// The widget is rendered invisibly (or in managed mode) into a hidden container.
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
    function go() {
      tsEnsureContainer();
      var id = window.turnstile.render("#" + TURNSTILE_CONTAINER_ID, {
        sitekey: TURNSTILE_SITEKEY,
        callback: function (token) { window.turnstile.remove(id); resolve(token); },
        "error-callback": function () { window.turnstile.remove(id); reject(new Error("Turnstile challenge failed")); },
        "expired-callback": function () { window.turnstile.remove(id); reject(new Error("Turnstile token expired")); }
      });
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

// Drop-in replacement for fetch() to the Groq proxy. Adds a fresh token to each call.
function groqFetch(url, init) {
  return getTurnstileToken().then(function (token) {
    var headers = Object.assign({}, (init && init.headers) || {}, { "X-Turnstile-Token": token });
    return fetch(url, Object.assign({}, init, { headers: headers }));
  });
}
