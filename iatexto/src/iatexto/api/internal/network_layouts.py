from __future__ import annotations
import json
import re
from pathlib import Path
from typing import Any
from iatexto._logging import get_logger
from iatexto.api.internal.workspace import _atomic_write_json, pasta_do_usuario

# Vista das redes da Etapa 08 (Resultados) — disposição dos nós, nomes de comunidade e
# física —, gravada na pasta do projeto.
#
# Tudo isso morava no ``localStorage`` do front, o que prendia a vista à
# máquina: o pacote leve, a duplicação e o import chegavam sem ela. A
# física do vis.js parte de posições aleatórias, e sem a disposição salva
# cada abertura sorteia um desenho novo; os nomes de comunidade são texto
# que o usuário escreveu. Aqui eles passam a ser parte do projeto.
#
# Formato — um arquivo por rede em ``usuario/layouts/<escopo>.json``:
#
#     {"layouts": [{"impressao": "...", "posicoes": {"0": {"x": 1, "y": 2}},
#                   "congelado": false}, ...],
#      "rotulos": {"3": "violência doméstica"},
#      "fisica": {"solver": "forceAtlas2Based", "params": {...}},
#      "config": {...}}
#
# As redes de palavras gravam também a câmera de cada layout
# (``"camera": {"x": 0, "y": 0, "scale": 1.2}``), para voltar com o mesmo
# zoom quando são montadas de novo.
#
# ``config`` é a config de figura que não é de rede mas é vista do mesmo
# jeito: o escopo ``nuvem`` guarda a das nuvens dos resultados por tópico
# (``config_de_nuvem`` em ``results.py`` a lê e valida).
#
# Um arquivo por escopo, e não um arquivo único, porque há uma rede por
# tópico: reescrever tudo a cada arraste custaria proporcional ao número
# de tópicos. A física tem escopos próprios (``fisica.topicos``...),
# porque é compartilhada por um grupo de redes.
#
# ``layouts`` guarda os últimos desenhos da rede, do mais recente ao mais
# antigo, identificados pela impressão digital do conjunto de nós
# (``impressaoDaRede`` no front): voltar a um corte anterior traz o
# desenho daquele corte de volta.
#
# Arquivo ilegível vira vista vazia: perder a disposição ou a física custa
# um desenho novo. Os nomes de comunidade são a exceção, por serem texto
# do usuário, e é por isso que o front nunca grava por cima de um arquivo
# que não conseguiu ler.

log = get_logger(__name__)

LAYOUTS_DIRNAME = "layouts"

# Quantos layouts cada rede guarda. O front já corta nesse número; o
# corte aqui é a defesa contra um cliente que não corte.
MAX_LAYOUTS_POR_REDE = 5

# Tetos dos nomes de comunidade: uma rede tem dezenas de comunidades, e
# um nome é uma etiqueta, não um parágrafo.
MAX_ROTULOS = 1000
MAX_TAMANHO_ROTULO = 200

# Teto da física e da config serializadas. Um solver tem meia dúzia de
# números.
MAX_BYTES_FISICA = 10_000

# Escopo da config das nuvens dos resultados por tópico.
ESCOPO_NUVEM = "nuvem"

# O escopo vira nome de arquivo, então só entra o alfabeto dos escopos que
# o front gera (``topicos``, ``corpus.npmi``, ``topico.3.semantica``,
# ``fisica.corpus``): nada de barra, nada de ``..``. O ponto final solto
# cobre a rede ainda sem tipo (``corpus.``).
_ESCOPO_VALIDO = re.compile(r"^[a-z0-9][a-z0-9_-]*(\.[a-z0-9_-]+)*\.?$")
_ESCOPO_MAX = 80


# Diz se o escopo pode virar nome de arquivo com segurança.
def escopo_valido(escopo: str) -> bool:
    return len(escopo) <= _ESCOPO_MAX and bool(_ESCOPO_VALIDO.match(escopo))


# Caminho do arquivo de uma rede dentro da pasta do projeto.
def _caminho(raiz: Path, escopo: str) -> Path:
    return pasta_de_layouts(raiz) / f"{escopo}.json"


# Pasta das vistas de rede dentro da pasta de um projeto.
def pasta_de_layouts(raiz: Path) -> Path:
    return pasta_do_usuario(raiz) / LAYOUTS_DIRNAME


# A câmera (zoom e enquadramento) gravada com o layout das redes de
# palavras, ou ``None`` se não tiver a forma ``{x, y, scale}``.
def _normalizar_camera(camera: Any) -> dict[str, float] | None:
    if not isinstance(camera, dict):
        return None
    valores = [camera.get(campo) for campo in ("x", "y", "scale")]
    if not all(isinstance(v, int | float) and not isinstance(v, bool) for v in valores):
        return None
    return dict(zip(("x", "y", "scale"), (float(v) for v in valores), strict=True))


# Um layout com a forma esperada; a câmera só vai quando veio válida.
def _normalizar_layout(item: dict[str, Any]) -> dict[str, Any]:
    layout = {
        "impressao": item["impressao"],
        "posicoes": item["posicoes"],
        "congelado": bool(item.get("congelado", False)),
    }
    camera = _normalizar_camera(item.get("camera"))
    if camera is not None:
        layout["camera"] = camera
    return layout


# Mantém só layouts com a forma esperada, no teto de quantidade.
def _normalizar_layouts(layouts: Any) -> list[dict[str, Any]]:
    if not isinstance(layouts, list):
        return []
    validos = [
        _normalizar_layout(item)
        for item in layouts
        if isinstance(item, dict)
        and isinstance(item.get("impressao"), str)
        and isinstance(item.get("posicoes"), dict)
    ]
    return validos[:MAX_LAYOUTS_POR_REDE]


# Mantém só nomes de texto não vazios, dentro dos tetos.
def _normalizar_rotulos(rotulos: Any) -> dict[str, str]:
    if not isinstance(rotulos, dict):
        return {}
    validos = {
        str(chave)[:20]: valor.strip()[:MAX_TAMANHO_ROTULO]
        for chave, valor in rotulos.items()
        if isinstance(valor, str) and valor.strip()
    }
    return dict(list(validos.items())[:MAX_ROTULOS])


# A física e a config são objetos opacos para o backend; só o tamanho é
# conferido.
def _normalizar_objeto(objeto: Any) -> dict[str, Any] | None:
    if not isinstance(objeto, dict) or not objeto:
        return None
    if len(json.dumps(objeto, ensure_ascii=False)) > MAX_BYTES_FISICA:
        return None
    return objeto


# Vista normalizada, com as quatro seções sempre presentes.
def _normalizar(vista: Any) -> dict[str, Any]:
    vista = vista if isinstance(vista, dict) else {}
    return {
        "layouts": _normalizar_layouts(vista.get("layouts")),
        "rotulos": _normalizar_rotulos(vista.get("rotulos")),
        "fisica": _normalizar_objeto(vista.get("fisica")),
        "config": _normalizar_objeto(vista.get("config")),
    }


def _vazia(vista: dict[str, Any]) -> bool:
    return (
        not vista["layouts"]
        and not vista["rotulos"]
        and vista["fisica"] is None
        and vista["config"] is None
    )


# Vista salva de uma rede; seções ausentes vêm vazias.
def ler_vista(raiz: Path, escopo: str) -> dict[str, Any]:
    caminho = _caminho(raiz, escopo)
    if not caminho.is_file():
        return _normalizar(None)
    try:
        with caminho.open(encoding="utf-8") as f:
            return _normalizar(json.load(f))
    except (OSError, ValueError) as exc:
        log.warning("Vista %s ilegível em %s (%s); ignorada.", escopo, raiz, exc)
        return _normalizar(None)


# Substitui a vista de uma rede. Vista vazia apaga o arquivo.
def gravar_vista(raiz: Path, escopo: str, vista: Any) -> None:
    caminho = _caminho(raiz, escopo)
    normalizada = _normalizar(vista)
    if _vazia(normalizada):
        caminho.unlink(missing_ok=True)
        return
    _atomic_write_json(caminho, normalizada, indent=None)


# Prefixo de tudo o que uma rede criada pelo "+" grava: ``corpus.r<id>``,
# ``topico.r<id>`` ou ``topicos.r<id>``.
_PREFIXO_DE_REDE = re.compile(r"^(corpus|topico|topicos)\.r[0-9]+$")


def prefixo_de_rede_valido(prefixo: str) -> bool:
    return bool(_PREFIXO_DE_REDE.match(prefixo))


# Apaga as vistas da rede excluída: a da rede (no tópico, uma por tópico,
# ``topico.r<id>.<n>``) e a física (``fisica.<prefixo>``).
def apagar_vistas_da_rede(raiz: Path, prefixo: str) -> None:
    pasta = pasta_de_layouts(raiz)
    alvos = [
        pasta / f"{prefixo}.json",
        pasta / f"fisica.{prefixo}.json",
        *pasta.glob(f"{prefixo}.*.json"),
    ]
    for caminho in alvos:
        caminho.unlink(missing_ok=True)


# Arquivos de vista do projeto, para o pacote leve.
def arquivos_de_layout(raiz: Path) -> list[Path]:
    pasta = pasta_de_layouts(raiz)
    if not pasta.is_dir():
        return []
    return sorted(p for p in pasta.glob("*.json") if p.is_file() and escopo_valido(p.stem))


__all__ = [
    "ESCOPO_NUVEM",
    "LAYOUTS_DIRNAME",
    "MAX_LAYOUTS_POR_REDE",
    "apagar_vistas_da_rede",
    "arquivos_de_layout",
    "escopo_valido",
    "gravar_vista",
    "ler_vista",
    "prefixo_de_rede_valido",
]
