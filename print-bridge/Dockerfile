FROM python:3.12-alpine

WORKDIR /app

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PRINT_BRIDGE_HOST=0.0.0.0 \
    PRINT_BRIDGE_PORT=9123 \
    SIMULATE_PRINTER=true \
    SPOOL_DIR=/app/spool

COPY . /app/print-bridge

RUN mkdir -p /app/spool

EXPOSE 9123

HEALTHCHECK --interval=10s --timeout=3s --retries=5 \
    CMD python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:9123/status', timeout=2)" || exit 1

CMD ["python", "/app/print-bridge/bridge_server.py"]
