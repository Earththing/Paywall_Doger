// content.js — Paywall Dodger link warner
//
// Runs in every page and watches link clicks. When a link points at a
// domain on the flagged list, the click is intercepted and a small dialog
// offers an archive copy (archive.ph or Wayback Machine), the original,
// or backing out. Links to auto-mode sites skip the dialog and go
// straight to the archive.ph copy. Links within a site that's already
// flagged are left alone — the toolbar badge covers that case, and
// warning on every internal click would be unbearable.
//
// The lists are cached here and kept fresh via storage.onChanged, because
// click interception has to be synchronous — no time for an async
// storage read between mousedown and navigation.

const WAYBACK = "https://web.archive.org/web/2100/";

// Don't use archive.ph/newest/ — its index can be poisoned with fake
// future-dated captures, and "newest" happily serves those. The capture
// closest to today's date is the freshest genuine snapshot instead.
// (Duplicated in background.js; no modules in content scripts.)
function archivePhUrl(target) {
  const now = new Date();
  const stamp =
    now.getUTCFullYear() * 10000 + (now.getUTCMonth() + 1) * 100 + now.getUTCDate();
  return "https://archive.ph/" + stamp + "/" + target;
}

let siteList = [];
let autoList = [];

chrome.storage.sync.get(["siteList", "autoList"]).then((stored) => {
  siteList = stored.siteList || [];
  autoList = stored.autoList || [];
});

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== "sync") return;
  if (changes.siteList) siteList = changes.siteList.newValue || [];
  if (changes.autoList) autoList = changes.autoList.newValue || [];
});

function matchedEntry(list, hostname) {
  const host = hostname.replace(/^www\./, "");
  return list.find((entry) => host === entry || host.endsWith("." + entry)) || null;
}

// What to do about a link: { entry, auto } for flagged destinations,
// null when the click should pass through untouched.
function checkLink(href) {
  let url;
  try {
    url = new URL(href, location.href);
  } catch (e) {
    return null;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return null;

  const auto = matchedEntry(autoList, url.hostname);
  if (auto) {
    // Already inside the auto site (background would have redirected us
    // if it could) — don't fight over internal links.
    if (matchedEntry(autoList, location.hostname) === auto) return null;
    return { entry: auto, auto: true };
  }

  const entry = matchedEntry(siteList, url.hostname);
  if (!entry) return null;
  // Already browsing the flagged site — the badge covers it.
  if (matchedEntry(siteList, location.hostname) === entry) return null;
  return { entry, auto: false };
}

const DIALOG_CSS = `
  .backdrop {
    position: fixed;
    inset: 0;
    background: rgba(28, 28, 26, 0.45);
    z-index: 2147483647;
    display: flex;
    align-items: center;
    justify-content: center;
    font-family: -apple-system, "Segoe UI", Helvetica, Arial, sans-serif;
    font-size: 13px;
  }
  .card {
    background: #f7f5f0;
    color: #1c1c1a;
    border-radius: 6px;
    padding: 16px 18px;
    width: 320px;
    max-width: calc(100vw - 32px);
    box-shadow: 0 8px 30px rgba(0, 0, 0, 0.35);
  }
  .kicker {
    font-size: 10px;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    color: #8a8578;
    margin-bottom: 6px;
  }
  p {
    margin: 0 0 12px;
    line-height: 1.4;
  }
  .domain {
    font-weight: 700;
    word-break: break-all;
  }
  .buttons {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  button {
    font: inherit;
    cursor: pointer;
    border: 1px solid #d8d4c8;
    background: white;
    border-radius: 4px;
    padding: 7px 10px;
    color: #1c1c1a;
  }
  button.archive {
    background: #b5502f;
    border-color: #b5502f;
    color: white;
  }
  button:focus-visible {
    outline: 2px solid #b5502f;
    outline-offset: 1px;
  }
`;

let overlay = null;

function closeDialog() {
  if (overlay) {
    overlay.remove();
    overlay = null;
    document.removeEventListener("keydown", onEscape, true);
  }
}

function onEscape(e) {
  if (e.key === "Escape") {
    e.stopPropagation();
    closeDialog();
  }
}

function navigate(url, newTab) {
  if (newTab) {
    window.open(url, "_blank", "noopener");
  } else {
    location.href = url;
  }
}

function showDialog(href, entry, newTab) {
  closeDialog();

  overlay = document.createElement("div");
  const shadow = overlay.attachShadow({ mode: "closed" });

  // A constructed stylesheet sidesteps page CSP rules that would block an
  // inline <style> tag on stricter sites.
  const sheet = new CSSStyleSheet();
  sheet.replaceSync(DIALOG_CSS);
  shadow.adoptedStyleSheets = [sheet];

  const backdrop = document.createElement("div");
  backdrop.className = "backdrop";

  const card = document.createElement("div");
  card.className = "card";
  card.setAttribute("role", "alertdialog");
  card.setAttribute("aria-label", "Paywall warning");

  const kicker = document.createElement("div");
  kicker.className = "kicker";
  kicker.textContent = "Paywall Dodger";

  const msg = document.createElement("p");
  const domain = document.createElement("span");
  domain.className = "domain";
  domain.textContent = entry;
  msg.append("This link goes to ", domain, ", which is on your paywall list.");

  const buttons = document.createElement("div");
  buttons.className = "buttons";

  const go = (url) => {
    closeDialog();
    navigate(url, newTab);
  };

  const makeButton = (label, className, onClick) => {
    const b = document.createElement("button");
    b.textContent = label;
    if (className) b.className = className;
    b.addEventListener("click", onClick);
    buttons.appendChild(b);
    return b;
  };

  const archiveBtn = makeButton("Open archive.ph copy", "archive", () =>
    go(archivePhUrl(href))
  );
  makeButton("Open Wayback Machine copy", "", () => go(WAYBACK + href));
  makeButton("Open anyway", "", () => go(href));
  makeButton("Never mind", "", closeDialog);

  backdrop.addEventListener("click", (e) => {
    if (e.target === backdrop) closeDialog();
  });

  card.append(kicker, msg, buttons);
  backdrop.appendChild(card);
  shadow.appendChild(backdrop);
  document.documentElement.appendChild(overlay);
  document.addEventListener("keydown", onEscape, true);
  archiveBtn.focus();
}

function onLinkClick(e) {
  // 0 = left click, 1 = middle click (arrives via auxclick). Right-clicks
  // just open the context menu; leave them alone.
  if (e.button !== 0 && e.button !== 1) return;
  if (e.defaultPrevented) return;

  const a = e.target instanceof Element ? e.target.closest("a[href]") : null;
  if (!a) return;

  const hit = checkLink(a.href);
  if (!hit) return;

  e.preventDefault();
  e.stopImmediatePropagation();

  // Preserve where the click would have opened: middle click, modifier
  // keys, and target=_blank all mean a new tab.
  const newTab = e.button === 1 || e.ctrlKey || e.metaKey || e.shiftKey || a.target === "_blank";

  if (hit.auto) {
    // Auto-mode site: no dialog, straight to the archive copy.
    navigate(archivePhUrl(a.href), newTab);
    return;
  }
  showDialog(a.href, hit.entry, newTab);
}

// Capture phase, so the warning wins over the site's own click handlers
// (SPA routers, analytics wrappers) as well as default navigation.
document.addEventListener("click", onLinkClick, true);
document.addEventListener("auxclick", onLinkClick, true);
