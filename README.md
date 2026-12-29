# 萬轉通 ConvertBridge HK

免費、冇廣告、開源嘅**本機優先檔案轉換 PWA**。檔案拖入嚟，喺你部裝置即轉，預設唔上傳、免登入、冇每日限次。

[繁體中文](README.md) · [简体中文](README.zh-CN.md) · [English](README.en.md)

> 名稱為工作名稱，未宣稱完成商標清權；與 Conversion Bridge 等第三方近似名稱產品無關。查核記錄見 [docs/name-check.md](docs/name-check.md)。

## 功能（v1.0.0，124 個工具）

- **PDF（21）**：轉 Word/PowerPoint/JPG/PNG/WEBP/TXT/Markdown、合併、圖片合併做 PDF、TIF/SVG 轉 PDF、壓縮、拆頁、加密/解除密碼（qpdf）、旋轉/刪頁/抽頁/重排、加頁碼/水印
- **Office（16）**：Word 轉 PDF/圖片/Markdown/HTML/TXT；Excel 轉 CSV/TSV/PDF/JSON/HTML；PowerPoint 轉 PDF/圖片/TXT/Markdown
- **圖片（22）**：JPG/PNG/WEBP/HEIC/BMP/TIFF/SVG/GIF/AVIF 互轉、ICO、批量改尺寸/裁切/旋轉/壓縮/水印、移除 EXIF
- **表格數據（16）**：CSV/TSV/Excel/JSON/XML/YAML 互轉、清理去重、預覽
- **文字電子書（16）**：Markdown/HTML/TXT 轉 PDF/Word/EPUB、EPUB 抽文字、繁簡轉換、Big5/GB18030 編碼修正、雜湊校驗
- **影音（13，首次下載 FFmpeg 引擎）**：影片轉 MP4/WebM/MKV/MOV、抽音軌、GIF、封面圖、裁剪；音訊轉 MP3/WAV/M4A/FLAC/OGG
- **字幕（10）**：SRT/VTT/ASS/TTML 互轉、時間偏移、抽文字
- **壓縮封存（6）**：ZIP/TAR 建立解壓、GZIP 壓縮解壓（防 Zip Slip/壓縮炸彈）
- **OCR（4，首次下載 Tesseract 引擎）**：圖片/掃描 PDF 繁/簡/英辨識，輸出 TXT/Markdown/Word/可搜尋 PDF（英文/數字可搜尋；中文隱形文字層受瀏覽器字型限制）

工作流：拖放多檔/資料夾、自動推薦轉法、佇列（暫停喺當前工作完成後生效、取消、重試）、常用配方、輸出打包 ZIP、表格預覽。
易用：一般模式大字大掣三步 + 進階模式專業參數；繁中（香港）/簡中/英文即時切換；字體三級、高對比、減少動畫、朗讀；手機底部固定分頁，可加主畫面。

## 私隱同界線（誠實講）

- 核心轉換喺裝置本機進行，檔案預設唔上傳；逐工具標明「本機完成」或「首次下載引擎」。
- 影音（FFmpeg core 約 31MB）、OCR（Tesseract + 語言包）、PDF 密碼（qpdf）首次使用要下載開源引擎，之後快取；檔案仍然只喺本機處理。
- 首次開啟需要網絡；之後基本版面同已下載引擎可離線用，唔係 100% 離線。
- 版面還原限制：PDF 轉 Word 只抽文字重排，多欄/表格唔保證還原；PowerPoint 轉 PDF 係文字重排版；Office 轉 PDF 版面近似。掃描 PDF 請用 OCR，結果要校對。
- 密碼功能只處理你有權開啟嘅檔案；唔提供 DRM/加密破解。
- 大檔/多頁/高像素受瀏覽器記憶體限制（單檔 300MB、PDF 500 頁、影音 200MB 上限），超限請分批或用桌面增強版。
- AI 設定為可選（自備最多 5 個 Key，本地 Agent 優先），Key 只存裝置、匯出剔除；核心轉換唔需要 AI。

## 開發同測試

```bash
node tests/pure.test.mjs   # 純函式單元測試
npm install                # 只為 E2E 測試裝 playwright-core
CHROME_PATH=/path/to/chrome SAMPLE_MP4=/path/to/sample.mp4 node tests/e2e.mjs
```

E2E 用合成真檔（PDF/DOCX/XLSX/PPTX/圖片/CSV/JSON/字幕/ZIP/WAV/MP4 等）逐類真轉換並驗證輸出，另影手機/平板/桌面截圖查溢出同 console error。測試環境 CDN 受限時可設 `ENGINES_DIR` 供應本地引擎快取（驗證引擎本身）。

## 授權

自家程式碼 MIT（見 [LICENSE](LICENSE)）。第三方組件保留原授權，見 [docs/third-party-licenses.md](docs/third-party-licenses.md)；其中 FFmpeg core 為 GPL-2.0-or-later、heic2any 內嵌 LGPL-3.0-or-later 組件，均以獨立未修改資產按需載入。

競品比較見 [docs/competitor-comparison.md](docs/competitor-comparison.md)。
