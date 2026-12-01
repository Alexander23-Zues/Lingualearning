import {FilesetResolver, ObjectDetector} from "@mediapipe/tasks-vision";
import simdLoader from "../node_modules/@mediapipe/tasks-vision/wasm/vision_wasm_internal.js?url";
import simdBinary from "../node_modules/@mediapipe/tasks-vision/wasm/vision_wasm_internal.wasm?url";
import standardLoader from "../node_modules/@mediapipe/tasks-vision/wasm/vision_wasm_nosimd_internal.js?url";
import standardBinary from "../node_modules/@mediapipe/tasks-vision/wasm/vision_wasm_nosimd_internal.wasm?url";

const MODEL_URL = "/assets/object-detector/efficientdet-lite2/efficientdet_lite2.tflite";
let detector;

export function loadEfficientDetector() {
  detector ??= (async () => {
    const simd = await FilesetResolver.isSimdSupported();
    return ObjectDetector.createFromOptions({
      wasmLoaderPath: simd ? simdLoader : standardLoader,
      wasmBinaryPath: simd ? simdBinary : standardBinary,
    }, {
      baseOptions: {modelAssetPath: MODEL_URL, delegate: "CPU"},
      runningMode: "IMAGE",
      scoreThreshold: .35,
      maxResults: 20,
    });
  })().catch(error => {
    detector = undefined;
    throw error;
  });
  return detector;
}

export async function detectEfficientObjects(canvas) {
  const model = await loadEfficientDetector();
  return model.detect(canvas).detections.flatMap(({categories, boundingBox: box}) => {
    const label = categories[0];
    return label?.categoryName && box ? [{
      class: label.categoryName, score: label.score,
      bbox: [box.originX, box.originY, box.width, box.height],
    }] : [];
  });
}
