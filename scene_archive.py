import json
from datetime import datetime, timezone
from pathlib import Path
from tempfile import TemporaryDirectory
from uuid import uuid4


def save_scene(root, image, source_prompt, model_prompt, language):
    now = datetime.now(timezone.utc)
    name = f"{now:%Y%m%dT%H%M%SZ}-{uuid4().hex}"
    metadata = {
        "created_at": now.isoformat(),
        "language": language,
        "source_prompt": source_prompt,
        "model_prompt": model_prompt,
        "image": "image.png",
    }
    root.mkdir(mode=0o700, parents=True, exist_ok=True)
    with TemporaryDirectory(prefix=".pending-", dir=root) as temporary:
        staging = Path(temporary)
        (staging / "image.png").write_bytes(image)
        (staging / "prompt.json").write_text(json.dumps(metadata, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        staging.rename(root / name)
