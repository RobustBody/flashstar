/* ============================================================
   FlashStar 插件注册表（唯一事实来源）
   ------------------------------------------------------------
   新增插件只需在此数组加一项，并把插件文件放进本目录。
   框架负责：设置开关生成、按开关条件加载 CSS/JS、生命周期与缓存版本。
   字段说明：
     id            插件唯一标识，同时作为设置项与钩子的命名空间
     name          设置里显示的名称
     description   设置里显示的说明
     js            插件脚本文件名（包内相对路径）
     css           插件样式文件名，可省略
     settingKey    localStorage 键名；省略时用 bookmarkManager:plugin:<id>:enabled
                   值为 '1' 表示启用；未写入即默认关闭
     strategy      可选；声明接管的核心策略槽（如 'drag'）
     toggleId      可选；给开关 checkbox 指定兼容用的 DOM id
     hotToggle     可选；插件实现 mount/unmount 生命周期或各处有 isEnabled() 早退时声明，
                   切换开关只挂载/卸载并派发 fs:plugin-toggle，不重载页面；默认重载
     remount       可选；热切换插件卸载后再次启用时需要重新 mount（如已清空自己的设置行）
     order         可选；加载顺序，数字小的先加载
     ver           可选；该插件的资源版本号，改动后递增以刷新本地缓存
   ============================================================ */
window.FS_PLUGINS = [
  {
    id: 'drag-animation',
    name: '卡片挤压动画',
    description: '拖动卡片时显示跟手卡片、四向挤压让位，移入文件夹时影子汇入目标并淡出；可设置原位影子三档、让位动画速度（滑杆 0–500 ms，也可手动输入 ms）。',
    js: 'drag-animation.js',
    css: 'drag-animation.css',
    settingKey: 'bookmarkManager:dragAnimation',
    strategy: 'drag',
    hotToggle: true,
    remount: true,
    order: 10,
    ver: '413303'
  },
  {
    id: 'tags',
    name: '标签功能',
    description: '在收藏名称末尾插入字符“ #标签”进行打标，卡片名称上方显示标签，输入 #标签 可按标签筛选；支持标签云点选、批量打标/去标、标签重命名与全局删除。关闭后不显示标签相关内容。',
    js: 'tags.js',
    css: 'tags.css',
    settingKey: 'bookmarkManager:tagsEnabled',
    toggleId: 'settingTagsCheck',
    hotToggle: true,
    remount: true,
    order: 20,
    ver: '413303'
  }
];
