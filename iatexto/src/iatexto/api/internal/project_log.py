from __future__ import annotations
import json
import logging
import threading
import traceback
import warnings
from collections.abc import Iterator
from contextlib import contextmanager
from contextvars import ContextVar
from datetime import UTC, datetime
from pathlib import Path
from typing import Any
from fastapi import HTTPException
from iatexto._logging import evento_de_log

# Registro de eventos por projeto (``<projeto>/logs/eventos.jsonl``).
#
# Cada ação do backend que trabalha em nome de um projeto entra em
# :func:`registrando_em`, que marca o projeto numa ``ContextVar``. A partir
# daí três fontes gravam no mesmo arquivo:
#
# - eventos estruturais, gravados como código + parâmetros para o front
#   traduzir: pela API via :func:`registrar_evento`, e pelo pipeline (que
#   não conhece a API) via ``log.info(msg, extra=evento_de_log(code, ...))``;
# - avisos e erros do logger ``iatexto`` (os ``log.warning(...)`` que o
#   pipeline já emite), via :class:`_HandlerDoProjeto`, com o texto
#   original;
# - ``UserWarning``/``RuntimeWarning`` de bibliotecas (pandas etc.), via
#   um invólucro de ``warnings.showwarning``. Depreciação fica de fora:
#   fala com o desenvolvedor, não com o usuário. O filtro padrão do Python
#   mostra cada aviso uma vez por local de origem; a memória disso é zerada
#   a cada ação de projeto, então o aviso volta a cada nova execução.
#
# Fora de :func:`registrando_em` nada é roteado: o que não pertence a
# projeto nenhum continua só no ``backend.log`` geral. Registros com
# ``extra={"fora_do_log_do_projeto": True}`` também ficam de fora, para o
# erro de etapa não aparecer duas vezes (evento + ``log.exception``).
#
# O arquivo guarda no máximo :data:`MAX_EVENTOS` linhas; o corte acontece
# na entrada de :func:`registrando_em`, uma vez por ação. A escrita é
# best-effort: falha de disco nunca derruba a etapa.
#
# Erro pendente: o último erro do projeto até a etapa dele voltar a
# concluir. Fica em memória (lido do arquivo na primeira consulta) para o
# ``JobInfo`` levar ao front o ponto vermelho sem ler o log a cada poll.


LOGS_DIRNAME = "logs"
EVENTOS_FILENAME = "eventos.jsonl"
MAX_EVENTOS = 5000

_pasta_atual: ContextVar[Path | None] = ContextVar("iatexto_log_projeto", default=None)
_etapa_atual: ContextVar[str | None] = ContextVar("iatexto_log_etapa", default=None)
_trava_escrita = threading.Lock()
_trava_instalacao = threading.Lock()
_erros_pendentes: dict[str, dict[str, Any] | None] = {}
_CATEGORIAS_DE_AVISO = (UserWarning, RuntimeWarning)
# Abaixo disso o arquivo não pode ter passado de MAX_EVENTOS linhas; poupa
# a leitura inteira a cada ação.
_BYTES_MINIMOS_POR_EVENTO = 80


# Caminho do arquivo de eventos de uma pasta de projeto.
def caminho_eventos(raiz: Path) -> Path:
    return raiz / LOGS_DIRNAME / EVENTOS_FILENAME


# Marca o projeto do trecho de código. Instala o handler no logger
# ``iatexto`` na primeira vez e apara o arquivo.
@contextmanager
def registrando_em(raiz: Path | None) -> Iterator[None]:
    _instalar_handler()
    if raiz is not None:
        _aparar(caminho_eventos(raiz))
        _reabrir_avisos()
    token = _pasta_atual.set(raiz)
    try:
        yield
    finally:
        _pasta_atual.reset(token)


# Ação da API sobre um projeto (refino, coerência, exportação...) dentro
# do registro dele. Uma falha inesperada vira evento vermelho; a
# ``HTTPException`` não, porque é resposta de validação (4xx), não falha.
@contextmanager
def acao_do_projeto(session: Any) -> Iterator[None]:
    folder = getattr(session, "folder", None)
    with registrando_em(folder.root if folder is not None else None):
        try:
            yield
        except HTTPException:
            raise
        except Exception as exc:
            registrar_evento(
                "action.failed", "error", message=str(exc), detalhe=formatar_traceback(exc)
            )
            raise


# Marca o projeto da sessão (ou nenhum, se ela não tem pasta).
@contextmanager
def no_projeto(session: Any) -> Iterator[None]:
    folder = getattr(session, "folder", None)
    with registrando_em(folder.root if folder is not None else None):
        yield


# Evento avulso no projeto da sessão, fora de qualquer ação marcada
# (edição de dicionário, arquivar, liberar espaço...).
def registrar_no_projeto(session: Any, code: str, nivel: str = "info", **params: Any) -> None:
    with no_projeto(session):
        registrar_evento(code, nivel, **params)


# Marca a etapa corrente, para os avisos do pipeline saírem etiquetados.
@contextmanager
def na_etapa(etapa: str | None) -> Iterator[None]:
    token = _etapa_atual.set(etapa)
    try:
        yield
    finally:
        _etapa_atual.reset(token)


# Último erro ainda pendente do projeto (``ts`` + ``etapa``), ou None.
def erro_pendente(raiz: Path) -> dict[str, Any] | None:
    chave = str(raiz)
    if chave not in _erros_pendentes:
        pendente = None
        for evento in ler_eventos(raiz, MAX_EVENTOS):
            pendente = _atualizar_pendente(pendente, evento)
        _erros_pendentes[chave] = pendente
    return _erros_pendentes[chave]


# Grava um evento estrutural no projeto marcado. Sem projeto, não faz nada.
def registrar_evento(
    code: str,
    nivel: str = "info",
    *,
    etapa: str | None = None,
    detalhe: str | None = None,
    **params: Any,
) -> None:
    raiz = _pasta_atual.get()
    if raiz is None:
        return
    evento: dict[str, Any] = {
        "ts": _agora(),
        "nivel": nivel,
        "etapa": etapa if etapa is not None else _etapa_atual.get(),
        "code": code,
        "params": params,
    }
    if detalhe:
        evento["detalhe"] = detalhe
    _anexar(raiz, evento)


# Traceback formatado de uma exceção, para o campo ``detalhe``.
def formatar_traceback(exc: BaseException) -> str:
    return "".join(traceback.format_exception(type(exc), exc, exc.__traceback__)).rstrip()


# Últimos ``limite`` eventos do projeto, em ordem cronológica. Linhas
# corrompidas (ex.: escrita interrompida) são ignoradas.
def ler_eventos(raiz: Path, limite: int = 1000) -> list[dict[str, Any]]:
    linhas = _ler_linhas(caminho_eventos(raiz))
    eventos = []
    for linha in linhas[-limite:]:
        try:
            eventos.append(json.loads(linha))
        except json.JSONDecodeError:
            continue
    return eventos


# Handler que desvia o logger ``iatexto`` para o projeto marcado na
# ``ContextVar``: avisos e erros como texto livre; ``log.info`` só quando
# traz ``extra=evento_de_log(...)``, e aí como evento estrutural.
class _HandlerDoProjeto(logging.Handler):
    # Grava o registro no projeto marcado, se houver.
    def emit(self, record: logging.LogRecord) -> None:
        raiz = _pasta_atual.get()
        if raiz is None or getattr(record, "fora_do_log_do_projeto", False):
            return
        try:
            evento = _evento_do_registro(record)
            if evento is not None:
                _anexar(raiz, evento)
        except Exception:
            self.handleError(record)


# Converte um ``LogRecord`` em evento, ou None se ele não entra no projeto.
def _evento_do_registro(record: logging.LogRecord) -> dict[str, Any] | None:
    estruturado = getattr(record, "evento", None)
    if estruturado is not None:
        return {"ts": _agora(), "etapa": _etapa_atual.get(), **estruturado}
    if record.levelno < logging.WARNING:
        return None
    evento: dict[str, Any] = {
        "ts": _agora(),
        "nivel": "error" if record.levelno >= logging.ERROR else "warning",
        "etapa": _etapa_atual.get(),
        "origem": record.name,
        "mensagem": record.getMessage(),
    }
    if record.exc_info:
        evento["detalhe"] = "".join(traceback.format_exception(*record.exc_info)).rstrip()
    return evento


# Anexa o handler ao logger ``iatexto`` e o invólucro de avisos, uma única
# vez por processo. Baixa o logger para INFO se preciso, senão os eventos
# estruturais do pipeline nem chegariam ao handler.
def _instalar_handler() -> None:
    logger = logging.getLogger("iatexto")
    with _trava_instalacao:
        if any(isinstance(h, _HandlerDoProjeto) for h in logger.handlers):
            return
        logger.addHandler(_HandlerDoProjeto(level=logging.INFO))
        if logger.getEffectiveLevel() > logging.INFO:
            logger.setLevel(logging.INFO)
        warnings.showwarning = _com_registro_de_aviso(warnings.showwarning)


# Envolve ``showwarning``: o aviso segue para onde ia e, se for de uma
# categoria relevante emitida dentro de um projeto, também entra nele.
def _com_registro_de_aviso(original):
    def _mostrar(message, category, filename, lineno, file=None, line=None):
        original(message, category, filename, lineno, file, line)
        raiz = _pasta_atual.get()
        if raiz is None or not issubclass(category, _CATEGORIAS_DE_AVISO):
            return
        _anexar(
            raiz,
            {
                "ts": _agora(),
                "nivel": "warning",
                "etapa": _etapa_atual.get(),
                "origem": f"{category.__name__} · {Path(filename).name}:{lineno}",
                "mensagem": str(message),
            },
        )

    return _mostrar


# Zera a memória de "aviso já mostrado" (o ``__warningregistry__`` de cada
# módulo), sem mexer nos filtros: o registro é descartado quando a versão
# dos filtros muda. Sem isso, o mesmo aviso numa segunda execução, sem
# reiniciar o app, não chegaria ao projeto. Função privada do ``warnings``;
# se sumir numa versão futura do Python, volta o comportamento antigo.
def _reabrir_avisos() -> None:
    zerar = getattr(warnings, "_filters_mutated", None)
    if zerar is not None:
        zerar()


# Transição do erro pendente: um erro passa a ser o pendente; a conclusão
# da etapa dele o resolve.
def _atualizar_pendente(pendente, evento: dict[str, Any]):
    if evento.get("nivel") == "error":
        return {"ts": evento.get("ts"), "etapa": evento.get("etapa")}
    if (
        pendente is not None
        and evento.get("code") == "stage.done"
        and pendente.get("etapa") is not None
        and evento.get("etapa") == pendente["etapa"]
    ):
        return None
    return pendente


# Acrescenta o evento ao arquivo do projeto, criando a pasta se preciso,
# e mantém o erro pendente em memória em dia.
def _anexar(raiz: Path, evento: dict[str, Any]) -> None:
    caminho = caminho_eventos(raiz)
    linha = json.dumps(evento, ensure_ascii=False, default=str)
    try:
        with _trava_escrita:
            caminho.parent.mkdir(parents=True, exist_ok=True)
            with caminho.open("a", encoding="utf-8") as f:
                f.write(linha + "\n")
            chave = str(raiz)
            if chave in _erros_pendentes:
                _erros_pendentes[chave] = _atualizar_pendente(_erros_pendentes[chave], evento)
    except OSError:
        pass


# Reescreve o arquivo com as últimas :data:`MAX_EVENTOS` linhas, se passou.
def _aparar(caminho: Path) -> None:
    try:
        if caminho.stat().st_size < MAX_EVENTOS * _BYTES_MINIMOS_POR_EVENTO:
            return
    except OSError:
        return
    linhas = _ler_linhas(caminho)
    if len(linhas) <= MAX_EVENTOS:
        return
    try:
        with _trava_escrita:
            caminho.write_text("\n".join(linhas[-MAX_EVENTOS:]) + "\n", encoding="utf-8")
    except OSError:
        pass


# Linhas não vazias do arquivo; lista vazia se ele não existe.
def _ler_linhas(caminho: Path) -> list[str]:
    try:
        texto = caminho.read_text(encoding="utf-8")
    except (FileNotFoundError, OSError):
        return []
    return [linha for linha in texto.splitlines() if linha.strip()]


# Hora atual em UTC, ISO 8601 · o front converte para o fuso local.
def _agora() -> str:
    return datetime.now(UTC).isoformat(timespec="milliseconds")


__all__ = [
    "LOGS_DIRNAME",
    "MAX_EVENTOS",
    "acao_do_projeto",
    "caminho_eventos",
    "erro_pendente",
    "evento_de_log",
    "formatar_traceback",
    "ler_eventos",
    "na_etapa",
    "no_projeto",
    "registrando_em",
    "registrar_evento",
    "registrar_no_projeto",
]
