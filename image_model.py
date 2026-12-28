import os
import subprocess
import sys
from pathlib import Path
from tempfile import TemporaryDirectory

ROOT = Path(__file__).resolve().parent
MODEL_DIR = ROOT / "assets" / "image"
IMAGE_ENGINE = Path(os.environ.get("LSI_IMAGE_ENGINE", MODEL_DIR / "sd-cli")).resolve()
MODEL = MODEL_DIR / "sdxs.gguf"
OFFLINE = ROOT / "scripts" / "offline.py"


def engine_ready():
    return os.access(IMAGE_ENGINE, os.X_OK) and MODEL.is_file() and OFFLINE.is_file()


def image_from_text(prompt, width=192, height=192, seed=86150):
    with TemporaryDirectory(prefix="beszedkep-") as directory:
        output = Path(directory) / "image.png"
        prompt = prompt.translate({ord("<"): " ", ord(">"): " "})
        subprocess.run(
            ["nice", "-n", "5", sys.executable, str(OFFLINE), str(IMAGE_ENGINE), "-m", str(MODEL), "-p", prompt,
             "-W", str(width), "-H", str(height), "--steps", "1",
             "--cfg-scale", "1", "--sampling-method", "euler", "--scheduler", "lcm",
             "--type", "q8_0", "-s", str(seed), "-t", "4", "-o", str(output)],
            check=True, timeout=100, stdin=subprocess.DEVNULL,
            stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
        )
        image = output.read_bytes()
    if not image.startswith(b"\x89PNG\r\n\x1a\n"):
        raise ValueError("Invalid image")
    return image
