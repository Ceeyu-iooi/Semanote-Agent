FROM python:3.12-slim-bookworm
WORKDIR /app
COPY requirements.txt ./
RUN python -m pip install --only-binary=:all: --no-cache-dir -r requirements.txt
COPY serve.py mini_cpu.py fetch-model.py ./
RUN python fetch-model.py /app/uie-mini && chmod -R a-w /app/uie-mini
USER 10001:10001
ENV HOME=/tmp HF_HUB_OFFLINE=1 PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 OMP_NUM_THREADS=1 OPENBLAS_NUM_THREADS=1
COPY test_mini_cpu.py ./
RUN --network=none python test_mini_cpu.py
ENTRYPOINT ["python","/app/serve.py","--model-dir","/app/uie-mini"]
