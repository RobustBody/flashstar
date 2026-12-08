# FlashStar·闪电星

> 拖拽排序、单击快速编辑、即时搜索、一键导出备份 —— 轻松整理浏览器收藏夹。

- 项目主页：<https://robustbody.github.io/flashstar/>
- 源码仓库：<https://github.com/RobustBody/flashstar>

FlashStar 是一款专注于**浏览器收藏夹整理**的扩展。点开工具栏图标即可直接查看并整理浏览器里现有的收藏夹，无需先导入，也不改动你的收藏数据。不联网、不上传、不含统计与广告。

## 功能

- **拖拽整理排序**：卡片网格里直接拖动调整文件夹与收藏的先后顺序，也能把收藏拖到左侧目录树一步归类。
- **单击直接编辑**：点一下名称或网址就地改成输入框，Enter 保存、Esc 取消，无需弹窗。
- **即时搜索**：按名称或网址输入即筛，在根目录可递归搜索全部收藏，结果标注所在目录路径。
- **导入导出**：导出标准 Netscape 书签 HTML 备份；增量导入只追加、同名文件夹合并、相同网址去重，从不删除已有收藏。
- **备份与回退**：本机自动保存全量与增量快照，误操作时一键回退；全量最多 50 条、增量最多 100 条，只存本机 IndexedDB。
- **批量操作**：多选批量移动/删除、全选、右键快速新建、网格列数自定义 1–20 列。

> 在书签写入接口不可用的浏览器上，扩展会自动切到本机整理模式并给出说明，可导出后手动导入。

## 安装

FlashStar 已在部分扩展应用市场上架，可从以下商店安装：

- [Edge 加载项商店](https://microsoftedge.microsoft.com/addons/detail/jgpgifglihobmahancjbcaninjnhkapo)
- [360 应用市场](https://ext.se.360.cn/#/extension-detail?id=fnecidhglhpiigckakojofbjmopjppnn)

Chrome / 其他 Chromium 用户：
- 可在本仓库 [Releases](https://github.com/RobustBody/flashstar/releases/latest) 下载后以开发者模式加载。
- 安装方法： [下载最新发布版本](https://github.com/RobustBody/flashstar/releases/latest) → 解压到一个固定文件夹（装好后别删）→ 打开 chrome://extensions → 开启右上角「开发者模式」 → 把下载解压后的文件夹直接拖动到此页面 || 或 → 点「加载已解压的扩展程序」→ 选刚解压的文件夹

## 隐私

- 不收集、不上传、不共享任何用户数据；无账号、无统计、无第三方 SDK。
- 权限仅 `bookmarks`（读写收藏夹）与 `favicon`（显示本地缓存的站点图标），不访问外部网络。
- 完整说明见 [隐私政策](https://robustbody.github.io/flashstar-privacy/)。

## 反馈与技术支持

遇到问题或有建议，请通过 [Issues](../../issues) 反馈。提交前可先搜索是否已有相同问题。为方便排查，建议用仓库提供的 **Bug 报告** / **功能建议** 模板填写。

- 报告 Bug：[新建 Issue](../../issues/new/choose)
- 使用咨询：[Discussions](../../discussions)

## 支持项目

如果 FlashStar 对你有帮助，欢迎在 [爱发电](https://afdian.com/a/RobustBody) 支持后续开发与维护。

## 许可证

本项目采用 [GNU General Public License v3.0](LICENSE) 开源。

Copyright (c) 2026 RobustBody

你可以自由使用、修改与分发本项目；分发基于本项目的衍生作品时，须同样以 GPL-3.0 开源并保留版权与许可证声明。许可证全文见 [LICENSE](LICENSE)。
