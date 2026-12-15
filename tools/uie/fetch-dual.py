"""Build-only download. No model files or request paths supplied by callers."""
import hashlib
from pathlib import Path
import zipfile
from urllib.request import urlopen

root = Path("/app/models")
root.mkdir()
han = "https://file.hankcs.com/hanlp/"
uie = "https://bj.bcebos.com/paddlenlp/taskflow/information_extraction/"


def fetch(url, digest, target):
    path = root / target
    sha = hashlib.sha256()
    with urlopen(url, timeout=120) as response, path.open("wb") as out:
        for block in iter(lambda: response.read(1024 * 1024), b""):
            sha.update(block)
            out.write(block)
            if out.tell() > 480 * 1024 * 1024:
                raise ValueError("Unexpected asset size")
    if sha.hexdigest() != digest:
        raise ValueError("Unexpected asset digest for " + target)
    print("Verified", target, flush=True)
    return path


def unpack(resource, digest):
    path = fetch(han + resource + ".zip", digest, resource.split("/")[-1] + ".zip")
    with zipfile.ZipFile(path) as archive:
        for name in archive.namelist():
            if name.endswith((".json", ".txt", "/model.pt")):
                archive.extract(name, root)
    path.unlink()


mtl = "close_tok_pos_ner_srl_dep_sdp_con_electra_small_20220626_175100"
electra = "electra_zh_small_20210706_125427"
table = "char_table_20210602_202632.json"
unpack("mtl/" + mtl, "37bc07aa114104248c1a3cb4f32765eeb4d6cc7ff22fcff1505c3c27217375a1")
unpack("transformers/" + electra, "0ba4fef7aaa3354986fe7a6865c85875e4dad6dd5b2de32f94a4c9553dc7c617")
unpack("utils/" + table, "1576a870ee9e43056485677edf82f615e68df66fb1afc6f06964cd6ac35f52d6")
config = root / mtl / "config.json"
config.write_text(config.read_text().replace("hfl/chinese-electra-180g-small-discriminator",
                                             str(root / electra)).replace(han + "utils/" + table + ".zip",
                                                                          str(root / table)))
fetch(uie + "uie_base/config.json", "2165fc8dbd8efdec1498dc34d0f5d749bdd9d3b07f212dba3cd9400379c4f1c5", "config.json")
fetch(uie + "uie_base/vocab.txt", "8b99e7ded859fe015d33329c4a6d75cfba7784cfe8d82db7551fbf481f262fbb", "vocab.txt")
fetch(uie + "uie_base_v1.1/model_state.pdparams",
      "697dee4eac2b525c37faec0d7c28b472e6dbc1b335854eaa8220a5cfbf6c34f8", "model_state.pdparams")
