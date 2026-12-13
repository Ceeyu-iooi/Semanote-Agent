"""Optional local CPU service. It proposes only TIME and MONEY spans, not labels ready to save."""
import hashlib
import json
import math
import os
import sys
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Lock

MINI_DIGESTS = {
    "model_state.pdparams": "ebbd5326c8d3160ff7b7ba977547be0f55269664b51af3abf9e1474318c270e9",
    "config.json": "08230643c5a3fcf8278482b24de5dbb35631ad8c855d5021ee3ddc5d7734f7bf",
    "vocab.txt": "8b99e7ded859fe015d33329c4a6d75cfba7784cfe8d82db7551fbf481f262fbb",
    "special_tokens_map.json": "303df45a03609e4ead04bc3dc1536d0ab19b5358db685b6f3da123d05ec200e3",
    "tokenizer_config.json": "514e28fd3eac186a14b3a79589565670073c72ab6a513632c494dfe394980cac",
}
MAX_BODY, MAX_TEXT = 8192, 480


def local_model(model_dir):
    for name, actual in MINI_DIGESTS.items():
        with (model_dir / name).open("rb") as source:
            if hashlib.file_digest(source, "sha256").hexdigest() != actual:
                raise ValueError("Unverified UIE Mini file: " + name)
    # The pinned Taskflow version's static exporter is incompatible with this
    # Paddle runtime. Only replace execution; retain stock tokenization/decoding.
    os.environ["HF_HUB_OFFLINE"] = "1"
    os.environ.setdefault("OMP_NUM_THREADS", "1")
    os.environ.setdefault("MKL_NUM_THREADS", "2")
    os.environ.setdefault("OPENBLAS_NUM_THREADS", "1")
    import paddle
    from paddlenlp import Taskflow
    from paddlenlp.taskflow.information_extraction import UIETask

    class EagerCPU:
        def __init__(self, model):
            self.model = model

        def run(self, output_names, inputs):
            with paddle.no_grad():
                result = self.model(**{key:paddle.to_tensor(value) for key,value in inputs.items()})
            return tuple(value.numpy() for value in result)

    def configure(task):
        if task._init_class != "UIE" or paddle.get_device() != "cpu" or not task._custom_model:
            raise ValueError("Only verified local UIE on CPU is supported")
        task._construct_model(task.model)
        task._predictor_type = "local-eager-cpu"
        task.predictor = EagerCPU(task._model)

    UIETask._get_inference_model = configure
    return Taskflow("information_extraction",model="uie-mini",task_path=str(model_dir),device_id=-1,
                    schema=["时间","金额"],batch_size=1,max_seq_len=256,
                    dynamic_max_length=[32,64,128,256],position_prob=0.5,split_sentence=True)


def candidates(model,text):
    result, = model([text])
    rows=[]
    for prompt,label in (("时间","TIME"),("金额","MONEY")):
        for item in result.get(prompt, []):
            start,end=item.get("start"),item.get("end")
            score=item.get("probability")
            if type(start) is not int or type(end) is not int or not 0<=start<end<=len(text) or end-start>48:
                continue
            surface=text[start:end]
            if surface!=item.get("text") or not isinstance(score,(float,int)) or not math.isfinite(score):
                continue
            rows.append({"start":start,"end":end,"label":label,"surface":surface,"score":float(score)})
    return {"schema":1,"rows":sorted(rows,key=lambda r:(r["start"],-r["end"],r["label"]))[:64]}


def request_text(data):
    value=json.loads(data.decode("utf-8","strict"))
    if not isinstance(value,dict) or set(value)!={"text"}:
        raise ValueError("request must contain just the source text")
    text=value["text"]
    if not isinstance(text,str) or not text.strip() or len(text)>MAX_TEXT:
        raise ValueError("invalid source length")
    text.encode("utf-8","strict")
    return text


def main():
    import argparse
    parser=argparse.ArgumentParser()
    parser.add_argument("--model-dir",type=Path,required=True,help="verified local UIE Mini weights")
    parser.add_argument("--stdin",action="store_true",help="one JSON request, one response; for offline verification")
    args=parser.parse_args()
    if args.stdin:
        data=sys.stdin.buffer.read(MAX_BODY+1)
        if not 0<len(data)<=MAX_BODY: raise ValueError("invalid body")
        text=request_text(data)
        print(json.dumps(candidates(local_model(args.model_dir.resolve(strict=True)),text),ensure_ascii=False))
        return

    model=local_model(args.model_dir.resolve(strict=True))
    candidates(model,"9月3日的安排。")
    gate=Lock()

    class Handler(BaseHTTPRequestHandler):
        def setup(self):
            self.request.settimeout(3)
            return super().setup()

        def log_message(self,*_args):
            pass

        def reply(self,status,result):
            body=json.dumps(result,ensure_ascii=False).encode("utf-8")
            self.send_response(status)
            self.send_header("Content-Type","application/json")
            self.send_header("Content-Length",str(len(body)))
            self.send_header("Cache-Control","no-store")
            self.end_headers()
            self.wfile.write(body)

        def do_POST(self):
            if self.path!="/v1/hints":
                return self.reply(404,{"error":"notFound"})
            if self.headers.get("Host")!="127.0.0.1:8089" or self.headers.get("Origin") is not None or self.headers.get_content_type()!="application/json":
                return self.reply(400,{"error":"invalidRequest"})
            try:
                size=int(self.headers.get("Content-Length","0"))
                if not 0<size<=MAX_BODY: raise ValueError("invalid body")
                text=request_text(self.rfile.read(size))
            except (ValueError,TimeoutError):
                return self.reply(400,{"error":"invalidRequest"})
            if not gate.acquire(blocking=False):
                return self.reply(503,{"error":"busy"})
            try:
                result=candidates(model,text)
            except Exception:
                return self.reply(503,{"error":"unavailable"})
            finally:
                gate.release()
            return self.reply(200,result)

    with ThreadingHTTPServer(("127.0.0.1",8089),Handler) as server:
        print("UIE Mini loopback worker ready",flush=True)
        server.serve_forever()


if __name__=="__main__":
    main()
