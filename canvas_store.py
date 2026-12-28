"""Native JSON Canvas and shared Markdown cards for the floating editor.

The request never supplies a vault root. Read/write paths are relative to the configured
vault. A save carries the exact document originally read, so independently edited fields
can merge without serializing a second, Panel-only copy of the board.
"""
from __future__ import annotations

import base64
import fcntl
import hashlib
import json
import math
import os
import re
import stat
import subprocess
import sys
import unicodedata
from urllib.parse import unquote
import tempfile
from datetime import date
from itertools import count
from pathlib import Path

from maps import UNLINKABLE

_MISSING = object()
_NODE_FIELDS = set("id type x y width height color text url file subpath label background backgroundStyle".split())
_EDGE_FIELDS = set("id fromNode fromSide fromEnd toNode toSide toEnd color label".split())
_MEDIA = {".jpg": "jpeg", ".jpeg": "jpeg", ".png": "png", ".gif": "gif", ".webp": "webp", ".avif": "avif"}
_BLOCKED = {"_trash", "private", "私密"}
_PRIVATE = re.compile(r'''(?im)^\s*['"]?private['"]?\s*:\s*['"]?true['"]?\s*(?:#.*)?$''')


class Conflict(Exception):
    """Keep the disk version intact and return it to the editor for resolution."""


def _allowed(rel):
    parts = rel.parts
    return (not rel.is_absolute() and all(not p.startswith(".") and p.casefold() not in _BLOCKED for p in parts))


def _path(vault, name, extensions=None):
    if not isinstance(name, str) or not name or "\\" in name or "\x00" in name:
        raise ValueError("无效的库内路径")
    rel = Path(name)
    if not rel.parts or not _allowed(rel) or (extensions and rel.suffix.lower() not in extensions):
        raise ValueError("该路径不在可用范围内")
    path = vault
    for part in rel.parts:
        path = path / part
        if path.is_symlink():
            raise ValueError("不支持符号链接")
    return path


def _canvas_paths(vault):
    paths = []
    for root, dirs, files in os.walk(vault):
        rel = Path(root).relative_to(vault)
        dirs[:] = [name for name in dirs if _allowed(rel / name)]
        for name in files:
            if name.lower().endswith(".canvas") and not name.startswith("."):
                p = Path(root) / name
                if not p.is_symlink() and p.is_file():
                    paths.append((rel / name).as_posix())
    return paths


def _list(vault, folder):
    paths = _canvas_paths(vault)
    _, _, stored = _board_states(_path(vault, folder))
    states = _resolve_moves(vault, stored, paths)
    return {"states": {p: True for p in paths if states.get(p)},
            "paths": sorted(paths, key=lambda k: (not k.startswith(folder + "/"), k.casefold())),
            "folder": folder, "vault": vault.name}


def _validate(doc):
    if not isinstance(doc, dict) or doc.get("private") is True:
        raise ValueError("无法打开此画布")
    nodes, seen = set(), set()
    for key in ("nodes", "edges"):
        items = doc.get(key, [])
        if not isinstance(items, list):
            raise ValueError("画布的节点和连线必须为数组")
        for item in items:
            ident = item.get("id") if isinstance(item, dict) else None
            if not isinstance(ident, str) or not ident or ident in seen:
                raise ValueError("节点或连线的标识缺失或重复")
            seen.add(ident)
            if key == "nodes":
                nodes.add(ident)
                if not isinstance(item.get("type"), str) or not all(
                        type(item.get(k)) in (int, float) and math.isfinite(item[k])
                        for k in ("x", "y", "width", "height")) or min(item["width"], item["height"]) <= 0:
                    raise ValueError("画布节点类型、位置或尺寸无效")
            elif any(item.get(k) not in nodes for k in ("fromNode", "toNode")):
                raise ValueError("画布连线缺少对应节点")
    return doc


def _merge(base, ours, theirs):
    if ours == base or ours == theirs:
        return theirs
    if theirs == base:
        return ours
    if not all(isinstance(x, dict) for x in (base, ours, theirs)):
        raise Conflict
    out = {}
    for key in dict.fromkeys([*theirs, *ours]):
        value = _merge(base.get(key, _MISSING), ours.get(key, _MISSING), theirs.get(key, _MISSING))
        if value is not _MISSING:
            out[key] = value
    return out


def _merge_items(base, ours, theirs, known):
    """Merge by ID, respecting array order (the canvas z-order), including insertions."""
    old, local, disk = ({item["id"]: item for item in items} for items in (base, ours, theirs))
    values = {}
    for key in dict.fromkeys([*disk, *local]):
        proposed = local.get(key, _MISSING)
        if key in old and key in local:
            # An editor may omit plugin-specific fields it does not understand.
            proposed = {**{k: v for k, v in old[key].items() if k not in known}, **proposed}
        merged = _merge(old.get(key, _MISSING), proposed, disk.get(key, _MISSING))
        if merged is not _MISSING:
            values[key] = merged

    common = old.keys() & local.keys() & disk.keys()
    original, left, right = ([i for i in source if i in common] for source in (old, local, disk))
    if left != original and right != original and left != right:
        raise Conflict
    primary, secondary = (local, disk) if left != original else (disk, local)
    # Insert each secondary-only run before its next surviving neighbour.
    before, run = {}, []
    for i in secondary:
        if i in primary and i in values:
            before[i], run = run, []
        elif i in values:
            run.append(values[i])
    ordered = []
    for i in primary:
        if i in values:
            ordered.extend(before.get(i, ()))
            ordered.append(values[i])
    return ordered + run


def _merge_canvas(base, ours, disk):
    _validate(base)
    _validate(ours)

    def extra(doc):
        return {k: v for k, v in doc.items() if k not in ("nodes", "edges")}

    result = _merge(extra(base), {**extra(base), **extra(ours)}, extra(disk))
    for name, fields in (("nodes", _NODE_FIELDS), ("edges", _EDGE_FIELDS)):
        if name in ours or name in disk:
            result[name] = _merge_items(base.get(name, []), ours.get(name, []), disk.get(name, []), fields)
    try:
        return _validate(result)
    except ValueError as exc:
        # e.g. one editor removed a card while the other connected a new edge to it.
        raise Conflict from exc


def _version(raw):
    return hashlib.blake2b(raw, digest_size=16).hexdigest()


def _encode(value, markdown):
    if markdown:
        if not isinstance(value, str):
            raise ValueError("卡片正文必须为文本")
        return value.encode("utf-8")
    return json.dumps(_validate(value), ensure_ascii=False, indent="\t", allow_nan=False).encode("utf-8")


def _reject_constant(value):
    raise ValueError("画布包含无效数值")


def _decode(raw, markdown):
    text = raw.decode("utf-8-sig")
    if markdown:
        header = re.match(r"\A---[ \t]*\r?\n(.*?)^---[ \t]*\r?$", text, re.M | re.S)
        if header and _PRIVATE.search(header[1]):
            raise ValueError("该笔记标记为私密")
        return text
    return _validate(json.loads(text, parse_constant=_reject_constant) if text.strip() else {})


def _publish(path, raw):
    """Install a finished file exclusively, never an incomplete destination."""
    with tempfile.NamedTemporaryFile(dir=path.parent, prefix=".panel-", delete=False) as fh:
        staged = Path(fh.name)
        try:
            fh.write(raw)
            fh.flush()
            os.fsync(fh.fileno())
            if sys.platform == "darwin":
                # RENAME_EXCL installs a complete file without requiring hard
                # links on a synced volume. EEXIST remains FileExistsError.
                import ctypes
                rename = ctypes.CDLL(None, use_errno=True).renamex_np
                rename.argtypes = [ctypes.c_char_p, ctypes.c_char_p, ctypes.c_uint]
                rename.restype = ctypes.c_int
                if rename(os.fsencode(staged), os.fsencode(path), 0x00000004):
                    code = ctypes.get_errno()
                    raise OSError(code, os.strerror(code), str(path))
            else:
                os.link(staged, path)
        finally:
            staged.unlink(missing_ok=True)


def _registered(vault):
    from settings import OBSIDIAN
    if not OBSIDIAN.exists():
        return False
    registry = json.loads(OBSIDIAN.read_text(encoding="utf-8"))
    return any(Path(v.get("path", "")).resolve() == vault.resolve() for v in registry.get("vaults", {}).values())


def _native_rename(vault, source, dest, data):
    """Let Obsidian maintain backlinks in its registered vaults. Never silently
    fall back to a disk move if the CLI was invoked, even on timeout."""
    cli = next((p for p in ("/usr/local/bin/obsidian", "/Applications/Obsidian.app/Contents/MacOS/obsidian-cli",
                            "/opt/homebrew/bin/obsidian") if os.access(p, os.X_OK)), None)
    if not cli:
        raise ValueError("请在 Obsidian 中启用命令行或用 Obsidian 改名")
    def call(*args):
        try:
            result = subprocess.run([cli, "vault="+vault.name, *args], cwd=vault, text=True, timeout=10,
                                    capture_output=True, check=False)
        except subprocess.TimeoutExpired as exc:
            raise ValueError("Obsidian 响应超时，请检查改名与链接更新提示，再刷新画布") from exc
        out = result.stdout.strip()
        if result.returncode or any(line.startswith("Error:") for line in out.splitlines()):
            raise ValueError("Obsidian 未确认改名，请检查文件名和命令行设置")
        return out
    reported = call("vault", "info=path")
    if not reported or Path(reported.splitlines()[-1]).resolve() != vault.resolve():
        raise ValueError("Obsidian 所在库与 Panel 不一致，未改名")
    if source.is_symlink() or source.read_bytes() != data or dest.exists() or dest.is_symlink():
        raise Conflict
    try:
        call("rename", "path="+source.relative_to(vault).as_posix(), "name="+dest.name)
    except ValueError as exc:
        # A native rename can finish before the CLI times out. Confirm the
        # exact bytes before accepting a move without a successful reply.
        if isinstance(exc.__cause__, subprocess.TimeoutExpired):
            import time
            for _ in range(8):
                if not source.exists() and dest.is_file():
                    break
                time.sleep(0.05)
        if source.exists() or dest.is_symlink() or not dest.is_file() or dest.read_bytes() != data:
            raise
    if source.exists() or not dest.is_file() or dest.is_symlink():
        raise ValueError("请在 Obsidian 中确认文件名和链接更新，再刷新画布")


def _same_name(a, b):
    return isinstance(a, str) and unicodedata.normalize("NFC", a) == unicodedata.normalize("NFC", b)


def _same_reference(vault, name, old):
    if _same_name(name, old):
        return True
    if isinstance(name, str) and _same_name(name.casefold(), old.casefold()):
        try:
            return _path(vault, name).samefile(vault/old)
        except (OSError, ValueError):
            pass
    return False


def _guard_links(text, source):
    name = unicodedata.normalize("NFC", source.stem).casefold()
    for target in re.findall(r"\[\[([^\]\n|#]+)|\]\(([^)\n#]+)", text):
        value = unquote((target[0] or target[1]).strip().strip("<>"))
        leaf = unicodedata.normalize("NFC", value.split("/")[-1]).casefold()
        if leaf == name or leaf == name+source.suffix.lower():
            raise ValueError("已有笔记链接此文件，请在 Obsidian 中改名以维护双链")


def _check_offline_notes(vault, source):
    # For a non-registered folder, there is no native backlink updater.
    for root, dirs, files in os.walk(vault):
        rel = Path(root).relative_to(vault)
        dirs[:] = [name for name in dirs if _allowed(rel/name)]
        for name in files:
            path = Path(root)/name
            if not name.lower().endswith(".md") or name.startswith(".") or path.is_symlink():
                continue
            _guard_links(_decode(path.read_bytes(), True), source)



def _create(vault, folder, name, value, markdown, topic=False, done=False, create_id=None):
    if create_id is not None and (not topic or not isinstance(create_id, str)
                                  or not re.fullmatch(r"[0-9a-f]{16,32}", create_id)):
        raise ValueError("无效的创建标识")
    if not isinstance(name, str) or (markdown and not isinstance(value, str)):
        raise ValueError("文件名和主题正文必须是文本")
    ext = ".md" if markdown else ".canvas"
    if name.lower().endswith(ext):
        name = name[:-len(ext)]
    stem = " ".join(UNLINKABLE.sub(" ", name).split()).lstrip(". ") or ("新卡片" if markdown else "新画布")
    if markdown:
        today = date.today().isoformat()
        status = ("status: 已完成\n" if done else "status: 未完成\n") if topic else ""
        if create_id:
            status += f'panel_id: "{create_id}"\n'
        value = (f"---\ntype: reference\ntopic: Canvas\ncreated: {today}\nupdated: {today}\n"
                 f"{status}tags: [canvas]\n---\n\n{value}")
    raw = _encode(value, markdown)
    folder.mkdir(parents=True, exist_ok=True)
    for n in count(1):
        path = folder / (stem + (f" {n}" if n > 1 else "") + ext)
        try:
            if not markdown and not path.exists():
                _, original, states = _board_states(folder)
                rel = path.relative_to(vault).as_posix()
                if rel in states:
                    states = _resolve_moves(vault, states)
                    states.pop(rel, None)
                    _save_states(folder, original, states)
            _publish(path, raw)
            return {"path": path.relative_to(vault).as_posix(), "version": _version(raw),
                    "body" if markdown else "doc": value}
        except FileExistsError:
            # A lost reply must not allocate a second copy. The caller reuses
            # the original name and body until it receives the first reply.
            if create_id and not path.is_symlink() and path.is_file():
                with path.open("rb") as existing:
                    if (f'\npanel_id: "{create_id}"\n'.encode() in existing.read(256)):
                        if path.read_bytes() != raw:
                            raise ValueError("新主题已经创建且有更新，未覆盖原文，请检查文件")
                        return {"path": path.relative_to(vault).as_posix(), "version": _version(raw),
                                "body": value}
            continue


def _replace(path, expected, data):
    """Stage in the same directory, then recheck the source immediately before replace."""
    with tempfile.NamedTemporaryFile(dir=path.parent, prefix=".panel-", delete=False) as temp:
        staged = Path(temp.name)
        try:
            os.fchmod(temp.fileno(), stat.S_IMODE(path.stat().st_mode))
            temp.write(data)
            temp.flush()
            os.fsync(temp.fileno())
            # Serialize two Panel writers. Other apps do not have to take this
            # lock, so still recheck the bytes at the live path before commit.
            with path.open("rb") as source:
                fcntl.flock(source, fcntl.LOCK_EX | fcntl.LOCK_NB)
                if path.is_symlink() or path.read_bytes() != expected:
                    return False
                os.replace(staged, path)
            return True
        finally:
            staged.unlink(missing_ok=True)


def _linked_document(settings, req):
    """A deliberate edit of a whole Markdown file node, never a background scan."""
    vault = settings.vault
    path = _path(vault, req["path"], {".md"})
    protected = [settings.diary, settings.weeks, settings.months, settings.years]
    if (any(d and d != vault and path.is_relative_to(d) for d in protected)
            or path.stem.upper() in {"AGENTS", "AGENT_RULES", "CLAUDE", "PROTOCOL"}
            or path.stem.upper().endswith("_PROTOCOL")
            or re.fullmatch(r"\d{4}(?:-W\d{2}|-\d{2}(?:-\d{2})?)?", path.stem)):
        raise ValueError("周期笔记请用左侧笔记编辑器，协议文件请打开原文件")
    board = _path(vault, req.get("canvas"), {".canvas"})
    doc = _decode(board.read_bytes(), False)
    if not any(item.get("type") == "file" and item.get("file") == req["path"]
               and not item.get("subpath") for item in doc.get("nodes", [])):
        raise ValueError("原画布中没有这份完整笔记的引用，未写入")
    if req["op"] == "linkedSave":
        base, body = req.get("base"), req.get("body")
        if not isinstance(base, str) or not isinstance(body, str):
            raise ValueError("保存需要完整的原文和正文")
        header = re.match(r"\A---[ \t]*\r?\n(?:[^\n]*\n)*?---[ \t]*(?:\r?\n|$)", base)
        if header and not body.startswith(header[0]):
            raise ValueError("不在卡片中改写原笔记属性")
    return _document(vault, path.parent, req)


def _document(vault, cards, req):
    markdown = req["op"] in ("noteRead", "noteSave", "linkedRead", "linkedSave")
    writing = req["op"] in ("save", "noteSave", "linkedSave")
    key = "body" if markdown else "doc"
    path = _path(vault, req["path"], {".md" if markdown else ".canvas"})
    if markdown and writing and path.parent != cards:
        raise ValueError("仅可在画布中编辑 Panel Cards 目录内的共享卡片")
    watching = req["op"] == "read" and req.get("watch") is True and req.get("version")
    for _ in range(3):
        try:
            if path.is_symlink() or not path.is_file():
                raise FileNotFoundError
            raw = path.read_bytes()
        except FileNotFoundError:
            if watching:
                return {"path": req["path"], "missing": True}
            raise ValueError("文件不存在或已移动，请刷新列表") from None
        result = {"path": req["path"], "version": _version(raw)}
        if not writing and req.get("version") == result["version"]:
            return {**result, "unchanged": True}
        # Obsidian sometimes starts a board as an empty file. Do not interpret
        # a *change* to zero bytes during a save as deleting every node.
        if not markdown and not raw.strip() and (req.get("version") or req.get("base")):
            raise ValueError("画布暂时为空，可能正在写入，请稍后重试")
        current = _decode(raw, markdown)
        if not writing:
            return {**result, key: current}
        try:
            if markdown:
                if not isinstance(req["base"], str) or not isinstance(req[key], str):
                    raise ValueError("保存需要完整的卡片正文")
                updated = _merge(req["base"], req[key], current)
            else:
                updated = _merge_canvas(req["base"], req[key], current)
        except Conflict:
            return {**result, key: current, "conflict": True}
        if updated != current:
            data = _encode(updated, markdown)
            if markdown and raw.startswith(b"\xef\xbb\xbf"):
                data = b"\xef\xbb\xbf" + data
            previous = None if markdown else _identity(path)
            if not _replace(path, raw, data):
                continue
            result["version"] = _version(data)
            if previous and not _track_written_boards(vault, cards.parent, {path: previous}):
                result["warning"] = "画布已保存，请检查画布完成状态文件"
        if current != req["base"] and current != req[key]:
            result["merged"] = True
        return {**result, key: updated}
    raise ValueError("文件正在连续修改，未覆盖磁盘内容，请稍后重试")


# Completion belongs to a canvas file, not to each place where it is embedded.
# Store a small separate index, because Obsidian may rewrite the entire Canvas
# document and discard unknown fields. Merely opening Panel creates no files.
def _board_states(parent):
    path = parent / ".panel-status.json"
    if path.is_symlink():
        raise ValueError("无法读取画布状态索引")
    raw = path.read_bytes() if path.exists() else None
    states = json.loads(raw) if raw is not None else {}
    if not isinstance(states, dict) or any(
        value is not True and not (isinstance(value, str) and re.fullmatch(r"\d+:\d+:\d+", value))
        for value in states.values()
    ):
        raise ValueError("画布状态文件异常，已保留原文件")
    return path, raw, states


def _identity(path):
    stat_info = path.stat(follow_symlinks=False)
    return f"{stat_info.st_dev}:{stat_info.st_ino}:{getattr(stat_info, 'st_birthtime_ns', 0)}"


def _resolve_moves(vault, states, paths=None):
    """A Finder or Obsidian move on the same volume preserves the file ID.
    Never infer identity from equal names or contents, or write during list."""
    candidates = {}
    known = set(paths) if paths is not None else None
    for name, key in states.items():
        if key is True:
            continue  # Original status files only stored a boolean.
        try:
            if known is not None and name not in known:
                candidates[name] = key
            elif _identity(_path(vault, name, {".canvas"})) != key:
                # The original pathname might already have been reused.
                # Only move the flag if the previous file is found elsewhere:
                # an atomic save also changes identity at an unchanged name.
                candidates[name] = key
        except FileNotFoundError:
            candidates[name] = key
        except (ValueError, OSError):
            continue
    if not candidates:
        return states
    index = {}
    for name in paths if paths is not None else _canvas_paths(vault):
        try:
            key = _identity(_path(vault, name, {".canvas"}))
        except (OSError, ValueError):
            continue
        index[key] = name if key not in index else None
    moves = {name: index[key] for name, key in candidates.items() if index.get(key)}
    result = {name: key for name, key in states.items() if name not in moves}
    for old, new in moves.items():
        result[new] = states[old]
    return result


def _save_states(parent, original, states):
    path, raw, _ = _board_states(parent)
    if raw != original:
        raise Conflict
    data = json.dumps(states, ensure_ascii=False, indent=2).encode("utf-8")
    if raw is not None:
        if not _replace(path, raw, data):
            raise Conflict
        return
    parent.mkdir(parents=True, exist_ok=True)
    try:
        _publish(path, data)
    except FileExistsError as exc:
        raise Conflict from exc


def _track_written_boards(vault, parent, previous):
    """Keep completion attached across an atomic save followed by a file move.
    Only touch existing completion records. A failed index write must not turn
    an already committed board save into a retry of the document write.
    """
    if not previous:
        return True
    try:
        _, raw, stored = _board_states(parent)
        if not stored:
            return True
        original = stored
        if any(stored.get(p.relative_to(vault).as_posix()) not in (None, True, key)
               for p, key in previous.items()):
            stored = _resolve_moves(vault, stored)
        updated = dict(stored)
        for dest, prior in previous.items():
            name = dest.relative_to(vault).as_posix()
            if name not in stored:
                # A previous move might have been observed only during list(),
                # which deliberately never writes the resolved names to disk.
                sources = [p for p, ident in stored.items() if ident == prior]
                if len(sources) != 1:
                    continue
                source = _path(vault, sources[0], {".canvas"})
                # Finder may have reused the old path with an unrelated file
                # already. Only a hard link to the SAME file makes it ambiguous.
                if source.exists() and _identity(source) == prior:
                    continue
                updated.pop(sources[0], None)
            if not _path(vault, name, {".canvas"}).is_file():
                return False
            updated[name] = _identity(dest)
        if updated != original:
            _save_states(parent, raw, updated)
        return True
    except (Conflict, OSError, ValueError):
        return False


def _board_status(vault, parent, req):
    name, done, expected = req["path"], req["done"], req["expected"]
    if not isinstance(done, bool) or not isinstance(expected, bool):
        raise ValueError("画布状态无效")
    path = _path(vault, name, {".canvas"})
    if not path.is_file() or name != path.relative_to(vault).as_posix():
        raise ValueError("找不到对应画布")
    _decode(path.read_bytes(), False)
    _, raw, states = _board_states(parent)
    states = _resolve_moves(vault, states)
    if (name in states) != expected:
        raise Conflict
    if done:
        states[name] = _identity(path)
    else:
        states.pop(name, None)
    _save_states(parent, raw, states)
    return {"path": name, "done": done}


def _previews(vault, req):
    """Only resolve the immediate children. Never return child text or links."""
    root = _path(vault, req["canvas"], {".canvas"})
    children_by_path = {}
    for node in _decode(root.read_bytes(), False).get("nodes", []):
        name = node.get("file")
        if (node["type"] != "file" or not isinstance(name, str) or not name.lower().endswith(".canvas")
                or name in children_by_path or name == req["canvas"]):
            continue
        try:
            info = _path(vault, name, {".canvas"}).stat(follow_symlinks=False)
            if stat.S_ISREG(info.st_mode):
                children_by_path[name] = (info.st_ino, info.st_size, info.st_mtime_ns, info.st_ctime_ns)
        except (OSError, ValueError):
            continue
    # On idle checks read only the parent and the direct children's metadata.
    version = _version(json.dumps(children_by_path, sort_keys=True).encode("utf-8"))
    if version == req.get("version"):
        return {"version": version, "unchanged": True}
    items = {}
    for name in children_by_path:
        try:
            doc = _decode(_path(vault, name, {".canvas"}).read_bytes(), False)
        except (OSError, ValueError, TypeError, AttributeError, RecursionError, OverflowError):
            continue
        cards = [n for n in doc.get("nodes", []) if n["type"] != "group"]
        children = sum(n["type"] == "file" and str(n.get("file", "")).lower().endswith(".canvas") for n in cards)
        sample = cards[:60]
        ids = {n["id"]: i for i, n in enumerate(sample)}
        segments = [[ids[e["fromNode"]], ids[e["toNode"]]] for e in doc.get("edges", [])
                    if e["fromNode"] in ids and e["toNode"] in ids]
        items[name] = {
            "topics": len(cards)-children, "children": children, "edges": segments[:100],
            "nodes": [{k: n[k] for k in ("x", "y", "width", "height", "color") if k in n} for n in sample],
        }
    return {"items": items, "version": version}


def _rename(vault, parent, cards, req):
    """Rename only Panel-managed files; rewrite exact native file-node references.

    Reserve the destination without clobbering a collision. Prepare every edit
    first, apply with the regular compare-and-replace, and on error roll back
    writes that are still ours. Any concurrent edit wins over our rollback.
    """
    old = req["path"]
    source = _path(vault, old, {".md", ".canvas"})
    md = source.suffix.lower() == ".md"
    if source.parent != (cards if md else parent) or not source.is_file() or old != source.relative_to(vault).as_posix():
        raise ValueError("只可重命名画布目录内的画布和 Panel Cards 中的主题")
    data = source.read_bytes()
    _decode(data, md)
    if req["version"] != _version(data):
        raise ValueError("原文件已变化，请刷新再改名")
    stem = req["name"].strip()
    if stem.lower().endswith(source.suffix.lower()):
        stem = stem[:-len(source.suffix)].strip()
    if (not stem or stem.startswith(".") or stem.endswith(".") or UNLINKABLE.search(stem)
            or re.search(r"[\x00-\x1f]", stem) or len(stem.encode("utf-8")) > 230):
        raise ValueError("名称不能为空或包含特殊字符")
    dest = source.with_name(stem + source.suffix)
    new = dest.relative_to(vault).as_posix()
    if source == dest:
        return {"path": old, "version": _version(data)}
    if dest.exists() or dest.is_symlink():
        raise ValueError("同名文件已存在，请换一个名称")
    native = _registered(vault)
    if not native:
        _check_offline_notes(vault, source)
    _, state_bytes, stored = _board_states(parent)
    paths = _canvas_paths(vault)
    states = _resolve_moves(vault, stored, paths)
    changes = []
    tracked = {}
    found = False
    for path in paths:
        target = _path(vault, path, {".canvas"})
        raw = target.read_bytes()
        if not raw.strip() and target != source and not native:
            raise ValueError("库中有正在写入的空画布，请稍后重试")
        try:
            doc = _decode(raw, False)
        except (ValueError, TypeError, AttributeError, RecursionError, OverflowError):
            # A malformed canvas may be mid-write. Never rewrite an invalid document.
            if not native or old.encode("utf-8") in raw:
                raise ValueError("关联画布暂时不可用，未改名")
            continue
        touched = False
        for n in doc.get("nodes", []):
            if not native and n["type"] == "text":
                _guard_links(n.get("text",""), source)
            if n["type"] == "file" and _same_reference(vault, n.get("file"), old):
                if path == req.get("canvas") and not n.get("subpath"):
                    found = True
                n["file"] = new
                touched = True
            if n["type"] == "group" and _same_reference(vault, n.get("background"), old):
                n["background"] = new
                touched = True
        if touched:
            changes.append((target, raw, _encode(doc, False)))
            if path in states:
                tracked[dest if target == source else target] = _identity(target)
    if md and not found:
        raise ValueError("当前画布已不再引用此主题，请刷新")
    # In registered vaults the native command also handles ordinary Markdown links.
    # Only repair file-node references if Obsidian did not already rewrite them.
    def move_completion():
        if md or (old not in states and new not in states):
            return None
        updated = dict(states)
        updated.pop(new, None)
        if updated.pop(old, False):
            updated[new] = _identity(dest if native else source)
        _save_states(parent, state_bytes, updated)
        return updated

    if native:
        _native_rename(vault, source, dest, data)
        # The native move has committed. Always return its new path, even if
        # another editor changes one of the parents before we can repair it.
        warning = []
        try:
            move_completion()
        except (OSError, ValueError, Conflict):
            warning.append("检查画布完成状态")
        for target, before, after in changes:
            path = dest if target == source else target
            try:
                if path.is_symlink():
                    raise Conflict
                current = path.read_bytes()
                if current == before:
                    if not _replace(path, before, after):
                        raise Conflict
                else:
                    fresh = _decode(current, False)
                    if any(_same_name(n.get("file"), old) or _same_name(n.get("background"), old)
                           for n in fresh.get("nodes", [])):
                        raise Conflict
            except (OSError, ValueError, Conflict, TypeError, AttributeError):
                if "检查关联画布中的引用" not in warning:
                    warning.append("检查关联画布中的引用")
        if not _track_written_boards(vault, parent, tracked) and "检查画布完成状态" not in warning:
            warning.append("检查画布完成状态")
        result = {"path": new}
        try:
            if dest.is_symlink():
                raise Conflict
            result["version"] = _version(dest.read_bytes())
        except (OSError, Conflict):
            warning.append("刷新文件列表")
        if warning:
            result["warning"] = "Obsidian 已改名，请" + "并".join(warning)
        return result

    _publish(dest, data)
    applied = []
    state_changed = False
    try:
        final = data
        for path, before, after in changes:
            if path == source:
                final = after
            if not _replace(path, before, after):
                raise Conflict
            applied.append((path, before, after))
        new_states = move_completion()
        state_changed = new_states is not None
        if source.is_symlink() or dest.is_symlink() or source.read_bytes() != final or dest.read_bytes() != data:
            raise Conflict
        os.replace(source, dest)
        result = {"path": new, "version": _version(final)}
        if not _track_written_boards(vault, parent, tracked):
            result["warning"] = "已改名，请检查画布完成状态文件"
        return result
    except (OSError, ValueError, Conflict):
        restored = True
        for path, before, after in reversed(applied):
            try:
                if not _replace(path, after, before):
                    restored = False
            except OSError:
                restored = False
        if state_changed:
            try:
                _save_states(parent, json.dumps(new_states, ensure_ascii=False, indent=2).encode("utf-8"), states)
            except (OSError, ValueError, Conflict):
                restored = False
        if restored and not dest.is_symlink() and dest.read_bytes() == data:
            dest.unlink()
        else:
            raise ValueError("改名时文件被其他应用修改，请检查两个文件及其引用")
        raise



def _dispatch(settings, req, note):
    vault, op = settings.vault, req["op"]
    folder = (settings.config.get("canvas_folder") or "").strip("/") or "Canvas"
    parent = _path(vault, folder)
    cards = _path(vault, folder + "/Panel Cards")
    if op == "previews":
        return _previews(vault, req)
    if op == "boardStatus":
        return _board_status(vault, parent, req)
    if op == "rename":
        return _rename(vault, parent, cards, req)
    if op == "list":
        return _list(vault, folder)
    if op in ("linkedRead", "linkedSave"):
        return _linked_document(settings, req)
    if op == "create":
        return _create(vault, parent, req["name"], req.get("doc", {"nodes": [], "edges": []}), False)
    if op == "noteCreate":
        return _create(vault, cards, req["name"], req["body"], True,
                       req.get("topic") is True, req.get("done") is True, req.get("createId"))
    if op in ("read", "save", "noteRead", "noteSave"):
        return _document(vault, cards, req)
    if op == "notes":
        items = []
        for item in req["items"]:
            path = item["path"]
            reply = _safe_request(settings, {"op": "noteRead", "path": path, "version": item.get("version")},
                                  note, locked=True)
            items.append({"path": path, **reply})
        return {"items": items}
    if op == "periodic":
        if not re.fullmatch(r"\d{4}(?:-W\d{2}|-\d{2}(?:-\d{2})?)?", req["date"]):
            raise ValueError("无效的周期")
        path, template = note(settings, req["date"])
        rel = path.relative_to(vault).as_posix()
        path = _path(vault, rel, {".md"})
        exists = path.is_file()
        return {"path": rel, "exists": exists, "body": _decode(path.read_bytes(), True) if exists else template}
    if op == "media":
        path = _path(vault, req["path"], _MEDIA)
        if not path.is_file():
            raise ValueError("图片不存在")
        with path.open("rb") as f:
            data = f.read(5 * 1024 * 1024 + 1)
        if len(data) > 5 * 1024 * 1024:
            raise ValueError("仅预览 5 MB 以内的图片")
        return {"data": f"data:image/{_MEDIA[path.suffix.lower()]};base64," + base64.b64encode(data).decode()}
    raise ValueError("未知画布操作")


def handle(settings, req, note):
    return _safe_request(settings, req, note)


def _safe_request(settings, req, note, locked=False):
    try:
        if locked:
            return _dispatch(settings, req, note)
        # Each bridge job runs in a separate Python process. Serialise writes
        # to this vault incl. rename, note saves, link updates and status changes.
        fd = os.open(settings.vault, os.O_RDONLY)
        try:
            writes = {"rename","create","noteCreate","boardStatus","save","noteSave","linkedSave"}
            fcntl.flock(fd, fcntl.LOCK_EX if req.get("op") in writes else fcntl.LOCK_SH)
            return _dispatch(settings, req, note)
        finally:
            os.close(fd)
    except Conflict:
        return {"error": "文件或状态已在别处修改，请刷新后重试"}
    except (json.JSONDecodeError, UnicodeError):
        return {"error": "文件内容不完整或格式错误，未覆盖原文件"}
    except (OSError, ValueError) as exc:
        return {"error": f"操作失败，{exc}"}
    except (KeyError, TypeError, AttributeError, RecursionError, OverflowError):
        return {"error": "画布数据或请求参数无效"}
