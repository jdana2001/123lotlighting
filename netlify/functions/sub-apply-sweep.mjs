// Runs every 10 minutes. Finishes any sub application whose processing was cut off.
import { listSubPending, getSubApp, clearSubPending } from "../lib/services.mjs";
import { processSubApp } from "../lib/subapply.mjs";

const STALE_MS = 3 * 60 * 1000;

export default async () => {
  for (const id of await listSubPending()) {
    const app = await getSubApp(id);
    if (!app || app.status === "done" || (app.attempts || 0) >= 5) { await clearSubPending(id); continue; }
    if (Date.now() - Date.parse(app.processingAt || app.createdAt) < STALE_MS) continue;
    try { await processSubApp(id); } catch (e) { console.error(e); }
    return new Response("ok"); // one per run stays inside the time limit
  }
  return new Response("ok");
};

export const config = { schedule: "*/10 * * * *" };
