from __future__ import annotations
import time
from collections.abc import Mapping
from dataclasses import dataclass
from dataclasses import replace as dc_replace
from typing import TYPE_CHECKING, Any
from iatexto._logging import evento_de_log, get_logger
from iatexto.config import IATextoConfig
from iatexto.documentos import COLUNA_PROCESSADO, COLUNA_TEXTO, verificar_alinhamento
from iatexto.orchestrator import Stage
from iatexto.steps.model.clusterize import clusterize

if TYPE_CHECKING:
    import pandas as pd
    from iatexto.steps.model.utils.topic_model.core import ModelagemTopicos

# ``ModelStage`` — adapter do DAG + função pura ``model_corpus``.
#
# O stage recebe bundles primitivos (CorpusPrims, BowPrims,
# EmbeddingsPrims) em vez de instâncias de classes de outros steps. O
# model não importa Corpus/BoW/Embeddings.


log = get_logger(__name__)


# --------------------------------------------------------------------- #
# Bundles de primitivos consumidos por ModelagemTopicos                  #
# --------------------------------------------------------------------- #
#
# Os campos que o pacote ``model`` lê de Corpus / BoW / Embeddings são dataclasses
# tipadas só com primitivos. ``utils.topic_model.core.ModelagemTopicos``
# consome estes bundles via type hints (sob TYPE_CHECKING para evitar
# circular).


@dataclass(frozen=True)
class CorpusPrims:
    bruto: Any
    processado: Any
    foi_segmentado: bool
    dict_formas_associadas: dict
    tokens_mapper: dict
    kwargs_processar_texto: dict
    relatorio: str
    # Helper consumido pelo utils.coherence.MetricasTopicos.
    pre_processador_texto: Any = None


@dataclass(frozen=True)
class BowPrims:
    vocabulario: Any
    count_vectorizer: Any  # sklearn CountVectorizer fitado
    tfidf_vectorizer: Any  # sklearn TfidfTransformer fitado
    count_vectors: Any
    ohe_vectors: Any
    tfidf_vectors: Any
    stats_vocabulario_df: Any
    count_tokens_processado: Any
    count_tokens_textos_df_original: Any
    dict_tokens_counts: dict
    tamanho_vocabulario_original: int
    tfidf_medio_tokens: Any
    relatorio: str


@dataclass(frozen=True)
class EmbeddingsPrims:
    doc_vectors_reduzido: Any
    # 2D/3D são populados sob demanda pelos plots; ficam None até
    # alguém pedir.
    doc_vectors_reduzido_2d: Any
    word_vectors_reduzido_2d: Any
    vocabulario_modelo: Any
    abordagem: str
    # O encoder treinado (gensim Doc2Vec, SentenceTransformer, etc.).
    modelo: Any
    relatorio: str
    # Vetores originais (pré-UMAP, em L2): a base da geometria V3 do
    # modelo (centroides, similaridades, N-Simi) e das projeções 2D sob
    # demanda. Populados na construção do bundle; nullificados no persist
    # para não duplicar os artefatos já salvos pelo EmbedStage (o modelo
    # reaberto os lê do ``.npy`` mapeado, ``vetores_originais``).
    doc_vectors: Any = None
    word_vectors: Any = None


# --------------------------------------------------------------------- #
# Contratos de I/O do step                                              #
# --------------------------------------------------------------------- #


@dataclass(frozen=True)
class ModelInput:
    config: IATextoConfig
    # Os documentos retidos pela Etapa 03 — uma linha por linha de
    # ``bow.count_vectors`` e de ``embeddings.doc_vectors_reduzido``.
    df_documentos: pd.DataFrame
    # Bundles primitivos do upstream (sem classes de outros steps).
    corpus: CorpusPrims
    bow: BowPrims
    embeddings: EmbeddingsPrims
    # Artefatos do LoadStage que mixins pós-fit (chi2, report, plots)
    # precisam para escrever arquivos / renderizar cabeçalhos.
    textos_df: Any = None  # pd.Series do LoadStage
    metadados_df: Any = None  # pd.DataFrame do LoadStage (categóricas e descritivas)
    metadados_descritivas: Any = None  # nomes das colunas que χ² e AFC ignoram
    topico_manual_series: Any = None  # pd.Series extraída de variável tipo "tópico"
    # Segmentos que a Etapa 03 excluiu por falta de vocabulário: a CHD os
    # conta no N do mínimo automático, como o IRaMuTeQ.
    n_segmentos_excluidos: int = 0
    output_folder: str | None = None
    nome_modelo: str | None = None
    input_filename: str | None = None
    run_set_processamento_inicial: bool = True


# O modelo é a única saída: tópicos, vocabulários e escores são
# atributos dele (``topicos_lista``, ``topicos_info``...). Publicá-los
# também como chaves avulsas gravava cópias que ninguém lia e que o
# refino deixava defasadas (a fusão muta o modelo, não as chaves).
@dataclass(frozen=True)
class ModelOutput:
    # ``ModelagemTopicos`` vive em ``utils.topic_model.core``; forward
    # reference para evitar import circular.
    modelo_instance: ModelagemTopicos


# --------------------------------------------------------------------- #
# Função pura — o trabalho real                                         #
# --------------------------------------------------------------------- #


def model_corpus(input: ModelInput) -> ModelOutput:
    # Import lazy para quebrar o ciclo
    # step_orchestration ↔ utils.topic_model.core: core importa
    # ``BowPrims`` etc. daqui em tempo de TYPE_CHECKING, então não
    # podemos importar ``ModelagemTopicos`` no topo.
    from iatexto.steps.model.utils.topic_model.core import ModelagemTopicos

    modelo = ModelagemTopicos(
        config=input.config,
        corpus=input.corpus,
        bow=input.bow,
        embeddings=input.embeddings,
        df_documentos=input.df_documentos,
        textos_df=input.textos_df,
        metadados_df=input.metadados_df,
        metadados_descritivas=input.metadados_descritivas,
        topico_manual_series=input.topico_manual_series,
        output_folder=input.output_folder,
        nome_modelo=input.nome_modelo,
        dados_nome_arquivo=input.input_filename,
    )

    inicio = time.perf_counter()
    modelo.n_documentos_sem_vocabulario = input.n_segmentos_excluidos
    clusterize(modelo)
    metodo = _metodo_executado(modelo)
    log.info(
        "Clusterização: %s",
        metodo,
        extra=evento_de_log(
            "model.clustered",
            method=metodo,
            seconds=round(time.perf_counter() - inicio, 1),
        ),
    )

    if input.run_set_processamento_inicial:
        inicio = time.perf_counter()
        modelo.set_processamento_inicial()
        log.info(
            "Extração de tópicos concluída",
            extra=evento_de_log(
                "model.extracted", seconds=round(time.perf_counter() - inicio, 1)
            ),
        )

    verificar_alinhamento(
        "model",
        df_documentos=modelo.df_documentos,
        bruto=input.corpus.bruto,
        processado=input.corpus.processado,
        count_vectors=input.bow.count_vectors,
        doc_vectors_reduzido=input.embeddings.doc_vectors_reduzido,
        topicos_lista=getattr(modelo, "topicos_lista", None),
    )
    return ModelOutput(modelo_instance=modelo)


# Nome do método que de fato agrupou, para o log: a CHD também chega ao
# fit como lista de rótulos, então ``topicos_manuais`` não basta.
def _metodo_executado(modelo) -> str:
    if modelo.chd is not None:
        return "chd"
    return "manual" if modelo.topicos_manuais is not None else "hdbscan"


# --------------------------------------------------------------------- #
# Adapter do DAG                                                        #
# --------------------------------------------------------------------- #


# Helper: monta os bundles primitivos a partir das chaves do contexto
# do DAG. O orchestrator/runner alimenta o ctx com os outputs dos
# stages upstream (preprocess/vectorize/embed) — cada chave declarada
# nos ``outputs`` desses stages.
def _build_bundles_from_ctx(ctx) -> tuple[CorpusPrims, BowPrims, EmbeddingsPrims]:
    df_documentos = ctx["df_documentos"]
    corpus_bundle = CorpusPrims(
        bruto=df_documentos[COLUNA_TEXTO],
        processado=df_documentos[COLUNA_PROCESSADO],
        foi_segmentado=ctx["foi_segmentado"],
        dict_formas_associadas=ctx["dict_formas_associadas"],
        tokens_mapper=ctx["tokens_mapper"],
        kwargs_processar_texto=ctx["kwargs_processar_texto"],
        relatorio=ctx["corpus_relatorio"],
        pre_processador_texto=ctx.get("pre_processador_texto"),
    )
    bow_bundle = BowPrims(
        vocabulario=ctx["vocabulary"],
        count_vectorizer=ctx.get("count_vectorizer"),
        tfidf_vectorizer=ctx.get("tfidf_vectorizer"),
        count_vectors=ctx["count_vectors"],
        ohe_vectors=ctx["ohe_vectors"],
        tfidf_vectors=ctx["tfidf_vectors"],
        stats_vocabulario_df=ctx["stats_vocabulario_df"],
        count_tokens_processado=ctx["count_tokens_processado"],
        count_tokens_textos_df_original=ctx.get("count_tokens_textos_df_original"),
        dict_tokens_counts=ctx.get("dict_tokens_counts") or {},
        tamanho_vocabulario_original=ctx["tamanho_vocabulario_original"],
        tfidf_medio_tokens=ctx.get("tfidf_medio_tokens"),
        relatorio=ctx["bow_relatorio"],
    )
    # ``vocabulario_modelo`` é chave top-level exportada pelo EmbedStage
    # (evita acessar ``_embeddings_instance``, o que dispararia reload do
    # SentenceTransformer do disco no caso SBERT). Fallback para contextos
    # montados à mão, sem a chave.
    vocabulario_modelo = ctx.get("vocabulario_modelo")
    if vocabulario_modelo is None:
        emb_inst = ctx.get("_embeddings_instance")
        vocabulario_modelo = getattr(emb_inst, "vocabulario_modelo", None)
    # ``modelo`` (o encoder de embedding) não é necessário neste pacote: a
    # clusterização e o BERTopic operam sobre os vetores já reduzidos, sem
    # re-encodar textos. Não acessamos ``_embeddings_instance`` aqui.
    embeddings_bundle = EmbeddingsPrims(
        doc_vectors_reduzido=ctx["doc_vectors_reduzido"],
        doc_vectors_reduzido_2d=ctx.get("doc_vectors_reduzido_2d"),
        word_vectors_reduzido_2d=ctx.get("word_vectors_reduzido_2d"),
        vocabulario_modelo=vocabulario_modelo,
        abordagem=ctx["embeddings_abordagem"],
        modelo=None,
        relatorio=ctx["embeddings_relatorio"],
        doc_vectors=ctx["doc_vectors"],
        word_vectors=ctx["word_vectors"],
    )
    return corpus_bundle, bow_bundle, embeddings_bundle


# Retira do modelo os atributos que são cópia de artefatos upstream e
# devolve o que foi retirado, para o caller repor depois do dump.
#
# ``corpus`` e ``bow`` carregavam o corpus segmentado, o processado e as
# três matrizes esparsas de ``vectorize`` — nenhum deles produzido aqui. Remove
# do ``__dict__`` (e não atribui None) porque é a ausência do atributo
# que faz ``ModelagemTopicos.__getattr__`` disparar na releitura.
def _elidir_do_modelo(modelo: Any) -> dict[str, Any]:
    from iatexto.steps.model.utils.topic_model.core import ELIDIVEIS_MODELO

    guardados: dict[str, Any] = {}
    for nome in ELIDIVEIS_MODELO:
        if modelo.__dict__.get(nome) is None:
            continue
        guardados[nome] = modelo.__dict__.pop(nome)
    return guardados


class ModelStage(Stage):
    inputs = {
        "config",
        # Documentos retidos; ``Texto``/``Texto Processado`` alimentam
        # ``CorpusPrims.bruto``/``processado``.
        "df_documentos",
        "textos",
        # Primitivos para CorpusPrims
        "foi_segmentado",
        "dict_formas_associadas",
        "tokens_mapper",
        "kwargs_processar_texto",
        "corpus_relatorio",
        # Primitivos para BowPrims
        "vocabulary",
        "count_vectors",
        "ohe_vectors",
        "tfidf_vectors",
        "stats_vocabulario_df",
        "count_tokens_processado",
        "tamanho_vocabulario_original",
        "bow_relatorio",
        # Primitivos para EmbeddingsPrims
        "doc_vectors_reduzido",
        "doc_vectors",
        "word_vectors",
        "embeddings_abordagem",
        "embeddings_relatorio",
        # Artefatos do LoadStage necessários por mixins pós-fit
        # (chi2.py, mixins/report.py, mixins/plots.py) que escrevem
        # arquivos em ``output_folder`` ou referenciam o nome do
        # arquivo de input no cabeçalho do relatório.
        "metadados",
        "n_segmentos_excluidos",
        "output_folder",
        "input_filename",
        "nome_modelo",
    }
    outputs = {"_modelo_instance"}
    # O modelo é regravado ao fim da etapa e a cada operação de refino.
    # Sem compressão, 0,4 s contra 4,2 s em 75 mil documentos, ao custo
    # de 70 MB em disco em vez de 26 MB.
    joblib_compress = 0

    def __init__(
        self,
        run_set_processamento_inicial: bool = True,
    ) -> None:
        self.run_set_processamento_inicial = run_set_processamento_inicial

    def run(self, ctx) -> Mapping[str, Any]:
        corpus_bundle, bow_bundle, embeddings_bundle = _build_bundles_from_ctx(ctx)
        result = model_corpus(
            ModelInput(
                config=ctx["config"],
                # Cópia: o modelo grava ``Tópico`` e os escores nela, e
                # o artefato do vectorize não pode receber essas colunas.
                df_documentos=ctx["df_documentos"].copy(),
                corpus=corpus_bundle,
                bow=bow_bundle,
                embeddings=embeddings_bundle,
                textos_df=ctx["textos"],
                metadados_df=ctx["metadados"],
                metadados_descritivas=ctx.get("metadados_descritivas"),
                topico_manual_series=ctx.get("topico_manual_series"),
                n_segmentos_excluidos=int(ctx.get("n_segmentos_excluidos") or 0),
                output_folder=ctx["output_folder"],
                nome_modelo=ctx["nome_modelo"],
                input_filename=ctx["input_filename"],
                run_set_processamento_inicial=self.run_set_processamento_inicial,
            )
        )
        return {"_modelo_instance": result.modelo_instance}

    # ``_modelo_instance.embeddings_instance.modelo`` guarda o encoder
    # (SentenceTransformer) que não picla — mesma razão que EmbedStage.persist
    # anula ``emb.modelo``. EmbeddingsPrims é frozen, então usamos
    # ``dc_replace`` para criar uma cópia sem o encoder antes de serializar,
    # e restauramos ao objeto vivo no finally.
    def persist(self, ctx, folder) -> None:
        modelo = ctx.get("_modelo_instance")
        backup_emb = None
        elididos: dict[str, Any] = {}
        if modelo is not None:
            emb = getattr(modelo, "embeddings_instance", None)
            if emb is not None:
                # Nullifica modelo (encoder — não picla) e doc/word_vectors
                # originais (já persistidos pelo EmbedStage como artefatos
                # separados; salvar de novo duplicaria o armazenamento em
                # disco). As projeções 2D computadas sob demanda são mantidas
                # para que o próximo carregamento não precise recalculá-las.
                needs_replace = (
                    getattr(emb, "modelo", None) is not None
                    or getattr(emb, "doc_vectors", None) is not None
                    or getattr(emb, "word_vectors", None) is not None
                )
                if needs_replace:
                    backup_emb = emb
                    modelo.embeddings_instance = dc_replace(
                        emb,
                        modelo=None,
                        doc_vectors=None,
                        word_vectors=None,
                    )
            # A raiz entra ANTES da elisão: o persist roda em segundo
            # plano depois de cada refino, e uma requisição que leia
            # ``corpus``/``bow`` enquanto eles estão fora do ``__dict__``
            # precisa remontá-los do disco em vez de levantar
            # AttributeError. Os artefatos de onde saem já estão gravados.
            modelo.__dict__["_artifacts_root"] = str(folder.parent)
            elididos = _elidir_do_modelo(modelo)
        try:
            super().persist(ctx, folder)
        finally:
            if backup_emb is not None:
                modelo.embeddings_instance = backup_emb
            if modelo is not None:
                modelo.__dict__.update(elididos)
                # Mesma razão do EmbedStage: a instância viva precisa
                # saber de onde reler para poder soltar depois.
                self._religar_modelo(modelo, folder)

    def load(self, folder):
        outputs = dict(super().load(folder))
        self._religar_modelo(outputs.get("_modelo_instance"), folder)
        return outputs

    # O restore lazy não passa por ``load``; envolve-se o loader para
    # que a instância chegue religada também por esse caminho.
    def lazy_loaders(self, folder):
        loaders = dict(super().lazy_loaders(folder))
        original = loaders.get("_modelo_instance")
        if original is None:
            return loaders

        def _carregar():
            modelo = original()
            self._religar_modelo(modelo, folder)
            return modelo

        loaders["_modelo_instance"] = _carregar
        return loaders

    # Aponta a instância para a raiz dos artifacts — é de lá que
    # ``ModelagemTopicos.__getattr__`` remonta o que foi elidido —,
    # repõe os textos de ``df_documentos`` que o dump deixou de fora e
    # confere o alinhamento do que veio no próprio pickle. O que é
    # remontado do disco é conferido pelo ``__getattr__``, na leitura.
    @staticmethod
    def _religar_modelo(modelo, folder) -> None:
        if modelo is None:
            return
        modelo.__dict__["_artifacts_root"] = str(folder.parent)
        repor_textos = getattr(modelo, "repor_textos", None)
        if repor_textos is not None:
            repor_textos()
        emb = modelo.__dict__.get("embeddings_instance")
        verificar_alinhamento(
            "model (restore)",
            df_documentos=modelo.__dict__.get("df_documentos"),
            topicos_lista=modelo.__dict__.get("topicos_lista"),
            doc_vectors_reduzido=getattr(emb, "doc_vectors_reduzido", None),
        )


__all__ = ["ModelInput", "ModelOutput", "ModelStage", "model_corpus"]
