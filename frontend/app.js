async function fetchJSON(url, opts) {
  const res = await fetch(url, opts);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

let currentDirectories = [];
let indexPollInterval = null;

// ── FOLDER CHIPS ──────────────────────────────────────────────────────────────

function renderFolderChips() {
  const container = document.getElementById("folder-chips");
  if (currentDirectories.length === 0) { container.innerHTML = ""; return; }
  container.innerHTML = currentDirectories.map(dir => {
    const name = dir.split("/").filter(Boolean).pop();
    return `<div class="folder-chip">
      <span title="${escapeAttr(dir)}">${escapeHtml(name)}</span>
      <button class="folder-chip-remove" data-dir="${escapeAttr(dir)}">✕</button>
    </div>`;
  }).join("");
  container.querySelectorAll(".folder-chip-remove").forEach(btn => {
    btn.addEventListener("click", () => {
      currentDirectories = currentDirectories.filter(d => d !== btn.dataset.dir);
      renderFolderChips();
    });
  });
}

// ── DIRECTORY ─────────────────────────────────────────────────────────────────

document.getElementById("dir-btn").addEventListener("click", openDirectory);
document.getElementById("dir-input").addEventListener("keydown", e => {
  if (e.key === "Enter") openDirectory();
});

document.getElementById("browse-btn").addEventListener("click", async () => {
  const btn = document.getElementById("browse-btn");
  btn.disabled = true;
  btn.textContent = "Picking…";
  try {
    const data = await fetchJSON("/api/browse");
    if (data.path) {
      document.getElementById("dir-input").value = data.path;
      openDirectory();
    }
  } catch (e) { /* user cancelled */ }
  finally {
    btn.disabled = false;
    btn.textContent = "Browse…";
  }
});

async function openDirectory() {
  const dir = document.getElementById("dir-input").value.trim();
  const status = document.getElementById("dir-status");
  if (!dir) return;

  status.className = "dir-status";
  status.textContent = "Scanning...";

  try {
    const data = await fetchJSON("/api/index/scan?directory=" + encodeURIComponent(dir));
    if (data.error) {
      status.className = "dir-status err";
      status.textContent = "Invalid directory path.";
      return;
    }
    if (!currentDirectories.includes(dir)) {
      currentDirectories.push(dir);
      renderFolderChips();
    }
    document.getElementById("dir-input").value = "";
    const unindexed = data.total_images - data.indexed;
    if (unindexed === 0) {
      status.className = "dir-status ok";
      status.textContent = `${data.total_images} images found — all indexed. Ready to search.`;
    } else {
      status.className = "dir-status ok";
      status.textContent = `${data.total_images} images found — ${data.indexed} indexed, ${unindexed} to index. Starting AI indexing...`;
      startIndexing(dir);
    }
  } catch (e) {
    status.className = "dir-status err";
    status.textContent = "Could not read directory.";
  }
}

// ── INDEXING ──────────────────────────────────────────────────────────────────

async function startIndexing(dir) {
  const section = document.getElementById("index-section");
  section.style.display = "block";

  try {
    const data = await fetchJSON("/api/index", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ directory: dir }),
    });
    if (data.error === "missing_openai_api_key") {
      document.getElementById("index-section").style.display = "none";
      const status = document.getElementById("dir-status");
      status.className = "dir-status err";
      status.textContent = data.message;
      return;
    }
    pollIndexing();
  } catch (e) {
    console.error("Failed to start indexing", e);
  }
}

function pollIndexing() {
  if (indexPollInterval) clearInterval(indexPollInterval);
  indexPollInterval = setInterval(async () => {
    try {
      const state = await fetchJSON("/api/index/status");
      const bar = document.getElementById("index-bar");
      const label = document.getElementById("index-label");
      const current = document.getElementById("index-current");
      const pct = state.total > 0 ? Math.round((state.processed / state.total) * 100) : 0;
      bar.style.width = pct + "%";
      label.textContent = `${state.processed} / ${state.total} images indexed`;
      current.textContent = state.current ? `Processing: ${state.current}` : "";

      if (!state.running) {
        clearInterval(indexPollInterval);
        indexPollInterval = null;
        if (state.current === "OpenAI API key missing") {
          label.textContent = "OpenAI API key is not configured.";
          current.textContent = "Add OPENAI_API_KEY to .env before indexing photos.";
          document.getElementById("dir-status").textContent =
            "OpenAI API key is not configured. Existing indexed photos can still be searched.";
          return;
        }
        label.textContent = `Indexing stopped — ${state.processed} images indexed so far.`;
        current.textContent = "";
        const stopBtn = document.getElementById("stop-btn");
        stopBtn.disabled = false;
        stopBtn.textContent = "Stop Indexing";
        document.getElementById("dir-status").textContent =
          `${state.processed} images indexed. Ready to search.`;
        setTimeout(() => {
          document.getElementById("index-section").style.display = "none";
        }, 3000);
      }
    } catch (e) { /* ignore */ }
  }, 2000);
}

document.getElementById("stop-btn").addEventListener("click", async () => {
  const btn = document.getElementById("stop-btn");
  btn.disabled = true;
  btn.textContent = "Stopping...";
  await fetch("/api/index/stop", { method: "POST" });
});

// Auto-resume if indexing is already running
(async () => {
  try {
    const state = await fetchJSON("/api/index/status");
    if (state.running) {
      document.getElementById("index-section").style.display = "block";
      pollIndexing();
    }
  } catch (e) { /* ignore */ }
})();

// ── SEARCH HISTORY ────────────────────────────────────────────────────────────

const HISTORY_KEY = "photo-search-history";
const MAX_HISTORY = 8;

function getHistory() {
  try { return JSON.parse(localStorage.getItem(HISTORY_KEY) || "[]"); } catch { return []; }
}

function addToHistory(q) {
  let h = getHistory().filter(x => x !== q);
  h.unshift(q);
  localStorage.setItem(HISTORY_KEY, JSON.stringify(h.slice(0, MAX_HISTORY)));
}

function renderHistory() {
  const h = getHistory();
  const el = document.getElementById("search-history");
  if (h.length === 0) { el.style.display = "none"; return; }
  el.style.display = "block";
  el.innerHTML = h.map(q => `
    <div class="history-item">
      <span class="history-icon">🕐</span>
      <span class="history-text">${escapeHtml(q)}</span>
      <button class="history-remove" data-q="${escapeAttr(q)}">✕</button>
    </div>`).join("");
  el.querySelectorAll(".history-item").forEach(item => {
    item.addEventListener("click", e => {
      if (e.target.classList.contains("history-remove")) return;
      document.getElementById("search-input").value = item.querySelector(".history-text").textContent;
      el.style.display = "none";
      doSearch();
    });
  });
  el.querySelectorAll(".history-remove").forEach(btn => {
    btn.addEventListener("click", e => {
      e.stopPropagation();
      const h = getHistory().filter(x => x !== btn.dataset.q);
      localStorage.setItem(HISTORY_KEY, JSON.stringify(h));
      renderHistory();
    });
  });
}

const searchInput = document.getElementById("search-input");
searchInput.addEventListener("focus", renderHistory);
searchInput.addEventListener("input", renderHistory);
document.addEventListener("click", e => {
  if (!e.target.closest(".search-wrapper")) {
    document.getElementById("search-history").style.display = "none";
  }
});

// ── SEARCH ────────────────────────────────────────────────────────────────────

document.getElementById("search-btn").addEventListener("click", doSearch);
document.getElementById("search-input").addEventListener("keydown", e => {
  if (e.key === "Enter") doSearch();
  if (e.key === "Escape") document.getElementById("search-history").style.display = "none";
});

async function doSearch() {
  const q = document.getElementById("search-input").value.trim();
  if (!q) return;

  document.getElementById("search-history").style.display = "none";
  addToHistory(q);

  const btn = document.getElementById("search-btn");
  btn.disabled = true;
  btn.textContent = "Searching...";

  const section = document.getElementById("results-section");
  const grid = document.getElementById("results-grid");
  section.style.display = "block";
  grid.innerHTML = "<div class='empty-state'>Searching...</div>";

  try {
    // Search across all indexed folders (no directory filter when multiple)
    let url = "/api/search?q=" + encodeURIComponent(q);
    if (currentDirectories.length === 1) url += "&directory=" + encodeURIComponent(currentDirectories[0]);
    const results = await fetchJSON(url);

    document.getElementById("results-count").textContent =
      results.length + (results.length === 1 ? " result" : " results") + ` for "${q}"`;

    if (results.length === 0) {
      grid.innerHTML = "<div class='empty-state'>No images found. Try different keywords or index more images.</div>";
    } else {
      grid.innerHTML = results.map((r, i) => renderPhotoCard(r, i)).join("");
      attachCardListeners(results);
    }
  } catch (e) {
    grid.innerHTML = "<div class='empty-state'>Search failed. Please try again.</div>";
  } finally {
    btn.disabled = false;
    btn.textContent = "Search";
  }
}

// ── RENDER ────────────────────────────────────────────────────────────────────

function formatSize(bytes) {
  if (!bytes) return "";
  if (bytes < 1024) return bytes + " B";
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + " KB";
  return (bytes / (1024 * 1024)).toFixed(1) + " MB";
}

function renderPhotoCard(photo, index) {
  const thumb = `/api/image?path=${encodeURIComponent(photo.path)}`;
  const delay = Math.min(index * 40, 600);
  const size = photo.size ? `<div class="photo-size">${formatSize(photo.size)}</div>` : "";
  return `
    <div class="photo-card" data-path="${escapeAttr(photo.path)}" style="animation-delay:${delay}ms">
      <img class="photo-thumb" src="${thumb}" alt="${escapeAttr(photo.filename)}"
           loading="lazy" onerror="this.style.opacity='0'" />
      <div class="photo-info">
        <div class="photo-name">${escapeHtml(photo.filename)}</div>
        ${size}
        <div class="photo-desc">${escapeHtml(photo.description || "")}</div>
      </div>
    </div>`;
}

function attachCardListeners(results) {
  document.querySelectorAll(".photo-card").forEach((card, i) => {
    card.addEventListener("click", () => openLightbox(results[i]));
  });
}

function escapeHtml(s) {
  return String(s).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;");
}
function escapeAttr(s) {
  return String(s).replace(/"/g,"&quot;");
}

// ── LIGHTBOX ──────────────────────────────────────────────────────────────────

let currentLightboxPath = "";

function openLightbox(photo) {
  currentLightboxPath = photo.path;
  const lb = document.getElementById("lightbox");
  document.getElementById("lightbox-img").src = `/api/image?path=${encodeURIComponent(photo.path)}`;
  document.getElementById("lightbox-caption").textContent = photo.filename;
  document.getElementById("lightbox-desc").textContent = photo.description || "";
  lb.style.display = "flex";
  document.body.style.overflow = "hidden";
}

document.getElementById("lightbox-reveal").addEventListener("click", async () => {
  if (!currentLightboxPath) return;
  await fetch("/api/reveal", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ path: currentLightboxPath }),
  });
});

function closeLightbox() {
  document.getElementById("lightbox").style.display = "none";
  document.getElementById("lightbox-img").src = "";
  document.body.style.overflow = "";
}

document.getElementById("lightbox-close").addEventListener("click", closeLightbox);
document.getElementById("lightbox-bg").addEventListener("click", closeLightbox);
document.addEventListener("keydown", e => {
  if (e.key === "Escape") closeLightbox();
});
