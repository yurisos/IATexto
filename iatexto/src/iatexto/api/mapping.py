from __future__ import annotations
from iatexto.api.schemas import EmbedInput, FrontendState
from iatexto.config import IATextoConfig
from iatexto.termos import PADRAO_TERMO_PROCESSADO_TEXTO

# Adapter do estado do workbench React para ``IATextoConfig``.
#
# O front separa a Etapa 05 "Representação semântica" (state.embed) da
# Etapa 06 "Modelo de tópicos" (state.topics), e o mapping acompanha com
# dois appliers: facilita ver qual seção do wizard alimenta qual região da
# config do backend.
#
# Duas funções públicas:
#
# - :func:`frontend_state_to_config` — produz um ``IATextoConfig``
#   pronto para passar em ``Orchestrator.from_path(..., config=...)``.
# - :func:`derive_nome_modelo` — deriva a string ``nome_modelo``
#   (``"LSA_TFIDF"`` / nome de sentence-transformer / ``"Doc2Vec"``)
#   que ``EmbedStage`` usa para escolher o backend.


# --------------------------------------------------------------------- #
# Entry points de nível topo                                            #
# --------------------------------------------------------------------- #


# Traduz um snapshot ``FrontendState`` em um ``IATextoConfig`` fresco.
#
# A config retornada é independente do input — mutar uma não
# afeta a outra.
def frontend_state_to_config(state: FrontendState) -> IATextoConfig:
    cfg = IATextoConfig()
    _apply_load(cfg, state)
    _apply_unit_and_preproc(cfg, state)
    _apply_count_vectorizer(cfg, state)
    _apply_embed(cfg, state)
    _apply_topics(cfg, state)
    return cfg


# Nome da coluna que o usuário marcou como corpus na Etapa 01, ou
# ``None`` para deixar a detecção automática decidir. Público porque a
# camada HTTP também precisa dele para saber se a escolha mudou.
def text_column_from_state(state: FrontendState) -> str | None:
    return _find_variable_by_type(state, "texto")


# Todas as colunas marcadas como texto, na ordem da lista do wizard. A
# ordem dos textos empilhados é a da planilha, decidida no ``step1c``.
def text_columns_from_state(state: FrontendState) -> list[str]:
    variables = (state.metadata.variables if state.metadata else []) or []
    return [
        str(getattr(v, "column", None) or v.name)
        for v in variables
        if getattr(v, "type", None) == "texto"
    ]


# Retorna o nome da PRIMEIRA variável marcada com ``role`` em
# ``state.metadata.variables`` (temporal ativa série temporal,
# linguística define idioma, tópico ativa modelagem supervisionada,
# texto define a coluna de corpus).
def _find_variable_by_type(state: FrontendState, role: str) -> str | None:
    variables = (state.metadata.variables if state.metadata else []) or []
    for v in variables:
        if getattr(v, "type", None) == role:
            return str(getattr(v, "column", None) or v.name)
    return None


# Escolhe a string ``nome_modelo`` que o ``EmbedStage`` lê, a partir de
# ``state.embed.approach``.
#
# Para ``approach == "lsa"`` é um de ``LSA_TFIDF``, ``LSA_COUNT``,
# ``LSA_BIN`` baseado em ``embed.lsa_matrix``. Para ``approach ==
# "doc2vec"`` é ``"Doc2Vec"``. Para ``approach == "sbert"`` é
# ``embed.sbert_model`` (ou ``embed.sbert_custom`` quando
# ``sbert_model == "custom"``).
def derive_nome_modelo(embed: EmbedInput) -> str:
    if embed.approach == "lsa":
        suffix = {"tfidf": "TFIDF", "counts": "COUNT", "binary": "BIN"}[embed.lsa_matrix]
        return f"LSA_{suffix}"
    if embed.approach == "doc2vec":
        return "Doc2Vec"
    # SBERT
    if embed.sbert_model == "custom" and embed.sbert_custom:
        return embed.sbert_custom
    return embed.sbert_model


# Se a retenção do vectorize exclui os segmentos sem vocabulário da
# análise. Desligar só vale no SBERT, que codifica o texto original: no LSA
# o documento sem vocabulário vira o vetor zero e no Doc2Vec fica com a
# inicialização aleatória, sem representação alguma. O servidor não confia
# no front para isso. Público porque a invalidação (``jobs``) compara o
# valor EFETIVO: trocar de abordagem com o filtro desligado muda o conjunto
# de documentos e refaz desde o vectorize.
def filtro_de_vocabulario_ativo(state: FrontendState) -> bool:
    return state.preproc.only_valid_documents or state.embed.approach != "sbert"


# --------------------------------------------------------------------- #
# Appliers por seção                                                    #
# --------------------------------------------------------------------- #


# Aplica a escolha das colunas de corpus em ``cfg.load``: a primeira em
# ``coluna_texto`` e todas em ``colunas_texto``, que com duas ou mais
# empilha os textos no ``step1c``. ``None`` deixa a detecção automática
# decidir.
def _apply_load(cfg: IATextoConfig, state: FrontendState) -> None:
    cfg.load.coluna_texto = text_column_from_state(state)
    cfg.load.colunas_texto = text_columns_from_state(state)
    cfg.load.codigos_excluidos = _codigos_excluidos(state)
    cfg.load.nome_sem_codigo = state.corpus.no_code_name


# Códigos ``-*`` que o usuário excluiu na Etapa 01: os blocos deles não
# viram texto.
def _codigos_excluidos(state: FrontendState) -> list[str]:
    variables = (state.metadata.variables if state.metadata else []) or []
    return [
        str(v.column or v.name)
        for v in variables
        if getattr(v, "source", None) == "code" and v.type == "excluído"
    ]


# Estado da quebra de linha → (``segmentar_paragrafos``,
# ``quebra_linha_como_sentenca``).
_QUEBRA_DE_LINHA = {
    "ignore": (False, False),
    "sentence": (False, True),
    "paragraph": (True, False),
}

# Tratamento das sentenças curtas e longas: valor do front → do config.
_TRATAMENTO = {
    "merge": "fundir",
    "split": "partir",
    "exclude": "excluir",
    "keep": "manter",
}


# Campos de segmentação de ``cfg.preprocess`` a partir de ``state.unit``.
# Público porque a prévia da Etapa 02 segmenta com os mesmos parâmetros do
# pipeline. ``lineBreak`` ausente vale "fim de sentença", o padrão, também
# em projeto salvo antes do controle de três estados (sem compatibilidade
# antes do lançamento); ``segment_paragraphs`` não decide mais nada aqui.
def parametros_de_segmentacao(unit) -> dict:
    quebra = unit.line_break or "sentence"
    paragrafos, linha_e_sentenca = _QUEBRA_DE_LINHA[quebra]
    params = {
        **flags_de_limpeza(unit.cleaning),
        "segmentar_paragrafos": paragrafos,
        "quebra_linha_como_sentenca": linha_e_sentenca,
        "aplicar_janela_deslizante": bool(unit.apply_window),
        "sentencas_curtas": _TRATAMENTO[unit.short_sentences],
        "sentencas_longas": _TRATAMENTO[unit.long_sentences],
        "ocorrencias_minimas_sentenca": unit.sentence_min,
        "alvo_corte_sentenca": unit.sentence_cut_target,
        "ocorrencias_maximas_sentenca": unit.sentence_max,
    }
    if unit.apply_window:
        params["n_segmentos_por_janela"] = unit.window_size
        params["passos_janela_deslizante"] = unit.window_step
    return params


# As flags de limpeza da Etapa 02 (``state.unit.cleaning``) com os nomes de
# ``kwargs_processar_texto``. Quem reaplica a limpeza fora do pipeline (prévias,
# encoder) lê daqui.
def flags_de_limpeza(cleaning) -> dict[str, bool]:
    return {
        "remover_underlines": cleaning.underlines,
        "remover_links": cleaning.links,
        "remover_hashtags": cleaning.hashtags,
        "remover_referencias": cleaning.references,
        "emojis_como_conteudo": cleaning.emojis_as_content,
    }


# Mescla ``state.unit`` e ``state.preproc`` em ``cfg.preprocess``.
def _apply_unit_and_preproc(cfg: IATextoConfig, state: FrontendState) -> None:
    pre = state.preproc

    for campo, valor in parametros_de_segmentacao(state.unit).items():
        setattr(cfg.preprocess, campo, valor)

    cfg.preprocess.linguas = pre.stopwords_lang
    linguistica_var = _find_variable_by_type(state, "linguística")
    cfg.preprocess.coluna_lingua = linguistica_var or pre.language_column or None

    cfg.preprocess.remover_numeros = pre.remove_numbers

    cfg.preprocess.lowercase = pre.lowercase
    cfg.preprocess.remocao_acentos = pre.strip_diacritics
    cfg.preprocess.remocao_stopwords = pre.stopwords
    cfg.preprocess.stopwords_fontes = list(pre.stopwords_sources)
    cfg.preprocess.lematizacao = pre.lemmatize
    cfg.preprocess.lematizacao_fonte = pre.lemmatizer_source
    cfg.preprocess.stemizacao = pre.stemming
    cfg.preprocess.stemizacao_lingua = pre.stem_language or None
    cfg.preprocess.stopwords_adicionadas = list(pre.custom_stopwords or [])
    cfg.preprocess.stopwords_removidas = list(pre.custom_keepwords or [])
    cfg.preprocess.lemas_unificados = dict(pre.lemma_ties or {})


# Expõe knobs BoW + TF-IDF da etapa preproc.
#
# ``cv.lowercase`` é o MESMO toggle de ``cfg.preprocess.lowercase``, não um
# knob à parte: sem encaná-lo aqui o sklearn minusculizava o vocabulário do
# BoW/TF-IDF por conta própria, e quem desligava a minusculização recebia
# estatísticas de corpus minusculizado convivendo com um ``tokens_mapper``
# em caixa preservada.
def _apply_count_vectorizer(cfg: IATextoConfig, state: FrontendState) -> None:
    pre = state.preproc
    cv = cfg.preprocess.count_vectorizer
    cv.lowercase = pre.lowercase
    cv.min_df = pre.min_freq
    cv.max_features = pre.max_features if pre.max_features > 0 else None
    cv.ngram_range = (min(pre.ngram_min, pre.ngram_max), max(pre.ngram_min, pre.ngram_max))
    cv.max_df = pre.max_df
    cfg.preprocess.apenas_documentos_com_vocabulario = filtro_de_vocabulario_ativo(state)

    tfidf = cfg.preprocess.tfidf_vectorizer
    tfidf.norm = None if pre.tfidf_norm == "none" else pre.tfidf_norm
    tfidf.use_idf = pre.tfidf_use_idf
    tfidf.smooth_idf = pre.tfidf_smooth_idf
    tfidf.sublinear_tf = pre.tfidf_sublinear_tf

    cv.binary = pre.cv_binary
    cv.token_pattern = PADRAO_TERMO_PROCESSADO_TEXTO
    cv.encoding = pre.cv_encoding


# Aplica state.embed em
# ``cfg.topics.{umap, svd, doc2vec}``. Tudo que pesa pra rodar (encoder +
# UMAP) vem deste applier. Modificar campos AQUI invalida desde
# ``embed`` no pipeline (mapeado em ``defasagem.STATE_SECTION_INVALIDATES_FROM``).
def _apply_embed(cfg: IATextoConfig, state: FrontendState) -> None:
    embed = state.embed
    t = cfg.topics

    # Semente — broadcast para qualquer backend que aceite seed.
    t.umap.random_state = embed.random_seed
    t.svd.random_state = embed.random_seed
    t.doc2vec.seed = embed.random_seed

    # UMAP — sempre (independente da abordagem).
    t.umap.n_neighbors = embed.umap_n_neighbors
    t.umap.n_components = embed.umap_n_components
    t.umap.min_dist = embed.umap_min_dist
    t.umap.n_jobs = embed.umap_n_jobs
    # ``metric=cosine`` fica como default — não exposto no wizard.

    # SVD — só importa para approach=lsa, mas encanado sempre para
    # que trocar de approach no mesmo projeto pegue valores salvos.
    t.svd.n_components = embed.svd_n_components
    t.svd.n_iter = embed.svd_n_iter
    t.svd.algorithm = embed.svd_algorithm
    t.svd.peso_valores_singulares = embed.svd_singular_weight

    # SentenceTransformer — idem. Instrução e dimensão só valem para os
    # Qwen3-Embedding; o encoder decide pelo nome do modelo.
    t.sbert.instrucao = embed.sbert_instruction
    t.sbert.truncate_dim = embed.sbert_truncate_dim
    t.sbert.vetores_palavra = (
        "contextuais" if embed.sbert_word_vectors == "contextual" else "isolados"
    )

    # Doc2Vec — idem (encanado sempre).
    t.doc2vec.vector_size = embed.doc2vec_vector_size
    t.doc2vec.window = embed.doc2vec_window
    t.doc2vec.min_count = embed.doc2vec_min_count
    t.doc2vec.workers = embed.doc2vec_workers
    t.doc2vec.epochs = embed.doc2vec_epochs
    t.doc2vec.dm = embed.doc2vec_dm
    t.doc2vec.hs = embed.doc2vec_hs
    t.doc2vec.max_vocab_size = embed.doc2vec_max_vocab_size
    # dbow_words=1 e shrink_windows=False ficam internos, sem controle na tela.
    t.doc2vec.dbow_words = 1
    t.doc2vec.shrink_windows = False


# Aplica state.topics em
# ``cfg.topics.{modelo, hdbscan}``. Só clusterização e params de
# extração de tópico aqui. Mudar invalida só ``model``.
def _apply_topics(cfg: IATextoConfig, state: FrontendState) -> None:
    topics = state.topics
    t = cfg.topics

    # HDBSCAN — proxies em ModeloConfig + espelhamento em HDBSCANConfig
    # (mantém compat com consumers que leem de HDBSCANConfig).
    t.modelo.min_cluster_size = topics.min_cluster_size
    t.modelo.min_samples = topics.min_samples
    t.modelo.cluster_selection_method = topics.hdbscan_selection_method
    t.modelo.leaf_size = topics.leaf_size
    t.hdbscan.min_cluster_size = topics.min_cluster_size
    t.hdbscan.min_samples = topics.min_samples
    t.hdbscan.cluster_selection_method = topics.hdbscan_selection_method
    t.hdbscan.leaf_size = topics.leaf_size
    # Internals HDBSCAN — sem controle no wizard, mas mapeados.
    t.hdbscan.metric = topics.hdbscan_metric
    t.hdbscan.algorithm = topics.hdbscan_algorithm
    t.hdbscan.core_dist_n_jobs = topics.hdbscan_core_dist_n_jobs

    # Modelo: knobs comuns.
    t.modelo.top_n_words = topics.top_n_words
    t.modelo.max_palavras_chi2 = topics.max_palavras_chi2
    t.modelo.ponderar_idf = 1 if topics.ponderar_idf else 0
    t.modelo.fonte_rotulos = topics.fonte_rotulos

    # ``topicos_manuais``: no supervisionado, a variável marcada como
    # "tópico" em metadata. Nos outros métodos, ``None``.
    t.modelo.metodo_agrupamento = topics.metodo_agrupamento
    t.modelo.chd_n_classes = topics.chd_n_classes
    t.modelo.chd_mincl = topics.chd_mincl
    t.modelo.chd_criterio = topics.chd_criterio
    if topics.metodo_agrupamento == "supervisionado":
        topico_var = _find_variable_by_type(state, "tópico")
        t.modelo.topicos_manuais = topico_var or topics.topicos_manuais or None
    else:
        t.modelo.topicos_manuais = None


__all__ = [
    "derive_nome_modelo",
    "filtro_de_vocabulario_ativo",
    "frontend_state_to_config",
    "text_column_from_state",
]
