FROM python:3.12-slim-bookworm
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends libgomp1 \
    && rm -rf /var/lib/apt/lists/*
COPY requirements.txt ./
RUN python -m pip install --no-cache-dir -r requirements.txt
COPY serve.py fetch-model.py ./
RUN python fetch-model.py /app/uie-mini && chmod -R a-w /app/uie-mini
USER 10001:10001
ENV HOME=/tmp PPNLP_HOME=/tmp/paddlenlp HF_HUB_OFFLINE=1 PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 OMP_NUM_THREADS=1 MKL_NUM_THREADS=1 OPENBLAS_NUM_THREADS=1
ENTRYPOINT ["python","/app/serve.py","--model-dir","/app/uie-mini"]
