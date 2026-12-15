from __future__ import annotations
import contextlib
import math
import os
import time
from dataclasses import dataclass
from types import SimpleNamespace
from typing import Any, Literal
import numpy as np
import scipy.sparse as sp
import torch
from gensim.models import Doc2Vec
from gensim.models.callbacks import CallbackAny2Vec
from gensim.models.doc2vec import TaggedDocument
from numpy.typing import NDArray
from sentence_transformers import SentenceTransformer
from sklearn.decomposition import TruncatedSVD
from iatexto.config.components.embeddings import SentenceTransformerConfig
from iatexto.i18n import coded
from iatexto.progresso import anunciar, relatar
from iatexto.steps.preprocess.clean_regex import limpar_textos

# Substep 4a — Despacha pro backend correto e produz doc + word vectors.
#
# Seletor baseado em ``nome_modelo``:
#   - "Doc2Vec"       → backend gensim Doc2Vec
#   - "LSA_*"         → backend TruncatedSVD sobre BoW
#   - qualquer outro  → SentenceTransformer (nome HuggingFace)
#
# O teste antigo era ``len(nome_modelo) > 12``, que mandava para o LSA
# um nome HuggingFace curto.
#
# Todos os três backends estão inline neste arquivo. Eles só são
# consumidos por ``encode_corpus`` (este substep), então não precisam
# de visibilidade fora do step. Cada um lê os atributos do
# ``embeddings`` que precisa (count/ohe/tfidf vectors para LSA, corpus
# bruto/processado e vocabulário para Doc2Vec/SentenceTransformer).


# --------------------------------------------------------------------- #
# Tipo compartilhado pelos 3 backends                                    #
# --------------------------------------------------------------------- #


# Saída interna de cada backend.
#
# Attributes:
#     doc_vectors: matriz ``(n_documents, d)``.
#     word_vectors: matriz ``(|vocab|, d)`` no *mesmo* espaço de ``doc_vectors``.
#     modelo: o modelo do backend treinado (mantido para que o
#         ``Embeddings.relatorio`` consiga puxar metadados).
#     vocabulario_modelo: populado apenas pelo backend Doc2Vec, que
#         filtra o vocabulário para a interseção entre o vocabulário
#         do BoW e o índice do modelo gensim. ``None`` para os outros
#         backends.
#     n_documentos_em_pedacos: documentos longos codificados em mais de
#         um pedaço (média ponderada), só no SBERT/Qwen. ``None`` nos
#         outros backends.
#     dispositivo: onde o encoder rodou, só no SBERT/Qwen:
#         ``{"tipo": "gpu"|"cpu", "placa": nome|None, "motivo": "oom"|None}``.
@dataclass
class _BackendResult:
    doc_vectors: NDArray[Any]
    word_vectors: NDArray[Any]
    modelo: Any
    vocabulario_modelo: list[str] | None = None
    n_documentos_em_pedacos: int | None = None
    dispositivo: dict[str, str | None] | None = None


# --------------------------------------------------------------------- #
# Backend LSA — TruncatedSVD sobre uma matriz BoW                        #
# --------------------------------------------------------------------- #
#
# Ativado quando ``nome_modelo`` começa com ``"LSA_"``. O sufixo
# seleciona qual matriz BoW decompor:
#   - LSA_COUNT → vetores de count crus
#   - LSA_BIN   → vetores one-hot
#   - LSA_TFIDF → vetores TF-IDF
#
# ``modelo.components_.T`` dá os vetores de palavra no mesmo espaço
# latente dos documentos (SVD trata linhas e colunas simetricamente).


def _carregar_lsa(embeddings) -> _BackendResult:
    relatar("carregar")
    tipo_lsa = embeddings.nome_modelo[4:]
    bow_vectors = _select_bow_matrix(embeddings, tipo_lsa).astype("float32")

    # Guard: TruncatedSVD exige n_components < min(matrix.shape). O alvo
    # é rebaixado ao teto (vocabulário − 1 no caso comum), nunca recusado.
    min_shape = min(bow_vectors.shape)
    if min_shape <= embeddings.kwargs_svd["n_components"]:
        embeddings.kwargs_svd["n_components"] = max(1, min_shape - 1)
        print(
            f"O número de componentes foi redefinido para {embeddings.kwargs_svd['n_components']},"
            " evitando erros no treinamento do modelo LSA."
        )

    kwargs_svd = dict(embeddings.kwargs_svd)
    peso = float(kwargs_svd.pop("peso_valores_singulares", 1.0))
    modelo = TruncatedSVD(**kwargs_svd)
    relatar("documentos")
    doc_vectors = np.asarray(modelo.fit_transform(bow_vectors))
    word_vectors = np.asarray(modelo.components_.T)
    fator = _fator_valores_singulares(modelo.singular_values_, peso)

    return _BackendResult(
        doc_vectors=doc_vectors * fator,
        word_vectors=word_vectors * fator,
        modelo=modelo,
    )


# Fator por dimensão que leva os vetores do LSA clássico ao expoente ``peso``.
#
# O ``fit_transform`` devolve U·Σ, isto é, peso 1. Multiplicar por Σ^(p-1)
# dá U·Σ^p (Caron, 2001; Levy, Goldberg e Dagan, 2015: em semelhança entre
# palavras, p = 0,5 ou 0 rende melhor que 1). O mesmo fator vai para os
# termos: ``components_.T`` (V) é a projeção de um pseudodocumento de um
# termo só no espaço U·Σ, e a projeção dele em U·Σ^p é V·Σ^(p-1). Com p = 1
# o fator é 1 e nada muda. Valor singular nulo (posto deficiente) fica com
# fator 1 em vez de dividir por zero.
def _fator_valores_singulares(valores_singulares, peso: float) -> NDArray[np.floating]:
    sigma = np.asarray(valores_singulares, dtype=np.float64)
    seguro = np.where(sigma > 0, sigma, 1.0)
    return np.power(seguro, peso - 1.0).astype(np.float32)


def _select_bow_matrix(embeddings, tipo_lsa: str):
    if tipo_lsa == "COUNT":
        return embeddings.count_vectors
    if tipo_lsa == "BIN":
        return embeddings.ohe_vectors
    if tipo_lsa == "TFIDF":
        return embeddings.tfidf_vectors
    raise ValueError(f"Unknown LSA matrix type {tipo_lsa!r}. Use 'COUNT', 'BIN' or 'TFIDF'.")


# Núcleos lógicos da máquina, teto do paralelismo da Etapa 05.
def nucleos_da_maquina() -> int:
    return os.cpu_count() or 1


# Kwargs que o gensim de fato recebe. ``hs`` e ``negative`` são
# exclusivos: com ``hs=1`` e o ``negative=5`` padrão do gensim, o treino
# usava os dois ao mesmo tempo. ``workers`` é rebaixado aos núcleos desta
# máquina (projeto feito em máquina maior roda com o que há aqui).
def kwargs_doc2vec_efetivos(kwargs_doc2vec: dict[str, Any]) -> dict[str, Any]:
    kwargs = dict(kwargs_doc2vec)
    kwargs["negative"] = 0 if kwargs.get("hs") else 5
    kwargs["workers"] = max(1, min(int(kwargs.get("workers") or 1), nucleos_da_maquina()))
    return kwargs


# --------------------------------------------------------------------- #
# Backend Doc2Vec — gensim PV-DM / PV-DBOW                               #
# --------------------------------------------------------------------- #
#
# Treina um modelo PV-DM ou PV-DBOW fresco sobre o corpus
# *processado* (pós-tokenização). Doc vectors saem de ``modelo.dv``;
# word vectors vêm de ``modelo.wv`` para cada termo do vocabulário BoW,
# com os n-gramas compostos a partir das suas palavras.


def _carregar_doc2vec(embeddings) -> _BackendResult:
    relatar("carregar")
    tagged_docs = [TaggedDocument(doc.split(), [i]) for i, doc in enumerate(embeddings.processado)]
    kwargs = kwargs_doc2vec_efetivos(embeddings.kwargs_doc2vec)
    epocas = int(kwargs.get("epochs") or 0) or None
    relatar("documentos", 0, epocas)
    modelo = Doc2Vec(tagged_docs, callbacks=[_RelatoDeEpoca(epocas)], **kwargs)
    relatar("vocabulario")
    vocabulario_modelo, word_vectors = _word_vectors_doc2vec(modelo.wv, embeddings.vocabulario)
    return _BackendResult(
        doc_vectors=modelo.dv.vectors,
        word_vectors=word_vectors,
        modelo=parametros_doc2vec(modelo),
        vocabulario_modelo=vocabulario_modelo,
    )


# Parâmetros do treino que o relatório da etapa (4d) descreve.
_PARAMETROS_DOC2VEC = (
    "vector_size",
    "window",
    "min_count",
    "epochs",
    "dm",
    "hs",
    "negative",
    "max_vocab_size",
    "dbow_words",
    "shrink_windows",
)


# O que se guarda do Doc2Vec treinado: só os parâmetros. O modelo inteiro
# carrega uma segunda cópia dos vetores de documento, que já são artefato
# da etapa, e nada o consulta depois do treino. Aceita também um modelo
# inteiro lido de um projeto já gravado.
def parametros_doc2vec(modelo: Any) -> SimpleNamespace:
    return SimpleNamespace(**{nome: getattr(modelo, nome) for nome in _PARAMETROS_DOC2VEC})


# Relata cada época concluída do treino do Doc2Vec. O gensim chama o
# callback na thread que treina, entre as épocas, então é também ali que
# um pedido de interrupção para o treino.
class _RelatoDeEpoca(CallbackAny2Vec):
    def __init__(self, epocas: int | None) -> None:
        self.epocas = epocas
        self.feitas = 0

    def on_epoch_end(self, model) -> None:
        self.feitas += 1
        relatar("documentos", self.feitas, self.epocas)


# Termos do vocabulário BoW que têm vetor no espaço do Doc2Vec, e esses
# vetores, na ordem do vocabulário.
#
# O Doc2Vec só aprende vetor de palavra isolada, e o vocabulário do BoW
# pode trazer n-gramas. Antes a interseção simplesmente os perdia — com
# ``ngram_range`` em (1, 2) os bigramas sumiam do N-Simi e das redes, e em
# (2, 2) ela ficava vazia e o UMAP recebia uma matriz (0, dim): "Found
# array with 0 sample(s)". Ver ``_vetor_do_termo`` para a composição.
#
# Vocabulário sem termo nenhum com vetor ainda é possível (``min_count``
# do Doc2Vec acima da frequência de tudo), e aí o erro sai nomeado aqui em
# vez de estourar dentro do UMAP.
def _word_vectors_doc2vec(wv, vocabulario) -> tuple[list[str], NDArray[np.floating]]:
    termos: list[str] = []
    vetores: list[NDArray[np.floating]] = []
    for termo in vocabulario:
        vetor = _vetor_do_termo(wv, termo)
        if vetor is not None:
            termos.append(termo)
            vetores.append(vetor)
    if not termos:
        raise coded(RuntimeError, "doc2vecNoVectors")
    return termos, np.asarray(vetores, dtype=wv.vectors.dtype)


# Vetor de um termo no ``wv`` do Doc2Vec, ou ``None`` se não houver.
#
# N-grama recebe a MÉDIA dos vetores dos seus componentes: é a composição
# que o próprio PV-DM faz com as palavras de contexto, e põe "eugenia
# positivo" na direção de "eugenia" e "positivo" juntos. Exige TODOS os
# componentes no ``wv`` — um componente descartado pelo ``min_count``
# deixaria o n-grama representado só pela metade que sobrou, e com o nome
# da expressão inteira. Unigrama sai idêntico ao que sempre saiu.
def _vetor_do_termo(wv, termo) -> NDArray[np.floating] | None:
    partes = str(termo).split(" ")
    if not all(parte in wv.key_to_index for parte in partes):
        return None
    if len(partes) == 1:
        return wv.vectors[wv.key_to_index[partes[0]]]
    return np.mean([wv.vectors[wv.key_to_index[parte]] for parte in partes], axis=0)


# --------------------------------------------------------------------- #
# Backend SentenceTransformer — encoder HuggingFace                      #
# --------------------------------------------------------------------- #
#
# Ativado para qualquer ``nome_modelo`` fora de ``Doc2Vec`` e ``LSA_*``.
# Dois perfis, escolhidos pelo nome (``perfil_do_modelo``):
#
#   - ``sbert`` (clássico, janela de 128 tokens): documentos longos são
#     quebrados em pedaços de caractere sobrepostos, e o vetor do
#     documento é a média dos pedaços ponderada pelo tamanho de cada um.
#   - ``qwen3`` (Qwen3-Embedding, janela de 32k): o documento vai
#     inteiro até 8192 tokens; acima disso, pedaços de tokens com a
#     mesma média ponderada. Aceita instrução e dimensão Matryoshka.
#
# Vetores de palavra: ``contextuais`` (média dos vetores de documento
# ponderada pelo TF-IDF do termo) ou ``isolados`` (cada termo
# codificado sozinho; com lematização/stemming, média das formas de
# superfície observadas, consultando ``dict_formas_associadas``).

# 500 caracteres de português dão ~120 tokens no tokenizador dos SBERT
# multilíngues (4,2 caracteres/token medidos), dentro da janela de 128.
# Os 800 anteriores davam ~190 e o modelo truncava o fim sem aviso.
_SBERT_CHARS_POR_PEDACO = 500
_SBERT_SOBREPOSICAO = 200
# Teto do documento inteiro no Qwen: a atenção cresce com o quadrado do
# tamanho e em CPU 32k tokens estouram tempo e memória. Com pedaços desse
# tamanho a borda pesa pouco, daí a sobreposição curta.
_QWEN_TOKENS_POR_PEDACO = 8192
_QWEN_SOBREPOSICAO = 512

PerfilEncoder = Literal["sbert", "qwen3"]


# Perfil do encoder a partir do nome do modelo HuggingFace. Qualquer
# nome da família Qwen3-Embedding (0.6B, 4B, 8B, custom) ganha o perfil
# ``qwen3``; o resto é SBERT clássico.
def perfil_do_modelo(nome_modelo: str) -> PerfilEncoder:
    return "qwen3" if "qwen3-embedding" in str(nome_modelo).lower() else "sbert"


# Prefixo de instrução no formato do Qwen3-Embedding, ou ``None`` quando
# não há tarefa: campo vazio é ausência de prefixo, não um prefixo vazio.
def prompt_da_instrucao(instrucao: str | None) -> str | None:
    tarefa = (instrucao or "").strip()
    return f"Instruct: {tarefa}\nQuery:" if tarefa else None


# Opções do SentenceTransformer no config, tolerando config antigo
# (despicklado de antes do campo ``sbert`` existir).
def opcoes_sbert(config) -> SentenceTransformerConfig:
    topics = getattr(config, "topics", None)
    return getattr(topics, "sbert", None) or SentenceTransformerConfig()


# Carrega o encoder já com a dimensão e a janela do perfil. Fora do
# perfil ``qwen3`` a dimensão é ignorada: o SBERT clássico não foi
# treinado para truncamento.
#
# Sempre em float32. Sem o dtype explícito, o transformers usa o do
# ``config.json`` do modelo, e o Qwen3-Embedding viria em bfloat16: numa
# CPU sem bf16 nativo, ~7× mais lento (2.018 s × 266 s para 500
# documentos), e com vetores que dependem de como
# cada máquina emula o bf16.
#
# ``device=None`` deixa o sentence-transformers escolher (a GPU, se o
# torch carregado for CUDA e houver placa); ``"cpu"`` força a CPU.
def carregar_encoder(
    nome_modelo: str, truncate_dim: int | None = None, device: str | None = None
) -> SentenceTransformer:
    if device != "cpu" and torch.cuda.is_available():
        configurar_gpu_deterministica()
    qwen = perfil_do_modelo(nome_modelo) == "qwen3"
    kwargs = {"truncate_dim": truncate_dim} if qwen and truncate_dim else {}
    modelo = SentenceTransformer(
        nome_modelo, device=device, model_kwargs={"dtype": torch.float32}, **kwargs
    )
    if qwen:
        modelo.max_seq_length = _QWEN_TOKENS_POR_PEDACO
    return modelo


# Modo determinístico da GPU: sem TF32 (contas em fp32 de verdade),
# algoritmos determinísticos e o espaço de trabalho fixo do cuBLAS. A env
# só vale antes de o cuBLAS criar seu handle, por isso isto roda antes de
# qualquer conta na placa (aqui e no teste da aba Processamento). Custo
# medido de 0 a 10%, e duas execuções dão vetores idênticos bit a bit.
def configurar_gpu_deterministica() -> None:
    os.environ.setdefault("CUBLAS_WORKSPACE_CONFIG", ":4096:8")
    torch.backends.cuda.matmul.allow_tf32 = False
    torch.backends.cudnn.allow_tf32 = False
    torch.backends.cudnn.benchmark = False
    torch.use_deterministic_algorithms(True, warn_only=True)


# Onde o encoder está, no formato do relatório e da tela da Etapa 05.
# ``motivo`` diz por que rodou na CPU quando havia GPU (``"oom"``).
def _dispositivo(modelo, motivo: str | None = None) -> dict[str, str | None]:
    device = torch.device(modelo.device)
    if device.type == "cuda":
        return {"tipo": "gpu", "placa": torch.cuda.get_device_name(device), "motivo": None}
    return {"tipo": "cpu", "placa": None, "motivo": motivo}


# Codifica com o encoder escolhido. Se a GPU falhar, ao carregar o modelo
# ou num lote, refaz tudo na CPU em vez de falhar, e o dispositivo declara
# o motivo (``_motivo_para_cpu``). Cobre a falta de memória num lote de
# documentos longos e a placa que passa no teste da aba Processamento mas
# não roda algum kernel do modelo. A GPU é liberada fora do ``except``,
# quando a exceção já não segura o modelo.
def _carregar_sentence_transformer(embeddings) -> _BackendResult:
    nome_modelo = str(embeddings.nome_modelo)
    opcoes = opcoes_sbert(embeddings.config)
    try:
        modelo = _carregar_e_anunciar(nome_modelo, opcoes.truncate_dim)
        return _codificar_com_encoder(embeddings, modelo, opcoes)
    except RuntimeError as exc:
        motivo = _motivo_para_cpu(exc)
        if motivo is None:
            raise
        print(f"[embed] GPU falhou ({type(exc).__name__}: {exc}): refazendo a representação na CPU", flush=True)
    modelo = None
    _liberar_gpu()
    modelo = _carregar_e_anunciar(nome_modelo, opcoes.truncate_dim, device="cpu", motivo=motivo)
    return _codificar_com_encoder(embeddings, modelo, opcoes, motivo=motivo)


# Motivo para refazer na CPU, ou ``None`` quando o erro não é da GPU.
# Sem memória vira ``"oom"``; outro erro de CUDA vira ``"falha"``: o
# ``AcceleratorError`` sempre, e um ``RuntimeError`` genérico (o cuBLAS e
# o cuDNN avisam assim) só com GPU disponível. Na CPU, um erro comum sobe
# direto, sem rodar a etapa duas vezes.
def _motivo_para_cpu(exc: RuntimeError) -> str | None:
    if isinstance(exc, torch.cuda.OutOfMemoryError):
        return "oom"
    if isinstance(exc, torch.AcceleratorError) or torch.cuda.is_available():
        return "falha"
    return None


# Devolve à placa a memória do modelo descartado. Depois de um erro de
# CUDA o contexto pode ter ficado inutilizável e até isto falhar; a CPU
# não depende dele, então a falha é ignorada.
def _liberar_gpu() -> None:
    with contextlib.suppress(RuntimeError):
        torch.cuda.empty_cache()


# Carrega o encoder e anuncia o dispositivo para a tela de execução.
def _carregar_e_anunciar(
    nome_modelo: str, truncate_dim: int | None, device: str | None = None, motivo: str | None = None
) -> SentenceTransformer:
    relatar("carregar")
    inicio = time.time()
    modelo = carregar_encoder(nome_modelo, truncate_dim, device)
    anunciar("dispositivo", _dispositivo(modelo, motivo))
    print(
        f"[embed] SentenceTransformer carregado em {time.time() - inicio:.1f}s"
        f" | device: {modelo.device} | dtype: {modelo.dtype}"
        f" | perfil: {perfil_do_modelo(nome_modelo)}",
        flush=True,
    )
    return modelo


# Documentos (pelo perfil do modelo) e vocabulário com um encoder carregado.
# O encoder lê um texto INTERMEDIÁRIO: o original com a limpeza do substep
# 2b (links, #hashtags, @citações, underlines), sem nada do nível de termo.
# Sem ela, o que a Etapa 03 manda remover seguia inteiro no espaço
# semântico, e um corpus de rede social agrupava por formato, não conteúdo.
def _codificar_com_encoder(
    embeddings, modelo, opcoes: SentenceTransformerConfig, motivo: str | None = None
) -> _BackendResult:
    docs = limpar_textos(embeddings.bruto, embeddings.kwargs_processar_texto)
    relatar("documentos")
    inicio = time.time()
    if perfil_do_modelo(str(embeddings.nome_modelo)) == "qwen3":
        doc_vectors, em_pedacos = _encode_documents_qwen(docs, modelo, prompt_da_instrucao(opcoes.instrucao))
    else:
        doc_vectors, em_pedacos = _encode_documents(docs, modelo)
    print(
        f"[embed] encode docs concluído em {time.time() - inicio:.1f}s"
        f" | n_docs={len(docs)}, dim={doc_vectors.shape[1]}",
        flush=True,
    )
    return _BackendResult(
        doc_vectors=doc_vectors,
        word_vectors=_word_vectors_sentence_transformer(
            embeddings, modelo, doc_vectors, opcoes.vetores_palavra
        ),
        modelo=modelo,
        n_documentos_em_pedacos=em_pedacos,
        dispositivo=_dispositivo(modelo, motivo),
    )


# Vetores do vocabulário no modo escolhido. A instrução nunca entra aqui:
# ela descreve a tarefa sobre documentos, não sobre termos soltos.
#
# No modo isolado, o termo é codificado pelas formas que o texto de fato
# traz. Antes isso só valia com lematização ou stemização ligadas, e a
# remoção de acentos ou a correção do usuário sozinhas mandavam ao encoder
# o token ("acao") em vez da palavra ("ação"). Quando token e forma
# coincidem, a média de uma forma só é o próprio vetor dela.
def _word_vectors_sentence_transformer(
    embeddings, modelo, doc_vectors: NDArray[np.floating], modo: str
) -> NDArray[np.floating]:
    relatar("vocabulario")
    if modo == "contextuais":
        return _word_vectors_contextuais(embeddings.tfidf_vectors, doc_vectors)
    return _encode_vocabulary_weighted(
        embeddings.vocabulario, embeddings.dict_formas_associadas, modelo
    )


# Vetor de cada termo como a média dos vetores de documento ponderada pelo
# TF-IDF do termo em cada documento: v_w = Σ tfidf(w,d)·v_d / Σ tfidf(w,d).
#
# Os documentos entram em L2: com vetores brutos, um documento de norma
# maior puxaria a média sem ser mais relevante para o termo (MiniLM e
# distiluse não normalizam a saída). A L2 final do termo é a da Etapa 05
# (step4b). O termo herda o espaço dos documentos (inclusive a instrução
# do Qwen), e bigrama e lema não precisam de tratamento à parte: todo
# termo do vocabulário tem coluna na matriz. Coluna sem peso nenhum
# (termo ausente dos documentos retidos) fica com o vetor zero em vez de
# dividir por zero.
def _word_vectors_contextuais(
    tfidf_vectors, doc_vectors: NDArray[np.floating]
) -> NDArray[np.floating]:
    tfidf = sp.csr_matrix(tfidf_vectors)
    somas = np.asarray(tfidf.sum(axis=0)).ravel()
    normas = np.linalg.norm(doc_vectors, axis=1, keepdims=True)
    unitarios = doc_vectors / np.where(normas > 0, normas, 1).astype(doc_vectors.dtype)
    ponderados = np.asarray(tfidf.T @ unitarios)
    divisores = np.where(somas > 0, somas, 1.0)
    return (ponderados / divisores[:, None]).astype(doc_vectors.dtype)


# Codifica documentos no perfil SBERT, dividindo os longos em pedaços de
# caractere sobrepostos. Devolve também quantos documentos foram em mais
# de um pedaço, para o relatório descrever a estratégia.
def _encode_documents(
    documentos: list[str],
    modelo: SentenceTransformer,
    max_chars_por_chunk: int = _SBERT_CHARS_POR_PEDACO,
    sobreposicao: int = _SBERT_SOBREPOSICAO,
) -> tuple[NDArray[np.floating], int]:
    idx_doc: list[int] = []
    pedacos: list[str] = []
    for i, doc in enumerate(documentos):
        partes = (
            [doc]
            if len(doc) <= max_chars_por_chunk
            else _chunk_long_doc(doc, max_chars_por_chunk, sobreposicao)
        )
        idx_doc.extend([i] * len(partes))
        pedacos.extend(partes)
    vetores = _encode_em_lotes(modelo, pedacos, "documentos")
    pesos = [max(len(p), 1) for p in pedacos]
    return _media_por_documento(idx_doc, vetores, pesos, len(documentos)), _em_pedacos(idx_doc)


# Quantos relatos de progresso cada codificação faz, no máximo.
_PASSOS_DE_PROGRESSO = 100


# Codifica ``textos`` em lotes próprios para relatar o progresso da
# ``fase`` entre um lote e outro, devolvendo os vetores na ordem de
# ``textos``. O progresso conta caracteres, não textos: o encoder ordena
# do mais longo para o mais curto, e contar textos daria uma estimativa
# de tempo pessimista no começo.
#
# Os lotes seguem a mesma ordenação por tamanho do ``encode`` e têm um
# múltiplo do ``batch_size`` dele, então os batches são os mesmos de uma
# chamada única e os vetores não mudam.
def _encode_em_lotes(
    modelo: SentenceTransformer, textos: list[str], fase: str, **kwargs: Any
) -> NDArray[np.floating]:
    if not textos:
        return np.asarray(modelo.encode(textos, show_progress_bar=False, **kwargs))
    batch = int(kwargs.get("batch_size", 32))
    tamanho = batch * max(1, math.ceil(len(textos) / _PASSOS_DE_PROGRESSO / batch))
    ordem = np.argsort([-len(t) for t in textos], kind="stable")
    total = max(sum(len(t) for t in textos), 1)
    feito = 0
    relatar(fase, feito, total)
    partes = []
    for inicio in range(0, len(textos), tamanho):
        lote = [textos[i] for i in ordem[inicio : inicio + tamanho]]
        partes.append(np.asarray(modelo.encode(lote, show_progress_bar=False, **kwargs)))
        feito += sum(len(t) for t in lote)
        relatar(fase, min(feito, total), total)
    vetores = np.concatenate(partes)
    saida = np.empty_like(vetores)
    saida[ordem] = vetores
    return saida


# Pedaços de ``max_chars_por_chunk`` caracteres com passo
# ``max_chars - sobreposicao``. Para no primeiro pedaço que alcança o fim
# do documento: um pedaço a mais só repetiria o final e daria peso dobrado
# a ele. Pedaço vazio após o ``strip`` (só espaços) é descartado.
def _chunk_long_doc(doc: str, max_chars_por_chunk: int, sobreposicao: int) -> list[str]:
    passo = max_chars_por_chunk - sobreposicao
    pedacos: list[str] = []
    inicio = 0
    while True:
        pedaco = doc[inicio : inicio + max_chars_por_chunk].strip()
        if pedaco:
            pedacos.append(pedaco)
        if inicio + max_chars_por_chunk >= len(doc):
            break
        inicio += passo
    return pedacos or [doc]


# Quantos documentos aparecem em mais de um pedaço na lista de índices.
def _em_pedacos(idx_doc: list[int]) -> int:
    return int((np.bincount(np.asarray(idx_doc, dtype=np.int64)) > 1).sum()) if idx_doc else 0


# Codifica documentos no perfil Qwen3: inteiros até o teto de tokens,
# pedaços de tokens sobrepostos acima dele. O teto desconta os tokens do
# prefixo de instrução e os especiais, que dividem a mesma janela. Devolve
# também quantos documentos foram em mais de um pedaço.
def _encode_documents_qwen(
    documentos: list[str], modelo: SentenceTransformer, prompt: str | None
) -> tuple[NDArray[np.floating], int]:
    tokenizer = modelo.tokenizer
    reserva = len(tokenizer(prompt or "", add_special_tokens=True)["input_ids"]) + 1
    limite = _QWEN_TOKENS_POR_PEDACO - reserva
    idx_doc: list[int] = []
    pedacos: list[str] = []
    pesos: list[int] = []
    for i, doc in enumerate(documentos):
        for pedaco, n_tokens in _pedacos_por_token(doc, tokenizer, limite, _QWEN_SOBREPOSICAO):
            idx_doc.append(i)
            pedacos.append(pedaco)
            pesos.append(n_tokens)
    vetores = _encode_em_lotes(modelo, pedacos, "documentos", prompt=prompt)
    return _media_por_documento(idx_doc, vetores, pesos, len(documentos)), _em_pedacos(idx_doc)


# Pedaços de até ``limite`` tokens (com ``sobreposicao`` tokens entre
# vizinhos) e o tamanho de cada um. O corte é feito no texto original
# pelos offsets do tokenizer, sem decodificar tokens de volta. ``verbose``
# desligado: passar do limite do modelo aqui é esperado, não um erro.
def _pedacos_por_token(
    doc: str, tokenizer, limite: int, sobreposicao: int
) -> list[tuple[str, int]]:
    offsets = tokenizer(doc, add_special_tokens=False, return_offsets_mapping=True, verbose=False)[
        "offset_mapping"
    ]
    n = len(offsets)
    if n <= limite:
        return [(doc, max(n, 1))]
    pedacos: list[tuple[str, int]] = []
    inicio = 0
    while True:
        fim = min(inicio + limite, n)
        pedacos.append((doc[offsets[inicio][0] : offsets[fim - 1][1]], fim - inicio))
        if fim == n:
            return pedacos
        inicio += limite - sobreposicao


# Um vetor por documento: média dos vetores dos seus pedaços ponderada
# pelo tamanho de cada pedaço. Sem a ponderação, o resto curto do fim de
# um documento valia tanto quanto um pedaço cheio. Preserva a precisão do
# encoder (float32): a média promoveria para float64 e dobraria a matriz
# sem acrescentar informação.
def _media_por_documento(
    idx_doc: list[int], vetores, pesos: list[int], n_docs: int
) -> NDArray[np.floating]:
    vetores = np.asarray(vetores)
    por_doc: dict[int, list[int]] = {}
    for pos, idx in enumerate(idx_doc):
        por_doc.setdefault(idx, []).append(pos)
    pesos_arr = np.asarray(pesos, dtype=np.float64)
    saida = np.empty((n_docs, vetores.shape[1]), dtype=vetores.dtype)
    for i in range(n_docs):
        posicoes = por_doc[i]
        saida[i] = np.average(vetores[posicoes], axis=0, weights=pesos_arr[posicoes])
    return saida


# Codifica cada lema como média ponderada por contagem de formas de superfície.
#
# Bigramas (ex.: "banco central") vêm do CountVectorizer com ngram_range=(1,2)
# e NÃO estão em dict_formas_associadas, que é construído sobre unigramas no
# pré-processamento. Para esses tokens, codifica a expressão diretamente.
#
# Otimização: coleta todas as formas a codificar e faz um único encode em lote,
# depois redistribui os resultados por palavra mantendo a mesma lógica de pesos.
def _encode_vocabulary_weighted(
    vocabulario: list[str],
    dict_formas_associadas: dict[str, dict[str, int]],
    modelo: SentenceTransformer,
) -> NDArray[np.floating]:
    # Passo 1: monta mapeamento palavra → formas selecionadas + índices lookup
    palavra_para_formas: dict[str, list[tuple[str, int]]] = {}
    todas_formas: list[str] = []
    indices_lookup: dict[str, int] = {}

    idx_forma = 0
    for palavra in vocabulario:
        formas_associadas = dict_formas_associadas.get(palavra)
        if not formas_associadas:
            # Bigrama ou token sem formas de superfície mapeadas
            palavra_para_formas[palavra] = [(palavra, 1)]
            if palavra not in indices_lookup:
                indices_lookup[palavra] = idx_forma
                todas_formas.append(palavra)
                idx_forma += 1
            continue

        # Prefere até cinco formas com count > 2; caso contrário cai
        # para as duas mais frequentes independentemente da contagem.
        com_peso = {k: v for k, v in formas_associadas.items() if v > 2}
        if com_peso:
            top = dict(sorted(com_peso.items(), key=lambda item: item[1], reverse=True)[:5])
        else:
            top = dict(
                sorted(formas_associadas.items(), key=lambda item: item[1], reverse=True)[:2]
            )

        palavra_para_formas[palavra] = list(top.items())

        # Coleta formas para encode em lote
        for forma in top:
            if forma not in indices_lookup:
                indices_lookup[forma] = idx_forma
                todas_formas.append(forma)
                idx_forma += 1

    # Passo 2: uma única chamada ao modelo com todas as formas
    todos_vetores_encoded = _encode_em_lotes(modelo, todas_formas, "vocabulario")

    # Passo 3: reconstrói word_vectors com mesma ponderação original
    word_vectors: list[NDArray[np.floating]] = []
    for palavra in vocabulario:
        formas_e_pesos = palavra_para_formas[palavra]
        vetores: list[NDArray[np.floating]] = []
        pesos: list[int] = []
        for forma, count in formas_e_pesos:
            idx = indices_lookup[forma]
            vetores.append(todos_vetores_encoded[idx])
            pesos.append(count)

        word_vectors.append(np.average(vetores, axis=0, weights=pesos))

    # Mesma razão de ``_encode_documents``, e aqui o upcast era certo:
    # ``np.average`` com pesos inteiros promove para float64 sempre. Como
    # ``normalize_doc_and_word_vectors`` concatena doc e word antes de
    # normalizar, esse float64 contaminava também os vetores de
    # documento, que tinham saído do encoder em float32.
    return np.asarray(word_vectors, dtype=todos_vetores_encoded.dtype)


# --------------------------------------------------------------------- #
# Dispatcher                                                            #
# --------------------------------------------------------------------- #


@dataclass
class EncodeResult:
    abordagem: str  # "LSA" | "Doc2Vec" | "SentenceTransformer"
    doc_vectors: Any
    word_vectors: Any
    modelo: Any  # backend model fitted
    vocabulario_modelo: Any  # apenas Doc2Vec popula; None nos outros
    n_documentos_em_pedacos: int | None = None  # apenas SBERT/Qwen
    dispositivo: dict[str, str | None] | None = None  # apenas SBERT/Qwen


def encode_corpus(embeddings) -> EncodeResult:
    nome_modelo = embeddings.nome_modelo
    if nome_modelo is None:
        raise ValueError("nome_modelo must be set before encode_corpus")

    if nome_modelo == "Doc2Vec":
        abordagem = "Doc2Vec"
        result = _carregar_doc2vec(embeddings)
    elif nome_modelo.startswith("LSA_"):
        abordagem = "LSA"
        result = _carregar_lsa(embeddings)
    else:
        abordagem = "SentenceTransformer"
        result = _carregar_sentence_transformer(embeddings)

    return EncodeResult(
        abordagem=abordagem,
        doc_vectors=result.doc_vectors,
        word_vectors=result.word_vectors,
        modelo=result.modelo,
        vocabulario_modelo=result.vocabulario_modelo,
        n_documentos_em_pedacos=result.n_documentos_em_pedacos,
        dispositivo=result.dispositivo,
    )


# Expostos para os testes per-backend (test_embeddings_backends).
__all__ = [
    "EncodeResult",
    "PerfilEncoder",
    "_carregar_doc2vec",
    "_carregar_lsa",
    "_carregar_sentence_transformer",
    "carregar_encoder",
    "encode_corpus",
    "opcoes_sbert",
    "perfil_do_modelo",
    "prompt_da_instrucao",
]
