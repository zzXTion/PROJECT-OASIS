-- PROJECT VISHVA | Read-only local test drive. Numbers are rig indices from
-- the validated vehicle files. Never evaluate package contents or set a pose.
local text = vh.read_file("models.txt") or ""
local token, rows = text:match("^VO1 ([0-9a-f]+)\n(.*)$")
if not token or #token ~= 12 then return end
local rigs = {}
for key, line in rows:gmatch("([0-9a-f]+) ([%d %-]+)\n") do
    local indices = {}
    for number in line:gmatch("%-?%d+") do indices[#indices+1] = tonumber(number) end
    if #key == 16 and #indices == 18 then rigs[key] = indices end
end
local n, fmt=vh.native,string.format
local nextAt, keep, last, untilAt, signature, since = 0, 0, nil, 0, nil, 0
local function valid(e)
    return e and e~=0 and n("ENTITY::DOES_ENTITY_EXIST",e)
end
local function lookup(car)
    if not valid(car) or not n("ENTITY::IS_ENTITY_A_VEHICLE",car) then return end
    local k=fmt("%016x",vh.model_key(car))
    if rigs[k] then return k end
end
local function optional(what,...)
    local ok,v=pcall(n,what,...)
    if ok then return v end
end
local function layout(car)
    local x=optional("VEHICLE::GET_VEHICLE_LAYOUT_HASH",car)
    return type(x)=="number" and math.tointeger(x) and fmt("%08x",x&0xffffffff) or "?"
end
local function code(what,car)
    local x=optional(what,car)
    return type(x)=="number" and math.tointeger(x) and math.abs(x)<1000 and tostring(math.tointeger(x)) or "?"
end
local function ratio(car,id)
    local ok,x=pcall(n,"VEHICLE::_0x098A5D55219FEBD4",car,id)
    if ok and type(x)=="number" and x>=0 and x<=1 then return fmt("%.3f",x) end
    return "?"
end
local function millimetres(p)
    return fmt("%.0f,%.0f,%.0f",p.x*1000,p.y*1000,p.z*1000)
end
local function coord(car,what,...)
    local function relative(...)
        local pt=n(what,...)
        local p=n("ENTITY::GET_OFFSET_FROM_ENTITY_GIVEN_WORLD_COORDS",car,pt)
        if not (math.abs(p.x)<12 and math.abs(p.y)<12 and math.abs(p.z)<12) then return "?" end
        return millimetres(p)
    end
    local ok,value=pcall(relative,...)
    return ok and value or "?"
end
-- ViceMenu's GET_ENTITY_BONE_INDEX_BY_NAME takes an integer name key
-- (iEi). Match the workshop's metaKey, including the original case.
-- Only use indices actually returned for this driver on this sample.
local function boneNames(name)
    local keys={}
    for _,s in ipairs({name:lower(),name:upper(),name}) do
        local x=0
        for i=1,#s do
            x=((x+s:byte(i))*1025)&0xffffffff
            x=x~(x>>6)
        end
        x=(x*9)&0xffffffff
        keys[#keys+1]=((x~(x>>11))*32769)&0xffffffff
    end
    return keys
end
local headNames,pelvisNames=boneNames("SKEL_Head"),boneNames("SKEL_Pelvis")
local function boneIndex(ped,keys)
    for _,key in ipairs(keys) do
        local i=optional("ENTITY::GET_ENTITY_BONE_INDEX_BY_NAME",ped,key)
        if type(i)=="number" and math.tointeger(i) and i>0 and i<8192 then return i end
    end
end
local function driverBones(car,ped)
    local h,b=boneIndex(ped,headNames),boneIndex(ped,pelvisNames)
    if not h or not b or h==b then return end
    local function point(i)
        local world=n("ENTITY::GET_WORLD_POSITION_OF_ENTITY_BONE",ped,i)
        if world.x==0 and world.y==0 and world.z==0 then return end
        local p=n("ENTITY::GET_OFFSET_FROM_ENTITY_GIVEN_WORLD_COORDS",car,world)
        if math.abs(p.x)<12 and math.abs(p.y)<12 and math.abs(p.z)<12 and
            (p.x~=0 or p.y~=0 or p.z~=0) then return p end
    end
    local head,pelvis=point(h),point(b)
    if not head or not pelvis then return end
    local dz=head.z-pelvis.z
    local distance=math.sqrt((head.x-pelvis.x)^2+(head.y-pelvis.y)^2+dz^2)
    if dz<0.1 or distance<0.25 or distance>1.2 then return end
    return millimetres(head).." "..millimetres(pelvis)
end
local function status(car)
    return " "..layout(car).." "..code("VEHICLE::GET_VEHICLE_DOOR_LOCK_STATUS",car).." "..
        code("VEHICLE::GET_VEHICLE_MAX_NUMBER_OF_PASSENGERS",car)
end
local scanAt,reportAt,previous,held,pressAt=0,0,nil,false,0
-- A nearby car is not necessarily the entry task's target. Never scan while
-- walking or holding the key. Only a fresh press permits one nearby lookup.
local function approach(ped,now)
    local down=optional("PAD::IS_CONTROL_PRESSED",0,0xCEFD9220)
    local press=down and not held and now>=pressAt
    held=down
    if press then pressAt=now+1500 end
    if not press and now<scanAt then return end
    local trying=optional("PED::IS_PED_GETTING_INTO_A_VEHICLE",ped)
    scanAt=now+((trying or press) and 110 or 380)
    if not trying and not press then previous=nil return end
    local car,phase
    if trying then
        car=optional("PED::GET_VEHICLE_PED_IS_ENTERING",ped,false)
        phase="enter"
    end
    if not valid(car) then
        if not press then return end
        local pos=optional("ENTITY::GET_ENTITY_COORDS",ped,false)
        if type(pos)~="table" then return end
        for _,axis in ipairs({"x","y","z"}) do
            if type(pos[axis])~="number" or not (math.abs(pos[axis])<1000000) then return end
        end
        car=optional("VEHICLE::GET_CLOSEST_VEHICLE",pos,7.6,0,70)
        phase="press"
    end
    local key=lookup(car)
    if not key then previous=nil return end
    local tag=key..phase
    if not press and previous==tag and now<reportAt then return end
    previous,reportAt=tag,now+1100
    local prefix="VO1 "..token.." "..key.." "..tostring(now).." P "
    local detail=status(car).." "..ratio(car,0).." "..ratio(car,1).." "..coord(car,"ENTITY::GET_ENTITY_COORDS",ped,false)
    if press and phase=="enter" then vh.log(prefix.."press"..detail) end
    vh.log(prefix..phase..detail)
end
local checkAt=0
local function sample(now)
    if now<checkAt then return end
    checkAt=now+35
    local ped=n("PLAYER::PLAYER_PED_ID")
    if not valid(ped) then last=nil return end
    local sitting=n("PED::IS_PED_SITTING_IN_ANY_VEHICLE",ped)
    if not sitting then approach(ped,now) else held,previous=false,nil end
    if now<nextAt then return end
    nextAt=now+110
    local key,car,phase,newDriver
    if sitting then
        car=n("PED::GET_VEHICLE_PED_IS_USING",ped,false)
        key=lookup(car)
        if not key or n("VEHICLE::GET_DRIVER_OF_VEHICLE",car)~=ped then last=nil return end
        if last~=car or now>untilAt then since,signature,newDriver=now,nil,true end
        phase=now-since>=1800 and "drive" or "settle"
        last,untilAt=car,now+6000
    elseif last and now<=untilAt then
        car=n("PLAYER::GET_PLAYERS_LAST_VEHICLE")
        if car~=last then last=nil return end
        key=lookup(car)
        if not key then last=nil return end
        phase="exit"
    else last=nil return end
    local motion=phase.." "..ratio(car,0).." "..ratio(car,1)
    if signature==motion and now<keep then return end
    signature,keep=motion,now+(phase=="drive" and 1100 or 180)
    local header="VO1 "..token.." "..key.." "..tostring(now).." "
    if newDriver then vh.log(header.."P driver"..status(car)) end
    local indices=rigs[key]
    local function read(i)
        if indices[i]<0 then return "?" end
        return coord(car,"ENTITY::GET_WORLD_POSITION_OF_ENTITY_BONE",car,indices[i])
    end
    local name=layout(car)
    local root,cam="?","?"
    if phase~="exit" then
        root=coord(car,"ENTITY::GET_ENTITY_COORDS",ped,false)
        cam=coord(car,"CAM::GET_GAMEPLAY_CAM_COORD")
    end
    vh.log(header.."S "..motion.." "..name.." "..root.." "..cam.." "..read(1).." "..read(2).." "..read(3).." "..read(4))
    vh.log(header.."F "..read(5).." "..read(6).." "..read(7).." "..read(8))
    for _,i in ipairs({9,14}) do
        vh.log(header..(i==9 and "L " or "R ")..read(i).." "..read(i+1).." "..read(i+2).." "..read(i+3).." "..read(i+4))
    end
    if phase=="drive" then
        local known,model=pcall(vh.model_key,ped)
        local id=known and type(model)=="number" and math.tointeger(model) and model~=0 and fmt("%016x",model) or "?"
        local ok,points=pcall(driverBones,car,ped)
        vh.log(header.."H "..id.." "..(ok and points or "? ?"))
    end
end
local stopped=false
vh.log("VO1 "..token.." ready")
vh.on_frame(function()
    if not stopped and not pcall(sample,vh.ticks()) then
        stopped=true
        vh.log("VO1 "..token.." stopped")
    end
end)
