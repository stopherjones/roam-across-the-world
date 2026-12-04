const ALLOWED_ORIGINS = new Set([
  "https://stopherjones.github.io",
  "http://127.0.0.1:8768",
  "http://localhost:8768",
  "http://127.0.0.1:8000",
  "http://localhost:8000"
]);
const MAX_BYTES = 512 * 1024;
const TTL = 60 * 60 * 24 * 60; // 60 days
const ALLOWED_HOSTNAMES = new Set(Array.from(ALLOWED_ORIGINS, (origin) => new URL(origin).hostname));

const corsHeaders = (origin) => ({
  ...(ALLOWED_ORIGINS.has(origin) ? { "Access-Control-Allow-Origin": origin } : {}),
  "Access-Control-Allow-Methods": "GET, PUT, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, X-Turnstile-Token",
  "Access-Control-Expose-Headers": "X-Turnstile-Codes",
  "Access-Control-Max-Age": "86400",
  "Vary": "Origin"
});

export default {
  async fetch(request, env) {
    const origin = request.headers.get("Origin");
    const cors = corsHeaders(origin);
    const reply = (body, status = 200, extra = {}) =>
      new Response(body, { status, headers: { ...cors, ...extra } });

    const verifyTurnstile = async () => {
      if (!env.TURNSTILE_SECRET) {
        return { ok: false, status: 503, codes: ["missing-input-secret"] };
      }

      const token = request.headers.get("X-Turnstile-Token");
      if (!token) return { ok: false, status: 403, codes: ["missing-input-response"] };

      let verificationResponse;
      try {
        verificationResponse = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
          method: "POST",
          headers: { "Content-Type": "application/x-www-form-urlencoded" },
          body: new URLSearchParams({ secret: env.TURNSTILE_SECRET, response: token })
        });
      } catch {
        return { ok: false, status: 502, codes: ["verification-service-error"] };
      }
      if (!verificationResponse.ok) {
        return { ok: false, status: 502, codes: ["verification-service-error"] };
      }

      let verification;
      try {
        verification = await verificationResponse.json();
      } catch {
        return { ok: false, status: 502, codes: ["verification-service-error"] };
      }
      if (!verification.success) {
        const codes = Array.isArray(verification["error-codes"])
          ? verification["error-codes"].filter((code) => typeof code === "string" && /^[a-z0-9-]+$/.test(code))
          : [];
        return { ok: false, status: 403, codes: codes.length ? codes : ["verification-failed"] };
      }
      if (!ALLOWED_HOSTNAMES.has(verification.hostname)) {
        return { ok: false, status: 403, codes: ["hostname-mismatch"] };
      }
      return { ok: true };
    };

    if (request.method === "OPTIONS") {
      return new Response(null, { status: ALLOWED_ORIGINS.has(origin) ? 204 : 403, headers: cors });
    }

    const m = new URL(request.url).pathname.match(/^\/save\/([A-Za-z0-9_-]{16,64})$/);
    if (!m) return reply("Not found", 404);
    const key = "save:" + m[1];

    if (request.method === "GET") {
      const v = await env.SAVES.get(key);
      return v
        ? reply(v, 200, { "Content-Type": "application/json", "Cache-Control": "no-store" })
        : reply("No save", 404);
    }

    if (request.method === "PUT") {
      const verification = await verifyTurnstile();
      if (!verification.ok) {
        return reply("Turnstile verification failed", verification.status, {
          "X-Turnstile-Codes": verification.codes.join(",")
        });
      }

      if (Number(request.headers.get("content-length") ?? 0) > MAX_BYTES)
        return reply("Too large", 413);

      const body = await request.text();
      if (new TextEncoder().encode(body).length > MAX_BYTES) return reply("Too large", 413);

      let parsed;
      try { parsed = JSON.parse(body); } catch { return reply("Bad JSON", 400); }
      if (typeof parsed !== "object" || parsed === null) return reply("Bad JSON", 400);

      await env.SAVES.put(key, body, { expirationTtl: TTL });
      return reply("Saved");
    }

    if (request.method === "DELETE") {
      const verification = await verifyTurnstile();
      if (!verification.ok) {
        return reply("Turnstile verification failed", verification.status, {
          "X-Turnstile-Codes": verification.codes.join(",")
        });
      }

      await env.SAVES.delete(key);
      return reply("Deleted");
    }

    return reply("Method not allowed", 405, { Allow: "GET, PUT, DELETE, OPTIONS" });
  }
};
