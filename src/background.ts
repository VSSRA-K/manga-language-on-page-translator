(() => {
  const OCR_ENDPOINT = "http://127.0.0.1:8765/api/ocr";
  const MAX_IMAGE_BYTES = 12 * 1024 * 1024;

  type OcrRequest = {
    type: "ocr-image";
    imageUrl: string;
    sourceLanguage: string;
  };

  function isOcrRequest(message: unknown): message is OcrRequest {
    return typeof message === "object" &&
      message !== null &&
      "type" in message &&
      message.type === "ocr-image" &&
      "imageUrl" in message &&
      typeof message.imageUrl === "string" &&
      "sourceLanguage" in message &&
      typeof message.sourceLanguage === "string";
  }

  async function readImage(imageUrl: string, sourceLanguage: string): Promise<unknown> {
    const parsedUrl = new URL(imageUrl);
    if (parsedUrl.protocol !== "http:" && parsedUrl.protocol !== "https:") {
      throw new Error("Only images served over HTTP or HTTPS are supported.");
    }

    const originPattern = `${parsedUrl.origin}/*`;
    const hasPermission = await chrome.permissions.contains({ origins: [originPattern] });
    if (!hasPermission) {
      throw new Error("Image-host access is missing. Restart the overlay from the extension popup.");
    }

    const imageResponse = await fetch(parsedUrl.href, {
      credentials: "omit",
      redirect: "error",
      signal: AbortSignal.timeout(20000)
    });
    if (!imageResponse.ok) {
      throw new Error(`Could not load the page image (HTTP ${imageResponse.status}).`);
    }
    const contentLength = Number(imageResponse.headers.get("content-length"));
    if (Number.isFinite(contentLength) && contentLength > MAX_IMAGE_BYTES) {
      throw new Error("Page images must be smaller than 12 MB.");
    }

    const contentType = imageResponse.headers.get("content-type")?.split(";")[0].trim().toLowerCase();
    if (!contentType || !["image/jpeg", "image/png", "image/webp", "image/bmp"].includes(contentType)) {
      throw new Error("This image format is not supported. Use JPEG, PNG, WebP, or BMP.");
    }

    const image = await imageResponse.arrayBuffer();
    if (image.byteLength === 0 || image.byteLength > MAX_IMAGE_BYTES) {
      throw new Error("Page images must be smaller than 12 MB.");
    }

    const query = new URLSearchParams({ language: sourceLanguage });
    const ocrResponse = await fetch(`${OCR_ENDPOINT}?${query.toString()}`, {
      method: "POST",
      headers: { "Content-Type": contentType },
      body: image,
      signal: AbortSignal.timeout(120000)
    });
    const result: unknown = await ocrResponse.json();
    if (!ocrResponse.ok) {
      const message = typeof result === "object" && result !== null &&
        "error" in result && typeof result.error === "string"
        ? result.error
        : `Local OCR failed (HTTP ${ocrResponse.status}).`;
      throw new Error(message);
    }
    return result;
  }

  chrome.runtime.onMessage.addListener((message: unknown, sender, sendResponse) => {
    if (!isOcrRequest(message)) {
      return;
    }
    if (sender.id !== chrome.runtime.id || !sender.tab) {
      sendResponse({ ok: false, error: "OCR requests must come from the active page." });
      return;
    }

    void readImage(message.imageUrl, message.sourceLanguage).then(
      (result) => sendResponse({ ok: true, result }),
      (error: unknown) => sendResponse({
        ok: false,
        error: error instanceof Error ? error.message : String(error)
      })
    );
    return true;
  });
})();
