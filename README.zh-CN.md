# 万转通 ConvertBridge HK

免费、无广告、开源的**本机优先文件转换 PWA**。文件拖进来，在你的设备即转，默认不上传、免登录、无每日限次。

[繁體中文](README.md) · [简体中文](README.zh-CN.md) · [English](README.en.md)

> 名称为工作名称，未宣称完成商标清权；与 Conversion Bridge 等第三方近似名称产品无关。

## 功能（v1.0.0，124 个工具）

- **PDF（21）**：转 Word/PowerPoint/JPG/PNG/WEBP/TXT/Markdown、合并、图片合并做 PDF、TIF/SVG 转 PDF、压缩、拆页、加密/解除密码（qpdf）、旋转/删页/抽页/重排、加页码/水印
- **Office（16）**：Word 转 PDF/图片/Markdown/HTML/TXT；Excel 转 CSV/TSV/PDF/JSON/HTML；PowerPoint 转 PDF/图片/TXT/Markdown
- **图片（22）**：JPG/PNG/WEBP/HEIC/BMP/TIFF/SVG/GIF/AVIF 互转、ICO、批量改尺寸/裁切/旋转/压缩/水印、移除 EXIF
- **表格数据（16）**：CSV/TSV/Excel/JSON/XML/YAML 互转、清理去重、预览
- **文字电子书（16）**：Markdown/HTML/TXT 转 PDF/Word/EPUB、EPUB 抽文字、繁简转换、Big5/GB18030 编码修正、哈希校验
- **影音（13，首次下载 FFmpeg 引擎）**：视频转 MP4/WebM/MKV/MOV、抽音轨、GIF、封面图、裁剪；音频转 MP3/WAV/M4A/FLAC/OGG
- **字幕（10）**：SRT/VTT/ASS/TTML 互转、时间偏移、抽文字
- **压缩封存（6）**：ZIP/TAR 建立解压、GZIP 压缩解压（防 Zip Slip/压缩炸弹）
- **OCR（4，首次下载 Tesseract 引擎）**：图片/扫描 PDF 繁/简/英识别，输出 TXT/Markdown/Word/可搜索 PDF（英文/数字可搜索；中文隐形文字层受浏览器字体限制）

工作流：拖放多文件/文件夹、自动推荐转法、队列（暂停/取消/重试）、常用配方、输出打包 ZIP、表格预览。
易用：一般模式大字大按钮三步 + 高级模式专业参数；繁中（香港）/简中/英文即时切换；字体三级、高对比、减少动画、朗读；手机底部固定分页，可加主画面。

## 隐私与界线

- 核心转换在设备本机进行，文件默认不上传；逐工具标明「本机完成」或「首次下载引擎」。
- 影音、OCR、PDF 密码首次使用要下载开源引擎，之后缓存；文件仍只在本机处理。
- 首次打开需要网络；之后基本界面和已下载引擎可离线用，不是 100% 离线。
- 版面还原限制：PDF 转 Word 只抽文字重排；PowerPoint 转 PDF 是文字重排版；Office 转 PDF 版面近似。扫描 PDF 请用 OCR，结果要校对。
- 密码功能只处理你有权打开的文件；不提供 DRM/加密破解。
- 大文件受浏览器内存限制（单文件 300MB、PDF 500 页、影音 200MB 上限），超限请分批或用桌面增强版。
- AI 设置为可选（自备最多 5 个 Key，本地 Agent 优先），Key 只存设备、导出剔除；核心转换不需要 AI。

## 授权

自家代码 MIT（见 [LICENSE](LICENSE)）。第三方组件保留原授权，见 [docs/third-party-licenses.md](docs/third-party-licenses.md)；其中 FFmpeg core 为 GPL-2.0-or-later、heic2any 内嵌 LGPL-3.0-or-later 组件，均以独立未修改资产按需载入。
