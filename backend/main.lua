local millennium = require("millennium")
local http = require("http")
local json = require("json")
local store = require("store")
local logger = require("logger")

local ENDPOINT = "https://api.steampowered.com/ISteamUserStats/GetNumberOfCurrentPlayers/v1/?appid="
local TIMEOUT = 10
local SAVE_INTERVAL = 60
local CONFIG_KEY = "samples"

local state = store.new()
local dirty = false
local last_save = 0

-- One log line per kind of trouble, not one per attempt. A save that works
-- again re-arms the failure line.
local logged_save_failure = false
local logged_size_eviction = false

local function log(level, message)
    pcall(function() logger[level](logger, "[quartz-player-count] " .. message) end)
end

-- Writes the store through the host config. Called at most once per
-- SAVE_INTERVAL while running, and unconditionally on unload. Only runs when a
-- new sample was added since the last good write.
local function save(now, force)
    if not dirty then return end
    if not force and now - last_save < SAVE_INTERVAL then return end
    -- The host rejects any one value over 256 KB, and apps that are not viewed
    -- again never trim themselves, so age them out and cap the size first.
    store.prune(state, now)
    local dropped = store.fit(state)
    if dropped > 0 and not logged_size_eviction then
        logged_size_eviction = true
        log("warn", string.format(
            "saved history was over the size limit, dropped %d least recently viewed games", dropped))
    end
    local ok, err = millennium.config.set(CONFIG_KEY, state)
    -- Stamp the time either way so a broken config does not turn every fetch
    -- into a write attempt.
    last_save = now
    if ok then
        dirty = false
        logged_save_failure = false
    else
        -- Stay dirty so a later fetch tries again.
        if not logged_save_failure then
            logged_save_failure = true
            log("error", "could not save history: " .. tostring(err))
        end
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

local function fetch(app_id)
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
    local _, appended = store.add(state, app_id, now, count)
    -- Overwriting the current 5 minute bucket is not worth a write of the whole
    -- store. The last value of an unsaved bucket can be lost on a crash, and an
    -- unload with nothing new appended skips the write too.
    if appended then dirty = true end
    save(now, false)
    return { count = count, samples = samples_of(app_id) }
end

-- The host looks callable names up as globals and calls them with the VALUES
-- of the frontend argument object, one positional argument each. The frontend
-- sends {appId = 730}, so app_id arrives as the plain number 730.
-- pcall keeps any fault inside the backend from crossing the boundary.
function FetchPlayerCount(app_id)
    local ok, result = pcall(fetch, app_id)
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
    logged_save_failure = false
    logged_size_eviction = false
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
