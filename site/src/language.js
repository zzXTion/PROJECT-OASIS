// Use the browser's preferred UI language. A secondary Chinese language in
// the list does not override the user's first language.
export const languageKey = 'oasis.site.language'

export function preference(value) {
  return value === 'zh' || value === 'en' ? value : 'auto'
}

export function resolveLanguage(mode, browser) {
  if (preference(mode) !== 'auto') return mode
  const primary = browser?.language || browser?.languages?.[0] || ''
  return /^zh(?:[-_]|$)/i.test(primary) ? 'zh' : 'en'
}

export function loadLanguage(host) {
  try { return preference(host.localStorage.getItem(languageKey)) }
  catch { return 'auto' }
}

export function saveLanguage(host, mode) {
  try {
    if (preference(mode) === 'auto') host.localStorage.removeItem(languageKey)
    else host.localStorage.setItem(languageKey, mode)
  } catch {
    // Some private browsers disallow storage. The open tab still switches.
  }
}

export const messages = {
  zh: {
    description:'PROJECT OASIS 是一个面向玩家的 MOD 创作平台。走进像素大厅，探索车辆工坊，制作你自己的 MOD。',
    language:'切换语言', auto:'跟随系统', start:'开始游戏', loading:'正在渲染画面',
    lobby:'OASIS 浮岛大厅，WASD 移动，拖动改变视角',
    touchLobby:'OASIS 浮岛大厅，左侧摇杆移动，右侧拖动改变视角',
    stick:'拖动摇杆行走', touchHint:'左侧移动 · 右侧拖动视角',
    move:'移动', look:'拖动视角', home:'回到开场', back:'返回大厅',
    resume:'继续旋转', pause:'暂停旋转', close:'关闭',
    areas:{people:'人物',shirt:'服装',building:'建筑',landscape:'环境'},
    locked:'待开放', lockedTitle:'{name}工坊 · 待开放',
    lockedText:'这座浮岛还在建设中。可以沿着橙色主路去车辆工坊，也可以加入我们，一起完善 OASIS。',
    about:'项目介绍', join:'一起做 OASIS', joinUs:'加入我们', contact:'通过 GitHub 联系',
    aboutIntro:'PROJECT OASIS 是一个为玩家打造的 MOD 创作平台。每座浮岛对应一种创作工具。',
    aboutCars:'第一座开放的是车辆工坊。带上自己的模型，调整车轮、座椅和材质，预览后就能生成车辆 MOD。',
    joinText:'想一起做 OASIS？告诉我们你遇到的问题，或者说说你想做的 MOD 还缺什么功能。反馈会公开在 GitHub，请勿填写个人信息。',
    reportBug:'报告问题', suggestFeature:'建议新功能', copied:'已复制', manualCopy:'请选中并复制',
    quick:'直达车辆工坊', go:'前往车辆工坊', workshop:'车辆工坊',
    summary:'导入模型，调整细节，制作车辆 MOD。', detail:'导入自己的模型，调整车轮、座椅和材质，制作车辆 MOD。',
    windows:'车辆编辑需要 Windows 电脑', windowsDetail:'请在 Windows 电脑上打开车辆网页版。',
    copyLink:'复制工坊链接', editor:'进入车辆网页版',
    error:'暂时无法启动 3D 大厅', help:'请开启浏览器图形加速，或直接访问车辆工坊。'
  },
  en: {
    description:'PROJECT OASIS helps players make their own mods. Explore the floating islands and try the Vehicle Workshop.',
    language:'Change language', auto:'Use system language', start:'Start Game', loading:'Rendering scene',
    lobby:'OASIS island hub. Use WASD to move and drag to look around.',
    touchLobby:'OASIS island hub. Move with the left joystick and drag on the right to look around.',
    stick:'Drag the joystick to move', touchHint:'Move on the left · Look on the right',
    move:'Move', look:'Drag to look', home:'Back to title', back:'Back to hub',
    resume:'Resume rotation', pause:'Pause rotation', close:'Close',
    areas:{people:'Characters',shirt:'Clothing',building:'Buildings',landscape:'Environments'},
    locked:'Coming soon', lockedTitle:'{name} · Coming soon',
    lockedText:'This island is still under construction. Follow the orange road to the Vehicle Workshop or join us to help build OASIS.',
    about:'About OASIS', join:'Join OASIS', joinUs:'Join us', contact:'Contact us on GitHub',
    aboutIntro:'PROJECT OASIS helps players make their own mods. Each island is home to a different creation tool.',
    aboutCars:'The Vehicle Workshop is the first island to open. Bring a model, adjust its wheels, seats and materials, then preview and build your vehicle mod.',
    joinText:'Help shape OASIS. Tell us what went wrong or what you need to make your next mod. GitHub issues are public, so leave out personal details.',
    reportBug:'Report a bug', suggestFeature:'Suggest a feature', copied:'Copied', manualCopy:'Select and copy',
    quick:'Vehicle Workshop', go:'Visit workshop', workshop:'Vehicle Workshop',
    summary:'Turn your model into a vehicle mod.', detail:'Import your model and adjust the wheels, seats and materials to make a vehicle mod.',
    windows:'Vehicle editing requires a Windows PC', windowsDetail:'Open the web editor on a Windows PC to edit vehicles.',
    copyLink:'Copy workshop link', editor:'Open web editor',
    error:'The 3D hub couldn’t start', help:'Enable graphics acceleration in your browser or go directly to the Vehicle Workshop.'
  }
}
