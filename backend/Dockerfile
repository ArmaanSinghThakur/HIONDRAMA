FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1 \
    HOME=/home/appuser \
    PORT=8086

RUN useradd -m -u 1000 appuser 2>/dev/null \
    || (mkdir -p /home/appuser && echo "appuser:x:1000:1000::/home/appuser:/sbin/nologin" >> /etc/passwd && chown 1000:1000 /home/appuser)

WORKDIR /app

COPY requirements.txt /app/requirements.txt
RUN pip install --prefer-binary -r /app/requirements.txt

COPY --chown=1000:1000 ./app /app/app

USER 1000

EXPOSE 8086

CMD ["sh", "-c", "uvicorn app.main:app --host 0.0.0.0 --port ${PORT:-8086}"]