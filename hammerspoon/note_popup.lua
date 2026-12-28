-- Floating note panel: edits a whole daily note in place, autosaved.
-- The webview is created once and only shown/hidden; file reads and writes run as background
-- tasks so the hotkey never waits on them.
local M = {}

local HOME = os.getenv("HOME")
-- The repo this file sits in, wherever it was cloned.
local ROOT = debug.getinfo(1, "S").source:match("^@(.*)/hammerspoon/[^/]*$")
local CONFIG = HOME .. "/.config/daily-note-capture/config.json"
local PYTHON = ROOT .. "/.venv/bin/python"
local SCRIPT = ROOT .. "/capture.py"
local PAGE = "file://" .. ROOT:gsub(" ", "%%20") .. "/popup/index.html"
local WIDTH, HEIGHT = 560, 680
local MIN_W, MIN_H = 360, 260
local FRAME_KEY = "notePopup.frame"
local CANVAS_FRAME_KEY = "notePopup.canvasFrame"
local wide = false
local full = false -- a card is being read on the whole screen; the remembered size stays as it was
local ZOOM_KEY = "notePopup.zoom"
local CACHE = HOME .. "/Library/Caches/daily-note-capture"
local INDEX_FILE = CACHE .. "/index.json"
local BOOKS_FILE = CACHE .. "/books.json"
local RECENT_KEY = "notePopup.recentBooks"
local MAX_RECENT = 200

local panel, previousApp, mouseTimer, index, indexData, indexedAt, booksData, booksAt
local visible, focused = false, false
local placement = require("placement")
local hotkey = require("hotkey")

local function js(fn, arg)
  panel:evaluateJavaScript(string.format("%s(%s)", fn, arg or ""))
end

local function run(args, callback, input)
  local task = hs.task.new(PYTHON, function(code, out, err) callback(code, out, err) end, args)
  if input then task:setInput(input) end
  task:start()
end

-- `day` is YYYY-MM-DD, or YYYY for a year note; `create` makes the note now instead of on first save.
local function load(day, create)
  run({ SCRIPT, "--get", day, create and "--create" or nil }, function(code, out, err)
    if code == 0 then
      js("loadNote", out)
      js("setZoom", tostring(hs.settings.get(ZOOM_KEY) or 1))
    else
      hs.alert.show("✗ 读取日报失败：" .. (err or ""), 5)
      js("loadFailed", hs.json.encode({ err or "" }):sub(2, -2)) -- the page stays on the note it has
    end
  end)
end

-- The page always gets the last index right away; it is rebuilt at most once a minute.
local function refreshIndex()
  if indexData then js("setIndex", indexData) end
  if indexedAt and os.time() - indexedAt < 60 then return end
  indexedAt = os.time()
  -- The index (hundreds of KB) goes through a file; hs.task pipes don't carry that much intact.
  run({ SCRIPT, "--index", INDEX_FILE }, function(code)
    local f = code == 0 and io.open(INDEX_FILE, "r")
    if not f then return end
    local data = f:read("a")
    f:close()
    local decoded = hs.json.decode(data)
    if decoded then
      index, indexData = decoded, data
      js("setIndex", data)
    end
  end)
end

-- 书 mode: the catalog, like the index, comes from the last build at once and is rebuilt at most once a
-- minute. Without a books section in the config --books fails and the 书 button stays hidden.
local function readFile(path, remove)
  local f = io.open(path, "r")
  if not f then return nil end
  local data = f:read("a")
  f:close()
  if remove then os.remove(path) end
  return data
end

local function sendRecents()
  js("setRecents", hs.json.encode(hs.settings.get(RECENT_KEY) or {}))
end

local function refreshBooks()
  if booksData then
    js("setBooks", booksData)
    sendRecents()
  end
  if booksAt and os.time() - booksAt < 60 then return end
  booksAt = os.time()
  run({ SCRIPT, "--books", BOOKS_FILE }, function(code)
    local data = code == 0 and readFile(BOOKS_FILE)
    if data then
      booksData = data
      js("setBooks", data)
      sendRecents()
    end
  end)
end

-- When each book was last opened; only the latest MAX_RECENT are kept.
local function remember(key)
  local recent = hs.settings.get(RECENT_KEY) or {}
  recent[key] = os.time()
  local keys = {}
  for k in pairs(recent) do keys[#keys + 1] = k end
  if #keys > MAX_RECENT then
    table.sort(keys, function(a, b) return recent[a] > recent[b] end)
    for i = MAX_RECENT + 1, #keys do recent[keys[i]] = nil end
  end
  hs.settings.set(RECENT_KEY, recent)
end

local function openBook(msg)
  local book = msg.book or {}
  if book.key then remember(book.key) end
  run({ SCRIPT, "--book-open" }, function(code, out, err)
    if code == 0 then js("loadBook", out)
    else
      hs.alert.show("✗ 打开书失败：" .. (err or ""), 5)
      js("loadFailed", hs.json.encode({ err or "" }):sub(2, -2))
    end
  end, hs.json.encode(book))
end

local function covers(msg)
  local file = string.format("%s/covers-%d-%d.json", CACHE, os.time(), math.random(1000000))
  run({ SCRIPT, "--covers", file }, function(code)
    js("coversLoaded", code == 0 and readFile(file, true) or "{}")
  end, hs.json.encode(msg.items or {}))
end

local function doubanSearch(msg)
  run({ SCRIPT, "--douban-search", msg.q or "" }, function(code, out)
    js("doubanResults", code == 0 and out or hs.json.encode({ q = msg.q, error = true }))
  end)
end

-- The reading plan above the shelf: the panel's arguments go to capture.py --plan through stdin, its JSON comes back.
local function plan(msg)
  run({ SCRIPT, "--plan" }, function(code, out, err)
    if code == 0 then
      js("setPlan", out)
    else
      js("planError", hs.json.encode({ (err or ""):gsub("%s+$", "") }):sub(2, -2))
    end
  end, hs.json.encode({ args = msg.args or { "show" } }))
end

local function save(msg)
  -- a book's note names its cover to copy in, until the copy is made.
  -- The note goes through stdin: hs.task arguments come out with accented letters decomposed (ş -> s + ̧),
  -- so a note holding one would never equal its base and every save would be a conflict.
  local note = hs.json.encode({ base = msg.base, body = msg.body, coverSrc = msg.coverSrc, coverRel = msg.coverRel })
  run({ SCRIPT, "--set", msg.date }, function(code, out, err)
    if code == 0 then
      js("saved", out)
    elseif code == 3 then
      js("conflict", out)
    else
      js("saveFailed", hs.json.encode({ err or "" }):sub(2, -2))
    end
  end, note)
end

-- ＋ in the header: the name a new one gets by default, for the name box.
local function mapName(msg)
  run({ SCRIPT, "--map-name", msg.kind or "", msg.date or "" }, function(code, out)
    if code == 0 then js("mapName", out) end
  end)
end

-- Creating it: the page links the new file into the note, then asks to open it in Obsidian.
local function newMap(msg)
  run({ SCRIPT, "--new-map", msg.kind or "", msg.date or "", msg.name or "" }, function(code, out, err)
    if code == 0 then js("mapCreated", out)
    else js("mapFailed", hs.json.encode({ err or "" }):sub(2, -2)) end
  end)
end

local function attach(msg)
  run({ SCRIPT, "--attach", msg.name or "", msg.ext or "png" }, function(code, out, err)
    if code == 0 then
      local saved = hs.json.decode(out)
      saved.id = msg.id
      js("attached", hs.json.encode(saved))
    else
      js("attachFailed", hs.json.encode({ "附件保存失败 " .. (err or "") }):sub(2, -2))
    end
  end, msg.data)
end

-- Keep the original JSON string across the bridge. In particular, Lua tables
-- cannot distinguish [] from {}, and neither the document nor its base fits
-- reliably through hs.task's pipes. Each call owns a private scratch directory.
local canvasJobs = {}

local function canvasRequest(msg)
  local id = msg.id
  if type(id) ~= "number" or id < 0 or id > 9007199254740991 or id % 1 ~= 0 then return end
  local job = {}
  local function cleanup()
    if job.dir then
      os.remove(job.dir .. "/request.json")
      os.remove(job.dir .. "/response.json")
      os.remove(job.dir .. "/response.tmp")
      hs.fs.rmdir(job.dir)
    end
  end
  local function finish(raw, problem)
    cleanup()
    if not canvasJobs[job] then return end
    canvasJobs[job] = nil
    if job.timer then job.timer:stop() end
    local ok, parsed = pcall(hs.json.decode, raw or "")
    local result
    if not problem and ok and type(parsed) == "table" then
      -- Quote the data as a string. JSON.parse also treats __proto__ as
      -- ordinary user data, unlike evaluating an object literal.
      result = "JSON.parse(" .. hs.json.encode({raw}):sub(2, -2) .. ")"
    else
      result = hs.json.encode({error = problem or "画布没有返回有效数据，请重试"})
    end
    js("canvasReply", string.format("%.0f,", id) .. result)
  end
  canvasJobs[job] = true
  local ok = pcall(function()
    local args, output
    if msg.action == "canvasAttach" then
      args = {SCRIPT, "--attach", msg.name or "", msg.ext or "png"}
    else
      if type(msg.payload) ~= "string" then return finish(nil, "画布请求内容无效") end
      local dir = hs.fs.temporaryDirectory():gsub("/$", "") .. "/daily-note-capture-" .. hs.host.uuid()
      assert(hs.fs.mkdir(dir))
      job.dir = dir
      local input = dir .. "/request.json"
      output = dir .. "/response.json"
      local file = assert(io.open(input, "wb"))
      local written = file:write(msg.payload)
      assert(file:close() and written)
      args = {SCRIPT, "--canvas", input, output}
    end
    job.task = assert(hs.task.new(PYTHON, function(code, out, err)
      if not canvasJobs[job] then cleanup(); return end
      if code ~= 0 then
        local reason = (err or ""):match("([^\n]+)\n*$")
        return finish(nil, (output and "画布操作失败" or "附件保存失败") .. (reason and "：" .. reason or ""))
      end
      if output then
        local readOK, raw = pcall(readFile, output)
        finish(readOK and raw or nil)
      else
        finish(out)
      end
    end, args))
    if not output then job.task:setInput(assert(msg.data)) end
    job.timer = hs.timer.doAfter(30, function()
      if not canvasJobs[job] then return end
      pcall(function() job.task:terminate() end)
      finish(nil, "画布操作超时，请先检查文件再重试")
    end)
    assert(job.task:start())
  end)
  if not ok then finish(nil, "画布任务未能启动，请检查临时目录和 Python 环境") end
end

---------------------------------------------------------------------------------------------
-- Window: show/hide, drag, resize, open links.

local function hide(returnFocus)
  if not visible then return end
  visible, focused = false, false
  js("flush")
  panel:hide()
  full = false -- the next show() goes back to the remembered size
  -- _activate skips activate()'s Accessibility lookups, which stall for seconds without that permission
  if returnFocus ~= false and previousApp then previousApp:_activate(false) end
end

local function focusPanel()
  hs.focus() -- no panel:hswindow() here: it walks every window on screen and costs ~1.6s
  js("focusEditor")
end

local function rect(f) return { x = f.x, y = f.y, w = f.w, h = f.h } end

-- The size and spot you last left it at, carried over to `screen`.
local function frameOn(screen)
  if full then return screen:frame() end
  local screens = {}
  for _, s in ipairs(hs.screen.allScreens()) do screens[#screens + 1] = rect(s:frame()) end
  local size = wide and { w = 1160, h = 790 } or { w = WIDTH, h = HEIGHT }
  local f = placement.place(hs.settings.get(wide and CANVAS_FRAME_KEY or FRAME_KEY), screens, rect(screen:frame()), size)
  return hs.geometry.rect(f.x, f.y, f.w, f.h)
end

-- mainScreen is the screen holding the focused window, so ask before the panel takes focus.
local function moveToWorkingScreen()
  local screen = hs.screen.mainScreen()
  if not hs.geometry(panel:frame()).center:inside(screen:frame()) then panel:frame(frameOn(screen)) end
end

local function show()
  previousApp = hs.application.frontmostApplication()
  panel:frame(frameOn(hs.screen.mainScreen()))
  visible = true
  panel:show()
  focusPanel()
  js("reopen") -- the page asks for today's note, or this year's, or the book or shelf it was on
  refreshIndex()
  refreshBooks()
end

local function saveFrame()
  if full then return end
  local f = panel:frame()
  hs.settings.set(wide and CANVAS_FRAME_KEY or FRAME_KEY, rect(f))
end

local function canvasFrame(msg)
  if type(msg.wide) ~= "boolean" or msg.wide == wide then return end
  if mouseTimer then mouseTimer:stop(); mouseTimer = nil end
  local screen = hs.screen.find(panel:frame()) or hs.screen.mainScreen()
  saveFrame()
  wide, full = msg.wide, false
  panel:frame(frameOn(screen))
end

local function canvasFull(msg)
  if type(msg.full) ~= "boolean" or msg.full == full or not wide then return end
  if mouseTimer then mouseTimer:stop(); mouseTimer = nil end
  local screen = hs.screen.find(panel:frame()) or hs.screen.mainScreen()
  saveFrame()
  full = msg.full
  panel:frame(frameOn(screen))
end

-- Follow the mouse until the left button is released. Polling avoids hs.eventtap, which
-- needs Accessibility permission.
local function followMouse(apply)
  if full then return end
  if mouseTimer then mouseTimer:stop() end
  local start, origin = hs.mouse.absolutePosition(), panel:frame()
  mouseTimer = hs.timer.doEvery(1 / 120, function()
    local mouse = hs.mouse.absolutePosition()
    apply(origin, mouse.x - start.x, mouse.y - start.y)
    if not hs.mouse.getButtons().left then
      mouseTimer:stop()
      mouseTimer = nil
      saveFrame()
    end
  end)
end

local function drag()
  followMouse(function(o, dx, dy) panel:topLeft({ x = o.x + dx, y = o.y + dy }) end)
end

local function resize(edge)
  followMouse(function(o, dx, dy)
    local x, w, h = o.x, o.w, o.h
    if edge:find("r") then w = math.max(MIN_W, o.w + dx) end
    if edge:find("b") then h = math.max(MIN_H, o.h + dy) end
    if edge:find("l") then
      w = math.max(MIN_W, o.w - dx)
      x = o.x + o.w - w
    end
    panel:frame({ x = x, y = o.y, w = w, h = h })
  end)
end

local function open(msg)
  local url = msg.url
  -- the index may still be building after a reload: a new mind map / canvas says its vault itself
  local vault = (index and index.vaultName) or msg.vault
  if not url and msg.target and vault then
    url = "obsidian://open?vault=" .. hs.http.encodeForQuery(vault) .. "&file=" .. hs.http.encodeForQuery(msg.target)
  end
  if msg.notice then hs.alert.show(msg.notice, 4) end
  if url then
    hide(false)
    -- a file made a moment ago: Obsidian only opens it once it has noticed the file
    if msg.fresh then hs.timer.doAfter(0.6, function() hs.urlevent.openURL(url) end)
    else hs.urlevent.openURL(url) end
  end
end

local handlers = {
  canvas = canvasRequest,
  canvasAttach = canvasRequest,
  canvasFrame = canvasFrame,
  canvasFull = canvasFull,
  save = save,
  hide = function() hide() end,
  drag = drag,
  resize = function(msg) resize(msg.edge or "rb") end,
  load = function(msg) load(msg.date, msg.create) end,
  attach = attach,
  newMap = newMap,
  mapName = mapName,
  open = open,
  openBook = openBook,
  covers = covers,
  doubanSearch = doubanSearch,
  plan = plan,
  zoom = function(msg) hs.settings.set(ZOOM_KEY, msg.level) end,
  focus = function(msg) focused = msg.focused and visible end,
}

local function create()
  local controller = hs.webview.usercontent.new("note")
  controller:setCallback(function(msg)
    local body = msg.body or {}
    local handler = handlers[body.action]
    if handler then handler(body) end
  end)
  panel = hs.webview.new(frameOn(hs.screen.mainScreen()), {}, controller)
    :windowStyle({ "borderless" })
    :transparent(true)
    :shadow(true)
    :allowTextEntry(true)
    :level(hs.drawing.windowLevels.floating)
    :closeOnEscape(false)
    :deleteOnClose(false)
    :url(PAGE)
end

-- Hidden: open it. Open but you are working elsewhere: bring it to that screen. In use: close it.
function M.toggle()
  if not visible then
    show()
  elseif not focused then
    previousApp = hs.application.frontmostApplication()
    moveToWorkingScreen()
    focusPanel()
  else
    hide()
  end
end

-- With no arguments the shortcut comes from "hotkey" in the config file, else ctrl+space.
function M.start(mods, key)
  if not mods then
    local shortcut = hotkey.parse((hs.json.read(CONFIG) or {}).hotkey)
    mods, key = shortcut.mods, shortcut.key
  end
  create()
  M.hotkey = hs.hotkey.bind(mods, key, M.toggle)
end

M._panel = function() return panel end

return M
