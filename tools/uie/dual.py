"""Offline HanLP 2 MSRA + UIE Base v1.1. Only source-aligned suggestions leave the worker."""
import json
import re

from mini_cpu import MiniCPU


class Dual:
    def __init__(self, root):
        import torch
        import hanlp
        torch.set_num_threads(1)
        self.han = hanlp.load(str(next(root.glob("close_*"))), devices=-1)
        # Stream the verified, read-only checkpoint to avoid a second 450 MiB copy.
        with (root / "model_state.pdparams").open("rb") as stream:
            self.base = MiniCPU(stream, (root / "vocab.txt").read_bytes(),
                                json.loads((root / "config.json").read_text()))

    def names(self, text):
        doc = self.han(text, tasks="ner/msra")
        positions = []
        cursor = 0
        for token in doc["tok/fine"]:
            start = text.find(token, cursor)
            if start < 0 or text[cursor:start].strip():
                return  # Normalization changed offsets. Never guess.
            cursor = start + len(token)
            positions.append((start, cursor))
        for _, label, a, b in doc["ner/msra"]:
            if label in {"PERSON", "LOCATION", "ORGANIZATION"} and 0 <= a < b <= len(positions):
                yield positions[a][0], positions[b-1][1], label, "hanlp2", None

    def window(self, text):
        yield from self.names(text)
        # Avoid two extra Base passes on windows without date/currency cues.
        for prompt, label, cue in (
            ("组织机构名", "ORGANIZATION", "."),
            ("时间", "TIME", "[年月日时点周昨今明早晚晨午天:：]"),
            ("金额", "MONEY", "[元币镑块￥¥$€]"),
        ):
            if re.search(cue, text):
                for a, b, score in self.base._spans(prompt, text):
                    yield a, b, label, "uie-base", score

    def propose(self, text):
        rows = {}
        offset = 0
        while offset < len(text):
            part = text[offset:offset+240]
            if part.strip():
                for a, b, label, engine, score in self.window(part):
                    if not 0 <= a < b <= len(part) or b-a > 48:
                        continue
                    if (offset and a == 0) or (offset+len(part) < len(text) and b == len(part)):
                        continue
                    row = dict(start=offset+a, end=offset+b, label=label, engine=engine,
                               surface=part[a:b], score=score)
                    rows[(offset+a, offset+b, label, engine)] = row
            if offset + len(part) >= len(text):
                break
            offset += 190
        return sorted(rows.values(), key=lambda r: (r["start"], -r["end"]))[:96]
