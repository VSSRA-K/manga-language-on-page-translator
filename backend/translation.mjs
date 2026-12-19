import { mkdir } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { env, pipeline } from "@huggingface/transformers";

const MODEL_CACHE = join(
  process.env.LOCALAPPDATA || homedir(),
  "manga-language-on-page-translator",
  "transformers-cache"
);
const MODEL_BY_SOURCE = {
  spa: "onnx-community/opus-mt-es-en",
  ita: "onnx-community/opus-mt-it-en",
  kor: "Xenova/opus-mt-ko-en",
  jpn_vert: "onnx-community/opus-mt-ja-en",
  chi_sim: "onnx-community/opus-mt-zh-en"
};

let translator;
let translatorModel;
let queuedTranslation = Promise.resolve();

export function translateTexts(sourceLanguage, targetLanguage, texts) {
  const task = queuedTranslation.then(async () => {
    if (texts.length === 0) {
      return [];
    }
    if (sourceLanguage === targetLanguage) {
      return texts;
    }

    const model = MODEL_BY_SOURCE[sourceLanguage];
    if (!model || targetLanguage !== "eng") {
      throw new Error("This source-to-English translation model is not supported.");
    }

    if (!translator || translatorModel !== model) {
      if (translator) {
        await translator.dispose();
        translator = undefined;
        translatorModel = undefined;
      }

      await mkdir(MODEL_CACHE, { recursive: true });
      env.cacheDir = MODEL_CACHE;
      translator = await pipeline("translation", model, { dtype: "q8" });
      translatorModel = model;
    }

    const output = await translator(texts);
    if (output.length !== texts.length ||
        output.some((item) => typeof item.translation_text !== "string" ||
          item.translation_text.trim().length === 0)) {
      throw new Error("The translation model returned an incomplete result.");
    }
    return output.map((item) => item.translation_text.trim());
  });

  queuedTranslation = task.then(() => undefined, () => undefined);
  return task;
}
