from __future__ import annotations
import time
from collections.abc import Mapping
from dataclasses import dataclass
from dataclasses import replace as dc_replace
from pathlib import Path
from typing import TYPE_CHECKING, Any, ClassVar
from iatexto._artifacts import open_npy_mmap, read_elided
from iatexto._logging import evento_de_log, get_logger
from iatexto.config import IATextoConfig
from iatexto.documentos import COLUNA_PROCESSADO, COLUNA_TEXTO, verificar_alinhamento
from iatexto.orchestrator import Stage
from iatexto.progresso import relatar
from iatexto.steps.embed.encode import (
    encode_corpus,
    opcoes_sbert,
    parametros_doc2vec,
)
from iatexto.steps.embed.normalize import normalize_doc_and_word_vectors
from iatexto.steps.embed.reduce import reduce_dimensions, reduce_to_n_components
from iatexto.steps.embed.report import build_embeddings_report
from iatexto.steps.embed.representation_cache import (
    RepresentacaoEmCache,
    chave_da_representacao,
    consumir_representacao,
    pasta_cache_representacao,
)
from iatexto.steps.embed.umap_warmup import estado_para_o_registro

if TYPE_CHECKING:
    import numpy as np
    from scipy.sparse import csr_matrix

# ``EmbedStage`` — representação vetorial densa via ``Embeddings``.
#
# O trabalho real vive na função pura :func:`embed_corpus`. Ela
# recebe um :class:`EmbedInput` tipado e retorna um
# :class:`EmbedOutput` tipado com doc + word vectors densos, suas
# versões reduzidas por UMAP e uma tag curta
# identificando qual backend rodou (``"LSA"``, ``"Doc2Vec"``,
# ``"SentenceTransformer"``).
#
# O dispatch de backend vive inteiramente em
# ``Embeddings.carregar_modelo``, chaveado por ``input.nome_modelo``.
# A função pura não precisa saber qual backend vai rodar — é uma
# caixa preta que recebe o contrato unificado e produz o output
# unificado.
#
# A classe :class:`EmbedStage` é um adapter fino do DAG.


# --------------------------------------------------------------------- #
# Contratos de I/O do step                                              #
# --------------------------------------------------------------------- #


# Inputs que o embed stage precisa do upstream.
#
# O backend de embedding é selecionado pela inspeção de
# ``nome_modelo`` (``"LSA_*"`` → SVD, ``"Doc2Vec"`` → gensim,
# qualquer outra coisa → nome de modelo SentenceTransformer).
@dataclass(frozen=True)
class EmbedInput:
    nome_modelo: str
    config: IATextoConfig
    # Primitivos do vectorize
    vocabulary: np.ndarray
    count_vectors: csr_matrix
    ohe_vectors: csr_matrix
    tfidf_vectors: csr_matrix
    # Primitivos do preprocess
    processado: Any  # pd.Series[str] — usado por Doc2Vec
    bruto: Any  # pd.Series[str] — usado por SentenceTransformer
    dict_formas_associadas: dict  # usado por SentenceTransformer
    kwargs_processar_texto: dict  # flags lematização/stemização
    # Vaga do cache da representação (``representation_cache``), que a
    # etapa consome. None desliga o cache: a etapa sempre codifica.
    pasta_cache: Path | None = None


# Outputs que o embed stage produz.
@dataclass(frozen=True)
class EmbedOutput:
    doc_vectors: np.ndarray
    word_vectors: np.ndarray
    doc_vectors_reduzido: np.ndarray
    # Vocabulário do modelo (Doc2Vec/SBERT). Exportado como chave
    # top-level para que _build_bundles_from_ctx do ModelStage não
    # precise tocar em _embeddings_instance — o que dispararia reload
    # do SentenceTransformer do disco no caso SBERT.
    vocabulario_modelo: Any
    embeddings_abordagem: str
    embeddings_relatorio: str
    # ``Embeddings`` é definida abaixo neste mesmo arquivo.
    # Forward-reference via string para que a
    # dataclass possa ser definida antes da classe.
    embeddings_instance: Embeddings
    # Chave da representação (``representation_cache``). Vai a disco com
    # os artefatos: é ela que diz, na reexecução, se os vetores servem.
    chave_representacao: str = ""


log = get_logger(__name__)


# --------------------------------------------------------------------- #
# Container pós-fit                                                     #
# --------------------------------------------------------------------- #


# Container pós-fit dos outputs do pacote ``embed``.
#
# Carrega os vetores doc/word fitados, os documentos reduzidos e os
# metadados de backend que consumers downstream leem (api/internal/results). Não
# tem orquestração — ``embed_corpus`` abaixo é o único caminho que
# constrói uma Embeddings populada.
#
# Operações pós-fit expostas:
#   - ``reduzir_vetores_2d / _3d``: lazy UMAP em dimensionalidade
#     menor para plots (a API chama ``reduzir_vetores_2d()`` quando
#     o cliente pede projeção 2D)
#   - ``reduzir_vetores_umap(n)``: helper genérico
#
# Retira da instância os atributos que já são artefato de alguma stage
# e devolve o que foi retirado, para o caller repor depois do dump.
#
# Remove do ``__dict__`` em vez de atribuir None — é a ausência que faz
# ``Embeddings.__getattr__`` disparar na releitura.
def _elidir_atributos(emb: Any) -> dict[str, Any]:
    guardados: dict[str, Any] = {}
    for nome in type(emb)._ELIDIVEIS:
        if emb.__dict__.get(nome) is None:
            continue
        guardados[nome] = emb.__dict__.pop(nome)
    emb.__dict__["_artifacts_elididos"] = sorted(guardados)
    return guardados


# Atributo ``iatexto = self`` é mantido como self-shim porque o código
# de relatório do pacote ``model`` lê ``embeddings.iatexto.X``.
class Embeddings:
    def __init__(
        self,
        *,
        config: IATextoConfig,
        nome_modelo: str | None = None,
        # Primitivos do vectorize — necessários no fit (lidos por
        # encode_corpus). Após o fit, permanecem como atributos mas não
        # são mutados.
        vocabulario=None,
        count_vectors=None,
        ohe_vectors=None,
        tfidf_vectors=None,
        # Primitivos do preprocess
        processado=None,
        bruto=None,
        dict_formas_associadas: dict | None = None,
        kwargs_processar_texto: dict | None = None,
    ) -> None:
        self.config = config
        self.nome_modelo = nome_modelo
        self.vocabulario = vocabulario
        self.count_vectors = count_vectors
        self.ohe_vectors = ohe_vectors
        self.tfidf_vectors = tfidf_vectors
        self.processado = processado
        self.bruto = bruto
        self.dict_formas_associadas = dict_formas_associadas or {}
        self.kwargs_processar_texto = kwargs_processar_texto or {}

        # Espelhos dict do config tipado — necessários por substeps de
        # encoding/reduce e pelos métodos pós-fit.
        self.kwargs_doc2vec = config.doc2vec.model_dump()
        self.kwargs_umap = config.umap.model_dump()
        self.kwargs_svd = config.svd.model_dump()

        # Self-shim — leituras ``self.iatexto.X`` em substeps/utils
        # resolvem para ``self.X``.
        self.iatexto = self

        # Estado preenchido pelo fit via ``embed_corpus``.
        self.modelo: Any = None
        self.vocabulario_modelo: list[str] | None = None
        self.doc_vectors: Any = None
        self.word_vectors: Any = None
        self.doc_vectors_reduzido: Any = None
        self.doc_vectors_reduzido_2d: Any = None
        self.word_vectors_reduzido_2d: Any = None
        self.doc_vectors_reduzido_3d: Any = None
        self.word_vectors_reduzido_3d: Any = None
        self.vetores_normalizados: bool | None = None
        self.abordagem: str | None = None
        self.relatorio: str | None = None
        # Documentos codificados em mais de um pedaço (SBERT/Qwen); ``None``
        # nos outros backends e nas instâncias gravadas antes do campo.
        self.n_documentos_em_pedacos: int | None = None
        # Dispositivo do encoder (SBERT/Qwen), ver ``step4a._dispositivo``.
        self.dispositivo: dict[str, str | None] | None = None

    # Atributos que o ``EmbedStage.persist`` retira da instância antes do
    # dump porque o mesmo dado já é artefato de alguma stage, mapeados
    # para ``(stage, chave, coluna)`` — ``coluna`` só quando a chave em
    # disco é um DataFrame do qual o atributo é uma coluna.
    #
    # A instância guardava o pipeline inteiro por dentro: os vetores doc
    # e word (que também saem como .npy nesta mesma pasta), as três
    # matrizes de ``vectorize`` e o corpus processado de ``preprocess``. Num corpus de
    # 7.4 mil documentos isso dobrava o joblib; o dado nunca divergia,
    # só ocupava disco duas vezes.
    _ELIDIVEIS: ClassVar[dict[str, tuple[str, str, str | None]]] = {
        "doc_vectors": ("embed", "doc_vectors", None),
        "word_vectors": ("embed", "word_vectors", None),
        "doc_vectors_reduzido": ("embed", "doc_vectors_reduzido", None),
        "vocabulario": ("vectorize", "vocabulary", None),
        "count_vectors": ("vectorize", "count_vectors", None),
        "ohe_vectors": ("vectorize", "ohe_vectors", None),
        "tfidf_vectors": ("vectorize", "tfidf_vectors", None),
        "processado": ("vectorize", "df_documentos", COLUNA_PROCESSADO),
        "dict_formas_associadas": ("preprocess", "dict_formas_associadas", None),
        "bruto": ("vectorize", "df_documentos", COLUNA_TEXTO),
    }

    # Reidrata um atributo elidido na primeira leitura, do artefato onde
    # ele de fato mora. Só entra em ação quando o atributo não está no
    # ``__dict__`` — instância viva, recém-fitada, nunca passa por aqui.
    #
    # Ler pelo artefato em vez de guardar uma cópia é o que garante que
    # as duas leituras não podem divergir: existe um dado só.
    def __getattr__(self, nome: str) -> Any:
        if nome.startswith("__") or nome not in type(self)._ELIDIVEIS:
            raise AttributeError(nome)
        raiz = self.__dict__.get("_artifacts_root")
        if raiz is None:
            raise AttributeError(nome)
        valor = read_elided(Path(raiz), *type(self)._ELIDIVEIS[nome])
        self.__dict__[nome] = valor
        return valor

    # Descarta os atributos elididos que já foram reidratados, devolvendo
    # a leitura ao disco.
    #
    # É o contrapeso do ``__getattr__``: aquele traz o vetor para a RAM na
    # primeira leitura e o mantém lá para sempre. Abrir o mapa 2D de um
    # projeto prendia 47 MB até a sessão morrer, mesmo depois de a tela
    # ser fechada. Só age quando há de onde reler — numa instância recém
    # fitada, sem ``_artifacts_root``, o valor é o único que existe.
    #
    # Devolve os nomes efetivamente descartados.
    def soltar_elididos(self) -> set[str]:
        if self.__dict__.get("_artifacts_root") is None:
            return set()
        soltos = set()
        for nome in type(self)._ELIDIVEIS:
            if self.__dict__.pop(nome, None) is not None:
                soltos.add(nome)
        return soltos

    # Vetores originais (``doc_vectors`` ou ``word_vectors``, em L2) sem
    # prendê-los na sessão: o que já está na instância, ou o ``.npy``
    # mapeado em memória. É o acesso da geometria V3 (vizinhos de um
    # termo); ``__getattr__`` carregaria a matriz inteira e a manteria.
    def vetores_originais(self, qual: str) -> Any:
        valor = self.__dict__.get(qual)
        if valor is not None:
            return valor
        raiz = self.__dict__.get("_artifacts_root")
        if raiz is None:
            return None
        return open_npy_mmap(Path(raiz), "embed", qual)

    # Reduz a uma dimensionalidade alvo diferente da UMAP principal.
    # Usado pelos helpers 2D/3D abaixo.
    def reduzir_vetores_umap(self, n_components: int) -> tuple[Any, Any]:
        return reduce_to_n_components(
            self.doc_vectors,
            self.word_vectors,
            self.kwargs_umap,
            n_components,
        )

    def reduzir_vetores_2d(self) -> None:
        self.doc_vectors_reduzido_2d, self.word_vectors_reduzido_2d = self.reduzir_vetores_umap(2)


# --------------------------------------------------------------------- #
# Função pura — o trabalho real                                         #
# --------------------------------------------------------------------- #


# Na primeira redução da abertura do app, registra no projeto como estava
# o pré-carregamento do UMAP: é o que explica o tempo dessa redução.
def _registrar_aquecimento_do_umap() -> None:
    estado = estado_para_o_registro()
    if estado is None:
        return
    nivel = "warning" if estado["status"] == "failed" else "info"
    params = {"seconds": estado["seconds"]} if estado["status"] == "ready" else {}
    log.info(
        "Pré-carregamento do UMAP: %s",
        estado["status"],
        extra=evento_de_log(f"embed.warmup.{estado['status']}", nivel, **params),
    )


# Registra no projeto onde o encoder rodou (SBERT/Qwen): GPU com a placa,
# CPU, ou CPU porque a GPU ficou sem memória (aviso). LSA e Doc2Vec não
# têm dispositivo e não registram nada.
def _registrar_dispositivo(dispositivo: dict[str, str | None] | None) -> None:
    if not dispositivo:
        return
    codigo = "oom" if dispositivo["motivo"] == "oom" else dispositivo["tipo"]
    params = {"gpu": dispositivo["placa"]} if dispositivo["placa"] else {}
    log.info(
        "Dispositivo da representação: %s",
        codigo,
        extra=evento_de_log(f"embed.device.{codigo}", "warning" if codigo == "oom" else "info", **params),
    )


# Codifica o corpus (4a) e aplica a L2 fixa (4b): a parte cara da etapa,
# a que o cache da representação poupa.
def _codificar(embeddings: Embeddings) -> RepresentacaoEmCache:
    inicio = time.perf_counter()
    encode_result = encode_corpus(embeddings)
    log.info(
        "Representação semântica: %s (%s)",
        encode_result.abordagem,
        embeddings.nome_modelo,
        extra=evento_de_log(
            "embed.encoded",
            approach=encode_result.abordagem,
            model=embeddings.nome_modelo,
            seconds=round(time.perf_counter() - inicio, 1),
        ),
    )
    _registrar_dispositivo(encode_result.dispositivo)
    doc_vectors, word_vectors = normalize_doc_and_word_vectors(
        encode_result.doc_vectors, encode_result.word_vectors
    )
    return RepresentacaoEmCache(
        doc_vectors=doc_vectors,
        word_vectors=word_vectors,
        abordagem=encode_result.abordagem,
        modelo=encode_result.modelo,
        vocabulario_modelo=encode_result.vocabulario_modelo,
        n_documentos_em_pedacos=encode_result.n_documentos_em_pedacos,
        dispositivo=encode_result.dispositivo,
    )


# Representação do corpus: a da vaga do cache, se a chave bate (só o UMAP
# mudou desde a última execução), ou uma codificação nova. A vaga é
# consumida nos dois casos; os vetores voltam a existir só nos artefatos.
#
# A vaga traz o encoder do LSA e os parâmetros do Doc2Vec, mas não o
# encoder do SBERT/Qwen, que volta como proxy lazy (o mesmo de um projeto
# reaberto).
def _obter_representacao(
    embeddings: Embeddings, input: EmbedInput, chave: str
) -> RepresentacaoEmCache:
    em_cache = consumir_representacao(input.pasta_cache, chave)
    if em_cache is None:
        return _codificar(embeddings)
    log.info(
        "Representação semântica reaproveitada: %s (%s)",
        em_cache.abordagem,
        embeddings.nome_modelo,
        extra=evento_de_log(
            "embed.reused", approach=em_cache.abordagem, model=embeddings.nome_modelo
        ),
    )
    if em_cache.modelo is None and em_cache.abordagem == "SentenceTransformer":
        truncate_dim = opcoes_sbert(embeddings.config).truncate_dim
        modelo = _LazySentenceTransformer(str(embeddings.nome_modelo), truncate_dim)
        return dc_replace(em_cache, modelo=modelo)
    if em_cache.modelo is not None and em_cache.abordagem == "Doc2Vec":
        return dc_replace(em_cache, modelo=parametros_doc2vec(em_cache.modelo))
    return em_cache


# Copia a representação para a instância ``Embeddings``.
def _aplicar_representacao(embeddings: Embeddings, representacao: RepresentacaoEmCache) -> None:
    embeddings.abordagem = representacao.abordagem
    embeddings.doc_vectors = representacao.doc_vectors
    embeddings.word_vectors = representacao.word_vectors
    embeddings.modelo = representacao.modelo
    embeddings.n_documentos_em_pedacos = representacao.n_documentos_em_pedacos
    embeddings.dispositivo = representacao.dispositivo
    if representacao.vocabulario_modelo is not None:
        embeddings.vocabulario_modelo = representacao.vocabulario_modelo
    embeddings.vetores_normalizados = True


# Escolhe um backend pelo ``input.nome_modelo`` e produz os vetores de
# documento e de termo em L2, mais os documentos reduzidos por UMAP.
#
# A função constrói primitivos transitórios para dirigir a classe
# ``Embeddings``. O adapter nunca escapa; a superfície de contrato é toda
# tipada.
#
# Só os documentos passam pelo UMAP: ele serve ao HDBSCAN e aos mapas
# 2D/3D. Toda medida semântica da Etapa 06 (N-Simi, similaridades,
# vizinhos, rede semântica) usa os vetores originais (geometria V3), e o
# ``transform`` do vocabulário, que custava ~10 s em 4 mil termos, saiu.
#
# O UMAP fitado não sai daqui: só o relatório de 4d o lê. Ele retém os
# vetores de treino e o índice kNN do pynndescent (132 MB num corpus de
# 85 mil textos), e nenhuma tela o consulta, porque tudo opera sobre os
# vetores já reduzidos. Embarcar texto inédito no mesmo manifold (busca
# por frase, classificar documento novo) exigiria guardá-lo de novo.
#
# Retorna :class:`EmbedOutput` com os vetores em L2, os documentos
# reduzidos, a tag do backend, o relatório e o objeto ``Embeddings``
# materializado.
def embed_corpus(input: EmbedInput) -> EmbedOutput:
    embeddings = Embeddings(
        config=input.config,
        nome_modelo=input.nome_modelo,
        vocabulario=input.vocabulary,
        count_vectors=input.count_vectors,
        ohe_vectors=input.ohe_vectors,
        tfidf_vectors=input.tfidf_vectors,
        processado=input.processado,
        bruto=input.bruto,
        dict_formas_associadas=input.dict_formas_associadas,
        kwargs_processar_texto=input.kwargs_processar_texto,
    )

    # 4a + 4b — encoder e L2, ou a representação em cache.
    chave = chave_da_representacao(input)
    _aplicar_representacao(embeddings, _obter_representacao(embeddings, input, chave))

    # 4c — redução dimensional via UMAP.
    relatar("reduzir")
    _registrar_aquecimento_do_umap()
    log.info("Iniciando UMAP para redução dimensional...")
    inicio = time.perf_counter()
    reduce_result = reduce_dimensions(embeddings.doc_vectors, embeddings.kwargs_umap)
    log.info(
        "UMAP concluído",
        extra=evento_de_log(
            "embed.reduced",
            components=embeddings.kwargs_umap.get("n_components"),
            seconds=round(time.perf_counter() - inicio, 1),
        ),
    )
    embeddings.doc_vectors_reduzido = reduce_result.doc_vectors_reduzido
    log.info("Redução dimensional finalizada")

    # 4d — relatório legível.
    embeddings.relatorio = build_embeddings_report(
        nome_modelo=embeddings.nome_modelo,
        abordagem=embeddings.abordagem,
        doc_vectors=embeddings.doc_vectors,
        word_vectors=embeddings.word_vectors,
        doc_vectors_reduzido=embeddings.doc_vectors_reduzido,
        modelo=embeddings.modelo,
        vetores_normalizados=embeddings.vetores_normalizados,
        redutor_umap=reduce_result.redutor_umap,
    )

    return EmbedOutput(
        doc_vectors=embeddings.doc_vectors,
        word_vectors=embeddings.word_vectors,
        doc_vectors_reduzido=embeddings.doc_vectors_reduzido,
        vocabulario_modelo=embeddings.vocabulario_modelo,
        embeddings_abordagem=embeddings.abordagem,
        embeddings_relatorio=embeddings.relatorio,
        embeddings_instance=embeddings,
        chave_representacao=chave,
    )


# --------------------------------------------------------------------- #
# Adapter do DAG                                                        #
# --------------------------------------------------------------------- #


# Proxy que adia o carregamento do SentenceTransformer para o
# primeiro acesso efetivo (encode, get_sentence_embedding_dimension
# etc.). Criado por ``_attach_lazy_sentence_transformer`` em vez de
# carregar o modelo eagerly, permitindo que leituras de ``doc_vectors``
# e outros atributos do ``Embeddings`` não acionem o carregamento.
#
# Recarrega com a mesma dimensão Matryoshka do fit: sem ela, um texto
# novo sairia com a dimensão completa, fora do espaço dos documentos.
class _LazySentenceTransformer:
    def __init__(self, nome_modelo: str, truncate_dim: int | None = None) -> None:
        object.__setattr__(self, "_nome", nome_modelo)
        object.__setattr__(self, "_truncate_dim", truncate_dim)
        object.__setattr__(self, "_model", None)

    def _load(self):
        model = object.__getattribute__(self, "_model")
        if model is None:
            from iatexto.steps.embed.encode import carregar_encoder

            model = carregar_encoder(
                object.__getattribute__(self, "_nome"),
                object.__getattribute__(self, "_truncate_dim"),
            )
            object.__setattr__(self, "_model", model)
        return model

    def __getattr__(self, name: str):
        return getattr(self._load(), name)

    def __call__(self, *args, **kwargs):
        return self._load()(*args, **kwargs)

    def __bool__(self) -> bool:
        return True


# Escolhe um backend e produz ``doc_vectors`` + ``word_vectors`` (reduzidos por UMAP).
#
# Shim fino sobre :func:`embed_corpus`. O backend é selecionado
# pelo shape de
# ``nome_modelo`` (``"LSA_*"`` → SVD, ``"Doc2Vec"`` → gensim,
# qualquer outra coisa → SentenceTransformer).
# Para testes de estilo desacoplamento, callers podem mockar esse
# stage alimentando as chaves de output direto no contexto do
# pipeline.
#
# Entradas:
#     ``nome_modelo`` (``str``): seletor do backend.
#     ``vocabulary`` (``np.ndarray``): do VectorizeStage.
#     ``count_vectors`` / ``ohe_vectors`` / ``tfidf_vectors``:
#         matrizes BoW, usadas pelo backend LSA.
#     ``config`` (``IATextoConfig``).
#     ``df_documentos`` (colunas ``Texto``/``Texto Processado``) e
#         ``dict_formas_associadas``: consumidos pelos backends
#         SentenceTransformer / Doc2Vec. Só documentos retidos pela
#         Etapa 03 — nunca ``bruto``/``processado``, que são segmentos.
#
# Saídas:
#     ``doc_vectors``, ``word_vectors``,
#     ``doc_vectors_reduzido``, ``embeddings_abordagem``,
#     ``embeddings_relatorio``, ``_embeddings_instance``.
class EmbedStage(Stage):
    inputs = {
        "nome_modelo",
        "config",
        "vocabulary",
        "count_vectors",
        "ohe_vectors",
        "tfidf_vectors",
        "df_documentos",
        "dict_formas_associadas",
        "kwargs_processar_texto",
    }
    outputs = {
        "doc_vectors",
        "word_vectors",
        "doc_vectors_reduzido",
        "vocabulario_modelo",
        "embeddings_abordagem",
        "embeddings_relatorio",
        "_embeddings_instance",
        "chave_representacao",
    }

    def run(self, ctx) -> Mapping[str, Any]:
        df_documentos = ctx["df_documentos"]
        result = embed_corpus(
            EmbedInput(
                nome_modelo=ctx["nome_modelo"],
                config=ctx["config"],
                vocabulary=ctx["vocabulary"],
                count_vectors=ctx["count_vectors"],
                ohe_vectors=ctx["ohe_vectors"],
                tfidf_vectors=ctx["tfidf_vectors"],
                processado=df_documentos[COLUNA_PROCESSADO],
                bruto=df_documentos[COLUNA_TEXTO],
                dict_formas_associadas=ctx["dict_formas_associadas"],
                kwargs_processar_texto=ctx["kwargs_processar_texto"],
                pasta_cache=pasta_cache_representacao(ctx.get("output_folder")),
            )
        )
        verificar_alinhamento(
            "embed",
            df_documentos=df_documentos,
            count_vectors=ctx["count_vectors"],
            doc_vectors=result.doc_vectors,
            doc_vectors_reduzido=result.doc_vectors_reduzido,
        )
        return {
            "doc_vectors": result.doc_vectors,
            "word_vectors": result.word_vectors,
            "doc_vectors_reduzido": result.doc_vectors_reduzido,
            "vocabulario_modelo": result.vocabulario_modelo,
            "embeddings_abordagem": result.embeddings_abordagem,
            "embeddings_relatorio": result.embeddings_relatorio,
            "_embeddings_instance": result.embeddings_instance,
            "chave_representacao": result.chave_representacao,
        }

    # Override de persist/load por causa do SentenceTransformer
    # (``_embeddings_instance.modelo``) que carrega refs CUDA + lambdas
    # — não picla. Anula antes do dump, reidrata na primeira leitura
    # via ``SentenceTransformer(nome_modelo)``.
    #
    # Conhecimento desse caso especial vive AQUI (perto do consumidor),
    # não num registry global de persistência.
    def persist(self, ctx, folder):
        emb = ctx.get("_embeddings_instance")
        backup = None
        elididos: dict[str, Any] = {}
        if emb is not None:
            if getattr(emb, "modelo", None) is not None and self._is_sentence_transformer(emb):
                backup = emb.modelo
                emb.modelo = None
            # Mesma razão do ModelStage.persist: com a raiz já posta, quem
            # ler um atributo elidido durante o dump o relê do disco.
            emb.__dict__["_artifacts_root"] = str(folder.parent)
            elididos = _elidir_atributos(emb)
        try:
            super().persist(ctx, folder)
        finally:
            if backup is not None:
                emb.modelo = backup
            if emb is not None:
                emb.__dict__.pop("_artifacts_elididos", None)
                emb.__dict__.update(elididos)
                # A instância VIVA também passa a saber de onde reler.
                # Sem isto, só um projeto reaberto conseguiria soltar os
                # atributos; a sessão que acabou de rodar o pipeline
                # ficaria com tudo preso na RAM até a eviction.
                emb.__dict__["_artifacts_root"] = str(folder.parent)

    def load(self, folder):
        outputs = dict(super().load(folder))
        emb = outputs.get("_embeddings_instance")
        if emb is not None:
            self._religar_instancia(emb, folder)
        return outputs

    # O restore lazy não passa por ``load`` — ele guarda um loader por
    # chave e só o dispara quando alguém lê. Para que a instância chegue
    # religada nesse caminho também, envolvemos o loader dela.
    def lazy_loaders(self, folder):
        loaders = dict(super().lazy_loaders(folder))
        original = loaders.get("_embeddings_instance")
        if original is None:
            return loaders

        def _carregar():
            emb = original()
            if emb is not None:
                self._religar_instancia(emb, folder)
            return emb

        loaders["_embeddings_instance"] = _carregar
        return loaders

    # Devolve à instância o que o ``persist`` tirou dela: a raiz dos
    # artifacts (de onde ``Embeddings.__getattr__`` relê os atributos
    # elididos) e o encoder, como proxy lazy.
    def _religar_instancia(self, emb, folder) -> None:
        emb.__dict__["_artifacts_root"] = str(folder.parent)
        if self._is_sentence_transformer(emb) and emb.__dict__.get("modelo") is None:
            # Reidratação lazy — só carrega quando alguém ler. Usa
            # closure capturando o nome do modelo que vem do
            # próprio _embeddings_instance (atributo ``nome_modelo``
            # persistido junto via joblib).
            nome = emb.__dict__.get("nome_modelo")
            if nome:
                truncate_dim = opcoes_sbert(emb.__dict__.get("config")).truncate_dim
                self._attach_lazy_sentence_transformer(emb, nome, truncate_dim)

    @staticmethod
    def _is_sentence_transformer(emb) -> bool:
        # Qualquer abordagem
        # fora de LSA/Doc2Vec é tratada como SentenceTransformer.
        abordagem = getattr(emb, "abordagem", "") or ""
        return abordagem.lower() not in {"lsa", "doc2vec"}

    @staticmethod
    def _attach_lazy_sentence_transformer(
        emb, nome_modelo: str, truncate_dim: int | None = None
    ) -> None:
        # Instala um proxy lazy em vez de carregar o SentenceTransformer
        # eagerly. O modelo real só é carregado quando alguém chamar
        # .encode(), .get_sentence_embedding_dimension() etc.
        # Acesso a emb.doc_vectors, emb.word_vectors etc. (atributos do
        # Embeddings, não do SentenceTransformer) não aciona o carregamento.
        emb.modelo = _LazySentenceTransformer(nome_modelo, truncate_dim)


__all__ = ["EmbedInput", "EmbedOutput", "EmbedStage", "embed_corpus"]
