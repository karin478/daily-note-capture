"""The same .canvas file can be edited in the Panel and in Obsidian."""
import base64
import copy
import io
import json

import pytest

import capture
from settings import Settings


@pytest.fixture
def cfg(tmp_path):
    vault = tmp_path / "库"
    vault.mkdir()
    return Settings(vault=vault, diary=vault / "Diary", template=None, format="YYYY-MM-DD",
                    config={"canvas_folder": "/Notes/Canvas/"})


def call(cfg, op, **args):
    request = cfg.vault.parent / "request.json"
    reply = cfg.vault.parent / "reply.json"
    request.write_text(json.dumps({"op": op, **args}), encoding="utf-8")
    capture.run(cfg, ["--canvas", str(request), str(reply)])
    return json.loads(reply.read_text(encoding="utf-8"))


def node(key, **values):
    return dict({"id": key, "type": "text", "text": "读书", "x": 20, "y": 30,
                 "width": 280, "height": 120}, **values)


@pytest.fixture
def graph(cfg):
    return call(cfg, "create", name="思考.canvas", doc={
        "nodes": [node("a", custom={"a": 1}), node("b")],
        "edges": [{"id": "edge", "fromNode": "a", "toNode": "b", "toEnd": "arrow"}],
        "metadata": {"plugin": True}})


def test_create_list_and_refresh(cfg, graph):
    path = "Notes/Canvas/思考.canvas"
    assert graph["path"] == path
    assert call(cfg, "create", name="思考")["path"] == "Notes/Canvas/思考 2.canvas"
    assert call(cfg, "read", path=path) == graph
    assert call(cfg, "read", path=path, version=graph["version"]) == {
        "path": path, "version": graph["version"], "unchanged": True}
    for name in ["其他/第二.canvas", "_trash/删除.canvas", ".obsidian/隐藏.canvas",
                 "Notes/私密/a.canvas", "Notes/Private/a.canvas", "Notes/Private/a.canvas"]:
        dest = cfg.vault / name
        dest.parent.mkdir(parents=True, exist_ok=True)
        dest.write_text("{}")
    (cfg.vault / "别名.canvas").symlink_to(path)
    (cfg.vault / "链接").symlink_to("其他")
    index = call(cfg, "list")
    assert index["vault"] == cfg.vault.name and index["folder"] == "Notes/Canvas"
    assert set(index["paths"]) == {path, "Notes/Canvas/思考 2.canvas", "其他/第二.canvas"}
    (cfg.vault / path).write_text("{}")
    assert call(cfg, "read", path=path, version=graph["version"])["version"] != graph["version"]
    cfg.config.clear()
    assert call(cfg, "create", name="新主题")["path"] == "Canvas/新主题.canvas"


def test_native_doc_and_independent_edits_merge(cfg, graph):
    path, base = graph["path"], graph["doc"]
    ours, theirs = copy.deepcopy(base), copy.deepcopy(base)
    ours["nodes"][0]["x"] = 128
    ours["nodes"].append(node("new"))
    ours["edges"][0]["label"] = "启发"
    theirs["nodes"][0]["text"] = "é\n🍵"
    theirs["nodes"].insert(1, node("obsidian"))
    theirs["edges"][0]["toEnd"] = "none"
    theirs["metadata"]["source"] = "其他"
    (cfg.vault / path).write_text(json.dumps(theirs))
    result = call(cfg, "save", path=path, base=base, doc=ours)
    assert result["merged"]
    assert result["doc"] == json.loads((cfg.vault / path).read_text())
    doc = result["doc"]
    assert [n["id"] for n in doc["nodes"]] == ["a", "obsidian", "b", "new"]
    assert doc["nodes"][0] == node("a", custom={"a": 1}, x=128, text="é\n🍵")
    assert doc["metadata"] == theirs["metadata"]
    assert doc["edges"][0] == dict(theirs["edges"][0], label="启发")


@pytest.mark.parametrize("change", ["edit", "delete", "orphan"])
def test_conflict_does_not_clobber_the_disk(cfg, graph, change):
    path, base = graph["path"], graph["doc"]
    ours, theirs = copy.deepcopy(base), copy.deepcopy(base)
    if change == "edit":
        ours["nodes"][0]["text"] = "Panel"
    else:
        ours["nodes"].pop(0)
        ours["edges"] = []
    if change == "orphan":
        theirs["edges"].append({"id": "new", "fromNode": "b", "toNode": "a"})
    else:
        theirs["nodes"][0]["text"] = "Obsidian"
    payload = json.dumps(theirs)
    (cfg.vault / path).write_text(payload)
    r = call(cfg, "save", path=path, base=base, doc=ours)
    assert r["conflict"] and r["doc"] == theirs
    assert (cfg.vault / path).read_text() == payload


def test_field_preservation_and_reorder(cfg, graph):
    base = graph["doc"]
    proposed = copy.deepcopy(base)
    proposed.pop("metadata")
    proposed["nodes"][0].pop("custom")
    proposed["nodes"].reverse()
    proposed["edges"][0].pop("toEnd")
    saved = call(cfg, "save", path=graph["path"], base=base, doc=proposed)
    assert saved["doc"]["nodes"] == list(reversed(base["nodes"]))
    assert saved["doc"]["metadata"] == base["metadata"]
    assert "toEnd" not in saved["doc"]["edges"][0]


@pytest.mark.parametrize("bad", ["../other.canvas", "/ignored.canvas", "_trash/a.canvas", "Notes/私密/a.canvas",
                                 "alias/a.canvas", "alias.canvas", ".git/index.canvas", "Diary/2026.md"])
def test_invalid_paths(cfg, bad):
    (cfg.vault / "alias").symlink_to(cfg.vault.parent)
    (cfg.vault.parent / "a.canvas").write_text("{}")
    (cfg.vault / "alias.canvas").symlink_to(cfg.vault.parent / "a.canvas")
    assert "error" in call(cfg, "read", path=bad)
    assert "error" in call(cfg, "save", path=bad, base={}, doc={"nodes": [], "edges": []})
    assert (cfg.vault.parent / "a.canvas").read_text() == "{}"


def test_corrupt_disappeared_or_invalid_document_is_not_overwritten(cfg, graph):
    path, base = graph["path"], graph["doc"]
    for invalid in [{"nodes": [node("x"), node("x")]}, {"edges": [{}]}, {"nodes": "text"}]:
        assert "error" in call(cfg, "save", path=path, base=base, doc=invalid)
    assert json.loads((cfg.vault / path).read_text()) == base
    (cfg.vault / path).write_text('{"nodes":[')
    assert "error" in call(cfg, "save", path=path, base=base, doc=base)
    assert (cfg.vault / path).read_text() == '{"nodes":['
    (cfg.vault / path).rename(cfg.vault / "renamed.canvas")
    assert "error" in call(cfg, "save", path=path, base=base, doc=base)
    assert not (cfg.vault / path).exists()


def test_periods_are_read_only(cfg):
    for key in ("2026-12-27", "2026-W52", "2026-12", "2026"):
        assert call(cfg, "periodic", date=key) == {"path": f"Diary/{key}.md", "body": "", "exists": False}
    assert not cfg.diary.exists()
    cfg.diary.mkdir()
    (cfg.diary / "2026.md").write_text("年记")
    assert call(cfg, "periodic", date="2026")["body"] == "年记"
    assert "error" in call(cfg, "noteSave", path="Diary/2026.md", base="年记", body="覆盖")
    assert (cfg.diary / "2026.md").read_text() == "年记"
    (cfg.diary / "私密.md").write_text("---\nprivate: true\n---\n正文")
    assert "error" in call(cfg, "noteRead", path="Diary/私密.md")


def test_shared_markdown(cfg):
    new = call(cfg, "noteCreate", name="我的想法.md", body="# 标题\n正文")
    path, text = new["path"], new["body"]
    assert path == "Notes/Canvas/Panel Cards/我的想法.md"
    assert text.startswith("---\ntype: reference\ntopic: Canvas\ncreated: ") and text.endswith("# 标题\n正文")
    assert call(cfg, "noteRead", path=path)["body"] == text
    assert call(cfg, "noteRead", path=path, version=new["version"])["unchanged"]
    updated = call(cfg, "noteSave", path=path, base=text, body=text + "改")
    assert updated["body"] == text + "改" and updated["version"] != new["version"]
    conflict = call(cfg, "noteSave", path=path, base=text, body=text + "覆")
    assert conflict["conflict"] and conflict["body"] == text + "改"
    assert (cfg.vault / path).read_text() == text + "改"


def test_media_and_attachment(cfg, monkeypatch, capsys):
    contents = base64.b64encode(b"\x89PNG\r\n\x1a\n").decode()
    monkeypatch.setattr("sys.stdin", io.StringIO(contents))
    capture.run(cfg, ["--attach", "图库.png"])
    saved = json.loads(capsys.readouterr().out)
    assert saved["vaultPath"] == "图库.png"
    assert call(cfg, "media", path=saved["vaultPath"]) == {"data": "data:image/png;base64," + contents}
    (cfg.vault / "huge.png").write_bytes(b"\0" * (5 * 1024 * 1024 + 1))
    assert "error" in call(cfg, "media", path="huge.png")
    assert "error" in call(cfg, "media", path="test.html")


def test_batch_notes(cfg):
    new = call(cfg, "noteCreate", name="批量", body="正文")
    batch = call(cfg, "notes", items=[{"path": new["path"]},
                                     {"path": new["path"], "version": new["version"]},
                                     {"path": "missing.md"}])["items"]
    assert batch[0] == new
    assert batch[1]["unchanged"]
    assert batch[2]["path"] == "missing.md" and batch[2]["error"]


def test_blank_during_an_external_write_does_not_wipe_the_board(cfg, graph):
    path = graph["path"]
    (cfg.vault / path).write_bytes(b"")
    assert "error" in call(cfg, "read", path=path, version=graph["version"])
    ours = copy.deepcopy(graph["doc"])
    ours["nodes"].append(node("new"))
    assert "error" in call(cfg, "save", path=path, base=graph["doc"], doc=ours)
    assert (cfg.vault / path).read_bytes() == b""
    # A blank, newly-created Obsidian canvas remains usable on first open.
    assert call(cfg, "read", path=path)["doc"] == {}


def test_external_change_during_save_remerges_against_latest_revision(cfg, graph, monkeypatch):
    import canvas_store
    base = graph["doc"]
    ours = copy.deepcopy(base)
    ours["nodes"][0]["x"] = 400
    external = copy.deepcopy(base)
    external["nodes"][0]["text"] = "磁盘改动"
    real_replace = canvas_store._replace

    def change_before_replace(path, expected, data):
        path.write_text(json.dumps(external))
        monkeypatch.setattr(canvas_store, "_replace", real_replace)
        return real_replace(path, expected, data)

    monkeypatch.setattr(canvas_store, "_replace", change_before_replace)
    saved = call(cfg, "save", path=graph["path"], base=base, doc=ours)
    assert saved["doc"]["nodes"][0] == dict(external["nodes"][0], x=400)
    assert not list((cfg.vault / graph["path"]).parent.glob(".panel-*"))


def test_reject_invalid_sizes_and_corrupt_data(cfg):
    for item in [node("a", width=-1), node("a", y=float("nan"))]:
        assert "error" in call(cfg, "create", name="错误", doc={"nodes": [item]})
    (cfg.vault / "错误.canvas").write_text('{"metadata":NaN,"nodes":[]}')
    assert "error" in call(cfg, "read", path="错误.canvas")


def test_attachment_cannot_escape_vault(cfg, monkeypatch, capsys):
    (cfg.vault / ".obsidian").mkdir()
    (cfg.vault / ".obsidian/app.json").write_text('{"attachmentFolderPath":"../outside"}')
    monkeypatch.setattr("sys.stdin", io.StringIO("AA=="))
    with pytest.raises(SystemExit):
        capture.run(cfg, ["--attach", "test.png"])
    assert not (cfg.vault.parent / "outside").exists()

def test_linked_markdown_requires_live_canvas_reference_and_respects_protected_notes(cfg):
    (cfg.vault / "书").mkdir()
    cfg.diary.mkdir()
    text = "---\ntags: [book]\n---\n\n摘录\n"
    paths = ["书/一本书.md", "Diary/2026.md", "书/AGENTS.md", "书/READING_PROTOCOL.md", "书/未引用.md"]
    for rel in paths:
        (cfg.vault / rel).write_text(text)
    data = call(cfg, "create", name="摘录", doc={
        "nodes": [node(str(i), type="file", file=path) for i, path in enumerate(paths[:-1])], "edges": []})
    board = data["path"]
    for path in paths[1:]:
        assert "error" in call(cfg, "linkedRead", canvas=board, path=path)
        assert "error" in call(cfg, "linkedSave", canvas=board, path=path, base=text, body=text + "x")
        assert (cfg.vault / path).read_text() == text
    path = paths[0]
    assert call(cfg, "linkedRead", canvas=board, path=path)["body"] == text
    assert "error" in call(cfg, "linkedSave", canvas=board, path=path, base=text, body="去掉属性")
    assert call(cfg, "linkedSave", canvas=board, path=path, base=text, body=text + "补充")["body"] == text + "补充"
    assert call(cfg, "linkedSave", canvas=board, path=path, base=text, body=text + "改")["conflict"]
    assert (cfg.vault / path).read_text() == text + "补充"
    (cfg.vault / board).write_text("{}")
    assert "error" in call(cfg, "linkedSave", canvas=board, path=path, base=text + "补充", body=text + "新")
    assert (cfg.vault / path).read_text() == text + "补充"

