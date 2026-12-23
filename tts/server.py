"""Servidor HTTP minimo de voz: GET /tts?text=...&voice=...&rate=+0%&pitch=+0Hz -> audio/mpeg."""

import asyncio
import hashlib
import os
import re
from collections import OrderedDict

import edge_tts
from aiohttp import web

VOICE_RE = re.compile(r"^[a-z]{2}-[A-Z]{2}-[A-Za-z]+Neural$")
RATE_RE = re.compile(r"^[+-]\d{1,2}%$")
PITCH_RE = re.compile(r"^[+-]\d{1,2}Hz$")

DEFAULT_VOICE = os.getenv("TTS_DEFAULT_VOICE", "pt-BR-AntonioNeural")
CACHE: "OrderedDict[str, bytes]" = OrderedDict()
CACHE_MAX = int(os.getenv("TTS_CACHE_MAX", "300"))
LIMIT = asyncio.Semaphore(int(os.getenv("TTS_MAX_CONCURRENCY", "4")))


async def synth(text: str, voice: str, rate: str, pitch: str) -> bytes:
    communicate = edge_tts.Communicate(text, voice, rate=rate, pitch=pitch)
    audio = bytearray()
    async for chunk in communicate.stream():
        if chunk["type"] == "audio":
            audio.extend(chunk["data"])
    return bytes(audio)


async def tts(request: web.Request) -> web.Response:
    text = (request.query.get("text") or "").strip()[:400]
    voice = request.query.get("voice") or DEFAULT_VOICE
    rate = request.query.get("rate") or "+0%"
    pitch = request.query.get("pitch") or "+0Hz"
    if not text:
        return web.json_response({"error": "text vazio"}, status=400)
    if not VOICE_RE.match(voice) or not RATE_RE.match(rate) or not PITCH_RE.match(pitch):
        return web.json_response({"error": "parametros invalidos"}, status=400)

    key = hashlib.sha1(f"{voice}|{rate}|{pitch}|{text}".encode()).hexdigest()
    audio = CACHE.get(key)
    if audio is None:
        audio = None
        # O serviço da Microsoft as vezes fecha a conexão sem audio: tenta de novo.
        for attempt in range(2):
            try:
                async with LIMIT:
                    audio = await asyncio.wait_for(synth(text, voice, rate, pitch), timeout=20)
                if audio:
                    break
            except Exception as exc:  # noqa: BLE001
                print(f"[tts] falhou ({voice}, tentativa {attempt + 1}): {exc!r}")
                await asyncio.sleep(0.4)
        if audio is None:
            return web.json_response({"error": "falha na sintese"}, status=502)
        if not audio:
            return web.json_response({"error": "sem audio"}, status=502)
        CACHE[key] = audio
        if len(CACHE) > CACHE_MAX:
            CACHE.popitem(last=False)
    else:
        CACHE.move_to_end(key)
    return web.Response(body=audio, content_type="audio/mpeg", headers={"Cache-Control": "public, max-age=86400"})


async def health(_: web.Request) -> web.Response:
    return web.json_response({"ok": True})


app = web.Application()
app.router.add_get("/tts", tts)
app.router.add_get("/health", health)

if __name__ == "__main__":
    host = os.getenv("TTS_HOST", "0.0.0.0")
    port = int(os.getenv("TTS_PORT", "5050"))
    web.run_app(app, host=host, port=port)
