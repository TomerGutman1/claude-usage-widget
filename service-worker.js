const POLL_INTERVAL_MINUTES = 5;
const ALARM_NAME = "claude-usage-poll";

// --- Fetch usage data ---

async function getOrgId() {
  const cookie = await chrome.cookies.get({
    url: "https://claude.ai",
    name: "lastActiveOrg",
  });
  if (!cookie) throw new Error("No lastActiveOrg cookie — are you logged in to claude.ai?");
  return cookie.value;
}

async function fetchUsage() {
  try {
    const orgId = await getOrgId();
    const res = await fetch(
      `https://claude.ai/api/organizations/${orgId}/usage`,
      { credentials: "include" }
    );
    if (!res.ok) throw new Error(`API ${res.status}: ${res.statusText}`);
    const data = await res.json();

    await chrome.storage.local.set({
      usage: data,
      lastUpdated: Date.now(),
      error: null,
    });

    updateBadge(data);
    return data;
  } catch (err) {
    console.error("[claude-usage]", err.message);
    await chrome.storage.local.set({ error: err.message });
    chrome.action.setBadgeText({ text: "!" });
    chrome.action.setBadgeBackgroundColor({ color: "#EF4444" });
  }
}

// --- Fetch Anthropic API usage ---

async function fetchApiUsage() {
  try {
    const { anthropicApiKey } = await chrome.storage.local.get("anthropicApiKey");
    if (!anthropicApiKey) return; // skip silently if no key configured

    const now = new Date();
    const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);
    const startingAt = startOfMonth.toISOString().split("T")[0] + "T00:00:00Z";
    const endingAt = now.toISOString().split("T")[0] + "T23:59:59Z";

    const headers = {
      "x-api-key": anthropicApiKey,
      "anthropic-version": "2023-06-01",
    };

    const [costRes, usageRes] = await Promise.all([
      fetch(
        `https://api.anthropic.com/v1/organizations/cost_report?starting_at=${startingAt}&ending_at=${endingAt}&bucket_width=1d`,
        { headers }
      ),
      fetch(
        `https://api.anthropic.com/v1/organizations/usage_report/messages?starting_at=${startingAt}&ending_at=${endingAt}&bucket_width=1d&group_by[]=model`,
        { headers }
      ),
    ]);

    if (!costRes.ok) throw new Error(`Cost API ${costRes.status}: ${costRes.statusText}`);
    if (!usageRes.ok) throw new Error(`Usage API ${usageRes.status}: ${usageRes.statusText}`);

    const costData = await costRes.json();
    const usageData = await usageRes.json();

    // Aggregate cost per model and total
    let totalCostCents = 0;
    const modelCosts = {};
    for (const bucket of costData.data || []) {
      for (const result of bucket.results || []) {
        const amount = parseFloat(result.amount) || 0;
        totalCostCents += amount;
        const model = result.model || "unknown";
        modelCosts[model] = (modelCosts[model] || 0) + amount;
      }
    }

    // Aggregate tokens per model
    let totalInputTokens = 0;
    let totalOutputTokens = 0;
    const modelTokens = {};
    for (const bucket of usageData.data || []) {
      for (const result of bucket.results || []) {
        const input = result.input_tokens || 0;
        const output = result.output_tokens || 0;
        totalInputTokens += input;
        totalOutputTokens += output;
        const model = result.model || "unknown";
        if (!modelTokens[model]) modelTokens[model] = { input: 0, output: 0 };
        modelTokens[model].input += input;
        modelTokens[model].output += output;
      }
    }

    // Sort models by cost descending
    const modelBreakdown = Object.entries(modelCosts)
      .map(([model, costCents]) => ({
        model,
        costDollars: costCents / 100,
        tokens: modelTokens[model] || { input: 0, output: 0 },
      }))
      .sort((a, b) => b.costDollars - a.costDollars);

    await chrome.storage.local.set({
      apiUsage: {
        totalCostDollars: totalCostCents / 100,
        totalInputTokens,
        totalOutputTokens,
        modelBreakdown,
        month: `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`,
      },
      apiUsageError: null,
    });
  } catch (err) {
    console.error("[claude-usage] API usage error:", err.message);
    await chrome.storage.local.set({ apiUsageError: err.message });
  }
}

// --- Dynamic icon ---

function pctColor(pct) {
  if (pct < 40) return { fg: "#34D399", bg: "#2d2d5e" };  // green
  if (pct < 60) return { fg: "#FACC15", bg: "#2d2d5e" };  // yellow
  if (pct < 80) return { fg: "#FB923C", bg: "#2d2d5e" };  // orange
  return { fg: "#F87171", bg: "#2d2d5e" };                // red
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function drawIcon(fiveHourPct, weeklyPct, size) {
  const canvas = new OffscreenCanvas(size, size);
  const ctx = canvas.getContext("2d");

  const showWeekly = weeklyPct > 66 && weeklyPct > fiveHourPct;
  const displayPct = showWeekly ? weeklyPct : fiveHourPct;
  const displayColor = pctColor(displayPct);
  const weeklyBg = pctColor(weeklyPct);
  const fiveHourFg = pctColor(fiveHourPct);

  // Rounded background — subtle tint from weekly status
  const radius = Math.round(size * 0.18);
  roundRect(ctx, 0, 0, size, size, radius);
  ctx.fillStyle = weeklyBg.bg;
  ctx.fill();

  // Thin inner border for depth
  roundRect(ctx, 0.5, 0.5, size - 1, size - 1, radius);
  ctx.strokeStyle = "rgba(255,255,255,0.06)";
  ctx.lineWidth = 1;
  ctx.stroke();

  // Number — colored by its own status
  const fs = Math.round(size * 0.8);
  ctx.font = `900 ${fs}px sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = displayColor.fg;
  const textY = showWeekly ? size * 0.45 : size * 0.5;
  ctx.fillText(`${displayPct}`, size / 2, textY);

  // Bottom accent bar when showing weekly (reveals 5hr status)
  if (showWeekly) {
    const barH = Math.max(Math.round(size * 0.1), 2);
    const barY = size - barH - Math.round(size * 0.06);
    const barPad = Math.round(size * 0.15);
    roundRect(ctx, barPad, barY, size - barPad * 2, barH, barH / 2);
    ctx.fillStyle = fiveHourFg.fg;
    ctx.globalAlpha = 0.7;
    ctx.fill();
    ctx.globalAlpha = 1;
  }

  return ctx.getImageData(0, 0, size, size);
}

function updateBadge(usage) {
  const fiveHourPct = usage.five_hour ? Math.round(usage.five_hour.utilization) : 0;
  const weeklyPct = usage.weekly ? Math.round(usage.weekly.utilization) : 0;

  chrome.action.setIcon({
    imageData: {
      16: drawIcon(fiveHourPct, weeklyPct, 16),
      32: drawIcon(fiveHourPct, weeklyPct, 32),
    },
  });

  chrome.action.setBadgeText({ text: "" });
}

// --- Alarms ---

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === ALARM_NAME) {
    fetchUsage();
    fetchApiUsage();
  }
});

// --- Messages from popup ---

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg.action === "refresh") {
    Promise.all([fetchUsage(), fetchApiUsage()]).then(() => sendResponse({ ok: true }));
    return true; // keep channel open for async
  }
});

// --- Init on install / startup ---

chrome.runtime.onInstalled.addListener(() => {
  chrome.alarms.create(ALARM_NAME, { periodInMinutes: POLL_INTERVAL_MINUTES });
  fetchUsage();
  fetchApiUsage();
});

chrome.runtime.onStartup.addListener(() => {
  chrome.alarms.create(ALARM_NAME, { periodInMinutes: POLL_INTERVAL_MINUTES });
  fetchUsage();
  fetchApiUsage();
});
