# WhatsApp Group Broadcaster v1.5

Free, local-only Chrome extension starter for a user-confirmed message queue.

## Install / update
1. Extract the ZIP.
2. Open `chrome://extensions`.
3. Enable Developer mode.
4. Click **Load unpacked** and select this folder (or click Reload if updating the existing unpacked extension).
5. Reload the WhatsApp Web tab.

## Pick groups from a list (new)
1. Open WhatsApp Web with the main chat list visible.
2. Click **Scan my WhatsApp groups** and keep the tab open about 15 seconds. The list is kept locally.
3. Tick the groups you want (filter box, Select shown / Clear shown available).

The scan runs only when you click it, reads group names only, and stays on your computer.

## Add an existing group
1. Open WhatsApp Web and select the group conversation.
2. Open the extension popup.
3. Click **Add currently open WhatsApp chat**.
4. Repeat for each group you want to include.
5. Enter your text message and save/start the queue.

The extension reads only the title of the conversation currently open after your explicit click. It does not scan the entire chat list, collect member details, or access message history.

## Sending workflow
Click **Open group & fill message**: the extension opens the queued group and types the message into the box. Review it and press Send yourself; the extension never presses Send.

For each queued group, open that group yourself in WhatsApp Web, paste the prepared message (it is auto-copied when the queue starts and after each step), review it, and press WhatsApp's Send button. Then click **Mark sent & next**, or **Skip** to pass over a group.

## Limitations
WhatsApp Web has no public API for listing existing personal-account groups. The visible UI and its markup can change, so this helper may need maintenance. It does not perform unattended bulk sending. WhatsApp's terms prohibit impermissible automated messaging and unauthorized harvesting; see https://www.whatsapp.com/legal/terms-of-service and https://faq.whatsapp.com/434518851968943.

## Formatting (v1.5)
The message is inserted into WhatsApp exactly as written, including line breaks and blank lines. Use the toolbar (or Ctrl+B / Ctrl+I) to wrap text in WhatsApp's markers: `*bold*`, `_italic_`, `~strike~`, ```` ```mono``` ````, `- bullets`, `1. numbers`, `> quote`. WhatsApp renders the formatting when you press Send.

## One-button flow (v1.6)
Click **Open group & fill message**. Review and press Send in WhatsApp yourself. The same button now reads **I sent it → next group**: clicking it marks the previous group done, opens the next group and fills the message.

## Auto-fill next group (v1.7)
With **Auto-fill next group after I press Send** ticked, press Send yourself in WhatsApp; the extension notices the message went out, pauses a couple of seconds, opens the next group and fills the message. You still press Send every time. Keep the WhatsApp tab open. Untick the box to go back to the one-button flow.

## v1.7.2
Send detection now listens for your own Enter key / Send-button click in WhatsApp, then waits for the box to clear before filling the next group. A green "Group n/N · Next group →" button also appears on the WhatsApp page so you can move on without opening the popup.
