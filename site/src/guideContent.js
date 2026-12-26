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
      ['Windows 新导入的车会先问「给这辆车起名」。保留默认 ID，或用 1 至 48 个小写字母、数字和下划线自定义。可选填 F4 菜单名称，再点「开始调整」。',
       'On Windows, a fresh import opens Name your vehicle. Keep the default ID or enter 1–48 lowercase letters, digits or underscores. Add an optional F4 menu name and choose Start editing.'],
      ['网页用户和打开旧作品的玩家可在「整车」里核对车型 ID。沿用同一个 ID 会更新车库里的独立车。想另存一辆蓝色样车，可以用 aeon_blue_01。',
       'In the web editor or a saved project, check the ID in Vehicle. Reusing an ID updates the matching add-on in the garage. Give the blue sample its own ID, such as aeon_blue_01, to keep both cars.']
    ],['.glb 是原模型，.oasis 保存原模型和编辑设置。继续上次的工作时，打开后者。','A .glb is the source model. An .oasis file keeps the model and your settings together. Reopen it to resume editing.'])
  ],{note:['网页可以编辑、生成并导出。安装到游戏需要 Windows 版、匹配的游戏目录、启动器和 VISE。已在 Windows 版制作的作品可以直接在本机继续。','The browser can edit, build and export. Installation requires the Windows app, matching game files, a launcher and VISE. If you started on Windows, stay in the app.']}),
  chapter('vehicle',['整车','Vehicle'],['先让车头、比例和驾驶位对上','Set the front, scale and driving side'],[
    panel('vehicle',['整车设置','Vehicle setup'],[
      ['打开「整车」并查看正面。看到侧面就用「旋转 90°」，看到车尾就用「掉头」。正确时，前灯面向你，两侧轮胎分列左右。',
       'In Vehicle, check the Front view. Use Rotate 90° if you see a side, or Flip if you see the rear. Both headlights should face you, with a tyre on either side.'],
      ['先看显示的车长。工坊会根据外形估算单位，车型默认跟随座舱。尺寸明显偏差时才展开「调整比例与车型」，按原文件选择米、厘米或毫米。',
       'Compare the displayed length with the real car. OASIS estimates units from the shape and sets the class from the cabin. If the size looks wrong, open Scale & class and choose m, cm or mm to match the file.'],
      ['核对车门、座位和驾驶侧。样车是双门双座、左舵。新模型点「确认并查看分件」。已整理的样车可以直接打开「分件」。',
       'Check the doors, seats and driving side. The sample has two doors, two seats and left-hand drive. For a new model, choose Confirm & inspect parts. On a grouped sample, open Parts directly.']
    ],['分组会用到车头方向。重设车头与座舱会还原分组前的归属，返工前先存一份作品。','Grouping depends on the front direction. Reset layout restores the earlier assignments, so save a copy before using it.'])
  ]),
  chapter('parts',['分件','Parts'],['弄清哪些零件应该一起动','Group the parts that move together'],[
    panel('parts',['左前门的零件归属','Front left door assignments'],[
      ['把鼠标放到门板上查看归属。想看整扇门，展开「高亮大件与整组绑定」，选择左前门。门上的侧窗、内衬和后视镜应随门移动，车顶和翼子板应留在原处。',
       'Hover over the panel to see its group. Open Highlight & bind groups and pick the front left door. Check that the moving window, liner and door-mounted mirror belong to it. The roof and fender should stay put.'],
      ['点选漏掉的零件，看清整片高亮范围，再改「此分件归属」。如果座椅、另一扇门或大片车身也亮了，先按下方步骤检查能否拆开。',
       'Pick a missing part and check the entire highlight before changing its group. If it also covers a seat, the opposite door or a large body panel, check whether the selection can be split first.'],
      ['点「玻璃」，从车尾找误归到玻璃的横向灯条。只有灯条本身高亮时才点「改为尾灯带」，再「去灯光页检查」实际亮起的范围。',
       'Choose Glass and check the rear for a light bar grouped with the windows. If only the bar is highlighted, choose Assign to rear light bar, then Check in Lights to inspect the lit area.']
    ],['同一辆车的不同 GLB 也可能分成不同数量的零件。用实际开门和转向的效果判断归属是否正确。','Two GLBs of the same car can have different part counts. Test door movement and steering to check the assignments.']),
    panel('split',['一点击就选中一大片，怎么办？','What if a click selects too much?'],[
      ['先保存一份作品。在「分件」点选目标，展开「选中了一整块，能拆开吗？」。若已经整理，点「检查选中的网格」。',
       'Save a copy of the project. In Parts, pick the piece and expand Can I split this selection? If the car is grouped, choose Check selected mesh.'],
      ['如果原件含有互不相连的部分，按提示「撤销整理并选中原件」→「拆开不相连的网格」。重新整理后逐块核对车门、侧窗、车轮与方向盘。拆错时可「撤销上次拆分」。',
       'If the original contains separate pieces, use Ungroup & select original, then Split loose parts. You can undo the last split. Group the parts again and check each door, side window, wheel and the steering wheel.'],
      ['自动整理可能漏掉内衬，也可能把车灯、玻璃或饰条分到错误的组。如果门板与车身连成同一张表面，或分件过于复杂，这里无法沿门缝任意切开。请在原建模软件中分件，重新导出 GLB 再导入。',
       'Automatic grouping can miss liners or misplace lamps, glass and trim. The splitter cannot cut an arbitrary door seam through a continuous surface. For joined or overly complex geometry, separate the parts in the modelling tool and import a fresh GLB.']
    ],['图中左前门外板的原件有 3 块独立网格。若都该随门移动，可以保留现状。','The highlighted front left door panel contains three loose pieces. Keep them together if they should all move with the door.'])
  ]),
  chapter('doors',['车门','Doors'],['从门缝检查铰链和开启方向','Trace the hinge and test the swing'],[
    panel('doors',['车门开合预览','Door motion preview'],[
      ['先选左前门。普通车选「向外开」，像样车这样的蝶翼门选「向上开」。点击门板，或拖动「试开预览」观察半开时的间隙。',
       'Start with the front left door. Choose Outwards for a conventional hinge or Upwards for a butterfly door like the sample. Click the panel or drag Preview to inspect the gap halfway through the swing.'],
      ['若门板向车内穿，选「自定义」→「沿缝划线」，沿铰链位置依次点两处。想让门抬高，也可以用「拖门定方向」向上拖打开的门板。',
       'If the door cuts into the cabin, choose Custom → Trace seam and mark two points along the hinge. To lift the panel higher, use Drag to aim and pull the open door upwards.'],
      ['如果门开了，内衬却没动，点「开门选内衬和饰条」。在门保持打开时选中遗留的内衬，确认只高亮该动的部分，再让它随这扇门移动。固定件选「固定到车身」。',
       'If the door opens without its liner, choose Pick liner or trim with door open. Pick the piece left behind. Check the highlight, then make it follow that door. Use Attach to body for stationary pieces.'],
      ['关门再打开，点「慢放一次」检查门缝和内衬。左右结构对称时再「镜像到对侧」，换边独立复查。四门车也要分别试开两扇后门。',
       'Close and reopen the door. Use Slow replay to check the seam and liner. If the doors are symmetrical, mirror to the other side and inspect it separately. On a four-door car, test both rear doors as well.'],
      ['若有「可补门边」，在「核对位置」逐处比较「查看原样」和「查看补面」。确认列表中的缺口都需要补齐，再勾选「导出时补齐这些门边」。只看预览不会改变导出结果。',
       'If Door edges to fill appears, use Inspect location to compare Show original and Show fill at each gap. Select Fill these door edges on export only if you want all listed gaps filled. Previewing leaves the export setting unchanged.']
    ],['整扇门绕错位置转时调整门轴。只有一块留在原地时，先查该零件归属。若点到连成一体的车身，先回「分件」检查拆分条件。','Adjust the hinge if the entire door pivots in the wrong place. Check assignments if only one piece stays behind. If picking it also selects the body, review the split options in Parts.'])
  ]),
  chapter('paint',['外观','Paint'],['换车身颜色，保留玻璃和饰条','Repaint the body and keep the trim'],[
    panel('paint',['主漆范围与匹配色','Paint selection and matched colour'],[
      ['打开「外观」，点「车身主色」下方的蓝色色块。图中蓝色为 #204fb3。下方的「主漆质感」控制光泽等表面效果，保留自动即可。',
       'Open Paint and pick the blue swatch under Body colour. The example uses #204fb3. Leave the finish on Auto to keep the model’s surface properties.'],
      ['用「高亮主漆范围」查看哪些面板会改色。展开「选择改色部件」，把漏掉的面板设为「随主色」，饰条设为「保留原色」。想留赛车涂装时，注意使用主漆可能覆盖原贴图。',
       'Use Highlight paint to check coverage. Open Choose parts to recolour, set a missing panel to Match paint and set trim to Keep original. Check for a texture replacement warning before repainting a livery.'],
      ['颜色没变化时，检查「贴图和车漆设置」里的「原色图集」与「游戏主漆 + 保留其他原色」。部分透明混合贴图无法改色。「查看部件用色」可查哪些部件保留原材质或仅在导出时固定颜色。',
       'If the paint stays the same, check Source atlas and Game paint + source details in Textures and paint settings. Some blended materials cannot be recoloured. Inspect the part list to see which pieces keep their material or get a fixed colour at export.']
    ],['游戏会匹配接近的车漆色。图中的 #204fb3 对应 #0637c2。后面的截图继续用原车白色，便于对照各项设置。','The game uses the closest available paint. Here #204fb3 maps to #0637c2. Later screenshots use the original white finish for comparison.'])
  ]),
  chapter('wheels',['车轮','Wheels'],['把轮心放到轮拱中间','Centre each wheel in its arch'],[
    panel('wheels',['左前轮与轮距','Front left wheel and track'],[
      ['选左前轮，切到左侧，用「前后位置」把轮心移到轮拱中央。切到正面，用「轮距」调到轮胎刚好收在翼子板内。选后轮再做一次，从车尾复查。',
       'Select Front left. From the left side, use Position to centre the hub in the arch. Switch to Front and use Track to bring the tyres just inside the fenders. Repeat for the rear wheels and check from behind.'],
      ['在「轮拱间隙」分别调前轴和后轴。同一轴左右同步，输入 +5 会把车轮上移 5 毫米，缩小间隙。下方估算取左右两侧较小的间隙。「还原」只重置高度，「还原本轴全部位移」也会重置轮距和前后位置。',
       'Adjust each axle under Wheel arch gap. Enter 5 to raise both wheels by 5 mm and reduce the gap. The estimate shows the smaller clearance on that axle. Reset restores height alone. Reset all axle offsets also restores track and position.'],
      ['轮胎来源可先用「自动 · 保护轮辐开孔」。生成后从侧面看轮辐之间能否看见刹车。原模型自带完整轮胎和轮毂时，可对比「模型整轮」和「游戏轮胎 + 模型轮毂」。',
       'Start with Auto · protect spoke openings. After building, check whether the brakes show through the spokes from the side. If your model includes tyres and rims, compare Complete model wheels with Game tyres + model rims.']
    ],['看不到滑杆时，点「检查选中轮组的零件」，确认同一轴左右轮都已分组。进游戏还要打满方向检查轮胎会不会擦到车身。','Missing sliders? Choose Review wheel parts and check both sides of the axle in Parts. In game, turn to full lock and look for tyres clipping through the body.'])
  ]),
  chapter('lights',['灯光、排气与车牌','Lights, exhaust & plates'],['把灯、排气口和车牌装对位置','Place the lights, exhausts and plates'],[
    panel('lights',['试灯与灯罩颜色','Test lights and tint lenses'],[
      ['打开「灯光 → 全车试灯」，选夜间和正面。先「全部熄灭」，再逐项看日行灯、近光、远光和转向。切到车尾，比较尾灯、刹车、倒车和转向。记下漏亮或亮错的部位。',
       'Open Lights → Test lights, choose night and face the car. Select All off, then try daytime running lights, low beams, high beams and indicators one at a time. From behind, check the tail, brake and reversing lights and both indicators. Note missing or misplaced light.'],
      ['「显示灯点」标出控制位置。「前灯投影墙」帮助比较光束方向。「未分离」表示没有自动分出独立的日行灯与主灯区域。多透镜灯组尤其需要你对照实车确认各排用途。',
       'Show light points marks control positions. The Headlight wall helps compare beam aim. Unsplit means the automatic pass could not separate the daytime strip from the main light. On multi-lens units, compare each row with the real car.'],
      ['返回编辑，在「灯罩颜色」切换前灯罩和后灯罩。每次同时改变左右灯罩的颜色和不透明度，灯光颜色保持原样。如果没有可调的灯罩，按提示整理零件并检查识别结果。',
       'Return to editing. Under Lens colour, choose Front lenses or Rear lenses. Tint and opacity apply to both sides at that end. Emitted light keeps its colour. If no tintable lenses appear, follow the prompt to group the parts and check detection.'],
      ['在「全车灯效与自动识别」里按实际结构选择尾灯和刹车灯。AEON E 用「整条增亮」。如果有独立的刹车灯区，选「分开点亮」。',
       'In Light styles and detection, match the tail and brake behaviour to the car. The AEON E uses Brighten full strip. If there is a dedicated brake area, choose Separate.'],
      ['想对比原车灯效，在同一栏展开「原车灯组匹配」。使用连续灯面时，选中一组灯，先点「试亮本组」。有候选车时可「仅预览」。点「选用此车」会替代这组灯原来的分层匹配，点「本组恢复自动」可撤回。',
       'To compare stock layouts, open Stock lamp matching in the same section. With Continuous lights, select a function and use Test this group. If candidates are available, try Preview only. Use for this light replaces layer matching for the selected group. Reset this light restores automatic matching.']
    ],['图中选中左尾灯，后灯罩可以调色，前灯罩没有可调的独立材质。试灯模拟独立新增车的发光范围，实际亮度和开关联动请进游戏确认。替换车沿用目标车的灯点和开关。','The left tail light is selected. On this sample, lens tint is available at the rear only. Test lights estimates coverage for an add-on. Confirm brightness and switching in game. Replacements use the target car’s light points and switches.']),
    panel('sources',['灯亮错了位置，怎么调？','Correct a misplaced light'],[
      ['展开「逐个检查车灯」，选对应功能和侧别。看到「未自动布点」时，先确认车上是否有这盏灯。需要补灯时，转到正面或车尾并放大目标。',
       'Expand Check individual lights and choose the function and side. If you see No automatic point, check whether the car actually has that light. To place it, zoom in from the front or rear.'],
      ['展开「调整灯位与光束」。用「圈选填充」沿着应该发亮的区域描边，按 Enter 确认。少一段就用「追加区域」。若近光和远光有各自的灯面，先在「全车灯效与自动识别 → 远近光与采样」选「独立灯面」，再分别圈选。',
       'Open Position lights and aim beams. Use Draw area to trace the part that should light up. Press Enter to fill, and use Add area for any missing section. For distinct low and high beam surfaces, choose Light styles and detection → Beam modes and sampling → Separate surfaces first. Draw each beam separately.'],
      ['点「编辑光源」。点选橙点，或从「当前灯点」列表选择一个点，再拖动手柄。展开「精确输入」按毫米调整位置。X、Y、Z 的正方向分别是向右、向前、向上。',
       'Choose Edit light sources. Click an orange point or choose one from Selected point, then drag the handle. Open Precise values to adjust the position in millimetres. Positive X moves right, Y moves forward and Z moves up.'],
      ['点「添加光源」，再用「在车上点选」放到灯罩上。选中多余的点后用「删除光源」移除，删掉最后一个点会关闭该灯组。左右对称时，用「镜像到对侧」复制整组灯位。',
       'Choose Add source, then Pick on model to place it on the lens. Select an unwanted source and choose Remove. Removing the last one turns that function off. For symmetrical lights, Mirror side copies the entire layout to the opposite side.'],
      ['「撤销」只退回上一步。「恢复原布局」会清除这组的手动光源，找回之前的选区或自动灯位。想保留手动布局，直接「保存作品」即可。',
       'Undo reverses the last change. Restore layout discards the manual sources for this function and brings back the previous area or automatic positions. To keep your manual layout, choose Save project.']
    ],['图中选中一个近光灯点。要改变路面照射方向，请调「光束朝向」和「光束高度」，再回到全车试灯核对。','The picture shows a selected low-beam point. Use Beam spread and Beam aim to change the direction of road lighting, then return to Test lights to check it.']),
    panel('exhaust',['排气','Exhaust'],[
      ['纯电车会隐藏「排气」。想跟着图练习，先保存 AEON E 的纯电版，到「性能 → 手动调教」选「燃油车」，再回「灯光、排气与车牌 → 排气」。',
       'Electric mode hides Exhaust. To follow the example, save the electric AEON E, select Combustion in Power → Manual, then return to Lights, exhaust & plates → Exhaust.'],
      ['先试「自动」，或按实际管口数选 1、2 或 4。图中用两个排气口示范定位。在「当前排气口」选中一个，点「在车上点选」对准出口中心。也可以从单个管口开始，用「镜像添加」生成对称的另一个。',
       'Try Auto or select 1, 2 or 4 to match your pipes. This example uses two outlets. Pick a pipe under Selected outlet and use Pick on model to mark its centre. For a symmetrical pair, you can also start with one outlet and use Mirror.'],
      ['切换侧面和车尾，调整「喷射方向」与「喷射俯仰」，让箭头指向车外并避开后杠和车牌。展开「精确输入」可按毫米微调位置。',
       'Compare side and rear views. Adjust Exhaust aim and Exhaust pitch so each arrow points outwards and clears the bumper and plate. Open Precise values to adjust positions in millimetres.']
    ],['正后方只能对准左右和高度。仍提示喷射路径有遮挡时，从侧面检查管口是否埋在后杠内，调整前后位置和喷射方向，重新生成后再看提示。','The rear view only shows height and side-to-side alignment. If the path is still obstructed, check from the side for an outlet buried in the bumper. Adjust depth and direction, rebuild and read the notes again.']),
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
       'Align the Steering pivot with the centre of the steering wheel. If the wheel stays still, check its binding in Parts. Check both rear seats on four-seat cars.'],
      ['内饰图案发暗时，在第一人称查看「内饰贴图底色」。先保留模型底色，太暗再试「减弱底色，适当提亮」。要看未经底色染色的图案，选「去掉底色，仅用贴图」。单块材质留到生成过程再调。',
       'If cabin details look dark, compare the tint options in first person. Start with Keep model tint. Try Lighten the tint for a brighter result or Use untinted textures to see the artwork without the model tint. You can adjust individual finishes during the build.']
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
      ['生成后回「物理」查看碰撞体和车损单元数量。车身还没碰到障碍就停住，或已经穿进障碍时，试「精细轮廓」并重新生成，对比接触位置。',
       'After the build, return to Physics for collider and damage counts. If the car stops short of an obstacle or clips through it, try Contour, rebuild and compare contact positions.'],
      ['游戏内找一根细柱，用低速分别测试车头和车侧。看接触点、外板变形和侧窗受击位置，再检查开门、转向和修复后的表现。',
       'In game, approach a narrow post slowly, first with the nose and then from the side. Compare the contact point with panel and window damage. Check door movement and steering again after repairs.']
    ],['以接触位置是否吻合为准。需要重新对照的两版作品，保存时用不同文件名。','Judge the result by where contact occurs. Save the versions under separate filenames if you want to compare them later.'])
  ],{note:['现在点「保存作品」或按 Ctrl+S。换电脑或从网页转到 Windows 版时，带走最新的 .oasis 文件。修改了车型 ID 或其他设置后要再存一次。','Use Save project or Ctrl+S now. Take the latest .oasis file to Windows or another computer. Save again if you change the vehicle ID or any settings.']}),
  chapter('build',['检查与交付','Build & check'],['检查模型、确认内饰，再交付','Check the model, review finishes and deliver'],[
    panel('build',['开始生成','Start the build'],[
      ['回到「整车」确认车型 ID。记下样车的 tushek_aeon_e 或你的自定义 ID。点左下角「完成」或右上角「检查与生成」。',
       'Check the ID in Vehicle. Note tushek_aeon_e for the sample or your own custom ID. Choose Finish at the bottom left or Build & check at the top right.'],
      ['点「开始生成」，等待基础、中、高三档模型处理完毕。生成期间可能会停在「内饰」让你做选择。若直接到了「交付」，继续下一步即可。',
       'Choose Start build and wait for the base, medium and high detail levels. The app may pause at Finishes to ask for a choice. If it goes straight to Delivery, continue there.']
    ],['文件名用于区分作品。独立车型 ID 决定车库里更新的是哪辆车。','Filenames distinguish editable projects. The vehicle ID determines which add-on gets updated in the garage.']),
    panel('finishes',['内饰材质如何选？','Choose cabin finishes'],[
      ['「独立新增」使用「原色图集」时，工坊会尝试匹配游戏里的内饰材质并保留模型的图案。第一次制作可选「使用推荐材质，继续」。',
       'For an add-on with Source atlas, OASIS tries to match stock cabin finishes and keep the model’s artwork. For your first build, choose Continue with suggested finishes if prompted.'],
      ['想修正个别地方，展开「逐项调整内饰」。点选模型上的部件，或筛选「建议查看」。高亮的是整个零件，同一个零件可能有多个分区。先确认列表中选的是哪一块。',
       'To change a detail, open Adjust cabin finishes. Pick a part on the car or filter by Suggested. The highlight covers the whole part. Check the selected region in the list, as one part can contain several finishes.'],
      ['「基础材质」决定表面的质感，例如皮革或碳纤维。「表面颜色」决定图案和配色。有专属字样或图标时选「保留原贴图」。想用游戏配色，选可用的「原车材质配色」。自己指定颜色选「自选纯色」。',
       'Base finish controls the surface look, such as leather or carbon fibre. Under Surface colour, use Keep texture for lettering and badges. Choose Stock material when available for game colours or Solid colour for your own shade.'],
      ['改完点「应用修改并重新生成」，再保存作品。若提示缺图或缺少贴图坐标，回原模型检查图片和贴图映射。更换材质无法补回丢失的文字或仪表图案。',
       'Choose Apply changes & rebuild, then save your project. For missing images or UVs, check the textures and their placement in the source model. Changing the finish cannot recreate missing labels or instrument graphics.']
    ],['图中方向盘细节的推荐材质是皮革。想知道推荐的原因，可展开「查看位置与识别依据」。进游戏后，白天看反光，夜间看仪表和屏幕。','The suggested finish for this steering wheel detail is leather. Expand the section under the suggestion to see the location and evidence. Check reflections in daylight and the instruments and displays at night in game.']),
    panel('export',['读懂提示，选择交付方式','Review notes and choose delivery'],[
      ['在「查看检查提示」中先找会影响使用的项目。门或方向盘不会动，先回「分件」检查绑定。未布点的灯到「灯光」核对。估算的座位和门把手请进游戏上下车验证。已补齐单层玻璃反面的说明通常无需操作。',
       'Open View check notes. For a door or steering wheel that will not move, review Parts. Check skipped lights in Lights. Test estimated seats and handles by getting in and out in game. A note that OASIS added the reverse face to single-layer glass usually needs no action.'],
      ['修正并保存后点「重新生成」，检查同一条提示是否仍在。切换模型精度，核对车身、车轮和玻璃。看到「三档模型已检查」后仍需在自己的游戏里试车。',
       'Save any corrections, choose Rebuild and check for the same note again. Compare the body, wheels and glass across detail levels. After All detail levels checked, test the car in your own game.'],
      ['本教程用「独立新增」，原车保留，新车有单独的菜单项。选「替换原车」时要再选目标车型，游戏里使用目标车的名称和操控。',
       'This guide uses Add new. It keeps the stock car and gives your build a separate entry. With Replace, pick the target vehicle and look for that original name and handling in game.'],
      ['网页可以「导出独立车辆包」交付成品。想接着调车，请再次「保存作品」，用最新的 .oasis 在 Windows 版打开。已经在 Windows 生成的成品可直接入库。',
       'On the web, Export independent bundle produces a finished package. To keep editing, use Save project again and open the latest .oasis on Windows. A finished build in the Windows app can go straight into the garage.']
    ],['检查提示的数量取决于模型和设置。先处理阻止生成的问题，再核对可能影响驾驶和外观的项目。','The number of notes varies by model and settings. Fix anything blocking the build first, then review items that may affect driving or appearance.'])
  ]),
  chapter('update',['更新与修复','Update & repair'],['升级 Windows 版或补齐缺失文件','Update Windows builds or restore missing files'],[
    panel('update',['更新 Windows 版','Update the Windows app'],[
      ['从 1.0.3 升级前先保存作品，退出游戏和启动器。在 Windows 版首页点「查看公告」→「检查更新」。看到 1.1.0 后点「一键更新」，等待校验、安装和自动重启。',
       'Before updating from 1.0.3, save your work and close the game and launcher. On the Windows home screen, choose Release notes → Check now. When 1.1.0 appears, choose Update now and wait for the app to verify, install and restart.'],
      ['回到首页核对版本号。若下载或验证失败，稍后重试，或用下方完整包解压到新的可写文件夹，连同 DLL 一起保留。网页版不提供桌面更新。',
       'Check the version on the home screen. If downloading or verification fails, retry later or extract the full Windows ZIP below into a new writable folder. Keep all DLLs with the app. Desktop updates are available on Windows only.'],
      ['软件更新后，车库里的成品仍是原版本。要把新效果应用到已安装的车，打开原作品，检查设置，沿用原车型 ID 重新生成并入库，再完整重启游戏。',
       'Existing garage builds stay as installed. To update a car, open its project, review the settings and rebuild with the same vehicle ID. Add the new build to your garage and restart the game.']
    ],['更新完成后，首页应显示 1.1.0。','Check for version 1.1.0 on the home screen after the update.']),
    panel('repair',['补齐缺失文件','Restore missing files'],[
      ['在 1.1.0 首页点「查看公告 → 补齐缺失文件」。工坊可从 EXE 离线恢复同目录下缺少的文件，范围包括 3 个 DLL、说明文档和许可声明，共 11 个。已有文件不会被覆盖。',
       'In 1.1.0, choose Home → Release notes → Restore missing files. OASIS can restore any of its 11 companion files (three DLLs, documentation and notices) offline from the EXE. Existing files stay untouched.'],
      ['缺少 WebView2 DLL 时，启动工坊就会提示补齐。若 EXE 缺失或任一文件损坏，请将完整 ZIP 解压到新文件夹。游戏资源和 WebView2 运行时需另行安装。',
       'A missing WebView2 DLL triggers a prompt at startup. If the EXE is missing or any file is damaged, extract the full ZIP into a new folder. Game files and the WebView2 Runtime require separate installation.']
    ],['离线恢复仅补齐程序同目录下缺少的配套文件。','Offline recovery restores missing companion files beside the app.'])
  ],{stage:'windows'}),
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
      ['在 Windows 版点「检查与生成」→「开始生成」。若已在此完成检查，直接选择「独立新增」。核对车型 ID 和车库中已有的同名车辆。',
       'On Windows, choose Build & check → Start build. If you already built the car here, choose Add new. Check the ID against any similarly named vehicles in the garage.'],
      ['带贴图的车辆入库时，工坊会自动校验原版（约 186 MiB）或扩展版（约 197 MiB）车辆贴图库。若提示校验失败，检查提示中的 ttdb_vehicles.ttpf 路径和车库所选的游戏目录，无需手动替换游戏文件。',
       'For cars with custom textures, OASIS checks the original vehicle texture pool (about 186 MiB) or the extended one (about 197 MiB) automatically. If verification fails, check the ttdb_vehicles.ttpf path in the message and the game folder selected in My Garage. Keep your existing game files.'],
      ['点「将成品加入车库」，等待「已加入车库并启用」或「已更新并启用」提示，再关闭编辑器。',
       'Choose Add this build to garage. Wait for Added to garage and enabled or Updated and enabled before closing the editor.']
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
