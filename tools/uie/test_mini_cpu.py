"""Offline smoke tests against the pinned checkpoint; use only synthetic input."""
import os
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest

from serve import local_model, candidates


class MiniCPUTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.model = local_model(Path(os.environ.get("UIE_TEST_MODEL_DIR", "/app/uie-mini")))

    def test_reference_spans(self):
        # Independent Paddle 3.2.2 / PaddleNLP 2.8.1 reference, not the release probe.
        text = "小刘在3月8日退回了79.50元。"
        rows = candidates(self.model, text)["rows"]
        self.assertEqual([(row["start"], row["end"], row["label"]) for row in rows],
                         [(3, 7, "TIME"), (10, 16, "MONEY")])
        self.assertAlmostEqual(rows[0]["score"], 0.99449893, delta=1e-4)
        self.assertAlmostEqual(rows[1]["score"], 0.95893726, delta=1e-4)

    def test_original_positions(self):
        sentence = "📘 周宁于8月17日06时20分支付了35美元。"
        text = sentence + "\r\n" + sentence
        rows = candidates(self.model, text)["rows"]
        self.assertEqual([(row["start"], row["end"], row["surface"]) for row in rows],
                         [(base + start, base + end, token)
                          for base in (0, len(sentence) + 2)
                          for start, end, token in ((5, 16, "8月17日06时20分"), (19, 23, "35美元"))])

    def test_no_entities(self):
        self.assertEqual(candidates(self.model, "无金额或日期的普通文本。")["rows"], [])

    def test_bad_checkpoint(self):
        with TemporaryDirectory() as directory:
            path = Path(directory)
            (path / "model_state.pdparams").write_bytes(b"unverified")
            with self.assertRaisesRegex(ValueError, "Unverified UIE Mini file"):
                local_model(path)


if __name__ == "__main__":
    unittest.main()
