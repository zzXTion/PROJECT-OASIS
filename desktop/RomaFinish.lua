-- Finish6: no vehicle access during entry. Only fresh entity results are
-- passed to the engine. 'last' is an equality token, never a native argument.
local key, native = 0xB9D9C1064519AC32, vh.native
local candidate, since, nextTick, nextPanel, active = nil, 0, 0, 0, false
local lastState, stopped, entering, last = "", false, false, nil
local watchUntil, sampleAt, rapidUntil, shotAt = 0, 0, 0, 0
local heading, contact, status, shooting
-- Distances in millimeters between matching latch/lock pairs and
-- between each bumper and the body-side lock. These are diagnostics,
-- not results of a terrain raycast or a verdict on the cause of damage.
local previous, sampleDue, burstUntil, nextKeep = nil, 0, 0, 0
local support, haveWheelTest = true, true
local function panelDistances(car)
    local function xyz(index)
        local v = native("ENTITY::GET_WORLD_POSITION_OF_ENTITY_BONE", car, index)
        return {v.x, v.y, v.z}
    end
    local function dist(a,b)
        local mm = 1000 * math.sqrt((a[1]-b[1])^2+(a[2]-b[2])^2+(a[3]-b[3])^2)
        if not (mm >= 0 and mm < 20000) then error("unsupported bone") end
        return math.floor(mm+.5)
    end
    local f,r = xyz(16), xyz(17)
    local span = dist(f,r)
    if span < 3000 or span > 5300 then error("unexpected lock span") end
    return {dist(xyz(8),f),dist(xyz(21),r),dist(xyz(162),f),dist(xyz(166),r)}
end
local function wheelState(car)
    local air = native("ENTITY::IS_ENTITY_IN_AIR",car)
    local all = native("VEHICLE::IS_VEHICLE_ON_ALL_WHEELS",car)
    if type(air)~="boolean" or type(all)~="boolean" then error("wheel status unavailable") end
    return (air and "air" or (all and "all" or "partial"))
end
-- Body-local wheel centres reject world translation, pitch and roll.
-- LF / RF / LR / RR are checked against all three Finish6 skeletons.
local hubs = {282,313,213,249}
local travel, reference, settling, history, hubError = nil,nil,nil,{},false
local nextAudio, cadence = 0, 90
local function readHubs(car)
    local z={}
    for i,id in ipairs(hubs) do
        local pt=native("ENTITY::GET_WORLD_POSITION_OF_ENTITY_BONE",car,id)
        local q=native("ENTITY::GET_OFFSET_FROM_ENTITY_GIVEN_WORLD_COORDS",car,pt)
        local x=(i%2==1 and -1 or 1)*q.x
        local y=(i<=2 and 1 or -1)*q.y
        if not (x>.49 and x<1.17 and y>.95 and y<1.72 and q.z>-.55 and q.z<.22) then
            error("invalid wheel frame")
        end
        z[i]=math.floor(1000*q.z+.5)
    end
    return z
end
local function watchHubs(now,car,speed)
    if hubError then return end
    local ok,z=pcall(readHubs,car)
    if not ok then
        hubError,travel=true,nil
        vh.log("N15impact wheel travel unavailable")
        return
    end
    if not reference and speed<=.15 then
        if settling then
            for i=1,4 do
                if math.abs(z[i]-settling.z[i])>3 then settling=nil; break end
            end
        end
        if not settling then settling={at=now,z=z} end
        if now-settling.at>=650 and haveWheelTest then
            local valid,state=pcall(wheelState,car)
            if valid and state=="all" then
                reference=z
                vh.log("N15impact zero z="..table.concat(z,"/"))
            else settling=nil end
        end
    else settling=nil end
    travel=" z="..table.concat(z,"/")
    if not reference then return end
    local delta,peak={},{}
    for i=1,4 do delta[i]=z[i]-reference[i]; peak[i]=delta[i] end
    while #history>0 and (now-history[1].at>600 or #history>=20) do table.remove(history,1) end
    for _,row in ipairs(history) do
        for i=1,4 do peak[i]=math.max(peak[i],row.d[i]) end
    end
    history[#history+1]={at=now,d=delta}
    travel=travel.." rise="..table.concat(delta,"/").." peak="..table.concat(peak,"/")
end
local function traceImpact(now, car, speed, motor)
    local prev = previous
    if prev and now < sampleDue and math.abs(speed-prev.speed)<2.5 and motor==prev.motor then return end
    local wheels = "?"
    if haveWheelTest then
        local ok, result=pcall(wheelState, car)
        if ok then wheels=result else haveWheelTest=false end
    end
    local spans
    if support then
        local ok, result=pcall(panelDistances, car)
        if ok then spans=result
        else
            support=false
            vh.log("N15impact mount distances unavailable")
        end
    end
    local hit=native("ENTITY::HAS_ENTITY_COLLIDED_WITH_ANYTHING", car)
    local body=native("VEHICLE::GET_VEHICLE_BODY_HEALTH",car)
    local signature=spans and table.concat(spans,"/") or "?"
    local text=string.format("v=%.2f engine=%.3f body=%.3f wheels=%s contact=%s mm=%s",
        speed,motor,body,wheels,tostring(hit),signature)..(travel or "")
    local tag
    if not prev then tag="start"
    elseif body~=prev.body or motor~=prev.motor then tag="health"
    elseif hit and not prev.hit then tag="impact"
    elseif prev.wheels~=wheels then tag="support"
    elseif speed-prev.speed < -2.5 then tag="decel"
    elseif prev.spans and spans then
        for i=1,4 do
            if math.abs(prev.spans[i]-spans[i])>=15 then tag="panel"; break end
        end
    end
    if tag and prev then
        if now>=burstUntil then vh.log("N15impact before dt=" .. (now-prev.at) .. " " .. prev.text) end
        burstUntil=now+1200
    end
    if tag or now < burstUntil or now >= nextKeep then
        vh.log("N15impact " .. (tag or (now<burstUntil and "after" or "sample")) .. " " .. text)
        nextKeep=now+5000
    end
    previous={at=now,speed=speed,body=body,motor=motor,spans=spans,wheels=wheels,hit=hit,text=text}
    sampleDue=now+((now<burstUntil or speed>.15) and 80 or 180)
end
-- Isolated door diagnostics. Call only from the seated, stable Roma panel sample.
-- D0/D1 are native door indices. L/R below are the actual skeleton sides.
local doorLast, doorKeep = nil, 0
local function doorSample(car, body, win0, win1)
    local function read(name, i, kind)
        local ok, value
        if i == nil then ok, value = pcall(native, name, car)
        else ok, value = pcall(native, name, car, i) end
        if not ok then return "?" end
        if kind == "flag" and type(value) == "boolean" then return value and "1" or "0" end
        if type(value) ~= "number" or value ~= value or math.abs(value) > 10000 then return "?" end
        if kind == "ratio" then return string.format("%.3f",value) end
        if kind == "count" and value >= 0 and value % 1 == 0 then return tostring(value) end
        return "?"
    end
    local function state(index)
        -- Names exported by this ViceMenu, mapped via the local build's native list.
        return read("VEHICLE::_0x1CCF9BB8A9653CFA",index,"flag").."/"..
               read("VEHICLE::_IS_VEHICLE_DOOR_BROKEN",index,"flag").."/"..
               read("VEHICLE::_0x098A5D55219FEBD4",index,"ratio")
    end
    local function point(index)
        local p = native("ENTITY::GET_WORLD_POSITION_OF_ENTITY_BONE",car,index)
        local q = native("ENTITY::GET_OFFSET_FROM_ENTITY_GIVEN_WORLD_COORDS",car,p)
        local function mm(v)
            if type(v) ~= "number" or not (math.abs(v) < 10) then error("invalid joint position") end
            return math.floor(v * 1000 + .5)
        end
        return string.format("%d,%d,%d",mm(q.x),mm(q.y),mm(q.z))
    end
    local function side(first)
        local out = {}
        for _,d in ipairs({0,1,4,5,8}) do
            local ok, text = pcall(point, first+d)
            out[#out+1] = ok and text or "?"
        end
        return table.concat(out,"/")
    end
    return string.format("body=%.3f win=%s/%s D0=%s D1=%s off=%s L=%s R=%s",body,
        tostring(win0),tostring(win1),state(0),state(1),
        read("VEHICLE::GET_VEHICLE_NUM_OF_BROKEN_OFF_PARTS",nil,"count"),side(57),side(70))
end
local function traceDoors(now, car, body, win0, win1)
    local ok, text = pcall(doorSample, car, body, win0, win1)
    if not ok then text = "unavailable" end
    if text ~= doorLast or now >= doorKeep then
        vh.log("N15door "..text)
        doorLast, doorKeep = text, now + 5000
    end
end

local function clear()
    doorLast, doorKeep = nil, 0
    previous, sampleDue, burstUntil, nextKeep = nil, 0, 0, 0
    if active then
        travel, reference, settling, history, hubError=nil,nil,nil,{},false
        nextAudio,cadence=0,90
    end
    if active then vh.log("N15FX off") end
    candidate, active, lastState, nextPanel = nil, false, "", 0
end
local function forget()
    clear()
    last, heading, contact, status, shooting = nil, nil, nil, nil, false
    entering, watchUntil, sampleAt, rapidUntil, shotAt = false, 0, 0, 0, 0
end
local function event(text)
    vh.log("N15 event " .. text)
end
local function roma(car)
    return car and car ~= 0 and native("ENTITY::DOES_ENTITY_EXIST", car)
        and native("ENTITY::IS_ENTITY_A_VEHICLE", car) and vh.model_key(car) == key
end
local function motion(car, tag, force)
    local h = native("ENTITY::GET_ENTITY_HEADING", car)
    local hit = native("ENTITY::HAS_ENTITY_COLLIDED_WITH_ANYTHING", car)
    local delta = heading and ((h - heading + 180) % 360 - 180) or 0
    if force or math.abs(delta) >= 25 or hit ~= contact then
        event(string.format("%s yaw=%.1f step=%.1f contact=%s",tag,h,delta,tostring(hit)))
    end
    heading, contact = h, hit
end
local function observe(now, ped)
    if not last or now >= watchUntil then forget(); return end
    local firing = native("PED::IS_PED_SHOOTING", ped)
    local shot = firing and not shooting and now >= shotAt
    shooting = firing
    if shot then
        event("shot on foot")
        rapidUntil, shotAt = now + 1800, now + 400
    end
    if not shot and now < sampleAt then return end
    sampleAt = now + (now < rapidUntil and 80 or 300)
    local car = native("PLAYER::GET_PLAYERS_LAST_VEHICLE")
    local state = "missing"
    if car and car ~= 0 then
        if car ~= last then state = "changed"
        elseif roma(car) then state = "same" end
    end
    if state ~= status then event("last vehicle=" .. state) end
    if state == "same" then motion(car, "outside", shot or status ~= state) end
    status = state
end
local function tick(now)
    local ped = native("PLAYER::PLAYER_PED_ID")
    if not ped or ped == 0 or not native("ENTITY::DOES_ENTITY_EXIST", ped) then forget(); return end
    if native("PED::IS_PED_GETTING_INTO_A_VEHICLE", ped) then
        if last and not entering then event("entry started") end
        entering = true
        clear()
        return
    end
    if entering then
        if last then event("entry state ended") end
        entering, sampleAt = false, now + 500
    end
    if not native("PED::IS_PED_SITTING_IN_ANY_VEHICLE", ped) then
        if active then
            watchUntil, sampleAt, status = now + 90000, now + 600, nil
            event("left seat")
        end
        clear()
        if last then observe(now,ped) end
        return
    end
    local car = native("PED::GET_VEHICLE_PED_IS_USING", ped, false)
    if not roma(car) or not native("PED::IS_PED_SITTING_IN_VEHICLE", ped, car) then forget(); return end
    if candidate ~= car then
        clear()
        if last then event(car == last and "seat handle same" or "seat handle changed") end
        candidate, since = car, now
        vh.log("N15 seat pending")
        return
    end
    if now - since < 1200 then return end
    if not active then
        if car ~= last then heading, contact = nil, nil end
        active, last = true, car
        vh.log("N15FX start")
        event("seated stable")
    end
    local speed = native("ENTITY::GET_ENTITY_SPEED", car)
    local motor = native("VEHICLE::GET_VEHICLE_ENGINE_HEALTH", car)
    if now>=nextAudio then
        vh.log(string.format("N15FX %.3f %.1f",speed,motor))
        nextAudio=now+90
    end
    watchHubs(now,car,speed)
    traceImpact(now,car,speed,motor)
    cadence=(speed>.15 or now<burstUntil) and 40 or 90
    if now < nextPanel then return end
    nextPanel = now + 500
    local body = native("VEHICLE::GET_VEHICLE_BODY_HEALTH", car)
    local left = native("VEHICLE::IS_VEHICLE_WINDOW_INTACT", car, 0)
    local right = native("VEHICLE::IS_VEHICLE_WINDOW_INTACT", car, 1)
    local state = string.format("body=%.3f front0=%s front1=%s",body,tostring(left),tostring(right))
    traceDoors(now,car,body,left,right)
    motion(car,"seated",lastState~=state)
    if state ~= lastState then vh.log("N15 panels " .. state); lastState = state end
end
vh.log("N15FX ready")
vh.on_frame(function()
    if stopped then return end
    local now = vh.ticks()
    if now < nextTick then return end
    local ok, why = pcall(tick,now)
    if not ok then forget(); stopped=true; vh.log("N15FX stopped " .. tostring(why)) end
    nextTick = now + (active and cadence or (last and 38 or 200))
end)

-- Roma 75.1: native vehicle storage. Read-only evidence for the last vehicle
-- we saw the player sit in. No world search, PAD interception or door writes.
-- The shipped ViceMenu uses the old aliases for several 1.0.2.1 natives.
do
    local stock=0xAB50F48174204E80
    local probe,seatStart,confirmed,driver,model,leaveUntil,signature
    local due,muted=0,false
    local nextDoor,stamp,lastDoor=0,0,nil
    local function reset()
        probe,seatStart,confirmed,driver,model,leaveUntil,signature=nil,nil,nil,nil,nil,nil,nil
        lastDoor=nil
    end
    local function valid(e)
        return e and e~=0 and native("ENTITY::DOES_ENTITY_EXIST",e)
    end
    local function identity(car)
        if not valid(car) or not native("ENTITY::IS_ENTITY_A_VEHICLE",car) then return end
        local hash=vh.model_key(car)
        if hash==key then return "roma" end
        if hash==stock then return "carbonizzare" end
    end
    local function panel(now,car,phase)
        if now<nextDoor then return end
        nextDoor=now+450
        local function at(j)
            local p=native("ENTITY::GET_WORLD_POSITION_OF_ENTITY_BONE",car,j)
            local v=native("ENTITY::GET_OFFSET_FROM_ENTITY_GIVEN_WORLD_COORDS",car,p)
            return string.format("%.0f,%.0f,%.0f",v.x*1000,v.y*1000,v.z*1000)
        end
        local function door(d)
            return string.format("%s/%.2f/%s",tostring(native("VEHICLE::_IS_VEHICLE_DOOR_BROKEN",car,d)),
                native("VEHICLE::_0x098A5D55219FEBD4",car,d),
                tostring(native("VEHICLE::IS_VEHICLE_WINDOW_INTACT",car,d)))
        end
        local line=string.format("%s body=%.3f alpha=%d D0=%s D1=%s L=%s/%s R=%s/%s/%s/%s",
            phase,native("VEHICLE::GET_VEHICLE_BODY_HEALTH",car),native("ENTITY::GET_ENTITY_ALPHA",car),
            door(0),door(1),at(58),at(69),at(71),at(75),at(78),at(82))
        line=line.." QL="..at(342).."/"..at(344).." QR="..at(345).."/"..at(347)
        if lastDoor~=line or now>=stamp then
            vh.log("N15panel71 "..line)
            lastDoor,stamp=line,now+4000
        end
    end
    local function distance(a,b)
        local d=math.sqrt((a.x-b.x)^2+(a.y-b.y)^2+(a.z-b.z)^2)
        if not (d>=0 and d<10000) then error("invalid position") end
        return d
    end
    -- These labels describe samples, not permissions or inventory transfers.
    -- In 69/71/73, rest was 0-16 mm, moving included 102-183 mm and
    -- the raised position was about 363 mm. Only the game reports full open.
    local function classify(ratio,gap,full,broken)
        if broken==true then return "broken" end
        if type(full)~="boolean" or type(broken)~="boolean" or
           type(ratio)~="number" or not (ratio>=0 and ratio<=1.001 and gap<2) then return "unknown" end
        if full then return (gap>.02 and ratio>0) and "full" or "unknown" end
        if ratio<=.005 and gap<=.02 then return "closed" end
        if ratio>.005 and gap>.02 then return "raised" end
        return "unknown"
    end
    local function sample(now,car,ped)
        local p=native("ENTITY::GET_ENTITY_COORDS",ped,false)
        local center=native("ENTITY::GET_ENTITY_COORDS",car,false)
        if distance(center,p)>7 then return 500 end
        local lock=native("ENTITY::GET_WORLD_POSITION_OF_ENTITY_BONE",car,17)
        if distance(lock,p)>3.5 then return 250 end
        if model=="roma" then pcall(panel,now,car,"outside") end
        local latch=native("ENTITY::GET_WORLD_POSITION_OF_ENTITY_BONE",car,21)
        local gap=distance(lock,latch)
        local ratio=native("VEHICLE::_0x098A5D55219FEBD4",car,5)
        local full=native("VEHICLE::IS_VEHICLE_DOOR_FULLY_OPEN",car,5)
        local broken=native("VEHICLE::_IS_VEHICLE_DOOR_BROKEN",car,5)
        local state=classify(ratio,gap,full,broken)
        -- Entity ids here are compared only; never dereference a prompt handle.
        local who=native("PED::_0x23E1FA79050558B9")
        local target=native("_UNNAMED::_0x277BE279758C4C86",ped)
        local prompt=native("_UNNAMED::_0x181FBBDEB92ED425") & 0xffffffff
        local function relation(e)
            if not e or e==0 then return "none" end
            return e==car and "car" or "other"
        end
        local line=string.format("model=%s state=%s prompt=%08X focus=%s target=%s",
                                  model,state,prompt,relation(who),relation(target))
        if line~=signature then
            local function flag(value)
                return type(value)=="boolean" and tostring(value) or "?"
            end
            local angle=type(ratio)=="number" and ratio>=0 and ratio<=1.001 and
                        string.format("%.3f",ratio) or "?"
            vh.log("N15boot751 "..line..string.format(" ratio=%s gap_mm=%.0f full=%s broken=%s",
                   angle,gap*1000,flag(full),flag(broken)))
            signature=line
        end
        return 100
    end
    local function watch(now)
        local ped=native("PLAYER::PLAYER_PED_ID")
        if not valid(ped) or native("PED::IS_PED_GETTING_INTO_A_VEHICLE",ped) then
            reset(); return 500
        end
        if driver~=ped then reset() end
        if native("PED::IS_PED_SITTING_IN_ANY_VEHICLE",ped) then
            local car=native("PED::GET_VEHICLE_PED_IS_USING",ped,false)
            local name=identity(car)
            if not name or not native("PED::IS_PED_SITTING_IN_VEHICLE",ped,car) then
                reset(); return 750
            end
            if car~=probe or name~=model or leaveUntil then
                reset()
                probe,driver,model,seatStart=car,ped,name,now
            end
            if now-seatStart>=1200 then
                confirmed=true
                if name=="roma" then pcall(panel,now,car,"seat") end
            end
            return 500
        end
        if not confirmed then reset(); return 600 end
        if not leaveUntil then leaveUntil=now+120000; return 600 end
        if now>=leaveUntil then reset(); return 600 end
        -- Only use this frame's native return value. Never pass probe to the game.
        local car=native("PLAYER::GET_PLAYERS_LAST_VEHICLE")
        if car~=probe or identity(car)~=model then reset(); return 600 end
        return sample(now,car,ped)
    end
    vh.on_frame(function()
        if muted then return end
        local now=vh.ticks()
        if now<due then return end
        local ok,delay=pcall(watch,now)
        if ok then due=now+delay
        else
            muted=true;reset()
            vh.log("N15boot751 observation stopped")
        end
    end)
    vh.log("N15boot751 native ready")
end
