import importlib
import pkgutil
import ssl
from contextlib import asynccontextmanager

import httpx
from fastapi import APIRouter, FastAPI
from fastapi.middleware.cors import CORSMiddleware

import app.api.v1 as api_v1_pkg
from app.core.config import get_settings

settings = get_settings()


def _create_ssl_context() -> ssl.SSLContext:
    ctx = ssl.create_default_context()
    ctx.options |= getattr(ssl, "OP_LEGACY_SERVER_CONNECT", 0x4)
    ctx.set_ciphers("DEFAULT:@SECLEVEL=1")
    return ctx


@asynccontextmanager
async def lifespan(app: FastAPI):
    timeout = httpx.Timeout(30.0, connect=10.0)
    limits = httpx.Limits(max_connections=100, max_keepalive_connections=20)
    async with httpx.AsyncClient(
        timeout=timeout,
        limits=limits,
        follow_redirects=True,
        verify=_create_ssl_context(),
    ) as client:
        app.state.http_client = client
        yield


app = FastAPI(title=settings.APP_NAME, version="1.0.0", lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/")
async def root():
    return {"status": "ok", "service": settings.APP_NAME}


@app.get("/api/v1/health")
async def health_check():
    return {"status": "ok", "service": settings.APP_NAME, "env": settings.APP_ENV}


for _, module_name, _ in pkgutil.iter_modules(api_v1_pkg.__path__):
    if module_name.startswith("_"):
        continue
    module = importlib.import_module(f"app.api.v1.{module_name}")
    router = getattr(module, "router", None)
    if isinstance(router, APIRouter):
        app.include_router(router)