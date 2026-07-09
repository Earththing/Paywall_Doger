// popup.js — management UI, only rendered when the active tab isn't flagged.

function rootDomain(hostname) {
  return hostname.replace(/^www\./, "");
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
