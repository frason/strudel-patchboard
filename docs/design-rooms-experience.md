# Design: Rooms, what a person sees and does (experience)

Status: **draft 3, 2026-12-01 (owner answered the five questions, section 11; the board is now shared over the rehearsal, section 12). Nothing built. Companion to `docs/design-rooms.md`** (which says how it works; this says how it feels). Everything marked (proposal) is a choice for the owner to accept or change.  No mockups yet: step 1 of section 12 makes them in the real CSS.

## 1. The five moments

1. **Start.** A person with a board open wants others in. They press **Room** in the toolbar.
2. **Share.** They get two links, labelled in plain words, each with a Copy button.
3. **Join.** A friend opens a link. A dialog says what will happen. Nothing loads until they choose.
4. **Together.** Everyone sees who is here, who is touching what, and hears the board on their own speakers.
5. **Leave.** Closing the tab leaves quietly. The room stays for 24 hours after the last person goes.

## 2. Toolbar entry

One new button, **Room**, between Saves and Export (proposal). Not in a room it reads "Room". In a room it becomes a pill with a small green dot and the people count ("3 here"), and pressing it opens the room panel (section 4). On a phone it sits in the same bottom toolbar and the panel opens as a sheet.

## 3. Start a room (dialog)

Heading: **Start a room**. Body, plain words:

- "Everyone you invite edits this board with you, live. Each person hears it on their own speakers; no audio is sent."
- "Your sample files, keys and settings never leave your browser."
- A **Your name** box (prefilled from last time, up to 24 letters, shown to others).
- Checkbox, off: "Let people with the edit link reset the links" (proposal: off, so only the maker can).
- Buttons: **Start room** and Cancel.

After Start, the dialog becomes the share view (section 4) without closing, so the person never hunts for the links.

## 4. The room panel (also the share view)

Opens under the Room pill. From top to bottom:

- **Edit link**, labelled "People with this link can change the board", a Copy button, and a one-line warning "Anyone who gets this link can edit".
- **Watch link**, labelled "People with this link can watch and listen, not change", Copy.
- **People here**: a coloured dot, the name, and "(you)", "editing Bass", or "watching". Watchers are listed after editors.
- **Reset links** (maker only, by a private maker key kept in the maker's browser; a lost key cannot be recovered, and Start room says so in one line): "Stops the old links working and removes everyone from the room, you included. You get the new links and are back in at once; everyone else needs the new link." Confirm step. (Owner decision, 2026-12-01: reset closes everyone.)
- **Leave room** and, for the maker, **Close room** ("Deletes the board for everyone, now").
- A faint footer: "This room is deleted 24 hours after the last person leaves."

## 5. Joining (dialog, nothing loads first)

Heading: **Join Sam's room?** (the maker's name if known, else "this room"). Three lines: how many are here, whether this link edits or only watches, and what happens to the person's own board: "Your current board goes to Undo. [ ] Keep it as a save called *My board, 1 Dec*" (the box is on by default). Buttons: **Join** and **No thanks** (No thanks opens the app normally and keeps the link out of the address bar).

Edge: the room is gone or the link was reset: the dialog says so in words ("This room has closed, or the link was reset. Ask the person who invited you for a new one.") with only an OK.

## 6. Together: what is drawn

- **Other people's cursors**: a small flag with the name in that person's colour, fading after 5 seconds without moving (proposal).
- **A module someone is editing**: a coloured line on its title bar and the name in a small tag. Two people on one module is allowed (the last change to a field wins); the tag shows both names.
- **A change just arrived**: the changed field flashes once in the sender's colour, so "the filter just moved" is noticed, not mysterious.
- **Colours**: eight, fixed order, assigned at join, chosen to differ from module colours (proposal; to check on the actual palette).
- **Undo**: the Undo button works on your own changes only. When it skips a field someone else changed, a toast says "Sam changed that after you, so it was left."
- **Code panel**: unchanged. It shows the board's code; typed text stays personal (design-rooms section 9).

## 7. Watch-only mode

A watcher sees the board and everyone's cursors, can play, mute and solo for themselves (those are local), and cannot change the board. Every control that would change it is shown as disabled with the tooltip "You are watching. Ask for an edit link." A small "Watching" badge sits by the Room pill. Dragging a module does nothing and says why once, not on every attempt.

## 8. Things going wrong (each needs words on screen)

| What happened | What the person sees |
|---|---|
| Connection drops | The pill turns amber, "Reconnecting…". Edits keep working locally and are sent on return. After 30 seconds: "Offline. Your changes will be sent when you are back." |
| Server refuses a change (too big, too fast) | A toast naming the limit; the change is rolled back on screen. |
| Room is full | "This room has 8 people, the most it holds." with a retry. |
| The maker resets the links | Everyone is disconnected at once. The maker's browser, which holds the private maker key, is handed the new links and reconnects itself; everyone else sees "The links were reset. Ask the person who invited you for a new one." and keeps a saved copy of the board as it was. |
| Maker closes the room | Everyone sees "The room was closed." and keeps a copy of the board as it was at that moment (saved, not lost). |
| Room expired | Same as a reset link at join. |
| Two tabs, one person | Allowed; they appear as two names with "(2)" after the second (proposal). |
| Kill switch thrown | "Rooms are paused. Your board is safe on this device." New rooms cannot start; existing ones end with a saved copy. |

## 9. Small screens

On a phone: the pill is in the bottom toolbar; the panel is a sheet that rises from the bottom; cursors are not drawn (they would hide the controls) but the "editing X" tags still show; the Start and Join dialogs are full width. Touch dragging a module you do not have the edit link for is the same as above.

## 10. Words to use and to avoid

Use "room", "edit link", "watch link", "here". Avoid "session", "host", "peer", "sync", "token". The two links are never called "public" or "private", because both are secret.

## 11. Owner's answers (2026-12-01)

1. Button name: **Room**.
2. No "Request edit" button; a second link is enough.
3. Colour flash on remote changes: **on by default, with a settings switch**.
4. Room size: **8 people** for the first version; measure before raising.
5. The maker closing their browser changes nothing; **the room lives on** until 24 hours after the last person leaves.

## 12. What would be built, in order (after the owner answers)

1. Static mockup in the real CSS, behind a hidden flag, no network (checks layout, phone, dark/light).
2. The panel and dialogs wired to a fake in-page room (two iframes talking by `BroadcastChannel`), so the whole experience can be tried on one computer **before any server exists**. This is also where the "testable by you" part comes from.
3. The server (design-rooms.md section 12, phases 1 to 3).

**Status (2026-12-01):** steps 1 and 2 are built behind `?rooms`: the Room button, dialogs and panel, pointers, and now the board itself, shared between tabs of one browser (`src/roomsync.js`). The tab that made the room stands in for the server and keeps the authoritative board with the same rules as the real core (`src/roomops.js`); the others send changes to it and replay its answers. Per-person undo and watch-only work. Limits of the rehearsal: the room ends when the maker's tab closes; only tabs of one browser can join; no reconnect or gap handling over a real network. Step 3 (the server) is not started.
