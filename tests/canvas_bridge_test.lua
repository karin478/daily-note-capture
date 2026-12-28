-- Exercise the actual webview message handlers without starting Hammerspoon or touching a vault.
package.path = "./hammerspoon/?.lua;" .. package.path
local post, frame, timer, failStart, serial = nil, nil, nil, false, 0
local saved, files, folders, jobs, calls = {}, {}, {}, {}, {}
local screen = { frame = function() return { x = 0, y = 30, w = 1500, h = 900 } end }
local function noOp(self) return self end
local webview = {
  windowStyle = noOp, transparent = noOp, shadow = noOp, allowTextEntry = noOp, level = noOp,
  closeOnEscape = noOp, deleteOnClose = noOp, url = noOp, show = noOp, hide = noOp,
  evaluateJavaScript = function(_, js) calls[#calls+1] = js end,
  frame = function(_, f) frame = f or frame; return frame end,
}
local controller = { setCallback = function(_, cb)
  post = function(body) cb({ body = body }) end
end }
local function mockTask(_, cb, args)
  local t = { done = cb, args = args }
  function t:start()
    if failStart then return false end
    jobs[#jobs+1] = self
    return self
  end
  function t:setInput(input) self.input = input; return self end
  function t:terminate() self.killed = true end
  return t
end
local function mockTimer(_, cb)
  timer = { fire = cb, stop = function(t) t.stopped = true end }
  return timer
end
local function quote(s)
  return '"' .. s:gsub('\\', '\\\\'):gsub('"', '\\"'):gsub('\n','\\n') .. '"'
end
hs = {
  task = { new = mockTask },
  screen = { mainScreen = function() return screen end, find = function() return screen end,
    allScreens = function() return {screen} end },
  webview = { usercontent = { new = function() return controller end },
    new = function(f) frame = f; return webview end },
  settings = { get = function(k) return saved[k] end, set = function(k,v) saved[k] = v end },
  json = {
    encode = function(v)
      if v[1] then return '[' .. quote(v[1]) .. ']' end
      return '{"error":' .. quote(v.error) .. '}'
    end,
    decode = function(raw) if raw:match("^{.*}$") then return {} end end,
  },
  fs = {
    temporaryDirectory = function() return "/tmp/isolated/" end,
    mkdir = function(dir) assert(not folders[dir]); folders[dir]=true; return true end,
    rmdir = function(dir) folders[dir]=nil; return true end,
  },
  host = { uuid = function() serial = serial + 1; return tostring(serial) end },
  timer = { doAfter = mockTimer, doEvery = mockTimer },
  mouse = { absolutePosition = function() return {x=0,y=0} end, getButtons = function() return {left=false} end },
  geometry = { rect = function(x,y,w,h) return {x=x,y=y,w=w,h=h} end },
  drawing = { windowLevels = { floating = 1 } },
  hotkey = { bind = noOp },
}
local panel = require("note_popup")
panel.start({"ctrl"}, "space")
-- Fake private temporary files. No persistent directories or real app settings are touched.
io.open = function(path, mode)
  if mode:sub(1,1) == "r" and not files[path] then return nil end
  return {write = function(self, data) files[path] = data; return self end,
          read = function() return files[path] end, close = function() return true end}
end
os.remove = function(path) files[path] = nil end
local payload = '{"op":"save","doc":{"nodes":[],"edges":[]},"body":"' .. string.rep('笔记', 110000) .. '"}'
post({action="canvas", id=1, payload=payload})
local first = assert(jobs[1], "no canvas task started")
assert(first.args[2] == "--canvas" and files[first.args[3]] == payload)
post({action="canvas", id=2, payload='{"op":"list"}'})
local second = assert(jobs[2])
assert(first.args[3] ~= second.args[3] and first.args[4] ~= second.args[4])
files[second.args[4]] = '{"paths":[]}'
second.done(0)
assert(calls[1]:find("canvasReply(2,",1,true) and calls[1]:find("[]",1,true))
assert(files[first.args[3]] == payload)
files[first.args[4]] = '{"doc":{"nodes":[],"edges":[]},"__proto__":{"bad":1}}'
first.done(0)
assert(calls[2]:find("canvasReply(1,",1,true) and calls[2]:find("JSON.parse",1,true))
assert(next(files) == nil and next(folders) == nil)
post({action="canvas",id='1);bad(',payload='{}'})
assert(#jobs==2 and #calls==2)
post({action="canvas",id=3,payload='{}'})
local timed = jobs[3]
timer.fire()
assert(timed.killed and timer.stopped and calls[3]:find("error") and calls[3]:find("超时"))
timed.done(1, "", "process terminated")
assert(#calls == 3 and next(files)==nil and next(folders)==nil)
failStart = true
post({action="canvas",id=4,payload='{}'})
assert(calls[4]:find("error") and next(files)==nil and next(folders)==nil)
failStart = false
post({action="canvas",id=5,payload='{}'})
jobs[4].done(0)
assert(calls[5]:find("error") and next(files)==nil and next(folders)==nil)
post({action="canvasAttach",id=6,name="猫.png",ext="png",data="YWJj"})
local attach = jobs[5]
assert(attach.args[2] == "--attach" and attach.args[3] == "猫.png" and attach.input=="YWJj")
attach.done(0,'{"name":"猫.png","vaultPath":"attachments/猫.png"}')
assert(calls[6]:find("canvasReply(6,",1,true) and calls[6]:find("猫.png"))
assert(frame.w==560 and frame.h==680)
post({action="canvasFrame",wide=true})
assert(frame.w==1160 and frame.h==790)
frame={x=200,y=80,w=1200,h=800}
post({action="resize",edge="rb"})
timer.fire()
post({action="canvasFrame",wide=false})
assert(frame.w==560 and frame.h==680)
post({action="canvasFrame",wide=true})
assert(frame.w==1200 and frame.h==800 and frame.x==200 and frame.y==80)
post({action="canvasFrame",wide=false})
-- Focus mode borrows the whole screen, and never becomes the remembered size.
post({action="canvasFrame",wide=true})
post({action="canvasFull",full=true})
assert(frame.x==0 and frame.y==30 and frame.w==1500 and frame.h==900)
timer = nil
post({action="resize",edge="rb"})
post({action="drag"})
assert(timer==nil, "a full-screen panel is not dragged or resized")
post({action="canvasFull",full=false})
assert(frame.w==1200 and frame.h==800 and frame.x==200 and frame.y==80)
post({action="canvasFull",full=true})
post({action="canvasFrame",wide=false})
assert(frame.w==560 and frame.h==680)
assert(saved["notePopup.canvasFrame"].w==1200)
post({action="canvasFull",full=true})
assert(frame.w==560, "only the canvas can fill the screen")
screen.frame=function() return {x=0,y=0,w=800,h=600} end
post({action="canvasFrame",wide=true})
assert(frame.w==800 and frame.h==600)
print("Canvas bridge, timeout, attachment and frame tests passed")
