# Manga Language On-Page Translator

A Chrome extension prototype for previewing translated text over manga page images.

## Current prototype

The extension adds a small panel to the current tab. Choose an image on the page,
type a translation, and place it as an overlay. This manual preview lets us test
the in-page reading experience before choosing and integrating OCR and
translation providers.

The prototype does not yet recognize or translate text automatically. It does
not upload or store page images.

## Build and install

1. Install [Node.js](https://nodejs.org/) (version 20 or newer).
2. Run `npm install`.
3. Run `npm run build`.
4. Open `chrome://extensions` in Chrome and enable **Developer mode**.
5. Select **Load unpacked** and choose this repository's `dist` folder.

## Try it

1. Open a page that contains manga page images.
2. Click the extension icon and choose a source and target language.
3. Select **Start overlay**.
4. In the panel on the page, choose **Choose image**, then click a page image.
5. Enter a translation and select **Place translation**.

Use **Clear overlays** in the panel or the extension popup to remove overlays.
The source-language choice is currently descriptive only; automatic OCR and
translation are not connected yet.

## Next step

Choose an OCR approach that can detect text regions and return their positions,
then connect translation and use the returned positions to place overlays
automatically. Keeping image processing local or using a trusted backend should
be decided before sending any page images to a third party.
