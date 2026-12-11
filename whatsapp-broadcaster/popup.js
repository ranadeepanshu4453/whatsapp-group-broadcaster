const $ = (id) => document.getElementById(id);
const BIDI = /[‎‏‪-‮⁦-⁩]/g;
const WA_URL = "https://web.whatsapp.com/";

let state = { groups: [], message: "", index: 0, started: false, filled: false, auto: true };

const clean = (s) => s.replace(BIDI, "").replace(/\s+/g, " ").trim();

// Parse textarea -> unique (case-insensitive), cleaned group names, order kept.
function parseGroups(text) {
  const seen = new Set();
  const out = [];
  for (const line of text.split(/\r?\n/)) {
    const g = clean(line);
    const k = g.toLowerCase();
    if (g && !seen.has(k)) { seen.add(k); out.push(g); }
  }
  return out;
}

const notify = (msg) => { $("toast").textContent = msg; };
const isActive = () => state.started && state.index < state.groups.length;

function render() {
  const n = state.groups.length;
  const active = isActive();
  const done = state.started && state.index >= n && n > 0;
  $("count").textContent = `${n} group${n === 1 ? "" : "s"}`;
  $("status").textContent = !n
    ? "Add groups and a message to begin."
    : done ? "Queue completed. Check that all messages were sent."
    : state.started ? `Group ${state.index + 1} of ${n} · Send manually in WhatsApp`
    : "Queue saved. Start when you're ready.";
  $("current").textContent = active ? `Next group: ${state.groups[state.index]}` : "";
  $("copy").disabled = !active || !state.message;
  $("next").disabled = !active;
  $("skip").disabled = !active;
  $("fill").disabled = !active || !state.message;
  $("auto").checked = state.auto !== false;
  $("fill").textContent = state.filled && state.auto !== false ? "Skip this group → next" : state.filled ? (state.index + 1 < n ? "✓ I sent it → next group" : "✓ I sent it → finish") : "Open group & fill message";
  $("start").disabled = !n || !state.message || active;
}

const save = () => chrome.storage.local.set({ broadcasterState: state });
async function persist() { await save(); render(); }

function readEditor() {
  state.groups = parseGroups($("groups").value);
  state.message = $("message").value.replace(/\r\n?/g, "\n").replace(/^\n+|\s+$/g, "");
}

async function copyMessage(okMsg) {
  try {
    await navigator.clipboard.writeText(state.message);
    notify(okMsg);
  } catch {
    notify("Clipboard access failed. Copy the message from the editor.");
  }
}

async function advance(label) {
  if (!isActive()) return;
  state.index += 1;
  state.filled = false;
  await persist();
  if (isActive()) await copyMessage(`${label} Next group ready; message copied.`);
  else notify("Queue completed.");
}

// Autosave drafts while editing (only when no queue is running).
let timer;
function onEdit() {
  if (state.started) return;
  clearTimeout(timer);
  timer = setTimeout(() => { readEditor(); save(); render(); }, 400);
}
$("groups").addEventListener("input", onEdit);
$("message").addEventListener("input", onEdit);

// ---- Formatting toolbar: wraps the selection in WhatsApp markers ----
const FORMATS = {
  bold: ["*", "*"], italic: ["_", "_"], strike: ["~", "~"], mono: ["```", "```"],
};
function wrapSelection(kind) {
  const ta = $("message");
  const [open, close] = FORMATS[kind];
  const { selectionStart: a, selectionEnd: b, value } = ta;
  const sel = value.slice(a, b);
  ta.focus();
  ta.setRangeText(open + sel + close, a, b, "end");
  if (!sel) ta.setSelectionRange(a + open.length, a + open.length);
  ta.dispatchEvent(new Event("input", { bubbles: true }));
}
function prefixLines(prefix, numbered) {
  const ta = $("message");
  const { selectionStart: a, selectionEnd: b, value } = ta;
  const start = value.lastIndexOf("\n", a - 1) + 1;
  let end = value.indexOf("\n", b); if (end < 0) end = value.length;
  const out = value.slice(start, end).split("\n").map((l, i) => (numbered ? `${i + 1}. ` : prefix) + l).join("\n");
  ta.focus();
  ta.setRangeText(out, start, end, "end");
  ta.dispatchEvent(new Event("input", { bubbles: true }));
}
document.querySelector(".fmt").addEventListener("click", (e) => {
  const b = e.target.closest("button[data-fmt]");
  if (!b) return;
  const k = b.dataset.fmt;
  if (FORMATS[k]) wrapSelection(k);
  else if (k === "quote") prefixLines("> ");
  else if (k === "bullet") prefixLines("- ");
  else if (k === "number") prefixLines("", true);
});
$("message").addEventListener("keydown", (e) => {
  if (!(e.ctrlKey || e.metaKey)) return;
  const k = e.key.toLowerCase();
  const kind = k === "b" ? "bold" : k === "i" ? "italic" : null;
  if (kind) { e.preventDefault(); wrapSelection(kind); }
});

$("addCurrent").addEventListener("click", async () => {
  const [tab] = await chrome.tabs.query({ url: WA_URL + "*", active: true, currentWindow: true });
  if (!tab) return notify("Open WhatsApp Web in the active tab, then open the group you want to add.");
  try {
    const res = await chrome.tabs.sendMessage(tab.id, { type: "GET_OPEN_GROUP_TITLE" });
    if (!res?.ok) return notify(res?.reason || "Could not read the open chat title. Reload WhatsApp Web and try again.");
    const title = clean(res.title);
    const existing = parseGroups($("groups").value);
    if (existing.some((x) => x.toLowerCase() === title.toLowerCase())) return notify("That chat is already in your list.");
    $("groups").value = [...existing, title].join("\n");
    readEditor();
    await persist();
    notify(`Added: ${title}`);
  } catch {
    notify("Content script not connected. Reload WhatsApp Web and the extension, then try again.");
  }
});

$("save").addEventListener("click", async () => {
  readEditor();
  Object.assign(state, { index: 0, started: false, filled: false });
  await persist();
  notify("Queue saved locally.");
});

$("start").addEventListener("click", async () => {
  readEditor();
  if (!state.groups.length || !state.message) return notify("Add at least one group and a message.");
  Object.assign(state, { index: 0, started: true, filled: false });
  await persist();
  await copyMessage("Queue started; message copied.");
  $("fill").click(); // fill the first group right away; auto-fill handles the rest
});

// One button: fill the current group; on the next click, count it as sent and fill the next group.
$("fill").addEventListener("click", async () => {
  if (!isActive()) return;
  const [tab] = await chrome.tabs.query({ url: WA_URL + "*" });
  if (!tab) return notify("Open WhatsApp Web first.");
  if (state.filled) { // previous group was sent by you -> move on
    state.index += 1;
    state.filled = false;
    await persist();
    if (!isActive()) return notify("Queue completed.");
  }
  await chrome.tabs.update(tab.id, { active: true });
  try {
    const r = await chrome.tabs.sendMessage(tab.id, { type: "OPEN_AND_FILL", name: state.groups[state.index], text: state.message });
    if (r?.ok) { state.filled = true; await persist(); notify("Filled. Review, press Send in WhatsApp, then click the button again for the next group."); }
    else notify(r?.reason || "Failed. Open the group manually.");
  } catch {
    notify("Content script not connected. Reload WhatsApp Web and try again.");
  }
});
$("auto").addEventListener("change", async () => {
  state.auto = $("auto").checked;
  await persist();
  if (!state.auto) {
    const tabs = await chrome.tabs.query({ url: WA_URL + "*" });
    for (const t of tabs) chrome.tabs.sendMessage(t.id, { type: "STOP_WATCH" }).catch(() => {});
  }
  notify(state.auto ? "Auto-fill on: after you send, the next group is filled." : "Auto-fill off.");
});
// Content script advances the queue while the popup is closed; stay in sync.
chrome.storage.onChanged.addListener((ch) => {
  if (!ch.broadcasterState) return;
  state = { ...state, ...ch.broadcasterState.newValue };
  render();
  if (state.error) { notify("Auto-fill stopped: " + state.error); delete state.error; save(); }
  else if (state.started) notify(isActive() ? `Next group filled: ${state.groups[state.index]}. Review and press Send.` : "Queue completed.");
});

$("copy").addEventListener("click", () => copyMessage("Message copied. Paste it into the selected WhatsApp group."));
$("next").addEventListener("click", () => advance("Marked sent."));
$("skip").addEventListener("click", () => advance("Skipped."));
$("open").addEventListener("click", () => chrome.tabs.create({ url: WA_URL }));

// ---- Group picker: checkbox state == membership in the "Selected groups" textarea ----
let groupList = [];
const fmtAge = (t) => new Date(t).toLocaleString([], { dateStyle: "short", timeStyle: "short" });

function renderPicker() {
  $("pickerBody").hidden = !groupList.length;
  const q = $("filter").value.trim().toLowerCase();
  const chosen = new Set(parseGroups($("groups").value).map((g) => g.toLowerCase()));
  const shown = groupList.filter((g) => g.name.toLowerCase().includes(q));
  const frag = document.createDocumentFragment();
  for (const g of shown) {
    const row = document.createElement("label");
    row.className = "row";
    const cb = document.createElement("input");
    cb.type = "checkbox";
    cb.checked = chosen.has(g.name.toLowerCase());
    cb.dataset.name = g.name;
    const name = document.createElement("span");
    name.textContent = g.name;
    row.append(cb, name);
    if (g.count > 1) { const n = document.createElement("em"); n.textContent = `×${g.count}`; row.append(n); }
    frag.append(row);
  }
  if (!shown.length) { const d = document.createElement("div"); d.className = "empty"; d.textContent = "No groups match."; frag.append(d); }
  $("list").replaceChildren(frag);
  $("selCount").textContent = `${chosen.size} selected`;
}

async function setSelected(names, on) {
  if (state.started) { notify("Queue is running. Press Save queue to edit the selection."); return renderPicker(); }
  const cur = parseGroups($("groups").value);
  const drop = new Set(names.map((n) => n.toLowerCase()));
  const next = on ? [...cur, ...names] : cur.filter((g) => !drop.has(g.toLowerCase()));
  $("groups").value = parseGroups(next.join("\n")).join("\n");
  readEditor();
  await persist();
  renderPicker();
}
const shownNames = () => [...$("list").querySelectorAll("input")].map((i) => i.dataset.name);
$("list").addEventListener("change", (e) => { if (e.target.matches("input")) setSelected([e.target.dataset.name], e.target.checked); });
$("selAll").addEventListener("click", () => setSelected(shownNames(), true));
$("selNone").addEventListener("click", () => setSelected(shownNames(), false));
$("filter").addEventListener("input", renderPicker);
$("groups").addEventListener("input", renderPicker);

function applyScan(r) {
  groupList = r?.groups || [];
  $("scanInfo").textContent = r ? `${groupList.length} groups · ${fmtAge(r.at)}` : "Not scanned yet";
  renderPicker();
}
chrome.storage.onChanged.addListener((ch) => { if (ch.groupList) applyScan(ch.groupList.newValue); });

$("scan").addEventListener("click", async () => {
  const [tab] = await chrome.tabs.query({ url: WA_URL + "*", active: true, currentWindow: true });
  if (!tab) return notify("Open WhatsApp Web in the active tab first.");
  $("scan").disabled = true;
  $("scan").textContent = "Scanning… keep WhatsApp open (~15s)";
  try {
    const r = await chrome.tabs.sendMessage(tab.id, { type: "SCAN_GROUPS" });
    if (!r?.ok) notify(r?.reason || "Scan failed. Reload WhatsApp Web and try again.");
    else notify(`Found ${r.groups.length} groups (${r.scanned}/${r.total} chats scanned).`);
  } catch {
    notify("Scan interrupted or content script not connected. Reload WhatsApp Web and try again.");
  } finally {
    $("scan").disabled = false;
    $("scan").textContent = "⟳ Scan my WhatsApp groups";
  }
});

(async function load() {
  const { broadcasterState, groupList: saved } = await chrome.storage.local.get(["broadcasterState", "groupList"]);
  if (broadcasterState) state = { ...state, ...broadcasterState };
  if (saved) { groupList = saved.groups || []; $("scanInfo").textContent = `${groupList.length} groups · ${fmtAge(saved.at)}`; }
  $("groups").value = state.groups.join("\n");
  $("message").value = state.message;
  render();
  renderPicker();
})();
