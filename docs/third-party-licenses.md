# 第三方函式庫授權 — 萬轉通 ConvertBridge HK

本項目自家程式碼以 MIT 授權（見 LICENSE）。以下第三方組件各自保留原授權，唔會重新授權做 MIT。
Vendor 檔案放 `vendor/`（固定版本、按需載入），授權全文放 `vendor/licenses/`。
重引擎經 CDN 按需載入（首次使用需要網絡，之後快取），檔案仍然只喺用戶裝置處理。

## Vendor（自家託管）

| 組件 | 版本 | 授權 | 用途 |
|---|---|---|---|
| pdf-lib | 1.17.1 | MIT | PDF 合併/拆頁/旋轉/水印等 |
| pdfjs-dist | 4.2.67 | Apache-2.0 | PDF 渲染/抽字 |
| JSZip | 3.10.1 | MIT（雙授權 MIT 或 GPL-3.0-or-later，本項目揀 MIT） | ZIP/Office 容器 |
| mammoth | 1.8.0 | BSD-2-Clause | Word 轉 HTML/文字（內含 JSZip 等） |
| docx | 8.5.0 | MIT | 生成 Word |
| SheetJS xlsx | 0.20.3（官方 CDN 版，唔用 npm 0.18.5 舊版） | Apache-2.0 | Excel/CSV 讀寫 |
| PptxGenJS | 3.12.0 | MIT | 生成 PowerPoint（內含 JSZip） |
| marked | 12.0.2 | MIT | Markdown 轉 HTML |
| Turndown | 7.2.0 | MIT | HTML 轉 Markdown |
| jsPDF | 2.5.1 | MIT | SVG 轉 PDF |
| svg2pdf.js | 2.2.3 | MIT | SVG 向量入 PDF |
| html2canvas | 1.4.1 | MIT | HTML 渲染圖片/PDF |
| heic2any | 0.0.4 | 外層 MIT；**內嵌 libheif 1.10 + libde265 1.0.2 為 LGPL-3.0-or-later** | HEIC 解碼（獨立檔案按需載入、未修改） |
| UTIF.js | 3.1.0 | MIT（內含 pdf.js JPEG 解碼器 Apache-2.0、pako MIT/zlib） | TIFF 解碼/編碼 |
| js-yaml | 4.1.0 | MIT | YAML 解析 |
| DOMPurify | 3.1.6 | Apache-2.0（雙授權 MPL-2.0 或 Apache-2.0，本項目揀 Apache-2.0） | HTML/SVG 清理 |
| opencc-js | 1.0.5 | 引擎 MIT、詞典 Apache-2.0 | 繁簡轉換 |

## CDN 按需載入引擎（首次下載，之後快取）

| 組件 | 版本 | 授權 | 來源 |
|---|---|---|---|
| @neslinesli93/qpdf-wasm（內含 qpdf） | 0.3.1 | wrapper ISC；qpdf Apache-2.0；zlib、libjpeg-turbo 等寬鬆授權 | cdn.jsdelivr.net |
| Tesseract.js + tesseract.js-core | 5.1.1 / 5.1.0 | Apache-2.0；語言模型源自 tessdata（Apache-2.0） | cdn.jsdelivr.net / tessdata.projectnaptha.com |
| @ffmpeg/ffmpeg + @ffmpeg/util | 0.12.10 / 0.12.1 | MIT | cdn.jsdelivr.net |
| **@ffmpeg/core** | 0.12.6 | **GPL-2.0-or-later**（含 x264 等 GPL 組件） | cdn.jsdelivr.net，獨立 wasm 資產按需載入、未修改 |

## Copyleft 組件處理原則

- FFmpeg core（GPL）同 heic2any 內嵌 libheif/libde265（LGPL）各自獨立檔案、未修改、按需載入，唔同自家 MIT 程式碼打包埋一齊。
- 用戶可自行替換呢啲引擎檔案；對應源碼見各上游項目（ffmpegwasm / FFmpeg、libheif、libde265）。
- 唔宣稱成個產品「全 MIT」；自家程式碼 MIT，第三方按上表。

## 已知維護風險（2026-12-29 查核）

- pdf-lib、html2canvas、heic2any 長期無更新；SheetJS 必須用官方 0.20.3（npm 0.18.5 有已知漏洞，唔好用）。
- DOMPurify 安全修復頻密，要定期跟版。
