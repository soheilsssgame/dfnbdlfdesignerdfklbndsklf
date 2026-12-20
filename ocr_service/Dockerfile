FROM python:3.11-slim
ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PADDLE_PDX_MODEL_SOURCE=bos \
    HOME=/models
WORKDIR /service
RUN apt-get update && apt-get install -y --no-install-recommends libgomp1 libglib2.0-0 libgl1 && rm -rf /var/lib/apt/lists/* && mkdir -p /models && chown -R 10001:10001 /models
COPY requirements.txt ./requirements.txt
RUN python -m pip install --no-cache-dir --upgrade pip && python -m pip install --no-cache-dir -r requirements.txt
COPY main.py ./main.py
USER 10001:10001
EXPOSE 8790
CMD ["uvicorn", "main:app", "--host", "0.0.0.0", "--port", "8790", "--workers", "1"]
