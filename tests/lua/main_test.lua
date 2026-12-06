-- Runs backend/main.lua against stub host modules under plain Lua 5.1.
package.path = "backend/?.lua;" .. package.path

local passed, failed = 0, 0
local function eq(a, b, msg)
    if a ~= b then error((msg or "values differ") .. ": got " .. tostring(a) .. ", want " .. tostring(b), 2) end
end

-- The host passes the values of the frontend argument object positionally,
-- so callables are called with the bare app id.
-- Stubs. json.decode looks bodies up in a table, as plain Lua has no json.
local bodies = {}
local stub = {
    http_calls = 0, urls = {}, sets = 0, stored = nil, reply = nil, timeout = nil, set_fails = false, logs = {},
}
local store = require("store")
package.preload["millennium"] = function()
    return {
        ready = function() end,
        config = {
            get = function() return stub.stored end,
            set = function(_, v)
                stub.sets = stub.sets + 1
                if stub.set_fails then return false, "plugin config value too large" end
                stub.stored = v
                return true
            end,
        },
    }
end
package.preload["logger"] = function()
    local l = {}
    for _, level in ipairs({ "info", "warn", "error" }) do
        l[level] = function(_, msg) stub.logs[#stub.logs + 1] = level .. ": " .. msg end
    end
    return l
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
    stub.set_fails, stub.logs = false, {}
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
    local r = FetchPlayerCount(730)
    eq(r.count, 1234); eq(r.error, nil); eq(#r.samples, 1); eq(r.samples[1].n, 1234)
    eq(stub.timeout, 10)
    eq(stub.urls[1], "https://api.steampowered.com/ISteamUserStats/GetNumberOfCurrentPlayers/v1/?appid=730")
end)

test("zero players is a valid count", function()
    stub.reply = ok_reply("zero")
    local r = FetchPlayerCount(730)
    eq(r.count, 0); eq(r.error, nil)
end)

test("invalid ids never reach http", function()
    stub.reply = ok_reply("good")
    for _, v in ipairs({ 0, -5, 1.5, 2147483648, "730" }) do
        eq(FetchPlayerCount(v).error, "invalid app id")
    end
    eq(FetchPlayerCount(nil).error, "invalid app id")
    eq(FetchPlayerCount({ appId = 730 }).error, "invalid app id", "a table is not an id")
    eq(FetchPlayerCount({}).error, "invalid app id")
    eq(stub.http_calls, 0)
end)

test("result other than 1, missing count, junk and decode throws are errors", function()
    for _, b in ipairs({ "nodata", "nocount", "junk", "throw", "missing" }) do
        stub.reply = ok_reply(b)
        local r = FetchPlayerCount(730)
        assert(r.error, "no error for " .. b); eq(r.count, nil)
    end
end)

test("request failure and non 200 status are errors", function()
    stub.reply = function() return nil, "timeout" end
    assert(FetchPlayerCount(730).error:find("timeout"))
    stub.reply = ok_reply("good", 503)
    eq(FetchPlayerCount(730).error, "http 503")
end)

test("an http stub that throws still returns an error table", function()
    stub.reply = function() error("boom") end
    eq(FetchPlayerCount(730).error, "backend error")
end)

test("persisting happens at most once per 60 s and on unload", function()
    stub.reply = ok_reply("good")
    fake_time = fake_time + 100
    FetchPlayerCount(730)
    eq(stub.sets, 1, "first fetch writes")
    fake_time = fake_time + 30
    FetchPlayerCount(440)
    eq(stub.sets, 1, "inside 60 s no write")
    fake_time = fake_time + 31
    FetchPlayerCount(570)
    eq(stub.sets, 2, "after 60 s writes")
    fake_time = fake_time + 1
    FetchPlayerCount(10)
    eq(stub.sets, 2)
    plugin.on_unload()
    eq(stub.sets, 3, "unload writes pending data")
    plugin.on_unload()
    eq(stub.sets, 3, "nothing pending, no write")
end)

test("a refresh that only replaces the current bucket does not write", function()
    stub.reply = ok_reply("good")
    fake_time = fake_time + 100
    FetchPlayerCount(730)
    eq(stub.sets, 1)
    for _ = 1, 3 do
        fake_time = fake_time + 61
        FetchPlayerCount(730)
    end
    eq(stub.sets, 1, "same bucket, nothing new to store")
    plugin.on_unload()
    eq(stub.sets, 1, "unload has nothing pending either")
    fake_time = fake_time + 300
    FetchPlayerCount(730)
    eq(stub.sets, 2, "a new bucket writes")
end)

test("on_load restores stored samples and survives corrupt data", function()
    stub.reply = ok_reply("good")
    fake_time = fake_time + 100
    FetchPlayerCount(730)
    plugin.on_unload()
    plugin.on_load()
    fake_time = fake_time + 400
    eq(#FetchPlayerCount(730).samples, 2, "the stored sample came back")
    stub.stored = "garbage"
    plugin.on_load()
    fake_time = fake_time + 400
    eq(#FetchPlayerCount(730).samples, 1, "corrupt data starts empty")
end)

test("save drops samples that aged out for apps that were not revisited", function()
    stub.reply = ok_reply("good")
    fake_time = fake_time + 100
    FetchPlayerCount(111)
    fake_time = fake_time + 25 * 3600
    FetchPlayerCount(730)
    assert(stub.stored.apps["730"], "current app saved")
    assert(not stub.stored.apps["111"], "the stale app was pruned before saving")
end)

-- Stored data for many apps, each with a full day, ending now.
local function fat_store(apps, now)
    local raw = { seq = apps, apps = {} }
    for i = 1, apps do
        local list = {}
        for j = 0, 287 do list[#list + 1] = { t = now - (287 - j) * 300, n = 100000 + j } end
        raw.apps[string.format("%d", 1000 + i)] = { seen = i, samples = list }
    end
    return raw
end

test("a store over the size bound loses the least recently viewed apps first", function()
    stub.reply = ok_reply("good")
    fake_time = fake_time + 100
    stub.stored = fat_store(50, fake_time)
    plugin.on_load()
    assert(store.encoded_size(stub.stored) > store.MAX_BYTES, "the fixture is over the bound")
    fake_time = fake_time + 100
    FetchPlayerCount(730)
    eq(stub.sets, 1)
    assert(store.encoded_size(stub.stored) <= store.MAX_BYTES, "saved value is under the bound")
    assert(stub.stored.apps["730"], "the app just viewed is kept")
    assert(stub.stored.apps["1050"], "a recent app is kept")
    assert(not stub.stored.apps["1001"], "the oldest app is gone")
    local evictions = 0
    for _, l in ipairs(stub.logs) do if l:find("size limit", 1, true) then evictions = evictions + 1 end end
    eq(evictions, 1, "eviction logged")
end)

test("eviction by size is logged once, not on every save", function()
    stub.reply = ok_reply("good")
    fake_time = fake_time + 100
    stub.stored = fat_store(50, fake_time)
    plugin.on_load()
    for id = 1, 3 do
        fake_time = fake_time + 400
        FetchPlayerCount(id)
    end
    local evictions = 0
    for _, l in ipairs(stub.logs) do if l:find("size limit", 1, true) then evictions = evictions + 1 end end
    eq(evictions, 1)
end)

test("a store under the size bound is saved untouched", function()
    stub.reply = ok_reply("good")
    fake_time = fake_time + 100
    stub.stored = fat_store(3, fake_time)
    plugin.on_load()
    fake_time = fake_time + 100
    FetchPlayerCount(730)
    local n = 0
    for _ in pairs(stub.stored.apps) do n = n + 1 end
    eq(n, 4)
    eq(#stub.stored.apps["1001"].samples, 288 - 0, "history kept")
    eq(#stub.logs, 0, "nothing logged")
end)

test("a failing save is logged once and retried later", function()
    stub.reply = ok_reply("good")
    stub.set_fails = true
    fake_time = fake_time + 100
    FetchPlayerCount(1)
    eq(stub.sets, 1)
    for id = 2, 4 do
        fake_time = fake_time + 61
        FetchPlayerCount(id)
    end
    eq(stub.sets, 4, "still trying, once per interval")
    eq(#stub.logs, 1, "one log line for four failures")
    assert(stub.logs[1]:find("error:", 1, true) and stub.logs[1]:find("too large", 1, true))
    stub.set_fails = false
    fake_time = fake_time + 61
    FetchPlayerCount(5)
    assert(stub.stored.apps["5"], "saved once the config accepts it")
    stub.set_fails = true
    fake_time = fake_time + 400
    FetchPlayerCount(6)
    eq(#stub.logs, 2, "a new failure after a success logs again")
end)

os.time = real_time
print(string.format("%d passed, %d failed", passed, failed))
os.exit(failed == 0 and 0 or 1)
