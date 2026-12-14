"""CPU inference for the pinned ERNIE UIE Mini v1.1 checkpoint, batch size one."""
import io
import pickle
import re

import numpy as np
from scipy.special import expit, ndtr, softmax
from tokenizers import BertWordPieceTokenizer


class _Weights(pickle.Unpickler):
    """Only NumPy array reconstruction is needed by the verified .pdparams."""

    def find_class(self, module, name):
        if (module, name) not in {
            ("numpy.core.multiarray", "_reconstruct"),
            ("numpy", "ndarray"),
            ("numpy", "dtype"),
        }:
            raise pickle.UnpicklingError("Unexpected UIE checkpoint object")
        return super().find_class(module, name)


class MiniCPU:
    """Use runtime-dispatched BLAS instead of a Paddle wheel requiring AVX."""

    def __init__(self, checkpoint, vocab, config):
        self.weights = _Weights(io.BytesIO(checkpoint) if isinstance(checkpoint, bytes) else checkpoint).load()
        self.config = config
        tokens = vocab.decode("utf-8").splitlines()
        self.tokenizer = BertWordPieceTokenizer({word: i for i, word in enumerate(tokens)}, lowercase=True)

    def _linear(self, x, name):
        return x @ self.weights[name + ".weight"] + self.weights[name + ".bias"]

    def _norm(self, x, name):
        centered = x - x.mean(axis=-1, keepdims=True)
        variance = np.square(centered).mean(axis=-1, keepdims=True)
        scaled = centered / np.sqrt(variance + self.config["layer_norm_eps"])
        return scaled * self.weights[name + ".weight"] + self.weights[name + ".bias"]

    def _attention(self, x, prefix):
        # No padding in a single unpadded prompt/text pair: all keys are visible.
        heads = self.config["num_attention_heads"]

        def project(key):
            vector = self._linear(x, prefix + key + "_proj")
            return vector.reshape(len(x), heads, -1).transpose(1, 0, 2)

        query, key, value = map(project, "qkv")
        scores = (query @ key.swapaxes(1, 2)) / np.float32(query.shape[-1] ** 0.5)
        context = softmax(scores, axis=-1) @ value
        return self._linear(context.transpose(1, 0, 2).reshape(x.shape), prefix + "out_proj")

    def _predict(self, pair):
        def embedding(kind, indices):
            return self.weights[f"ernie.embeddings.{kind}_embeddings.weight"][indices]

        x = (embedding("word", pair.ids) + embedding("position", np.arange(len(pair.ids)))
             + embedding("token_type", pair.type_ids) + embedding("task_type", self.config["task_id"]))
        x = self._norm(x, "ernie.embeddings.layer_norm")
        for layer in range(self.config["num_hidden_layers"]):
            prefix = f"ernie.encoder.layers.{layer}."
            x = self._norm(x + self._attention(x, prefix + "self_attn."), prefix + "norm1")
            hidden = self._linear(x, prefix + "linear1")
            # Exact GELU, then post-residual normalization as in ERNIE.
            x = self._norm(x + self._linear(hidden * ndtr(hidden), prefix + "linear2"), prefix + "norm2")
        return expit(self._linear(x, "linear_start")[:, 0]), expit(self._linear(x, "linear_end")[:, 0])

    def _spans(self, prompt, chunk):
        pair = self.tokenizer.encode(prompt, chunk)
        if len(pair.ids) > 256:
            raise ValueError("UIE token limit exceeded")
        starts, ends = self._predict(pair)
        # Match the closest unused start to each end; ignore the prompt and special tokens.
        first = None
        offsets = pair.offsets
        for index, segment in enumerate(pair.sequence_ids):
            if segment != 1:
                continue
            if starts[index] > 0.5:
                first = index
            if first is not None and ends[index] > 0.5:
                yield offsets[first][0], offsets[index][1], float(starts[first]) * float(ends[index])
                first = None

    def extract(self, text):
        # One [CLS], two prompt characters and two [SEP] leave 251 positions.
        # Slice the original string so line breaks and emoji never shift code-point offsets.
        result = {"时间": [], "金额": []}
        begin = 0
        for boundary in re.finditer(r'(?:[。！？?]|\.{6}|…{2})[”’]?|\n|\Z', text):
            while begin < boundary.end():
                chunk = text[begin:min(begin + 251, boundary.end())]
                if chunk.strip():
                    for prompt, items in result.items():
                        for start, end, probability in self._spans(prompt, chunk):
                            items.append({"start": begin + start, "end": begin + end,
                                          "text": chunk[start:end], "probability": probability})
                begin += len(chunk)
        return result
