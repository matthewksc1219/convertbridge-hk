# ConvertBridge HK 萬轉通

A free, ad-free, open-source **local-first file converter PWA**. Drop files in and convert them on your own device — no upload by default, no sign-in, no daily limits.

[繁體中文](README.md) · [简体中文](README.zh-CN.md) · [English](README.en.md)

> Working name; no completed trademark clearance is claimed. Not affiliated with Conversion Bridge or other similarly named third-party products.

## Features (v1.0.0, 124 tools)

- **PDF (21)**: to Word/PowerPoint/JPG/PNG/WEBP/TXT/Markdown, merge, images to PDF, TIF/SVG to PDF, compress, split, encrypt/remove password (qpdf), rotate/delete/extract/reorder pages, page numbers, watermark
- **Office (16)**: Word to PDF/images/Markdown/HTML/TXT; Excel to CSV/TSV/PDF/JSON/HTML; PowerPoint to PDF/images/TXT/Markdown
- **Images (22)**: JPG/PNG/WEBP/HEIC/BMP/TIFF/SVG/GIF/AVIF conversion, ICO, batch resize/crop/rotate/compress/watermark, EXIF removal
- **Tables & data (16)**: CSV/TSV/Excel/JSON/XML/YAML conversion, clean & dedupe, preview
- **Text & ebooks (16)**: Markdown/HTML/TXT to PDF/Word/EPUB, EPUB text extraction, Traditional/Simplified Chinese, Big5/GB18030 encoding fix, hash checksum
- **Audio & video (13, FFmpeg engine downloads on first use)**: video to MP4/WebM/MKV/MOV, extract audio, GIF, thumbnail, trim; audio to MP3/WAV/M4A/FLAC/OGG
- **Subtitles (10)**: SRT/VTT/ASS/TTML conversion, timing shift, text extraction
- **Archives (6)**: ZIP/TAR create & extract, GZIP (Zip Slip / zip-bomb guards)
- **OCR (4, Tesseract engine downloads on first use)**: Traditional/Simplified Chinese + English from images/scanned PDFs to TXT/Markdown/Word/searchable PDF (English/numbers searchable; Chinese invisible text layer limited by browser fonts)

Workflow: drag multiple files or folders, recommended conversions, queue (pause takes effect after the current job, cancel, retry), recipes, ZIP bundle download, table preview.
Usability: simple mode (large text, three steps) + advanced mode; Traditional Chinese (HK) / Simplified Chinese / English instant switch; three font sizes, high contrast, reduced motion, read-aloud; mobile bottom tab bar, add-to-home-screen.

## Privacy and limits

- Core conversions run on your device; files are not uploaded by default. Each tool is labelled "on-device" or "engine download first use".
- Audio/video, OCR and PDF password tools download open-source engines on first use, then cache them; files are still processed locally.
- First open needs network; afterwards the shell and downloaded engines work offline — not 100% offline.
- Layout limits: PDF to Word extracts and reflows text; PowerPoint to PDF is a text-reflow edition; Office to PDF is approximate. Use OCR for scanned PDFs and proofread results.
- Password features are only for files you have the right to open. No DRM or encryption cracking.
- Browser memory limits apply (300MB per file, 500 PDF pages, 200MB media); split large jobs or use a desktop edition.
- AI settings are optional (bring up to 5 of your own keys, local agents first); keys stay on-device and are excluded from exports. Core conversion needs no AI.

## Licence

Our code is MIT (see [LICENSE](LICENSE)). Third-party components keep their own licences — see [docs/third-party-licenses.md](docs/third-party-licenses.md). The FFmpeg core is GPL-2.0-or-later and heic2any embeds LGPL-3.0-or-later components, both loaded as separate unmodified assets.
