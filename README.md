# Manga Language On-Page Translator

A Chrome extension prototype that recognizes text in manga page images and
previews the recognized source text over the image.

## Current prototype

- The extension lets you select a page image and sends its bytes to a local
  OCR service running on your PC.
- OCR runs with Tesseract.js. The first request for a language downloads its
  recognition data; the page image itself is not sent to a third party.
- The extension asks for access only to the current page and image-host domains
  it finds when you start it.
- The overlay is an OCR preview of the source text. Automatic translation,
  text removal, and replacing text inside speech bubbles are not implemented.

## Build and install

1. Install Node.js 20 or newer.
2. Run `npm install`.
3. Run `npm run build`.
4. In a terminal, run `npm run backend` and leave it running.
5. Open `chrome://extensions` in Chrome and enable **Developer mode**.
6. Select **Load unpacked** and choose this repository's `dist` folder.

## Try it

1. Open a chapter page with manga images.
2. Click the extension icon, choose the source language, and select **Start
   overlay**. If the popup then shows **Grant image access**, select it to
   confirm access to this page's image hosts.
3. In the on-page panel, select **Choose image**, then click a page image.
4. Select **Read image with local OCR**. The first run may download a language
   model, and can take longer than subsequent runs.
5. Use **Clear OCR preview** to remove the recognized-text overlays.

Supported OCR selections include Spanish, Italian, Korean, Japanese vertical
text, simplified Chinese, and English. Choose the language that matches the
page; automatic language detection is not included yet.

## Next step

Choose a translation approach and connect it to the OCR output. OCR regions
already include text and image coordinates so translated text can replace the
source text in the on-page preview.
