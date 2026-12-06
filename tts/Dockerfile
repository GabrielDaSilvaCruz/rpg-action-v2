# Voz dos NPCs: vozes neurais do Edge (edge-tts). Se a Microsoft mudar o
# protocolo, reconstruir a imagem pega a versão nova da biblioteca:
#   docker compose build --no-cache tts && docker compose up -d tts
FROM python:3.12-slim
RUN pip install --no-cache-dir --upgrade edge-tts aiohttp
WORKDIR /app
COPY server.py .
EXPOSE 5050
CMD ["python", "-u", "server.py"]
