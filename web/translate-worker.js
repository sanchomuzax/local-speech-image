import { env, pipeline } from '/ml/transformers.web.min.js';

env.allowRemoteModels = false;
env.allowLocalModels = true;
env.localModelPath = '/ml/models/';
env.backends.onnx.wasm.wasmPaths = new URL('/ml/', self.location.href).href;
env.backends.onnx.wasm.numThreads = self.crossOriginIsolated ? 2 : 1;
env.useBrowserCache = true;

let translator;
self.onmessage = async ({data}) => {
  try {
    translator ??= await pipeline('translation', 'hu-en', {
      device: 'wasm', dtype: 'q8', local_files_only: true,
    });
    const output = await translator(data.text, {max_new_tokens: 66, num_beams: 1});
    self.postMessage({id: data.id, english: output[0].translation_text});
  } catch (error) {
    self.postMessage({id: data.id, error: String(error.message || error)});
  }
};
