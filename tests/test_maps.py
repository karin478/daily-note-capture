import json

import pytest

import capture
from maps import available_kinds, default_name, new_map
from settings import Settings

MINDMAP = "---\nmindmap-plugin: rich\n---\n\n# 2026-11-07\n"


@pytest.fixture
def cfg(tmp_path, monkeypatch):
    diary = tmp_path / "Diary"
    diary.mkdir()
    s = Settings(vault=tmp_path, diary=diary, template=None, format="YYYY-MM-DD",
                 config={"mindmap_folder": "Maps/Mind", "canvas_folder": "/Maps/Canvas/",
                         "excalidraw_folder": "Maps/Draw"})
    monkeypatch.setattr(capture, "load_settings", lambda: s)
    return s


def plugins(vault, *ids, excalidraw_folder=None):
    (vault / ".obsidian").mkdir(exist_ok=True)
    (vault / ".obsidian/community-plugins.json").write_text(json.dumps(list(ids)))
    if excalidraw_folder is not None:
        d = vault / ".obsidian/plugins/obsidian-excalidraw-plugin"
        d.mkdir(parents=True)
        (d / "data.json").write_text(json.dumps({"folder": excalidraw_folder}))


# ---- the default names, numbered so a day can have many ----

def test_a_mindmap_is_named_after_the_note_and_opens_as_markmind(cfg):
    rel = new_map(cfg, "mindmap", "2026-11-07")
    assert rel == "Maps/Mind/2026-11-07 - Mindmap.md"
    assert (cfg.vault / rel).read_text(encoding="utf-8") == MINDMAP


def test_a_canvas_is_an_empty_json_canvas(cfg):
    rel = new_map(cfg, "canvas", "2026-11-07")
    assert rel == "Maps/Canvas/2026-11-07 Canvas.canvas"
    assert json.loads((cfg.vault / rel).read_text(encoding="utf-8")) == {"nodes": [], "edges": []}


def test_an_excalidraw_drawing_is_an_empty_drawing_the_plugin_opens(cfg):
    rel = new_map(cfg, "excalidraw", "2026-11-07")
    assert rel == "Maps/Draw/2026-11-07 Excalidraw.excalidraw.md"
    text = (cfg.vault / rel).read_text(encoding="utf-8")
    assert text.startswith("---\n\nexcalidraw-plugin: parsed\n")
    drawing = json.loads(text.split("```json\n")[1].split("\n```")[0])
    assert drawing["type"] == "excalidraw" and drawing["elements"] == []


def test_more_on_the_same_day_get_the_next_number(cfg):
    new_map(cfg, "mindmap", "2026-11-07")
    assert new_map(cfg, "mindmap", "2026-11-07") == "Maps/Mind/2026-11-07 - Mindmap 2.md"
    assert new_map(cfg, "mindmap", "2026-11-07") == "Maps/Mind/2026-11-07 - Mindmap 3.md"


def test_the_default_name_is_the_next_free_one(cfg):
    assert default_name(cfg, "canvas", "2026-11-07") == "2026-11-07 Canvas"
    new_map(cfg, "canvas", "2026-11-07")
    new_map(cfg, "canvas", "2026-11-07")
    assert default_name(cfg, "canvas", "2026-11-07") == "2026-11-07 Canvas 3"


def test_existing_files_are_never_touched(cfg):
    taken = cfg.vault / "Maps/Canvas/2026-11-07 Canvas.canvas"
    taken.parent.mkdir(parents=True)
    taken.write_text("mine")
    assert new_map(cfg, "canvas", "2026-11-07") == "Maps/Canvas/2026-11-07 Canvas 2.canvas"
    assert taken.read_text() == "mine"


def test_the_name_follows_the_notes_file_name(cfg):
    cfg.format = "YYYY年M月D日"
    assert new_map(cfg, "canvas", "2026-11-07") == "Maps/Canvas/2026年11月7日 Canvas.canvas"


def test_a_year_note_gets_one_too(cfg):
    assert new_map(cfg, "mindmap", "2026") == "Maps/Mind/2026 - Mindmap.md"


# ---- a name you type ----

def test_a_typed_name_is_used_as_is(cfg):
    assert new_map(cfg, "mindmap", "2026-11-07", "入职 90 天") == "Maps/Mind/入职 90 天.md"
    assert (cfg.vault / "Maps/Mind/入职 90 天.md").read_text(encoding="utf-8").endswith("# 入职 90 天\n")


def test_a_typed_name_that_is_taken_gets_a_number(cfg):
    new_map(cfg, "canvas", "2026-11-07", "计划")
    assert new_map(cfg, "canvas", "2026-11-07", "计划") == "Maps/Canvas/计划 2.canvas"


def test_a_blank_name_means_the_default(cfg):
    assert new_map(cfg, "canvas", "2026-11-07", "   ") == "Maps/Canvas/2026-11-07 Canvas.canvas"


def test_characters_obsidian_cannot_link_are_dropped(cfg):
    assert new_map(cfg, "canvas", "2026-11-07", 'a/b: c#d^e[f]|g?*"<>\\') == "Maps/Canvas/a b c d e f g.canvas"
    assert new_map(cfg, "canvas", "2026-11-07", "/#?") == "Maps/Canvas/2026-11-07 Canvas.canvas"
    assert new_map(cfg, "canvas", "2026-11-07", "..hidden") == "Maps/Canvas/hidden.canvas"


def test_typing_the_extension_does_not_double_it(cfg):
    assert new_map(cfg, "canvas", "2026-11-07", "x.canvas") == "Maps/Canvas/x.canvas"
    assert new_map(cfg, "excalidraw", "2026-11-07", "y.excalidraw.md") == "Maps/Draw/y.excalidraw.md"
    assert new_map(cfg, "mindmap", "2026-11-07", "z.md") == "Maps/Mind/z.md"


# ---- folders and which kinds there are ----

def test_without_folders_in_the_config_they_go_in_the_vault_root(cfg):
    cfg.config = {}
    assert new_map(cfg, "canvas", "2026-11-07") == "2026-11-07 Canvas.canvas"


def test_excalidraw_falls_back_to_the_plugins_own_folder(cfg, tmp_path):
    cfg.config = {}
    plugins(tmp_path, "obsidian-excalidraw-plugin", excalidraw_folder="Excalidraw")
    assert new_map(cfg, "excalidraw", "2026-11-07") == "Excalidraw/2026-11-07 Excalidraw.excalidraw.md"


def test_unknown_kinds_are_refused(cfg):
    with pytest.raises(ValueError):
        new_map(cfg, "kanban", "2026-11-07")


def test_kinds_offered_follow_the_enabled_plugins(tmp_path):
    assert available_kinds(tmp_path) == ["canvas"]
    plugins(tmp_path, "obsidian-kanban", "obsidian-excalidraw-plugin")
    assert available_kinds(tmp_path) == ["canvas", "excalidraw"]
    (tmp_path / ".obsidian/community-plugins.json").write_text('["obsidian-excalidraw-plugin", "obsidian-markmind"]')
    assert available_kinds(tmp_path) == ["mindmap", "canvas", "excalidraw"]


# ---- the command line ----

def run_main(monkeypatch, *args):
    monkeypatch.setattr("sys.argv", ["capture.py", *args])
    capture.main()


def test_cli_creates_one_and_prints_where(cfg, monkeypatch, capsys):
    run_main(monkeypatch, "--new-map", "canvas", "2026-11-07")
    assert json.loads(capsys.readouterr().out) == {"path": "Maps/Canvas/2026-11-07 Canvas.canvas", "date": "2026-11-07",
                                                   "vault": cfg.vault.name}  # Obsidian can open it before the index is built


def test_cli_reports_file_errors_in_one_line(cfg, monkeypatch, capsys):
    def denied(*args):
        raise PermissionError(13, "Permission denied")
    monkeypatch.setattr(capture, "new_map", denied)
    with pytest.raises(SystemExit) as exit:
        run_main(monkeypatch, "--new-map", "canvas", "2026-11-07")
    assert exit.value.code == 2
    err = capsys.readouterr().err
    assert "Permission denied" in err and "Traceback" not in err and err.count("\n") == 1


def test_cli_takes_a_name(cfg, monkeypatch, capsys):
    run_main(monkeypatch, "--new-map", "canvas", "2026-11-07", "计划")
    assert json.loads(capsys.readouterr().out)["path"] == "Maps/Canvas/计划.canvas"


def test_cli_tells_the_default_name(cfg, monkeypatch, capsys):
    new_map(cfg, "mindmap", "2026-11-07")
    run_main(monkeypatch, "--map-name", "mindmap", "2026-11-07")
    assert json.loads(capsys.readouterr().out) == {"kind": "mindmap", "date": "2026-11-07", "name": "2026-11-07 - Mindmap 2"}


def test_cli_refuses_book_notes_and_unknown_kinds(cfg, monkeypatch):
    for flag in ("--new-map", "--map-name"):
        for args in (("canvas", "book:Reading/x.md"), ("kanban", "2026-11-07")):
            with pytest.raises(SystemExit) as exit:
                run_main(monkeypatch, flag, *args)
            assert exit.value.code == 2


def test_the_index_lists_the_kinds_on_offer(cfg, monkeypatch, tmp_path):
    plugins(tmp_path, "obsidian-markmind")
    out = tmp_path / "cache/index.json"
    run_main(monkeypatch, "--index", str(out))
    assert json.loads(out.read_text())["mapKinds"] == ["mindmap", "canvas"]
