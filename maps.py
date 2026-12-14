"""New mind maps (Markmind), canvases and Excalidraw drawings for a note, named and placed the way Obsidian makes them.

Each is named after the note (e.g. "2026-11-07 Canvas"), or after a name you type; a name already taken gets the
next number (" 2", " 3", ...), so a day can have as many as you like and no file is ever overwritten.
"""
import json
import re
from dataclasses import dataclass
from datetime import date
from pathlib import Path

EXCALIDRAW = """---

excalidraw-plugin: parsed
tags: [excalidraw]

---
==⚠  Switch to EXCALIDRAW VIEW in the MORE OPTIONS menu of this document. ⚠==


# Excalidraw Data

## Text Elements
%%
## Drawing
```json
{"type":"excalidraw","version":2,"source":"https://github.com/zsviczian/obsidian-excalidraw-plugin","elements":[],\
"appState":{"gridSize":null,"viewBackgroundColor":"#ffffff"},"files":{}}
```
%%
"""


@dataclass(frozen=True)
class Kind:
    folder_key: str  # the config key for its folder
    default: str  # its default name, after the note's name
    ext: str
    plugin: str | None  # the community plugin it needs; None: part of Obsidian

    def content(self, title):
        if self.ext == ".canvas":
            return json.dumps({"nodes": [], "edges": []}, indent="\t")
        if self.ext == ".excalidraw.md":
            return EXCALIDRAW
        return f"---\nmindmap-plugin: rich\n---\n\n# {title}\n"


KINDS = {
    "mindmap": Kind("mindmap_folder", "{} - Mindmap", ".md", "obsidian-markmind"),
    "canvas": Kind("canvas_folder", "{} Canvas", ".canvas", None),
    "excalidraw": Kind("excalidraw_folder", "{} Excalidraw", ".excalidraw.md", "obsidian-excalidraw-plugin"),
}
UNLINKABLE = re.compile(r'[\\/:*?"<>|#^\[\]]')  # not allowed in file names, or breaks [[links]]


def _read_json(path):
    try:
        return json.loads(Path(path).read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None


def available_kinds(vault):
    """The kinds whose plugin is turned on in the vault; without it the file would open as plain text."""
    enabled = _read_json(Path(vault) / ".obsidian/community-plugins.json") or []
    return [name for name, kind in KINDS.items() if kind.plugin is None or kind.plugin in enabled]


def _kind(kind):
    if kind not in KINDS:
        raise ValueError(f"不认识的类型：{kind}")
    return KINDS[kind]


def _folder(settings, kind):
    folder = settings.config.get(kind.folder_key)
    if folder is None and kind.ext == ".excalidraw.md":  # where the Excalidraw plugin puts new drawings
        folder = (_read_json(settings.vault / ".obsidian/plugins/obsidian-excalidraw-plugin/data.json") or {}).get("folder")
    folder = (folder or "").strip("/")
    return settings.vault / folder if folder else settings.vault


def _note_name(settings, key):
    """A day's note (YYYY-MM-DD) or a year's (YYYY), by the name of its file."""
    if re.fullmatch(r"\d{4}", key):
        return settings.year_path(int(key)).stem
    return settings.note_path(date.fromisoformat(key)).stem


def _clean(name, kind):
    name = (name or "").strip()
    for ext in (kind.ext, ".excalidraw") if kind.ext == ".excalidraw.md" else (kind.ext,):
        if name.lower().endswith(ext):
            name = name[: -len(ext)]
    return " ".join(UNLINKABLE.sub(" ", name).split()).lstrip(". ")


def _free(folder, stem, ext):
    """`stem`, or `stem 2`, `stem 3`, ... whichever has no file yet."""
    name, n = stem, 1
    while (folder / (name + ext)).exists():
        n += 1
        name = f"{stem} {n}"
    return name


def default_name(settings, kind, key):
    k = _kind(kind)
    return _free(_folder(settings, k), k.default.format(_note_name(settings, key)), k.ext)


def new_map(settings, kind, key, name=None):
    """Create an empty one for the note `key`, named `name` or the default; returns its path in the vault."""
    k = _kind(kind)
    folder, note = _folder(settings, k), _note_name(settings, key)
    typed = _clean(name, k)
    stem = _free(folder, typed or k.default.format(note), k.ext)
    target = folder / (stem + k.ext)
    folder.mkdir(parents=True, exist_ok=True)
    with open(target, "x", encoding="utf-8") as f:  # never overwrite, even if one appeared just now
        f.write(k.content(typed or note))
    return target.relative_to(settings.vault).as_posix()
