// Photos use the same basename in both locales. Each group follows one action to a visible result.
export const chapters = [
  {
    id:'import', stage:'web', short:['导入车辆','Import'], heading:['从一辆车开始','Start with a car'],
    panels:[
      ['showroom',['先试试展厅里的 AEON E','Try the showroom car'],
        ['打开车辆工坊，点展台右下角的「编辑样车」。车门、轮组和灯区都已分好。第一次做车可以沿用这套设置，只改一个地方，方便进游戏对照。',
         'Open the Vehicle Workshop and choose Edit sample at the lower right of the turntable. The doors, wheels and lights are already grouped. For your first build, change one thing so it’s easy to spot in game.'],
        ['点「编辑样车」进入编辑器。「开门」只控制展厅预览。','Use Edit sample to open the editor. The door button only previews the showroom car.']],
      ['import',['换成自己的模型','Use your own model'],
        ['点「导入车辆」→「选择模型文件」，或把带内嵌贴图的四轮车 .glb 拖进窗口。拿到的是 .oasis 工程，就从「打开作品」进入。用样车练习可以跳过这一步。',
         'Choose Import vehicle → Choose model file, or drop in a four-wheel car as a .glb with embedded textures. For an .oasis file, use Open project. Skip this step if you’re following along with the sample.'],
        ['导入前保留原文件，确认左右车门与四个轮组可以单独选中。','Keep the original file. You’ll want to select both doors and all four wheels separately.']]
    ]
  },
  {
    id:'fit',stage:'web',short:['分件与调试','Fit & test'],heading:['让车门和轮子动对地方','Check what moves'],
    panels:[
      ['parts',['选中左前门，看看哪里亮了','Select the left front door'],
        ['先在「整车」核对车头朝向和尺寸，再进「分件」。选中左前门时，门板、侧窗和后视镜应该一起高亮，车顶和前翼子板要留在原地。选错了就把多余的零件移回车身组。',
         'Check the car’s scale and front direction first. In Parts, select the left front door. Its panel, window and mirror should light up together. If the roof or front fender lights up too, move those pieces back to the body group.'],
        ['AEON E 的左前门由 8 个分件组成。其他模型按实际结构分组。','The AEON E uses eight parts for this door. Your model may need a different grouping.']],
      ['doors',['开门，再转动车轮','Swing the doors and turn the wheels'],
        ['到「车门」缓慢拖动试开角度，从正侧面看铰链有没有跑出车身。样车用蝶翼门，普通车先用侧开。门开了，玻璃留在原地，就回「分件」检查绑定。',
         'In Doors, sweep through the opening angle. Watch the hinge from the side. The sample uses butterfly doors. For a conventional car, start with a side hinge. If the glass stays behind, check its group in Parts.'],
        ['再到「车轮」检查轮心，轮胎应绕轴转动。进座舱用第一人称检查视线。','In Wheels, check that each tyre spins around its axle. Use the first-person view in Cabin to check the sightline.']]
    ]
  },
  {
    id:'lights',stage:'web',short:['调整灯光','Lights'],heading:['把近光灯调成一条光带','Build a continuous headlight'],
    panels:[
      ['lights',['同一块灯罩，两种灯效','Two styles on the same lens'],
        ['进「灯光 / 排气 / 车牌」的「灯光」，选「连续灯面」和「左近光」。切到车头检查橙色范围。缺了一截就用「追加区域」沿灯罩补选，避开车漆。再检查右近光、尾灯和转向灯。',
         'Open Lights in the fittings panel. Choose Continuous and Left low beam. Check the orange area from the front. If part of the strip is missing, add a region on the lens, avoiding painted panels. Check the right low beam, tail lights and indicators too.'],
        ['要独立灯珠就选「点阵灯」再调间距。切换模式会保留圈选区域。','For individual LEDs, switch to Dot matrix and adjust the spacing. Your selected regions stay in place.']]
    ],
    note:['先点「保存作品」。下载的 .oasis 包含源模型和设置，换到 Windows 版后可继续编辑。','Use Save project now. The .oasis file contains the source and settings so you can continue in the Windows app.']
  },
  {
    id:'build',stage:'web',short:['生成与检查','Build'],heading:['生成三档模型','Build all three detail levels'],
    panels:[
      ['build',['取一个不会撞车的编号','Choose a unique vehicle ID'],
        ['进「完成」→「检查与生成」。给新车一个独立 ID，用小写英文字母、数字和下划线，最多 48 个字符。样车的 ID 是 tushek_aeon_e。同 ID 会更新已有车辆，想保留两辆就先改 ID。',
         'Open Finish → Check & deliver. Use up to 48 lowercase letters, digits and underscores for the ID. The sample uses tushek_aeon_e. Reusing an ID updates the existing car. Pick a different ID to keep both.'],
        ['点「生成并检查」，等待基础、中、高三档模型全部完成。','Choose Build & check and wait for the base, mid and high detail models.']],
      ['export',['先看检查结果，再交付','Read the build report'],
        ['检查三档模型和车门、轮组的提示。若缺少绑定，回到对应面板修正后重新生成。按「独立新增」走可以保留原车，给新车单独的菜单项。',
         'Check every detail level and review warnings for the doors and wheels. Correct missing bindings and rebuild. Use Add new to give the car its own menu entry and keep the original vehicle.'],
        ['网页可以导出独立车辆包。如果刚改了车型 ID 或分件，记得再次保存作品，把最新的 .oasis 工程带到 Windows 版。','The browser can export an independent bundle. If you changed the ID or parts, save your project again. Take the latest .oasis file to Windows.']]
    ],
    note:['浏览器能预览、编辑和生成。写入本机车库需要 Windows 版、已有的启动器、匹配的游戏文件和 VISE。','The web editor handles previews, editing and builds. Installation requires the Windows app, a local launcher, matching game files and VISE.']
  },
  {
    id:'garage',stage:'windows',short:['安装到车库','Install'],heading:['把成品装进车库','Install the build on Windows'],
    panels:[
      ['setup',['确认游戏目录和存档','Match the game folder and save'],
        ['先备份存档和模组，退出游戏与启动器。解压整个 Windows 包，运行 PROJECT OASIS.exe，打开「一键配置」。确认常用启动器、VISE 0.9.0 和完整的 1.0.2.1 游戏目录属于同一套环境。',
         'Back up your saves and mods, then close the game and launcher. Extract the entire Windows ZIP. Run PROJECT OASIS.exe and open Quick setup. Check that the launcher, VISE 0.9.0 and complete 1.0.2.1 game folder belong together.'],
        ['图中以 VODKA 为例。选好存档再点「开始配置」。桌面版截图使用示例路径和车库数据，请按本机目录选择。','This example uses VODKA. Choose a save before you click Start setup. Windows screenshots use sample paths and garage data. Select your own folders.']],
      ['add',['打开作品，重新生成并入库','Open the project and build again'],
        ['Windows 版点「打开作品」，选择先前保存的 .oasis。确认车型 ID，在「检查与生成」重新生成，展开「独立新增」，点「将成品加入车库」。如果已勾选自动入库，等候完成提示即可。',
         'On Windows, use Open project to load your .oasis file. Confirm the ID, run Build & check again, expand Add new and choose Add this build to garage. If automatic installation is selected, wait for the confirmation.'],
        ['更新旧样车时沿用同一 ID。启用内置样车只适合使用原样车，自己的修改要重新生成。','Keep the same ID to update an older sample. To use your edits, build your project instead of enabling the stock sample.']],
      ['garage',['看到「已启用」再启动','Look for Enabled'],
        ['打开「我的车库」，核对车辆名称、ID 和「已启用」。点击「打开 VODKA」或当前启动器的按钮，再在启动器里点 Play。安装时如果游戏一直开着，要完整退出再启动一次。',
         'In My Garage, verify the name, ID and Enabled status. Open VODKA or your selected launcher and press Play there. If the game was running when you installed the car, exit fully and start a new session.'],
        ['找不到新车时，先核对车库底部的启动配置是否就是刚才安装的那一套。','If the car is missing, check that the launcher at the bottom uses the same configuration you installed into.']]
    ],
    note:['更换 VODKA 版本时可选「继承其他车库进度」。先核对来源和时间。存档只复制一次，两边之后各自保存。','Switching VODKA versions? Check the source and time before choosing Copy progress from another garage. Each garage saves separately after the copy.']
  },
  {
    id:'spawn',stage:'game',short:['游戏内刷车','Spawn'],heading:['进游戏，刷出你的车','Spawn your car in game'],
    panels:[
      ['ready',['先确认用的是哪套菜单','Check which menu is installed'],
        ['看配置完成页上的菜单热键。进入游戏，等角色可以自由行动，再找一块空地。下方选你安装的菜单，按顺序找到新车。',
         'Check the menu key on the setup screen. Enter the game, wait until you can move freely and find an open area. Select your installed menu below and follow the path to your car.'],
        ['这里显示的是工坊 F4 菜单。改过按键就使用你自己的热键。','This setup uses the workshop F4 menu. Use your assigned key if you changed it.']]
    ]
  }
]
