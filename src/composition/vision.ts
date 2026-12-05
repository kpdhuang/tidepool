import { AnimatedVision } from '../adapters/vision/animated.js';
import { BlipVision } from '../adapters/vision/blip.js';
import { CompositeVision } from '../adapters/vision/composite.js';
import { FallbackVision } from '../adapters/vision/fallback.js';
import { FlorenceVision } from '../adapters/vision/florence.js';
import { OcrVision } from '../adapters/vision/ocr.js';
import { OllamaVision } from '../adapters/vision/ollama.js';
import { OpenAIVision } from '../adapters/vision/openai.js';
import type { VisionPort } from '../ports/vision.js';
import type { TidepoolConfig } from '../config.js';

/** 按配置挑识图实现；`off` 返回 undefined。统一套一层动图取帧。 */
export function createVision(
  config: TidepoolConfig['vision'],
  env: { visionApiKey?: string } = {},
): VisionPort | undefined {
  const core: VisionPort | undefined =
    config.provider === 'off'
      ? undefined
      : config.provider === 'ollama'
        ? new FallbackVision(
            new OllamaVision({ baseUrl: config.baseUrl, model: config.model }),
            new OcrVision(),
          )
        : config.provider === 'florence'
          ? new CompositeVision([new FlorenceVision({ baseUrl: config.baseUrl }), new OcrVision()])
          : config.provider === 'blip'
            ? new CompositeVision([new BlipVision({ baseUrl: config.baseUrl }), new OcrVision()])
            : config.provider === 'openai'
              ? new FallbackVision(
                  new OpenAIVision({
                    baseUrl: config.baseUrl,
                    model: config.model,
                    apiKey: config.apiKey ?? env.visionApiKey,
                  }),
                  new OcrVision(),
                )
              : new OcrVision();
  return core === undefined ? undefined : new AnimatedVision(core);
}
