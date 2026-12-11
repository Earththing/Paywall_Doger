// background.js — Paywall Dodger service worker
//
// Watches tab navigation and flags known paywall/ad-heavy domains with a
// red badge. Clicking the icon always opens the popup (popup.html), which
// offers every archive for a flagged page, the other archives for a page
// that's already an archive copy, and list management otherwise. Sites on
// the auto list skip the ceremony and redirect to archive.ph as soon as
// navigation starts. A right-click menu offers archive copies of any link
// or page, listed or not.

importScripts("archives.js");

const DEFAULT_LIST = [
  "nytimes.com",
  "wsj.com",
  "washingtonpost.com",
  "ft.com",
  "economist.com",
  "newyorker.com",
  "wired.com",
  "theatlantic.com",
  "bloomberg.com",
  "businessinsider.com",
  "forbes.com",
  "latimes.com",
  "barrons.com",
  "theinformation.com",
  "technologyreview.com",
  "hbr.org",
  "foreignpolicy.com",
  "politico.com",
  "inc.com",
  "medium.com"
];

// Lists live in chrome.storage.sync so they follow your Chrome profile
// across machines. v1.0 kept the list in storage.local — migrate it once,
// then seed the default list only if sync has never been populated (an
// intentionally emptied list stays empty).
async function initStorage() {
  const local = await chrome.storage.local.get("siteList");
  if (local.siteList) {
    const sync = await chrome.storage.sync.get("siteList");
    if (sync.siteList === undefined) {
      await chrome.storage.sync.set({ siteList: local.siteList });
    }
    await chrome.storage.local.remove("siteList");
  }
  const { siteList } = await chrome.storage.sync.get("siteList");
  if (siteList === undefined) {
    await chrome.storage.sync.set({ siteList: DEFAULT_LIST });
  }
}

initStorage();

chrome.runtime.onInstalled.addListener(() => {
  initStorage();
  chrome.contextMenus.removeAll(() => {
    // Chrome nests these under the extension's name automatically.
    for (const a of ARCHIVES) {
      chrome.contextMenus.create({
        id: a.id,
        title: a.id === "archive-ph-save" ? a.label : "Open " + a.label.replace(/^All /, "all "),
        contexts: ["link", "page"]
      });
    }
  });
});

async function getLists() {
  const { siteList = [], autoList = [] } = await chrome.storage.sync.get([
    "siteList",
    "autoList"
  ]);
  return { siteList, autoList };
}

function getHostname(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch (e) {
    return null;
  }
}

function isFlagged(hostname, list) {
  if (!hostname) return false;
  return list.some((entry) => hostname === entry || hostname.endsWith("." + entry));
}

// Remember which article each tab's archive copy is of. archive.ph
// redirects date URLs to short IDs (archive.ph/AbCd1) that no longer
// contain the original URL, so the popup and context menu need this to
// offer "try a different archive". Session storage: survives the service
// worker sleeping, cleared when the browser closes.
async function rememberOrigin(tabId, url) {
  const host = getHostname(url);
  const key = "origin:" + tabId;
  if (!isArchiveHost(host)) {
    await chrome.storage.session.set({ [key]: url });
    return;
  }
  const unwrapped = unwrapArchiveUrl(url);
  if (unwrapped) await chrome.storage.session.set({ [key]: unwrapped });
  // Otherwise (short ID) keep whatever we already had for this tab.
}

async function originFor(tabId, url) {
  if (!isArchiveHost(getHostname(url))) return url;
  const unwrapped = unwrapArchiveUrl(url);
  if (unwrapped) return unwrapped;
  const key = "origin:" + tabId;
  const stored = (await chrome.storage.session.get(key))[key];
  return stored && !isArchiveHost(getHostname(stored)) ? stored : null;
}

chrome.tabs.onRemoved.addListener((tabId) => {
  chrome.storage.session.remove("origin:" + tabId);
});

// The popup is registered on every tab; it works out for itself whether
// to show archive choices or list management.
async function updateTabState(tabId, url) {
  await chrome.action.setPopup({ tabId, popup: "popup.html" });
  const flagged =
    url && url.startsWith("http") && isFlagged(getHostname(url), (await getLists()).siteList);
  if (flagged) {
    await chrome.action.setBadgeText({ tabId, text: "!" });
    await chrome.action.setBadgeBackgroundColor({ tabId, color: "#D64545" });
  } else {
    await chrome.action.setBadgeText({ tabId, text: "" });
  }
}

chrome.tabs.onUpdated.addListener(async (tabId, changeInfo, tab) => {
  if (changeInfo.status !== "complete" && !changeInfo.url) return;

  const url = changeInfo.url || tab.url;
  if (url && url.startsWith("http")) {
    const hostname = getHostname(url);
    // Auto-mode sites skip the badge-and-click dance entirely. The
    // archive-host guard prevents an infinite redirect loop if someone
    // ever puts an archive itself on the list.
    const { autoList } = await getLists();
    if (!isArchiveHost(hostname) && isFlagged(hostname, autoList)) {
      await chrome.storage.session.set({ ["origin:" + tabId]: url });
      chrome.tabs.update(tabId, { url: archiveUrl("archive-ph", url) });
      return;
    }
    await rememberOrigin(tabId, url);
  }
  updateTabState(tabId, tab.url);
});

chrome.tabs.onActivated.addListener(async ({ tabId }) => {
  const tab = await chrome.tabs.get(tabId);
  updateTabState(tabId, tab.url);
});

// Right-click → archive copy of any link or page, listed or not. Opens
// in a new tab next to the current one, so you keep your place. On a
// page that's already an archive copy, the original article is used —
// otherwise "Wayback copy" of an archive.ph page would archive archive.ph.
chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  let target = info.linkUrl || null;
  if (target && isArchiveHost(getHostname(target))) target = unwrapArchiveUrl(target);
  if (!info.linkUrl) target = tab ? await originFor(tab.id, info.pageUrl) : info.pageUrl;
  if (!target || !target.startsWith("http")) return;
  const createProps = { url: archiveUrl(info.menuItemId, target) };
  if (tab && tab.index !== undefined) createProps.index = tab.index + 1;
  chrome.tabs.create(createProps);
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  // The popup asks us to re-check the active tab right after a list edit,
  // so the badge updates immediately without waiting for a reload.
  if (message.type === "recheck" && message.tabId) {
    updateTabState(message.tabId, message.url).then(() => sendResponse({ ok: true }));
    return true; // keep the message channel open for the async response
  }
  // The popup asks what article an archive tab is a copy of.
  if (message.type === "origin" && message.tabId) {
    originFor(message.tabId, message.url).then((origin) => sendResponse({ origin }));
    return true;
  }
});
