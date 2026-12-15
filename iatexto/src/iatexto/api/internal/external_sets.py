from __future__ import annotations
import json
import re
import secrets
from collections.abc import Sequence
from datetime import UTC, datetime
from pathlib import Path
from typing import TYPE_CHECKING, Any
from iatexto._logging import get_logger
from iatexto.api.internal.custom_words import processadores_da_execucao
from iatexto.api.internal.workspace import _atomic_write_json, pasta_do_usuario
from iatexto.i18n import coded
from iatexto.steps.model.utils.external_topics import (
    ConjuntoLido,
    ProjecaoDoConjunto,
    TopicoExterno,
    projetar,
)

if TYPE_CHECKING:
    from iatexto.api.internal.store import JobSession

# Registro dos conjuntos de tópicos externos de um projeto — um arquivo
# por conjunto em ``topicos_externos/<id>.json``, na raiz da pasta do
# projeto:
#
#     {"id": "a1b2c3", "nome": "IRaMuTeQ", "formato": "iramuteq",
#      "arquivo": "chisqtable.csv", "importado_em": "2026-10-16T…",
#      "aproveitamento": 78.4,
#      "topicos": [{"n": 1, "rotulo": "classe 1",
#                   "termos": [["medo", 52.3], ["pegar", 40.1]]}]}
#
# Só os termos ORIGINAIS: a projeção no espaço do token é refeita a cada
# uso (``projetar_no_projeto``), para não ficar defasada em silêncio
# quando o pré-processamento muda. Os termos que uma medição usou ficam
# gravados na rodada, não aqui.
#
# Em ``usuario/``, e não em ``cache/`` nem em ``retratos/``, porque o
# conjunto não depende do modelo: sobrevive a re-executar a modelagem e a liberar espaço. Quem
# some com a re-execução são as rodadas que o mediram. Reimportar com o
# mesmo nome cria outro conjunto, com outro id, para nunca reescrever o
# que uma rodada já mediu.

log = get_logger(__name__)

DIRNAME = "topicos_externos"
PREFIXO = "ext:"
NOME_MAX = 80
NOME_IRAMUTEQ = "IRaMuTeQ"

_ID_VALIDO = re.compile(r"^[a-z0-9]{6,}$")


# Id do conjunto de uma fonte ``ext:<id>``; ``None`` para fonte interna.
def id_da_fonte(fonte: str) -> str | None:
    return fonte[len(PREFIXO) :] if fonte.startswith(PREFIXO) else None


# Fonte da coerência de um conjunto.
def fonte_do_id(ext_id: str) -> str:
    return f"{PREFIXO}{ext_id}"


# Caminho do arquivo de um conjunto. Id fora do alfabeto não vira nome de
# arquivo: é recusado como inexistente.
def _caminho(raiz: Path, ext_id: str) -> Path:
    if not _ID_VALIDO.match(ext_id):
        raise coded(KeyError, "externalSetNotFound", id=ext_id)
    return pasta_do_usuario(raiz) / DIRNAME / f"{ext_id}.json"


# Id curto e novo no projeto.
def novo_id(raiz: Path) -> str:
    while True:
        ext_id = secrets.token_hex(3)
        if not _caminho(raiz, ext_id).exists():
            return ext_id


# Nome que o modal propõe: o do software para o IRaMuTeQ, senão o nome do
# arquivo sem a extensão.
def nome_sugerido(formato: str, arquivo: str) -> str:
    if formato == "iramuteq":
        return NOME_IRAMUTEQ
    return (Path(arquivo).stem or arquivo)[:NOME_MAX]


# Aproveitamento digitado: porcentagem de 0 a 100, ou nada.
def _aproveitamento_valido(valor: float | None) -> float | None:
    if valor is None:
        return None
    if not 0 <= valor <= 100:
        raise coded(ValueError, "externalClassifiedInvalid", min=0, max=100)
    return round(float(valor), 2)


# Grava um conjunto lido e devolve o registro.
def gravar(
    raiz: Path,
    conjunto: ConjuntoLido,
    *,
    nome: str | None,
    arquivo: str,
    aproveitamento: float | None = None,
) -> dict[str, Any]:
    dados = {
        "id": novo_id(raiz),
        "nome": ((nome or "").strip() or nome_sugerido(conjunto.formato, arquivo))[:NOME_MAX],
        "formato": conjunto.formato,
        "arquivo": Path(arquivo).name,
        "importado_em": datetime.now(UTC).isoformat(),
        "aproveitamento": _aproveitamento_valido(aproveitamento),
        "topicos": [
            {"n": t.n, "rotulo": t.rotulo, "termos": [list(par) for par in t.termos]}
            for t in conjunto.topicos
        ],
    }
    _atomic_write_json(_caminho(raiz, dados["id"]), dados, indent=None)
    return dados


# Registro de um conjunto. ``KeyError`` com código quando não existe ou
# não se deixa ler.
def ler(raiz: Path, ext_id: str) -> dict[str, Any]:
    caminho = _caminho(raiz, ext_id)
    try:
        with caminho.open(encoding="utf-8") as f:
            return json.load(f)
    except (OSError, ValueError) as exc:
        raise coded(KeyError, "externalSetNotFound", id=ext_id) from exc


# O nome é o de um arquivo de conjunto (``<id>.json``)? É o que o import
# do pacote leve aceita.
def arquivo_valido(nome: str) -> bool:
    return nome.endswith(".json") and bool(_ID_VALIDO.match(nome[: -len(".json")]))


# Arquivos de conjunto do projeto, para o pacote leve e a listagem.
def arquivos(raiz: Path) -> list[Path]:
    pasta = pasta_do_usuario(raiz) / DIRNAME
    if not pasta.is_dir():
        return []
    return sorted(p for p in pasta.glob("*.json") if p.is_file() and arquivo_valido(p.name))


# Todos os conjuntos do projeto, na ordem de importação. Arquivo ilegível
# fica de fora da lista, com aviso no log.
def listar(raiz: Path) -> list[dict[str, Any]]:
    conjuntos = []
    for caminho in arquivos(raiz):
        try:
            conjuntos.append(ler(raiz, caminho.stem))
        except KeyError:
            log.warning("Conjunto externo ilegível ignorado: %s", caminho)
    return sorted(conjuntos, key=lambda d: str(d.get("importado_em") or ""))


# Apaga um conjunto e devolve o registro que ele tinha.
def apagar(raiz: Path, ext_id: str) -> dict[str, Any]:
    dados = ler(raiz, ext_id)
    _caminho(raiz, ext_id).unlink(missing_ok=True)
    return dados


# Tópicos do registro no formato do núcleo.
def topicos(dados: dict[str, Any]) -> list[TopicoExterno]:
    return [
        TopicoExterno(
            n=int(t["n"]),
            rotulo=t.get("rotulo"),
            termos=[(str(termo), peso) for termo, peso in t.get("termos") or []],
        )
        for t in dados.get("topicos") or []
    ]


# Resumo de um registro para a tela, com a cobertura da projeção de agora
# quando houver.
def resumo(dados: dict[str, Any], cobertura: float | None = None) -> dict[str, Any]:
    return {
        "id": dados["id"],
        "fonte": fonte_do_id(dados["id"]),
        "nome": dados["nome"],
        "formato": dados["formato"],
        "arquivo": dados.get("arquivo") or "",
        "importado_em": dados.get("importado_em") or "",
        "n_topicos": len(dados.get("topicos") or []),
        "cobertura": None if cobertura is None else round(cobertura, 4),
        "aproveitamento": dados.get("aproveitamento"),
    }


# Tokens do corpus processado: o que o gensim conhece. Memoizados no
# ``dono`` (o modelo que segura o corpus), porque a listagem projeta todos
# os conjuntos de uma vez e cada projeção pediria a varredura de novo.
#
# A validade é a IDENTIDADE do corpus, guardado junto: a chave por
# ``id()`` de antes podia casar com um corpus novo do mesmo tamanho que
# herdasse o endereço do antigo já coletado, e servir o vocabulário de uma
# execução anterior. No dono, e não num cache de módulo, para não prender
# na RAM o corpus de um projeto já liberado.
def vocabulario_do_corpus(processado: Sequence, dono: Any) -> set[str]:
    memo = getattr(dono, "_vocabulario_do_corpus", None)
    if memo is not None and memo[0] is processado:
        return memo[1]
    vocabulario = {token for doc in processado for token in str(doc).split()}
    dono._vocabulario_do_corpus = (processado, vocabulario)
    return vocabulario


# Pré-processador de corpus sem idioma definido, montado como o pipeline
# monta (``tokenize``): só as stopwords do usuário e as
# transformações que não dependem de idioma.
def _processador_sem_idioma(kwargs: dict[str, Any]) -> Any:
    from iatexto.steps.preprocess.stopwords import aplicar_customizacoes
    from iatexto.steps.preprocess.tokenize import PreProcessadorTexto

    stopwords = aplicar_customizacoes(
        set(), kwargs.get("stopwords_adicionadas"), kwargs.get("stopwords_removidas")
    )
    return PreProcessadorTexto(stopwords, [], **kwargs)


# Pré-processadores da última execução da Etapa 02: um por idioma, ou um
# só sem idioma. Sem o retrato da execução não há nenhum.
def _processadores(session: JobSession) -> list[Any]:
    processadores = list(processadores_da_execucao(session).values())
    kwargs = dict(session.kwargs_processar_texto or {})
    if not processadores and kwargs:
        processadores = [_processador_sem_idioma(kwargs)]
    return processadores


# Projeta tópicos externos com o pré-processador da última execução.
# Sem esse retrato não há como projetar.
def projetar_no_projeto(
    session: JobSession, topicos_externos: Sequence[TopicoExterno], vocabulario: set[str]
) -> ProjecaoDoConjunto:
    processadores = _processadores(session)
    if not processadores:
        raise coded(RuntimeError, "externalNoPreprocessor")
    return projetar(topicos_externos, processadores, vocabulario)


__all__ = [
    "DIRNAME",
    "NOME_MAX",
    "PREFIXO",
    "apagar",
    "arquivo_valido",
    "arquivos",
    "fonte_do_id",
    "gravar",
    "id_da_fonte",
    "ler",
    "listar",
    "nome_sugerido",
    "novo_id",
    "projetar_no_projeto",
    "resumo",
    "topicos",
    "vocabulario_do_corpus",
]
