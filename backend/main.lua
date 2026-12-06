local millennium = require("millennium")
local http = require("http")
local json = require("json")
local store = require("store")

local ENDPOINT = "https://api.steampowered.com/ISteamUserStats/GetNumberOfCurrentPlayers/v1/?appid="
local TIMEOUT = 10
local SAVE_INTERVAL = 60
local CONFIG_KEY = "samples"

local state = store.new()
local dirty = false
local last_save = 0

-- Writes the store through the host config. Called at most once per
-- SAVE_INTERVAL while running, and unconditionally on unload.
local function save(now, force)
    if not dirty then return end
    if not force and now - last_save < SAVE_INTERVAL then return end
    local ok, err = millennium.config.set(CONFIG_KEY, state)
    if ok then
        dirty = false
        last_save = now
    else
        -- Keep dirty so the next fetch tries again. Stamp the time so a broken
        -- config does not turn every fetch into a write attempt.
        last_save = now
        return err
    end
end

local function samples_of(app_id)
    local list = store.get(state, app_id)
    return list or {}
end

-- Pulls the count out of a response body. Returns count, or nil and a reason.
local function parse_count(body)
    local ok, data = pcall(json.decode, body)
    if not ok or type(data) ~= "table" then return nil, "bad response" end
    local r = data.response
    if type(r) ~= "table" then return nil, "bad response" end
    if r.result ~= 1 then return nil, "no data for this app" end
    local n = r.player_count
    if type(n) ~= "number" or n ~= math.floor(n) or n < 0 then return nil, "bad response" end
    return n
end

local function app_id_from(args)
    if type(args) ~= "table" then return nil end
    return args.appId
end

local function fetch(args)
    local app_id = app_id_from(args)
    if not store.valid_app_id(app_id) then return { error = "invalid app id" } end

    local url = ENDPOINT .. string.format("%d", app_id)
    local res, err = http.get(url, { timeout = TIMEOUT })
    if not res then
        return { error = "request failed: " .. tostring(err), samples = samples_of(app_id) }
    end
    if res.status ~= 200 then
        return { error = "http " .. tostring(res.status), samples = samples_of(app_id) }
    end

    local count, perr = parse_count(res.body)
    if not count then return { error = perr, samples = samples_of(app_id) } end

    local now = os.time()
    store.add(state, app_id, now, count)
    dirty = true
    save(now, false)
    return { count = count, samples = samples_of(app_id) }
end

-- The host looks callable names up as globals and passes the frontend
-- arguments positionally, so the single table argument arrives as args.
-- pcall keeps any fault inside the backend from crossing the boundary.
function FetchPlayerCount(args)
    local ok, result = pcall(fetch, args)
    if ok then return result end
    return { error = "backend error" }
end

function GetSamples(args)
    local ok, result = pcall(function()
        local app_id = app_id_from(args)
        if not store.valid_app_id(app_id) then return { error = "invalid app id" } end
        return { samples = samples_of(app_id) }
    end)
    if ok then return result end
    return { error = "backend error" }
end

local function on_load()
    local ok, raw = pcall(millennium.config.get, CONFIG_KEY)
    if ok then
        state = store.sanitize(raw, os.time())
    else
        state = store.new()
    end
    dirty = false
    last_save = os.time()
    millennium.ready()
end

local function on_unload()
    pcall(save, os.time(), true)
end

return {
    on_load = on_load,
    on_unload = on_unload,
}
