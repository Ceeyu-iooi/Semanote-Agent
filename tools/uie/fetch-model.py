"""Populate an image-local directory with the exact upstream UIE Mini files."""
import hashlib
from pathlib import Path
import sys
from urllib.request import urlopen

from serve import MINI_DIGESTS

prefix = "https://bj.bcebos.com/paddlenlp/taskflow/information_extraction"
paths = {
    "model_state.pdparams": "uie_mini_v1.1/model_state.pdparams",
    "config.json": "uie_mini/config.json",
    "vocab.txt": "uie_base/vocab.txt",
    "special_tokens_map.json": "uie_base/special_tokens_map.json",
    "tokenizer_config.json": "uie_base/tokenizer_config.json",
}
target = Path(sys.argv[1])
target.mkdir(parents=True, exist_ok=True)
for name, item in paths.items():
    expected = MINI_DIGESTS[name]
    temp = target / (name + ".download")
    sha = hashlib.sha256()
    size = 0
    with urlopen(prefix + "/" + item, timeout=120) as source, temp.open("wb") as out:
        if source.geturl() != prefix + "/" + item:
            raise ValueError("Unexpected upstream UIE model URL")
        for block in iter(lambda: source.read(1024 * 1024), b""):
            size += len(block)
            if size > 150 * 1024 * 1024:
                raise ValueError("UIE asset is unexpectedly large")
            sha.update(block)
            out.write(block)
    if sha.hexdigest() != expected:
        raise ValueError("Unexpected UIE asset digest: " + name)
    temp.replace(target / name)
    print("Verified UIE Mini asset:", name, flush=True)
