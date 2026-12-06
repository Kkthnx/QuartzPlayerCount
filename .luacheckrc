std = "luajit"
exclude_files = { "node_modules", ".millennium" }

-- The host looks callables up as globals.
files["backend/main.lua"] = {
    globals = { "FetchPlayerCount", "GetSamples" },
}

files["tests/lua"] = {
    std = "lua51",
    globals = { "FetchPlayerCount", "GetSamples", "os" },
}
