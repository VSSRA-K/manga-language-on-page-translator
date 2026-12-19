# Manga Language On-Page Translator

A Chrome extension prototype that recognizes text in manga page images,
translates it into English, and previews the translation over the image.

## How it works

- The extension fetches the selected page image and sends it only to the local
  service running on your PC.
- HTTP(S) images and page-owned `blob:` images are supported. Blob images are
  read in the page that created them before being passed to the local service.
- Tesseract.js performs OCR locally. The first request for a source language
  downloads its recognition data.
- Transformers.js runs a source-to-English OPUS-MT model locally. Each model
  is downloaded from Hugging Face the first time that source language is used
  and cached under your user data directory, outside this repository.
- Images and recognized text are not sent to Hugging Face or another
  translation service. Internet access is needed for the initial model
  downloads; cached models are used for later inference.
- The overlay keeps OCR coordinates and shows the translated text. Hover over
  an overlay to inspect the OCR source text.

The current translation models are:

| Source language | Model |
| --- | --- |
| Spanish | [onnx-community/opus-mt-es-en](https://huggingface.co/onnx-community/opus-mt-es-en) |
| Italian | [onnx-community/opus-mt-it-en](https://huggingface.co/onnx-community/opus-mt-it-en) |
| Korean | [Xenova/opus-mt-ko-en](https://huggingface.co/Xenova/opus-mt-ko-en) |
| Japanese | [onnx-community/opus-mt-ja-en](https://huggingface.co/onnx-community/opus-mt-ja-en) |
| Simplified Chinese | [onnx-community/opus-mt-zh-en](https://huggingface.co/onnx-community/opus-mt-zh-en) |

Review each model card for its license and attribution terms before
redistributing a build or its downloaded model files. English can be selected
as the source language and is passed through without translation.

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
4. Select **OCR + translate locally**. The first use of OCR or translation
   for that language may download model files and take longer.
5. Use **Clear translation overlays** to remove the translated-text overlays.

Automatic source-language detection, removal of original text, and painting
translated text into the original speech bubbles are not implemented. OCR
regions are translated individually, so a line may lack surrounding dialogue
context.
