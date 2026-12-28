"""Download and verify the external files used by Local Speech Image."""
import argparse
import hashlib
import json
from pathlib import Path
from shutil import copyfileobj
from tempfile import NamedTemporaryFile
from urllib.request import urlopen


ROOT = Path(__file__).resolve().parent


def sha256(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def install(asset, *, check_only):
    path = ROOT.parent / "assets" / asset["path"]
    if path.is_file() and sha256(path) == asset["sha256"]:
        print(f"Verified {asset['path']}", flush=True)
        return
    if check_only:
        raise ValueError(f"Missing file or checksum mismatch: {asset['path']}")

    print(f"Downloading {asset['path']}", flush=True)
    path.parent.mkdir(parents=True, exist_ok=True)
    with NamedTemporaryFile(dir=path.parent, delete=False) as tmp:
        pending = Path(tmp.name)
        try:
            with urlopen(asset["url"], timeout=90) as remote:
                copyfileobj(remote, tmp, length=1024 * 1024)
            tmp.close()
            if sha256(pending) != asset["sha256"]:
                raise ValueError(f"Checksum mismatch: {asset['path']}")
            if asset["group"] == "android":
                pending.chmod(0o755)
            pending.replace(path)
        finally:
            pending.unlink(missing_ok=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--android-engine", action="store_true", help="Download the tested Android arm64 sd-cli")
    parser.add_argument("--english-only", action="store_true", help="Skip the Hungarian-to-English translation assets")
    parser.add_argument("--check", action="store_true", help="Verify existing assets without using the network")
    args = parser.parse_args()
    groups = {"core"}
    if not args.english_only:
        groups.add("translation")
    if args.android_engine:
        groups.add("android")

    try:
        for asset in json.loads((ROOT / "assets.json").read_text()):
            if asset["group"] in groups:
                install(asset, check_only=args.check)
    except (OSError, ValueError) as error:
        parser.exit(1, f"{error}\n")


if __name__ == "__main__":
    main()
