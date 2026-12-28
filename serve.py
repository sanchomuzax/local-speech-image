import argparse
import json
import subprocess
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from shutil import copyfileobj
from threading import Lock

from image_model import engine_ready, image_from_text
from scene_archive import save_scene

PORT = 8796
JOB = Lock()
ROOT = Path(__file__).resolve().parent
CAPTURES = ROOT / "captures"
TINY = ROOT / "assets" / "tinyasr"
ASSETS = {"/": (ROOT / "web/index.html", "text/html; charset=utf-8"),
          "/style.css": (ROOT / "web/style.css", "text/css; charset=utf-8"),
          "/TINYASR-LICENSE": (ROOT / "LICENSE", "text/plain; charset=utf-8")}
for name in ("app", "visual", "demo", "translate-worker", "mic-worklet", "asr-worker", "tinyasr-threads", "tinyasr-engine", "tinyasr-helper"):
    ASSETS[f"/{name}.js"] = (ROOT / f"web/{name}.js", "text/javascript; charset=utf-8")
for name in ("tinyasr", "tinyasr-relaxed", "tinyasr-mt", "tinyasr-mt-relaxed"):
    ASSETS[f"/{name}.wasm"] = (TINY / f"web/{name}.wasm", "application/wasm")
for name in ("hu-fi-et.tzf", "en-ru-uk.tzf", "silero_vad.onnx"):
    ASSETS[f"/models/{name}.gz"] = (TINY / f"models/{name}.gz", "application/gzip")

for filename in ("local-sea.webp", "local-rocket.webp", "local-forest.webp", "local-city.webp", "local-snow.webp"):
    ASSETS[f"/demo/{filename}"] = (ROOT / f"web/demo/{filename}", "image/webp")
for filename in ("transformers.web.min.js", "ort-wasm-simd-threaded.jsep.mjs", "ort-wasm-simd-threaded.jsep.wasm"):
    mime = "application/wasm" if filename.endswith(".wasm") else "text/javascript; charset=utf-8"
    ASSETS[f"/ml/{filename}"] = (ROOT / f"assets/ml/{filename}", mime)
ASSETS["/ml/TRANSFORMERS-LICENSE"] = (ROOT / "assets/ml/TRANSFORMERS-LICENSE", "text/plain; charset=utf-8")
for filename in ("config.json", "generation_config.json", "tokenizer_config.json", "tokenizer.json",
                 "onnx/encoder_model_quantized.onnx", "onnx/decoder_model_merged_quantized.onnx"):
    mime = "application/json" if filename.endswith(".json") else "application/octet-stream"
    ASSETS[f"/ml/models/hu-en/{filename}"] = (ROOT / f"assets/ml/models/hu-en/{filename}", mime)


class Handler(BaseHTTPRequestHandler):
    def end_headers(self):
        self.send_header("Cross-Origin-Opener-Policy", "same-origin")
        self.send_header("Cross-Origin-Embedder-Policy", "require-corp")
        self.send_header("Cross-Origin-Resource-Policy", "same-origin")
        self.send_header("Permissions-Policy", "microphone=(self)")
        self.send_header("Content-Security-Policy",
                         "default-src 'none'; script-src 'self' 'wasm-unsafe-eval' blob:; "
                         "style-src 'self'; img-src 'self' blob:; connect-src 'self'; worker-src 'self' blob:; "
                         "base-uri 'none'; frame-ancestors 'none'; form-action 'none'")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("X-Voice-Visual", "0.12")
        super().end_headers()

    def respond(self, status, content_type, length, *, headers=()):
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(length))
        for name, value in headers:
            self.send_header(name, value)
        self.send_header("Cache-Control", "public, max-age=3600" if self.path.startswith(("/demo/", "/ml/")) else "no-store")
        self.end_headers()

    def serve_asset(self, body):
        if self.headers.get("Host") != self.server.browser_host:
            self.send_error(403)
            return
        entry = ASSETS.get(self.path.split("?", 1)[0])
        if entry is None or not entry[0].is_file():
            self.send_error(404)
            return
        path, content_type = entry
        self.respond(200, content_type, path.stat().st_size)
        if body:
            try:
                with path.open("rb") as stream:
                    copyfileobj(stream, self.wfile)
            except (BrokenPipeError, ConnectionResetError):
                pass

    def do_GET(self):
        if self.path == "/image-status" and self.headers.get("Host") == self.server.browser_host:
            ready = engine_ready()
            self.write_bytes(200 if ready else 503, "application/json", b"true" if ready else b"false")
            return
        self.serve_asset(True)

    def write_bytes(self, status, content_type, data, *, headers=()):
        try:
            self.respond(status, content_type, len(data), headers=headers)
            self.wfile.write(data)
        except (BrokenPipeError, ConnectionResetError):
            pass

    def error_json(self, status, message):
        self.write_bytes(status, "application/json", json.dumps({"error": message}).encode())

    def do_POST(self):
        if (self.path != "/generate" or self.headers.get("Host") != self.server.browser_host
                or self.headers.get("Origin") != f"http://{self.server.browser_host}" or self.headers.get_content_type() != "application/json"):
            self.send_error(403)
            return
        try:
            length = int(self.headers.get("Content-Length", "0"))
            if not 0 < length <= 8192:
                raise ValueError()
            payload = json.loads(self.rfile.read(length))
            prompt = payload["prompt"]
            if not isinstance(prompt, str) or not 1 <= len(prompt.strip()) <= 500:
                raise ValueError()
            archive = payload.get("archive")
            if archive is not None:
                source_prompt, language = archive["source_prompt"], archive["language"]
                if not isinstance(source_prompt, str) or not 1 <= len(source_prompt.strip()) <= 240 or language not in ("hu", "en"):
                    raise ValueError()
        except (ValueError, KeyError, TypeError):
            self.error_json(400, "A képhez szöveges leírás kell.")
            return
        if not JOB.acquire(blocking=False):
            self.error_json(503, "A helyi képgenerátor még az előző képen dolgozik.")
            return
        try:
            description = prompt.strip().rstrip(".!?").replace("<", " ").replace(">", " ")
            description += ". Illustrated scene, clear subject and distinct silhouette."
            ready = engine_ready()
            if not ready:
                self.error_json(503, "A helyi képgenerátor még nem elérhető.")
                return
            image = image_from_text(description)
            headers = ()
            if archive is not None:
                saved = "unavailable"
                if self.server.server_address[0] == "127.0.0.1":
                    try:
                        save_scene(CAPTURES, image, source_prompt, description, language)
                        saved = "saved"
                    except (OSError, UnicodeError):
                        saved = "failed"
                headers = (("X-Scene-Archive", saved),)
            self.write_bytes(200, "image/png", image, headers=headers)
        except (OSError, ValueError, subprocess.SubprocessError):
            self.error_json(503, "A helyi képgenerátor nem adott kész képet.")
        finally:
            JOB.release()


    def do_HEAD(self):
        self.serve_asset(False)

    def log_message(self, _format, *args):
        pass


def server_at(port):
    address = "127.0.0.1"
    server = ThreadingHTTPServer((address, port), Handler)
    server.browser_host = f"{address}:{server.server_port}"
    return server


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Run Local Speech Image on this device.")
    parser.add_argument("--port", type=int, default=PORT)
    args = parser.parse_args()
    with server_at(args.port) as server:
        print(f"Local Speech Image: http://{server.browser_host}/", flush=True)
        server.serve_forever()
