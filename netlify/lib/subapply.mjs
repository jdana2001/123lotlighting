// Subcontractor applications from the /subcontractors/ page.
// processSubApp: HubSpot vendor record + note, AI read of the insurance
// certificate, an inactive entry on the Subs page, then emails to the owner
// (with the documents attached) and to the sub.
import {
  getSubApp, saveSubApp, getSubFile, clearSubPending, sendEmail, ownerEmail,
  hubspotOn, hs, getSubs, saveSubs, sign, siteUrl,
} from "./services.mjs";
import { esc, button } from "./templates.mjs";
import { SUBS } from "./subs.mjs";
import { TRADES } from "./suborder.mjs";
import { BRANDS, DEFAULT_BRAND, COI_MIN } from "./subbrand.mjs";

export { BRANDS, DEFAULT_BRAND, COI_MIN };
export const brandOf = (app) => BRANDS[app?.brand] || BRANDS[DEFAULT_BRAND];

const PORTAL = "247670474";
const MAX_ATTEMPTS = 3;

const money = (n) => (Number.isFinite(n) && n > 0 ? "$" + Math.round(n).toLocaleString("en-US") : "—");
const yesNo = (v) => ({ yes: "Yes", no: "No", "sole": "Sole owner, no employees" }[v] || "—");

// ---------- AI: read the certificate of insurance ----------
const COI_TOOL = {
  name: "report_coi",
  description: "Report what this certificate of insurance shows.",
  input_schema: {
    type: "object",
    properties: {
      is_coi: { type: "boolean", description: "False if this isn't a certificate of insurance (e.g. a W-9 or a photo)." },
      insured_name: { type: "string" },
      gl_each_occurrence: { type: "number", description: "General liability each-occurrence limit in dollars, 0 if not shown" },
      gl_aggregate: { type: "number", description: "General aggregate limit in dollars, 0 if not shown" },
      auto_combined_single: { type: "number", description: "Auto liability combined single limit in dollars, 0 if not shown" },
      workers_comp: { type: "boolean", description: "Workers' compensation policy shown" },
      umbrella: { type: "number", description: "Umbrella/excess limit in dollars, 0 if none" },
      earliest_expiration: { type: "string", description: "Earliest policy expiration date shown, YYYY-MM-DD, empty if unreadable" },
      certificate_holder: { type: "string" },
      additional_insured: { type: "string", enum: ["names_us", "names_someone_else", "not_marked", "unclear"], description: "Whether the certificate names our company as additional insured" },
      summary: { type: "string", description: "One or two plain sentences for the owner." },
    },
    required: ["is_coi", "insured_name", "gl_each_occurrence", "gl_aggregate", "auto_combined_single", "workers_comp", "umbrella", "earliest_expiration", "certificate_holder", "additional_insured", "summary"],
  },
};

async function readCoi(file, legal) {
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) return null;
  const block = file.type === "application/pdf"
    ? { type: "document", source: { type: "base64", media_type: "application/pdf", data: file.b64 } }
    : { type: "image", source: { type: "base64", media_type: "image/jpeg", data: file.b64 } };
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 25000);
  try {
    const res = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST", signal: ctrl.signal,
      headers: { "x-api-key": key, "anthropic-version": "2023-06-01", "content-type": "application/json" },
      body: JSON.stringify({
        model: process.env.CLAUDE_MODEL || "claude-sonnet-5-5", max_tokens: 800,
        system: `You read certificates of insurance (usually ACORD 25 forms) sent by subcontractors applying to work for ${legal}. Answer "names_us" for additional_insured only if the certificate names ${legal} (or the same name without "LLC"). Read only what the document shows; never guess a number. Always answer by calling the report_coi tool once.`,
        tools: [COI_TOOL], tool_choice: { type: "auto" },
        messages: [{ role: "user", content: [block, { type: "text", text: "Read this certificate." }] }],
      }),
    });
    if (!res.ok) throw new Error(`Claude API ${res.status}: ${(await res.text()).slice(0, 200)}`);
    const data = await res.json();
    const out = (data.content || []).find((b) => b.type === "tool_use")?.input;
    if (!out) throw new Error("No COI reading returned");
    return out;
  } finally { clearTimeout(timer); }
}

/** Problems with the certificate, in plain words. Empty = looks good. */
export function coiIssues(c, legal) {
  if (!c) return [];
  if (!c.is_coi) return ["The insurance upload doesn't look like a certificate of insurance."];
  const out = [];
  if (c.gl_each_occurrence && c.gl_each_occurrence < COI_MIN.glOccurrence) out.push(`General liability is ${money(c.gl_each_occurrence)} per occurrence (we ask for ${money(COI_MIN.glOccurrence)}).`);
  if (!c.gl_each_occurrence) out.push("No general liability limit found.");
  if (c.gl_aggregate && c.gl_aggregate < COI_MIN.glAggregate) out.push(`General aggregate is ${money(c.gl_aggregate)} (we ask for ${money(COI_MIN.glAggregate)}).`);
  if (!c.auto_combined_single) out.push("No auto liability shown.");
  else if (c.auto_combined_single < COI_MIN.auto) out.push(`Auto liability is ${money(c.auto_combined_single)} (we ask for ${money(COI_MIN.auto)}).`);
  if (c.additional_insured !== "names_us") out.push(`Doesn't name ${legal} as additional insured.`);
  const exp = Date.parse(c.earliest_expiration);
  if (exp && exp < Date.now()) out.push(`A policy expired on ${c.earliest_expiration}.`);
  else if (exp && exp - Date.now() < 45 * 864e5) out.push(`A policy expires soon (${c.earliest_expiration}).`);
  return out;
}

// ---------- HubSpot ----------
async function hubspotVendor(app) {
  const a = app.form, B = brandOf(app);
  const services = [...new Set(a.services.map((k) => B.services[k]?.[1]).filter(Boolean))];
  const seg = B.segment ? { segment: B.segment } : {};
  const hasCoi = app.files.some((f) => f.kind === "coi"), hasW9 = app.files.some((f) => f.kind === "w9");
  const status = hasCoi && hasW9 ? "coi_fein_on_file" : "docs_requested";

  // Reuse an existing company with the same name, if there is one.
  const found = await hs("POST", "/crm/v3/objects/companies/search", {
    filterGroups: [{ filters: [{ propertyName: "name", operator: "EQ", value: a.company }] }],
    properties: ["name", "sub_services", "sub_vetting_status"], limit: 1,
  });
  let companyId = found.results?.[0]?.id;
  if (companyId) {
    const cur = found.results[0].properties || {};
    const merged = [...new Set([...(cur.sub_services || "").split(";").filter(Boolean), ...services])];
    const keep = ["approved", "not_a_fit"].includes(cur.sub_vetting_status) || (cur.sub_vetting_status === "coi_fein_on_file" && status !== "coi_fein_on_file");
    await hs("PATCH", `/crm/v3/objects/companies/${companyId}`, { properties: {
      type: "VENDOR", ...seg, ...(merged.length ? { sub_services: merged.join(";") } : {}), ...(keep ? {} : { sub_vetting_status: status }),
    } });
  } else {
    const c = await hs("POST", "/crm/v3/objects/companies", { properties: {
      name: a.company, phone: a.phone, city: a.city, state: "IL", website: a.website,
      type: "VENDOR", ...seg, ...(services.length ? { sub_services: services.join(";") } : {}), sub_vetting_status: status,
      description: `${B.name} sub. Applied through the ${B.name} website on ${new Date().toLocaleDateString("en-US")}.`,
    } });
    companyId = c.id;
  }

  const up = await hs("POST", "/crm/v3/objects/contacts/batch/upsert", {
    inputs: [{ idProperty: "email", id: a.email, properties: {
      email: a.email, firstname: a.first_name, lastname: a.last_name, phone: a.phone, company: a.company,
    } }],
  });
  const contactId = up.results[0].id;
  await hs("PUT", `/crm/v4/objects/contacts/${contactId}/associations/default/companies/${companyId}`);

  await hs("POST", "/crm/v3/objects/notes", {
    properties: { hs_timestamp: new Date().toISOString(), hs_note_body: noteHtml(app) },
    associations: [{ to: { id: companyId }, types: [{ associationCategory: "HUBSPOT_DEFINED", associationTypeId: 190 }] }],
  });
  return { companyId, contactId, status };
}

// ---------- Subs page: add as inactive so it's one click to activate ----------
async function addToSubsPage(app) {
  const a = app.form, B = brandOf(app);
  const subs = (await getSubs()) || [...SUBS];
  if (subs.some((s) => (s.email || "").toLowerCase() === a.email)) return "already listed";
  const trades = [...new Set(a.services.map((k) => B.services[k]?.[2]).filter((t) => t && TRADES[t]))];
  if (!trades.length) return "no matching trade";
  subs.push({
    id: app.id.slice(-8).toLowerCase(), name: a.company, contact: `${a.first_name} ${a.last_name}`.trim(),
    email: a.email, phone: a.phone, trades, areas: a.areas, active: false, rates: {},
    notes: `Applied on the ${B.name} site ${new Date().toLocaleDateString("en-US")}. ${a.years} yrs, crew of ${a.crew}. Not active until vetted.${app.coi?.earliest_expiration ? ` COI expires ${app.coi.earliest_expiration}.` : ""}`,
  });
  await saveSubs(subs);
  return "added (inactive)";
}

// ---------- emails ----------
function detailRows(app) {
  const a = app.form, B = brandOf(app);
  const rows = [
    ["Company", a.company], ["Contact", `${a.first_name} ${a.last_name}`], ["Email", a.email], ["Phone", a.phone],
    ["Website", a.website], ["Based in", a.city], ["Years in business", a.years], ["Crew size", a.crew],
    ["Applied through", B.name], ["Services", a.services.map((k) => B.services[k]?.[0]).join(", ") + (a.other_services ? `; also: ${a.other_services}` : "")],
    ["Methods", a.methods.join(", ")], ["Equipment", a.equipment], ["Licenses", a.licenses], ["Counties", a.areas.join(", ")],
    ["Other commercial customers", a.customers], ["General liability", yesNo(a.gl)], ["Workers' comp", yesNo(a.wc)],
    ["Will name us additional insured", yesNo(a.ai)], ["Minimum job", a.minimum], ["Winter / emergency work", yesNo(a.winter)],
    ["Nights / weekends", yesNo(a.nights)], ["Notes", a.notes],
  ];
  return rows.filter(([, v]) => v && String(v).trim());
}
function noteHtml(app) {
  const issues = coiIssues(app.coi, brandOf(app).legal);
  return `<p><strong>Sub application (${esc(brandOf(app).name)} website)</strong></p>` +
    detailRows(app).map(([k, v]) => `<p><strong>${esc(k)}:</strong> ${esc(v)}</p>`).join("") +
    (app.coi ? `<p><strong>COI (AI read):</strong> ${esc(app.coi.summary)}${issues.length ? " Issues: " + esc(issues.join(" ")) : " No issues found."}</p>` : "") +
    `<p><strong>Documents:</strong> ${app.files.map((f) => f.kind.toUpperCase()).join(", ") || "none uploaded"} (attached to the email sent to the owner)</p>`;
}

function shell(B, inner) {
  const rest = esc(B.name.replace(/^123\s*/, ""));
  return `<!doctype html><html><body style="margin:0;background:#f6f5f2;font-family:-apple-system,Segoe UI,Roboto,Arial,sans-serif;color:#1d1d1b">
  <div style="max-width:600px;margin:0 auto;padding:20px">
    <div style="background:#1d1d1b;color:#fff;padding:14px 18px;border-radius:10px 10px 0 0;font-weight:700;font-size:18px"><span style="background:#e2581a;padding:2px 7px;border-radius:4px;margin-right:6px">123</span>${rest}</div>
    <div style="background:#fff;padding:20px 18px;border-radius:0 0 10px 10px;border:1px solid #e4e2dc;border-top:0;line-height:1.5">${inner}</div>
    <p style="color:#6b6a66;font-size:12px;text-align:center;margin-top:14px">${esc(B.legal)} · DuPage and Will County, Illinois</p>
  </div></body></html>`;
}

function ownerEmailHtml(app) {
  const B = brandOf(app);
  const issues = coiIssues(app.coi, B.legal);
  const hub = app.hubspot?.companyId ? `https://app-na2.hubspot.com/contacts/${PORTAL}/record/0-2/${app.hubspot.companyId}` : null;
  const subsUrl = `${siteUrl()}/.netlify/functions/subs-admin?t=${sign("subsadmin", "staff")}`;
  const docs = ["coi", "w9"].map((k) => `${k === "coi" ? "Insurance certificate" : "W-9"}: ${app.files.some((f) => f.kind === k) ? "attached" : "<strong>not sent</strong>"}`).join("<br>");
  let coiBlock = "";
  if (app.coi) {
    coiBlock = `<h3 style="font-size:15px;margin:18px 0 6px">Insurance check (AI read, verify before approving)</h3>
      <p style="margin:0 0 6px">${esc(app.coi.summary)}</p>
      ${issues.length ? `<ul style="margin:0 0 6px;padding-left:18px;color:#a33">${issues.map((i) => `<li>${esc(i)}</li>`).join("")}</ul>` : `<p style="color:#2a7a2a;margin:0">Meets our minimums and names us as additional insured.</p>`}`;
  } else if (app.coiError) {
    coiBlock = `<p style="color:#a33">Couldn't read the insurance certificate automatically. Check it by hand.</p>`;
  }
  return shell(B, `
    <p><strong>New ${esc(B.name)} sub application: ${esc(app.form.company)}</strong></p>
    <table role="presentation" style="width:100%;border-collapse:collapse;font-size:14px">
      ${detailRows(app).map(([k, v]) => `<tr><td style="padding:4px 6px;color:#6b6a66;vertical-align:top;width:40%">${esc(k)}</td><td style="padding:4px 6px">${esc(v)}</td></tr>`).join("")}
    </table>
    <p style="margin-top:14px">${docs}</p>
    ${coiBlock}
    <h3 style="font-size:15px;margin:18px 0 6px">Next steps</h3>
    <ol style="padding-left:18px;margin:0 0 14px">
      <li>Call them.</li>
      <li>Collect anything missing above, then send the sub agreement to sign.</li>
      <li>Have them price your repair menu (their rates go on the Subs page).</li>
      <li>Send a test job from photos.</li>
      <li>Approve: set HubSpot vetting status to Approved and tick Active on the Subs page.</li>
    </ol>
    <p>${hub ? button(hub, "Open in HubSpot") + " &nbsp; " : ""}${button(subsUrl, "Subs page")}</p>
    ${app.flags?.length ? `<p style="color:#a33;font-size:13px">${app.flags.map(esc).join("<br>")}</p>` : ""}`);
}

function subEmailHtml(app) {
  const a = app.form, B = brandOf(app);
  const missing = [];
  if (!app.files.some((f) => f.kind === "coi")) missing.push(`A certificate of insurance showing general liability and auto, with <strong>${esc(B.legal)}</strong> as certificate holder and additional insured. Your agent can send it straight to us.`);
  if (!app.files.some((f) => f.kind === "w9")) missing.push("A signed W-9 for your business.");
  return shell(B, `
    <p>Hi ${esc(a.first_name)},</p>
    <p>Thanks for applying to work with ${esc(B.name)}. We got your details for ${esc(a.company)}.</p>
    <p><strong>What happens next</strong></p>
    <ol style="padding-left:18px">
      <li>We'll call you within a few business days to talk through the work.</li>
      <li>We'll send our subcontractor agreement to sign.</li>
      <li>You'll price our standard job menu, so every job we send you has a clear, fixed rate.</li>
      <li>We'll send a first job with photos and scope.</li>
    </ol>
    ${missing.length ? `<p><strong>To speed things up, reply to this email with:</strong></p><ul style="padding-left:18px">${missing.map((m) => `<li>${m}</li>`).join("")}</ul>` : `<p>We have your insurance certificate and W-9. Thanks.</p>`}
    <p>Questions? Reply here or call ${esc(B.phone)}.</p>
    <p>Jon Dana<br>${esc(B.name)}</p>`);
}

// ---------- main ----------
export async function processSubApp(id) {
  const app = await getSubApp(id);
  if (!app || app.status === "done") { await clearSubPending(id); return app; }
  app.attempts = (app.attempts || 0) + 1;
  app.processingAt = new Date().toISOString();
  app.flags = app.flags || [];
  await saveSubApp(app);

  const files = [];
  for (const [n, f] of app.files.entries()) {
    const buf = await getSubFile(id, n);
    if (buf) files.push({ ...f, b64: buf.toString("base64") });
  }

  // 1. AI reads the insurance certificate (once).
  const coiFile = files.find((f) => f.kind === "coi");
  if (coiFile && !app.coi && !app.coiError && process.env.ANTHROPIC_API_KEY) {
    try { app.coi = await readCoi(coiFile, brandOf(app).legal); }
    catch (e) {
      console.error(e);
      if (e.name === "AbortError" && app.attempts < MAX_ATTEMPTS) { await saveSubApp(app); return app; } // sweep retries
      app.coiError = e.message.slice(0, 160);
    }
    await saveSubApp(app);
  }

  // 2. HubSpot vendor record (once).
  if (hubspotOn() && !app.hubspot) {
    try { app.hubspot = await hubspotVendor(app); }
    catch (e) { console.error(e); app.flags.push("HubSpot record not created: " + e.message.slice(0, 160)); app.hubspot = { error: true }; }
    await saveSubApp(app);
  }

  // 3. Subs page entry (once).
  if (!app.subsPage) {
    try { app.subsPage = await addToSubsPage(app); }
    catch (e) { console.error(e); app.subsPage = "failed"; app.flags.push("Not added to the Subs page: " + e.message.slice(0, 120)); }
    await saveSubApp(app);
  }

  // 4. Emails.
  const attachments = files.map((f) => ({
    filename: `${a_slug(app.form.company)}-${f.kind}.${f.type === "application/pdf" ? "pdf" : "jpg"}`, content: f.b64,
  }));
  if (!app.ownerEmailed) {
    await sendEmail({
      to: ownerEmail(), cc: process.env.SUB_APP_CC || undefined, replyTo: app.form.email,
      subject: `New ${brandOf(app).name} sub application: ${app.form.company}${coiIssues(app.coi, brandOf(app).legal).length ? " (insurance issues)" : ""}`,
      html: ownerEmailHtml(app), attachments,
    });
    app.ownerEmailed = true; await saveSubApp(app);
  }
  if (!app.subEmailed) {
    try {
      await sendEmail({ to: app.form.email, replyTo: ownerEmail(), from: fromFor(brandOf(app)), subject: `Thanks for applying to ${brandOf(app).name}`, html: subEmailHtml(app) });
    } catch (e) { console.error(e); }
    app.subEmailed = true;
  }
  app.status = "done";
  await saveSubApp(app);
  await clearSubPending(id);
  return app;
}
const a_slug = (s) => String(s || "sub").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "sub";

// Sender for the sub's email: the brand's name on this site's verified address.
function fromFor(B) {
  const cur = process.env.QUOTE_FROM_EMAIL || "";
  const addr = (cur.match(/<([^>]+)>/) || [])[1] || (cur.includes("@") ? cur.trim() : "");
  return addr ? `${B.name} <${addr}>` : undefined;
}
