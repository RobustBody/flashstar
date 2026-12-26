# FlashStar·闪电星

> 拖拽排序、单击快速编辑、标签标记、递归搜索、一键导出带图标备份 —— 轻松整理浏览器收藏夹。

- 项目主页：<https://robustbody.github.io/flashstar/>
- 在线演示：<https://robustbody.github.io/flashstar/FlashStar/FlashStar.html>
- 源码仓库：<https://github.com/RobustBody/flashstar>

FlashStar 是一款专注于**浏览器收藏夹整理**的扩展。点开工具栏图标即可直接查看并整理浏览器里现有的收藏夹，无需先导入，也不改动你的收藏数据。不联网、不上传、不含统计与广告。

## 功能

FlashStar·闪电星是一款专注于浏览器收藏夹整理的工具扩展。安装后点击工具栏图标即可打开整理页面，界面直接读取浏览器中现有的收藏夹栏、其他收藏夹与移动收藏夹，按原有层级展示，无需先导入，也不会改动你的收藏数据。

- **拖拽整理排序**：右侧以卡片网格混排显示文件夹与单条收藏，直接拖动即可任意调整先后顺序，文件夹与收藏之间也能交叉排序，拖动时有插入位置指示线；把收藏拖到左侧目录树的文件夹上即可一步归类。
- **点击直接编辑**：单击名称或网址就地变成输入框，Enter 保存、Esc 取消，无需右键弹窗；空白处右键可快速新建文件夹、添加收藏，文件夹上右键可编辑名称或删除。
- **打开文件夹和收藏**：单击文件夹进入，双击收藏卡片空白处，在新标签页打开收藏链接。
- **多选批量操作**：点击多选功能框，勾选多条或全选收藏后可批量移动或删除，按住 Shift 可一次勾选连续多条。
- **单个收藏复制粘贴**：点击收藏卡片空白处即可选中，按 `Ctrl+C` 复制、`Ctrl+V` 在目标目录下粘贴；复制后在剪贴板为两行文本（名称、链接），可直接粘贴进行分享。
- **右键名称/链接自动全选，并右键**：右键收藏的名称或链接会自动全选文字并调出浏览器原生右键菜单。
- **搜索**：根据选中的目录，在当前目录下按名称或网址搜索，回车显示搜索结果，也可勾选「实时搜索」开关边输入边筛选；可递归搜索全部收藏，同时匹配文件夹名称、收藏标题与网址，结果标注所在目录路径。开启标签功能后，还可按 `#标签` 筛选，多个标签以空格分隔为 AND。
- **标签标记**：在设置中开启标签功能后，可在收藏名称末尾插入 `#标签` 对收藏进行标记（`#` 前为空白或行首，多个标签用空格分隔）。卡片名称上方显示标签 chip，支持行内 `+` 添加标签、`×` 移除标签，多选时可批量打标 / 去标；点击 chip 或标签云中的标签即可筛选，再次点击取消筛选。标签云统计全部收藏的标签频次，双击标签可重命名并同步替换所有收藏中的旧标签，对于误识别标签，右键可加入忽略名单；忽略名单也可在设置中管理。标签保存在收藏名称文本中，不写入浏览器私有字段；关闭标签功能后界面不显示标签相关内容。
- **路径导航**：页面顶部的目录路径（如「收藏夹 / 收藏夹栏 / 日常使用」）可以点击，任意一级直达该层，点错可一键返回上层或根目录；父目录改名时路径同步更新。
- **实时同步到浏览器收藏夹**：**（重要）** 在支持收藏夹数据写入的浏览器中，新建、重命名、移动、排序、删除等整理操作都会即时写回浏览器书签，页面里的整理结果就是浏览器收藏夹里的真实结果；上次打开的目录与网格列数也会记住。**（重要）** 若当前浏览器不支持扩展写入书签，页面会自动切换为本机整理模式，所有整理操作仍然可用，改动保存在本页，并在页面顶部明确提示。此时请点击「导出备份」生成标准书签 HTML，再到浏览器的收藏夹管理器中导入，即可让整理结果永久生效。页面还提供「重试同步」与「重新读取浏览器」按钮，方便随时确认当前浏览器的支持状态。
- **备份与回退**：本机自动保存全量与增量快照（全量最多 50 条、增量最多 100 条，只存本机 IndexedDB），误操作时一键回退，回退前二次确认；备份面板内有导出备份功能，方便用户随时备份，避免数据丢失（如果手动清除本插件数据会导致备份数据丢失）。
- **导出与增量导入**：导出标准 Netscape 书签 HTML，自动写入本地已缓存的站点图标，与浏览器自带导出一样带图标；增量导入只追加，同名文件夹合并、同名文件夹下相同收藏会去重，从不删除或覆盖已有收藏。
- **其他便捷功能**：左侧目录树可展开折叠，右侧网格可切换 1–6 列预设或自定义列数；底部操作提示可点击展开或折叠全部内容，也可收起并在设置中恢复。

本扩展不联网、不上传任何数据、不含统计与广告代码，申请的权限仅 bookmarks 与 favicon，所有整理结果与本地偏好都保存在本机。
## 安装

FlashStar 已在部分扩展应用市场上架，可从以下商店安装：

- [Edge 加载项商店](https://microsoftedge.microsoft.com/addons/detail/jgpgifglihobmahancjbcaninjnhkapo)
- [360 应用市场](https://ext.se.360.cn/#/extension-detail?id=fnecidhglhpiigckakojofbjmopjppnn)

Chrome / 其他 Chromium 用户：
- 可在本仓库 [Releases](https://github.com/RobustBody/flashstar/releases/latest) 下载后以开发者模式加载。
- 安装方法： [下载最新发布版本](https://github.com/RobustBody/flashstar/releases/latest) → 打开浏览器扩展管理页面 `chrome://extensions` → 开启右上角/左下角的「开发者模式」 → 把下载的 zip 文件拖入扩展管理页面，即可安装成功 || 或解压zip文件 → 点「加载已解压的扩展程序」→ 选刚解压的文件夹（装好后别删）

## 隐私

- 不收集、不上传、不共享任何用户数据；无账号、无统计、无第三方 SDK。
- 权限仅 `bookmarks`（读写收藏夹）与 `favicon`（显示本地缓存的站点图标），不访问外部网络。
- 完整说明见 [隐私政策](https://robustbody.github.io/flashstar-privacy/)。

## 反馈与技术支持

遇到问题或有建议，请通过 [Issues](../../issues) 反馈。提交前请先搜索是否已有相同问题。为方便排查，建议用仓库提供的 **Bug 报告** / **功能建议** 模板填写。

- 报告 Bug：[新建 Issue](../../issues/new/choose)
- 使用咨询：[Discussions](../../discussions)

## 支持项目

如果 FlashStar 对你有帮助，欢迎在 [爱发电](https://afdian.com/a/RobustBody) 支持后续开发与维护。

## 鸣谢名单

感谢这些朋友们在爱发电对我的支持

<!-- SPONSORS:START -->
- 爱发电用户_8168a
<!-- SPONSORS:END -->

## 许可证

本项目采用 [GNU General Public License v3.0](LICENSE) 开源，并附加了依据 GPL-3.0 第 7 条的「商标与品牌保留」条款。

Copyright (c) 2026 RobustBody

你可以自由使用、修改和分发本项目，但须遵守 GPL-3.0 的条款及 LICENSE 顶部的附加条款。

GPL-3.0 中文参考译本见 [GNU 官网](https://www.gnu.org/licenses/gpl-3.0.zh-cn.html)（译本仅供参考，以英文原文为准）。

### 商标与品牌保留 / Trademark and Brand Reservation

「FlashStar·闪电星」名称、全部图标与品牌视觉素材（`FlashStar/icon16/32/48/128.png`、`assets/icon128.png`、`assets/logo300.png`）及相关品牌标识为作者保留权利，不包含在 GPL-3.0 授权范围内。你可以自由 fork、修改和分发源代码，但衍生版本须使用不同的名称与图标，不得暗示由原作者发布或背书；原作者署名须保留。

The name "FlashStar·闪电星", all icon and brand visual assets (`FlashStar/icon16/32/48/128.png`, `assets/icon128.png`, `assets/logo300.png`) and related brand identifiers are reserved rights of the author and are excluded from the GPL-3.0 license. You may freely fork, modify and redistribute the source code, but derivative works must use a different name and different icons, must not imply publication or endorsement by the original author, and must retain attribution to the original author.
