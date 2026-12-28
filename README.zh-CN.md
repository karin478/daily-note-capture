# daily-note-capture

[English](README.md) | **简体中文**

在 macOS 上任何地方按一下 **⌃Space**，就弹出一个浮窗，直接编辑 Obsidian 里今天的日报，打完再按一下（或 Esc）就收起，自动保存。不用切到 Obsidian，也不用等它启动。

- 浮窗里就是那篇日报的完整 markdown 文件，改的就是 vault 里的原文件。
- 编辑体验接近 Obsidian 的实时预览：标题、粗体、列表、待办、`[[双链]]`、`#标签`、图片都会渲染。
- 日报放在哪个文件夹、用什么模板、文件名是什么日期格式，都自动读取 Obsidian 的「日记」核心插件设置（或 Periodic Notes 插件），不用手填。
- 也能写年报：点顶部的「年」，切到今年的年报，一年一篇。
- 周记、月记同理：点「周」「月」，切到本周（从周一算起）、本月的那一篇。

安装请让你的 AI agent 照着 [INSTALL.md](INSTALL.zh-CN.md) 做，它会帮你找到 vault 和日报文件夹，并检查快捷键冲突。

## 使用

| 操作 | 按键 |
|---|---|
| 打开 / 收起浮窗 | **⌃Space**（可改，见下方「设置」） |
| 收起 | **Esc** |
| 前一天 / 后一天 | **⌘[** / **⌘]**（就是 P 右边那两个键；中文输入法下也能用），或点日期两边的 ‹ › |
| 日报 / 周记 / 月记 / 年报 | 点顶部的「日」「周」「月」「年」；‹ ›、⌘[ ⌘] 按当前模式换天、周、月或年 |
| 回到今天 / 本周 / 本月 / 今年 | 点顶部的「回到今天」（其他模式下是「回到本周」「回到本月」「回到今年」） |
| 插入当前时间 | **⌘T** |
| 打开画布或返回笔记 | 点「画布」或按 ⌘⇧C |
| 新建思维导图 / Canvas / Excalidraw | 点右上角的 **＋** |
| 放大 / 缩小 / 恢复 | **⌘=** / **⌘-** / **⌘0** |

- **自动保存**：停下打字一会儿就存进文件，收起浮窗时也会存。
- **光标位置**：再打开浮窗、或切回看过的日子，光标和滚动位置都停在你上次离开的地方。第一次打开某篇时，光标在末尾。
- **还没有的日报**：切到还没有日报的那天时，显示的是模板内容；你打下第一个字时才会真正创建文件。
- **年报**：点「年」时，那一年的年报如果还没有，会马上建好。之后用 ‹ › 翻到别的年份，只看不写的话不会建文件。点「日」回到你原来那一天。收起浮窗时停在年报上，下次打开显示的是今年的年报。
- **周记 / 月记**：点「周」「月」打开你当前那天所在的那一周、那个月。和日报一样，第一次保存时才建文件，只翻看不会留下空文件。周从周一开始，按 ISO 编号（`2026-W51`）。新建思维导图的 ＋ 只在日报和年报里有。
- **别处也改了同一篇**：如果这篇笔记同时在 Obsidian、别的设备或别的程序里被改了，浮窗保存时会按行把两边合在一起，你刚打的字不会丢。两边改的是不同的地方，就直接合并，提示「已和你刚写的合在一起」；改到了同一处，就两份都留着（你写的在前），提示你检查。
- **切换的那一下**：换到另一天、另一年或另一本书时，在新笔记出现之前编辑器是只读的，打的字不会落进你看不见的那篇。
- **链接和标签**：输入 `[[` 会补全笔记名，输入 `#` 会补全标签；点链接会在 Obsidian 里打开。
- **粘贴和拖入**：可以粘贴或拖入图片、文件，它们会存到 Obsidian 设置的附件位置；从网页复制的内容会转成 markdown。
- **窗口**：拖顶栏或底栏移动，拖边缘调大小；会记住位置和大小。浮窗出现在你正在用的那块屏幕上。
- **思维导图、Canvas、Excalidraw**：点右上角的「＋」，选一种，会弹出一个小框问名字：
  - 框里灰色的是默认名，跟着这篇日报走，比如 `2026-11-07 - Mindmap`、`2026-11-07 Canvas`、`2026-11-07 Excalidraw`；同一天再建会自动编号成 `… 2`、`… 3`，不会重名。什么都不填直接回车就用它。
  - 也可以输入自己的名字；名字已经被用了也会自动加编号。文件名里不能用、会弄坏链接的字符（`/ \ : * ? " < > | # ^ [ ]`）会换成空格。
  - 回车后会建一个空白的图，在光标那一行（有字时是下一行）插上 `![[…]]`，然后打开它接着画。Canvas 直接在浮窗中打开，思维导图和 Excalidraw 在 Obsidian 打开。一篇日报里可以加任意多个。
  - 思维导图要 [Markmind](https://github.com/MarkMindCkm/obsidian-markmind) 插件，Excalidraw 要 [Excalidraw](https://github.com/zsviczian/obsidian-excalidraw-plugin) 插件；vault 里没开的插件不会出现在菜单里，Canvas 一直都有。日报和年报里都能用。
- **命令行追加**：`.venv/bin/python capture.py "一句话"` 会把这句话加到今天日报的末尾。

## 画布

按 ⌃Space 调出浮窗，点「画布」或按 ⌘⇧C 打开自由画布。点「← 笔记」回到小窗。两种窗口各自记住大小和位置。

- **选择画布**　左栏「主题画布」只列画布，按未完成、已完成分组。点击名称在右侧打开。「＋」新建独立画布，右上「添加子画布」在当前画布放入口并进入下一层。也可以从菜单关联已有画布。双击缩略图进入，点顶部路径或返回箭头回到上层。
- **记录主题**　双击空白处或按 N，输入主题名后回车，在卡片里继续写 Markdown。双击标题或下方文件名改名，点正文直接编辑，按住拖动则移动卡片。点标题栏选中卡片。点外部或按 Esc 结束正文编辑。按 S 新建便签。点「讨论」继续写想法，正文底部用 `- [ ] ` 开头的行添加待办。
- **标记完成**　左栏的圆圈只切换这张画布的状态。卡片右上角只切换这个主题的状态。子画布的入口和左栏中对应的画布共用同一状态。子项和待办不会带动父项。顶栏「全部、未完成、已完成」只筛选当前画布的卡片，左侧的列表不变。
- **切换周期**　左栏点日、周、月、年，右侧整页切换到相应笔记。点「主题画布」返回刚才的层级和视野，或直接点任意画布名。选中文字再点「摘为主题」会把摘录和来源放入当前画布。没有选择时摘录光标所在行。
- **连接和整理**　拖卡片边缘的圆点连线，拖到空白处接出新主题。双击线写标签，拖动端点改接或断开。拖空白框选，Shift 点选增减，G 编组。拖选中卡片的边角调整大小，⌥ 拖动复制。普通滚动平移，⌘ 加滚轮缩放，⇧1 查看全部，⇧2 聚焦所选。⌘K 搜索画布名和已加载的主题。
- **待办**　`- [ ] ` 在正文任何位置、任何缩进层级都是可勾选的方框，编辑时也直接显示成方框，光标移进标记里才露出原文。
- **时间标签**　编辑时输入 `@`，再输入「周二」「下周三」「明天 15:00」「下午3点」「12/30」，回车插入。⌘T 插入现在的时间。文件里存的是 `@2026-12-29 15:00` 这样的普通文字，显示成「明天 周二 15:00」。未完成的待办过期后标红。日报里的同样文字也这样显示。
- **聚焦阅读**　编辑时按 ⇧⌘F，选中卡片时按 F（或 ⇧2），或点卡片右上角的放大按钮，卡片临时放大盖在画布上，直接就能写。再按 ⇧⌘F 占满整个屏幕。⌘ + 和 ⌘ − 调字号，⌘ 0 恢复。按 Esc、点「退出」或点卡片外面就退出，回到原来的视野和窗口大小。
- **不列出的文件夹**　名为 `Private`、`私密` 或 `_trash` 的文件夹不会出现在画布里，画布也不能读写其中的文件。
- **共用主题**　卡片「… → 引用到其他画布」让不同画布引用同一个主题，布局分别保存。移除入口只删除这张画布上的引用。点普通整篇 Markdown 引用的正文可编辑原文。外部引用在 Obsidian 改名，周期笔记用左栏编辑，协议文件、局部引用和媒体在原应用打开。

### 和 Obsidian 共用文件

画布使用笔记库中的 JSON Canvas 文件。面板的画布目录由 `canvas_folder` 指定，未设置时使用 `Canvas/`。总览首次编辑才创建。只有在空总览点「添加示例画布」并确认后才会添加 9 份主题笔记和 2 张子画布。插图是 Panel 的呈现效果。

新主题在画布目录的 `Panel Cards/` 内各有一个 `.md` 文件，标题取自文件名。已有的内嵌文字卡可继续在原处编辑，首次主动改名或跨画布引用才会变为独立文件。重名的新文件自动编号。在已登记的 Obsidian 笔记库中，Panel 通过 [Obsidian CLI](https://obsidian.md/help/cli) 改名。启用 Obsidian 的自动更新内部链接，或在提示时确认更新。

主题完成状态写在文件属性 `status`，值为「未完成」或「已完成」。原有 `status` 已作他用时采用 `panel_status`。旧的内嵌卡和外部引用的状态保存在该画布节点的 `panelDone` 中。画布的完成状态单独保存在画布目录的 `.panel-status.json`，备份或迁移时一并保留。Obsidian 原生界面不显示 Panel 的状态按钮。

顶栏外跳按钮可打开同一份画布。输入停顿或结束编辑会自动保存，面板空闲时会检查外部修改。等一边保存后再在另一边编辑。不同节点或不同字段的修改会尝试合并。遇到同一处冲突时，用「处理 → 另存为副本」保留本地内容，或解决文件问题后重试保存。

## 设置

大多数人不需要设置。想改的话，写在 `~/.config/daily-note-capture/config.json` 里，每一项都可以省略：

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

| 键 | 作用 | 不写时 |
|---|---|---|
| `vault` | vault 文件夹的完整路径 | Obsidian 只登记了一个 vault 时自动用它；有多个时必须写 |
| `folder` | 日报文件夹，相对 vault | 读 Obsidian「日记」设置里的「新文件存放位置」 |
| `template` | 模板文件，相对 vault，`.md` 可省略 | 读「日记」设置里的「模板文件位置」 |
| `format` | 文件名的日期格式，支持 `YYYY YY MM M DD D`、`/` 分子文件夹、`[文字]` | 读「日记」设置里的「日期格式」，再没有就用 `YYYY-MM-DD` |
| `year_folder` | 年报文件夹，相对 vault | 开了 Periodic Notes 的 Yearly 时读它的设置（文件夹留空就是 vault 根目录）；没开就和日报放在一起 |
| `year_template` | 年报模板 | 读 Periodic Notes Yearly 的模板，没有就是空白 |
| `year_format` | 年报文件名格式 | 读 Periodic Notes Yearly 的格式，再没有就用 `YYYY`，即 `2026.md` |
| `week_folder` / `week_template` / `week_format` | 周记的文件夹、模板、文件名格式 | 读 Periodic Notes Weekly 的设置；格式默认 `gggg-[W]ww`，即 `2026-W51.md` |
| `month_folder` / `month_template` / `month_format` | 月记的文件夹、模板、文件名格式 | 读 Periodic Notes Monthly 的设置；格式默认 `YYYY-MM`，即 `2026-12.md` |
| `mindmap_folder` | 「＋」新建的思维导图放在哪，相对 vault | vault 根目录 |
| `canvas_folder` | 「＋」新建的 Canvas 放在哪，相对 vault | vault 根目录 |
| `excalidraw_folder` | 「＋」新建的 Excalidraw 放在哪，相对 vault | Excalidraw 插件设置里的文件夹，没有就是 vault 根目录 |
| `hotkey` | 浮窗快捷键，如 `cmd+shift+n`、`⌥Space` | `ctrl+space` |

模板里的 `{{date}}`、`{{date:YYYY年M月D日}}`、`{{title}}` 会被填上；Templater 的 `<% %>` 语法不支持，会原样保留。

改了设置之后，运行 `.venv/bin/python capture.py --doctor` 确认读到的路径，再在 Hammerspoon 菜单里选 **Reload Config**。

## 书模式（可选）

给读书用的：在浮窗里搜任何一本书，点一下，浮窗就变成这本书的笔记，边读边写（或者开着语音输入一直说）。配置里有 `books` 一段时，顶部才会多出「书」按钮。

```json
{
  "books": {
    "folder": "Reading/Books",
    "sources": [
      { "path": "Reading/data/douban-read.json", "kind": "douban", "label": "读过" },
      { "path": "Reading/data/douban-wish.json", "kind": "douban", "label": "想读" },
      { "path": "Reading/data/weread.json", "kind": "weread", "label": "微信读书" }
    ],
    "template": "Templates/Book"
  }
}
```

| 键 | 作用 | 不写时 |
|---|---|---|
| `folder` | 书籍笔记放在哪个文件夹，相对 vault（必填） | — |
| `sources` | 书单文件，相对 vault 或绝对路径。`kind` 是 `douban`（字段 `douban_id title author cover_url wish_date`）或 `weread`（字段 `bookId title author cover lastReadUpdate`）。同一本书在几个书单里都有时，排在前面的书单优先 | 没有书单，只有已有的书籍笔记和豆瓣搜索 |
| `template` | 新书笔记的模板 | 一个简单的模板：书名、作者、封面、豆瓣链接，加上下面的段落 |
| `section` | 写想法的那一段的标题 | `边读边想` |
| `cover_folder` | 封面存在书籍文件夹下的哪个子文件夹 | `封面` |
| `douban_search` | 搜索时要不要同时搜豆瓣 | `true` |
| `plan` | 书架上方显示的阅读计划：`{"command": ["python3", "~/my_plan.py"]}`，约定见下面「阅读计划」 | 不显示 |

模板里可以用 `{{title}}`、`{{author}}`、`{{cover}}`、`{{douban_id}}`、`{{douban_url}}`、`{{section}}`、`{{date}}`。

- 在 frontmatter 里，它们会被填成可以直接用的值：需要时自动加引号，没有值时是 `null`。所以模板里**不要自己加引号**，写 `title: {{title}}`、`cover: {{cover}}` 就行。
- 在正文里，`{{title}}` 和 `{{author}}` 是原样的文字，没有作者时是空的。

- **书架**：最上面是打开过的书，最近的在前；下面是所有书。封面边滚动边下载，缓存在 `~/Library/Caches/daily-note-capture/covers/`。
- **搜索**：按书名、作者和笔记里的字搜，打开过的书排在前面。停下打字一会儿，下面会出现「豆瓣搜索」，书单里没有的书也能搜到、能打开。回车打开第一本。
- **同一本书**：书名和作者都相同就算同一本书，不同版本合成一本。
- **打开一本书**：浮窗变成这本书的笔记，光标停在「边读边想」里今天的日期下面。今天第一次打开时，日期会自动加上去。
- **没写字不建文件**：还没有笔记的书，打开后显示的是模板；打下第一个字时才会真正建文件，同时把封面复制进 vault。只看不写的话，什么文件都不会留下。
- 顶部的「← 书架」回到书架，「在 Obsidian 打开」在 Obsidian 里打开这篇笔记（笔记建好之后才会出现）。

### 阅读计划（可选）

书架上方可以显示一份分期的阅读计划：每期几本书，可以翻看前后各期。计划由你自己的脚本管理，浮窗只负责显示和点按钮。

- 浮窗调用 `command show`，点按钮时调用 `command <动作> <参数…>`。脚本把结果打印成 JSON，出错时退出码不为 0，并把原因写到 stderr，浮窗会显示出来。
- JSON 是 `{"current": 期号, "periods": [...]}`。每期包括：
  - `no`：期号。
  - `label`：标题，例如「第 2 期 · 草稿」。
  - `books`：这期的书。每本书有 `doubanId`、`badge`（封面左上角的角标）、`status`（书名下面的一行字）、`line`（这本书在这期里的位置，换书时传回脚本），还可以带 `title`、`author`、`coverUrl`，书单里没有这本书时用这些显示。
  - `actions`：这期有哪些按钮。`roll` 显示「🎲 再摇」，调用 `roll <期号>`；`start` 显示「开始这一期」，点两次确认，调用 `start <期号>`。
  - `bookActions`：每本书下面有哪些按钮。`swap` 显示「换一本」，调用 `swap <期号> <line>`；`unavailable` 显示「没资源」，调用 `swap <期号> <line> --unavailable`。
- 点封面打开这本书的笔记，点「豆瓣」打开它的豆瓣页面。

## 开发

- 结构：
  - `hammerspoon/`：窗口和快捷键（Lua）。
  - `popup/src/`：编辑器（CodeMirror 6）。
  - `capture.py`、`settings.py`、`vault.py`：读写日报（只用 Python 标准库）。
  - `books.py`：书模式的书目、书籍笔记、封面和豆瓣搜索。
  - `maps.py`：「＋」新建的思维导图、Canvas 和 Excalidraw。
- 改了 `popup/src/` 之后要运行 `npm install && npm run build`。打包好的 `popup/editor.bundle.js` 已经提交在仓库里，所以只是使用的话不需要 Node。
- 测试：`.venv/bin/python -m pip install pytest && .venv/bin/python -m pytest`，`npm run test:js`，`npm run test:lua`（需要 `luajit`）。

画布测试用 Playwright 和 Chromium。运行 `npm run build` 后，依次运行以下命令。第一组使用内存数据，后两组通过临时测试库和实际的 Python 读写程序验证保存、嵌套、改名和恢复，不读写个人笔记。

```sh
node tests/canvas_interactions.cjs
node tests/canvas_workspace.cjs
node tests/canvas_workspace.cjs --recovery
```

## License

MIT
