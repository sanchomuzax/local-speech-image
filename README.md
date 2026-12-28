# Local Speech Image

A local web prototype that turns live Hungarian or English speech into changing AI-generated images. It was developed for an Android phone, with speed and continuous listening as the priorities.

**Microphone → TinyASR → rolling prompt → local SDXS → animated canvas**

- TinyASR transcribes the microphone in a browser worker. A local OPUS-MT model translates Hungarian prompts into English.
- A scene can start after 12 new recognized words, or after a 1.2-second pause for a shorter fragment. One image runs at a time. The rolling prompt retains up to 24 words and 240 characters. New speech pushes out the oldest context.
- The pending prompt appears as soon as the request starts. The previous image stays visible until the next is ready. Completed images blend over 3.2 seconds, with an instant switch when reduced motion is enabled.
- Fullscreen keeps the mute button accessible during microphone sessions. Muting pauses microphone input while the current image request finishes.
- The silent demo cycles through five images generated with the same local model. Live prompts come from the transcript and go to the model.

## Run locally

The silent demo needs only Python 3.11+ and a recent browser.

```sh
python3 serve.py
```

Open [the local app](http://127.0.0.1:8796/) on the **same device** and select **Néma bemutató** (silent demo). The interface is currently in Hungarian. For live speech, choose a language and select **Indítás** (start). **Némítás** mutes the microphone. **Teljes képernyő** opens fullscreen.

### Enable live generation

The tested image engine is a CPU build for Android arm64. Use a Linux userspace on Android with Python 3.11+, `nice`, and `libseccomp.so.2` installed. On Debian, the relevant packages are `python3`, `coreutils`, and `libseccomp2`. The Android executable needs access to Android’s native linker and libraries.

```sh
python3 scripts/setup_assets.py --android-engine
python3 scripts/setup_assets.py --android-engine --check
python3 serve.py
```

Setup downloads about 0.9 GB from the upstream projects, verifies SHA-256 digests, and stores the files under `assets/`. After setup, recognition, translation and image generation run locally. Add `--english-only` to skip the Hungarian translation files and select **English** in the app. A compatible CLI on Linux can be supplied with `LSI_IMAGE_ENGINE=/absolute/path/to/sd-cli`, omitting `--android-engine` during asset setup. Other desktop builds have not been verified. See the [asset manifest](scripts/assets.json) for exact revisions.

## Privacy and limitations

The Python server binds to loopback. The browser sends the translated prompt to the local image endpoint. Microphone samples and the live transcript are held in memory. Temporary generation files are removed from disk after the request. The image subprocess runs with Linux seccomp rules that deny socket creation and connection. The app does not load external resources during use. Browser microphone permissions are still required.

Enable **Képek és promptok mentése** to keep finished images for later analysis. Saving is off by default and the browser remembers your choice. The switch applies when a request is sent. Each saved image has a `prompt.json` with the original prompt, exact model prompt, language and UTC timestamp. The server stores pairs under `captures/` on the same device. The archive excludes microphone audio and the full transcript. It stays on disk until you remove it.

The prototype captures the microphone. Android Chrome was not able to capture another app’s internal audio in the tested setup. The one-step SDXS configuration delivers a finished 192 × 192 image. The canvas blend is a transition between finished images. End-to-end latency varies with speech, device load and model initialization. The latest fullscreen and mute flow was checked in automated tests. A live microphone retest of that version in Android Chrome is pending.

See [the development notes in Hungarian](DEVELOPMENT.hu.md) for milestones and measurements.

## License and dependencies

Project source is distributed under [AGPL-3.0](LICENSE). The TinyASR worker adapters are based on the [TinyASR browser demo](https://github.com/dkaraush/tinyasr/tree/39021c5372df3d311c9968583c60331e03ab097b/web) under AGPL-3.0. The dependency files are downloaded separately and remain subject to their upstream terms.

- [TinyASR](https://github.com/dkaraush/tinyasr/tree/39021c5372df3d311c9968583c60331e03ab097b) for recognition and voice activity detection.
- [OPUS-MT Hungarian to English](https://huggingface.co/Xenova/opus-mt-hu-en), [Transformers.js](https://github.com/huggingface/transformers.js) and [ONNX Runtime](https://github.com/microsoft/onnxruntime) for translation.
- [Android sd.cpp runner](https://github.com/akleine/sdcpp-on-android/tree/d4aedd5964e72fbdf17add6774c12f17cf9a1648) and [SDXS GGUF model card](https://huggingface.co/concedo/sdxs-512-tinySDdistilled-GGUF) for image generation.
