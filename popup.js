const LIMIT_LABELS = {
  five_hour: "5-Hour",
  daily: "Daily",
  weekly: "Weekly",
  seven_day: "7-Day",
  seven_day_opus: "7-Day Opus",
  monthly: "Monthly",
};

function colorClass(pct) {
  if (pct < 50) return "green";
  if (pct < 80) return "orange";
  return "red";
}

function formatResetTime(date) {
  const now = new Date();
  const isToday = date.toDateString() === now.toDateString();
  const tomorrow = new Date(now);
  tomorrow.setDate(tomorrow.getDate() + 1);
  const isTomorrow = date.toDateString() === tomorrow.toDateString();

  const time = date.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  if (isToday) return `${time} today`;
  if (isTomorrow) return `${time} tomorrow`;
  return `${time} ${date.toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" })}`;
}

function timeUntil(isoString) {
  const resetDate = new Date(isoString);
  const diff = resetDate - Date.now();
  if (diff <= 0) return "resetting…";
  const h = Math.floor(diff / 3_600_000);
  const m = Math.floor((diff % 3_600_000) / 60_000);
  const relative = h > 24
    ? `${Math.floor(h / 24)}d ${h % 24}h`
    : `${h}h ${m}m`;
  return `resets in ${relative} · <strong>${formatResetTime(resetDate)}</strong>`;
}

function renderLimits(usage) {
  const container = document.getElementById("limits");
  container.innerHTML = "";

  // Sort: show highest utilization first
  const entries = Object.entries(usage)
    .filter(([, v]) => v && typeof v.utilization === "number")
    .sort((a, b) => b[1].utilization - a[1].utilization);

  if (entries.length === 0) {
    container.innerHTML = '<div class="limit"><span class="limit-name">No usage data available</span></div>';
    return;
  }

  for (const [key, limit] of entries) {
    const pct = Math.round(limit.utilization);
    const cls = colorClass(pct);
    const label = LIMIT_LABELS[key] || key.replace(/_/g, " ");
    const reset = limit.resets_at ? timeUntil(limit.resets_at) : "";

    const card = document.createElement("div");
    card.className = "limit";
    card.innerHTML = `
      <div class="limit-header">
        <span class="limit-name">${label}</span>
        <span class="limit-pct ${cls}">${pct}%</span>
      </div>
      <div class="bar-bg">
        <div class="bar-fill ${cls}" style="width:${pct}%"></div>
      </div>
      ${reset ? `<div class="limit-reset">${reset}</div>` : ""}
    `;
    container.appendChild(card);
  }
}

function renderUpdated(ts) {
  const el = document.getElementById("updated");
  if (!ts) { el.textContent = ""; return; }
  const ago = Math.round((Date.now() - ts) / 60_000);
  el.textContent = ago < 1 ? "just now" : `${ago}m ago`;
}

function showError(msg) {
  const el = document.getElementById("error");
  if (msg) {
    el.textContent = msg;
    el.classList.remove("hidden");
  } else {
    el.classList.add("hidden");
  }
}

// --- Settings panel ---

function initSettings() {
  const settingsBtn = document.getElementById("settings-btn");
  const panel = document.getElementById("settings-panel");
  const input = document.getElementById("api-key-input");
  const saveBtn = document.getElementById("save-key");
  const clearBtn = document.getElementById("clear-key");
  const status = document.getElementById("key-status");

  settingsBtn.addEventListener("click", () => {
    panel.classList.toggle("hidden");
  });

  // Load existing key state
  chrome.storage.local.get("anthropicApiKey", ({ anthropicApiKey }) => {
    if (anthropicApiKey) {
      input.value = "••••••••••••" + anthropicApiKey.slice(-4);
      input.disabled = true;
      saveBtn.classList.add("hidden");
      clearBtn.classList.remove("hidden");
    }
  });

  saveBtn.addEventListener("click", async () => {
    const key = input.value.trim();
    if (!key || !key.startsWith("sk-ant-admin")) {
      status.textContent = "Key must start with sk-ant-admin-...";
      status.className = "key-status error-text";
      return;
    }
    await chrome.storage.local.set({ anthropicApiKey: key });
    input.value = "••••••••••••" + key.slice(-4);
    input.disabled = true;
    saveBtn.classList.add("hidden");
    clearBtn.classList.remove("hidden");
    status.textContent = "✓ Saved";
    status.className = "key-status success-text";
    setTimeout(() => status.classList.add("hidden"), 2000);
  });

  clearBtn.addEventListener("click", async () => {
    await chrome.storage.local.remove(["anthropicApiKey", "apiUsage"]);
    input.value = "";
    input.disabled = false;
    saveBtn.classList.remove("hidden");
    clearBtn.classList.add("hidden");
    status.textContent = "Key removed";
    status.className = "key-status";
    setTimeout(() => status.classList.add("hidden"), 2000);
    renderApiUsage(null, null);
  });
}

// --- API usage rendering ---

function formatTokens(n) {
  if (n >= 1_000_000_000) return (n / 1_000_000_000).toFixed(1) + "B";
  if (n >= 1_000_000) return (n / 1_000_000).toFixed(1) + "M";
  if (n >= 1_000) return (n / 1_000).toFixed(1) + "K";
  return String(n);
}

function shortenModel(name) {
  return name
    .replace("claude-", "")
    .replace("-latest", "");
}

function renderApiUsage(apiUsage, apiUsageError) {
  const container = document.getElementById("api-usage");
  const section = document.getElementById("api-section");

  // Check if key exists
  chrome.storage.local.get("anthropicApiKey", ({ anthropicApiKey }) => {
    if (!anthropicApiKey) {
      section.classList.remove("hidden");
      container.innerHTML = '<div class="api-prompt">Add API key in ⚙ to see API usage</div>';
      return;
    }

    if (apiUsageError) {
      section.classList.remove("hidden");
      container.innerHTML = `<div class="api-prompt error-text">${apiUsageError}</div>`;
      return;
    }

    if (!apiUsage) {
      section.classList.remove("hidden");
      container.innerHTML = '<div class="api-prompt">Click ↻ to fetch API usage</div>';
      return;
    }

    section.classList.remove("hidden");
    let html = "";

    // Total spend
    html += `<div class="api-total">
      <span class="api-total-label">This month</span>
      <span class="api-total-amount">$${apiUsage.totalCostDollars.toFixed(2)}</span>
    </div>`;

    // Token totals
    html += `<div class="api-tokens">
      <span>↓ ${formatTokens(apiUsage.totalInputTokens)} in</span>
      <span>↑ ${formatTokens(apiUsage.totalOutputTokens)} out</span>
    </div>`;

    // Per-model breakdown
    if (apiUsage.modelBreakdown.length > 0) {
      html += '<div class="model-list">';
      for (const m of apiUsage.modelBreakdown) {
        if (m.costDollars < 0.005) continue; // skip negligible
        html += `<div class="model-row">
          <span class="model-name">${shortenModel(m.model)}</span>
          <span class="model-cost">$${m.costDollars.toFixed(2)}</span>
        </div>`;
      }
      html += "</div>";
    }

    container.innerHTML = html;
  });
}

// --- Main load ---

async function load() {
  const { usage, lastUpdated, error, apiUsage, apiUsageError } = await chrome.storage.local.get([
    "usage",
    "lastUpdated",
    "error",
    "apiUsage",
    "apiUsageError",
  ]);
  showError(error);
  if (usage) renderLimits(usage);
  renderUpdated(lastUpdated);
  renderApiUsage(apiUsage, apiUsageError);
}

document.getElementById("refresh").addEventListener("click", async (e) => {
  const btn = e.currentTarget;
  btn.classList.add("spinning");
  btn.disabled = true;

  try {
    await chrome.runtime.sendMessage({ action: "refresh" });
    await load();
  } finally {
    btn.classList.remove("spinning");
    btn.disabled = false;
  }
});

initSettings();
load();
