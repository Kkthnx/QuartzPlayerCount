-- Plain Lua 5.1 tests for backend/store.lua. Run with tests/lua/run.ps1.
package.path = "backend/?.lua;" .. package.path
local store = require("store")

local passed, failed = 0, 0
local function test(name, fn)
    local ok, err = pcall(fn)
    if ok then
        passed = passed + 1
        print("ok   " .. name)
    else
        failed = failed + 1
        print("FAIL " .. name .. "\n     " .. tostring(err))
    end
end
local function eq(a, b, msg)
    if a ~= b then error((msg or "values differ") .. ": got " .. tostring(a) .. ", want " .. tostring(b), 2) end
end

local T0 = 1700000000

test("first add stores one sample", function()
    local s = store.new()
    assert(store.add(s, 730, T0, 100))
    local got = store.get(s, 730)
    eq(#got, 1); eq(got[1].t, T0); eq(got[1].n, 100)
end)

test("second add inside 300 s replaces the last value", function()
    local s = store.new()
    store.add(s, 730, T0, 100)
    store.add(s, 730, T0 + 299, 150)
    local got = store.get(s, 730)
    eq(#got, 1); eq(got[1].n, 150); eq(got[1].t, T0)
end)

test("add at exactly 300 s starts a new sample", function()
    local s = store.new()
    store.add(s, 730, T0, 100)
    store.add(s, 730, T0 + 300, 120)
    eq(#store.get(s, 730), 2)
end)

test("a count of zero is stored", function()
    local s = store.new()
    assert(store.add(s, 730, T0, 0))
    eq(store.get(s, 730)[1].n, 0)
end)

test("the 289th sample drops the oldest", function()
    local s = store.new()
    for i = 0, 288 do store.add(s, 730, T0 + i * 300, i) end
    local got = store.get(s, 730)
    eq(#got, 288)
    eq(got[1].n, 1, "oldest kept")
    eq(got[288].n, 288, "newest kept")
end)

test("samples older than 86400 s are pruned on add", function()
    local s = store.new()
    store.add(s, 730, T0, 1)
    store.add(s, 730, T0 + 86400, 2)
    eq(#store.get(s, 730), 2, "exactly 86400 s old stays")
    store.add(s, 730, T0 + 86700, 3)
    local got = store.get(s, 730)
    eq(#got, 2); eq(got[1].n, 2)
end)

test("prune removes old samples and empty apps", function()
    local s = store.new()
    store.add(s, 730, T0, 1)
    store.add(s, 440, T0 + 80000, 2)
    store.prune(s, T0 + 90000)
    eq(#store.get(s, 730), 0)
    eq(#store.get(s, 440), 1)
    eq(s.apps["730"], nil, "empty app removed")
end)

test("the 51st app evicts the least recently viewed", function()
    local s = store.new()
    for id = 1, 50 do store.add(s, id, T0, id) end
    store.get(s, 1) -- viewing app 1 makes app 2 the oldest
    store.add(s, 51, T0, 51)
    eq(#store.get(s, 2), 0, "app 2 evicted")
    eq(#store.get(s, 1), 1, "app 1 kept")
    eq(#store.get(s, 51), 1, "app 51 kept")
    local c = 0
    for _ in pairs(s.apps) do c = c + 1 end
    eq(c, 50)
end)

test("invalid app ids are rejected", function()
    local s = store.new()
    local bad = { 0, -1, 1.5, 2147483648, "730", "", nil, 0 / 0, math.huge, -math.huge, {}, true }
    for i = 1, 12 do
        local v = bad[i]
        local ok, err = store.add(s, v, T0, 1)
        eq(ok, nil, "add accepted " .. tostring(v))
        eq(err, "invalid app id")
        eq((store.get(s, v)), nil, "get accepted " .. tostring(v))
    end
    eq(next(s.apps), nil, "nothing stored")
    assert(store.add(s, 1, T0, 1)); assert(store.add(s, 2147483647, T0, 1))
end)

test("invalid time or count are rejected", function()
    local s = store.new()
    eq((store.add(s, 730, "x", 1)), nil)
    eq((store.add(s, 730, T0, -1)), nil)
    eq((store.add(s, 730, T0, 1.5)), nil)
    eq((store.add(s, 730, T0, 0 / 0)), nil)
    eq(next(s.apps), nil)
end)

test("a clock that goes backwards starts the list over", function()
    local s = store.new()
    store.add(s, 730, T0, 1)
    store.add(s, 730, T0 - 5000, 2)
    local got = store.get(s, 730)
    eq(#got, 1); eq(got[1].n, 2)
end)

test("sanitize discards non tables and wrong shapes", function()
    for _, raw in ipairs({ "x", 5, true, {}, { apps = 3 }, { apps = { ["730"] = 5 } },
        { apps = { abc = { seen = 1, samples = {} } } },
        { apps = { ["0"] = { seen = 1, samples = { { t = T0, n = 1 } } } } },
        { apps = { ["730"] = { seen = "a", samples = { { t = T0, n = 1 } } } } },
        { apps = { ["730"] = { seen = 1, samples = "no" } } } }) do
        local st = store.sanitize(raw, T0)
        eq(next(st.apps), nil)
        eq(st.seq, 0)
    end
end)

test("sanitize keeps good data and drops bad samples", function()
    local raw = { seq = 9, apps = { ["730"] = { seen = 7, samples = {
        { t = T0 + 600, n = 5 }, { t = T0, n = 3 }, { t = "x", n = 1 }, { t = T0 + 900, n = -4 }, 5,
        { t = T0 - 90000, n = 9 } } } } }
    local st = store.sanitize(raw, T0 + 600)
    local got = store.get(st, 730)
    eq(#got, 2); eq(got[1].n, 3); eq(got[2].n, 5)
end)

test("sanitize caps oversized stored data", function()
    local samples = {}
    for i = 0, 400 do samples[#samples + 1] = { t = T0 + i * 300, n = i } end
    local apps = {}
    for id = 1, 80 do apps[tostring(id)] = { seen = id, samples = { { t = T0 + 400 * 300, n = 1 } } } end
    apps["730"] = { seen = 1000, samples = samples }
    local st = store.sanitize({ apps = apps }, T0 + 400 * 300)
    local c = 0
    for _ in pairs(st.apps) do c = c + 1 end
    eq(c, 50)
    assert(st.apps["730"], "most recent app kept")
    assert(#st.apps["730"].samples <= 288)
end)

-- A small encoder for the fixed state shape, to check the size count against.
local function encode(state)
    local apps = {}
    for key, e in pairs(state.apps) do
        local ss = {}
        for _, s in ipairs(e.samples) do ss[#ss + 1] = string.format('{"t":%d,"n":%d}', s.t, s.n) end
        apps[#apps + 1] = string.format('"%s":{"seen":%d,"samples":[%s]}', key, e.seen, table.concat(ss, ","))
    end
    return string.format('{"seq":%d,"apps":{%s}}', state.seq, table.concat(apps, ","))
end

local function filled(app_count, per_app, t_end)
    local s = store.new()
    for id = 1, app_count do
        for i = 0, per_app - 1 do
            assert(store.add(s, id * 1000 + 7, t_end - (per_app - 1 - i) * 300, 1000 + i))
        end
    end
    return s
end

test("add reports whether a new sample was appended", function()
    local s = store.new()
    local ok, appended = store.add(s, 730, T0, 1)
    assert(ok and appended, "first sample is appended")
    ok, appended = store.add(s, 730, T0 + 60, 2)
    assert(ok and not appended, "same bucket is replaced")
    ok, appended = store.add(s, 730, T0 + 300, 3)
    assert(ok and appended, "next bucket is appended")
    ok, appended = store.add(s, 730, T0 + 10, 4)
    assert(ok and appended, "a clock jump back restarts the list")
end)

test("encoded_size matches the compact JSON length", function()
    local s = filled(3, 20, T0)
    eq(store.encoded_size(s), #encode(s))
    eq(store.encoded_size(store.new()), #encode(store.new()))
end)

test("fit leaves a store under the bound untouched", function()
    local s = filled(5, 50, T0)
    local before = store.encoded_size(s)
    eq(store.fit(s, before), 0)
    eq(store.encoded_size(s), before)
    for id = 1, 5 do assert(s.apps[string.format("%d", id * 1000 + 7)]) end
end)

test("fit drops least recently viewed apps first and keeps the newest", function()
    local s = filled(10, 100, T0)
    local one = store.encoded_size(filled(1, 100, T0))
    local limit = one * 4
    local dropped = store.fit(s, limit)
    assert(dropped > 0 and dropped < 10, "some but not all dropped")
    assert(store.encoded_size(s) <= limit, "now under the bound")
    assert(s.apps["10007"], "most recent app kept")
    assert(not s.apps["1007"], "oldest app dropped")
    -- Viewing an old app makes it recent, so a later fit drops others first.
    store.get(s, 7007)
    store.fit(s, one * 2)
    assert(s.apps["7007"], "a viewed app outlives untouched ones")
end)

test("a worst case store is brought under 200 KB", function()
    local s = filled(50, 288, T0)
    assert(store.encoded_size(s) > store.MAX_BYTES, "the fixture starts over the bound")
    assert(store.fit(s) > 0)
    assert(store.encoded_size(s) <= store.MAX_BYTES)
    eq(store.encoded_size(s), #encode(s))
end)

print(string.format("%d passed, %d failed", passed, failed))
os.exit(failed == 0 and 0 or 1)
