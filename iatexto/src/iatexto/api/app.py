from __future__ import annotations
import logging
import os
import time
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from iatexto import __version__
from iatexto._logging import get_logger
from iatexto.api.arredondamento import RespostaArredondada
from iatexto.api.routes import router
from iatexto.steps.embed.umap_warmup import aquecer_umap_em_segundo_plano

# Factory FastAPI + entrada uvicorn.
#
# Dois callers exercitam este módulo:
#
# 1. **A entrada CLI** declarada em ``pyproject.toml``::
#
#        [project.scripts]
#        iatexto-api = "iatexto.api.app:main"
#
#    Rodar ``iatexto-api`` depois de ``pip install "iatexto[api]"`` sobe
#    o uvicorn com o app default, pronto pro workbench React.
#
# 2. **Testes** importam :func:`create_app` diretamente e injetam um
#    :class:`InMemoryJobStore` fresco via dependency overrides — sem
#    thread, sem rede, totalmente síncrono.
#
# Configuração segue a convenção do uvicorn (env vars + CLI flags):
#
#     IATEXTO_API_HOST     default 127.0.0.1
#     IATEXTO_API_PORT     default 8000
#     IATEXTO_API_RELOAD   default 0 (1 habilita hot reload)
#     IATEXTO_API_CORS     origins separadas por vírgula, default ``*``
#     IATEXTO_AQUECER_UMAP default 1 (0 desliga o aquecimento do UMAP)
#
# CORS é permissivo por default porque o workbench é servido de outra
# origin (servidor de dev do Vite). Para deploy de produção atrás de
# reverse proxy, restringir via ``IATEXTO_API_CORS``.


DEFAULT_TITLE = "IATexto API"
DEFAULT_DESCRIPTION = (
    "Camada HTTP que embrulha o pipeline IATexto. Dirige o workbench React "
    "(``iatexto-frontend``). Ver ``/docs`` para a spec OpenAPI."
)

# Requisições a partir desta duração entram no log com o tempo gasto.
LIMIAR_REQUISICAO_LENTA_MS = 300

log_tempo = get_logger("iatexto.api.tempo")


# Constrói uma instância FastAPI fresca.
#
# Args:
#     cors_origins: lista de origins permitidas. ``None`` (ou env
#         unset) vira ``["*"]``. Usar lista concreta em produção
#         atrás de reverse proxy.
#
# O ``Content-Disposition`` é exposto ao CORS porque o app carrega o front
# por ``file://``, outra origem: sem isso o front não lê o nome de arquivo
# que as rotas de download escolhem e cai no nome de reserva.
def create_app(*, cors_origins: list[str] | None = None) -> FastAPI:
    app = FastAPI(
        title=DEFAULT_TITLE,
        description=DEFAULT_DESCRIPTION,
        version=__version__,
        lifespan=_ciclo_de_vida,
        default_response_class=RespostaArredondada,
    )

    origins = cors_origins if cors_origins is not None else _origins_from_env()
    app.add_middleware(
        CORSMiddleware,
        allow_origins=origins,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
        expose_headers=["Content-Disposition"],
    )

    app.middleware("http")(_registrar_requisicao_lenta)
    app.include_router(router)

    # Liveness probe trivial usado por reverse proxies.
    @app.get("/health")
    def health() -> dict[str, str]:
        return {"status": "ok", "version": __version__}

    return app


# Ciclo de vida do servidor: ao subir, dispara o aquecimento do UMAP em
# segundo plano (ver ``umap_warmup``). Não espera por ele: o servidor
# atende desde já, e só quem rodar UMAP antes do fim espera o que falta.
@asynccontextmanager
async def _ciclo_de_vida(_app: FastAPI) -> AsyncIterator[None]:
    aquecer_umap_em_segundo_plano()
    yield


# Middleware: registra método, rota, status e duração das requisições
# lentas. O polling de status leva milissegundos e fica de fora pelo
# limiar; é o que sobra no log que mostra onde o backend espera.
async def _registrar_requisicao_lenta(request: Request, call_next):
    inicio = time.perf_counter()
    resposta = await call_next(request)
    duracao_ms = (time.perf_counter() - inicio) * 1000
    if duracao_ms >= LIMIAR_REQUISICAO_LENTA_MS:
        log_tempo.info(
            "%s %s -> %d em %.0f ms",
            request.method,
            request.url.path,
            resposta.status_code,
            duracao_ms,
        )
    return resposta


# Liga os logs do pacote no console do servidor. A biblioteca só anexa
# ``NullHandler`` (ver ``iatexto._logging``); quem sobe o processo é que
# decide. Sem isto, todo ``log.info``/``log.warning`` do pipeline era
# descartado e não chegava ao ``backend.log`` do Electron.
def _configurar_logs_do_servidor() -> None:
    logger = logging.getLogger("iatexto")
    if any(isinstance(h, logging.StreamHandler) for h in logger.handlers):
        return
    handler = logging.StreamHandler()
    handler.setFormatter(logging.Formatter("%(asctime)s %(levelname)s %(name)s: %(message)s"))
    logger.addHandler(handler)
    logger.setLevel(logging.INFO)


def _origins_from_env() -> list[str]:
    raw = os.environ.get("IATEXTO_API_CORS", "*").strip()
    if raw == "*" or not raw:
        return ["*"]
    return [origin.strip() for origin in raw.split(",") if origin.strip()]


# Entrada CLI — sobe uvicorn com o app default.
#
# Respeita estas env vars (espelhadas nas flags do uvicorn):
#
#     IATEXTO_API_HOST     endereço de bind (default 127.0.0.1)
#     IATEXTO_API_PORT     porta            (default 8000)
#     IATEXTO_API_RELOAD   0|1 hot reload   (default 0)
def main() -> None:
    import uvicorn

    _configurar_logs_do_servidor()
    host = os.environ.get("IATEXTO_API_HOST", "127.0.0.1")
    port = int(os.environ.get("IATEXTO_API_PORT", "8000"))
    reload_flag = os.environ.get("IATEXTO_API_RELOAD", "0").strip() in {"1", "true", "yes"}

    uvicorn.run(
        "iatexto.api.app:create_app",
        host=host,
        port=port,
        reload=reload_flag,
        factory=True,
    )


__all__ = ["create_app", "main"]
