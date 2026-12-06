local millennium = require("millennium")

-- The host looks callable names up as globals, so Ping must be global.
function Ping()
    return "pong"
end

local function on_load()
    millennium.ready()
end

return {
    on_load = on_load,
}
