-- PROJECT VISHVA. A read-only signal from the current driver's vehicle.
-- The desktop mixer accepts only this launch token and the selected models.
local data = vh.read_file("models.txt") or ""
local token, list = data:match("^VW1 ([0-9a-f]+)\n(.*)$")
if not token or #token ~= 32 then return end
local enabled = {}
for key in list:gmatch("([0-9a-f]+)\n") do
    if #key == 16 then enabled[key] = true end
end
local n, active, nextTick, lastTimer = vh.native, false, 0, nil
local function emit(value)
    vh.log("VW1 " .. token .. " " .. value)
end
local function stop()
    if active then emit("off") end
    active = false
end
local engineQuery = "_UNNAMED::_0xD33613CFE552CF8A"
local function running(car,speed)
    if n("VEHICLE::GET_VEHICLE_ENGINE_HEALTH",car) <= 0 then return false end
    if engineQuery then
        local ok,value = pcall(n,engineQuery,car)
        if ok and type(value) == "boolean" then return value end
        engineQuery = "VEHICLE::GET_IS_VEHICLE_ENGINE_RUNNING"
        ok,value = pcall(n,engineQuery,car)
        if ok and type(value) == "boolean" then return value end
        engineQuery = nil
        emit("road")
    end
    -- Without the running flag, avoid a false idle loop while parked.
    return speed > .5
end
local function sample()
    local clock = n("MISC::GET_GAME_TIMER")
    if clock == lastTimer then return stop() end
    lastTimer = clock
    local ped = n("PLAYER::PLAYER_PED_ID")
    if not ped or not n("ENTITY::DOES_ENTITY_EXIST",ped)
        or n("PED::IS_PED_GETTING_INTO_A_VEHICLE",ped)
        or not n("PED::IS_PED_SITTING_IN_ANY_VEHICLE",ped) then return stop() end
    local car = n("PED::GET_VEHICLE_PED_IS_USING",ped,false)
    if not car or not n("ENTITY::DOES_ENTITY_EXIST",car)
        or not n("ENTITY::IS_ENTITY_A_VEHICLE",car)
        or not n("PED::IS_PED_SITTING_IN_VEHICLE",ped,car)
        or n("VEHICLE::GET_DRIVER_OF_VEHICLE",car) ~= ped then return stop() end
    local key = string.format("%016x",vh.model_key(car))
    if not enabled[key] then return stop() end
    -- GET_IS_VEHICLE_ENGINE_RUNNING in the bundled 1.0.2.1 profile.
    -- ViceMenu 0.9.1 exposes it under the legacy name below.
    local speed = n("ENTITY::GET_ENTITY_SPEED",car)
    if not (speed >= 0 and speed <= 400) or not running(car,speed) then return stop() end
    -- INPUT_VEH_ACCELERATE. The mixer also estimates load from acceleration
    -- for profiles that do not report this axis.
    local ok, gas = pcall(n,"PAD::GET_CONTROL_NORMAL",0,0x5B9FD4E2)
    if not ok or type(gas) ~= "number" or not (gas >= 0 and gas <= 1) then gas=0 end
    emit(string.format("%s %d %d",key,math.floor(speed*100+.5),math.floor(gas*100+.5)))
    active = true
end
emit("ready")
vh.on_frame(function()
    local now = vh.ticks()
    if now < nextTick then return end
    local ok = pcall(sample)
    if not ok then stop(); emit("error") end
    nextTick = now + (active and 80 or (ok and 220 or 1000))
end)
