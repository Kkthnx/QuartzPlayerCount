-- Bounded per-app sample store. Pure Lua 5.1 with no host modules, so plain
-- Lua can run the tests. Times are seconds (os.time()).
--
-- State shape (kept to string keys and plain arrays so it survives a JSON
-- round trip through the host config):
--   { seq = <number>, apps = { ["730"] = { seen = <number>, samples = { {t=, n=}, ... } } } }

local M = {}

M.MAX_APP_ID = 2147483647
M.BUCKET = 300      -- one sample per 5 minutes
M.WINDOW = 86400    -- keep 24 hours
M.MAX_SAMPLES = 288 -- WINDOW / BUCKET
M.MAX_APPS = 50     -- most recently viewed apps
-- The host refuses a single config value over 256 KB. Stay well under it.
M.MAX_BYTES = 200 * 1024

local floor = math.floor

-- Same rule as isValidAppId in frontend/logic.ts.
function M.valid_app_id(id)
    return type(id) == "number" and id == floor(id) and id >= 1 and id <= M.MAX_APP_ID
end

local function valid_time(t)
    return type(t) == "number" and t == floor(t) and t >= 0 and t < 2 ^ 52
end

local function valid_count(n)
    return type(n) == "number" and n == floor(n) and n >= 0 and n < 2 ^ 52
end

function M.new()
    return { seq = 0, apps = {} }
end

local function key_of(app_id)
    return string.format("%d", app_id)
end

local function count_apps(state)
    local c = 0
    for _ in pairs(state.apps) do c = c + 1 end
    return c
end

-- Drops least recently viewed apps until at most MAX_APPS remain.
local function evict(state, keep_key)
    while count_apps(state) > M.MAX_APPS do
        local oldest_key, oldest_seen
        for k, entry in pairs(state.apps) do
            if k ~= keep_key and (oldest_seen == nil or entry.seen < oldest_seen) then
                oldest_key, oldest_seen = k, entry.seen
            end
        end
        if oldest_key == nil then return end
        state.apps[oldest_key] = nil
    end
end

local function trim(samples, now)
    local first = 1
    while samples[first] and now - samples[first].t > M.WINDOW do
        first = first + 1
    end
    if first > 1 then
        local kept = {}
        for i = first, #samples do kept[#kept + 1] = samples[i] end
        for i = #samples, 1, -1 do samples[i] = nil end
        for i = 1, #kept do samples[i] = kept[i] end
    end
    while #samples > M.MAX_SAMPLES do
        table.remove(samples, 1)
    end
end

-- Records a count. Returns true and whether a new sample was appended, or nil
-- and a reason.
function M.add(state, app_id, t, n)
    if not M.valid_app_id(app_id) then return nil, "invalid app id" end
    if not valid_time(t) then return nil, "invalid time" end
    if not valid_count(n) then return nil, "invalid count" end

    local key = key_of(app_id)
    local entry = state.apps[key]
    if not entry then
        entry = { seen = 0, samples = {} }
        state.apps[key] = entry
    end
    state.seq = state.seq + 1
    entry.seen = state.seq

    local samples = entry.samples
    local last = samples[#samples]
    if last and t < last.t then
        -- The clock went backwards. Start over instead of sticking to a bucket in the future.
        for i = #samples, 1, -1 do samples[i] = nil end
        last = nil
    end
    -- Only a new bucket (or a restart after a clock jump) changes what is worth
    -- writing. Overwriting the current bucket is not reported.
    local appended = true
    if last and t - last.t < M.BUCKET then
        last.n = n
        appended = false
    else
        samples[#samples + 1] = { t = t, n = n }
    end
    trim(samples, t)
    evict(state, key)
    return true, appended
end

-- Returns a copy of the samples for an app, oldest first. Viewing an app
-- marks it as recently used. Unknown apps give an empty list.
function M.get(state, app_id)
    if not M.valid_app_id(app_id) then return nil, "invalid app id" end
    local entry = state.apps[key_of(app_id)]
    local out = {}
    if entry then
        state.seq = state.seq + 1
        entry.seen = state.seq
        for i, s in ipairs(entry.samples) do out[i] = { t = s.t, n = s.n } end
    end
    return out
end

-- Removes samples older than the window and apps left with none.
function M.prune(state, now)
    for key, entry in pairs(state.apps) do
        trim(entry.samples, now)
        if #entry.samples == 0 then state.apps[key] = nil end
    end
    evict(state)
    return state
end

local function digits(n)
    return #string.format("%d", n)
end

-- Size in bytes of the compact JSON the host stores for this state. The shape
-- is fixed (see the top of this file), so it is counted directly. This keeps
-- the store free of host modules.
local function app_bytes(key, entry)
    -- "key":{"seen":N,"samples":[ ... ]}
    local n = #key + 3 + 8 + digits(entry.seen) + 12 + 2
    for i, s in ipairs(entry.samples) do
        -- {"t":T,"n":N}
        n = n + 11 + digits(s.t) + digits(s.n) + (i > 1 and 1 or 0)
    end
    return n
end

function M.encoded_size(state)
    -- {"seq":N,"apps":{ ... }}
    local total = 18 + digits(state.seq)
    local first = true
    for key, entry in pairs(state.apps) do
        total = total + app_bytes(key, entry) + (first and 0 or 1)
        first = false
    end
    return total
end

-- Drops least recently viewed apps until the encoded store fits in max_bytes.
-- Returns how many apps were dropped.
function M.fit(state, max_bytes)
    max_bytes = max_bytes or M.MAX_BYTES
    local size = M.encoded_size(state)
    if size <= max_bytes then return 0 end
    local keys = {}
    for k in pairs(state.apps) do keys[#keys + 1] = k end
    table.sort(keys, function(a, b) return state.apps[a].seen < state.apps[b].seen end)
    local dropped = 0
    for _, k in ipairs(keys) do
        if size <= max_bytes then break end
        -- Each dropped app also removes its separating comma.
        size = size - app_bytes(k, state.apps[k]) - 1
        state.apps[k] = nil
        dropped = dropped + 1
    end
    return dropped
end

-- Builds a clean state from stored data of unknown shape. Anything that does
-- not fit is dropped, never raised.
function M.sanitize(raw, now)
    local state = M.new()
    if type(raw) ~= "table" or type(raw.apps) ~= "table" then return state end
    for key, entry in pairs(raw.apps) do
        local id = type(key) == "string" and key:match("^%d+$") and tonumber(key)
        if id and M.valid_app_id(id) and key_of(id) == key
            and type(entry) == "table" and type(entry.samples) == "table"
            and type(entry.seen) == "number" and entry.seen == entry.seen then
            local list = {}
            for _, s in pairs(entry.samples) do
                if type(s) == "table" and valid_time(s.t) and valid_count(s.n) then
                    list[#list + 1] = { t = s.t, n = s.n }
                end
            end
            table.sort(list, function(a, b) return a.t < b.t end)
            -- Collapse samples that share a bucket, keeping the latest value.
            local deduped = {}
            for _, s in ipairs(list) do
                local last = deduped[#deduped]
                if last and s.t - last.t < M.BUCKET then
                    last.n = s.n
                else
                    deduped[#deduped + 1] = s
                end
            end
            if #deduped > 0 then
                state.apps[key] = { seen = entry.seen, samples = deduped }
            end
        end
    end
    -- Renumber recency so seq is a clean counter again.
    local keys = {}
    for k in pairs(state.apps) do keys[#keys + 1] = k end
    table.sort(keys, function(a, b) return state.apps[a].seen < state.apps[b].seen end)
    for i, k in ipairs(keys) do state.apps[k].seen = i end
    state.seq = #keys
    M.prune(state, now)
    return state
end

return M
