# Installation guide (for AI agents)

**English** | [简体中文](INSTALL.zh-CN.md)

You are helping a user install daily-note-capture on macOS: a shortcut opens a floating panel that edits today's Obsidian daily note. Follow the steps in order, and **check each one with the command given before moving on**.

Two rules:

- **Don't guess where the daily notes are.** If detection fails or finds more than one vault, ask the user where the vault and the daily-note folder are. If it succeeds, show the result and ask them to confirm it.
- **Tell the user before any step that opens a system window or changes their existing configuration.**

The interface is in Chinese. Tell the user this before you start.

## 0. Requirements

- macOS with Obsidian, and a vault that holds the daily notes.
- `python3`, version 3.9 or later:

  ```sh
  python3 --version
  ```

  On a Mac without the developer tools, this command itself opens a system window asking to install them. **Tell the user before you run it**, ask them to click Install, and continue when it finishes.

## 1. Install Hammerspoon

Hammerspoon is a free, open-source automation tool for macOS. It provides the panel window and the shortcut.

```sh
ls /Applications/Hammerspoon.app || brew install --cask hammerspoon
```

Without Homebrew, ask the user to download it from <https://www.hammerspoon.org> and drag it into Applications.

Then open it once with `open -a Hammerspoon`. Its preferences window appears the first time, so **tell the user first**:

- Ask them to tick **Launch Hammerspoon at login**, so the shortcut works after a restart.
- This tool does **not** need the Accessibility permission. If Hammerspoon asks for it, they can skip it.

## 2. Get the code

Any location works. `~/dev` is common:

```sh
git clone https://github.com/karin478/daily-note-capture.git ~/dev/daily-note-capture
cd ~/dev/daily-note-capture
python3 -m venv .venv
```

No Python packages or Node are needed. The editor is already built and included.

## 3. Find the vault and the daily-note folder

```sh
.venv/bin/python capture.py --doctor
```

**Case 1: it works.** It prints the vault, daily-note folder, template, date format, and the paths of today's note and this year's note.

- Show these lines to the user and ask "Is this where you keep your daily notes?"
- Use `ls` to check that the folder already holds their daily notes and that the file names match the format.
- Show them where yearly notes will go too. If they already have a folder for those, add `"year_folder"` to the config (see below).
- Once they confirm, go to step 4.

**Case 2: it fails**, for example because no vault was found or Obsidian has several.

- Ask which vault the daily notes are in, and which folder.
- If the error lists several vaults, offer them as choices.

**Case 3: it works, but the path is wrong**, for example because the notes are created by another plugin or by hand.

- Ask for the folder, what the file names look like, and whether there is a template.

For cases 2 and 3, write the answers to the config file. Include only the keys you need:

```sh
mkdir -p ~/.config/daily-note-capture
cat > ~/.config/daily-note-capture/config.json <<'EOF'
{
  "vault": "/full/path/to/vault",
  "folder": "daily-note folder, relative to the vault",
  "template": "template, relative to the vault (optional)",
  "format": "YYYY-MM-DD"
}
EOF
```

- Run `--doctor` again until the paths match what the user told you.
- `format` supports only `YYYY YY MM M DD D`, `/` and `[text]`. If the file names contain weekdays or month names, `--doctor` reports an error. Tell the user that such formats are not supported yet.

## 4. Check for shortcut conflicts

The default shortcut is **⌃Space**. macOS also uses ⌃Space to switch input sources, so people with more than one keyboard language often have a conflict.

Check whether the system shortcut is on:

```sh
/usr/libexec/PlistBuddy -c "Print :AppleSymbolicHotKeys:60:enabled" ~/Library/Preferences/com.apple.symbolichotkeys.plist
```

- `false`: no conflict.
- `true`, or a `Does Not Exist` error (the system default applies, which is on): there is a conflict. Tell the user and let them choose:
  - **Keep ⌃Space for the panel.** They go to System Settings → Keyboard → Keyboard Shortcuts… → Input Sources and turn off "Select the previous input source", or give it another key.
  - **Use another key for the panel.** Add `"hotkey": "cmd+shift+space"` to `config.json`, with the key they want.

## 5. Connect it to Hammerspoon

**Append** these two lines to `~/.hammerspoon/init.lua`, using the absolute path from step 2. If the file already has content, **don't overwrite it**, and tell the user before you change it.

```lua
package.path = "/Users/<username>/dev/daily-note-capture/hammerspoon/?.lua;" .. package.path
require("note_popup").start()
```

Restart Hammerspoon to load it:

```sh
killall Hammerspoon; sleep 1; open -a Hammerspoon
```

## 6. Verify

1. Ask the user to press the shortcut. The panel should open with today's note, or with the template if there is no note yet.
2. Ask them to type a word, wait a second and press Esc.
3. Use `cat` on the path of today's note from step 3 and confirm the word is in the file.
4. Ask them to delete the word in the panel.

## 7. Book mode (optional)

Ask whether they want book mode, which finds a book and opens its note in the panel. If so, ask:

- Which vault folder holds the book notes?
- Do they have book lists (JSON exports from Douban or WeRead), and where? **Don't guess the path**, and don't fetch lists for them.
- Do they want to use their own template for new book notes?

Add a `books` section to `config.json` as described under "Book mode" in the [README](README.md#book-mode-optional). Run `--doctor` and confirm there are three new lines: 书籍文件夹 (book folder), 书目来源 (book lists) and 豆瓣搜索 (Douban search). Then choose Reload Config.

## Troubleshooting

| Problem | What to do |
|---|---|
| "读取日报失败" (could not read the daily note) appears | Run `--doctor` and follow its error message |
| The shortcut does nothing | Check that Hammerspoon is running (its icon is in the menu bar). Click the icon → **Console** and look for red errors. A wrong path in `init.lua` is the usual cause. Then check step 4 again |
| The panel opens but is blank | Run `ls popup/editor.bundle.js` to confirm the file exists |
| They want another shortcut or folder | Edit `~/.config/daily-note-capture/config.json`, then choose **Reload Config** in the Hammerspoon menu |

## Uninstall

1. Remove the two lines from `~/.hammerspoon/init.lua`.
2. Delete the code folder and `~/.config/daily-note-capture/`.
3. The notes themselves are not affected.
