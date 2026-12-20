const state = {
  index: null,
  loadedMasechtot: new Map(),
  currentId: 1,
  introNextId: null,
  visible: {
    kehati: true,
    bartenura: true,
    english: false,
  },
};

const MISHNA_YOMI_ANCHOR = {
  date: { year: 2026, month: 9, day: 8 },
  firstMishnaId: 3437,
};

const BOOKMARK_KEY = "kehatiBookmark";
const BOOKMARKS_KEY = "kehatiBookmarks";
const BOOKMARK_COLORS = ["#176c5c", "#2563eb", "#9333ea", "#dc2626", "#ea580c", "#eab308"];
const BOOKMARK_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M6 3.5h12v17l-6-4-6 4z"></path></svg>';
let bookmarks = [];
let nextBookmarkColor = 0;
let draggedBookmarkId = null;
const PANEL_CONFIG_KEY = "kehatiPanelConfig";

if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("sw.js").catch((error) => {
      console.warn("Offline reading could not be enabled.", error);
    });
  });
}

const els = {
  nav: document.querySelector("#nav"),
  menuButton: document.querySelector("#menuButton"),
  drawerBackdrop: document.querySelector("#drawerBackdrop"),
  sidebar: document.querySelector("#sidebar"),
  search: document.querySelector("#search"),
  breadcrumb: document.querySelector("#breadcrumb"),
  title: document.querySelector("#title"),
  prev: document.querySelector("#prev"),
  next: document.querySelector("#next"),
  today: document.querySelector("#today"),
  bookmarkJump: document.querySelector("#bookmarkJump"),
  bookmarkControl: document.querySelector("#bookmarkControl"),
  bookmarkMenu: document.querySelector("#bookmarkMenu"),
  mishnaText: document.querySelector("#mishnaText"),
  kehatiText: document.querySelector("#kehatiText"),
  bartenuraText: document.querySelector("#bartenuraText"),
  englishText: document.querySelector("#englishText"),
  introText: document.querySelector("#introText"),
  introPanel: document.querySelector("#introPanel"),
  mishnaPanel: document.querySelector("#mishnaPanel"),
  kehatiPanel: document.querySelector("#kehatiPanel"),
  bartenuraPanel: document.querySelector("#bartenuraPanel"),
  englishPanel: document.querySelector("#englishPanel"),
};

function byId(list) {
  return new Map(list.map((item) => [item.id, item]));
}

function normalize(value) {
  return String(value || "").toLocaleLowerCase();
}

function normalizeAssetRefs(html) {
  return String(html || "")
    .replaceAll("file:///android_asset/", "assets/")
    .replace(/\b(src|href)=(["'])pics\//g, '$1=$2assets/pics/')
    .replace(/<img\b[^>]*\bsrc=["']images\/[^"']+["'][^>]*>/g, "");
}

function setHash(id) {
  history.replaceState(null, "", `#mishna-${id}`);
}

function saveBookmarks() {
  try {
    localStorage.setItem(BOOKMARKS_KEY, JSON.stringify({ bookmarks, nextColor: nextBookmarkColor }));
    return true;
  } catch {
    return false;
  }
}

function loadBookmarks() {
  try {
    const saved = localStorage.getItem(BOOKMARKS_KEY);
    if (saved !== null) {
      const data = JSON.parse(saved);
      if (!Array.isArray(data.bookmarks)) return;
      const validIds = new Set(state.index.mishnayot.map((item) => item.id));
      const seen = new Set();
      bookmarks = data.bookmarks.filter((item) => {
        if (!item || !validIds.has(item.id) || seen.has(item.id) ||
            !Number.isInteger(item.color) || item.color < 0 || item.color >= BOOKMARK_COLORS.length) return false;
        seen.add(item.id);
        return true;
      });
      nextBookmarkColor = Number.isInteger(data.nextColor) && data.nextColor >= 0
        ? data.nextColor % BOOKMARK_COLORS.length : bookmarks.length % BOOKMARK_COLORS.length;
      return;
    }
    const legacyId = Number(localStorage.getItem(BOOKMARK_KEY));
    if (state.index.mishnayot.some((item) => item.id === legacyId)) {
      bookmarks = [{ id: legacyId, color: 0 }];
      nextBookmarkColor = 1;
      if (saveBookmarks()) localStorage.removeItem(BOOKMARK_KEY);
    }
  } catch {
    // Keep reading available if browser storage is unavailable or malformed.
  }
}

function setBookmark(id) {
  const existing = bookmarks.findIndex((item) => item.id === id);
  if (existing >= 0) {
    bookmarks.splice(existing, 1);
  } else {
    bookmarks.push({ id, color: nextBookmarkColor });
    nextBookmarkColor = (nextBookmarkColor + 1) % BOOKMARK_COLORS.length;
  }
  saveBookmarks();
  updateBookmarkButton();
}

function setBookmarkMenuOpen(open) {
  els.bookmarkMenu.hidden = !open;
  els.bookmarkJump.setAttribute("aria-expanded", String(open));
}

function moveBookmark(fromId, toId) {
  const bookmark = bookmarks.find((item) => item.id === fromId);
  if (!bookmark || fromId === toId || !state.index.mishnayot.some((item) => item.id === toId)) return;
  bookmarks = bookmarks.filter((item) => item.id !== toId);
  bookmark.id = toId;
  saveBookmarks();
  updateBookmarkButton();
}

function createBookmarkVisual(tag, className, color) {
  const element = document.createElement(tag);
  element.className = className;
  element.innerHTML = BOOKMARK_ICON;
  if (color !== undefined) element.style.setProperty("--bookmark-color", BOOKMARK_COLORS[color]);
  return element;
}

function createBookmarkDragPreview(id, source, x, y) {
  const bookmark = bookmarks.find((item) => item.id === id);
  if (!bookmark) return null;
  const preview = createBookmarkVisual("div", "bookmark-drag-preview", bookmark.color);
  const bounds = source.querySelector("svg").getBoundingClientRect();
  const scale = 1.15;
  preview.style.width = `${bounds.width * scale}px`;
  preview.style.height = `${bounds.height * scale}px`;
  preview.bookmarkOffsetX = (x - bounds.left) * scale;
  preview.bookmarkOffsetY = (y - bounds.top) * scale;
  preview.setAttribute("aria-hidden", "true");
  document.body.append(preview);
  return preview;
}

function positionBookmarkDragPreview(preview, x, y) {
  preview.style.left = `${x - preview.bookmarkOffsetX}px`;
  preview.style.top = `${y - preview.bookmarkOffsetY}px`;
}

function makeBookmarkDraggable(element, id) {
  let preview;
  element.draggable = true;
  enableBookmarkTouchDrag(element, id);
  element.addEventListener("dragstart", (event) => {
    if (!bookmarks.some((item) => item.id === id)) {
      event.preventDefault();
      return;
    }
    draggedBookmarkId = id;
    event.stopPropagation();
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData("text/plain", String(id));
    preview = createBookmarkDragPreview(id, element, event.clientX, event.clientY);
    event.dataTransfer.setDragImage(preview, preview.bookmarkOffsetX, preview.bookmarkOffsetY);
    element.classList.add("bookmark-picked-up");
  });
  element.addEventListener("dragend", () => {
    preview?.remove();
    preview = null;
    element.classList.remove("bookmark-picked-up");
    draggedBookmarkId = null;
    document.querySelectorAll(".bookmark-drop-target").forEach((item) => item.classList.remove("bookmark-drop-target"));
  });
}

function enableBookmarkTouchDrag(element, id) {
  let holdTimer, frame, ghost, target, hoveredSummary, hoverStarted;
  let startX, startY, x, y;
  let suppressClickUntil = 0;
  const clearTarget = () => {
    target?.classList.remove("bookmark-drop-target");
    target = null;
  };
  const tick = () => {
    positionBookmarkDragPreview(ghost, x, y);
    const under = document.elementFromPoint(x, y);
    clearTarget();
    target = under?.closest(".mishna-nav-row");
    target?.classList.add("bookmark-drop-target");
    const summary = under?.closest("summary");
    if (summary !== hoveredSummary) {
      hoveredSummary = summary;
      hoverStarted = Date.now();
    }
    if (summary && Date.now() - hoverStarted >= 500) summary.parentElement.open = true;
    const bounds = els.sidebar.getBoundingClientRect();
    if (x >= bounds.left && x <= bounds.right && y >= bounds.top && y <= bounds.bottom) {
      if (y < bounds.top + 60) els.sidebar.scrollTop -= 10;
      if (y > bounds.bottom - 60) els.sidebar.scrollTop += 10;
    }
    frame = requestAnimationFrame(tick);
  };
  const finish = (commit) => {
    clearTimeout(holdTimer);
    holdTimer = null;
    if (!ghost) return;
    cancelAnimationFrame(frame);
    const destination = target ? Number(target.dataset.id) : null;
    ghost.remove();
    ghost = null;
    element.classList.remove("bookmark-picked-up");
    clearTarget();
    hoveredSummary = null;
    draggedBookmarkId = null;
    suppressClickUntil = Date.now() + 800;
    if (commit && destination !== null) moveBookmark(id, destination);
  };
  element.addEventListener("touchstart", (event) => {
    if (event.touches.length !== 1) { finish(false); return; }
    if (!bookmarks.some((item) => item.id === id)) return;
    startX = x = event.touches[0].clientX;
    startY = y = event.touches[0].clientY;
    holdTimer = setTimeout(() => {
      holdTimer = null;
      draggedBookmarkId = id;
      ghost = createBookmarkDragPreview(id, element, startX, startY);
      if (!ghost) { draggedBookmarkId = null; return; }
      element.classList.add("bookmark-picked-up");
      tick();
    }, 450);
  }, { passive: true });
  element.addEventListener("touchmove", (event) => {
    if (event.touches.length !== 1) { finish(false); return; }
    x = event.touches[0].clientX;
    y = event.touches[0].clientY;
    if (ghost) event.preventDefault();
    else if (Math.hypot(x - startX, y - startY) > 10) finish(false);
  }, { passive: false });
  element.addEventListener("touchend", (event) => {
    if (ghost) event.preventDefault();
    finish(true);
  }, { passive: false });
  element.addEventListener("touchcancel", () => finish(false));
  element.addEventListener("contextmenu", (event) => {
    if (ghost || holdTimer) event.preventDefault();
  });
  element.addEventListener("click", (event) => {
    if (Date.now() < suppressClickUntil) {
      event.preventDefault();
      event.stopImmediatePropagation();
    }
  }, true);
}

function enableBookmarkDrop(row, id) {
  row.addEventListener("dragover", (event) => {
    if (draggedBookmarkId === null) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
    row.classList.add("bookmark-drop-target");
  });
  row.addEventListener("dragleave", (event) => {
    if (!row.contains(event.relatedTarget)) row.classList.remove("bookmark-drop-target");
  });
  row.addEventListener("drop", (event) => {
    if (draggedBookmarkId === null) return;
    event.preventDefault();
    event.stopPropagation();
    const fromId = draggedBookmarkId;
    draggedBookmarkId = null;
    row.classList.remove("bookmark-drop-target");
    moveBookmark(fromId, id);
  });
}

function expandOnBookmarkDrag(summary, details) {
  let timer;
  summary.addEventListener("dragover", (event) => {
    if (draggedBookmarkId === null) return;
    event.preventDefault();
    if (!details.open && !timer) timer = setTimeout(() => {
      if (draggedBookmarkId !== null) details.open = true;
      timer = null;
    }, 500);
  });
  const cancel = () => { clearTimeout(timer); timer = null; };
  summary.addEventListener("dragleave", cancel);
  summary.addEventListener("drop", cancel);
}

function updateBookmarkButton() {
  els.bookmarkJump.disabled = bookmarks.length === 0;
  els.bookmarkJump.textContent = `סימניות (${bookmarks.length})`;
  els.bookmarkJump.title = "עבור לסימניות";
  if (bookmarks.length > 1) {
    els.bookmarkJump.setAttribute("aria-expanded", String(!els.bookmarkMenu.hidden));
  } else {
    setBookmarkMenuOpen(false);
    els.bookmarkJump.removeAttribute("aria-expanded");
  }
  const byId = new Map(bookmarks.map((item) => [item.id, item]));
  document.querySelectorAll(".bookmark-button").forEach((button) => {
    const bookmark = byId.get(Number(button.dataset.id));
    const active = Boolean(bookmark);
    button.draggable = active;
    button.classList.toggle("active", active);
    button.style.setProperty("--bookmark-color", active ? BOOKMARK_COLORS[bookmark.color] : "var(--muted)");
    button.setAttribute("aria-pressed", String(active));
    button.setAttribute("aria-label", active ? "הסר סימניה" : "שמור סימניה");
    button.title = active ? "לחץ להסרה; לחץ לחיצה ארוכה וגרור להעברה לכל משנה" : "שמור סימניה";
  });
  els.bookmarkMenu.replaceChildren();
  for (const bookmark of bookmarks) {
    const meta = state.index.mishnayot.find((item) => item.id === bookmark.id);
    const masechet = state.index.masechtot.find((item) => item.id === meta.massechet_id);
    const entry = createBookmarkVisual("button", "bookmark-entry", bookmark.color);
    entry.type = "button";
    makeBookmarkDraggable(entry, bookmark.id);
    const label = document.createElement("span");
    label.textContent = `${masechet.he_name} ${hebrewNumber(meta.perek)}:${hebrewNumber(meta.mishna_num)}`;
    entry.append(label);
    entry.addEventListener("click", () => {
      setBookmarkMenuOpen(false);
      els.bookmarkJump.focus();
      showMishna(bookmark.id, { scrollNav: true });
    });
    els.bookmarkMenu.append(entry);
  }
}

function loadPanelConfig() {
  try {
    const saved = JSON.parse(localStorage.getItem(PANEL_CONFIG_KEY) || "{}");
    for (const panel of Object.keys(state.visible)) {
      if (typeof saved[panel] === "boolean") {
        state.visible[panel] = saved[panel];
      }
    }
  } catch {
    return;
  }
}

function savePanelConfig() {
  try {
    localStorage.setItem(PANEL_CONFIG_KEY, JSON.stringify(state.visible));
  } catch {
    return;
  }
}

function updatePanelButtons() {
  for (const [panel, visible] of Object.entries(state.visible)) {
    document.querySelector(`[data-panel="${panel}"]`).classList.toggle("active", visible);
  }
}

let mobileMenuQuery;
let desktopMenuOpen = true;

function setMenuOpen(open) {
  if (!mobileMenuQuery.matches) desktopMenuOpen = open;
  if (!open) setBookmarkMenuOpen(false);
  document.body.classList.toggle("menu-open", open);
  els.menuButton.setAttribute("aria-expanded", String(open));
  els.menuButton.setAttribute("aria-label", open ? "סגור תפריט" : "פתח תפריט");
  els.drawerBackdrop.hidden = !open || !mobileMenuQuery.matches;
  els.sidebar.inert = !open;
}

function closeMenuOnMobile() {
  if (window.matchMedia("(max-width: 760px)").matches) {
    setMenuOpen(false);
  }
}

function parseHash() {
  const introMatch = location.hash.match(/intro-(\d+)/);
  if (introMatch) return { type: "intro", id: Number(introMatch[1]) };
  const match = location.hash.match(/mishna-(\d+)/);
  return match ? { type: "mishna", id: Number(match[1]) } : null;
}

function shouldOpenMishnaYomi() {
  const params = new URLSearchParams(location.search);
  return params.has("yomi") || params.get("mishna-yomi") === "true";
}

function mishnaMeta(id) {
  return state.index.mishnayot.find((item) => item.id === id) || state.index.mishnayot[0];
}

function localDateUtcValue(date) {
  return Date.UTC(date.getFullYear(), date.getMonth(), date.getDate());
}

function anchorDateUtcValue() {
  const { year, month, day } = MISHNA_YOMI_ANCHOR.date;
  return Date.UTC(year, month - 1, day);
}

function daysSinceAnchor(date = new Date()) {
  const dayMs = 24 * 60 * 60 * 1000;
  return Math.floor((localDateUtcValue(date) - anchorDateUtcValue()) / dayMs);
}

function mishnaYomiId(date = new Date()) {
  const ordered = state.index.mishnayot;
  const anchorIndex = ordered.findIndex((item) => item.id === MISHNA_YOMI_ANCHOR.firstMishnaId);
  if (anchorIndex < 0) return ordered[0].id;

  const offset = daysSinceAnchor(date) * 2;
  const index = ((anchorIndex + offset) % ordered.length + ordered.length) % ordered.length;
  return ordered[index].id;
}

function mishnaYomiPair(date = new Date()) {
  const ordered = state.index.mishnayot;
  const firstId = mishnaYomiId(date);
  const firstIndex = ordered.findIndex((item) => item.id === firstId);
  return [
    ordered[firstIndex],
    ordered[(firstIndex + 1) % ordered.length],
  ];
}

function formatMishnaRef(meta, includeMasechet = true) {
  const masechet = state.index.masechtot.find((item) => item.id === meta.massechet_id);
  const ref = `${meta.perek}:${meta.mishna_num}`;
  return includeMasechet ? `${masechet.he_name} ${ref}` : ref;
}

function mishnaYomiLabel(date = new Date()) {
  const [first, second] = mishnaYomiPair(date);
  const sameMasechet = first.massechet_id === second.massechet_id;
  const samePerek = sameMasechet && first.perek === second.perek;

  if (samePerek) {
    return `משנה יומי: ${formatMishnaRef(first)}-${second.mishna_num}`;
  }

  if (sameMasechet) {
    return `משנה יומי: ${formatMishnaRef(first)} - ${formatMishnaRef(second, false)}`;
  }

  return `משנה יומי: ${formatMishnaRef(first)} - ${formatMishnaRef(second)}`;
}

function updateMishnaYomiButton() {
  els.today.textContent = mishnaYomiLabel();
  els.today.title = "משנה יומית";
}

function hebrewNumber(number) {
  const letters = {
    1: "א",
    2: "ב",
    3: "ג",
    4: "ד",
    5: "ה",
    6: "ו",
    7: "ז",
    8: "ח",
    9: "ט",
    10: "י",
    11: "יא",
    12: "יב",
    13: "יג",
    14: "יד",
    15: "טו",
    16: "טז",
    17: "יז",
    18: "יח",
    19: "יט",
    20: "כ",
    21: "כא",
    22: "כב",
    23: "כג",
    24: "כד",
    25: "כה",
    26: "כו",
    27: "כז",
    28: "כח",
    29: "כט",
    30: "ל",
  };
  return letters[number] || String(number);
}

function hasIntro(masechet) {
  const introText = masechet.hakdama_txt || "";
  const introPlain = introText.replace(/<[^>]*>/g, "").replace(/\s|\uFEFF/g, "");
  return Boolean(introPlain && introPlain !== ".");
}

function introImage(masechetId) {
  if (masechetId !== 50) return "";
  const imagePath = "assets/pics/Kehati-Bais-HaMikdash.jpg";
  return `
    <figure class="intro-image">
      <a href="${imagePath}" target="_blank" rel="noopener">
        <img src="${imagePath}" alt="">
      </a>
    </figure>
  `;
}

async function loadMasechet(massechetId) {
  if (!state.loadedMasechtot.has(massechetId)) {
    const rows = await fetch(`data/masechtot/${massechetId}.json`).then((response) => response.json());
    state.loadedMasechtot.set(massechetId, rows);
  }
  return state.loadedMasechtot.get(massechetId);
}

function renderNav(filter = "") {
  const sedarimById = byId(state.index.sedarim);
  const current = mishnaMeta(state.currentId);
  const currentMasechet = state.index.masechtot.find((item) => item.id === current.massechet_id);
  const masechtot = state.index.masechtot.filter((masechet) => {
    if (!filter) return true;
    const needle = normalize(filter);
    return normalize(`${masechet.he_name} ${masechet.en_name}`).includes(needle);
  });
  const groups = new Map();

  for (const masechet of masechtot) {
    const seder = sedarimById.get(masechet.seder_id);
    if (!groups.has(seder.id)) groups.set(seder.id, { seder, items: [] });
    groups.get(seder.id).items.push(masechet);
  }

  els.nav.innerHTML = "";
  for (const group of groups.values()) {
    const sederDetails = document.createElement("details");
    sederDetails.className = "seder-group";
    sederDetails.open = Boolean(filter) || group.seder.id === currentMasechet?.seder_id;

    const heading = document.createElement("summary");
    heading.className = "seder";
    heading.textContent = `${group.seder.he_name} · ${group.seder.en_name}`;
    expandOnBookmarkDrag(heading, sederDetails);
    sederDetails.append(heading);

    for (const masechet of group.items) {
      const perakim = state.index.perakim.filter((perek) => perek.massechet_id === masechet.id);
      const details = document.createElement("details");
      details.className = "masechet-group";
      details.open = Boolean(filter) || masechet.id === current.massechet_id;
      const summary = document.createElement("summary");
      summary.className = "nav-item";
      expandOnBookmarkDrag(summary, details);
      summary.innerHTML = `${masechet.he_name} <small>${masechet.en_name}</small>`;
      details.append(summary);

      if (hasIntro(masechet)) {
        const introButton = document.createElement("button");
        introButton.className = "nav-item";
        introButton.type = "button";
        introButton.dataset.intro = masechet.id;
        introButton.textContent = "הקדמה";
        introButton.addEventListener("click", () => {
          showIntro(masechet.id);
        });
        details.append(introButton);
      }

      for (const perek of perakim) {
        const perekDetails = document.createElement("details");
        perekDetails.className = "perek-group";
        perekDetails.open = Boolean(filter) || (
          masechet.id === current.massechet_id && perek.perek_num === current.perek
        );

        const perekSummary = document.createElement("summary");
        perekSummary.className = "nav-item";
        expandOnBookmarkDrag(perekSummary, perekDetails);
        perekSummary.dataset.id = perek.from_mishna;
        perekSummary.textContent = `פרק ${perek.perek_num}`;
        perekDetails.append(perekSummary);

        const mishnayot = state.index.mishnayot.filter((mishna) => {
          return mishna.massechet_id === masechet.id && mishna.perek === perek.perek_num;
        });

        for (const mishna of mishnayot) {
          const button = document.createElement("button");
          button.className = "nav-item mishna-link mishna-nav-row";
          button.type = "button";
          button.dataset.id = mishna.id;
          enableBookmarkDrop(button, mishna.id);
          button.addEventListener("click", () => {
            showMishna(mishna.id);
          });

          const label = document.createElement("span");
          label.className = "mishna-nav-label";
          label.textContent = `משנה ${hebrewNumber(mishna.mishna_num)}`;
          button.append(label);

          const bookmark = createBookmarkVisual("button", "bookmark-button");
          bookmark.type = "button";
          bookmark.dataset.id = mishna.id;
          makeBookmarkDraggable(bookmark, mishna.id);
          bookmark.addEventListener("click", (event) => {
            event.stopPropagation();
            event.preventDefault();
            setBookmark(mishna.id);
          });
          button.append(bookmark);

          perekDetails.append(button);
        }

        details.append(perekDetails);
      }

      sederDetails.append(details);
    }

    els.nav.append(sederDetails);
  }
  updateBookmarkButton();
}

function revealNavItem(selector, { scroll = false } = {}) {
  document.querySelectorAll(".nav-item.active").forEach((item) => item.classList.remove("active"));

  let navItem = document.querySelector(selector);
  if (!navItem && els.search.value) {
    els.search.value = "";
    renderNav();
    navItem = document.querySelector(selector);
  }

  if (!navItem) return;

  navItem.classList.add("active");
  let parent = navItem.parentElement;
  while (parent) {
    if (parent.tagName === "DETAILS") parent.open = true;
    parent = parent.parentElement;
  }

  if (scroll) {
    requestAnimationFrame(() => {
      const sidebarRect = els.sidebar.getBoundingClientRect();
      const itemRect = navItem.getBoundingClientRect();
      const itemOffset = itemRect.top - sidebarRect.top + els.sidebar.scrollTop;
      els.sidebar.scrollTop = itemOffset - (els.sidebar.clientHeight / 2) + (navItem.offsetHeight / 2);
    });
  }
}

function showIntro(masechetId, { scrollNav = false } = {}) {
  const masechet = state.index.masechtot.find((item) => item.id === masechetId);
  const seder = state.index.sedarim.find((item) => item.id === masechet.seder_id);
  const firstMishna = state.index.mishnayot.find((item) => item.massechet_id === masechetId);

  state.currentId = firstMishna?.id || state.currentId;
  history.replaceState(null, "", `#intro-${masechet.id}`);

  els.breadcrumb.textContent = `${seder.he_name} / ${masechet.he_name}`;
  els.title.textContent = `${masechet.he_name} הקדמה`;
  els.introText.innerHTML = introImage(masechet.id) + normalizeAssetRefs(masechet.hakdama_txt);

  els.introPanel.hidden = false;
  els.mishnaPanel.hidden = true;
  els.kehatiPanel.hidden = true;
  els.bartenuraPanel.hidden = true;
  els.englishPanel.hidden = true;

  els.prev.disabled = true;
  els.next.disabled = !firstMishna;
  state.introNextId = firstMishna?.id || null;

  revealNavItem(`.nav-item[data-intro="${masechet.id}"]`, { scroll: scrollNav });
  closeMenuOnMobile();
}

async function showMishna(id, { scrollNav = false } = {}) {
  const meta = mishnaMeta(id);
  const rows = await loadMasechet(meta.massechet_id);
  const mishna = rows.find((item) => item.id === meta.id) || rows[0];
  const masechet = state.index.masechtot.find((item) => item.id === mishna.massechet_id);
  const seder = state.index.sedarim.find((item) => item.id === masechet.seder_id);

  state.currentId = mishna.id;
  setHash(mishna.id);

  els.breadcrumb.textContent = `${seder.he_name} / ${masechet.he_name}`;
  els.title.textContent = `${masechet.he_name} פרק ${mishna.perek} משנה ${mishna.mishna_num}`;
  els.mishnaText.innerHTML = normalizeAssetRefs(mishna.mishna_sdura || mishna.mishna_txt);
  els.kehatiText.innerHTML = normalizeAssetRefs(mishna.kehati_txt);
  els.bartenuraText.innerHTML = normalizeAssetRefs(mishna.bartenura_txt);
  els.englishText.innerHTML = normalizeAssetRefs(mishna.english_txt);

  els.introPanel.hidden = true;
  els.mishnaPanel.hidden = false;
  els.kehatiPanel.hidden = !state.visible.kehati;
  els.bartenuraPanel.hidden = !state.visible.bartenura;
  els.englishPanel.hidden = !state.visible.english;

  els.prev.disabled = mishna.id <= state.index.mishnayot[0].id;
  els.next.disabled = mishna.id >= state.index.mishnayot[state.index.mishnayot.length - 1].id;
  state.introNextId = null;

  revealNavItem(`.mishna-link[data-id="${mishna.id}"]`, { scroll: scrollNav });
  closeMenuOnMobile();
}

function setPanel(panel, visible) {
  state.visible[panel] = visible;
  document.querySelector(`[data-panel="${panel}"]`).classList.toggle("active", visible);
  els[`${panel}Panel`].hidden = !visible;
  savePanelConfig();
}

async function init() {
  mobileMenuQuery = window.matchMedia("(max-width: 760px)");
  mobileMenuQuery.addEventListener("change", () => {
  setMenuOpen(mobileMenuQuery.matches ? false : desktopMenuOpen);
});
setMenuOpen(!mobileMenuQuery.matches);

  const index = await fetch("data/index.json").then((response) => response.json());

  state.index = index;
  loadBookmarks();
  loadPanelConfig();
  updatePanelButtons();

  updateMishnaYomiButton();
  renderNav();
  const initial = parseHash();
  if (shouldOpenMishnaYomi()) {
    await showMishna(mishnaYomiId(), { scrollNav: true });
  } else if (initial?.type === "intro") {
    showIntro(initial.id, { scrollNav: true });
  } else if (initial) {
    await showMishna(initial.id, { scrollNav: true });
  } else {
    await showMishna(bookmarks[0]?.id || 1, { scrollNav: true });
  }

  els.search.addEventListener("input", () => renderNav(els.search.value));
  els.menuButton.addEventListener("click", () => {
    setMenuOpen(!document.body.classList.contains("menu-open"));
  });
  els.drawerBackdrop.addEventListener("click", () => setMenuOpen(false));
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      if (!els.bookmarkMenu.hidden) {
        setBookmarkMenuOpen(false);
        els.bookmarkJump.focus();
      } else {
        setMenuOpen(false);
      }
    }
  });
  window.addEventListener("hashchange", async () => {
    const next = parseHash();
    if (next.type === "intro") {
      showIntro(next.id, { scrollNav: true });
    } else {
      await showMishna(next.id, { scrollNav: true });
    }
  });
  els.prev.addEventListener("click", () => {
    showMishna(Math.max(state.index.mishnayot[0].id, state.currentId - 1));
  });
  els.next.addEventListener("click", () => {
    if (state.introNextId) {
      showMishna(state.introNextId);
      return;
    }
    showMishna(Math.min(state.index.mishnayot[state.index.mishnayot.length - 1].id, state.currentId + 1));
  });
  els.today.addEventListener("click", () => {
    showMishna(mishnaYomiId(), { scrollNav: true });
  });
  els.bookmarkJump.addEventListener("click", () => {
    if (bookmarks.length === 1) {
      showMishna(bookmarks[0].id, { scrollNav: true });
    } else if (bookmarks.length > 1) {
      setBookmarkMenuOpen(els.bookmarkMenu.hidden);
    }
  });

  document.addEventListener("click", (event) => {
    if (!els.bookmarkControl.contains(event.target)) setBookmarkMenuOpen(false);
  });
  els.bookmarkControl.addEventListener("focusout", (event) => {
    if (!els.bookmarkControl.contains(event.relatedTarget)) setBookmarkMenuOpen(false);
  });

  document.querySelectorAll("[data-panel]").forEach((button) => {
    button.addEventListener("click", () => {
      const panel = button.dataset.panel;
      setPanel(panel, !state.visible[panel]);
    });
  });
}

init().catch((error) => {
  els.title.textContent = "Could not load Mishnayot";
  els.mishnaText.textContent = error.message;
});
