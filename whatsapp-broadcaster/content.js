// Reads only the title of the conversation the user has currently opened.
// It never enumerates the chat list.
const BIDI = /[‎‏‪-‮⁦-⁩]/g;
const STATUS = /^(online|typing|last seen|click here|tap here)/i;
const UI_LABELS = /^(group info|contact info|profile details|chat info|menu|search|search\.\.\.|video call|voice call|more options|attach|back)$/i;
const clean = (s) => (s || "").replace(BIDI, "").replace(/\s+/g, " ").trim();

function valid(v) {
  return v && v.length < 160 && !STATUS.test(v) && !UI_LABELS.test(v);
}

function getOpenConversationTitle() {
  const header = document.querySelector("#main header");
  if (!header) return null;

  // 1. Known test id for the chat title, if present.
  const byId = header.querySelector('[data-testid="conversation-info-header-chat-title"]');
  const idText = clean(byId?.getAttribute("title") || byId?.textContent);
  if (valid(idText)) return idText;

  // 2. Elements whose visible text equals their title: the real name, not a tooltip.
  for (const el of header.querySelectorAll("span[title]")) {
    const t = clean(el.getAttribute("title"));
    if (valid(t) && clean(el.textContent) === t) return t;
  }

  // 3. Fallback: first non-label dir=auto text outside buttons.
  for (const el of header.querySelectorAll("span[dir='auto']")) {
    if (el.closest("button, [role='button'][aria-label]")) continue;
    const t = clean(el.textContent);
    if (valid(t)) return t;
  }
  return null;
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.type !== "GET_OPEN_GROUP_TITLE") return false;
  const title = getOpenConversationTitle();
  sendResponse({ ok: !!title, title, reason: title ? null : "Open a group conversation first." });
  return false;
});

// ---- User-initiated scan of the chat list (group names only) ----
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ROW_H = 76;
let scanning = false;

async function scanGroups() {
  const grid = document.querySelector('[data-testid="chat-list"] [role="grid"]');
  if (!grid) throw new Error("Chat list not found. Make sure the main chat list is visible.");
  const total = Number(grid.getAttribute("aria-rowcount")) || 0;
  let el = grid.parentElement;
  while (el && el.scrollHeight <= el.clientHeight) el = el.parentElement;
  if (!el) throw new Error("Chat list scroller not found.");

  const seen = new Map(); // row index -> {name, isGroup}
  const collect = () => {
    for (const row of document.querySelectorAll('[data-testid="chat-list"] [role="row"]')) {
      const m = /translateY\((-?\d+(?:\.\d+)?)px\)/.exec(row.style.transform);
      if (!m) continue;
      const name = clean(
        (row.querySelector('[data-testid="cell-frame-title"] [title]') || row.querySelector("[title]"))
          ?.getAttribute("title")
      );
      const isGroup = [...row.querySelectorAll("svg title")].some((t) => t.textContent.trim() === "ic-group-filled");
      seen.set(Math.round(Number(m[1]) / ROW_H), { name, isGroup });
    }
  };
  const sweep = async (factor) => {
    const step = Math.max(100, Math.floor(el.clientHeight * factor));
    const max = el.scrollHeight - el.clientHeight;
    for (let y = 0; y <= max + step; y += step) {
      el.scrollTop = Math.min(y, max);
      await sleep(220);
      collect();
    }
  };

  const original = el.scrollTop;
  try {
    el.scrollTop = 0;
    await sleep(250);
    await sweep(0.6);
    const missing = () => (total ? [...Array(total).keys()].filter((i) => !seen.has(i)).length : 0);
    if (missing() > 0) await sweep(0.3); // finer second pass only if gaps remain
    const counts = new Map();
    for (const { name, isGroup } of seen.values()) {
      if (isGroup && name) counts.set(name, (counts.get(name) || 0) + 1);
    }
    const groups = [...counts].map(([name, count]) => ({ name, count }))
      .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" }));
    return { groups, scanned: seen.size, total, at: Date.now() };
  } finally {
    el.scrollTop = original;
  }
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.type !== "SCAN_GROUPS") return false;
  if (scanning) { sendResponse({ ok: false, reason: "Scan already running." }); return false; }
  scanning = true;
  scanGroups()
    .then(async (result) => {
      await chrome.storage.local.set({ groupList: result }); // survives popup closing
      sendResponse({ ok: true, ...result });
    })
    .catch((e) => sendResponse({ ok: false, reason: e.message }))
    .finally(() => { scanning = false; });
  return true; // async response
});

// ---- Open a queued group and pre-fill the message box. It NEVER presses Send. ----
const isGroupRow = (row) => [...row.querySelectorAll("svg title")].some((t) => t.textContent.trim() === "ic-group-filled");
const rowName = (row) =>
  clean((row.querySelector('[data-testid="cell-frame-title"] [title]') || row.querySelector("[title]"))?.getAttribute("title"));

function getScroller() {
  const grid = document.querySelector('[data-testid="chat-list"] [role="grid"]');
  let el = grid?.parentElement;
  while (el && el.scrollHeight <= el.clientHeight) el = el.parentElement;
  return el;
}

async function findGroupRow(name) {
  const target = clean(name).toLowerCase();
  const find = () => [...document.querySelectorAll('[data-testid="chat-list"] [role="row"]')]
    .find((r) => isGroupRow(r) && rowName(r).toLowerCase() === target);
  let row = find();
  if (row) return row;
  const el = getScroller();
  if (!el) return null;
  const original = el.scrollTop;
  const step = Math.max(100, Math.floor(el.clientHeight * 0.6));
  const max = el.scrollHeight - el.clientHeight;
  for (let y = 0; y <= max + step && !row; y += step) {
    el.scrollTop = Math.min(y, max);
    await sleep(200);
    row = find();
  }
  if (!row) el.scrollTop = original;
  return row;
}

async function openAndFill(name, text) {
  const row = await findGroupRow(name);
  if (!row) throw new Error(`Group "${name}" not found in the chat list.`);
  const target = row.querySelector('[data-testid="cell-frame-container"]') || row;
  for (const type of ["mousedown", "mouseup", "click"]) {
    target.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, view: window }));
  }
  const want = clean(name).toLowerCase();
  for (let i = 0; i < 30; i++) { // wait up to ~3s for the chat to open
    await sleep(100);
    if ((getOpenConversationTitle() || "").toLowerCase() === want) break;
    if (i === 29) throw new Error("Could not open the group. Click it manually.");
  }
  const box = document.querySelector('#main footer [contenteditable="true"]');
  if (!box) throw new Error("Message box not found.");
  await fillMessageBox(box, text);
}

// Insert text exactly as typed: line breaks, blank lines and WhatsApp markers
// (*bold*, _italic_, ~strike~, ```mono```, > quote, - / 1. lists) are preserved.
// WhatsApp applies the formatting itself when the message is sent.
async function fillMessageBox(box, raw) {
  const text = String(raw).replace(/\r\n?/g, "\n");
  box.focus();
  document.execCommand("selectAll");
  document.execCommand("delete");
  await sleep(50);

  // Method 1: simulate a paste of plain text. WhatsApp's editor turns "\n" into real line breaks.
  const dt = new DataTransfer();
  dt.setData("text/plain", text);
  box.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }));
  await sleep(120);
  if (box.textContent.replace(/\s/g, "").length) return;

  // Method 2: type line by line, using Shift+Enter style line breaks between lines.
  box.focus();
  const lines = text.split("\n");
  for (let i = 0; i < lines.length; i++) {
    if (i) {
      const ok = box.dispatchEvent(new InputEvent("beforeinput", { inputType: "insertLineBreak", bubbles: true, cancelable: true }));
      if (ok) document.execCommand("insertLineBreak");
    }
    if (lines[i]) document.execCommand("insertText", false, lines[i]);
  }
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.type !== "OPEN_AND_FILL") return false;
  openAndFill(message.name, message.text)
    .then(() => { startWatch(message.name); sendResponse({ ok: true }); })
    .catch((e) => sendResponse({ ok: false, reason: e.message }));
  return true;
});

// ---- Auto-advance: after YOU send, fill the next group. It never presses Send. ----
const boxEl = () => document.querySelector('#main footer [contenteditable="true"]');
const boxEmpty = () => { const b = boxEl(); return !!b && b.textContent.replace(/[\s\u200b]/g, "") === ""; };
const boxHasText = () => { const b = boxEl(); return !!b && b.textContent.replace(/[\s\u200b]/g, "") !== ""; };
const rand = (a, b) => a + Math.random() * (b - a);
const getState = async () => (await chrome.storage.local.get("broadcasterState")).broadcasterState;
let busy = false;

// Move the queue to the next group and fill it (used by auto-detect and by the on-page button).
async function advanceAndFill(pause = true) {
  if (busy) return;
  busy = true;
  try {
    const st = await getState();
    if (!st?.started || st.index >= st.groups.length) return;
    if (pause) await sleep(rand(1500, 3000));
    st.index += 1;
    st.filled = false;
    delete st.error;
    if (st.index < st.groups.length) {
      try {
        await openAndFill(st.groups[st.index], st.message);
        st.filled = true;
      } catch (e) { st.error = e.message; }
    }
    await chrome.storage.local.set({ broadcasterState: st });
  } finally { busy = false; }
}

// Detect the user's own Send (Enter key or clicking the Send button), then wait for the box to clear.
let sending = false;
async function onUserSend() {
  if (sending || busy || !boxHasText()) return;
  const st = await getState();
  if (!st?.started || !st.auto || !st.filled) return;
  sending = true;
  try {
    for (let i = 0; i < 30; i++) { // up to ~6s for WhatsApp to clear the box
      await sleep(200);
      if (boxEmpty()) return await advanceAndFill(true);
    }
  } finally { sending = false; }
}
document.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.shiftKey && e.target.closest?.('#main footer [contenteditable="true"]')) onUserSend();
}, true);
document.addEventListener("click", (e) => {
  const btn = e.target.closest?.("#main footer button, #main footer [role='button']");
  if (!btn) return;
  const label = (btn.getAttribute("aria-label") || "").toLowerCase();
  const isOther = /attach|emoji|sticker|gif|voice|record|schedule/.test(label);
  // While the box has text, the button in the send slot is Send (labels vary), so any non-attach/emoji/voice button counts.
  if (!isOther && boxHasText()) onUserSend();
}, true);

function startWatch() {} // kept for compatibility; detection is now event based

// ---- Small on-page control so you never need to open the popup ----
let pill;
function updatePill(st) {
  const show = st?.started && st.index < st.groups.length;
  if (!show) { pill?.remove(); pill = null; return; }
  if (!pill) {
    pill = document.createElement("div");
    pill.style.cssText = "position:fixed;right:16px;bottom:84px;z-index:99999;background:#176b55;color:#fff;font:600 12px Arial,sans-serif;padding:8px 10px;border-radius:10px;box-shadow:0 2px 8px #0004;display:flex;gap:8px;align-items:center";
    pill.innerHTML = '<span></span><button style="border:0;border-radius:6px;padding:5px 8px;font-weight:700;cursor:pointer">Next group →</button>';
    pill.querySelector("button").addEventListener("click", () => advanceAndFill(false));
    document.body.append(pill);
  }
  pill.querySelector("span").textContent = `Group ${st.index + 1}/${st.groups.length}`;
}
getState().then(updatePill);
chrome.storage.onChanged.addListener((ch) => { if (ch.broadcasterState) updatePill(ch.broadcasterState.newValue); });
chrome.runtime.onMessage.addListener((m) => { if (m?.type === "STOP_WATCH") sending = false; });
