// background.js — Paywall Dodger service worker
//
// Watches tab navigation, flags known paywall/ad-heavy domains with a red
// badge, and redirects straight to an archive.ph snapshot when the icon is
// clicked on a flagged tab. On non-flagged tabs, a management popup opens
// instead (see popup.html/popup.js). Sites on the auto list skip the
// ceremony entirely and redirect to the archive as soon as navigation
// starts. A right-click menu offers archive copies of any link or page,
// listed or not.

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

// "Closest snapshot to the year 2100" is the Wayback idiom for "newest".
const WAYBACK = "https://web.archive.org/web/2100/";

// Don't use archive.ph/newest/ — its index can be poisoned with fake
// future-dated captures (we hit one stamped 2030 in the wild), and
// "newest" happily serves those. Asking for the capture closest to
// today's date sidesteps the junk while still landing on the freshest
// genuine snapshot.
function archivePhUrl(target) {
  const now = new Date();
  const stamp =
    now.getUTCFullYear() * 10000 + (now.getUTCMonth() + 1) * 100 + now.getUTCDate();
  return "https://archive.ph/" + stamp + "/" + target;
}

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
    chrome.contextMenus.create({
      id: "open-archive",
      title: "Open archive.ph copy",
      contexts: ["link", "page"]
    });
    chrome.contextMenus.create({
      id: "open-wayback",
      title: "Open Wayback Machine copy",
      contexts: ["link", "page"]
    });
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

async function updateTabState(tabId, url) {
  if (!url || !url.startsWith("http")) {
    // Not a real web page (chrome://, extension pages, new tab, etc.)
    await chrome.action.setBadgeText({ tabId, text: "" });
    await chrome.action.setPopup({ tabId, popup: "popup.html" });
    return;
  }

  const hostname = getHostname(url);
  const { siteList } = await getLists();
  const flagged = isFlagged(hostname, siteList);

  if (flagged) {
    await chrome.action.setBadgeText({ tabId, text: "!" });
    await chrome.action.setBadgeBackgroundColor({ tabId, color: "#D64545" });
    // No popup registered — clicking the icon fires action.onClicked below.
    await chrome.action.setPopup({ tabId, popup: "" });
  } else {
    await chrome.action.setBadgeText({ tabId, text: "" });
    await chrome.action.setPopup({ tabId, popup: "popup.html" });
  }
}

chrome.tabs.onUpdated.addListener(async (tabId, changeInfo, tab) => {
  if (changeInfo.status !== "complete" && !changeInfo.url) return;

  const url = changeInfo.url || tab.url;
  if (url && url.startsWith("http")) {
    const hostname = getHostname(url);
    const { autoList } = await getLists();
    // Auto-mode sites skip the badge-and-click dance entirely. The
    // archive.ph guard prevents an infinite redirect loop if someone
    // ever puts the archive itself on the list.
    if (hostname !== "archive.ph" && isFlagged(hostname, autoList)) {
      chrome.tabs.update(tabId, { url: archivePhUrl(url) });
      return;
    }
  }
  updateTabState(tabId, tab.url);
});

chrome.tabs.onActivated.addListener(async ({ tabId }) => {
  const tab = await chrome.tabs.get(tabId);
  updateTabState(tabId, tab.url);
});

// Only fires on flagged tabs, since the popup is unset there. Re-verify
// against the list anyway: the per-tab popup state can be stale for a
// moment after a fast navigation, and archiving an unflagged page by
// accident is worse than a no-op click.
chrome.action.onClicked.addListener(async (tab) => {
  const { siteList } = await getLists();
  if (!isFlagged(getHostname(tab.url), siteList)) {
    await updateTabState(tab.id, tab.url);
    return;
  }
  chrome.tabs.update(tab.id, { url: archivePhUrl(tab.url) });
});

// Right-click → archive copy of any link or page, listed or not. Opens
// in a new tab next to the current one, so you keep your place.
chrome.contextMenus.onClicked.addListener((info, tab) => {
  const target = info.linkUrl || info.pageUrl;
  if (!target || !target.startsWith("http")) return;
  const url = info.menuItemId === "open-wayback" ? WAYBACK + target : archivePhUrl(target);
  const createProps = { url };
  if (tab && tab.index !== undefined) createProps.index = tab.index + 1;
  chrome.tabs.create(createProps);
});

// The popup asks us to re-check the active tab right after a list edit,
// so the badge updates immediately without waiting for a reload.
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.type === "recheck" && message.tabId) {
    updateTabState(message.tabId, message.url).then(() => sendResponse({ ok: true }));
    return true; // keep the message channel open for the async response
  }
});
