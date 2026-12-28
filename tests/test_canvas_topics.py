"""Panel board navigation, independent topic files, and rename round trips."""
import json
from pathlib import Path

import pytest

from canvas_store import handle
from settings import Settings


@pytest.fixture
def api(tmp_path):
    vault = tmp_path / "vault"
    vault.mkdir()
    settings = Settings(vault=vault, diary=vault/"Diary", format="YYYY-MM-DD", template=None,
                        config={"canvas_folder": "Notes/Canvas"})

    def call(op, **fields):
        return handle(settings, {"op": op, **fields}, None)
    call.vault = vault
    return call


def reference(target, key="note"):
    return dict(id=key, type="file", file=target, x=10, y=15, width=320, height=225, extra={"keep": True})


def make_board(api, title, *nodes):
    return api("create", name=title, doc={"nodes": list(nodes), "edges": [], "metadata": {"unrelated": [1, 2]}})


def test_topic_has_own_file_and_independent_status(api):
    topic = api("noteCreate", topic=True, name="A/B.md", body="正文\n- [x] 读完书\n")
    assert topic["path"] == "Notes/Canvas/Panel Cards/A B.md"
    assert "\nstatus: 未完成\n" in topic["body"]
    assert topic["body"].endswith("\n\n正文\n- [x] 读完书\n")
    assert api("noteCreate", topic=True, name="A B", body="", done=True)["path"].endswith("/A B 2.md")
    assert "status: 已完成" in api("noteCreate", topic=True, name="书", body="", done=True)["body"]


def test_sidebar_completion_does_not_edit_board_or_note(api):
    assert api("list").get("states") == {}
    assert not list(api.vault.iterdir())
    card = api("noteCreate", topic=True, name="看书", body="待办")
    sub = make_board(api, "书架", reference(card["path"]))
    main = make_board(api, "主题总览", reference(sub["path"]))
    assert set(api("list")["paths"]) == {main["path"], sub["path"]}
    assert api("boardStatus", path=sub["path"], done=True, expected=False)["done"] is True
    assert api("list")["states"] == {sub["path"]: True}
    for item in (main, sub):
        assert api("read", path=item["path"]) == item
    assert api("noteRead", path=card["path"]) == card
    # Re-saving a Canvas with the native editor cannot clear the Panel flag.
    (api.vault / sub["path"]).write_text('{"nodes":[],"edges":[]}')
    assert api("list")["states"][sub["path"]]
    assert "error" in api("boardStatus", path=sub["path"], expected=False, done=False)
    assert api("boardStatus", path=sub["path"], expected=True, done=False)["done"] is False
    assert api("list")["states"] == {}


def test_rename_repairs_every_native_canvas_reference_and_preserves_bytes(api):
    card = api("noteCreate", topic=True, name="巴黎", body="笔记内容\n")
    sub = make_board(api, "出游", reference(card["path"]))
    root = make_board(api, "总览", reference(card["path"]), reference(sub["path"], "sub"))
    before = (api.vault / card["path"]).read_bytes()
    result = api("rename", path=card["path"], name="散步.md", version=card["version"], canvas=root["path"])
    path = "Notes/Canvas/Panel Cards/散步.md"
    assert result["path"] == path
    assert result["version"] == card["version"]
    assert (api.vault / path).read_bytes() == before and not (api.vault / card["path"]).exists()
    for source in (root, sub):
        expected = source["doc"]
        expected["nodes"][0]["file"] = path
        assert api("read", path=source["path"])["doc"] == expected
    api("boardStatus", path=sub["path"], done=True, expected=False)
    sub2 = api("read", path=sub["path"])
    moved = api("rename", path=sub["path"], version=sub2["version"], name="城市漫步")
    assert moved["path"] == "Notes/Canvas/城市漫步.canvas"
    assert api("list")["states"] == {moved["path"]: True}
    assert api("read", path=root["path"])["doc"]["nodes"][1]["file"] == moved["path"]


def test_rename_never_overwrites_or_rewrites_on_conflict(api):
    card = api("noteCreate", name="入口", body="内容", topic=True)
    other = api("noteCreate", name="已存在", body="其他内容", topic=True)
    parent = make_board(api, "已引用", reference(card["path"]))
    for name in ["已存在.md", "../跳出", " ", "##", ".hidden", "a|b", "xy\\z", "a/b", "a\nb"]:
        assert "error" in api("rename", path=card["path"], name=name, version=card["version"], canvas=parent["path"])
    assert "error" in api("rename", path=card["path"], version="wrong", name="新名", canvas=parent["path"])
    assert "error" in api("rename", path=other["path"], version=other["version"], name="新名", canvas=parent["path"])
    assert api("noteRead", path=other["path"]) == other
    assert api("noteRead", path=card["path"]) == card
    assert api("read", path=parent["path"]) == parent


def test_reference_rewrite_rollback(api, monkeypatch):
    import canvas_store
    card = api("noteCreate", name="旅行", body="内容", topic=True)
    first, second = [make_board(api, title, reference(card["path"])) for title in ["画布1", "画布2"]]
    original = canvas_store._replace
    calls = []

    def change_during_save(path, expected, desired):
        if path.suffix == ".canvas":
            calls.append(path)
            if len(calls) == 2:
                return False
        return original(path, expected, desired)

    monkeypatch.setattr(canvas_store, "_replace", change_during_save)
    assert "error" in api("rename", path=card["path"], name="漫步", version=card["version"], canvas=first["path"])
    assert len(calls) >= 2
    for origin in (first, second):
        assert api("read", path=origin["path"]) == origin
    assert api("noteRead", path=card["path"]) == card
    assert not (api.vault / "Notes/Canvas/Panel Cards/漫步.md").exists()


def test_renames_and_status_cannot_target_protected_files(api):
    for path in ["Diary/2026.md", "Notes/私密/0.canvas", "Notes/Private/a.canvas", "Notes/Canvas/Panel Cards/x.md",
                 "_trash/a.canvas", "Notes/Canvas/私有.canvas", "../escape.canvas"]:
        dest = api.vault / path
        dest.parent.mkdir(exist_ok=True, parents=True)
        raw = '{"private":true}' if path.endswith(".canvas") else "---\nprivate: true\n---\n"
        dest.write_text(raw)
        assert "error" in api("rename", path=path, name="移动")
        assert "error" in api("boardStatus", path=path, done=True, expected=False)
        assert dest.read_text() == raw
    source = make_board(api, "普通")
    assert "error" in api("boardStatus", path=source["path"], done="true", expected=False)
    assert "error" in api("rename", path=source["path"], name="缺版本")


def test_child_preview_is_geometry_only_and_does_not_recurse(api):
    sub = make_board(api, "子画布", {**reference("path.md"), "text": "个人内容"},
                     reference("Notes/Canvas/总览.canvas", "back"))
    root = make_board(api, "总览", reference(sub["path"]))
    res = api("previews", canvas=root["path"])
    assert list(res["items"]) == [sub["path"]]
    item = res["items"][sub["path"]]
    assert item["topics"] == 1 and item["children"] == 1
    assert len(item["nodes"]) == 2 and item["nodes"][0]["width"] == 320
    assert not any(v in json.dumps(item, ensure_ascii=False) for v in ("个人内容", "path.md", "总览.canvas"))


def test_preview_version_is_scoped_to_immediate_children_and_skips_unchanged_content(api, monkeypatch):
    child = make_board(api, "子层", reference("topic.md"))
    root = make_board(api, "根", reference(child["path"]), reference(child["path"], "again"))
    call = lambda **kw: api("previews", canvas=root["path"], **kw)
    before = call()
    child_path = api.vault / child["path"]
    original = Path.read_bytes
    reads = []
    def record(path):
        reads.append(path)
        return original(path)
    monkeypatch.setattr(Path, "read_bytes", record)
    assert call(version=before["version"]).get("unchanged") is True
    assert child_path not in reads
    child_path.write_text(json.dumps({"nodes": [reference("n.md"), reference("o.md", "b")]}))
    after = call(version=before["version"])
    assert after["items"][child["path"]]["topics"] == 2
    assert reads.count(child_path) == 1
    child_path.rename(child_path.with_name("moved.canvas"))
    removed = call(version=after["version"])
    assert removed["items"] == {}
    assert removed["version"] != after["version"]


def test_a_committed_board_edit_is_never_retried_for_a_status_index_error(api, monkeypatch):
    import canvas_store
    item = make_board(api, "测试")
    assert api("boardStatus", path=item["path"], expected=False, done=True)["done"]
    monkeypatch.setattr(canvas_store, "_save_states", lambda *a: (_ for _ in ()).throw(OSError("busy")))
    updated = dict(item["doc"], nodes=[reference("书.md")])
    result = api("save", path=item["path"], base=item["doc"], doc=updated)
    assert result.get("warning")
    assert result["doc"] == api("read", path=item["path"])["doc"] == updated
    assert api("list")["states"][item["path"]]


@pytest.mark.parametrize("body", [None, {"q": True}, 12])
def test_no_bad_markdown_or_partial_files(api, monkeypatch, body):
    assert "error" in api("noteCreate", topic=True, name="坏数据", body=body)
    assert not list(api.vault.rglob("*.md"))
    monkeypatch.setattr("canvas_store.os.fsync", lambda fd: (_ for _ in ()).throw(OSError("full")))
    assert "error" in api("noteCreate", topic=True, name="失败", body="正文")
    assert not list(api.vault.rglob("*.md"))


def test_new_board_does_not_inherit_stale_completion(api):
    a, b = make_board(api, "画布甲"), make_board(api, "画布乙")
    for item in (a, b):
        api("boardStatus", path=item["path"], done=True, expected=False)
    (api.vault / a["path"]).unlink()
    same = make_board(api, "画布甲")
    assert same["path"] == a["path"]
    assert api("list")["states"] == {b["path"]: True}


def test_observing_a_moved_board_prompts_relisting_but_direct_reads_and_writes_stay_strict(api):
    board = make_board(api, "移动")
    path = board["path"]
    original = api.vault / path
    original.rename(original.with_name("已移动.canvas"))
    assert api("read", path=path, version=board["version"], watch=True) == {"path": path, "missing": True}
    assert "error" in api("read", path=path)
    assert "error" in api("save", path=path, base=board["doc"], doc=board["doc"], watch=True)
    assert not original.exists()


@pytest.mark.parametrize("save_first", [None, "new", "moved"])
def test_external_rename_then_immediate_reuse_of_the_original_name(api, save_first):
    a = make_board(api, "主题甲")
    api("boardStatus", path=a["path"], expected=False, done=True)
    old = api.vault / a["path"]
    moved = old.with_name("计划归档.canvas")
    old.rename(moved)
    old.write_bytes(moved.read_bytes())
    new = moved.relative_to(api.vault).as_posix()
    assert api("list")["states"] == {new: True}
    if save_first:
        path = new if save_first == "moved" else a["path"]
        edited = dict(a["doc"], nodes=[reference("活动计划.md")])
        assert api("save", path=path, base=a["doc"], doc=edited)["doc"] == edited
        assert api("list")["states"] == {new: True}
    assert api("boardStatus", path=a["path"], expected=False, done=True)["done"]
    assert api("list")["states"] == {new: True, a["path"]: True}


@pytest.mark.parametrize("extra", ["[[巴黎|散步]]", "![[巴黎#第一天]]", "[旅行](巴黎.md)"])
def test_unregistered_offline_vault_halts_on_text_links(api, extra):
    file = api("noteCreate", topic=True, name="巴黎", body="行程")
    a = make_board(api, "书", reference(file["path"]))
    (api.vault/"日记.md").write_text(extra)
    assert "error" in api("rename", canvas=a["path"], path=file["path"], name="法国", version=file["version"])
    assert api("noteRead", path=file["path"]) == file
    assert api("read", path=a["path"]) == a


def test_native_rename_is_scoped_and_rechecks_both_paths(api, monkeypatch):
    import subprocess
    import canvas_store
    monkeypatch.setattr(canvas_store, "_registered", lambda v: True, raising=False)
    file = api("noteCreate", topic=True, name="巴黎", body="行程")
    a = make_board(api, "书", reference(file["path"]))
    args = dict(canvas=a["path"], path=file["path"], name="漫步 2.0", version=file["version"])
    commands = []

    def fake_cli(cmd, **opts):
        assert cmd[1] == "vault=" + api.vault.name
        commands.append(cmd[2:])
        assert not opts.get("shell")
        if cmd[2] == "vault":
            return subprocess.CompletedProcess(cmd, 0, stdout=str(api.vault)+"\n")
        assert cmd[2:] == ["rename", "path="+file["path"], "name=漫步 2.0.md"]
        if len(commands) == 2:
            return subprocess.CompletedProcess(cmd, 0, stdout="Error: File not found\n")
        f = api.vault/file["path"]
        f.rename(f.with_name("漫步 2.0.md"))
        return subprocess.CompletedProcess(cmd, 0, stdout="OK\n")
    monkeypatch.setattr(subprocess, "run", fake_cli)
    assert "error" in api("rename", **args)
    assert api("read", path=a["path"]) == a
    assert api("noteRead", path=file["path"]) == file
    result = api("rename", **args)
    assert result["path"].endswith("漫步 2.0.md")
    assert api("read", path=a["path"])["doc"]["nodes"][0]["file"] == result["path"]
    assert len(commands) == 4


def test_stale_version_or_wrong_vault_cannot_rename(api, monkeypatch):
    import subprocess
    import canvas_store
    a = make_board(api, "画布甲")
    monkeypatch.setattr(canvas_store, "_registered", lambda v: True, raising=False)
    def wrong_target(cmd, **opts):
        assert cmd[2] == "vault"
        return subprocess.CompletedProcess(cmd, 0, stdout=str(api.vault.parent)+"\n")
    monkeypatch.setattr(subprocess, "run", wrong_target)
    assert "error" in api("rename", path=a["path"], name="画布乙", version=a["version"])
    assert api("read", path=a["path"]) == a


def test_incomplete_reference_file_cannot_go_missing(api):
    a = make_board(api, "画布甲")
    (api.vault/"broken.canvas").write_text('{"nodes":[')
    assert "error" in api("rename", path=a["path"], name="画布乙", version=a["version"])
    assert api("read", path=a["path"]) == a


def test_unicode_equivalent_reference_normalizes_in_renamed_file(api):
    a = make_board(api, "Cafe\u0301")
    b = make_board(api, "画布乙", reference(a["path"].replace("e\u0301","é")))
    api("boardStatus", path=a["path"], expected=False, done=True)
    moved = api("rename", path=a["path"], name="Cafe", version=a["version"])
    assert api("read", path=b["path"])["doc"]["nodes"][0]["file"] == moved["path"]
    assert api("list")["states"] == {moved["path"]: True}


def test_retry_topic_allocation_reuses_same_file(api):
    req = dict(name="随想", body="准备写", topic=True, createId="1bb45aabced01234")
    first = api("noteCreate", **req)
    assert "error" not in first
    assert api("noteCreate", **req) == first
    another = api("noteCreate", **{**req, "createId": "1bb45aabced01235"})
    assert another["path"].endswith("随想 2.md")
    assert api("noteCreate", **{**req, "createId": "1bb45aabced01235"}) == another
    edited = first["body"] + "\n外部改动"
    (api.vault / first["path"]).write_text(edited)
    assert "error" in api("noteCreate", **req)
    assert (api.vault / first["path"]).read_text() == edited
    assert "error" in api("noteCreate", **{**req, "createId": "abc\nsomething:"})
    assert len(list(api.vault.rglob("*.md"))) == 2


def test_batch_note_reads_only_lock_once(api, monkeypatch):
    import canvas_store
    card = api("noteCreate", topic=True, name="测试", body="正文")
    old = canvas_store.fcntl.flock
    calls = []
    def track(*args):
        calls.append(args)
        return old(*args)
    monkeypatch.setattr(canvas_store.fcntl, "flock", track)
    result = api("notes", items=[{"path": card["path"]}, {"path": "missing.md"}])
    assert result["items"][0]["body"] == card["body"]
    assert "error" in result["items"][1]
    assert len(calls) == 1


@pytest.mark.parametrize("mode", ["timeout_after_move", "simultaneous_parent_update", "pending_move"])
def test_native_rename_reconciles_result_and_completion(api, monkeypatch, mode):
    import subprocess
    import canvas_store
    monkeypatch.setattr(canvas_store, "_registered", lambda _: True)
    source = make_board(api, "改名前")
    parent = make_board(api, "引用画布", reference(source["path"]))
    old = source["path"]
    new = old.replace("改名前", "改名后")
    api("boardStatus", path=old, done=True, expected=False)
    def fake_cli(cmd, **kwargs):
        if cmd[2] == "vault":
            return subprocess.CompletedProcess(cmd, 0, stdout=str(api.vault)+"\n")
        assert cmd[2] == "rename"
        if mode == "pending_move":
            raise subprocess.TimeoutExpired(cmd, 10)
        (api.vault / old).rename(api.vault / new)
        if mode == "timeout_after_move":
            raise subprocess.TimeoutExpired(cmd, 10)
        current = parent["doc"]
        current["nodes"][0]["x"] += 1
        (api.vault / parent["path"]).write_text(json.dumps(current))
        return subprocess.CompletedProcess(cmd, 0, stdout="OK")
    monkeypatch.setattr(subprocess, "run", fake_cli)
    result = api("rename", path=old, version=source["version"], name="改名后")
    if mode == "pending_move":
        assert "error" in result
        assert api("list")["states"] == {old: True}
        return
    assert result["path"] == new
    assert api("list")["states"] == {new: True}
    doc = api("read", path=parent["path"])["doc"]
    if mode == "simultaneous_parent_update":
        assert doc["nodes"][0]["x"] == 11
        assert result.get("warning") or doc["nodes"][0]["file"] == new
    else:
        assert doc["nodes"][0]["file"] == new


def test_mac_cloud_folder_does_not_need_hard_links(api, monkeypatch):
    import sys
    import os
    if sys.platform != "darwin":
        pytest.skip("macOS-specific rename semantics")
    def no_hard_links(*args):
        raise PermissionError("volume does not support links")
    monkeypatch.setattr(os, "link", no_hard_links)
    first = make_board(api,"云端画布")
    second = make_board(api,"云端画布")
    assert second["path"].endswith("/云端画布 2.canvas")
    assert api("read", path=first["path"]) == first
    assert not list(api.vault.rglob(".panel-*"))


def test_completed_board_status_follows_native_file_move_when_identity_is_unchanged(api):
    a = make_board(api, "原名称")
    b = make_board(api, "同样的内容")
    api("boardStatus", path=a["path"], expected=False, done=True)
    moved = a["path"].replace("原名称","新名称")
    before = (api.vault / "Notes/Canvas/.panel-status.json").read_bytes()
    (api.vault / a["path"]).rename(api.vault / moved)
    assert api("list")["states"] == {moved: True}
    assert (api.vault / "Notes/Canvas/.panel-status.json").read_bytes() == before
    assert b["path"] not in api("list")["states"]
    replacement = make_board(api, "原名称")
    assert api("list")["states"] == {moved: True}
    assert api("boardStatus", path=moved, expected=True, done=False)["done"] is False
    assert api("list")["states"] == {}
    assert api("read", path=replacement["path"]) == replacement


@pytest.mark.parametrize("change", ["save", "rename_child", "save_after_move", "native_rename_child"])
def test_completion_follows_move_after_panel_replaces_a_board(api, monkeypatch, change):
    import canvas_store
    child = make_board(api, "子画布")
    parent = make_board(api, "出游", reference(child["path"]))
    old = parent["path"]
    assert api("boardStatus", path=old, expected=False, done=True)["done"]
    if change == "save_after_move":
        other = old.replace("出游", "外出")
        (api.vault / old).rename(api.vault / other)
        old = other
        assert api("list")["states"] == {old: True}
    if change.endswith("rename_child"):
        if change.startswith("native"):
            monkeypatch.setattr(canvas_store, "_registered", lambda v: True)
            monkeypatch.setattr(canvas_store, "_native_rename", lambda v, src, dest, data: src.rename(dest))
        renamed = api("rename", path=child["path"], name="旅行随想", version=child["version"])
        assert "error" not in renamed
        assert api("read", path=old)["doc"]["nodes"][0]["file"] == renamed["path"]
    else:
        newer = {**parent["doc"], "edges": [], "nodes": [reference(child["path"]), reference("x.md", "x")]}
        saved = api("save", path=old, base=parent["doc"], doc=newer)
        assert saved["doc"] == newer
    moved = "Notes/Canvas/计划归档.canvas"
    (api.vault / old).rename(api.vault / moved)
    assert api("list")["states"] == {moved: True}
    replacement = make_board(api, Path(old).stem)
    assert replacement["path"] == old
    assert api("list")["states"] == {moved: True}

