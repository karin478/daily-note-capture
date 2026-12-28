# daily-note-capture

**English** | [简体中文](README.zh-CN.md)

Press **⌃Space** anywhere on macOS to open a floating panel with today's Obsidian daily note. Type, then press it again (or Esc) to put it away. It saves by itself, and you never have to switch to Obsidian or wait for it to start.

- The panel edits the real Markdown file in your vault.
- Headings, bold text, lists, tasks, `[[links]]`, `#tags` and images are rendered as you type, much like Obsidian's live preview.
- The folder, template and date format come from Obsidian's Daily notes settings, or from the Periodic Notes plugin.
- Weekly, monthly and yearly notes are one click away.
- A free-form canvas mode works on the same `.canvas` files as Obsidian.
- An optional book mode finds any book and opens its note.

> **The interface is in Chinese only for now.** Button names below are given in Chinese so you can find them.

## Install

Ask your AI agent to follow [INSTALL.md](INSTALL.md). It finds your vault and daily-note folder, and checks for shortcut conflicts. You need macOS, Obsidian, Python 3.9 or later, and [Hammerspoon](https://www.hammerspoon.org), which is free.

## Using the panel

| Action | How |
|---|---|
| Open or close the panel | **⌃Space** (you can change it, see [Settings](#settings)) |
| Close | **Esc** |
| Previous / next day | **⌘[** / **⌘]**, or ‹ › beside the date |
| Daily / weekly / monthly / yearly note | 日 / 周 / 月 / 年 at the top. ‹ › and ⌘[ ⌘] then move by that period |
| Back to today | 回到今天 |
| Insert the time | **⌘T** |
| Open the canvas, or go back to the note | 画布, or **⌘⇧C** |
| New mind map, canvas or Excalidraw drawing | **＋** at the top right |
| Zoom in / out / reset | **⌘=** / **⌘-** / **⌘0** |

- **Saving.** The panel saves shortly after you stop typing, and when it closes. If the note also changed somewhere else, the two versions are merged line by line. If both changed the same place, both are kept and you are asked to check.
- **New notes.** A note that doesn't exist yet shows your template. The file is created when you type the first character. Yearly notes are the exception: clicking 年 creates the current one right away.
- **Cursor.** The panel remembers where you were in each note.
- **Links and tags.** `[[` completes note names and `#` completes tags. Clicking a link opens it in Obsidian.
- **Paste and drop.** Images and files go to your Obsidian attachment folder. Text copied from web pages becomes Markdown.
- **Drawings.** ＋ creates the file, inserts `![[…]]` at the cursor and opens it. Mind maps need the [Markmind](https://github.com/MarkMindCkm/obsidian-markmind) plugin, and drawings need [Excalidraw](https://github.com/zsviczian/obsidian-excalidraw-plugin).
- **Weeks** start on Monday and use ISO numbers, such as `2026-W51`.
- **Command line.** `.venv/bin/python capture.py "a sentence"` adds a line to the end of today's note.

## Canvas

Press **⌘⇧C** in the panel, or click 画布.

- **Topics.** Double-click an empty spot or press N, type a name and press Return. Each topic is a card you write in with Markdown. Press S for a sticky note.
- **Boards inside boards.** Add a sub-board with 添加子画布 and double-click its thumbnail to go in. The path at the top takes you back.
- **Connect.** Drag from the dot on a card's edge to another card, or to an empty spot to create a new topic. Double-click a line to label it.
- **Arrange.** Drag to select, Shift-click to add or remove, G to group, ⌥-drag to copy. Scroll to pan, ⌘-scroll to zoom, ⇧1 to see everything. ⌘K searches.
- **Tasks.** Write `- [ ] ` anywhere, at any indent, for a checkbox. Cards and boards also have their own done state.
- **Time tags.** Type `@` and a time in Chinese, such as `明天 15:00` or `下周三`, or a date such as `12/30`. It is stored as plain text, like `@2026-12-29 15:00`. Unfinished tasks turn red when they are overdue.
- **Focus.** Press F on a selected card, or ⇧⌘F while editing, to enlarge it. Press ⇧⌘F again for full screen, and Esc to leave.
- **From your notes.** Open a daily, weekly, monthly or yearly note from the sidebar, select some text and click 摘为主题 to turn it into a topic.
- **Hidden folders.** Folders named `Private`, `私密` or `_trash` never appear in the canvas, and the canvas can't read or write files in them.

Boards are standard JSON Canvas files, so you can open the same board in Obsidian. New topics are saved as `.md` files in `Panel Cards/` inside the canvas folder. A topic's done state is stored in its `status` property as `未完成` (not done) or `已完成` (done). The done state of boards is in `.panel-status.json` in the canvas folder, so keep that file when you back up or move your vault. Obsidian doesn't show these states as buttons.

Finish and save on one side before editing the same board on the other. Changes to different cards are merged when possible. If the same thing changed in both places, you can save your version as a copy.

## Settings

Most people don't need any. To change something, edit `~/.config/daily-note-capture/config.json`. Every key is optional:

```json
{
  "vault": "/Users/you/Documents/MyVault",
  "folder": "Journal/Daily",
  "template": "Templates/Daily",
  "format": "YYYY-MM-DD",
  "year_folder": "Journal/Yearly",
  "mindmap_folder": "Maps/Mindmaps",
  "canvas_folder": "Maps/Canvas",
  "excalidraw_folder": "Excalidraw",
  "hotkey": "ctrl+space"
}
```

| Key | Meaning | If left out |
|---|---|---|
| `vault` | Full path to the vault | Used automatically if Obsidian knows exactly one vault. Required if there are several |
| `folder` | Daily note folder, relative to the vault | Obsidian's Daily notes setting |
| `template` | Template file, relative to the vault. `.md` is optional | Obsidian's Daily notes setting |
| `format` | Date format of the file name. Supports `YYYY YY MM M DD D`, `/` for subfolders and `[text]` | Obsidian's Daily notes setting, then `YYYY-MM-DD` |
| `week_folder` / `week_template` / `week_format` | The same for weekly notes | Periodic Notes. The default format is `gggg-[W]ww` |
| `month_folder` / `month_template` / `month_format` | The same for monthly notes | Periodic Notes. The default format is `YYYY-MM` |
| `year_folder` / `year_template` / `year_format` | The same for yearly notes | Periodic Notes. The default format is `YYYY` |
| `mindmap_folder` | Where ＋ puts new mind maps | The vault root |
| `canvas_folder` | Where canvases are kept | `Canvas/` for canvas mode, the vault root for ＋ |
| `excalidraw_folder` | Where ＋ puts new drawings | The Excalidraw plugin's folder, then the vault root |
| `hotkey` | Shortcut for the panel, such as `cmd+shift+n` | `ctrl+space` |

Without Periodic Notes, weekly, monthly and yearly notes sit beside the daily notes. Templates can use `{{date}}`, `{{date:YYYY-MM-DD}}` and `{{title}}`. Templater's `<% %>` syntax is not supported and is left as it is.

After a change, run `.venv/bin/python capture.py --doctor` to check the paths, then choose **Reload Config** in the Hammerspoon menu.

## Book mode (optional)

Search for a book, click it, and the panel becomes that book's note. The 书 button appears once the config has a `books` section:

```json
{
  "books": {
    "folder": "Reading/Books",
    "sources": [
      { "path": "Reading/data/douban-read.json", "kind": "douban", "label": "Read" },
      { "path": "Reading/data/weread.json", "kind": "weread", "label": "WeRead" }
    ],
    "template": "Templates/Book"
  }
}
```

| Key | Meaning | If left out |
|---|---|---|
| `folder` | Folder for book notes, relative to the vault (required) | — |
| `sources` | Book lists. `kind` is `douban` (fields `douban_id title author cover_url wish_date`) or `weread` (fields `bookId title author cover lastReadUpdate`). Earlier lists win when a book is in several | Only your existing book notes and Douban search |
| `template` | Template for new book notes | A simple built-in one |
| `section` | Heading for your thoughts | `边读边想` |
| `cover_folder` | Subfolder for covers | `封面` |
| `douban_search` | Also search Douban, a Chinese book site | `true` |
| `plan` | A reading plan from your own script, shown above the shelf | Not shown |

- With `douban_search` on, your search text is sent to Douban. Set it to `false` to search only your own lists and notes.
- Opening a book adds today's date under your thoughts section. No file is created until you type.
- Templates can use `{{title}}`, `{{author}}`, `{{cover}}`, `{{douban_id}}`, `{{douban_url}}`, `{{section}}` and `{{date}}`. Don't put quotes around them in the frontmatter, because they are added when needed.
- The script format for `plan` is described in the [Chinese README](README.zh-CN.md#阅读计划可选).

## Development

- `hammerspoon/`: the window and shortcuts (Lua)
- `popup/src/`: the editor (CodeMirror 6) and the canvas
- `capture.py`, `settings.py`, `vault.py`: reading and writing notes, using only the Python standard library
- `canvas_store.py`: canvas files and topics
- `books.py`: book mode
- `maps.py`: new mind maps, canvases and drawings

After changing `popup/src/`, run `npm install && npm run build`. The built `popup/editor.bundle.js` is in the repository, so you don't need Node just to use the panel.

```sh
.venv/bin/python -m pip install pytest
.venv/bin/python -m pytest
npm run test:js
npm run test:lua                                  # needs luajit
node tests/canvas_interactions.cjs                # these three need Playwright and Chromium
node tests/canvas_workspace.cjs
node tests/canvas_workspace.cjs --recovery
```

The tests use temporary vaults and never touch your notes.

## License

[MIT](LICENSE)
