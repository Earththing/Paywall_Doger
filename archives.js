// archives.js — shared archive-service helpers.
//
// Loaded by the service worker (importScripts), the popup (<script>), and
// the content script (manifest content_scripts), so every entry point
// offers the same set of archives and builds URLs the same way.

// archive.today runs under several interchangeable domains.
const ARCHIVE_TODAY_HOSTS = [
  "archive.ph",
  "archive.today",
  "archive.is",
  "archive.li",
  "archive.vn",
  "archive.fo",
  "archive.md"
];
const ARCHIVE_HOSTS = [...ARCHIVE_TODAY_HOSTS, "web.archive.org", "ghostarchive.org"];

// Query params that only exist for tracking. They vary per recipient or
// per click, and archives match on the exact URL, so a link carrying
// ?mod=hp_lead_pos1 or a newsletter ID misses the snapshot of the clean
// URL. Functional params (search queries, page numbers) are kept.
const TRACKING_PREFIXES = ["utm_", "cx_", "itm_"];
const TRACKING_PARAMS = new Set([
  "_bhlid",           // Beehiiv
  "fbclid",           // Facebook
  "gclid",            // Google Ads
  "gclsrc",
  "dclid",            // DoubleClick
  "msclkid",          // Microsoft Ads
  "twclid",           // Twitter/X
  "igshid",           // Instagram
  "mc_cid",           // Mailchimp
  "mc_eid",
  "mkt_tok",          // Marketo
  "_hsenc",           // HubSpot
  "_hsmi",
  "ck_subscriber_id", // ConvertKit
  "vero_id",          // Vero
  "vero_conv",
  "oly_anon_id",      // Omeda
  "oly_enc_id",
  "yclid",            // Yandex
  "_openstat",
  "_ga",              // Google Analytics cross-domain
  "smid",             // NYT share IDs
  "smtyp",
  "cmpid",
  "mod",              // WSJ/Barron's placement tags (mod=hp_lead_pos1)
  "st",               // WSJ share token
  "reflink",
  "ref",
  "share",
  "ito"
]);

function isTrackingParam(key) {
  const k = key.toLowerCase();
  return TRACKING_PARAMS.has(k) || TRACKING_PREFIXES.some((p) => k.startsWith(p));
}

function cleanTarget(target) {
  try {
    const u = new URL(target);
    for (const key of [...u.searchParams.keys()]) {
      if (isTrackingParam(key)) u.searchParams.delete(key);
    }
    u.hash = "";
    return u.toString();
  } catch (e) {
    return target;
  }
}

function todayStamp() {
  const now = new Date();
  return String(
    now.getUTCFullYear() * 10000 + (now.getUTCMonth() + 1) * 100 + now.getUTCDate()
  );
}

// Ordered by how often each one actually works for hard paywalls.
// Don't use archive.ph/newest/ — its index can be poisoned with fake
// future-dated captures, and "newest" happily serves those. The capture
// closest to today's date is the freshest genuine snapshot instead.
const ARCHIVES = [
  {
    id: "archive-ph",
    label: "archive.ph copy",
    hint: "Snapshot closest to today",
    build: (t) => "https://archive.ph/" + todayStamp() + "/" + t
  },
  {
    id: "archive-ph-list",
    label: "All archive.ph snapshots",
    hint: "Pick one, or see if any exist",
    build: (t) => "https://archive.ph/" + t
  },
  {
    id: "wayback",
    label: "Wayback Machine copy",
    hint: "Often paywalled for news sites",
    build: (t) => "https://web.archive.org/web/2100/" + t
  },
  {
    id: "ghostarchive",
    label: "Ghostarchive search",
    hint: "Smaller, independent archive",
    build: (t) => "https://ghostarchive.org/search?term=" + encodeURIComponent(t)
  },
  {
    id: "archive-ph-save",
    label: "Save to archive.ph now",
    hint: "When nobody has archived it yet",
    build: (t) => "https://archive.ph/?run=1&url=" + encodeURIComponent(t)
  }
];

function archiveUrl(id, target) {
  const a = ARCHIVES.find((x) => x.id === id) || ARCHIVES[0];
  return a.build(cleanTarget(target));
}

function isArchiveHost(hostname) {
  const host = (hostname || "").replace(/^www\./, "");
  return ARCHIVE_HOSTS.some((h) => host === h || host.endsWith("." + h));
}

// Recover the original article URL from an archive URL, when it's in the
// path. Returns null for URLs that don't embed it (archive.ph short IDs
// like archive.ph/AbCd1 — the background worker remembers those per tab).
function unwrapArchiveUrl(url) {
  let u;
  try {
    u = new URL(url);
  } catch (e) {
    return null;
  }
  const host = u.hostname.replace(/^www\./, "");
  const full = u.pathname + u.search;
  const embedded = full.match(/(https?:\/\/?.+)$/i);

  if (host === "web.archive.org" && embedded) {
    // /web/20240101000000id_/https://... — Chrome may collapse "//" to "/".
    return embedded[1].replace(/^(https?:)\/(?!\/)/i, "$1//");
  }
  if (ARCHIVE_TODAY_HOSTS.includes(host)) {
    const run = u.searchParams.get("url");
    if (run && /^https?:/i.test(run)) return run;
    if (embedded) return embedded[1].replace(/^(https?:)\/(?!\/)/i, "$1//");
  }
  if (host === "ghostarchive.org") {
    const term = u.searchParams.get("term");
    if (term && /^https?:/i.test(term)) return term;
  }
  return null;
}
