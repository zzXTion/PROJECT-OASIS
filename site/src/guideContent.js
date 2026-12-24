// Keep the two languages together and resolve photos by panel name and active language.
const panel=(name,sub,steps,caption)=>({name,sub,steps,caption})
const chapter=(id,short,heading,panels,options={})=>({id,short,heading,panels,stage:'web',...options})

export const chapters=[
  chapter('import',['导入车辆','Import'],['用内置样车练手，或换成自己的车','Choose the sample or bring your own car'],[
    panel('showroom',['先用内置样车走一遍','Start with the built-in sample'],[
      ['网页版和 Windows 版都自带 AEON E。在展台右下角点「编辑样车」进入工坊。「开门」只控制展台上的预览。',
       'The web editor and Windows app both include the AEON E. Choose Edit sample at the lower right of the turntable. The door button only previews the car in the showroom.'],
      ['拖动空白处转动车身，滚轮缩放。用上方的正面、左侧、车尾和俯视看同一个零件。迷失角度时点「重置视角」。',
       'Drag the background to orbit and scroll to zoom. Compare the same part from Front, Left, Rear and Top. Use Reset view to get your bearings back.'],
      ['第一次练习可以只改车漆。记住颜色，把其他参数留在原值，最后进游戏就能一眼认出这次生成的车。',
       'For a first run, change only the paint. Keep the other settings as they are so you can recognise this build when you spawn it.']
    ],['用内置样车可以跳过下方的文件导入，直接从「整车」开始。','Using the sample? Skip file import and go straight to Vehicle.']),
    panel('import',['导入自己的 GLB','Import your GLB'],[
      ['保留一份原始模型。准备带内嵌贴图的四轮车 .glb，尽量把门板、侧窗、车轮和方向盘做成可分别选择的网格。',
       'Keep a copy of the source. Prepare a four-wheel .glb with embedded textures. Separate meshes for door panels, side windows, wheels and the steering wheel make it easier to bind moving parts.'],
      ['选「导入车辆」→「选择模型文件」，也可以把 .glb 拖进窗口。模型放在目录里时，用「选择文件夹」查找。已有 .oasis 工程用「打开作品」。',
       'Choose Import vehicle → Choose model file, or drop the .glb into the window. Use Choose folder to find a model in a directory. For a saved .oasis file, use Open project.'],
      ['绕车看一圈，核对贴图、左右轮和车身是否齐全。整车缺色先检查 GLB 的贴图是否打包，车头朝侧面则留到下一步校正。',
       'Orbit the car and check the textures, body and wheels on both sides. If colour is missing everywhere, check the embedded textures. Correct a sideways car in the next step.']
    ],['.glb 是原模型，.oasis 保存原模型和编辑设置。继续上次的工作时，打开后者。','A .glb is the source model. An .oasis file keeps the model and your settings together. Reopen it to resume editing.'])
  ],{note:['网页可以编辑、生成并导出。安装到游戏需要 Windows 版、匹配的游戏目录、启动器和 VISE。已在 Windows 版制作的作品可以直接在本机继续。','The browser can edit, build and export. Installation requires the Windows app, matching game files, a launcher and VISE. If you started on Windows, stay in the app.']}),
  chapter('vehicle',['整车','Vehicle'],['先让车头、比例和驾驶位对上','Set the front, scale and driving side'],[
    panel('vehicle',['整车设置','Vehicle setup'],[
      ['打开「整车」并查看正面。看到侧面就用「旋转 90°」，看到车尾就用「掉头」。正确时，前灯面向你，两侧轮胎分列左右。',
       'In Vehicle, check the Front view. Use Rotate 90° if you see a side, or Flip if you see the rear. Both headlights should face you, with a tyre on either side.'],
      ['展开「模型比例与车型」，按源文件选米、厘米或毫米。对照真实车长核对尺寸。若一辆跑车长达几百米，先检查单位。',
       'Open Scale and class. Choose metres, centimetres or millimetres to match the source. Compare the length with the real car. A sports car hundreds of metres long is a sign to check units.'],
      ['按实际车门和座位选座舱，再选驾驶侧。样车是双门双座、左舵。新模型点「自动整理零件」，已整理的样车可以直接「查看分件」。',
       'Match the cabin to the door and seat count, then set Driving side. The sample has two doors, two seats and left-hand drive. Choose Group parts on a new model or Inspect parts on the pre-grouped sample.']
    ],['分组会用到车头方向。重设车头与座舱会还原分组前的归属，返工前先存一份作品。','Grouping depends on the front direction. Reset layout restores the earlier assignments, so save a copy before using it.'])
  ]),
  chapter('parts',['分件','Parts'],['弄清哪些零件应该一起动','Group the parts that move together'],[
    panel('parts',['左前门的零件归属','Front left door assignments'],[
      ['在「高亮大件」选择左前门，切到左侧。橙色应覆盖门板、随门移动的玻璃和后视镜。观察门缝，车顶和前翼子板应留在车身组。',
       'Choose the front left door under Highlight group and switch to Left. Orange should cover the panel, moving window and door-mounted mirror. The roof and front fender should stay with the body.'],
      ['点选漏掉的零件，或从分件列表找到它。把「此分件归属」改成左前门。多选进去的固定件移回车身，再切换高亮组复查。',
       'Pick a missing piece on the model or select it from the list. Set Move this part to the front left door. Return any fixed pieces to the body, then switch groups to verify the result.'],
      ['依次检查右门、四个轮位和方向盘。点「编辑所选部件」进入相应工具。误删时从「已删除的分件」选中零件并点「恢复」。',
       'Repeat for the other door, all four wheels and the steering wheel. Edit selected part jumps to the related tool. If you delete a part accidentally, select it in the removed parts list and choose Restore.']
    ],['图中 AEON E 的左前门有 8 个分件。自己的车只需确认该跟着门动的都在这一组。','The AEON E has eight pieces on this door. Your count can differ. Check that everything attached to the moving door is included.'])
  ]),
  chapter('doors',['车门','Doors'],['从门缝检查铰链和开启方向','Trace the hinge and test the swing'],[
    panel('doors',['车门开合预览','Door motion preview'],[
      ['先选左前门。普通车选「向外开」，像样车这样的蝶翼门选「向上开」。点击门板，或拖动「试开预览」观察半开时的间隙。',
       'Start with the front left door. Choose Outwards for a conventional hinge or Upwards for a butterfly door like the sample. Click the panel or drag Preview to inspect the gap halfway through the swing.'],
      ['若门板向车内穿，选「自定义」→「沿缝划线」，沿铰链位置依次点两处。想让门抬高，也可以用「拖门定方向」向上拖打开的门板。',
       'If the door cuts into the cabin, choose Custom → Trace seam and mark two points along the hinge. To lift the panel higher, use Drag to aim and pull the open door upwards.'],
      ['点「慢放一次」看前缘有没有蹭到翼子板。左右结构对称再「镜像到对侧」，换到另一边独立复查。',
       'Use Slow replay to watch the front edge clear the fender. If the doors are symmetrical, choose Mirror to other side and check the opposite side separately.']
    ],['滑杆只负责试开。整扇门绕错位置转，调整门轴。只有窗户留在原地，就回「分件」修正归属。','The slider previews the swing. If the entire door pivots in the wrong place, adjust the hinge. If only the glass stays behind, fix its assignment in Parts.'])
  ]),
  chapter('paint',['外观','Paint'],['换车身颜色，保留玻璃和饰条','Repaint the body and keep the trim'],[
    panel('paint',['主漆范围与匹配色','Paint selection and matched colour'],[
      ['打开「外观」，在「车身主色」里挑一个明显的颜色，或在「自定义车色」输入 #204fb3，跟着图里的蓝色做一次。',
       'Open Paint and choose a distinct Body colour. To follow this example, enter #204fb3 in Custom colour for the blue finish shown here.'],
      ['点「高亮主漆范围」。检查前盖、车门和车顶。点选遗漏的面板并设「随主色」，把误染的饰条、碳纤维等改为「保留原色」。',
       'Choose Highlight paint. Inspect the bonnet, doors and roof. Select a missed panel and choose Match paint. Use Keep original on trim or carbon fibre that picked up the body colour.'],
      ['看不到色板时，展开「贴图和车漆设置」。按样车选「原色图集」和「游戏主漆 + 保留其他原色」，再从两侧核对材质边界。',
       'If the swatches are hidden, expand Textures and paint settings. Try the sample’s Source atlas and Game paint + source details options. Check both sides where different materials meet.']
    ],['游戏会匹配接近的车漆色。图中的 #204fb3 对应 #0637c2。后面的截图继续用原车白色，便于对照各项设置。','The game uses the closest available paint. Here #204fb3 maps to #0637c2. Later screenshots use the original white finish for comparison.'])
  ]),
  chapter('wheels',['车轮','Wheels'],['把轮心放到轮拱中间','Centre each wheel in its arch'],[
    panel('wheels',['左前轮与轮距','Front left wheel and track'],[
      ['选左前轮。样车用「游戏轮胎 + 模型轮毂」。源车自带完整轮胎和轮毂时，也可以试「模型整轮」，再看胎壁有没有重叠。',
       'Select Front left. The sample uses Game tyres + model rims. If your model includes complete tyres and rims, try Complete model wheels and check for overlapping sidewalls.'],
      ['切到左侧，用前后位置把轮心移到轮拱中央，再调轮心高度。用正面检查前轮轮距，顺着翼子板看轮胎是否伸出车身。',
       'From Left, use Position to centre the hub in the arch, then adjust Wheel height. Switch to Front and use Track to bring the tyres just inside the fenders.'],
      ['同一根轴的左右两轮同步调整。选后轮再做一次，从车尾复查后轮轮距。调乱了可以只「还原本轴」。',
       'Both wheels on an axle move together. Select a rear wheel and repeat, checking the rear track from Rear. Use Reset axle to undo changes to that axle alone.']
    ],['看不到滑杆时，点「检查选中轮组的零件」，确认同一轴左右轮都已分组。进游戏还要打满方向检查轮胎会不会擦到车身。','Missing sliders? Choose Review wheel parts and check both sides of the axle in Parts. In game, turn to full lock and look for tyres clipping through the body.'])
  ]),
  chapter('lights',['灯光、排气与车牌','Lights, exhaust & plates'],['把灯、排气口和车牌装对位置','Place the lights, exhausts and plates'],[
    panel('lights',['灯光','Lights'],[
      ['进「灯光」，在正面视角选「左近光」。用「连续灯面」做整条灯带，用「点阵灯」做独立灯珠。先看橙色区域是否只落在灯罩上。',
       'Open Lights and select Left low beam from Front. Choose Continuous for a light strip or Dot matrix for individual LEDs. Check that the orange selection stays on the lens.'],
      ['新灯区点「圈选填充」，已有灯面缺一块就点「追加区域」。沿着灯罩边缘逐点描出轮廓。点错可用退格键撤销一点，按 Enter 或点「填充」确认。',
       'Use Draw area for a new outline or Add area for a missing section. Click around the edge of the lens. Backspace removes the last point. Press Enter or choose Fill to apply.'],
      ['检查右近光，再切到「车尾」。依次选「左尾灯」和「左刹车灯」，看两块橙色选区合起来是否覆盖整条红色灯带。右侧也检查一遍。',
       'Check the right low beam, then switch to Rear. Select Left tail light and Left brake light in turn. Together, the two orange selections should cover the red strip. Repeat on the right.'],
      ['在「尾灯和刹车灯」下保留默认的「整条增亮」。生成时，同侧两块选区会合并。开灯后整条亮起，踩刹车时整条增亮，松开后恢复尾灯亮度。',
       'Under Tail and brake lights, keep Brighten full strip selected. The build combines both areas on each side. The full strip lights up with the lights on, brightens when you brake and dims again when you release the pedal.'],
      ['如果刹车灯有独立灯位，选「分开点亮」。切换模式会保留原选区。转向灯和倒车灯始终单独设置，点阵灯的间距也可以单独调。',
       'For dedicated brake lights, choose Separate. Switching modes keeps both selections. Indicators and reverse lights stay independent. In Dot matrix mode, use Spacing to adjust the distance between LEDs.']
    ],['图中只高亮了正在编辑的左尾灯。要让整条灯带随刹车增亮，请保留尾灯和刹车灯两项功能。单独停用其中一项会让车辆改用分开控制。','The picture highlights only the left tail light currently being edited. Keep both tail and brake functions enabled for full-strip braking. Disabling just one function switches the vehicle to separate controls.']),
    panel('sources',['编辑光源','Edit light sources'],[
      ['选「左近光」和「连续灯面」，放大车头。1.0.0 会沿窄灯带排点，在圆灯和宽灯面的中间也铺上光源。「编辑光源」旁的数字是当前灯组的光源数。',
       'Choose Left low beam and Continuous, then zoom in on the front. Version 1.0.0 follows the centre of narrow strips and fills the middle of round and wide lenses. The number beside Edit light sources is the count for this function.'],
      ['点「编辑光源」。点选橙点，或从「当前灯点」列表选择一个点，再拖动手柄。展开「精确输入」按毫米调整位置。X、Y、Z 的正方向分别是向右、向前、向上。',
       'Choose Edit light sources. Click an orange point or choose one from Selected point, then drag the handle. Open Precise values to adjust the position in millimetres. Positive X moves right, Y moves forward and Z moves up.'],
      ['点「添加光源」，再用「在车上点选」放到灯罩上。选中多余的点后用「删除光源」移除，删掉最后一个点会关闭该灯组。左右对称时，用「镜像到对侧」复制整组灯位。',
       'Choose Add source, then Pick on model to place it on the lens. Select an unwanted source and choose Remove. Removing the last one turns that function off. For symmetrical lights, Mirror side copies the entire layout to the opposite side.'],
      ['「撤销」只退回上一步。「恢复原布局」会清除这组的手动光源，找回之前的选区或自动灯位。想保留手动布局，直接「保存作品」即可。',
       'Undo reverses the last change. Restore layout discards the manual sources for this function and brings back the previous area or automatic positions. To keep your manual layout, choose Save project.']
    ],['图中选中的是左近光的第 43 个光源。光源位置决定灯面哪里发亮。要调整照在路面上的光束方向，请改「外偏角」和「俯仰角」。',
       'The example shows point 43 on the left low beam. Source positions control where the lens lights up. To aim the beam on the road, adjust Spread and Pitch.']),
    panel('exhaust',['排气','Exhaust'],[
      ['纯电车会隐藏「排气」。想跟着图练习，先保存 AEON E 的纯电版，到「性能 → 手动调教」选「燃油车」，再回「灯光、排气与车牌 → 排气」。',
       'Electric mode hides Exhaust. To follow the example, save the electric AEON E, select Combustion in Power → Manual, then return to Lights, exhaust & plates → Exhaust.'],
      ['先试「自动」，或按实际管口数选 1、2 或 4。图中用两个排气口示范定位。在「当前排气口」选中一个，点「在车上点选」对准出口中心。也可以从单个管口开始，用「镜像添加」生成对称的另一个。',
       'Try Auto or select 1, 2 or 4 to match your pipes. This example uses two outlets. Pick a pipe under Selected outlet and use Pick on model to mark its centre. For a symmetrical pair, you can also start with one outlet and use Mirror.'],
      ['切换侧面和车尾，调整「喷射方向」与「喷射俯仰」，让箭头指向车外并避开后杠和车牌。展开「精确输入」可按毫米微调位置。',
       'Compare side and rear views. Adjust Exhaust aim and Exhaust pitch so each arrow points outwards and clears the bumper and plate. Open Precise values to adjust positions in millimetres.']
    ],['从 1.0.2 起，工坊会按管口位置生成排气骨架。橙色标记是当前选中的管口。要设置回火，请至少保留一个排气口。','From 1.0.2, OASIS builds the exhaust rig from the outlet positions. The selected outlet is orange. Keep at least one outlet for backfire.']),
    panel('plates',['车牌','Plates'],[
      ['分别检查前牌和后牌。保留原模型的牌面选「沿用模型」，需要游戏生成的牌面选「游戏车牌」，无需车牌的一侧选「不安装」。',
       'Check Front and Rear separately. Choose Source plate to keep the model’s plate, Game plate to place a game-generated plate, or Off to leave that end clear.'],
      ['选「游戏车牌」后，拖动圆点或「在车上点选」到牌框中心。用车牌朝向和牌面上沿调正文字方向，再从侧面检查是否嵌进保险杠。',
       'For a Game plate, drag the marker or use Pick on model at the centre of the recess. Adjust Plate yaw and Top edge, then check from the side for clipping into the bumper.'],
      ['按实际安装位置选「跟随对象」。装在保险杠上就跟随车身，装在活动盖板上则选对应盖板。核对原模型是否还留有重叠牌面。',
       'Use Attach to and choose the mounting surface. Attach a bumper plate to the body, or a lid-mounted plate to that lid. Check for a second plate left in the source mesh.']
    ],['样车前牌关闭，后牌使用游戏车牌，固定在车身上。正后方应能看清整块牌面。','The sample has no front plate. Its rear game plate is attached to the body. The entire face should be visible from behind.'])
  ]),
  chapter('cabin',['座舱','Cabin'],['让驾驶员看得见路，也坐得进去','Check the driving position and headroom'],[
    panel('cabin',['主驾与第一人称视野','Driver position and first-person view'],[
      ['选「主驾」，将标记拖到坐垫上，或用「在模型取点」定位。微调按钮每次移动 1 厘米，按住 Shift 时每次移动 1 毫米。',
       'Select Driver. Drag the marker onto the seat cushion or use Pick surface. Each adjustment moves it 1 cm. Hold Shift for 1 mm steps.'],
      ['关门后切换杰森和露西亚，分别检查头顶余量。参考值不足 3 厘米时可用「留出头部空间」降低座位。对称座舱可「同步另一侧」，再检查副驾。',
       'With the doors closed, compare Jason and Lucia for headroom. If the estimate is below 3 cm, try Make room to lower the seat. In a symmetrical cabin, use Match other side and verify the passenger seat.'],
      ['选「第一人称」看仪表、挡风玻璃和路面。拖动环视，WASD 移动，Q/E 升降。这里只移动相机，坐姿要回「主驾」调整。',
       'Use First person to check the instruments, windscreen and road. Drag to look, use WASD to move and Q/E to change height. These keys move the camera. Return to Driver to change the seat.'],
      ['把「方向盘」转轴对准方向盘中心。若只有转轴在动，回「分件」检查方向盘的绑定。四座车型还要逐一检查后排。',
       'Align the Steering pivot with the centre of the steering wheel. If the wheel stays still, check its binding in Parts. Check both rear seats on four-seat cars.']
    ],['角色切换用于比较坐高。进游戏上下车一次，确认头部、手臂和车顶的实际间距。','The character selector compares seated heights. In game, get in and out and check the actual clearance around the head and arms.'])
  ]),
  chapter('power',['性能','Power'],['手动调教，或套用原车参数','Tune by hand or use a stock setup'],[
    panel('power',['试车与声浪','Test drive & audio'],[
      ['打开「性能 → 手动调教」。先保留 AEON E 的「纯电车」设置，在「原生声浪」里选 Neon 或 Raiden。纯电车用单挡，回火、涡轮和换挡调校会隐藏。',
       'Open Power → Manual. Keep the AEON E on Electric and choose Neon or Raiden under Engine audio. The EV uses one gear and hides exhaust flames, turbo and shift tuning.'],
      ['在「模拟试车」按住油门，看车速和转速曲线怎么变。松开油门滑行，再踩刹车。用 W、↑ 或手柄 RT 加速，用 S、↓ 或 LT 制动。',
       'In Test drive, hold Throttle and watch speed and RPM rise. Release it to coast, then brake. Accelerate with W, ↑ or RT on a controller. Brake with S, ↓ or LT.'],
      ['Windows 版点「试听原车」，可从本机 1.0.2.1 游戏中读取支持的引擎或电机片段。首次使用会询问是否从 PyPI 下载 31.2 MB 的 imageio-ffmpeg 0.6.0，本地缓存约占 88 MB。',
       'On Windows, Listen to car reads supported engine or motor clips from your local 1.0.2.1 game files. On first use, OASIS asks to download imageio-ffmpeg 0.6.0 from PyPI (31.2 MB). Its local cache uses about 88 MB.'],
      ['网页版或暂不支持的车型可点「导入录音」，选择一段转速稳定的 WAV 或 MP3。试听时音高和音量随转速变化，录音不会随作品导出。',
       'On the web or for an unsupported car, choose Load audio and pick a WAV or MP3 recorded at steady RPM. Pitch and volume follow the simulated RPM. The recording stays out of the exported project.']
    ],['图中的 D 表示单挡电驱。试车台用于比较不同设置下的加速和换挡，实际驾驶感受和完整声浪请进游戏确认。','The D on the right shows the single-speed electric drive. Use the bench to compare launches and shifts. Check the handling and full audio mix in game.']),
    panel('flame',['回火火焰','Exhaust flames'],[
      ['从 1.0.2 起，新建独立燃油车默认使用「运动原色」火焰和「高性能」特效组。用样车练习时，先保存纯电版，再切到「手动调教 → 燃油车」。图中用的是「赛道」预设和 Thrax 声浪。',
       'In 1.0.2 and later, new combustion add-ons start with Sport flames and the Performance VFX set. To try this on the sample, save the electric version first, then choose Manual → Combustion. The example uses the Track preset and Thrax audio.'],
      ['到「灯光、排气与车牌 → 排气」确认至少有一个排气口，再回「性能」。没有排气口时，生成器会跳过「运动原色」。选择彩色火焰时，需要先补上排气口才能生成。',
       'Check for at least one outlet in Lights, exhaust & plates → Exhaust, then return to Power. With no outlet, the builder skips Sport flames. If you choose a custom colour, you must add an outlet before building.'],
      ['点「回火火焰」下方的当前组合，展开「动力、回火与传动细调」。想保留原生侧焰就选「运动原色」。想换颜色可选蓝、红或白。先只改颜色，保留「原生车辆特效组」方便比较。',
       'Click the current combination under Exhaust flame to open Engine, exhaust and transmission. Choose Sport to keep the extra side flame, or try Blue, Red or White. Leave Vehicle VFX set unchanged so you can compare colours.']
    ],['图中选了蓝色火焰，特效组仍为「高性能」。更换特效组也会影响车辆的其他特效。','Here the flame is Blue and the VFX set is still Performance. Changing the VFX set also affects other vehicle effects.']),
    panel('recommend',['恢复推荐组合','Flame defaults'],[
      ['打开旧作品时，工坊会保留原来的火焰和特效组。要改用新车的默认组合，在「性能 → 回火火焰」点「应用推荐」。声浪和动力调校保持原样。',
       'Older projects keep their flame and VFX choices. To use the new defaults, choose Power → Exhaust flame → Use recommended. This keeps your engine audio and power settings.'],
      ['看到「运动原色 · 高性能」和「已用推荐」后，保存作品。更新已安装的独立车时，退出游戏，沿用原车型 ID 重新生成并加入车库，再启动游戏试车。',
       'Look for Sport · Performance and the Recommended label, then save the project. To update an installed add-on, close the game, rebuild with the same vehicle ID, add the build to your garage and restart the game.']
    ],['图中仍是「蓝色 · 高性能」，右侧按钮可恢复推荐组合。游戏决定回火的触发时机，请进游戏确认火焰效果。','The button beside Blue · Performance restores the recommended pair. The game decides when flames appear. Check the result in game.']),
    panel('shift',['换挡调校','Shift tuning'],[
      ['在「手动调教」下选择多挡燃油车，打开「模拟试车 → 换挡调校」。图中全油门升挡设为 6750 rpm，扭矩曲线末点为 9000 rpm，工坊写入的升挡比例就是 75%。变速箱最高速度和升降挡延迟也会写入车辆。',
       'In Manual, choose a combustion setup with multiple gears. Open Test drive → Shift tuning. OASIS saves the full-throttle upshift as a fraction of the final RPM on the torque curve. With a 9,000 rpm endpoint, 6,750 rpm gives 75%. Gearbox max speed and both shift delays also carry over to the car.'],
      ['「试车台 · 模拟降挡 (rpm)」只随作品保存。填入 2100，升到二挡以上，松油或轻刹，观察何时降挡。生成车辆时会排除这项模拟设置。',
       'Set Preview · Downshift RPM to 2,100. Reach second gear or higher and coast or brake gently to see when the bench shifts down. OASIS saves this setting in the project and leaves it out of the vehicle build.'],
      ['从 1.0.2 起，「游戏 · 降挡候选值（实验）」提供低值 0.34、默认 0.53、高值 0.70，也可输入区间内的数值。候选值会写入车辆，试车台表现保持不变。每次只改这一项，重新生成并入库，在游戏里用同一路段比较。',
       'Game · Downshift candidate (experimental) was added in 1.0.2. Pick Low 0.34, Stock 0.53 or High 0.70, or enter a value in that range. OASIS writes it to the car and leaves the bench unchanged. Vary only this value, rebuild and reinstall, then compare runs on the same road in game.'],
      ['不指定候选值时，新车使用 0.53。沿用同一 ID 更新手动调教的燃油车时，工坊会保留旧值。要单独重置这一项，请明确点「默认 0.53」。',
       'If you leave the candidate unset, a new car uses 0.53. Updating a manually tuned combustion car with the same ID keeps its stored value. Choose Stock 0.53 explicitly to reset just this field.']
    ],['降挡候选值是实验性参数。图中的 0.70 会写入车辆，与试车台的 2100 rpm 互不联动。它如何影响游戏中的降挡、能否换算成转速，目前都没有定论。','The 2,100 rpm preview and the 0.70 candidate are independent. The candidate is experimental. Its effect on downshifts and any conversion to RPM remain unverified.']),
    panel('stock',['套用原车','Use stock car'],[
      ['从 1.0.3 起，打开「性能 → 套用原车」，就能从 170 款四轮陆地载具中选择。可按类别筛选，也可输入车型名或 ID。试着搜索 thrax，选择 Truffade Thrax。',
       'In 1.0.3 or later, open Power → Use stock car to browse 170 four-wheel land vehicles. Filter by class or search by name or ID. Try typing thrax and select Truffade Thrax.'],
      ['先看右侧的驱动方式、挡位和车重。预览时左侧试车台仍用当前设置。图中「变速箱最高速度原值」显示的是游戏参数 90.3，模拟车速请看左侧的 km/h 读数。',
       'Check the drivetrain, gear count and mass on the right. The bench still uses your current setup. Gearbox max (raw) shows the game parameter 90.3. Read the simulated speed in km/h on the left.'],
      ['「随原车声浪」默认勾选。动力类型兼容时，可以取消勾选，保留手动选择的声浪。类型不匹配时，工坊会自动勾选。确认后点「应用参数」。',
       'Use stock sound is on by default. If the powertrains are compatible, clear it to keep your manual audio choice. Otherwise, OASIS keeps the box checked. Select Apply settings to activate the setup.']
    ],['预览中的 Thrax 为四驱、7 挡、1960 kg。此时「手动调教」仍然高亮，点「应用参数」才会切换。','The Thrax preview shows AWD, seven gears and 1,960 kg. The highlighted Apply settings button means the change is still pending.']),
    panel('applied',['确认与切换','Switch setups'],[
      ['右侧出现「当前 · Truffade Thrax」后，再踩油门比较起步和换挡。独立车沿用原车的扭矩曲线、齿比、车重、悬挂和操控，保留自己的车型 ID、车身和轮位。',
       'Once Active · Truffade Thrax appears, try another launch and compare shifts. The add-on inherits the stock torque curve, gearing, mass, suspension and handling. It keeps its own ID, body and wheel positions.'],
      ['要换一辆原车，点「更换」，选车后再次「应用参数」。原车模式按所选车的特效组处理回火。要自己改火焰或换挡，切回「手动调教」即可恢复先前的手动设置。',
       'To try another car, choose Change, pick a model and apply its settings. Stock mode uses that car’s effects for backfire. Switch to Manual to recover your previous tuning and edit flames or shifts again.'],
      ['在原车模式下点「保存作品」，可一并保存原车选择和手动调校。要保留这套操控，生成后选「独立新增」。如果选「替换原车」，游戏仍使用替换目标的操控。',
       'Choose Save project while the stock setup is active to keep both the stock selection and your manual tuning. Build and choose Add new to keep the selected handling. Replace keeps the handling of the vehicle you replace.']
    ],['右侧显示当前原车，顶部仍是 AEON E。峰值功率、试车台车速和转速均为估算。含原车参数的车库请用 1.0.3 或更高版本管理。','The active setup is on the right and the project still says AEON E. Peak power, bench speed and RPM are estimates. Manage garages that use stock setups with 1.0.3 or later.'])
  ]),
  chapter('physics',['物理','Physics'],['对照车身检查碰撞和车损','Check collision and damage against the body'],[
    panel('physics',['碰撞精度和检查说明','Collision detail and checks'],[
      ['先用「标准」碰撞精度生成一次。把侧面、车头和车尾的外轮廓记下来，特别留意宽体轮拱、低矮前唇以及突出的尾部。',
       'Build once with Standard collision detail. Inspect the side, front and rear profiles, especially wide arches, a low splitter or an extended tail.'],
      ['生成后展开技术报告，查看碰撞体、车损单元和相关提示。若实车还没碰到障碍就停下，或车身已经穿入障碍，改用「精细轮廓」重新生成再比较。',
       'After building, inspect the Technical report for collision shapes, damage cells and warnings. If the car stops short of an obstacle or clips into it, rebuild with Contour and compare.'],
      ['游戏内找一根细柱，用低速分别测试车头和车侧。看接触点、外板变形和侧窗受击位置，再检查开门、转向和修复后的表现。',
       'In game, approach a narrow post slowly, first with the nose and then from the side. Compare the contact point with panel and window damage. Check door movement and steering again after repairs.']
    ],['以接触位置是否吻合为准。需要重新对照的两版作品，保存时用不同文件名。','Judge the result by where contact occurs. Save the versions under separate filenames if you want to compare them later.'])
  ],{note:['现在点「保存作品」或按 Ctrl+S。换电脑或从网页转到 Windows 版时，带走最新的 .oasis 文件。修改了车型 ID 或其他设置后要再存一次。','Use Save project or Ctrl+S now. Take the latest .oasis file to Windows or another computer. Save again if you change the vehicle ID or any settings.']}),
  chapter('build',['生成与检查','Build & check'],['生成三档模型，读懂检查结果','Build and inspect all three detail levels'],[
    panel('build',['给新车一个独立编号','Choose an ID for this version'],[
      ['点左下角「完成」，或点右上角「检查与生成」，在「检查与交付」中展开「车辆名称与编号」。记下车型 ID，方便稍后核对车库。',
       'Choose Finish at the bottom left or Build & check at the top right. In Check & deliver, expand Vehicle name & ID. Note the ID so you can find this build in the garage.'],
      ['用 1 至 48 位小写英文字母、数字和下划线。样车是 tushek_aeon_e。想保留白色原版和蓝色练习版，可给后者用 aeon_blue_01。更新已有独立车才沿用同一 ID。',
       'Use 1–48 lowercase letters, digits or underscores. The sample is tushek_aeon_e. To keep the white original and the blue exercise, use aeon_blue_01 for the latter. Reuse an ID to update an existing add-on.'],
      ['点面板内的「生成并检查」，等待基础、中、高三档模型处理完毕。完成后检查车身轮廓、轮胎和玻璃。若改过参数，点「重新生成」。',
       'Choose Build & check in the panel. Wait for the base, mid and high models to finish. Inspect the silhouette, tyres and glass. Rebuild after any changes.']
    ],['文件名用于区分工程。独立车型 ID 决定车库里更新的是哪一辆车。','Filenames distinguish editable projects. The vehicle ID determines which add-on gets updated in the garage.']),
    panel('export',['检查提示，再选交付方式','Review the checks and choose a delivery option'],[
      ['看到「三档模型已检查」后，展开「查看检查提示」。门窗或轮组绑定有误就回「分件」，灯区有误回「灯光」。修正、保存，再生成一次。',
       'When All detail levels checked appears, open View check notes. Return to Parts for door, window or wheel bindings, and Lights for lens issues. Correct the issue, save and rebuild.'],
      ['本教程用「独立新增」，原车保留，新车有单独的菜单项。选「替换原车」时要再选目标车型，游戏里使用目标车的名称和操控。',
       'This guide uses Add new. It keeps the stock car and gives your build a separate entry. With Replace, pick the target vehicle and look for that original name and handling in game.'],
      ['网页可以「导出独立车辆包」交付成品。想接着调车，请再次「保存作品」，用最新的 .oasis 在 Windows 版打开。已经在 Windows 生成的成品可直接入库。',
       'On the web, Export independent bundle produces a finished package. To keep editing, use Save project again and open the latest .oasis on Windows. A finished build in the Windows app can go straight into the garage.']
    ],['图中已完成离线检查，仍有 5 条提示可查看。是否能在当前游戏环境加载，还要通过车库和实车验证。','This build passed the offline checks and still has five notes to read. Verify installation and registration in your own game setup.'])
  ]),
  chapter('garage',['安装到车库','Install'],['把成品装进实际使用的车库','Install in the garage you launch from'],[
    panel('setup',['一键配置，核对目录和存档','Match the launcher, game and saves'],[
      ['先退出游戏和启动器，备份存档与模组。把 Windows ZIP 完整解压到可写目录，保留同目录的 DLL，运行 PROJECT OASIS.exe 并打开「一键配置」。',
       'Close the game and launcher. Back up your saves and mods. Extract the full Windows ZIP into a writable folder, keep the DLLs beside PROJECT OASIS.exe and run it. Open Quick setup.'],
      ['确认启动器、VISE 0.9.0 和完整的 1.0.2.1 游戏目录属于同一套配置。识别到多个版本时，核对实际使用的启动器路径，再选择存档并「开始配置」。',
       'Match the launcher, VISE 0.9.0 and complete 1.0.2.1 game directory. If several versions are detected, check the path of the launcher you actually use, select the save and choose Start setup.'],
      ['安装独立车前确认支持「可新增和替换」。若显示「仅替换原车」，先检查游戏文件、文件覆盖和启动注册设置。记下配置完成页显示的菜单热键。',
       'Check for Add-ons and replacements. If you see Replacements only, review the game files, file overrides and startup registration. Note the menu shortcut on the setup result screen.']
    ],['桌面版截图使用示例路径和车库数据。按本机目录选择，尤其要核对启动器版本和存档时间。','Windows screenshots use example paths and garage data. Choose your own folders and check the launcher version and save timestamp.']),
    panel('add',['打开最新作品并入库','Open the latest project and install it'],[
      ['从网页过来，点「打开作品」载入最新 .oasis，确认预览颜色和车型 ID。若只是想先练习，Windows 版也能直接「编辑样车」。',
       'Coming from the browser? Use Open project to load your latest .oasis. Check the paint and ID. For a fresh exercise, Edit sample is also available in the Windows app.'],
      ['在 Windows 版重新「生成并检查」。如果刚才就在此处完成生成，直接展开「独立新增」，确认是否保留本机可编辑副本。',
       'Run Build & check in the Windows app. If the current build is already complete there, open Add new and choose whether to keep an editable copy on this device.'],
      ['带贴图的车辆入库时，工坊会自动校验原版（约 186 MiB）或扩展版（约 197 MiB）车辆贴图库。若提示校验失败，检查提示中的 ttdb_vehicles.ttpf 路径和车库所选的游戏目录，无需手动替换游戏文件。',
       'For cars with custom textures, OASIS checks the original vehicle texture pool (about 186 MiB) or the extended one (about 197 MiB) automatically. If verification fails, check the ttdb_vehicles.ttpf path in the message and the game folder selected in My Garage. Keep your existing game files.'],
      ['点「将成品加入车库」。如果已选择自动入库，等待完成提示。先确认成品已加入，再关闭编辑器。',
       'Choose Add this build to garage. If automatic installation is selected, wait for confirmation. Check that the build was added before closing the editor.']
    ],['升级工坊会保留已安装的成品。要更新灯光、回火或动力，先保存作品并退出游戏，沿用原 ID 重新生成、入库，再启动游戏。想保留两版对照时，给新车换一个 ID。','Updating OASIS keeps your installed cars. To update lights, flames or power, save your edits, close the game, rebuild with the same ID and add the car to the garage again. Restart the game. Use a different ID to keep both versions.']),
    panel('garage',['核对启用状态，再打开启动器','Confirm the car is enabled before launch'],[
      ['打开「我的车库」，对照刚才的名称、车型 ID 和「已启用」状态。如果同名车有好几辆，以 ID 为准。',
       'Open My Garage. Match the name and ID and look for Enabled. Use the ID to distinguish cars with the same display name.'],
      ['核对车库底部的启动配置。点「打开 VODKA」或当前启动器的按钮，再在启动器内点 Play。若安装时游戏仍开着，完整退出后重新启动。',
       'Check the launch configuration at the bottom of the garage. Open VODKA or your selected launcher, then press Play there. If the game was running during installation, exit fully and start a fresh session.']
    ],['独立车在游戏启动时注册。进游戏找不到车时，先确认本次启动用的就是安装时的配置。','Add-ons register at startup. If a car is missing, first check that you launched the configuration you installed into.'])
  ],{stage:'windows',note:['更换 VODKA 版本时可选「继承其他车库进度」。先核对来源和时间，默认保留已有进度。复制后两边独立保存。','When switching VODKA versions, check the source and timestamp before choosing Copy progress from another garage. Existing progress is kept by default. The garages save independently after copying.']}),
  chapter('spawn',['游戏内刷车','Spawn'],['进游戏，刷出你的车','Spawn your car in game'],[
    panel('ready',['核对菜单热键','Check the menu shortcut'],[
      ['先看配置完成页显示的菜单。图中装的是工坊 F4 菜单。如果装的是 VISE Menu，就走下方的 Insert 路线。修改过热键时以实际设置为准。',
       'Check the setup result. This example uses the workshop F4 menu. For VISE Menu, follow the Insert route below. Use your assigned shortcut if you changed it.'],
      ['等角色可以自由行动后，找一块空地。下方选择已安装的菜单，按路线找到新车。若改过 ID，照车库里的实际条目找。',
       'Wait until you can move freely and find a clear area. Select your installed menu below and follow the path. If you changed the ID, use the entry shown in your garage.']
    ],['下方用菜单路径演示两种刷车方式。样车使用默认 ID，自己的车型以入库时的编号为准。','The menu diagrams below use the default sample ID. Look for the ID you installed if yours differs.'])
  ],{stage:'game'})
]
