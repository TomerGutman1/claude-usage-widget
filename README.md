# Claude Usage Widget

A Chrome extension that shows your Claude Max rate-limit utilisation as a toolbar badge and popup.

![badge showing usage percentage with color-coded bars]

## What it shows

- **Rate limits** — 5-Hour, Daily, Weekly, Monthly, and Opus windows with % used and reset countdown
- **API spend** — monthly cost and per-model token breakdown (optional, requires an Admin API key)

## Installation

### 1. Download the extension

Click **Code → Download ZIP** on this page, then unzip it anywhere on your computer.

### 2. Load it in Chrome

1. Open Chrome and go to `chrome://extensions`
2. Enable **Developer mode** (toggle in the top-right corner)
3. Click **Load unpacked**
4. Select the unzipped folder

The Claude icon will appear in your toolbar. Pin it for easy access (click the puzzle-piece icon → pin Claude Usage Widget).

### 3. Sign in to claude.ai

The extension reads your rate-limit data from your active claude.ai session. Just make sure you're logged in to [claude.ai](https://claude.ai) in the same Chrome profile — no extra setup needed.

> **Requirement:** you need an active **Claude Max** subscription for rate-limit data to appear.

### 4. (Optional) Add an Anthropic Admin API key for API usage

If you also use the Anthropic API and want to see your monthly spend:

1. Go to [console.anthropic.com/settings/apikeys](https://console.anthropic.com/settings/apikeys) and create an **Admin** API key (it starts with `sk-ant-admin-...`)
2. Click the **⚙** icon in the extension popup
3. Paste your key and click **Save**

Your key is stored only in your local browser storage — it is never sent anywhere except the official Anthropic API.

## Updating

Re-download the ZIP, replace the folder contents, then go to `chrome://extensions` and click the **↻** refresh icon on the extension card.

## Privacy

- No analytics, no tracking, no external servers.
- Rate-limit data is fetched directly from `claude.ai` using your existing session cookie.
- The Admin API key (if provided) is stored locally in `chrome.storage.local` and used only to call `api.anthropic.com`.
