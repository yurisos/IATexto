from __future__ import annotations
import hashlib
import json
import os
import shutil
from dataclasses import dataclass
from pathlib import Path
from typing import Any
import joblib
import numpy as np
from scipy import sparse
from iatexto._artifacts import read_manifest, read_value
from iatexto._logging import get_logger
from iatexto.steps.embed.encode import opcoes_sbert

# Cache da representação semântica (encoder + L2) da Etapa 05.
#
# A Etapa 05 é uma etapa só no pipeline (``embed``), mas faz duas coisas
# de custo muito diferente: codificar o corpus (SBERT, LSA ou Doc2Vec,
# minutos) e reduzir com UMAP (segundos). Mudar só o UMAP defasa a etapa
# inteira; este cache faz a reexecução refazer só a redução.
#
# A chave é o hash de TUDO que o encoder lê: o nome do modelo, os
# parâmetros do backend escolhido e os dados de entrada (textos,
# vocabulário, matrizes BoW, formas associadas). Qualquer mudança que
# altere os vetores muda a chave, então um vetor velho nunca é servido;
# a defasagem por seção do state não precisa saber o que é UMAP e o que
# é encoder. Parâmetros do UMAP ficam de fora da chave de propósito.
#
# Sem cópia permanente: os vetores vivem só nos artefatos do ``embed``,
# que gravam a chave junto (``chave_representacao``). Só no ``/run`` de
# uma Etapa 05 defasada, antes de apagar os artefatos, os ``.npy`` são
# MOVIDOS para ``<output_folder>/representacao/``
# (``preservar_representacao``); a etapa lê a vaga e a apaga em seguida,
# acertando a chave ou não. Uma execução interrompida no meio deixa a vaga
# para a próxima.
#
# O "Re-executar" da Etapa 05 e qualquer invalidação a montante não
# preservam (``tasks._invalidate_from``): pedir de novo é codificar de
# novo. O dispositivo (GPU/CPU) não entra na chave: trocá-lo não pede
# vetores novos, só o "Re-executar" pede.

log = get_logger(__name__)

PASTA_CACHE_REPRESENTACAO = "representacao"

# Sobe quando o formato do cache ou o que o encoder produz muda de um
# jeito que a chave não enxerga (ex.: um fix no encoder).
_VERSAO = "2"

# Flags de pré-processamento que mudam o que o encoder lê sem aparecer no
# ``bruto`` da entrada: a limpeza do 2b é aplicada ao texto já dentro do
# encoder (``step4a._codificar_com_encoder``).
_FLAGS_DA_CHAVE = (
    "lematizacao",
    "stemizacao",
    "remover_underlines",
    "remover_links",
    "remover_hashtags",
    "remover_referencias",
    "emojis_como_conteudo",
)


@dataclass(frozen=True)
class RepresentacaoEmCache:
    doc_vectors: np.ndarray
    word_vectors: np.ndarray
    abordagem: str
    modelo: Any
    vocabulario_modelo: Any
    n_documentos_em_pedacos: int | None
    dispositivo: dict[str, str | None] | None


# Pasta do cache, ou None sem ``output_folder`` (testes e uso em memória
# rodam sem cache).
def pasta_cache_representacao(output_folder: Any) -> Path | None:
    if not output_folder:
        return None
    return Path(output_folder) / PASTA_CACHE_REPRESENTACAO


# Parâmetros que o backend de ``nome_modelo`` lê do config. Só os do
# backend escolhido: com SBERT, mexer no SVD ou na semente (que o SBERT
# não usa) não pede vetores novos.
def _parametros_do_backend(nome_modelo: str, config: Any) -> dict[str, Any]:
    if nome_modelo == "Doc2Vec":
        return config.doc2vec.model_dump()
    if nome_modelo.startswith("LSA_"):
        return config.svd.model_dump()
    return opcoes_sbert(config).model_dump()


# Alimenta o hash com um valor de entrada do encoder, com o tipo e a
# forma junto para que dois valores diferentes nunca se confundam.
def _atualizar(h: Any, rotulo: str, valor: Any) -> None:
    h.update(f"\x1e{rotulo}\x1f".encode())
    if valor is None:
        h.update(b"None")
    elif sparse.issparse(valor):
        csr = sparse.csr_matrix(valor)
        h.update(f"{csr.shape}{csr.dtype}".encode())
        for parte in (csr.data, csr.indices, csr.indptr):
            h.update(np.ascontiguousarray(parte).tobytes())
    elif isinstance(valor, np.ndarray) and valor.dtype != object:
        h.update(f"{valor.shape}{valor.dtype}".encode())
        h.update(np.ascontiguousarray(valor).tobytes())
    elif isinstance(valor, dict):
        h.update(json.dumps(valor, ensure_ascii=False, default=str).encode())
    else:
        itens = list(valor) if not isinstance(valor, str) else [valor]
        h.update(f"{len(itens)}\x1f".encode())
        h.update("\x1f".join(map(str, itens)).encode())


# Chave da representação: hash de tudo que o encoder lê para produzir os
# vetores. Recebe o ``EmbedInput`` da etapa.
def chave_da_representacao(entrada: Any) -> str:
    h = hashlib.blake2b(digest_size=20)
    _atualizar(h, "versao", _VERSAO)
    _atualizar(h, "nome_modelo", entrada.nome_modelo)
    _atualizar(h, "parametros", _parametros_do_backend(entrada.nome_modelo, entrada.config))
    _atualizar(h, "vocabulario", entrada.vocabulary)
    _atualizar(h, "count", entrada.count_vectors)
    _atualizar(h, "ohe", entrada.ohe_vectors)
    _atualizar(h, "tfidf", entrada.tfidf_vectors)
    _atualizar(h, "processado", entrada.processado)
    _atualizar(h, "bruto", entrada.bruto)
    _atualizar(h, "formas", entrada.dict_formas_associadas)
    flags = entrada.kwargs_processar_texto or {}
    _atualizar(h, "flags", {k: flags.get(k) for k in _FLAGS_DA_CHAVE})
    return h.hexdigest()


# Consome a vaga: a representação gravada sob ``chave`` (ou None se está
# vazia, é de outra chave ou não pôde ser lida), e a pasta apagada em
# seguida em qualquer caso, para nunca restar cópia dos vetores. Os
# vetores vêm inteiros para a RAM (nada de mmap), o que permite apagar.
def consumir_representacao(pasta: Path | None, chave: str) -> RepresentacaoEmCache | None:
    if pasta is None or not pasta.exists():
        return None
    try:
        return _ler(pasta, chave)
    finally:
        descartar_representacao(pasta)


# Leitura da vaga, sem apagar. None se a chave não bate ou falta arquivo.
def _ler(pasta: Path, chave: str) -> RepresentacaoEmCache | None:
    try:
        if (pasta / "chave.txt").read_text(encoding="utf-8").strip() != chave:
            return None
        extras = joblib.load(pasta / "extras.joblib")
        return RepresentacaoEmCache(
            doc_vectors=np.load(pasta / "doc_vectors.npy"),
            word_vectors=np.load(pasta / "word_vectors.npy"),
            **extras,
        )
    except FileNotFoundError:
        return None
    except Exception as exc:
        log.warning("Cache da representação ilegível em %s: %s", pasta, exc)
        return None


# Tira a representação dos artefatos do ``embed`` (``pasta_embed``) para a
# vaga, antes de o ``/run`` apagá-los. Os ``.npy`` são MOVIDOS, não
# copiados; se o Windows recusar o rename (arquivo aberto por uma leitura
# em curso), copia. A chave entra por último, então uma preservação
# interrompida deixa a vaga sem chave e ela é ignorada; pela mesma razão,
# se a chave antiga não sai (arquivo preso), nada é preservado.
#
# Devolve se preservou. Artefato de antes da chave existir, ou ilegível,
# só custa o reaproveitamento: a etapa codifica de novo.
def preservar_representacao(pasta_embed: Path, pasta: Path | None) -> bool:
    if pasta is None:
        return False
    try:
        (pasta / "chave.txt").unlink(missing_ok=True)
    except OSError:
        return False
    descartar_representacao(pasta)
    try:
        manifesto = read_manifest(pasta_embed)
        entradas = manifesto.keys if manifesto is not None else {}
        chave = _chave_dos_artefatos(pasta_embed, entradas)
        if chave is None:
            return False
        pasta.mkdir(parents=True, exist_ok=True)
        for nome in ("doc_vectors", "word_vectors"):
            _mover(pasta_embed / entradas[nome]["file"], pasta / f"{nome}.npy")
        joblib.dump(_extras_dos_artefatos(pasta_embed, entradas), pasta / "extras.joblib")
        (pasta / "chave.txt").write_text(chave, encoding="utf-8")
        return True
    except Exception as exc:
        log.warning("Falha ao preservar a representação de %s: %s", pasta_embed, exc)
        descartar_representacao(pasta)
        return False


# Chave gravada nos artefatos, ou None se eles não têm o que preservar
# (projeto anterior à chave, ou vetores fora do formato ``.npy``).
def _chave_dos_artefatos(pasta_embed: Path, entradas: dict[str, Any]) -> str | None:
    if "chave_representacao" not in entradas:
        return None
    if any(entradas.get(n, {}).get("serializer") != "npy" for n in ("doc_vectors", "word_vectors")):
        return None
    chave = read_value(pasta_embed, entradas["chave_representacao"])
    return chave if isinstance(chave, str) and chave else None


# Campos da ``RepresentacaoEmCache`` além dos vetores, lidos da instância
# ``Embeddings`` gravada. Pelo ``__dict__``: um atributo elidido não deve
# disparar releitura. O encoder do SBERT/Qwen já sai anulado do persist.
def _extras_dos_artefatos(pasta_embed: Path, entradas: dict[str, Any]) -> dict[str, Any]:
    instancia = read_value(pasta_embed, entradas["_embeddings_instance"]).__dict__
    vocabulario = entradas.get("vocabulario_modelo")
    return {
        "abordagem": instancia.get("abordagem"),
        "modelo": instancia.get("modelo"),
        "vocabulario_modelo": read_value(pasta_embed, vocabulario) if vocabulario else None,
        "n_documentos_em_pedacos": instancia.get("n_documentos_em_pedacos"),
        "dispositivo": instancia.get("dispositivo"),
    }


# Move ``origem`` para ``destino``; copia se o rename for recusado.
def _mover(origem: Path, destino: Path) -> None:
    try:
        os.replace(origem, destino)
    except OSError:
        shutil.copyfile(origem, destino)


# Apaga a vaga do cache. Tolerante: no Windows um arquivo ainda aberto
# impede a remoção, e a chave errada já impede que ele seja servido.
def descartar_representacao(pasta: Path | None) -> None:
    if pasta is not None:
        shutil.rmtree(pasta, ignore_errors=True)


__all__ = [
    "PASTA_CACHE_REPRESENTACAO",
    "RepresentacaoEmCache",
    "chave_da_representacao",
    "consumir_representacao",
    "descartar_representacao",
    "pasta_cache_representacao",
    "preservar_representacao",
]
