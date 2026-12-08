// POST from a /subcontractors/ form. Saves the application and any documents,
// then returns a key the browser uses to start processing (see sub-apply-process).
import crypto from "node:crypto";
import { saveSubApp, saveSubFile, markSubPending, sign } from "../lib/services.mjs";
import { BRANDS, DEFAULT_BRAND, cors } from "../lib/subbrand.mjs";
import { AREAS } from "../lib/subs.mjs";

const MAX_FILE_CHARS = 3_000_000; // ~2.2 MB per file after base64
const clean = (v, n = 300) => String(v ?? "").trim().slice(0, n);
const pick = (v, allowed) => (Array.isArray(v) ? v : []).map((x) => clean(x, 60)).filter((x) => allowed.includes(x));
const choice = (v) => (["yes", "no", "sole"].includes(v) ? v : "");

const out = (req, obj, status = 200) => new Response(JSON.stringify(obj), { status, headers: { "Content-Type": "application/json", ...cors(req) } });

export default async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors(req) });
  if (req.method !== "POST") return out(req, { error: "Method not allowed" }, 405);
  let b;
  try { b = await req.json(); } catch { return out(req, { error: "Invalid request" }, 400); }
  if (b.company_url) return out(req, { ok: true }); // honeypot

  const brand = BRANDS[b.brand] ? b.brand : DEFAULT_BRAND;
  const B = BRANDS[brand];
  const form = {
    company: clean(b.company, 160), first_name: clean(b.first_name, 60), last_name: clean(b.last_name, 60),
    email: clean(b.email, 200).toLowerCase(), phone: clean(b.phone, 40), website: clean(b.website, 200),
    city: clean(b.city, 80), years: clean(b.years, 20), crew: clean(b.crew, 20),
    services: pick(b.services, Object.keys(B.services)), other_services: clean(b.other_services, 300),
    methods: pick(b.methods, B.methods), equipment: clean(b.equipment, 800), licenses: clean(b.licenses, 400),
    areas: pick(b.areas, AREAS), customers: clean(b.customers, 800), gl: choice(b.gl), wc: choice(b.wc), ai: choice(b.ai),
    minimum: clean(b.minimum, 60), winter: choice(b.winter), nights: choice(b.nights), notes: clean(b.notes, 2000),
  };
  if (!form.company || !form.first_name || !form.phone || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(form.email)) {
    return out(req, { error: "Please fill in your company, name, phone and a valid email." }, 400);
  }
  if (!form.services.length && !form.other_services) return out(req, { error: "Please pick at least one service." }, 400);

  const files = [], raw = [];
  for (const kind of ["coi", "w9"]) {
    const f = b.files?.[kind];
    if (!f || typeof f.data !== "string" || f.data.length < 100) continue;
    if (f.data.length > MAX_FILE_CHARS) return out(req, { error: `The ${kind === "coi" ? "insurance" : "W-9"} file is too large. Please email it to us instead.` }, 400);
    files.push({ kind, type: f.type === "application/pdf" ? "application/pdf" : "image/jpeg" });
    raw.push(f.data);
  }

  const d = new Date();
  const id = `S${d.toISOString().slice(2, 10).replace(/-/g, "")}-${crypto.randomBytes(3).toString("hex").toUpperCase()}`;
  for (let i = 0; i < raw.length; i++) await saveSubFile(id, i, raw[i]);
  await saveSubApp({ id, brand, createdAt: d.toISOString(), status: "received", form, files });
  await markSubPending(id);
  return out(req, { ok: true, id, k: sign("subapply", id) });
};
