"""Where the daily notes live, found the way Obsidian itself would find them.

The vault comes from the config file, or else from Obsidian's own list of vaults when it knows
exactly one. The daily-note folder, template and date format come from the vault's Daily notes
(or Periodic Notes) settings; the config file can override each of them. Year notes follow
Periodic Notes' yearly settings when that is on, else sit beside the daily notes as YYYY.md; week and
month notes likewise follow its weekly and monthly settings (gggg-[W]ww and YYYY-MM by default).
Weeks start on Monday and are numbered as in ISO 8601.
"""
from __future__ import annotations

import json
import re
from dataclasses import dataclass, field
from datetime import date
from pathlib import Path

CONFIG = Path.home() / ".config/daily-note-capture/config.json"
OBSIDIAN = Path.home() / "Library/Application Support/obsidian/obsidian.json"
DEFAULT_FORMAT = "YYYY-MM-DD"
YEAR_FORMAT = "YYYY"
WEEK_FORMAT = "gggg-[W]ww"
MONTH_FORMAT = "YYYY-MM"

TOKEN = re.compile(r"\[([^\]]*)\]|([A-Za-z])\2*|.", re.S)
PLACEHOLDER = re.compile(r"\{\{(date|title)(?::([^}]*))?\}\}")


class SetupError(Exception):
    pass


def format_date(fmt, day):
    """The part of moment.js formatting periodic notes need: YYYY YY MM M DD D, the week's year and number
    gggg GGGG ww WW w W (weeks from Monday, ISO numbering), and [literal]."""
    week_year, week, _ = day.isocalendar()
    values = {"YYYY": f"{day.year:04d}", "YY": f"{day.year % 100:02d}", "MM": f"{day.month:02d}",
              "M": str(day.month), "DD": f"{day.day:02d}", "D": str(day.day),
              "gggg": f"{week_year:04d}", "GGGG": f"{week_year:04d}", "ww": f"{week:02d}", "WW": f"{week:02d}",
              "w": str(week), "W": str(week)}
    out = []
    for m in TOKEN.finditer(fmt):
        literal, letter = m.group(1), m.group(2)
        if literal is not None:
            out.append(literal)
        elif letter:
            if m.group(0) not in values:
                raise SetupError(f"日期格式里的 {m.group(0)} 还不支持（格式：{fmt}），只支持 YYYY YY MM M DD D gggg ww")
            out.append(values[m.group(0)])
        else:
            out.append(m.group(0))
    return "".join(out)


def render_template(text, day, title, date_format=DEFAULT_FORMAT):
    """Fill Obsidian's core template placeholders {{date}}, {{date:FORMAT}} and {{title}}."""
    def fill(m):
        try:
            return title if m.group(1) == "title" else format_date(m.group(2) or date_format, day)
        except SetupError:
            return m.group(0)
    return PLACEHOLDER.sub(fill, text)


def _read_json(path):
    try:
        return json.loads(Path(path).read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None


def _md(vault, name):
    if not name:
        return None
    name = name.strip("/")
    return vault / (name if name.endswith(".md") else name + ".md")


@dataclass
class BookSource:
    path: Path
    kind: str  # "douban" or "weread": how its fields are read
    label: str


@dataclass
class BooksConfig:
    folder: Path
    sources: list = field(default_factory=list)
    douban_search: bool = True
    template: Path | None = None
    section: str = "边读边想"
    cover_folder: str = "封面"
    plan_command: list | None = None  # a reading plan shown above the shelf: argv run as `<argv> show` etc.


@dataclass
class Settings:
    vault: Path
    diary: Path
    template: Path | None
    format: str
    config: dict = field(default_factory=dict)
    years: Path | None = None  # None: beside the daily notes
    year_template: Path | None = None
    year_format: str = YEAR_FORMAT
    weeks: Path | None = None  # None: beside the daily notes
    week_template: Path | None = None
    week_format: str = WEEK_FORMAT
    months: Path | None = None
    month_template: Path | None = None
    month_format: str = MONTH_FORMAT
    books: BooksConfig | None = None  # None: no 书 mode

    def note_path(self, day):
        return self.diary / (format_date(self.format, day) + ".md")

    def template_text(self, day):
        if not self.template or not self.template.is_file():
            return ""
        title = self.note_path(day).stem
        return render_template(self.template.read_text(encoding="utf-8"), day, title)

    def year_path(self, year):
        return (self.years or self.diary) / (format_date(self.year_format, date(year, 1, 1)) + ".md")

    def year_template_text(self, year):
        if not self.year_template or not self.year_template.is_file():
            return ""
        title = self.year_path(year).stem
        return render_template(self.year_template.read_text(encoding="utf-8"), date(year, 1, 1), title, self.year_format)

    def _period(self, folder, fmt, day):
        return (folder or self.diary) / (format_date(fmt, day) + ".md")

    def _period_template(self, template, path, day, fmt):
        if not template or not template.is_file():
            return ""
        return render_template(template.read_text(encoding="utf-8"), day, path.stem, fmt)

    def week_path(self, year, week):  # by the week's year and number, which name its Monday
        return self._period(self.weeks, self.week_format, date.fromisocalendar(year, week, 1))

    def week_template_text(self, year, week):
        monday = date.fromisocalendar(year, week, 1)
        return self._period_template(self.week_template, self.week_path(year, week), monday, self.week_format)

    def month_path(self, year, month):
        return self._period(self.months, self.month_format, date(year, month, 1))

    def month_template_text(self, year, month):
        return self._period_template(self.month_template, self.month_path(year, month), date(year, month, 1), self.month_format)


def _find_vault(config, obsidian_json):
    if config.get("vault"):
        vault = Path(config["vault"]).expanduser()
        if not vault.is_dir():
            raise SetupError(f"配置里的 vault 不存在：{vault}")
        return vault
    known = (_read_json(obsidian_json) or {}).get("vaults", {})
    paths = [Path(v["path"]) for v in known.values() if v.get("path") and Path(v["path"]).is_dir()]
    if len(paths) == 1:
        return paths[0]
    if not paths:
        raise SetupError(f"找不到 Obsidian vault。请在 {CONFIG} 里写上 {{\"vault\": \"/path/to/vault\"}}")
    listed = "\n".join(f"  {p}" for p in paths)
    raise SetupError(f"Obsidian 里有多个 vault，请在 {CONFIG} 里写上要用哪个，例如 {{\"vault\": \"{paths[0]}\"}}：\n{listed}")


def _daily_settings(vault):
    core = _read_json(vault / ".obsidian/daily-notes.json") or {}
    if any(core.get(k) for k in ("folder", "template", "format")):
        return core
    periodic = (_read_json(vault / ".obsidian/plugins/periodic-notes/data.json") or {}).get("daily") or {}
    if periodic.get("enabled"):
        return periodic
    return core


def _period_settings(vault, config, section, prefix):
    """Periodic Notes' settings for yearly / weekly / monthly notes when on, overridden by year_* / week_* / month_*."""
    periodic = (_read_json(vault / ".obsidian/plugins/periodic-notes/data.json") or {}).get(section) or {}
    found = dict(periodic) if periodic.get("enabled") else {}
    found.update({k: config[prefix + k] for k in ("folder", "template", "format") if prefix + k in config})
    return found


def _place(settings, vault, found, name, default_format):
    """Set <name>s, <name>_template and <name>_format from one kind's settings."""
    if "folder" in found:  # an empty folder is the vault root, as in Periodic Notes
        folder = (found["folder"] or "").strip("/")
        setattr(settings, name + "s", vault / folder if folder else vault)
    setattr(settings, name + "_template", _md(vault, found.get("template")))
    setattr(settings, name + "_format", found.get("format") or default_format)


BOOK_KINDS = ("douban", "weread")


def _books(vault, books):
    """Book mode is on only when the config has a "books" section."""
    if not books.get("folder"):
        raise SetupError(f"书模式的配置缺少 folder（书籍笔记文件夹）：{CONFIG}")
    sources = []
    for source in books.get("sources") or []:
        if source.get("kind") not in BOOK_KINDS:
            raise SetupError(f"书目来源的 kind 不认识：{source.get('kind')}（只支持 {' / '.join(BOOK_KINDS)}）")
        sources.append(BookSource(vault / Path(source["path"]).expanduser(), source["kind"], source.get("label") or ""))
    command = (books.get("plan") or {}).get("command")
    if command is not None and not (isinstance(command, list) and command and all(isinstance(w, str) for w in command)):
        raise SetupError(f"书模式的 plan.command 要写成命令和参数的列表，如 [\"python3\", \"plan.py\"]：{CONFIG}")
    return BooksConfig(folder=vault / books["folder"].strip("/"), sources=sources,
                       douban_search=books.get("douban_search", True), template=_md(vault, books.get("template")),
                       section=books.get("section") or "边读边想", cover_folder=books.get("cover_folder") or "封面",
                       plan_command=[str(Path(w).expanduser()) if w.startswith("~") else w for w in command]
                       if command else None)


def load(config_path=CONFIG, obsidian_json=OBSIDIAN):
    config = _read_json(config_path) or {}
    vault = _find_vault(config, obsidian_json)
    daily = {**_daily_settings(vault), **{k: config[k] for k in ("folder", "template", "format") if k in config}}
    folder = (daily.get("folder") or "").strip("/")
    settings = Settings(vault=vault, diary=vault / folder if folder else vault,
                        template=_md(vault, daily.get("template")),
                        format=daily.get("format") or DEFAULT_FORMAT, config=config)
    for section, name, default_format in (("yearly", "year", YEAR_FORMAT), ("weekly", "week", WEEK_FORMAT),
                                          ("monthly", "month", MONTH_FORMAT)):
        _place(settings, vault, _period_settings(vault, config, section, name + "_"), name, default_format)
    if config.get("books"):
        settings.books = _books(vault, config["books"])
    format_date(settings.format, date.today())  # an unsupported format fails here, not on first save
    return settings
