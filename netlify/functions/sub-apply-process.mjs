// Called by the browser right after a sub applies (fire-and-forget).
// The sub-apply-sweep job retries anything that doesn't finish.
import { verify } from "../lib/services.mjs";
import { processSubApp } from "../lib/subapply.mjs";
import { cors } from "../lib/subbrand.mjs";

export default async (req) => {
  const out = (obj, status = 200) => new Response(JSON.stringify(obj), { status, headers: { "Content-Type": "application/json", ...cors(req) } });
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors(req) });
  if (req.method !== "POST") return out({ error: "Method not allowed" }, 405);
  let b;
  try { b = await req.json(); } catch { return out({ error: "Invalid request" }, 400); }
  if (!verify("subapply", b.id, b.k)) return out({ error: "Forbidden" }, 403);
  try {
    const app = await processSubApp(b.id);
    return out({ ok: true, status: app?.status });
  } catch (e) {
    console.error(e);
    return out({ ok: false }, 500);
  }
};
