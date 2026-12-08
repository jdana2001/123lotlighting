// This site's /subcontractors/ form settings.
// services: form value -> [label, HubSpot "Sub services" value or null, Subs-page trade or null]
// legal: the name subs put on their insurance certificate as additional insured.
export const COI_MIN = { glOccurrence: 1_000_000, glAggregate: 2_000_000, auto: 1_000_000 };
export const DEFAULT_BRAND = "lighting";

export const BRANDS = {
  lighting: {
    name: "123 Lot Lighting", legal: "123 Pothole Repair, LLC", phone: "(630) 868-9208", segment: null,
    services: {
      repair: ["Light repair and troubleshooting", null, "lighting"],
      led: ["LED retrofits", null, "lighting"],
      pole: ["Pole and base replacement", null, "lighting"],
      wiring: ["Underground wiring and boring", null, "lighting"],
      controls: ["Timers, photocells and controls", null, "lighting"],
    },
    methods: [],
  },
};

// Other sites allowed to post their sub forms here (none: only this site's own form).
export const ALLOWED_ORIGINS = [];

/** CORS headers for an allowed sister site; none for anything else. */
export const cors = (req) => {
  const o = req.headers.get("origin");
  return ALLOWED_ORIGINS.includes(o) ? { "Access-Control-Allow-Origin": o, "Access-Control-Allow-Methods": "POST, OPTIONS", "Access-Control-Allow-Headers": "Content-Type", Vary: "Origin" } : {};
};
