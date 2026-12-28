// The TinyASR engine and threaded WASM glue are shared with the local recorder.
importScripts('/tinyasr-threads.js', '/tinyasr-engine.js');
const runTinyAsr = self.onmessage;
self.onmessage = async event => {
  const message = event.data;
  await runTinyAsr.call(self, event);
  if (message.type === 'start' && S) postMessage({ type: 'started' });
  if (message.type === 'audio') postMessage({ type: 'consumed' });
};
