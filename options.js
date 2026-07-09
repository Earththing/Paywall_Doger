// options.js — bulk list editing plus import/export.
//
// The textareas are a scratch space: nothing touches storage until Save.
// Import just fills the textareas, so a bad file can't wreck your lists.

const siteEl = document.getElementById("siteList");
const autoEl = document.getElementById("autoList");
const statusEl = document.getElementById("status");

// Accept bare domains and pasted URLs alike; everything is boiled down
// to a lowercase domain with any www. prefix and path stripped.
function normalizeLine(line) {
  let s = line.trim().toLowerCase();
  if (!s) return null;
  if (s.includes("://")) {
    try {
      s = new URL(s).hostname;
    } catch (e) {
      // Not a parseable URL — fall through and treat it as text.
    }
  }
  s = s.replace(/^www\./, "").split("/")[0];
  return s || null;
}

function parseDomains(text) {
  const out = [];
  for (const line of text.split(/\r?\n/)) {
    const domain = normalizeLine(line);
    if (domain && !out.includes(domain)) out.push(domain);
  }
  return out;
}

let statusTimer;
function flash(message) {
  statusEl.textContent = message;
  clearTimeout(statusTimer);
  statusTimer = setTimeout(() => {
    statusEl.textContent = "";
  }, 4000);
}

async function load() {
  const { siteList = [], autoList = [] } = await chrome.storage.sync.get([
    "siteList",
    "autoList"
  ]);
  siteEl.value = siteList.slice().sort().join("\n");
  autoEl.value = autoList.slice().sort().join("\n");
}

document.getElementById("saveBtn").addEventListener("click", async () => {
  const siteList = parseDomains(siteEl.value);
  const autoList = parseDomains(autoEl.value);
  await chrome.storage.sync.set({ siteList, autoList });
  await load(); // reflect normalization and sorting back into the textareas
  flash("Saved.");
});

document.getElementById("exportBtn").addEventListener("click", async () => {
  const { siteList = [], autoList = [] } = await chrome.storage.sync.get([
    "siteList",
    "autoList"
  ]);
  const blob = new Blob([JSON.stringify({ siteList, autoList }, null, 2)], {
    type: "application/json"
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = "paywall-dodger-sites.json";
  a.click();
  URL.revokeObjectURL(url);
});

const fileInput = document.getElementById("importFile");

document.getElementById("importBtn").addEventListener("click", () => fileInput.click());

fileInput.addEventListener("change", async () => {
  const file = fileInput.files[0];
  fileInput.value = "";
  if (!file) return;

  const text = await file.text();
  let imported;
  try {
    const parsed = JSON.parse(text);
    if (Array.isArray(parsed)) {
      imported = { siteList: parsed };
    } else if (parsed && typeof parsed === "object") {
      imported = parsed;
    }
  } catch (e) {
    // Not JSON — treat it as a plain newline-separated domain list.
    imported = { siteList: text.split(/\r?\n/) };
  }

  if (!imported || (!Array.isArray(imported.siteList) && !Array.isArray(imported.autoList))) {
    flash("Couldn't read that file.");
    return;
  }

  if (Array.isArray(imported.siteList)) {
    siteEl.value = parseDomains(imported.siteList.join("\n")).join("\n");
  }
  if (Array.isArray(imported.autoList)) {
    autoEl.value = parseDomains(imported.autoList.join("\n")).join("\n");
  }
  flash("Imported — review the lists, then Save.");
});

load();
