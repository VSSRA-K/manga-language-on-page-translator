(() => {
  const OCR_ENDPOINT = "http://127.0.0.1:8765/api/ocr";
  const TRANSLATION_ENDPOINT = "http://127.0.0.1:8765/api/translate";
  const MAX_IMAGE_BYTES = 12 * 1024 * 1024;

  type OcrRequest = {
    type: "ocr-image";
    imageUrl: string;
    sourceLanguage: string;
    targetLanguage: string;
  };

  type OcrLine = {
    text: string;
    confidence: number;
    x: number;
    y: number;
    width: number;
    height: number;
  };

  function isOcrLine(value: unknown): value is OcrLine {
    return typeof value === "object" &&
      value !== null &&
      "text" in value &&
      typeof value.text === "string" &&
      "confidence" in value &&
      typeof value.confidence === "number" &&
      "x" in value &&
      typeof value.x === "number" &&
      "y" in value &&
      typeof value.y === "number" &&
      "width" in value &&
      typeof value.width === "number" &&
      "height" in value &&
      typeof value.height === "number";
  }

  function isOcrRequest(message: unknown): message is OcrRequest {
    return typeof message === "object" &&
      message !== null &&
      "type" in message &&
      message.type === "ocr-image" &&
      "imageUrl" in message &&
      typeof message.imageUrl === "string" &&
      "sourceLanguage" in message &&
      typeof message.sourceLanguage === "string" &&
      "targetLanguage" in message &&
      typeof message.targetLanguage === "string";
  }

  async function readImage(
    imageUrl: string,
    sourceLanguage: string,
    targetLanguage: string,
    tabId: number
  ): Promise<unknown> {
    const parsedUrl = new URL(imageUrl);
    let contentType: string | null;
    let image: ArrayBuffer;

    if (parsedUrl.protocol === "blob:") {
      const [injection] = await chrome.scripting.executeScript({
        target: { tabId },
        world: "MAIN",
        func: async (url: string, maxBytes: number) => {
          const blobUrl = new URL(url);
          if (blobUrl.protocol !== "blob:" || blobUrl.origin !== location.origin) {
            throw new Error("This image blob does not belong to the current page.");
          }

          const response = await fetch(blobUrl.href, {
            credentials: "omit",
            redirect: "error",
            signal: AbortSignal.timeout(20000)
          });
          if (!response.ok) {
            throw new Error(`Could not load the page image (HTTP ${response.status}).`);
          }

          const type = response.headers.get("content-type")?.split(";")[0].trim().toLowerCase();
          if (!type || !["image/jpeg", "image/png", "image/webp", "image/bmp"].includes(type)) {
            throw new Error("This image format is not supported. Use JPEG, PNG, WebP, or BMP.");
          }

          const reader = response.body?.getReader();
          if (!reader) {
            throw new Error("Could not read the selected image blob.");
          }

          const chunks: Uint8Array[] = [];
          let size = 0;
          while (true) {
            const { done, value } = await reader.read();
            if (done) {
              break;
            }
            size += value.byteLength;
            if (size > maxBytes) {
              await reader.cancel();
              throw new Error("Page images must be smaller than 12 MB.");
            }
            chunks.push(value);
          }
          if (size === 0) {
            throw new Error("The selected image blob is empty.");
          }

          const bytes = new Uint8Array(size);
          let offset = 0;
          for (const chunk of chunks) {
            bytes.set(chunk, offset);
            offset += chunk.byteLength;
          }
          const binaryParts: string[] = [];
          for (let index = 0; index < bytes.length; index += 0x8000) {
            binaryParts.push(String.fromCharCode(...bytes.subarray(index, index + 0x8000)));
          }
          return { contentType: type, base64: btoa(binaryParts.join("")) };
        },
        args: [imageUrl, MAX_IMAGE_BYTES]
      });

      const result: unknown = injection?.result;
      if (typeof result !== "object" || result === null ||
          !("contentType" in result) || typeof result.contentType !== "string" ||
          !("base64" in result) || typeof result.base64 !== "string") {
        throw new Error("Could not read the selected image blob from the page.");
      }
      contentType = result.contentType;
      const binary = atob(result.base64);
      if (binary.length === 0 || binary.length > MAX_IMAGE_BYTES) {
        throw new Error("Page images must be smaller than 12 MB.");
      }
      const bytes = new Uint8Array(binary.length);
      for (let index = 0; index < binary.length; index += 1) {
        bytes[index] = binary.charCodeAt(index);
      }
      image = bytes.buffer;
    } else if (parsedUrl.protocol === "http:" || parsedUrl.protocol === "https:") {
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

      contentType = imageResponse.headers.get("content-type")?.split(";")[0].trim().toLowerCase() || null;
      if (!contentType || !["image/jpeg", "image/png", "image/webp", "image/bmp"].includes(contentType)) {
        throw new Error("This image format is not supported. Use JPEG, PNG, WebP, or BMP.");
      }

      image = await imageResponse.arrayBuffer();
      if (image.byteLength === 0 || image.byteLength > MAX_IMAGE_BYTES) {
        throw new Error("Page images must be smaller than 12 MB.");
      }
    } else {
      throw new Error("Only HTTP, HTTPS, and page-owned blob images are supported.");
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

    if (targetLanguage !== "eng") {
      throw new Error("Only English translation is supported right now.");
    }
    if (typeof result !== "object" || result === null ||
        !("lines" in result) || !Array.isArray(result.lines)) {
      throw new Error("The local OCR service returned an unexpected response.");
    }
    const lines = result.lines.filter(isOcrLine);
    if (lines.length !== result.lines.length) {
      throw new Error("The local OCR service returned an unexpected response.");
    }

    const translationResponse = await fetch(TRANSLATION_ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        sourceLanguage,
        targetLanguage,
        texts: lines.map((line) => line.text)
      }),
      signal: AbortSignal.timeout(120000)
    });
    const translationResult: unknown = await translationResponse.json();
    if (!translationResponse.ok) {
      const message = typeof translationResult === "object" && translationResult !== null &&
        "error" in translationResult && typeof translationResult.error === "string"
        ? translationResult.error
        : `Local translation failed (HTTP ${translationResponse.status}).`;
      throw new Error(message);
    }
    if (typeof translationResult !== "object" || translationResult === null ||
        !("translations" in translationResult) || !Array.isArray(translationResult.translations)) {
      throw new Error("The local translation service returned an unexpected response.");
    }
    const translations = translationResult.translations.filter(
      (text): text is string => typeof text === "string"
    );
    if (translations.length !== lines.length) {
      throw new Error("The local translation service returned an unexpected response.");
    }

    return {
      lines: lines.map((line, index) => ({
        ...line,
        translation: translations[index]
      }))
    };
  }

  chrome.runtime.onMessage.addListener((message: unknown, sender, sendResponse) => {
    if (!isOcrRequest(message)) {
      return;
    }
    if (sender.id !== chrome.runtime.id || typeof sender.tab?.id !== "number") {
      sendResponse({ ok: false, error: "OCR requests must come from the active page." });
      return;
    }

    void readImage(
      message.imageUrl,
      message.sourceLanguage,
      message.targetLanguage,
      sender.tab.id
    ).then(
      (result) => sendResponse({ ok: true, result }),
      (error: unknown) => sendResponse({
        ok: false,
        error: error instanceof Error ? error.message : String(error)
      })
    );
    return true;
  });
})();
