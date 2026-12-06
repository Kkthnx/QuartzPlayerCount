-- Runs backend/main.lua against stub host modules under plain Lua 5.1.
package.path = "backend/?.lua;" .. package.path

local passed, failed = 0, 0
local function eq(a, b, msg)
    if a ~= b then error((msg or "values differ") .. ": got " .. tostring(a) .. ", want " .. tostring(b), 2) end
end

-- Stubs. json.decode looks bodies up in a table, as plain Lua has no json.
local bodies = {}
local stub = { http_calls = 0, urls = {}, sets = 0, stored = nil, reply = nil, timeout = nil }
package.preload["millennium"] = function()
    return {
        ready = function() end,
        config = {
            get = function() return stub.stored end,
            set = function(_, v) stub.sets = stub.sets + 1; stub.stored = v; return true end,
        },
    }
end
package.preload["http"] = function()
    return {
        get = function(url, opts)
            stub.http_calls = stub.http_calls + 1
            stub.urls[#stub.urls + 1] = url
            stub.timeout = opts and opts.timeout
            return stub.reply()
        end,
    }
end
package.preload["json"] = function()
    return { decode = function(s)
        local v = bodies[s]
        if v == "throw" then error("bad json") end
        return v
    end }
end

local fake_time = 1700000000
local real_time = os.time
os.time = function() return fake_time end

local plugin = dofile("backend/main.lua")

local function ok_reply(body, status)
    return function() return { status = status or 200, body = body, headers = {} } end
end
local function test(name, fn)
    -- Reload so every test starts from an empty store.
    stub.http_calls, stub.urls, stub.sets, stub.stored, stub.timeout = 0, {}, 0, nil, nil
    plugin.on_load()
    local ok, err = pcall(fn)
    if ok then passed = passed + 1; print("ok   " .. name)
    else failed = failed + 1; print("FAIL " .. name .. "\n     " .. tostring(err)) end
end

bodies["good"] = { response = { player_count = 1234, result = 1 } }
bodies["zero"] = { response = { player_count = 0, result = 1 } }
bodies["nodata"] = { response = { result = 42 } }
bodies["nocount"] = { response = { result = 1 } }
bodies["junk"] = "text"
bodies["throw"] = "throw"

test("a good response returns the count and a sample", function()
    stub.reply = ok_reply("good")
    local r = FetchPlayerCount({ appId = 730 })
    eq(r.count, 1234); eq(r.error, nil); eq(#r.samples, 1); eq(r.samples[1].n, 1234)
    eq(stub.timeout, 10)
    eq(stub.urls[1], "https://api.steampowered.com/ISteamUserStats/GetNumberOfCurrentPlayers/v1/?appid=730")
end)

test("zero players is a valid count", function()
    stub.reply = ok_reply("zero")
    local r = FetchPlayerCount({ appId = 730 })
    eq(r.count, 0); eq(r.error, nil)
end)

test("invalid ids never reach http", function()
    stub.reply = ok_reply("good")
    for _, v in ipairs({ 0, -5, 1.5, 2147483648, "730" }) do
        eq(FetchPlayerCount({ appId = v }).error, "invalid app id")
        eq(GetSamples({ appId = v }).error, "invalid app id")
    end
    eq(FetchPlayerCount(nil).error, "invalid app id")
    eq(FetchPlayerCount(730).error, "invalid app id")
    eq(FetchPlayerCount({}).error, "invalid app id")
    eq(stub.http_calls, 0)
end)

test("result other than 1, missing count, junk and decode throws are errors", function()
    for _, b in ipairs({ "nodata", "nocount", "junk", "throw", "missing" }) do
        stub.reply = ok_reply(b)
        local r = FetchPlayerCount({ appId = 730 })
        assert(r.error, "no error for " .. b); eq(r.count, nil)
    end
end)

test("request failure and non 200 status are errors", function()
    stub.reply = function() return nil, "timeout" end
    assert(FetchPlayerCount({ appId = 730 }).error:find("timeout"))
    stub.reply = ok_reply("good", 503)
    eq(FetchPlayerCount({ appId = 730 }).error, "http 503")
end)

test("an http stub that throws still returns an error table", function()
    stub.reply = function() error("boom") end
    eq(FetchPlayerCount({ appId = 730 }).error, "backend error")
end)

test("persisting happens at most once per 60 s and on unload", function()
    stub.reply = ok_reply("good")
    fake_time = fake_time + 100
    FetchPlayerCount({ appId = 730 })
    eq(stub.sets, 1, "first fetch writes")
    fake_time = fake_time + 30
    FetchPlayerCount({ appId = 730 })
    eq(stub.sets, 1, "inside 60 s no write")
    fake_time = fake_time + 31
    FetchPlayerCount({ appId = 730 })
    eq(stub.sets, 2, "after 60 s writes")
    fake_time = fake_time + 1
    FetchPlayerCount({ appId = 730 })
    eq(stub.sets, 2)
    plugin.on_unload()
    eq(stub.sets, 3, "unload writes pending data")
    plugin.on_unload()
    eq(stub.sets, 3, "nothing pending, no write")
end)

test("on_load restores stored samples and survives corrupt data", function()
    stub.reply = ok_reply("good")
    fake_time = fake_time + 100
    FetchPlayerCount({ appId = 730 })
    plugin.on_unload()
    plugin.on_load()
    eq(#GetSamples({ appId = 730 }).samples, 1)
    stub.stored = "garbage"
    plugin.on_load()
    eq(#GetSamples({ appId = 730 }).samples, 0)
end)

os.time = real_time
print(string.format("%d passed, %d failed", passed, failed))
os.exit(failed == 0 and 0 or 1)
