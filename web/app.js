import { createVisual } from '/visual.js';
import { EXAMPLES, DEMO_INTERVAL, demoVoice, exampleIndex } from '/demo.js';

const byId = id => document.getElementById(id);
const ui = Object.fromEntries(['scene','stage','fullscreen','viewer-actions','panel','actions','start','demo','mute','language','level','metrics','status','transcript','transcript-text','theme','prompt-label','prompt-text','archive-images','archive-status']
  .map(id => [id, byId(id)]));
const archiveToggle = ui['archive-images'];
const archivePreference = 'save-scenes';
try {
  const saved = localStorage.getItem(archivePreference);
  archiveToggle.checked = saved === null ? archiveToggle.defaultChecked : saved === 'true';
} catch {
  archiveToggle.checked = archiveToggle.defaultChecked;
}
archiveToggle.addEventListener('change', () => {
  try {
    localStorage.setItem(archivePreference, String(archiveToggle.checked));
  } catch {
    // The switch still applies on this page if browser storage is unavailable.
  }
});
const MODELS = { hu: 'hu-fi-et.tzf', en: 'en-ru-uk.tzf' };
const BLOCK_MS = 40;
const PAUSE_BLOCKS = Math.ceil(1200 / BLOCK_MS);
const MAX_BUFFERED_BLOCKS = Math.ceil(30000 / BLOCK_MS);
const NEW_WORDS = 12;
const CONTEXT_WORDS = 24;
const PROMPT_LIMIT = 240;
let visual;
let displayedPrompt = '';
const imageCache = new Map();
let session;
let energy = 0, treble = 0, attack = 0;
let rawEnergy = 0, rawTreble = 0, rawAttack = 0, lastSound = 0;
let lastFrame = 0, nextFrame = 0, lastReport = 0;
const frameTimes = [];
let qualityDrops = 0, missedWindows = 0;

function show(message) {
  ui.status.textContent = message;
}
function controls(active) {
  ui.start.textContent = active ? 'Leállítás' : 'Indítás';
  ui.language.disabled = active;
  ui.demo.hidden = active;
}
function showMic(current) {
  const mic = current.muted ? 'Mikrofon némítva' : 'Mikrofon aktív';
  show(current.generating ? mic + ' · AI-kép készül…' : mic);
}
function toggleMute() {
  const current = session;
  if (current?.source !== 'mic' || !current.sourceReady) return;
  current.muted = !current.muted;
  for (const track of current.stream.getAudioTracks()) track.enabled = !current.muted;
  ui.mute.setAttribute('aria-pressed', String(current.muted));
  if (current.ready) showMic(current);
}
function setExpanded(expanded) {
  ui.stage.classList.toggle('expanded', expanded);
  ui.panel.inert = expanded;
  ui.status.parentElement.inert = expanded;
  ui.fullscreen.textContent = expanded ? 'Kilépés a teljes képernyőről' : 'Teljes képernyő';
  ui.fullscreen.setAttribute('aria-pressed', String(expanded));
  if (expanded) {
    ui['viewer-actions'].append(ui.mute);
    ui.stage.append(ui.theme);
  } else {
    ui.actions.append(ui.mute);
    ui.panel.prepend(ui.theme);
  }
}
async function toggleFullscreen() {
  if (ui.stage.classList.contains('expanded')) {
    if (document.fullscreenElement === ui.stage) await document.exitFullscreen();
    else setExpanded(false);
    return;
  }
  setExpanded(true);
  try {
    await ui.stage.requestFullscreen?.();
  } catch {
    // Keep the viewport-sized view when the browser denies native fullscreen.
  }
}
function ingest(pcm, current) {
  if (session !== current) return;
  let power = 0, high = 0, previous = pcm[0] || 0;
  for (const sample of pcm) {
    power += sample * sample;
    high += (sample - previous) ** 2;
    previous = sample;
  }
  const rms = Math.sqrt(power / pcm.length);
  const amplitude = rms < .003 ? 0 : rms / (rms + .055);
  rawAttack = Math.max(rawAttack * .65, Math.max(0, amplitude - rawEnergy) * 2.7);
  rawEnergy = amplitude;
  rawTreble = Math.min(1, Math.sqrt(high / pcm.length) * 9);
  current.blocks++;
  if (rms > .004) {
    current.audible++;
    current.lastVoiceBlock = current.blocks;
  }
  lastSound = performance.now();

  current.audio.push(pcm);
  if (current.audio.length > MAX_BUFFERED_BLOCKS) {
    current.audio.shift();
    current.drops++;
  }
  flushAudio(current);
}
function flushAudio(current) {
  if (session !== current || !current.ready || current.inFlight || !current.audio.length) return;
  const parts = current.audio.splice(0, 10);
  const batch = new Float32Array(parts.reduce((sum, part) => sum + part.length, 0));
  let offset = 0;
  for (const part of parts) {
    batch.set(part, offset);
    offset += part.length;
  }
  current.inFlight = current.blocks - current.audio.length;
  current.worker.postMessage({ type: 'audio', x: batch }, [batch.buffer]);
}
async function asset(path, signal) {
  const result = await fetch(path, {signal});
  if (!result.ok) throw new Error('Erőforrás: ' + path + ' (' + result.status + ')');
  return result.arrayBuffer();
}
async function compressed(path, signal) {
  const bytes = await asset(path, signal);
  const data = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Response(data).arrayBuffer();
}
async function wasm(name, signal) {
  const relaxed = await asset('/' + name + '-relaxed.wasm', signal);
  return WebAssembly.validate(relaxed) ? relaxed : asset('/' + name + '.wasm', signal);
}
const renderWords = parts => parts.map((part, index) => (index && !part.join ? ' ' : '') + part.text).join('').trim();
function acceptEvents(current, events) {
  if (!events.length) return;
  for (const event of events) {
    if (event.type === 'commit' || event.type === 'replace') {
      current.stable = (event.type === 'replace' ? event.words : current.stable.concat(event.words)).slice(-64);
      current.partial = [];
    } else if (event.type === 'partial') {
      current.partial = [...(event.open || []), ...(event.tail || [])];
    }
  }
  const caption = renderWords(current.stable.concat(current.partial).slice(-24));
  if (caption && ui['transcript-text'].textContent !== caption) {
    ui['transcript-text'].textContent = caption;
    ui.transcript.scrollTop = ui.transcript.scrollHeight;
  }
}
function maybeSendScene(current) {
  if (session !== current || current.generating) return;
  const fresh = current.stable.concat(current.partial).filter(word => word.end > current.promptEnd);
  if (!fresh.length) return;
  const paused = current.blocks - current.processedBlock <= 5
    && current.processedBlock - current.lastVoiceBlock >= PAUSE_BLOCKS;
  if (!paused && fresh.length < NEW_WORDS) return;
  const next = fresh.slice(-NEW_WORDS);
  const parts = current.promptWords.slice(-(CONTEXT_WORDS - next.length)).concat(next);
  while (parts.length > 1 && renderWords(parts).length > PROMPT_LIMIT) parts.shift();
  const text = renderWords(parts).slice(0, PROMPT_LIMIT);
  if (text.length < 5) return;
  current.promptEnd = Math.max(...fresh.map(word => word.end));
  current.promptWords = parts;
  if (text !== current.lastText) void sendScene(current, text);
}
function showPrompt(text, pending = false) {
  ui.theme.hidden = !text;
  ui['prompt-label'].textContent = pending ? 'Készülő kép promptja' : 'Kép promptja';
  ui['prompt-text'].textContent = text;
}
function displayFrame(current, image, prompt) {
  if (session !== current) return;
  current.scenes++;
  visual.set(image, performance.now(), current.source === 'demo' ? 1300 : 3200);
  displayedPrompt = prompt;
  showPrompt(prompt);
}
function decodeImage(url) {
  const image = new Image();
  image.src = url;
  return image.decode().then(() => image);
}
function translate(current, text) {
  if (current.lang === 'en') return Promise.resolve(text);
  current.translator ??= new Worker('/translate-worker.js', {type: 'module'});
  return new Promise((resolve, reject) => {
    const id = ++current.translationId;
    const signal = current.cancel.signal;
    if (signal.aborted) {
      reject(signal.reason);
      return;
    }
    const finish = (error, value) => {
      clearTimeout(timer);
      signal.removeEventListener('abort', aborted);
      current.translator.onmessage = current.translator.onerror = null;
      if (error) reject(error);
      else resolve(value);
    };
    const aborted = () => finish(signal.reason);
    const timer = setTimeout(() => finish(new Error('A magyar fordító időtúllépést jelzett.')), 25000);
    signal.addEventListener('abort', aborted, {once: true});
    current.translator.onerror = () => finish(new Error('A helyi magyar fordító nem indult el.'));
    current.translator.onmessage = ({data}) => {
      if (data.id !== id) return;
      if (data.english) finish(null, data.english);
      else finish(new Error('A helyi magyar fordító nem adott eredményt.'));
    };
    current.translator.postMessage({id, text});
  });
}
async function sendScene(current, text) {
  current.generating = true;
  current.lastText = text;
  const startedAt = performance.now();
  let failed = false;
  showMic(current);
  showPrompt(text, true);
  try {
    const english = await translate(current, text);
    if (session !== current) return;
    const payload = {prompt: english};
    if (archiveToggle.checked) {
      payload.archive = {source_prompt: text, language: current.lang};
    }
    const response = await fetch('/generate', {
      method: 'POST', headers: {'Content-Type': 'application/json'},
      body: JSON.stringify(payload), signal: current.cancel.signal,
    });
    if (!response.ok) {
      const result = await response.json();
      throw new Error(result.error);
    }
    if (session === current && payload.archive) {
      const saved = response.headers.get('X-Scene-Archive') === 'saved';
      ui['archive-status'].hidden = false;
      ui['archive-status'].textContent = saved ? 'A kép és a prompt elmentve.' : 'A kép elkészült, a mentés sikertelen.';
    }
    const url = URL.createObjectURL(await response.blob());
    try {
      const image = await decodeImage(url);
      displayFrame(current, image, text);
      if (session === current) {
        current.lastImageMs = performance.now() - startedAt;
      }
    } finally {
      URL.revokeObjectURL(url);
    }
  } catch (error) {
    if (session === current) {
      failed = true;
      showPrompt(displayedPrompt);
      show(error.message);
    }
  } finally {
    current.generating = false;
    if (session === current && !failed) showMic(current);
  }
}
function loadDemoImage(example) {
  if (!imageCache.has(example.image)) {
    const loading = decodeImage(example.image).catch(error => {
      imageCache.delete(example.image);
      throw error;
    });
    imageCache.set(example.image, loading);
  }
  return imageCache.get(example.image);
}
function showExample(current, index) {
  current.example = index;
  const example = EXAMPLES[index];
  show('Néma bemutató · ' + (index + 1) + '/' + EXAMPLES.length);
  loadDemoImage(example).then(image => {
    if (session !== current || current.example !== index) return;
    displayFrame(current, image, example[current.lang]);
    loadDemoImage(EXAMPLES[(index + 1) % EXAMPLES.length]).catch(() => {});
  }).catch(() => {
    if (session === current && current.example === index) show('A bemutatókép betöltése nem sikerült.');
  });
}
async function bootWorker(current) {
  const signal = current.cancel.signal;
  const threads = self.crossOriginIsolated ? Math.min(4, navigator.hardwareConcurrency || 1) : 1;
  const [base, vad, model, mt, helper] = await Promise.all([
    wasm('tinyasr', signal),
    compressed('/models/silero_vad.onnx.gz', signal),
    compressed('/models/' + MODELS[current.lang] + '.gz', signal),
    threads > 1 ? wasm('tinyasr-mt', signal) : null,
    asset('/tinyasr-helper.js', signal).then(buf => new TextDecoder().decode(buf)),
  ]);
  if (session !== current) return;
  const worker = new Worker('/asr-worker.js');
  current.worker = worker;
  worker.onerror = event => {
    if (session === current) stop('Beszédfelismerési hiba: ' + event.message);
  };
  worker.onmessage = ({data}) => {
    if (session !== current) return;
    switch (data.type) {
      case 'ready':
        current.threads = data.threads;
        worker.postMessage({type: 'model', file: MODELS[current.lang], buf: model}, [model]);
        break;
      case 'loaded':
        worker.postMessage({type: 'start', lang: current.lang, file: MODELS[current.lang]});
        break;
      case 'started':
        current.ready = true;
        updateListening(current);
        flushAudio(current);
        break;
      case 'events':
        acceptEvents(current, data.ev);
        break;
      case 'consumed':
        current.processedBlock = current.inFlight;
        current.inFlight = 0;
        maybeSendScene(current);
        flushAudio(current);
        break;
      case 'error':
        stop('Beszédfelismerési hiba: ' + data.text);
        break;
    }
  };
  worker.postMessage({type: 'init', wasm: base, vad, mt, threads, helper}, mt ? [base, vad, mt] : [base, vad]);
}
function updateListening(current) {
  if (current.ready && current.sourceReady) {
    showMic(current);
  }
}
async function openMic(current) {
  if (!navigator.mediaDevices?.getUserMedia) throw new Error('A mikrofon a saját eszközödön futó, helyi címen érhető el.');
  const context = new AudioContext();
  current.context = context;
  await context.resume();
  const stream = await navigator.mediaDevices.getUserMedia({audio: {
    echoCancellation: false, autoGainControl: false, noiseSuppression: false,
  }});
  if (session !== current) {
    stream.getTracks().forEach(track => track.stop());
    return;
  }
  current.stream = stream;
  await context.audioWorklet.addModule('/mic-worklet.js');
  if (session !== current) return;
  const node = new AudioWorkletNode(context, 'microphone-pcm', {numberOfOutputs: 0});
  node.port.onmessage = ({data}) => ingest(data, current);
  current.node = node;
  current.input = context.createMediaStreamSource(stream);
  current.input.connect(node);
  current.sourceReady = true;
  ui.mute.disabled = false;
  updateListening(current);
}
function stop(message = 'Leállítva') {
  const old = session;
  session = null;
  if (old) {
    old.cancel.abort();
    old.worker?.terminate();
    old.translator?.terminate();
    old.input?.disconnect();
    old.node?.port.close();
    old.stream?.getTracks().forEach(track => track.stop());
    old.context?.close().catch(() => {});
  }
  rawEnergy = rawTreble = rawAttack = 0;
  ui.mute.hidden = true;
  ui.mute.setAttribute('aria-pressed', 'false');
  ui.transcript.hidden = true;
  ui['transcript-text'].textContent = '';
  showPrompt(displayedPrompt);
  controls(false);
  show(message);
}
function begin(source) {
  if (!visual) return;
  const current = {
    lang: ui.language.value, source, cancel: new AbortController(), audio: [],
    stable: [], partial: [], translationId: 0, promptWords: [], promptEnd: -1,
    drops: 0, blocks: 0, inFlight: 0, processedBlock: 0, lastVoiceBlock: 0,
    audible: 0, scenes: 0, started: performance.now(),
  };
  session = current;
  controls(true);
  if (source === 'demo') {
    showExample(current, 0);
    return;
  }
  show('Helyi beszédmodell betöltése…');
  ui.mute.hidden = false;
  ui.mute.disabled = true;
  ui.transcript.hidden = false;
  ui['transcript-text'].textContent = 'Várakozás a beszédre…';
  Promise.all([openMic(current), bootWorker(current)]).catch(error => {
    if (session === current) stop('Indítási hiba: ' + error.message);
  });
}
ui.start.addEventListener('click', () => session ? stop() : begin('mic'));
ui.demo.addEventListener('click', () => begin('demo'));
ui.mute.addEventListener('click', toggleMute);
ui.fullscreen.addEventListener('click', toggleFullscreen);
document.addEventListener('fullscreenchange', () => setExpanded(document.fullscreenElement === ui.stage));
window.addEventListener('keydown', event => {
  if (event.key === 'Escape' && !document.fullscreenElement && ui.stage.classList.contains('expanded')) setExpanded(false);
});
window.addEventListener('pagehide', () => stop());
function animate(now) {
  requestAnimationFrame(animate);
  if (now + 1 < nextFrame || !visual) return;
  const elapsed = now - lastFrame;
  lastFrame = now;
  const interval = 1000 / (matchMedia('(prefers-reduced-motion: reduce)').matches ? 20 : 30);
  nextFrame = Math.max(now - interval * .5, nextFrame) + interval;
  const current = session;
  const sinceStart = Math.max(0, now - (current?.started ?? now));
  const demo = current?.source === 'demo';
  if (demo) {
    const index = exampleIndex(sinceStart);
    if (current.example !== index) showExample(current, index);
  }
  const speaking = now - lastSound < 130;
  const voice = demo ? demoVoice(EXAMPLES[current.example], sinceStart % DEMO_INTERVAL)
    : {energy: speaking ? rawEnergy : 0, treble: speaking ? rawTreble : 0, attack: speaking ? rawAttack : 0};
  energy += (voice.energy - energy) * (voice.energy > energy ? .7 : .20);
  treble += (voice.treble - treble) * .44;
  attack += (voice.attack - attack) * .50;
  visual.draw(now, energy, treble, attack);
  ui.level.style.transform = 'scaleX(' + energy.toFixed(3) + ')';
  if (elapsed < 1500 && elapsed > 0) frameTimes.push(elapsed);
  if (now - lastReport >= 2000 && frameTimes.length) {
    const average = frameTimes.reduce((sum, time) => sum + time, 0) / frameTimes.length;
    const p95 = frameTimes.sort((a, b) => a - b)[Math.floor((frameTimes.length - 1) * .95)];
    frameTimes.length = 0;
    lastReport = now;
    missedWindows = average > 40 ? missedWindows + 1 : 0;
    if (missedWindows >= 2 && qualityDrops < 2) {
      visual.reduceQuality();
      qualityDrops++;
      missedWindows = 0;
    }
    const parts = ['Canvas 2D', (1000/average).toFixed(1) + ' FPS', 'p95 ' + p95.toFixed(0) + ' ms'];
    if (current && current.source !== 'demo') {
      parts.push(current.audible + '/' + current.blocks + ' aktív hangblokk',
        'ASR-puffer ' + ((current.blocks - current.processedBlock) * BLOCK_MS / 1000).toFixed(1) + ' mp',
        current.drops + ' eldobott blokk', (current.threads || 0) + ' ASR-szál');
    }
    if (current?.scenes) parts.push(current.scenes + ' képváltás');
    if (current?.lastImageMs) parts.push('kép ' + (current.lastImageMs / 1000).toFixed(1) + ' mp');
    ui.metrics.textContent = parts.join(' · ');

  }
}

try {
  visual = createVisual(ui.scene);
  requestAnimationFrame(animate);
} catch (error) {
  stop(error.message);
  ui.start.disabled = ui.demo.disabled = true;
}
