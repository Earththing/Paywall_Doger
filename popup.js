// popup.js — the toolbar popup. Three modes, picked from the active tab:
//   flagged site  → every archive option for this page, plus the list
//   archive copy  → the other archives for the same article
//   anything else → add this site to the list / manage the list

function rootDomain(hostname) {
  return hostname.replace(/^www\./, "");
}

function isListed(hostname, list) {
  return list.some((entry) => hostname === entry || hostname.endsWith("." + entry));
}

// Which archive "family" a host belongs to, so the popup on an archive
// page can lead with a different one.
function family(idOrHost) {
  if (/wayback|web\.archive\.org/.test(idOrHost)) return "wayback";
  if (/ghost/.test(idOrHost)) return "ghost";
  return "archive-today";
}

function renderArchives(tab, target, leadAwayFrom) {
  document.getElementById("archives").hidden = false;
  document.getElementById("articleUrl").textContent = target;
  const choices = document.getElementById("choices");
  choices.innerHTML = "";

  const lead =
    ARCHIVES.find((a) => !leadAwayFrom || family(a.id) !== family(leadAwayFrom)) || ARCHIVES[0];
  let first = null;
  for (const a of ARCHIVES) {
    const b = document.createElement("button");
    if (a === lead) b.className = "primary";
    b.append(a.label);
    const hint = document.createElement("span");
    hint.className = "hint";
    hint.textContent = a.hint;
    b.appendChild(hint);

    const open = async (newTab) => {
      const url = archiveUrl(a.id, target);
      if (newTab) {
        await chrome.tabs.create({ url, index: tab.index + 1 });
      } else {
        await chrome.tabs.update(tab.id, { url });
      }
      window.close();
    };
    b.addEventListener("click", (e) => open(e.ctrlKey || e.metaKey || e.shiftKey));
    b.addEventListener("auxclick", (e) => {
      if (e.button === 1) open(true);
    });
    if (a === lead) choices.prepend(b);
    else choices.appendChild(b);
    if (a === lead) first = b;
  }
  // Enter right after opening the popup = the old one-click behavior.
  first.focus();
}

async function getCurrentTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab;
}

async function loadLists() {
  const { siteList = [], autoList = [] } = await chrome.storage.sync.get([
    "siteList",
    "autoList"
  ]);
  return { siteList, autoList };
}

async function saveLists(lists) {
  await chrome.storage.sync.set(lists);
}

function renderList(lists, ul) {
  ul.innerHTML = "";
  if (lists.siteList.length === 0) {
    const li = document.createElement("li");
    li.className = "empty";
    li.textContent = "No sites yet.";
    ul.appendChild(li);
    return;
  }
  lists.siteList.slice().sort().forEach((domain) => {
    const li = document.createElement("li");

    const span = document.createElement("span");
    span.className = "domain";
    span.textContent = domain;

    // "Auto" = skip the warning and open the archive copy immediately,
    // whether you navigate there or click a link into the site.
    const autoLabel = document.createElement("label");
    autoLabel.className = "auto";
    autoLabel.title = "Skip the warning and always open the archive copy";
    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    checkbox.checked = lists.autoList.includes(domain);
    checkbox.addEventListener("change", async () => {
      const current = await loadLists();
      const autoList = checkbox.checked
        ? [...new Set([...current.autoList, domain])]
        : current.autoList.filter((d) => d !== domain);
      await saveLists({ autoList });
    });
    autoLabel.appendChild(checkbox);
    autoLabel.append("auto");

    const btn = document.createElement("button");
    btn.className = "remove";
    btn.textContent = "×";
    btn.title = "Remove " + domain;
    btn.addEventListener("click", async () => {
      const current = await loadLists();
      const next = {
        siteList: current.siteList.filter((d) => d !== domain),
        autoList: current.autoList.filter((d) => d !== domain)
      };
      await saveLists(next);
      renderList(next, ul);
    });

    li.append(span, autoLabel, btn);
    ul.appendChild(li);
  });
}

async function init() {
  const siteEl = document.getElementById("currentSite");
  const addBtn = document.getElementById("addBtn");
  const ul = document.getElementById("siteList");

  const tab = await getCurrentTab();
  let hostname = null;
  if (tab && tab.url) {
    try {
      hostname = rootDomain(new URL(tab.url).hostname);
    } catch (e) {
      hostname = null;
    }
  }

  siteEl.textContent = hostname || "(not a web page)";

  const lists = await loadLists();
  renderList(lists, ul);

  const heading = document.getElementById("heading");
  if (hostname && isArchiveHost(hostname)) {
    // Already on an archive copy — offer the others for the same article.
    document.getElementById("currentSection").hidden = true;
    heading.textContent = "Archive copy";
    document.getElementById("archivesKicker").textContent = "Not working? Try another";
    let origin = null;
    try {
      ({ origin } = await chrome.runtime.sendMessage({
        type: "origin",
        tabId: tab.id,
        url: tab.url
      }));
    } catch (e) {
      origin = unwrapArchiveUrl(tab.url);
    }
    if (origin) {
      renderArchives(tab, origin, hostname);
    } else {
      document.getElementById("archives").hidden = false;
      document.getElementById("articleUrl").textContent =
        "Can't tell which article this is a copy of. Go back to the original page and use the icon there.";
      document.querySelector("#archives .tip").hidden = true;
    }
  } else if (hostname && isListed(hostname, lists.siteList)) {
    document.getElementById("currentSection").hidden = true;
    heading.textContent = "Paywalled site";
    renderArchives(tab, tab.url, null);
  }

  if (!hostname || lists.siteList.includes(hostname)) {
    addBtn.disabled = true;
    addBtn.textContent =
      hostname && lists.siteList.includes(hostname) ? "Already on the list" : "Nothing to add here";
  }

  addBtn.addEventListener("click", async () => {
    if (!hostname) return;
    const current = await loadLists();
    if (!current.siteList.includes(hostname)) {
      await saveLists({ siteList: [...current.siteList, hostname] });
      renderList(await loadLists(), ul);
      addBtn.disabled = true;
      addBtn.textContent = "Added";
      // Tell the background worker to re-check this tab so the badge turns
      // red immediately, without needing a page reload.
      chrome.runtime.sendMessage({ type: "recheck", tabId: tab.id, url: tab.url });
    }
  });

  document.getElementById("optionsLink").addEventListener("click", (e) => {
    e.preventDefault();
    chrome.runtime.openOptionsPage();
  });
}

init();
