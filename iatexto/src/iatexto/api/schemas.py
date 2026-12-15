from __future__ import annotations
import re
from datetime import datetime
from typing import Annotated, Any, Literal
from pydantic import (
    AfterValidator,
    BaseModel,
    ConfigDict,
    Field,
    field_validator,
    model_validator,
)

# Schemas pydantic para a API HTTP do IATexto.
#
# O modelo ``FrontendState`` é o formato canônico de transporte que o
# workbench React (``iatexto-frontend/state.jsx``) envia em toda
# mutação de job. Cada passo do wizard mapeia para um submodelo:
#
#     Etapa 01 — Banco de dados          → ``CorpusInput``, ``MetadataInput``
#     Etapa 02 — Preparação do texto   → ``UnitInput``
#     Etapa 03 — Pré-processamento     → ``PreprocInput``
#     Etapa 04 — Estatísticas lexicais → ``LexicalInput`` (só exibição)
#     Etapa 05 — Representação         → ``EmbedInput``
#     Etapa 06 — Modelagem de tópicos  → ``TopicsInput``
#     Etapa 07 — Refinamento           → ``RefineInput``
#     Etapa 08 — Resultados            → ``ResultsInput``
#
# O mapeamento de ``FrontendState`` para ``IATextoConfig`` está em
# :mod:`iatexto.api.mapping`; este arquivo apenas define o formato de
# entrada e os envelopes de saída que a API retorna.
#
# Cada modelo usa ``extra="forbid"`` para que um erro de digitação em
# um payload do frontend falhe rápido com 422 em vez de ser
# silenciosamente descartado.


# --------------------------------------------------------------------- #
# Inputs por step                                                       #
# --------------------------------------------------------------------- #


class _StrictModel(BaseModel):
    model_config = ConfigDict(extra="forbid", validate_assignment=True)


# Seção do estado cujos números fora da faixa são trazidos para dentro dela
# em vez de recusados. Projeto salvo com uma faixa mais larga que a atual
# (ou valor digitado fora dela) reabre com o valor na ponta da faixa, sem
# 422. Espelha ``apertarNaFaixa`` do front.
class _ApertadoModel(_StrictModel):
    @model_validator(mode="before")
    @classmethod
    def _apertar_na_faixa(cls, data: Any) -> Any:
        if not isinstance(data, dict):
            return data
        dados = dict(data)
        for nome, campo in cls.model_fields.items():
            chave = campo.alias if campo.alias in dados else nome
            valor = dados.get(chave)
            if isinstance(valor, bool) or not isinstance(valor, (int, float)):
                continue
            for limite in campo.metadata:
                piso, teto = getattr(limite, "ge", None), getattr(limite, "le", None)
                if piso is not None and valor < piso:
                    valor = piso
                if teto is not None and valor > teto:
                    valor = teto
            dados[chave] = valor
        return dados


# Uma entrada de arquivo na lista do React. Cosmético — os bytes
# efetivos chegam pelo endpoint multipart ``/corpus``. ``path`` é o caminho
# de origem no disco, que o Electron conhece e o botão de recarregar da
# Etapa 01 relê; fica vazio no navegador e em projetos anteriores.
class CorpusFile(_StrictModel):
    name: str
    size: float = Field(ge=0, description="Tamanho em MB.")
    words: int = Field(ge=0)
    lang: str = Field(default="pt", description="ISO 639-1.")
    ext: str
    path: str | None = None


# O formato de data que a detecção identificou numa coluna (catálogo de
# ``iatexto.datas``): o id (nulo se nenhum
# lê), quantos valores não vazios ele lê de quantos, até três exemplos dos
# não lidos, a ambiguidade dia/mês (com a alternativa) e a falta de ano.
class DateFormatDetection(_StrictModel):
    formato: str | None = None
    lidos: int = 0
    total: int = 0
    nao_lidos: list[str] = Field(default_factory=list)
    ambiguo: bool = False
    alternativa: str | None = None
    sem_ano: bool = False


class SpreadsheetMeta(_StrictModel):
    filename: str
    rows: int = Field(ge=0)
    # Nome de ORIGEM da coluna que virou corpus. Nullable porque o front
    # o preenche a partir de ``text_column_source``, que fica ``None``
    # enquanto nenhum load rodou — e um PATCH rejeitado por validação
    # falharia em silêncio, já que o wizard só loga erros de PATCH.
    text_column: str | None = Field(alias="textColumn", default=None)
    detected_cols: list[str] = Field(alias="detectedCols", default_factory=list)
    # Quantas modalidades cada coluna de contexto tem, contadas uma vez
    # no upload. Alimenta o aviso da Etapa 01 sobre tipar como categórica
    # uma coluna que é identificador. Fica aqui, no estado do projeto, em
    # vez de ser recontado: num projeto reaberto ``raw_df`` está em
    # parquet, e recontar custaria uma leitura por abertura de tela.
    modalities: dict[str, int] = Field(default_factory=dict)
    # Formato de data detectado por coluna de contexto, no upload. A Etapa
    # 01 o mostra sob a coluna tipada como temporal; guardado aqui pelo
    # mesmo motivo das modalidades.
    date_formats: dict[str, DateFormatDetection] = Field(alias="dateFormats", default_factory=dict)
    # Fontes de texto do upload (colunas de origem ou códigos de tema), na
    # ordem do arquivo. O front as guarda aqui para a Etapa 01 marcar as
    # variáveis de texto antes de o status do projeto chegar.
    text_columns: list[str] | None = Field(alias="textColumns", default=None)
    text_codes: list[str] | None = Field(alias="textCodes", default=None)


class CorpusInput(_StrictModel):
    mode: Literal["files", "spreadsheet"] = "files"
    files: list[CorpusFile] = Field(default_factory=list)
    spreadsheet_meta: SpreadsheetMeta | None = Field(alias="spreadsheetMeta", default=None)
    completed: bool = False
    # Nome da fonte dos blocos sem ``-*`` de um corpus do IRaMuTeQ, no
    # idioma da interface do upload. Fica fixo no projeto: é o nome da
    # variável e da binária, e trocar de idioma não o renomeia.
    no_code_name: str | None = Field(alias="noCodeName", default=None)


# Tipos de variável de contexto. Todas as
# variáveis são categóricas no fundo; o ``type`` aqui não classifica
# o conteúdo, classifica o **papel** da variável no pipeline:
#
#   - ``"categórica"`` — variável de contexto comum (default). Entra
#     em χ² + AFC + painel.
#   - ``"descritiva"`` — variável que descreve o documento sem ser
#     testada: identificador, protocolo, município, nota de rodapé.
#     Fica em ``metadados_df`` (logo aparece na linha de metadados do
#     documento, no filtro do leitor e no export) mas é descartada por
#     χ² e AFC. Existe porque tipar como categórica inundaria o teste,
#     e remover a variável apagaria a informação de TODA parte,
#     inclusive da leitura.
#   - ``"temporal"``   — coluna de data; ativa série temporal sem
#     o usuário precisar escolher de novo em /export/report.
#   - ``"linguística"`` — coluna de idioma; alimenta o roteamento
#     multilíngue em pré-processamento (lemmatização + stopwords).
#   - ``"tópico"``     — coluna de tópicos pré-definidos; ativa a
#     modelagem supervisionada (``topicos_manuais``).
#   - ``"texto"``      — coluna que carrega o corpus; sobrepõe a
#     detecção automática de ``normalize``. Diferente dos
#     demais, sai de ``metadados_df``: vira o próprio texto analisado.
#     Pode haver mais de uma por projeto.
#
# ``_LEGACY_TYPE_MAPPING`` converte ``"numérica"``, valor que não consta
# entre os papéis, para que projetos que o trazem reabram sem erro.
# ``"texto"`` não pode entrar no mapa: o validator roda ``mode="before"`` e
# o coagiria antes do ``Literal`` ver, e o papel nunca teria efeito.
_LEGACY_TYPE_MAPPING = {
    "numérica": "categórica",
}


class MetadataVariable(_StrictModel):
    name: str
    # Nome original da coluna no CSV; ``None`` = mesmo que ``name``.
    # Permite que o usuário renomeie a variável no wizard sem perder o
    # vínculo com a coluna do DataFrame.
    column: str | None = None
    # "excluído" só vale para código ``-*`` do IRaMuTeQ: os blocos dele não
    # viram texto. Uma coluna de planilha sai da análise sendo removida.
    type: Literal[
        "categórica", "descritiva", "temporal", "linguística", "tópico", "texto", "excluído"
    ] = "categórica"
    # De onde vem a variável: ``"code"`` para um código ``-*`` do IRaMuTeQ,
    # que não tem valor bruto e por isso só pode ser texto ou excluído.
    # ``None`` para coluna do arquivo.
    source: Literal["code"] | None = None

    @field_validator("type", mode="before")
    @classmethod
    def _coerce_legacy_types(cls, value: object) -> object:
        # Roda ANTES do Literal validar. Sem essa coerção, projetos com um
        # tipo do mapa explodiriam com ValidationError ao reabrir.
        if isinstance(value, str) and value in _LEGACY_TYPE_MAPPING:
            return _LEGACY_TYPE_MAPPING[value]
        return value


class MetadataInput(_StrictModel):
    variables: list[MetadataVariable] = Field(default_factory=list)
    completed: bool = False
    # Teto de caracteres do rótulo de metadado — vale tanto para o nome
    # da variável quanto para cada categoria dela. O corte acontece uma
    # vez, sobre ``metadados_df``, e é injetivo por construção: duas
    # categorias distintas nunca viram o mesmo rótulo. Ver
    # ``api.internal.metadata_labels``.
    max_chars_rotulo: int = Field(default=40, ge=12, le=200)


# O que a limpeza tira do texto antes de qualquer representação. Ficava
# em ``preproc.removals``, junto com os números; os números são decisão de
# contagem de palavras e ficaram na Etapa 03 (``preproc.remove_numbers``).
class CleaningInput(_StrictModel):
    underlines: bool = True
    links: bool = True
    hashtags: bool = False
    references: bool = True
    emojis_as_content: bool = Field(alias="emojisAsContent", default=False)


# Dois toggles independentes de segmentação.
#
# Segmentação por parágrafo e sliding-window podem rodar juntas: primeiro
# segmentar por parágrafos, depois deslizar uma janela sobre cada
# parágrafo. Por isso são duas flags, e não modos exclusivos.
# ``granularity`` (``text``/``paragraph``/``sentence``/``window``) é aceito
# na entrada por retrocompatibilidade com projetos salvos, e o validator o
# traduz para as duas flags.
class UnitInput(_StrictModel):
    segment_paragraphs: bool = Field(alias="segmentParagraphs", default=True)
    apply_window: bool = Field(alias="applyWindow", default=False)
    window_size: int = Field(alias="windowSize", default=3, ge=1, le=10)
    window_step: int = Field(alias="windowStep", default=3, ge=1, le=10)
    # ``line_break`` ausente vale "sentence"
    # (``mapping.parametros_de_segmentacao``).
    line_break: Literal["ignore", "sentence", "paragraph"] | None = Field(alias="lineBreak", default=None)
    short_sentences: Literal["merge", "exclude", "keep"] = Field(alias="shortSentences", default="merge")
    long_sentences: Literal["split", "exclude", "keep"] = Field(alias="longSentences", default="split")
    sentence_min: int = Field(alias="sentenceMin", default=3, ge=1, le=100)
    sentence_cut_target: int = Field(alias="sentenceCutTarget", default=30, ge=1, le=1000)
    sentence_max: int = Field(alias="sentenceMax", default=60, ge=2, le=2000)
    # Limpeza do texto (Etapa 02 · Preparação do texto). Vale para todas as
    # representações e para a medida da segmentação, por isso mora aqui e
    # mudá-la invalida desde a segmentação.
    cleaning: CleaningInput = Field(default_factory=CleaningInput)
    # Enum aceito só na entrada, para ler payloads de projetos antigos.
    # Os validators pydantic abaixo o traduzem para as duas flags antes que
    # a camada de mapeamento as leia; novos payloads não devem enviar esse campo.
    granularity: Literal["text", "paragraph", "sentence", "window"] | None = None
    completed: bool = False

    def model_post_init(self, __context: Any) -> None:
        # Traduz o enum ``granularity`` para as duas flags apenas quando
        # elas não foram fornecidas. Não há como detectar facilmente
        # "explicitamente passado" aqui sem ``model_fields_set``; o default
        # (paragraph) tem a mesma intenção do default do enum, então manter os
        # dois em sincronia é aceitável.
        if self.granularity is None:
            return
        # IMPORTANTE: mutação via ``self.__dict__[k] = v`` em vez de
        # ``self.k = v`` é intencional. ``_StrictModel`` define
        # ``validate_assignment=True`` (então escritas diretas em atributos
        # re-executam validators); durante a validação o pydantic v2 também
        # dispara novamente ``model_post_init``. Isso faria esse método
        # entrar em loop no momento em que um campo fosse tocado. Escritas
        # diretas no dict ignoram __setattr__ completamente, mutam o modelo
        # in place e pulam tanto a revalidação quanto a chamada recursiva
        # de post_init. Seguro aqui porque os valores atribuídos já foram
        # pré-validados manualmente (booleans / ints pequenos no intervalo
        # legal).
        if self.granularity == "text":
            self.__dict__["segment_paragraphs"] = False
            self.__dict__["apply_window"] = False
        elif self.granularity == "paragraph":
            # Quem decide o parágrafo é ``line_break``: sem ele, o enum
            # cairia em "fim de sentença" e perderia a segmentação.
            self.__dict__["segment_paragraphs"] = True
            self.__dict__["apply_window"] = False
            if self.line_break is None:
                self.__dict__["line_break"] = "paragraph"
        elif self.granularity == "sentence":
            # "sentence" equivale a uma sliding-window de 1 sentença.
            self.__dict__["segment_paragraphs"] = False
            self.__dict__["apply_window"] = True
            self.__dict__["window_size"] = 1
            self.__dict__["window_step"] = 1
        elif self.granularity == "window":
            self.__dict__["segment_paragraphs"] = False
            self.__dict__["apply_window"] = True
        # Remove o enum do estado canônico para que serializações
        # subsequentes parem de propagá-lo.
        self.__dict__["granularity"] = None


class PreprocInput(_StrictModel):
    lowercase: bool = True
    # Só número solto sai (``covid19`` e ``mp3`` ficam).
    remove_numbers: bool = Field(alias="removeNumbers", default=True)
    strip_diacritics: bool = Field(alias="stripDiacritics", default=False)
    stopwords: bool = True
    # Era um ``Literal`` de 6 idiomas, que era o gate real da lista (o
    # ``<select>`` do front só refletia esse enum). Agora é qualquer código
    # ISO 639-1, validado pelo mesmo formato de duas letras que
    # ``_resolver_linguas`` já exige na coluna linguística; a cobertura real
    # por idioma o front descobre em ``GET /languages``.
    stopwords_lang: str = Field(alias="stopwordsLang", default="", pattern=r"^$|^[a-z]{2}$")
    # Fontes das listas, unidas entre si para cada idioma. Campo ausente cai
    # no default ``["iatexto"]``; lista vazia é escolha explícita de nenhuma
    # fonte, e aí só as ``custom_stopwords`` são removidas.
    stopwords_sources: list[Literal["iatexto", "iramuteq", "iso", "spacy"]] = Field(
        alias="stopwordsSources", default_factory=lambda: ["iatexto"]
    )
    language_column: str = Field(alias="languageColumn", default="")
    custom_stopwords: list[str] = Field(alias="customStopwords", default_factory=list)
    # Palavras a MANTER mesmo quando aparecem na lista de stopwords do
    # idioma. Serve para resgatar termos
    # específicos do domínio (``"cento, grupo, verdade, ..."``).
    # Espelha o padrão de chips de ``customStopwords`` mas na direção
    # oposta.
    custom_keepwords: list[str] = Field(alias="customKeepwords", default_factory=list)
    lemmatize: bool = True
    # Uma fonte só, ao contrário de ``stopwords_sources``, que são unidas:
    # dois dicionários discordariam sobre o lema do mesmo token. ``outro`` usa
    # o dicionário enviado no projeto — o caminho é resolvido pelo servidor, o
    # wizard nunca manda caminho de arquivo.
    lemmatizer_source: Literal["iramuteq", "simplemma", "outro"] = Field(
        alias="lemmatizerSource", default="iramuteq"
    )
    stemming: bool = False
    # Idioma do Snowball quando o corpus NÃO tem idioma definido — o mesmo
    # formato de código ISO de ``stopwords_lang``. Ignorado quando o corpus
    # já sabe seu idioma (a Etapa 03 escreve neste campo com o toggle
    # desabilitado nesse caso, mas o servidor não confia no front: é o
    # backend que decide se usa este valor, olhando ``linguas_utilizadas``).
    stem_language: str = Field(alias="stemLanguage", default="", pattern=r"^$|^[a-z]{2}$")
    # Decisões do usuário para as formas cujo token efetivo diverge entre os
    # idiomas do corpus. Só os DESVIOS do default: forma ausente significa
    # "desconsiderar", que é a política padrão. Fica no state (e não num
    # arquivo do projeto, como o dicionário de lemas) porque assim a
    # invalidação do preprocess vem de graça pelo ``compute_invalidation_anchor``
    # — e reabrir o modal sem mudar nada não invalida coisa alguma.
    lemma_ties: dict[str, str] = Field(alias="lemmaTies", default_factory=dict)
    min_freq: int = Field(alias="minFreq", default=3, ge=1, le=20)
    # Exposto a partir de ``CountVectorizerConfig``.
    # ``max_features = 0`` na UI significa "sem limite" (mapeado para None).
    max_features: int = Field(alias="maxFeatures", default=10000, ge=0, le=200000)
    # Intervalo de n-gramas do ``CountVectorizer``. ``(1, 1)`` — o padrão —
    # conta só unigramas; ``(2, 2)`` só bigramas; ``(1, 2)`` os dois. O par
    # é ORDENADO no applier (ver ``_apply_count_vectorizer``): mínimo acima
    # do máximo é escorregão de UI, e devolver 422 aqui deixaria a Etapa 03
    # intransitável até o usuário adivinhar qual dos dois sliders mexer.
    ngram_min: int = Field(alias="ngramMin", default=1, ge=1, le=5)
    ngram_max: int = Field(alias="ngramMax", default=1, ge=1, le=5)
    # Limite superior de document-frequency. ``1.0`` (default) mantém
    # tudo; ``0.95`` remove palavras presentes em >95% dos documentos
    # (limpeza típica de antivocabulário para corpora ruidosos).
    max_df: float = Field(alias="maxDf", default=1.0, gt=0.0, le=1.0)
    # Exclui os segmentos sem termo do vocabulário da análise. Desligar só
    # vale na abordagem SBERT, a única que representa o documento pelo texto
    # original; nas outras o servidor mantém o filtro ligado (ver
    # ``mapping.filtro_de_vocabulario_ativo``).
    only_valid_documents: bool = Field(alias="onlyValidDocuments", default=True)
    # TfidfVectorizerConfig (usado pelas estatísticas lexicais E pelo
    # backend de embedding LSA_TFIDF).
    tfidf_norm: Literal["l1", "l2", "none"] = Field(alias="tfidfNorm", default="l2")
    tfidf_use_idf: bool = Field(alias="tfidfUseIdf", default=True)
    tfidf_smooth_idf: bool = Field(alias="tfidfSmoothIdf", default=True)
    tfidf_sublinear_tf: bool = Field(alias="tfidfSublinearTf", default=False)
    # Demais knobs de CountVectorizerConfig. ``binary`` é
    # forçado a True para o backend LSA_BIN; o toggle permanece
    # informativo para os demais caminhos. ``encoding`` é a dica de encoding
    # da origem passada ao scikit-learn (raramente importa). O padrão de
    # termo não é campo: sai da regra única (``iatexto.termos``).
    cv_binary: bool = Field(alias="cvBinary", default=False)
    cv_encoding: Literal["utf-8", "latin-1", "cp1252", "ascii"] = Field(
        alias="cvEncoding", default="utf-8"
    )
    completed: bool = False

    # A fonte dos dicionários do IRaMuTeQ chamava-se ``iatexto`` até a
    # correção de crédito. Projeto salvo antes disso ainda manda a chave
    # antiga, e recusá-la travaria a Etapa 03 de quem só reabriu o projeto.
    @field_validator("lemmatizer_source", mode="before")
    @classmethod
    def _aceita_chave_legada(cls, valor):
        return "iramuteq" if valor == "iatexto" else valor

    # A palavra com símbolo entre letras é sempre um termo só. Projeto salvo
    # com ``keepInnerSymbols`` ainda manda o campo, e o ``extra="forbid"``
    # travaria a reabertura; o valor é ignorado, mesmo desligado.
    @model_validator(mode="before")
    @classmethod
    def _simbolos_internos_legados(cls, data: Any) -> Any:
        if not isinstance(data, dict):
            return data
        return {k: v for k, v in data.items() if k not in ("keepInnerSymbols", "keep_inner_symbols")}


class LexicalInput(_StrictModel):
    metric: Literal["freq", "tfidf", "specificity"] = "tfidf"
    top_n: int = Field(alias="topN", default=40, ge=10, le=200)
    completed: bool = False


# Etapa 05 "Representação semântica".
# Tudo que pesa pra rodar (encoder + UMAP + normalização) vive aqui.
# Modificar campos AQUI invalida desde ``embed`` no pipeline; mudanças
# em ``TopicsInput`` invalidam só ``model``.
class EmbedInput(_ApertadoModel):
    approach: Literal["sbert", "doc2vec", "lsa"] = "sbert"
    # SBERT — modelo escolhido. Quando ``approach == "sbert"`` e
    # ``sbert_model == "custom"``, usa ``sbert_custom`` (string livre
    # validada apenas pelo runtime do sentence-transformers).
    sbert_model: str = Field(
        alias="sbertModel",
        default="paraphrase-multilingual-MiniLM-L12-v2",
    )
    sbert_custom: str = Field(alias="sbertCustom", default="")
    # Tarefa da instrução dos modelos Qwen3-Embedding. Vazio = nenhum
    # prefixo; o formato ``Instruct: ...`` é montado no encoder.
    sbert_instruction: str = Field(alias="sbertInstruction", default="", max_length=2000)
    # Dimensão Matryoshka dos Qwen3-Embedding. ``None`` = completa.
    sbert_truncate_dim: Literal[64, 128, 256, 512, 1024] | None = Field(
        alias="sbertTruncateDim", default=None
    )
    # Como o SBERT/Qwen gera os vetores de palavra. Projeto salvo antes da
    # opção existir segue ``isolated`` (ver ``_vetores_de_palavra_legados``).
    sbert_word_vectors: Literal["isolated", "contextual"] = Field(
        alias="sbertWordVectors", default="contextual"
    )
    # Doc2Vec — relevante apenas quando ``approach == "doc2vec"``.
    doc2vec_vector_size: int = Field(alias="doc2vecVectorSize", default=100, ge=10, le=500)
    doc2vec_window: int = Field(alias="doc2vecWindow", default=3, ge=1, le=20)
    doc2vec_min_count: int = Field(alias="doc2vecMinCount", default=5, ge=3, le=100)
    # Sem ``le``: o teto são os núcleos da máquina que roda, aplicado na
    # execução (``kwargs_doc2vec_efetivos``).
    doc2vec_workers: int = Field(alias="doc2vecWorkers", default=1, ge=1)
    doc2vec_epochs: int = Field(alias="doc2vecEpochs", default=40, ge=10, le=200)
    doc2vec_dm: int = Field(alias="doc2vecDm", default=0, ge=0, le=1)
    doc2vec_hs: int = Field(alias="doc2vecHs", default=0, ge=0, le=1)
    # ``None`` é o máximo: sem teto, o Doc2Vec guarda o vocabulário inteiro.
    # Um número vira ``max_vocab_size`` do gensim, que poda DURANTE a
    # leitura do corpus — por isso o "máximo" não pode ser o tamanho do
    # vocabulário da análise: o texto que o Doc2Vec lê tem mais formas
    # distintas que ele, e a poda derrubaria palavras da análise.
    doc2vec_max_vocab_size: int | None = Field(
        alias="doc2vecMaxVocabSize", default=None, ge=100
    )
    # LSA / SVD — relevante apenas quando ``approach == "lsa"``. O teto
    # dinâmico (vocabulário − 1) vale na execução (``_carregar_lsa``).
    lsa_matrix: Literal["tfidf", "counts", "binary"] = Field(alias="lsaMatrix", default="tfidf")
    svd_n_components: int = Field(alias="svdNComponents", default=100, ge=10, le=500)
    svd_n_iter: int = Field(alias="svdNIter", default=20, ge=1, le=200)
    svd_algorithm: Literal["randomized", "arpack"] = Field(
        alias="svdAlgorithm", default="randomized"
    )
    # Expoente dos valores singulares nos vetores do LSA. O default 1 é o
    # que o LSA sempre fez: state antigo sem o campo cai nele e o retrato
    # em ``meta.json`` também, sem defasar embeddings já calculados.
    svd_singular_weight: float = Field(
        alias="svdSingularWeight", default=1.0, ge=0.0, le=1.0
    )
    # UMAP — sempre visível, qualquer abordagem. Tetos dinâmicos
    # (dimensões da origem − 1, núcleos da máquina) valem na execução
    # (``reduce_with_umap``, ``_kwargs_efetivos``).
    umap_n_neighbors: int = Field(alias="umapNNeighbors", default=15, ge=2, le=100)
    umap_n_components: int = Field(alias="umapNComponents", default=20, ge=3, le=100)
    umap_min_dist: float = Field(alias="umapMinDist", default=0.0, ge=0.0, le=1.0)
    umap_n_jobs: int = Field(alias="umapNJobs", default=1, ge=1)
    # Semente global — propagada para Doc2Vec, SVD e UMAP onde aplicável.
    random_seed: int = Field(alias="randomSeed", default=42)
    completed: bool = False

    # State sem o campo é de antes dos vetores contextuais, que eram
    # sempre isolados. Sem isto, reabrir o projeto trocaria o método em
    # silêncio e defasaria os embeddings. O retrato em ``meta.json`` passa
    # pelo mesmo caminho, então os dois lados da comparação concordam.
    #
    # ``normalization`` não é campo: a L2 é fixa na Etapa 05, base da
    # geometria semântica. Projeto salvo com ele ainda o manda, e o
    # ``extra="forbid"`` travaria a reabertura.
    @model_validator(mode="before")
    @classmethod
    def _vetores_de_palavra_legados(cls, data: Any) -> Any:
        if not isinstance(data, dict):
            return data
        dados = {k: v for k, v in data.items() if k != "normalization"}
        if not {"sbertWordVectors", "sbert_word_vectors"} & dados.keys():
            dados["sbertWordVectors"] = "isolated"
        return dados


# Etapa 06 "Modelo de tópicos". Apenas
# clusterização + params de extração de tópico. Mudar aqui invalida
# só ``model``; embeddings ficam em cache.
class TopicsInput(_ApertadoModel):
    # Método de agrupamento. ``supervisionado`` usa a variável tipo
    # "tópico" definida em Banco de Dados; ``chd`` é a classificação de
    # Reinert sobre a matriz binária da Etapa 03.
    metodo_agrupamento: Literal["hdbscan", "chd", "supervisionado"] = Field(
        alias="metodoAgrupamento", default="hdbscan"
    )
    topicos_manuais: str = Field(alias="topicosManuais", default="")
    # CHD: classes terminais da primeira fase,
    # mínimo por classe (0 = automático) e
    # critério da próxima divisão.
    chd_n_classes: int = Field(alias="chdNClasses", default=10, ge=2, le=100)
    chd_mincl: int = Field(alias="chdMincl", default=0, ge=0)
    chd_criterio: Literal["tamanho", "heterogeneidade"] = Field(
        alias="chdCriterio", default="tamanho"
    )
    # HDBSCAN — clusterização. Piso (0,1% dos documentos, nunca < 3) e teto
    # (25%) dependem do corpus: valem na tela, não aqui.
    min_cluster_size: int = Field(alias="minClusterSize", default=15, ge=3)
    # Flag de tela: enquanto true, o wizard ajusta ``min_cluster_size`` a
    # 1% dos documentos. False por default para que projetos anteriores
    # mantenham o valor que tinham. Não entra na defasagem.
    min_cluster_size_auto: bool = Field(alias="minClusterSizeAuto", default=False)
    # Teto real = min(min_cluster_size, 100): ver ``_min_samples_no_teto``.
    min_samples: int = Field(alias="minSamples", default=3, ge=3, le=100)
    hdbscan_selection_method: Literal["eom", "leaf"] = Field(
        alias="hdbscanSelectionMethod", default="eom"
    )
    leaf_size: int = Field(alias="leafSize", default=15, ge=1, le=100)
    # Comuns aos dois caminhos.
    top_n_words: int = Field(alias="topNWords", default=10, ge=3, le=30)
    max_palavras_chi2: int = Field(alias="maxPalavrasChi2", default=100, ge=10, le=500)
    ponderar_idf: bool = Field(alias="ponderarIdf", default=False)
    # Vocabulário dos rótulos automáticos. Trocado pela rota
    # ``PUT /topics/label-source``, que o aplica no modelo vivo; fica
    # fora da defasagem (``defasagem._CAMPOS_IGNORADOS``).
    fonte_rotulos: Literal["ntfidf", "nsimi", "chi2"] = Field(
        alias="fonteRotulos", default="ntfidf"
    )
    # Internals HDBSCAN: lidos pelo mapping.py, sem controle na UI.
    hdbscan_metric: Literal["euclidean", "manhattan", "chebyshev", "minkowski"] = Field(
        alias="hdbscanMetric", default="euclidean"
    )
    hdbscan_algorithm: Literal[
        "best",
        "generic",
        "prims_kdtree",
        "prims_balltree",
        "boruvka_kdtree",
        "boruvka_balltree",
    ] = Field(alias="hdbscanAlgorithm", default="best")
    hdbscan_core_dist_n_jobs: int = Field(alias="hdbscanCoreDistNJobs", default=-1, ge=-1, le=64)
    completed: bool = False

    # Projeto salvo antes da troca de nome ainda manda as chaves antigas,
    # e o ``extra="forbid"`` travaria a reabertura. Só renomeia. O C-TF-IDF
    # saiu dos rótulos: quem o tinha escolhido volta ao N-TF-IDF, senão o
    # ``Literal`` recusaria o projeto.
    @model_validator(mode="before")
    @classmethod
    def _chaves_legadas(cls, data: Any) -> Any:
        if not isinstance(data, dict):
            return data
        dados = dict(data)
        for antiga, nova in _CHAVES_LEGADAS_TOPICS.items():
            if antiga in dados:
                valor = dados.pop(antiga)
                dados.setdefault(nova, valor)
        for antiga in ("usarBertopic", "usar_bertopic"):
            if antiga in dados:
                dados.pop(antiga)
        for chave in ("fonteRotulos", "fonte_rotulos"):
            if dados.get(chave) == "ctfidf":
                dados[chave] = "ntfidf"
        if "supervised" in dados:
            supervisionado = dados.pop("supervised")
            dados.setdefault("metodoAgrupamento", "supervisionado" if supervisionado else "hdbscan")
        for morta in _CHAVES_MORTAS_TOPICS:
            dados.pop(morta, None)
        return dados

    # ``min_samples`` acima de ``min_cluster_size`` não tem sentido no
    # HDBSCAN: é rebaixado, como a tela faz ao baixar o outro slider.
    @model_validator(mode="after")
    def _min_samples_no_teto(self) -> TopicsInput:
        if self.min_samples > self.min_cluster_size:
            self.__dict__["min_samples"] = max(3, self.min_cluster_size)
        return self


# Campos que saíram do estado (a janela e o tipo das redes de palavras vão
# por rota na Etapa 08; o dendrograma por c-TF-IDF não tinha controle na
# interface e saiu com a geometria semântica). Projeto salvo antes ainda
# os traz.
_CHAVES_MORTAS_TOPICS = (
    "tipoRede",
    "tipo_rede",
    "janelaContextoRede",
    "janela_contexto_rede",
    "hierarquiaCtfidf",
    "hierarquia_ctfidf",
)

_CHAVES_LEGADAS_TOPICS = {
    "penalizarPalavrasFrequentes": "ponderarIdf",
    "penalizar_palavras_frequentes": "ponderarIdf",
}


# Hiperparâmetros de NMF (Non-negative Matrix Factorization).
#
# Sem consumidor no runtime e sem controle na UI: os campos existem para
# que configurações salvas com eles sejam lidas.
class NmfInput(_StrictModel):
    n_components: int = Field(alias="nComponents", default=10, ge=1, le=500)
    init: Literal["nndsvd", "nndsvda", "nndsvdar", "random"] = Field(default="nndsvd")
    solver: Literal["cd", "mu"] = Field(default="cd")
    beta_loss: Literal["frobenius", "kullback-leibler", "itakura-saito"] = Field(
        alias="betaLoss", default="frobenius"
    )
    tol: float = Field(default=1e-4, gt=0.0, le=1.0)
    max_iter: int = Field(alias="maxIter", default=200, ge=1, le=10000)
    alpha: float = Field(default=0.0, ge=0.0, le=10.0)
    l1_ratio: float = Field(alias="l1Ratio", default=0.0, ge=0.0, le=1.0)


class ResultsInput(_StrictModel):
    primary_viz: str = Field(alias="primaryViz", default="network")
    completed: bool = False

    # ``afc`` e ``redeTopicos`` não são campos; projeto salvo com eles ainda
    # os traz.
    @model_validator(mode="before")
    @classmethod
    def _secoes_mortas(cls, data: Any) -> Any:
        if not isinstance(data, dict):
            return data
        return {k: v for k, v in data.items() if k not in ("afc", "redeTopicos", "rede_topicos")}


# Estado de UI local do wizard para a Etapa 07 (Refinamento).
#
# Os valores aqui NÃO são mapeados para ``IATextoConfig`` — eles
# dirigem os endpoints POST /refine/* individualmente. São carregados
# no estado do wizard apenas para que o frontend persista os últimos
# thresholds tentados entre recargas.
class RefineInput(_ApertadoModel):
    # τ da realocação de outliers. ``None`` até o usuário escolher: a aba
    # parte da referência da prévia (p20 dos classificados).
    outlier_threshold: float | None = Field(alias="outlierThreshold", default=None, ge=0.0, le=1.0)
    fusion_mode: Literal["dendro", "distance", "n_topics", "manual"] = Field(
        alias="fusionMode", default="dendro"
    )
    fusion_distance: float = Field(alias="fusionDistance", default=0.5, ge=0.0)
    fusion_n_topics: int = Field(alias="fusionNTopics", default=8, ge=2)
    labels: dict[int, str] = Field(default_factory=dict)
    completed: bool = False


# Vocabulários internos da coerência, na ordem da tela.
FONTES_INTERNAS = ("ntfidf", "nsimi", "chi2")

# Conjunto de tópicos externos importado: ``ext:`` + o id gerado na
# importação (``external_sets.novo_id``).
_FONTE_EXTERNA = re.compile(r"^ext:[a-z0-9]{6,}$")


# Uma fonte da coerência: um dos vocabulários internos ou um conjunto
# externo. Fica ``str`` porque os externos não são enumeráveis.
def _fonte_valida(valor: str) -> str:
    if valor in FONTES_INTERNAS or _FONTE_EXTERNA.match(valor):
        return valor
    raise ValueError(f"unknown coherence source: {valor!r}")


# A fonte do estado de UI, que aceita também ``"*"`` (Todos).
def _fonte_ou_todos(valor: str) -> str:
    return valor if valor == "*" else _fonte_valida(valor)


FonteCoerencia = Annotated[str, AfterValidator(_fonte_valida)]
FonteOuTodos = Annotated[str, AfterValidator(_fonte_ou_todos)]


# Estado de UI da avaliação de coerência (Etapa 06) — a fonte, a métrica
# e o top n da última rodada disparada.
#
# Seção própria de propósito: ``topics`` está em
# ``STATE_SECTION_INVALIDATES_FROM`` (defasagem.py), então guardar estes
# campos lá faria trocar o seletor apagar o modelo que se quer avaliar.
# Como ``refine`` e ``results``, esta seção não invalida stage nenhum.
class CoherenceInput(_ApertadoModel):
    # ``"*"`` = Todos/Todas: o wizard percorre as combinações, uma
    # requisição por célula. Só estado de UI — cada rodada segue chegando
    # como um POST /coherence comum, com fonte e métrica concretas.
    fonte: FonteOuTodos = "ntfidf"
    metrica: Literal["c_v", "c_npmi", "c_uci", "u_mass", "*"] = "c_v"
    top_n: int = Field(alias="topN", default=5, ge=2, le=30)
    # Janela de contexto das métricas de janela deslizante. ``0`` = usar o
    # padrão do gensim para cada métrica (c_v 110, c_uci/c_npmi 10);
    # qualquer outro valor sobrescreve os três. ``u_mass`` ignora.
    janela: int = Field(default=0, ge=0, le=200)
    # Curva por N: uma série pré-definida (``curta``, 3 a 10, o padrão;
    # ``longa``, 5 · 10 · 15 · 20, de Lau e Baldwin, 2016) ou um N avulso
    # por "Avaliar", que acumula pontos. ``curva_serie`` é o campo de antes
    # do seletor, que projetos salvos ainda trazem: a tela o lê quando falta
    # ``curva_modo`` (desligado vira avulso). Por isso ``curva_modo`` não tem
    # padrão aqui: preenchê-lo apagaria a escolha antiga.
    curva_modo: Literal["curta", "longa", "avulso"] | None = Field(alias="curvaModo", default=None)
    curva_serie: bool | None = Field(alias="curvaSerie", default=None)
    curva_top_n: int = Field(alias="curvaTopN", default=5, ge=2, le=30)

    # Projeto salvo antes de Todos/Todas manda ``completo``, e o
    # ``extra="forbid"`` travaria a reabertura: ligado vira os dois ``"*"``.
    @model_validator(mode="before")
    @classmethod
    def _completo_legado(cls, data: Any) -> Any:
        if not isinstance(data, dict) or "completo" not in data:
            return data
        dados = dict(data)
        if dados.pop("completo"):
            dados["fonte"] = dados["metrica"] = "*"
        return dados


# Snapshot do estado do workbench React, exatamente como
# ``DEFAULT_PROJECT_STATE`` o produz em ``state.jsx``.
class FrontendState(_StrictModel):
    corpus: CorpusInput = Field(default_factory=CorpusInput)
    metadata: MetadataInput = Field(default_factory=MetadataInput)
    unit: UnitInput = Field(default_factory=UnitInput)
    preproc: PreprocInput = Field(default_factory=PreprocInput)
    lexical: LexicalInput = Field(default_factory=LexicalInput)
    # A Etapa 05 "Representação semântica" tem seção própria. Modificar
    # campos aqui invalida desde ``embed``.
    embed: EmbedInput = Field(default_factory=EmbedInput)
    topics: TopicsInput = Field(default_factory=TopicsInput)
    refine: RefineInput = Field(default_factory=RefineInput)
    coherence: CoherenceInput = Field(default_factory=CoherenceInput)
    # Os seletores da Etapa 08 são independentes dos da Etapa 06: com um
    # estado só, mexer no top n de uma tela deixaria o formulário da
    # outra em desacordo com a matriz que ela mostra, e o clique seguinte
    # zeraria essa matriz sem o usuário ter pedido.
    #
    # ``None`` = a tela nunca foi usada, e o formulário dela herda os
    # valores da Etapa 06 para as duas começarem iguais. A primeira
    # edição ou avaliação materializa a seção, e daí em diante ela é
    # independente de verdade.
    coherence_final: CoherenceInput | None = Field(alias="coherenceFinal", default=None)
    results: ResultsInput = Field(default_factory=ResultsInput)
    # Configurações de UI da tela de resultados — geradas pelo frontend,
    # ignoradas pelo pipeline. Persistidas aqui para sobreviver à
    # navegação entre etapas e ao fechamento do app.
    #
    # ``viz_configs`` é limpo por inteiro (exceto ``_modelKey``) toda vez
    # que o modelo de tópicos é (re)treinado — ver o reset em
    # ``step8_results.jsx``. Isso é correto para configs que dependem do
    # modelo (UMAP, AFC, redes de tópico), mas ``embed_viz_configs`` é
    # para UI que depende só da Etapa 05 (embed) — precisa sobreviver a
    # re-treinos do modelo, daí o bucket dedicado e sem essa invalidação.
    viz_configs: dict[str, Any] | None = Field(alias="vizConfigs", default=None)
    network_config: dict[str, Any] | None = Field(alias="networkConfig", default=None)
    embed_viz_configs: dict[str, Any] | None = Field(alias="embedVizConfigs", default=None)

    # Converte o estado de projetos que têm a limpeza em
    # ``preproc.removals``, junto com os números, e o padrão de termo no
    # campo ``cvTokenPattern``. Sem isto o ``extra="forbid"`` travaria a
    # reabertura. A limpeza vai para ``unit.cleaning`` (mudar invalida desde a
    # segmentação), os números para ``preproc.removeNumbers``, e o padrão
    # some: a regra de termo é única.
    @model_validator(mode="before")
    @classmethod
    def _limpeza_legada(cls, data: Any) -> Any:
        if not isinstance(data, dict) or not isinstance(data.get("preproc"), dict):
            return data
        preproc = dict(data["preproc"])
        preproc.pop("cvTokenPattern", None)
        preproc.pop("cv_token_pattern", None)
        removals = preproc.pop("removals", None)
        dados = {**data, "preproc": preproc}
        if not isinstance(removals, dict):
            return dados
        if "numbers" in removals and not {"removeNumbers", "remove_numbers"} & preproc.keys():
            preproc["removeNumbers"] = bool(removals["numbers"])
        unit = dict(dados.get("unit") or {})
        if "cleaning" not in unit:
            unit["cleaning"] = {k: v for k, v in removals.items() if k != "numbers"}
        dados["unit"] = unit
        return dados


# Tira de um estado serializado o que só vale nesta máquina: o caminho de
# origem dos arquivos de corpus (``corpus.files[].path``), que expõe a
# estrutura de pastas do usuário. Toda exportação passa por aqui.
def strip_local_paths(state: dict[str, Any]) -> dict[str, Any]:
    for entry in (state.get("corpus") or {}).get("files") or []:
        if isinstance(entry, dict):
            entry.pop("path", None)
    return state


# Estado do workbench pronto para sair da máquina.
def exportable_state(state: FrontendState) -> dict[str, Any]:
    return strip_local_paths(state.model_dump(by_alias=True))


# --------------------------------------------------------------------- #
# Envelopes de request/response da API                                  #
# --------------------------------------------------------------------- #


class CreateJobRequest(_StrictModel):
    name: str = "Novo projeto"
    state: FrontendState = Field(default_factory=FrontendState)


# Body para ``PATCH /api/jobs/{id}/state``.
#
# O frontend envia isso sempre que campos do wizard mudam, para que o
# backend derive um ``IATextoConfig`` fresco no próximo ``/run``.
# Opcionalmente renomeia o projeto ao mesmo tempo.
class UpdateStateRequest(_StrictModel):
    state: FrontendState
    name: str | None = None


# Snapshot de status — o que ``GET /jobs/{id}`` retorna.
# Resumo cacheado do modelo de tópicos vivo — quantos documentos entram
# nele, quantos saíram classificados (fora do tópico -1) e em quantos
# tópicos. Espelha os quatro campos correspondentes de ``TopicsResult``;
# não é o mesmo objeto porque este vive em ``meta.json`` (lido sem
# materializar o modelo) enquanto ``TopicsResult`` é computado on-demand
# a partir do modelo vivo.
class TopicStatsSummary(_StrictModel):
    n_documents: int
    n_classified: int
    classified_pct: float
    n_topics: int


# Fase em curso de um run, como o stage a relatou. ``done``/``total`` só
# nas fases que têm medida (caracteres codificados, épocas); sem elas,
# ``remaining_s`` fica ``None`` e a tela mostra só o tempo decorrido.
class RunProgress(_StrictModel):
    stage: str
    phase: str
    done: int | None = None
    total: int | None = None
    elapsed_s: float
    phase_elapsed_s: float
    remaining_s: float | None = None
    # Dispositivo do encoder na Etapa 05 (``anunciar("dispositivo", ...)``):
    # ``{"tipo": "gpu"|"cpu", "placa": str|None, "motivo": "oom"|None}``.
    device: dict[str, str | None] | None = None


class JobInfo(_StrictModel):
    job_id: str
    name: str
    status: Literal["created", "running", "complete", "error"]
    completed_stages: list[str]
    # Stages com artefatos em disco que o state atual defasou. Não estão
    # em ``completed_stages``; o próximo ``/run`` os refaz, e devolver os
    # parâmetros ao valor da última execução os traz de volta.
    stale_stages: list[str] = Field(default_factory=list)
    current_stage: str | None
    error: dict[str, Any] | None
    # Progresso do run em curso e o pedido de interrompê-lo, que vale até
    # o backend chegar ao próximo ponto de parada.
    progress: RunProgress | None = None
    cancel_requested: bool = False
    # Onde o último run parou a pedido do usuário (``stage``, ``phase``).
    interrupted: dict[str, Any] | None = None
    # Último erro do registro do projeto (``ts`` + ``etapa``) ainda não
    # resolvido por uma nova conclusão da etapa. O front compara ``ts`` com
    # o último que o usuário viu para acender o ponto no link "Registro".
    pending_error: dict[str, Any] | None = None
    created_at: datetime
    # Datas da tela de projetos: última etapa concluída ou operação de
    # refino, e última entrada do usuário no projeto. ``None`` até
    # acontecer a primeira. ``last_accessed`` muda em toda requisição e
    # só serve ao descarte da memória.
    analyzed_at: datetime | None = None
    opened_at: datetime | None = None
    last_accessed: datetime
    expires_at: datetime
    has_corpus: bool
    has_results: bool
    # Caminho do diretório do projeto no filesystem do servidor —
    # exposto para que o front (rodando em Electron na mesma máquina
    # que o backend bundlado) abra a pasta com shell.openPath.
    # ``None`` quando a sessão está só em memória.
    folder_path: str | None = None
    # Total de unidades pós-segmentação (docs que entram no HDBSCAN).
    # ``None`` até o stage ``embed`` completar.
    n_docs: int | None = None
    # Documentos da Etapa 02, antes da retenção da Etapa 03 (N do mínimo
    # automático da CHD). ``None`` até a segmentação rodar.
    n_segments: int | None = None
    # Procedência da coluna de corpus, repetida aqui (além do
    # ``CorpusUploadResponse``) porque ela muda SEM novo upload: marcar
    # outra variável como ``"texto"`` re-roda o load inline no PATCH
    # /state, e é por este payload que a Etapa 01 fica sabendo.
    # ``None`` enquanto nenhum corpus foi carregado.
    text_column: str | None = None
    text_column_reason: str | None = None
    n_textos: int | None = None
    n_textos_descartados: int | None = None
    # Todas as fontes de texto, na ordem da planilha, e as células vazias
    # de cada uma (com duas ou mais, os textos são empilhados).
    text_columns: list[str] | None = None
    n_discarded_by_source: dict[str, int] | None = None
    # Todos os códigos ``-*`` de um corpus do IRaMuTeQ, ativos e excluídos,
    # para a Etapa 01 listá-los mesmo depois de excluídos.
    text_codes: list[str] | None = None
    # Colunas não-texto do corpus carregado. Mudam sem novo upload —
    # trocar qual variável é o corpus devolve a antiga para cá e leva a
    # nova embora —, e a Etapa 01 reconcilia sua lista de variáveis por
    # este campo. Sem ele, a coluna que volta a ser metadado ficaria de
    # fora de ``state.metadata.variables`` e seria silenciosamente
    # descartada das análises de contexto.
    metadata_columns: list[str] | None = None
    # Projeto que entrou por ``POST /jobs/import`` em vez de ter sido
    # criado aqui. ``needs_rebuild`` é a leitura útil disso: veio de um
    # pacote leve e ainda não teve o pipeline reconstruído, então os
    # endpoints de resultado não têm o que responder até um ``/run``.
    imported: bool = False
    needs_rebuild: bool = False
    # Resumo do último replay do diário de refino
    # (``{"applied", "total", "error"}``), quando houve algum. É por aqui
    # que a UI conta se a reconstrução recuperou o refino da origem.
    refine_replay: dict[str, Any] | None = None
    # Tamanho total da pasta do projeto, cacheado — ver
    # ``JobSession.size_bytes``. ``None`` até o primeiro ponto que o
    # calcula (upload de corpus ou fim de um stage).
    size_bytes: int | None = None
    # Resumo do modelo vivo, cacheado — ver ``JobSession.topic_stats``.
    # ``None`` até o stage ``model`` completar.
    topic_stats: TopicStatsSummary | None = None
    # Abordagem da Etapa 05 (``sbert``, ``qwen``, ``lsa``, ``doc2vec``) e
    # método da Etapa 06 (``hdbscan``, ``chd``, ``supervisionado``) com que
    # cada etapa de fato rodou, lidos do retrato em ``meta.json``. ``None``
    # enquanto a etapa não rodou ou está defasada. Alimentam o card da
    # tela de projetos.
    embed_approach: str | None = None
    clustering_method: str | None = None
    # Projeto posto de lado pelo usuário (``POST /jobs/{id}/archive``).
    # Continua em disco e é totalmente funcional — só sai da grade
    # padrão da tela de projetos.
    archived: bool = False


# Body de ``PATCH /jobs/{id}`` — renomear o projeto.
#
# Separado de ``UpdateStateRequest`` de propósito: aquele carrega o
# ``state`` inteiro e faz o backend reavaliar quais stages ficaram
# stale. O nome não toca no pipeline, e obrigar o frontend a reenviar a
# configuração toda para renomear um projeto seria pedir uma
# invalidação por engano.
class ProjectDetailsRequest(_StrictModel):
    name: str


# Retornado por ``POST /jobs/import`` — identidade do projeto recém-
# criado a partir de um pacote, mais a procedência que o manifesto
# declarava, para a UI poder confirmar o que entrou.
class ProjectImportResponse(_StrictModel):
    job_id: str
    name: str
    source_job_id: str | None = None
    iatexto_version: str | None = None
    n_refine_entries: int = 0


# Retornado logo após um ``POST /jobs/{id}/corpus`` bem-sucedido.
#
# O frontend usa isso para popular a lista de arquivos mostrada no
# Etapa 01 e para semear a autodetecção de colunas de metadados no
# Etapa 01.
class CorpusUploadResponse(_StrictModel):
    n_textos: int
    columns: list[str]
    text_column: str | None
    metadata_columns: list[str]
    # Modalidades distintas por coluna de contexto. O wizard guarda em
    # ``spreadsheetMeta.modalities`` e avisa quando uma coluna tipada
    # como categórica tem modalidades demais para ser uma.
    metadata_modalities: dict[str, int] = Field(default_factory=dict)
    # Formato de data detectado por coluna de contexto; o wizard guarda em
    # ``spreadsheetMeta.dateFormats``.
    metadata_date_formats: dict[str, DateFormatDetection] = Field(default_factory=dict)
    sample_first_text: str
    input_filename: str
    # Nome ORIGINAL da coluna que virou corpus e por que ela foi
    # escolhida ("nome IATexto" / "mais palavras" /
    # "última coluna" /
    # "escolha do usuário"). ``text_column`` continua reportando o nome
    # canônico interno; estes dois dizem de onde ele veio, que é o que
    # o usuário precisa conferir num arquivo mal preparado.
    text_column_source: str | None = None
    text_column_reason: str | None = None
    # Linhas ignoradas por não terem texto na coluna escolhida. Com várias
    # fontes de texto, células vazias (somadas e por fonte).
    n_textos_descartados: int = 0
    text_columns_source: list[str] = Field(default_factory=list)
    n_discarded_by_source: dict[str, int] = Field(default_factory=dict)
    text_codes: list[str] = Field(default_factory=list)
    no_code_name: str | None = None


class RunStageRequest(_StrictModel):
    # ``segment`` é um stage próprio; ``load`` é
    # implícito (rodado no upload) mas explícito aqui caso o frontend
    # queira re-disparar após restart do backend. ``force=True`` permite
    # re-executar um stage já marcado como ``completed`` — o runner
    # invalida ele + downstream antes de rodar (botão "Re-executar").
    target: Literal["load", "segment", "preprocess", "vectorize", "embed", "model", "all"] = "all"
    force: bool = False


class RunStageResponse(_StrictModel):
    status: Literal["queued"]
    target: str


class RunStatusResponse(_StrictModel):
    status: Literal["created", "running", "complete", "error"]
    current_stage: str | None
    completed_stages: list[str]
    progress_pct: int
    error: dict[str, Any] | None


# --------------------------------------------------------------------- #
# Envelopes de resultado                                                #
# --------------------------------------------------------------------- #


class LexicalResult(_StrictModel):
    vocab_size: int
    vocab_size_original: int
    n_segments: int
    metric: str
    top_words: list[tuple[str, float, int]]
    # Resumo com counts totais e médias por documento. ``n_textos``
    # = textos do load original (antes da segmentação). ``ocorrencias_*``
    # = soma de tokens. ``media_*`` é a normalização por documento.
    # Todos opcionais para retrocompat em caches antigos.
    n_textos: int = 0
    ocorrencias_inicial: int = 0
    ocorrencias_segmentado: int = 0
    ocorrencias_vocabulario_original: int = 0
    media_ocorrencias_por_texto: float = 0.0
    media_ocorrencias_por_documento: float = 0.0
    # Retenção da Etapa 03: ``n_segments`` são as unidades que saíram da
    # segmentação; ``n_excluidos`` as que ficaram sem vocabulário válido
    # (só stopwords, ou tokens todos cortados pelos limites do
    # vocabulário); ``n_documentos`` = ``n_segments - n_excluidos``, as
    # que de fato entram na análise.
    n_documentos: int = 0
    n_excluidos: int = 0


class TopicSummary(_StrictModel):
    n: int
    label: str
    share_pct: float
    coherence: float | None
    n_documents: int
    words: list[str]


# Uma partição da CHD: mãe, filhas (rótulos 2i e 2i+1), tamanhos das
# filhas, dimensões da submatriz, χ²/T entre as filhas e passagens de
# reclassificação.
class ChdPartition(_StrictModel):
    mae: int
    filhas: list[int]
    tamanhos: list[int]
    n_linhas: int
    n_colunas: int
    inercia: float
    iteracoes: int


# Resumo da CHD da Etapa 06: parâmetros, retenção e
# partições. ``n_total`` inclui os documentos sem vocabulário da Etapa 03,
# que contam no mínimo automático.
class ChdSummary(_StrictModel):
    n_classes: int
    criterio: str
    mincl: int
    mincl_automatico: bool
    n_total: int
    classes_retidas: int
    abaixo_minimo_classes: int
    abaixo_minimo_documentos: int
    sem_termos_documentos: int
    sem_vocabulario_documentos: int
    particoes: list[ChdPartition]


class TopicsResult(_StrictModel):
    n_topics: int
    n_documents: int
    n_classified: int
    classified_pct: float
    coherence_mean: float | None
    topics: list[TopicSummary]
    # Só quando a Etapa 06 agrupou pela CHD.
    chd: ChdSummary | None = None


class TopicDetailDoc(_StrictModel):
    doc_id: str
    similarity: float
    metadata: dict[str, Any]
    text: str


class TopicDetailResult(_StrictModel):
    n: int
    label: str
    share_pct: float
    coherence: float | None
    n_documents: int
    words_tfidf: list[tuple[str, float]]
    words_freq: list[tuple[str, float]]
    words_chi2: list[tuple[str, float]]
    examples: list[TopicDetailDoc]


# Uma linha da tabela de vocabulário do tópico (Etapa 08, tópico em detalhe).
#
# Cada palavra significativa do tópico carrega quatro métricas,
# alinhadas com o relatório.
#
# Linha da tabela "Vocabulário característico" por tópico.
# Espelha exatamente as colunas de ``_get_df_vocabulario_topico``:
# f/F/f%/n/N/n% de contingência e frequência, scores N-TF-IDF
# e N-SIMI (None quando a palavra não figura no top-N do método), χ²
# e marcador de significância.
class TopicVocabularyRow(_StrictModel):
    palavra: str
    ocorrencias: str
    f: int
    F: int
    f_pct: float
    n: int
    N: int
    n_pct: float
    w_tfidf: float | None
    w_simi: float | None
    chi2: float | None
    sig: str
    # Mesma marca da tabela da Etapa 04 — ver ``VocabularyStatsRow``. Aqui ela
    # importa ainda mais: é desta tabela que sai o duplo-clique, e é aqui que
    # as duas linhas da mesma família aparecem com escores diferentes.
    reduz_para: str | None = None
    forma_e_stopword: bool = False


# Uma linha do bloco "Variáveis associadas" da tabela de características
# do tópico. Metadado é atributo do documento, não do texto: só a
# contingência faz sentido — não há f/F (frequência de ocorrência) nem
# escores de vocabulário. ``variavel``/``categoria`` são o rótulo dummy
# ``Coluna_Valor`` já separado; coluna booleana vem só com ``variavel``.
class TopicMetadataRow(_StrictModel):
    rotulo: str
    variavel: str
    categoria: str
    n: int
    N: int
    n_pct: float
    chi2: float
    sig: str


class TopicVocabularyResult(_StrictModel):
    n: int
    label: str
    rows: list[TopicVocabularyRow]


# Envelope da aba "Variáveis associadas" do tópico. Separado do
# vocabulário porque são abas distintas: pedir uma não pode obrigar a
# transferir a outra, que em corpus grande tem centenas de palavras.
class TopicMetadataResult(_StrictModel):
    n: int
    label: str
    rows: list[TopicMetadataRow]


# Um termo ou categoria sub-representado no tópico (χ² negativo e
# significativo), a aba "Sub-representados" do Perfil. ``item`` é o termo
# ou o rótulo canônico da categoria (sem o ``*``); ``variavel`` e
# ``categoria`` só vêm nas categorias. ``N`` conta os documentos
# classificados com o item, e ``esperado`` é o n sem associação.
class TopicUnderrepresentedRow(_StrictModel):
    tipo: Literal["termo", "categoria"]
    item: str
    variavel: str | None = None
    categoria: str | None = None
    n: int
    N: int
    n_pct: float
    esperado: float
    chi2: float
    sig: str


class TopicUnderrepresentedResult(_StrictModel):
    n: int
    label: str
    rows: list[TopicUnderrepresentedRow]


# Quantas linhas cada card do Perfil terá em um tópico: ``variables`` na
# aba Variáveis associadas, ``underrepresented`` na Sub-representados.
class ProfileCardsTopic(_StrictModel):
    n: int
    variables: int
    underrepresented: int


# Os cards do Perfil de todos os tópicos de uma vez: a tela desenha os
# chips sem esperar o conteúdo de cada tabela.
class ProfileCardsResult(_StrictModel):
    topics: list[ProfileCardsTopic]


# Uma linha das tabelas de Associações estatísticas (χ²) por tópico.
# ``caracteristica`` é o índice (palavra ou metadado com prefixo '*').
# ``chi2``/``contingencia`` mapeiam nome-da-coluna → valor numérico das duas
# leituras lado a lado — o front troca de sub-aba sem precisar de um novo
# fetch, porque os dois conjuntos de valores já chegam juntos na mesma linha.
class Chi2StatsRow(_StrictModel):
    caracteristica: str
    chi2: dict[str, float | None]
    contingencia: dict[str, float | None]


# Resposta paginada das tabelas de Associações estatísticas (χ²).
# ``topic_columns`` lista as colunas de tópico na ordem correta — união das
# duas tabelas ("Total" só existe na de contingência, mas entra aqui também
# para as duas sub-abas renderizarem sempre as mesmas colunas).
class Chi2StatsPage(_StrictModel):
    rows: list[Chi2StatsRow]
    topic_columns: list[str]
    page: int
    page_size: int
    total: int


# ``layout`` é o arranjo da mesma figura (``wordcloud._arranjo``): o app
# desenha a nuvem no canvas a partir dele, com os emojis inteiros; o
# PNG fica para quem não desenha (pacote sem o arranjo, relatório).
class TopicWordcloudResult(_StrictModel):
    n: int
    image_b64: str
    layout: NuvemArranjo | None = None


# Arranjo de uma nuvem na caixa de geração. Cada termo é
# ``[termo, tamanho, x, y, girado, cor]``; o emoji é
# ``[emoji, largura, cx, cy, 0, null, 1]`` (``wordcloud._arranjo``).
class NuvemArranjo(_StrictModel):
    width: int
    height: int
    forma: Literal["retangulo", "circulo"] = "retangulo"
    terms: list[list[Any]]


# Pedido em lote dos arranjos de nuvem dos nós da rede de tópicos.
# ``widths`` é a largura de cada nó na tela (zoom 1), na ordem de
# ``topics``: com ela a fonte mínima vale em px de tela, e não na caixa de
# geração, que o front encolhe até o tamanho do nó.
class TopicNodeCloudsRequest(_StrictModel):
    topics: list[int] = Field(max_length=500)
    forma: Literal["retangulo", "circulo"] = "circulo"
    max_words: int = Field(default=10, ge=5, le=30)
    relative_scaling: float = Field(default=0.4, ge=0, le=1)
    widths: list[float] | None = Field(default=None, max_length=500)
    min_font_px: int = Field(default=8, ge=4, le=24)


# Arranjo de um tópico, na caixa de geração ``width × height``. Cada termo
# é ``[termo, tamanho, x, y, girado, cor]``: (x, y) é a origem do texto na
# linha de base, como no ``to_svg`` da biblioteca ``wordcloud``.
class TopicNodeCloud(_StrictModel):
    topic_n: int
    width: int
    height: int
    terms: list[list[Any]]


# Tópico sem palavra com contagem não tem nuvem e fica fora de ``clouds``:
# o front o desenha como ponto.
class TopicNodeCloudsResult(_StrictModel):
    forma: Literal["retangulo", "circulo"]
    max_words: int
    clouds: list[TopicNodeCloud]


class UmapPoint(_StrictModel):
    x: float
    y: float
    topic: int
    preview: str


class UmapTopicCentroid(_StrictModel):
    n: int
    label: str
    x: float
    y: float


class UmapResult(_StrictModel):
    documents: list[UmapPoint]
    topic_centroids: list[UmapTopicCentroid]
    sampled: bool
    n_total_documents: int


# Um segmento do dendrograma: as quatro
# coordenadas da junção calculadas pelo backend (posição é geometria),
# o índice de cor na escala (0 = neutro; 1+ = cluster sob o ponto de
# corte, escala concreta montada no cliente) e os textos de hover da
# hierarquia alinhados aos pontos.
class DendrogramFigureLink(_StrictModel):
    x: list[float]
    y: list[float]
    color_index: int
    text: list[str | None] | None = None


# Quantos documentos de um tópico pré-fusão estão hoje no tópico ``n``
# (-1: excluídos depois da fusão).
class DendrogramLeafDestination(_StrictModel):
    n: int
    docs: int


# Uma folha do dendrograma, na ordem dos ticks: id cru, posição do tick,
# contagem/percentual (alimentam a barra e o sufixo do rótulo) e o
# rótulo sem prefixo numérico (corrente no final; congelado — e
# sobrescrito na leitura pelos rótulos pré-fusão editáveis — no
# pré-fusão). `destino` é o tópico final da folha e `destinos` a partilha
# dos documentos dela entre os tópicos atuais, só no pré-fusão.
class DendrogramFigureLeaf(_StrictModel):
    n: int
    tickval: float
    count: int
    pct: float
    label: str
    destino: int | None = None
    destinos: list[DendrogramLeafDestination] | None = None


# Uma divisão da CHD desenhada no dendrograma: o degrau (``altura``, a
# posição x da junção), a ordem original na sequência de partições, a
# classe dividida, o χ²/T entre as filhas, os tamanhos delas e as
# dimensões da submatriz. Alimenta o balão do nó.
class DendrogramChdDivision(_StrictModel):
    altura: int
    ordem: int
    classe: int
    inercia: float
    tamanhos: list[int]
    n_linhas: int
    n_colunas: int


# Dados da figura do dendrograma (final ou pré-fusão). A figura é
# montada no frontend (src/charts/dendrogram.js): ticks, barras, escala
# de cores, altura e layout são apresentação. ``arvore`` diz de onde vem
# o desenho ("similaridade": UPGMA sobre os centroides; "chd": a árvore das
# divisões). ``arvore_chd_disponivel`` só vem quando o método é a CHD:
# diz se a árvore dela ainda representa os tópicos atuais.
class DendrogramFigureResult(_StrictModel):
    color_threshold: float | None = None
    links: list[DendrogramFigureLink]
    leaves: list[DendrogramFigureLeaf]
    arvore: Literal["similaridade", "chd"] = "similaridade"
    divisoes: list[DendrogramChdDivision] | None = None
    arvore_chd_disponivel: bool | None = None


# Bloco de palavras da figura AFC: arrays
# paralelos — rótulo, coordenadas (``z`` só em 3D), contagem da tabela
# de contingência (dirige fonte e cinza no cliente) e as formas de
# superfície de cada palavra como pares ``[forma, contagem]``, que o
# balão desenhado no front lista. ``contrib_axes`` é a contribuição de
# cada palavra eixo a eixo, para o balão. ``contrib`` (a soma) não é mais
# emitido: só existe nos pacotes exportados quando escolhia quais
# palavras seguiam como texto. ``forms_html`` é o formato dos pacotes exportados
# antes disso (HTML pronto), que o viewer ainda lê; os opcionais existem
# pela mesma razão.
class AfcFigureWords(_StrictModel):
    labels: list[str]
    x: list[float]
    y: list[float]
    z: list[float] | None = None
    count: list[int]
    freq: list[int] | None = None
    forms: list[list[tuple[str, int]]] | None = None
    forms_html: list[str] | None = None
    contrib: list[float] | None = None
    contrib_axes: list[list[float]] | None = None


class AfcFigureMetadata(_StrictModel):
    labels: list[str]
    x: list[float]
    y: list[float]
    z: list[float] | None = None
    count: list[int]


class AfcFigureSigMetadata(_StrictModel):
    label: str
    chi2: float


# Bloco de tópicos da figura AFC. A ORDEM é significativa: a paleta de
# cores é ciclada por posição nesta lista, não pelo id do tópico.
class AfcFigureTopics(_StrictModel):
    n: list[int]
    x: list[float]
    y: list[float]
    z: list[float] | None = None
    count: list[int]
    ntfidf_words: list[list[str]]
    nsimi_words: list[list[str]]
    chi2_words: list[list[str]]
    chi2_total: list[int]
    sig_metadata: list[list[AfcFigureSigMetadata]]


# Seleção de variáveis e categorias da AC e da rede de tópicos, no CORPO de
# um POST. As duas listas não têm teto (uma variável identificadora tem
# milhares de categorias) e, na URL de um GET, passavam do limite de
# cabeçalho do proxy do Vite (431 em 16 KB). Os demais parâmetros seguem na
# query string.
class SelecaoDeVariaveis(_StrictModel):
    metadados_selecionados: list[str] = Field(default_factory=list)
    categorias_excluidas: list[str] = Field(default_factory=list)


# Dados da figura AFC: blocos opcionais
# conforme os toggles "Exibir"; ``variance_pct`` alimenta os títulos de
# eixo "D{n} - {pct}% da variância" no cliente. A figura é montada no
# frontend (src/charts/afc.js).
class AfcFigureResult(_StrictModel):
    n_dim: int
    n_classified: int | None = None
    variance_pct: list[float]
    words: AfcFigureWords | None = None
    metadata: AfcFigureMetadata | None = None
    topics: AfcFigureTopics | None = None


# Um grupo de pontos da figura UMAP: arrays
# paralelos x/y(/z no modo 3D) e o hover HTML por documento — texto
# marcado e truncado em 600 caracteres pelo backend, com a linha de
# metadados.
# Um grupo de pontos da figura UMAP. ``ids`` é o índice de cada documento
# no corpus, alinhado a ``x``/``y``: é o que o clique num ponto manda de
# volta para pedir o texto marcado. O balão vem em dados — ``preview`` (o
# começo do texto cru), ``meta`` (itens da linha de metadados, já no teto)
# e ``meta_hidden`` (quantos ficaram de fora) — e é desenhado no front; o
# documento inteiro não viaja aqui. ``hover`` (HTML pronto) é o formato
# dos pacotes exportados antes disso, que o viewer ainda lê.
class UmapFigureGroup(_StrictModel):
    ids: list[int]
    x: list[float]
    y: list[float]
    z: list[float] | None = None
    preview: list[str] | None = None
    meta: list[list[str]] | None = None
    meta_hidden: list[int] | None = None
    hover: list[str] | None = None


class UmapFigureMetadataItem(_StrictModel):
    label: str
    chi2: float


# Um tópico na figura UMAP: os pontos dos documentos + as listas que o
# cliente usa para compor o hover rico do centroide (N-TF-IDF, N-Simi,
# χ² até 50 com o total para o sufixo "(Top 50)", metadados associados).
class UmapFigureTopic(UmapFigureGroup):
    n: int
    count: int
    ntfidf_words: list[str]
    nsimi_words: list[str]
    chi2_words: list[str]
    chi2_total: int
    metadata: list[UmapFigureMetadataItem]


# O que entra num mapa semântico dos resultados e o recorte de cada camada,
# no corpo do POST: as listas de variáveis e de tópicos não têm teto. Os
# nomes são os dos parâmetros de ``extract_semantic_map_data`` e os da config
# gravada em ``vizConfigs.mapasSemanticos``.
class SemanticMapConfig(_StrictModel):
    n_dim: int = Field(2, ge=2, le=3)
    documentos: bool = True
    amostra: float = Field(1.0, gt=0, le=1)
    topicos: bool = True
    termos: bool = True
    variaveis: bool = False
    metadados_selecionados: list[str] | None = None
    categorias_excluidas: list[str] | None = None
    top_n_topicos: int = Field(0, ge=0)
    top_n_termos: int = Field(300, ge=0)
    top_n_variaveis: int = Field(0, ge=0)


# Um tópico do mapa semântico: o da figura UMAP mais ``center``, a média das
# coordenadas de todos os documentos dele (não só dos plotados).
class SemanticMapTopic(UmapFigureTopic):
    center: list[float]


# Mediana e desvio absoluto mediano de cada eixo, sobre todos os documentos.
class SemanticMapCompression(_StrictModel):
    center: list[float]
    scale: list[float]


# Termos do mapa, em arrays paralelos. N, F e formas contam só os documentos
# classificados, como na AC.
class SemanticMapWords(_StrictModel):
    labels: list[str]
    x: list[float]
    y: list[float]
    z: list[float] | None = None
    freq: list[int]
    count: list[int]
    forms: list[list[tuple[str, int]]]


# Variáveis do mapa: a média das coordenadas dos documentos classificados de
# cada uma.
class SemanticMapVariables(_StrictModel):
    labels: list[str]
    x: list[float]
    y: list[float]
    z: list[float] | None = None
    count: list[int]


# Dados de um mapa semântico dos resultados, 2D ou 3D: a figura é montada no
# frontend (src/charts/semantic_map.js); ``n_docs_plotted`` dá o tamanho do
# marcador, ``n_classified`` (documentos classificados do modelo) é a base
# do percentual da legenda e ``show_topics`` diz se as caixinhas aparecem.
# Distinto de ``UmapResult`` (payload leve de outra view).
class SemanticMapResult(_StrictModel):
    n_dim: int = 2
    n_docs_plotted: int
    n_classified: int
    show_topics: bool
    compression: SemanticMapCompression
    outliers: UmapFigureGroup
    topics: list[SemanticMapTopic]
    words: SemanticMapWords | None = None
    variables: SemanticMapVariables | None = None


# O que vai ao resumo da Etapa 05 (ver ``extract_embed_summary``).
class EmbedSummaryResult(_StrictModel):
    # Fração (0 a 1) da variância retida pelas dimensões do LSA.
    variancia_retida: float | None = None
    # Documentos codificados em mais de um pedaço (SBERT/Qwen).
    documentos_em_pedacos: int | None = None
    # Dispositivo do encoder (SBERT/Qwen), no formato do ``RunProgress``.
    dispositivo: dict[str, str | None] | None = None
    # Doc2Vec: termos do vocabulário sem vetor (abaixo do ``min_count``).
    termos_sem_vetor: int | None = None


# Dados do mapa semântico de palavras: arrays
# paralelos — ``words[i]`` ↔ ``x[i]``/``y[i]``(/``z[i]``, quando
# ``dims == 3``) ↔ ``freq[i]``/``tfidf[i]``/``count[i]`` (N, documentos)/
# ``forms[i]`` (até 6 pares [forma, ocorrências]; ``forms_rest[i]`` conta
# as que ficaram de fora). A figura é montada no frontend
# (src/charts/word_map.js).
class WordMapResult(_StrictModel):
    dims: int
    words: list[str]
    x: list[float]
    y: list[float]
    z: list[float] | None = None
    freq: list[int]
    tfidf: list[float]
    count: list[int] | None = None
    forms: list[list[tuple[str, int]]] | None = None
    forms_rest: list[int] | None = None


# Um vizinho de um termo no espaço UMAP de n dimensões: similaridade
# (1 - distância euclidiana, o critério do N-Simi), F, N e se o termo
# está entre os que o mapa mostra.
class WordNeighbor(_StrictModel):
    word: str
    similarity: float
    freq: int
    count: int
    in_map: bool


# Termos mais próximos de ``word``, do mais ao menos similar. ``scope``:
# "mapa" (só os termos do mapa) ou "vocabulario" (o vocabulário inteiro);
# ``dims``: dimensões do espaço reduzido em que a distância foi medida.
class WordNeighborsResult(_StrictModel):
    word: str
    count: int
    freq: int
    scope: str
    dims: int
    neighbors: list[WordNeighbor]


# Um termo do balão de um ponto da série: o termo e a marca de
# significância do χ² dele no período diante do tópico.
class TimeSeriesTipTerm(_StrictModel):
    term: str
    sig: str


# Série de um tópico na série temporal: arrays paralelos por bin —
# ``x[i]`` (rótulo categórico ou ISO do início do bin) ↔ ``x_end[i]`` (ISO
# do fim do bin; nulo em categoria) ↔ ``freq[i]``/``freq_total[i]``/
# ``freq_relativa[i]``. ``count``/``pct`` são o tamanho e a fatia do tópico
# no modelo, usados pelo frontend na legenda. ``over[i]`` e ``under[i]``
# são os termos sobre e sub-representados no bin diante do tópico inteiro,
# pelo χ², até ``top_n_words`` cada, para o balão.
class TimeSeriesTopicSeries(_StrictModel):
    n: int
    count: int
    pct: float
    x: list[str]
    x_end: list[str | None] | None = None
    freq: list[int]
    freq_total: list[int]
    freq_relativa: list[float]
    over: list[list[TimeSeriesTipTerm]]
    under: list[list[TimeSeriesTipTerm]]


# Um termo específico de um conjunto de documentos dentro de uma
# referência (o período, ou os documentos com c ou com w, dentro do
# tópico ou do corpus): χ² com sinal e marca, documentos com o termo na
# parte (``n``) e na referência (``N``).
class SpecificTerm(_StrictModel):
    term: str
    chi2: float
    sig: str
    n: int
    N: int


# Os sobrerrepresentados significativos de uma parte, em χ² decrescente —
# os chips do modal. ``part`` e ``reference`` são os tamanhos, em
# documentos; a não-parte é a diferença. Parte vazia ou igual à referência
# vem com tudo zero ou sem termos. ``under`` são os sub-representados (do
# mais negativo), que não viram chip mas entram no download da faixa.
class SpecificitiesResult(_StrictModel):
    part: int
    reference: int
    terms: list[SpecificTerm]
    under: list[SpecificTerm] = []


# Dados da série temporal de tópicos: todos
# os tópicos ≠ -1, com contagem absoluta e relativa — seleção, top-N e o
# toggle absoluto/relativo são recortes client-side (src/charts/
# time_series.js).
class TimeSeriesResult(_StrictModel):
    mode: Literal["ordinal", "date"]
    topics: list[TimeSeriesTopicSeries]
    # Unidade de calendário do modo Automático (``n_bins`` ausente); nula
    # no modo manual e no ordinal.
    unidade: Literal["dia", "semana", "mes", "trimestre", "ano"] | None = None
    # Formato com que as datas foram lidas (id do catálogo, ``ordinal`` ou
    # um strftime antigo); se ele não tem ano (eixo só com dia e mês); e
    # quantos documentos ficaram fora da série.
    formato: str | None = None
    sem_ano: bool = False
    fora: int = 0
    # Na série ordinal, os períodos na ordem do eixo; nula nas datas, que
    # se ordenam sozinhas.
    periodos: list[str] | None = None
    # ``documentos`` quando os intervalos dividem os documentos em partes
    # parecidas (eixo por categoria, sem escala de tempo), e quantos
    # intervalos saíram: datas repetidas não se separam, e podem sair menos
    # que os pedidos. Nulos na divisão por largura.
    divisao: Literal["documentos"] | None = None
    intervalos: int | None = None


class DendrogramLeaf(_StrictModel):
    n: int
    label: str
    share_pct: float
    n_documents: int


# Uma linha da matriz ``linkage`` do scipy (UPGMA, ``average``).
#
# ``a`` e ``b`` são índices de folha abaixo de ``n_leaves``, ou ids
# de cluster mesclado iguais a ``n_leaves + row_index`` para merges
# upstream. O frontend reproduz a árvore do dendrograma percorrendo
# essas linhas.
class DendrogramJoin(_StrictModel):
    a: int
    b: int
    distance: float
    cluster_size: int


# ``method`` = "average" (UPGMA sobre 1 − cos entre centroides) ou "chd" (árvore das
# divisões; ``distance`` = degrau da divisão). ``arvore_chd_disponivel`` só
# vem quando o método de agrupamento foi a CHD.
class DendrogramResult(_StrictModel):
    leaves: list[DendrogramLeaf]
    joins: list[DendrogramJoin]
    method: str = "average"
    arvore_chd_disponivel: bool | None = None


# Body para ``POST /jobs/{id}/refine/outliers``. Espelha
# ``modelo.reduzir_outliers_similaridade(min_similaridade)``: o τ, cosseno
# V3 mínimo ao centroide mais próximo, escolhido no histograma. Sem
# padrão: o valor inicial sai dos dados (``reference`` da prévia).
class RefineOutliersRequest(_StrictModel):
    min_similaridade: float = Field(ge=0.0, le=1.0)


# Resposta read-only para ``GET /jobs/{id}/refine/outliers/preview``.
#
# Para cada outlier realocável, ``best_similarities[i]`` é o cosseno V3
# (−1 a 1) ao centroide de tópico *mais próximo*, e ``best_topics[i]`` é
# o id desse tópico. O frontend agrupa ``best_similarities`` num
# histograma e sobrepõe o τ escolhido pelo usuário antes de commitar a
# redução (one-shot). ``reference`` é o p20 do cosseno dos documentos
# classificados ao próprio tópico, valor inicial do τ (None sem
# documento classificado). ``member_quantiles`` são os percentis 0 a 100
# desse mesmo cosseno (``member_quantiles[20]`` = ``reference``): com
# eles a UI diz, enquanto o τ se move, que fração dos classificados fica
# abaixo dele. ``n_outliers`` e ``n_topics`` permitem que a UI renderize
# contadores e paleta sem nova consulta.
class OutliersPreviewResult(_StrictModel):
    n_outliers: int = Field(ge=0)
    n_topics: int = Field(ge=0)
    best_similarities: list[float]
    best_topics: list[int]
    reference: float | None = None
    member_quantiles: list[float] = Field(default_factory=list)


# Body para ``POST /jobs/{id}/refine/fusion``.
#
# Apenas um entre ``distancia_corte`` ou ``n_topicos`` é significativo —
# se ambos forem enviados, ``fundir_topicos`` prefere
# ``n_topicos``.
class RefineFusionRequest(_StrictModel):
    distancia_corte: float | None = Field(default=None, ge=0.0)
    n_topicos: int | None = Field(default=None, ge=2)
    # Rótulos do modelo *inicial*, aplicados antes de fundir para que o
    # snapshot pré-fusão (dendrograma da Etapa 08) carregue os nomes
    # escolhidos pelo usuário. Não afetam os tópicos resultantes da fusão,
    # que são tópicos novos e voltam aos rótulos automáticos.
    labels_pre_fusao: dict[int, str] = Field(default_factory=dict)


# Um grupo da fusão por seleção: os tópicos que viram um só e, opcional,
# o rótulo do tópico resultante (vazio = automático).
class RefineFusionGroup(_StrictModel):
    topics: list[int] = Field(min_length=2)
    label: str = ""


# Body para ``POST /jobs/{id}/refine/fusion/manual``. A fila inteira de
# grupos vai de uma vez e o modelo é refitado uma vez só.
class RefineFusionManualRequest(_StrictModel):
    groups: list[RefineFusionGroup] = Field(min_length=1)
    labels_pre_fusao: dict[int, str] = Field(default_factory=dict)


# Body para ``POST /jobs/{id}/refine/exclude``.
#
# ``topics`` lista os tópicos a excluir: seus documentos voltam para o
# tópico -1 e o modelo é refitado. Acumulativo entre chamadas.
class RefineExcludeRequest(_StrictModel):
    topics: list[int] = Field(min_length=1)


# Body para ``POST /jobs/{id}/refine/labels``.
#
# ``labels`` mapeia ``topic_n -> "rótulo humano"``. Dict vazio limpa
# rótulos customizados e reverte para os nomes auto-gerados do
# BERTopic. Tópicos ausentes do dict mantêm seu rótulo atual.
class RefineLabelsRequest(_StrictModel):
    labels: dict[int, str] = Field(default_factory=dict)


# Body para ``POST /jobs/{id}/refine/labels/topic`` — o rótulo de um
# tópico, renomeado no painel lateral da Etapa 08. ``label`` vazio volta ao
# rótulo de baixo (o automático no Original, o do Original na máscara).
# ``mask`` é onde a tela acha que está escrevendo: a máscara exibida, ou
# nulo em Original. Se a exibida mudou nesse meio-tempo, o pedido é
# recusado em vez de gravar no lugar errado.
class RefineTopicLabelRequest(_StrictModel):
    topic: int
    label: str = Field(default="", max_length=200)
    mask: str | None = None


# Uma operação do diário de refino, resumida para o painel lateral da
# Etapa 07 (ver ``refine_journal.summary``). ``count`` é o número de
# tópicos excluídos ou de rótulos gravados; os outros campos só vêm
# preenchidos na operação a que pertencem.
class RefineJournalEntry(_StrictModel):
    op: str
    at: str = ""
    count: int | None = None
    distance: float | None = None
    n_topics: int | None = None
    min_similarity: float | None = None


# Um tópico do modelo pré-fusão com o rótulo atualmente exibido no
# dendrograma pré-fusão. Serve de placeholder no editor de rótulos
# iniciais, que continua disponível depois da fusão. ``size`` é a
# contagem de documentos no instante do snapshot (antes da fusão, mas
# depois de uma eventual redução de outliers — ver
# ``RefineState.outliers_reduced_before_fusion``), usada pelo relatório
# metodológico para mostrar a distribuição da solução pré-fusão.
# ``merged_into`` é o tópico atual que recebeu a maior parte dos
# documentos dele — nulo em snapshot antigo, ou se todos foram excluídos.
class PreFusionTopic(_StrictModel):
    n: int
    label: str
    size: int = 0
    merged_into: int | None = None


# Snapshot read-only de quais refinamentos one-shot já dispararam.
# O frontend usa isso para esmaecer botões que retornariam 409.
#
# ``excluded_labels`` acumula os rótulos dos tópicos excluídos (na ordem
# em que foram excluídos) para a UI listar o que saiu do modelo;
# ``can_restore_excluded`` é falso quando uma fusão ou redução de
# outliers rodou depois da exclusão, tornando o snapshot incoerente.
#
# ``outliers_reduced_before_fusion`` e os dois ``n_*_before_outlier_reduction``
# existem só para o relatório metodológico: dizem se a redução de
# outliers já tinha rodado quando a solução pré-fusão foi capturada, e
# qual era o aproveitamento (classificados/total) imediatamente antes
# dessa redução — o depois já está em ``TopicsResult`` (estado atual).
#
# ``custom_labels`` são os rótulos escritos à mão em vigor no modelo, sem o
# prefixo numérico. A gravação substitui o conjunto inteiro, então o editor
# da Etapa 07 parte deles: mandar só o que se editou na rodada apagaria os
# rótulos das rodadas anteriores.
#
# ``outlier_threshold`` é a similaridade mínima da redução de outliers em
# vigor; ``outliers_reassigned`` conta os documentos que ela levou a cada
# tópico, e só vem preenchido enquanto a redução pode ser desfeita.
class RefineState(_StrictModel):
    outliers_reduced: bool
    custom_labels: dict[int, str] = Field(default_factory=dict)
    original_labels: dict[int, str] = Field(default_factory=dict)
    outliers_reduced_before_fusion: bool = False
    n_classified_before_outlier_reduction: int | None = None
    n_total_before_outlier_reduction: int | None = None
    fusion_applied: bool
    excluded_labels: list[str] = Field(default_factory=list)
    can_restore_excluded: bool = False
    pre_fusion_topics: list[PreFusionTopic] = Field(default_factory=list)
    fusion_manual: bool = False
    # Os tópicos vieram da CHD: a realocação de outliers não se aplica.
    metodo_chd: bool = False
    can_restore_fusion: bool = False
    can_restore_outliers: bool = False
    outlier_threshold: float | None = None
    outliers_reassigned: dict[int, int] = Field(default_factory=dict)
    journal: list[RefineJournalEntry] = Field(default_factory=list)


# Retornado por todo endpoint de refine — o sumário atualizado de
# tópicos mais as flags de estado one-shot para que o frontend possa
# atualizar a Etapa 07 sem um round-trip adicional a ``/results/topics``.
class RefineResponse(_StrictModel):
    refine_state: RefineState
    topics: TopicsResult


# Troca do vocabulário dos rótulos automáticos (Etapa 06, "Rótulos por").
class LabelSourceRequest(_StrictModel):
    fonte: Literal["ntfidf", "nsimi", "chi2"]


# ``recuo``: tópicos (numeração interna) sem termo na fonte escolhida, que
# ficaram com o rótulo do N-TF-IDF.
class LabelSourceResponse(_StrictModel):
    fonte: Literal["ntfidf", "nsimi", "chi2"]
    recuo: list[int] = Field(default_factory=list)
    topics: TopicsResult


# Uma máscara de rótulos na listagem da Etapa 07.
#
# ``coverage`` conta os rótulos preenchidos por escopo (``topics``,
# ``pre_fusion``, ``vocabulary``, ``metadata``) — é o que alimenta o
# "12/40" da subaba e do popover da Etapa 08. Os rótulos em si não vêm
# aqui: a lista é pedida a cada abertura da etapa, e carregar quatro
# escopos de todas as máscaras seria pagar por tudo para exibir um
# contador.
#
# ``stale`` marca a máscara cujos números de tópico podem ter deixado de
# valer porque a modelagem rodou de novo. Ver ``internal/masks.py``.
class MaskSummary(_StrictModel):
    name: str
    created_at: str = ""
    stale: bool = False
    coverage: dict[str, int] = Field(default_factory=dict)


# Conjunto de máscaras do projeto. ``active`` nulo = ``Original``, os
# rótulos canônicos que o modelo gera sozinho.
class MasksResult(_StrictModel):
    active: str | None = None
    masks: list[MaskSummary] = Field(default_factory=list)


# Rótulos de um escopo de uma máscara, para o editor da Etapa 07.
#
# Chave em texto porque os escopos não compartilham o tipo: tópico é
# número, termo e modalidade são strings.
class MaskScopeResult(_StrictModel):
    name: str
    scope: str
    labels: dict[str, str] = Field(default_factory=dict)


# Body para ``POST /jobs/{id}/masks``. ``source`` duplica outra máscara;
# ``activate`` falso cria sem trocar o que os resultados exibem (a Etapa 07
# separa abrir para editar de exibir).
class MaskCreateRequest(_StrictModel):
    name: str
    source: str | None = None
    activate: bool = True


# Body para ``PATCH /jobs/{id}/masks/{name}`` — renomear, gravar os
# rótulos de um escopo, ou as duas coisas na mesma chamada.
class MaskPatchRequest(_StrictModel):
    name: str | None = None
    scope: Literal["topics", "pre_fusion", "vocabulary", "metadata"] | None = None
    labels: dict[str, str] | None = None
    scopes: (
        dict[Literal["topics", "pre_fusion", "vocabulary", "metadata"], dict[str, str]] | None
    ) = None


# Uma linha da planilha da máscara. ``chave`` é o número do tópico ou o termo.
class MaskSheetRow(_StrictModel):
    escopo: str
    chave: int | str
    canonico: str | None = None
    rotulo: str = ""


# Body de ``POST /jobs/{id}/masks/sheet/export``.
class MaskSheetRequest(_StrictModel):
    linhas: list[MaskSheetRow]


# Resposta de ``POST /jobs/{id}/masks/sheet/read``: as linhas da planilha, como
# texto, para o navegador interpretar.
class MaskSheetRows(_StrictModel):
    linhas: list[list[str]]


# Body para ``POST /jobs/{id}/masks/active``. ``name`` nulo volta a
# ``Original``.
class MaskActivateRequest(_StrictModel):
    name: str | None = None


# Resposta da troca de máscara ativa: o conjunto atualizado mais o
# mesmo ``RefineResponse`` que os outros endpoints de refino devolvem,
# porque trocar a máscara reescreve os rótulos dos tópicos.
class MaskActivateResponse(_StrictModel):
    masks: MasksResult
    refine: RefineResponse


# Uma rodada de avaliação de coerência: uma fonte de vocabulário sob
# uma métrica. O corpo do POST /coherence.
class CoherenceRunRequest(_StrictModel):
    fonte: FonteCoerencia = "ntfidf"
    metrica: Literal["c_v", "c_npmi", "c_uci", "u_mass"] = "c_v"
    # Mínimo 2: a coerência mede coocorrência entre pares de palavras, e
    # com uma palavra por tópico o gensim não forma par e devolve NaN.
    # Teto 30, o mesmo de ``top_n_words``.
    top_n: int = Field(default=5, ge=2, le=30)
    # ``0`` = padrão do gensim para a métrica escolhida.
    janela: int = Field(default=0, ge=0, le=200)
    # Qual modelo avaliar: ``initial`` é o que a modelagem produziu
    # (Etapa 06); ``final`` é o modelo depois do refinamento (Etapa 08).
    # Cada escopo tem a sua matriz, no seu próprio snapshot.
    scope: Literal["initial", "final"] = "initial"


# Um tópico no detalhe da avaliação. ``label`` traz o número do tópico
# seguido das palavras que a rodada mediu — as do vocabulário avaliado,
# não o rótulo automático (sempre N-TF-IDF) que a prévia da etapa exibe.
#
# Numa fonte externa, ``n`` é o número externo (a "classe N" do IRaMuTeQ),
# já na numeração de quem lê, e vêm junto o rótulo do arquivo e os termos
# originais que a projeção deixou de fora da medição.
class CoherenceTopicScore(_StrictModel):
    n: int
    label: str
    score: float
    rotulo_externo: str | None = None
    fora: list[str] = Field(default_factory=list)


# Onde estava a medição reaproveitada: na matriz ou na curva por N.
OrigemDaMedicao = Literal["matriz", "curva"]


# Resultado de uma célula da matriz fonte x metrica.
#
# ``top_n_efetivo`` pode ser menor que o pedido quando o menor tópico da
# fonte não sustenta o top n; ``n_topics`` registra quantos tópicos
# entraram na média.
#
# ``refined`` diz se o escore foi medido sobre um modelo já refinado. No
# escopo ``initial`` é sempre falso — a rodada lê os vocabulários
# congelados no fim da modelagem —, de modo que uma rodada ``initial``
# com ``refined`` verdadeiro só pode ter vindo de um snapshot anterior a
# esse congelamento, e a tela pede para refazê-la.
#
# ``reaproveitada_de`` diz que o valor não foi medido nesta rodada: veio de
# uma medição com a mesma chave (fonte, métrica, N efetivo, janela) que a
# matriz ou a curva do mesmo escopo já tinham. ``duration_s`` e ``ran_at``
# são os da medição original.
class CoherenceRun(_StrictModel):
    fonte: FonteCoerencia
    metrica: Literal["c_v", "c_npmi", "c_uci", "u_mass"]
    score: float
    # Diversidade de tópicos das mesmas listas (fonte + ``top_n_efetivo``):
    # não depende da métrica, então se repete nas rodadas de uma fonte.
    # ``None`` em rodadas gravadas antes do campo.
    diversity: float | None = None
    # IRBO das mesmas listas (``irbo_de_topicos``): diversidade que pesa a
    # posição dos termos. ``None`` com um tópico só ou em rodada antiga.
    irbo: float | None = None
    top_n_efetivo: int
    # A janela que ESTA métrica usou de fato: o valor pedido, o padrão do
    # gensim quando o pedido foi "automático", ou ``None`` em ``u_mass``,
    # que não usa janela.
    janela_efetiva: int | None = None
    n_topics: int
    refined: bool
    duration_s: float
    ran_at: str
    # Aviso com código (``{code, params, message}``, traduzido pela tela) ou
    # texto cru, que é o formato das rodadas gravadas antes dos códigos.
    warnings: list[dict[str, Any] | str] = Field(default_factory=list)
    per_topic: list[CoherenceTopicScore] = Field(default_factory=list)
    reaproveitada_de: OrigemDaMedicao | None = None


# Um conjunto externo que aparece nas rodadas, com o que basta para
# exibi-lo sem ler o registro: o relatório, o resumo e o viewer
# standalone resolvem ``ext:<id>`` por aqui.
class CoherenceExternalRef(_StrictModel):
    id: str
    nome: str
    aproveitamento: float | None = None


# Tudo o que a seção "Coerência dos tópicos" da Etapa 06 precisa.
#
# ``top_n`` e ``janela`` são os valores com que a matriz inteira foi
# construída: rodar com outro deles zera as rodadas anteriores, porque
# escores medidos sobre contagens de palavras ou janelas diferentes não
# são comparáveis entre si.
class CoherenceState(_StrictModel):
    top_n: int | None = None
    # A janela pedida com que a matriz foi construída (``0`` =
    # automático). Muda junto com ``top_n`` na regra de recomeço.
    janela: int = 0
    runs: list[CoherenceRun] = Field(default_factory=list)
    # O modelo AGORA já passou pela Etapa 07? Os escores da Etapa 06
    # continuam válidos quando isto é verdadeiro — eles descrevem o modelo
    # inicial, que é o que aquela tela avalia —, e é com este campo que
    # ela aponta o usuário para a coerência do modelo definitivo, na
    # Etapa 08.
    current_refined: bool = False
    externos: list[CoherenceExternalRef] = Field(default_factory=list)
    # Retrato do modelo medido, gravado a cada rodada para a ficha de
    # reprodutibilidade: a % de documentos classificados (o aproveitamento
    # dos quatro vocabulários internos, que partilham a partição) e quantos
    # documentos o corpus de referência tem.
    aproveitamento: float | None = None
    n_documentos: int | None = None


# Um ponto da curva por N: uma fonte sob uma métrica num N. Desenhado no
# ``n_efetivo``, que é a chave do ponto junto da fonte e da métrica; o
# ``n_pedido`` diz se a fonte parou antes. A curva não exibe o detalhe por
# tópico, mas o guarda (``per_topic``) para que a matriz reaproveite o
# ponto; ``None`` em ponto gravado antes do campo.
class CoherenceCurvePoint(_StrictModel):
    fonte: FonteCoerencia
    metrica: Literal["c_v", "c_npmi", "c_uci", "u_mass"]
    n_pedido: int
    n_efetivo: int
    score: float
    td: float
    irbo: float | None = None
    janela_efetiva: int | None = None
    n_topics: int
    refined: bool = False
    duration_s: float
    ran_at: str
    warnings: list[dict[str, Any] | str] = Field(default_factory=list)
    per_topic: list[CoherenceTopicScore] | None = None
    reaproveitada_de: OrigemDaMedicao | None = None


# Estado da curva por N de um escopo. Escores de janelas diferentes não se
# comparam, então cada janela tem os seus pontos e a tela mostra uma só.
class CoherenceCurveState(_StrictModel):
    janela: int = 0
    pontos: list[CoherenceCurvePoint] = Field(default_factory=list)
    # Pontos das outras janelas já medidas, guardados por janela para que
    # trocar a janela e voltar não exija medir de novo. ``janela`` e
    # ``pontos`` são sempre os da última janela medida.
    outras_janelas: dict[int, list[CoherenceCurvePoint]] = Field(default_factory=dict)
    externos: list[CoherenceExternalRef] = Field(default_factory=list)
    current_refined: bool = False
    aproveitamento: float | None = None
    n_documentos: int | None = None
    # Só na resposta de uma medição: o aviso de que o N pedido caiu num N
    # efetivo já medido, e o ponto existente voltou sem medir de novo.
    aviso: dict[str, Any] | None = None


# Body do POST /coherence/curve: um ponto.
class CoherenceCurveRequest(_StrictModel):
    fonte: FonteCoerencia = "ntfidf"
    metrica: Literal["c_v", "c_npmi", "c_uci", "u_mass"] = "c_v"
    top_n: int = Field(default=5, ge=2, le=30)
    janela: int = Field(default=0, ge=0, le=200)
    scope: Literal["initial", "final"] = "initial"


# Resumo de um conjunto de tópicos externos importado. ``cobertura`` é
# a da projeção de agora (``None`` sem modelo para projetar);
# ``aproveitamento`` é o que o usuário digitou na importação.
class ExternalTopicSetSummary(_StrictModel):
    id: str
    fonte: str
    nome: str
    formato: Literal["iramuteq", "csv_largo", "csv_longo", "txt"]
    arquivo: str
    importado_em: str
    n_topicos: int
    cobertura: float | None = None
    aproveitamento: float | None = None


# Um termo original e o token em que a projeção o transformou.
class ExternalTermPreview(_StrictModel):
    original: str
    token: str | None = None
    status: Literal["ok", "stopword", "fora", "ngrama"]


# Um tópico externo projetado no espaço do token do corpus.
class ExternalTopicPreview(_StrictModel):
    n: int
    rotulo: str | None = None
    termos: list[ExternalTermPreview]
    cobertura: float


# Prévia de um arquivo (antes de importar) ou de um conjunto salvo
# (``conjunto`` preenchido): os tópicos com a projeção recalculada agora,
# a cobertura e os avisos.
class ExternalSetPreview(_StrictModel):
    formato: Literal["iramuteq", "csv_largo", "csv_longo", "txt"]
    arquivo: str
    nome_sugerido: str
    cobertura: float
    avisos: list[dict[str, Any]] = Field(default_factory=list)
    topicos: list[ExternalTopicPreview]
    conjunto: ExternalTopicSetSummary | None = None


# Resposta da exclusão: a lista que sobrou e as duas matrizes já sem as
# rodadas do conjunto.
class ExternalSetDeleted(_StrictModel):
    conjuntos: list[ExternalTopicSetSummary]
    initial: CoherenceState
    final: CoherenceState
    curva_initial: CoherenceCurveState
    curva_final: CoherenceCurveState


# Rede global de palavras — todos os nós coexistem num único layout 2D,
# sem palavra "central". Tamanho do nó vem da contagem global
# da palavra no corpus. ``community`` é o id da comunidade detectada
# (Louvain/greedy_modularity/label_propagation) quando
# ``metodo_cor="comunidade"``, ou o índice do tópico de pertença
# (maior χ² entre os tópicos aos quais a palavra pertence) quando
# ``metodo_cor="topico_pertenca"``  — ``None`` quando a detecção de
# comunidades está desligada ou a palavra não pertence a nenhum tópico.
# ``topic_connections`` lista todos os tópicos aos quais a palavra
# pertence, usado pelo frontend para as abas do modal de textos
# representativos.
class GlobalWordNode(_StrictModel):
    word: str
    x: float
    y: float
    count: int
    community: int | None
    topic_connections: list[int] | None = None
    # Seis medidas, cada uma em escalado (fração do mais central da rede,
    # medida ÷ maior) e bruto ("central quanto" — o único que compara
    # entre redes e entre configurações da mesma rede).
    centrality_degree: float | None = None
    centrality_degree_raw: float | None = None
    centrality_strength: float | None = None
    centrality_strength_raw: float | None = None
    centrality_opsahl: float | None = None
    centrality_opsahl_raw: float | None = None
    centrality_closeness: float | None = None
    centrality_closeness_raw: float | None = None
    centrality_betweenness: float | None = None
    centrality_betweenness_raw: float | None = None
    centrality_eigenvector: float | None = None
    centrality_eigenvector_raw: float | None = None


# Peso da aresta carrega NPMI ∈ (-1, 1) para ``kind=npmi``, contagem
# de coocorrência para ``coocorrencia``, similaridade ∈ [0, 1]
# para ``semantica`` ou Jaccard ∈ [0, 1] para ``jaccard``. Source/target indexam ``nodes`` por posição.
# label/title/width são pré-computados pelo backend
# (escalonamento normalizado, rótulo formatado por kind).
class GlobalWordEdge(_StrictModel):
    source: int
    target: int
    weight: float
    label: str = ""
    title: str = ""
    width: float = 1.0
    # As quatro medidas do par, qualquer que seja a medida da rede:
    # documentos com os dois termos a até k termos, NPMI, similaridade e
    # Jaccard. Na coocorrência o N é o próprio peso. O ``title`` repete o
    # par de medidas em texto, para o viewer de pacotes antigos.
    n_docs: int | None = None
    npmi: float | None = None
    simi: float | None = None
    jaccard: float | None = None
    # ``True`` quando a ligação veio da árvore máxima, ``False`` quando é
    # uma complementar reintroduzida pelo percentil. ``None`` quando a
    # árvore não se aplica — sem redução, ou ligação por χ² na rede
    # enriquecida. O filtro de visualização separa os dois recortes por
    # aqui, sem ida ao servidor.
    na_arvore: bool | None = None
    # ``True`` na ponte de "Manter a rede conectada": ligação fora do grafo
    # de base que une dois pedaços da rede (pode ser negativa). Nunca entra
    # no filtro de peso nem nas medidas, salvo a positiva no modo "sobre a
    # rede desenhada".
    bridge: bool = False


class GlobalWordNetworkResult(_StrictModel):
    kind: Literal["npmi", "coocorrencia", "semantica", "jaccard"]
    nodes: list[GlobalWordNode]
    edges: list[GlobalWordEdge]
    n_words_total: int
    min_count_used: int
    # Sobre qual grafo as centralidades foram medidas: o do corte por
    # percentil ("completo") ou a árvore que está na tela ("desenhado").
    centrality_base: Literal["completo", "desenhado"] = "completo"
    # Pedaços do desenho (nó solto conta como um) e pontes acrescentadas
    # por "Manter a rede conectada". O cabeçalho mostra os dois.
    n_components: int = 0
    n_bridges: int = 0
    # Modularidade Q (gama = 1) da partição em comunidades, medida no mesmo
    # grafo em que ela foi encontrada; ``None`` sem detecção de comunidades.
    modularity: float | None = None
    # Versão do modelo que produziu a rede (impressão digital curta): muda
    # quando o modelo é refeito ou refinado, não quando um tópico é
    # renomeado. Os nomes de comunidade se guardam junto com ela.
    model_version: str | None = None


# Rede de tópicos enriquecida.
# Cada nó é tópico, palavra característica (χ²) ou metadado significativo
# (χ²); arestas conectam tópico↔tópico (similaridade semântica),
# tópico↔palavra (χ²) e tópico↔metadado (χ²). Renderizado no front
# via vis.js.
#
# Campos por tipo de nó:
#   topic    — centralidades (degree/closeness/betweenness/eigenvector),
#              community, top_words (união das palavras características,
#              ordenada por grau de convergência) e as três listas por
#              método (words_tfidf/words_simi/words_chi2), que o front usa
#              para marcar cada palavra da lista única
#   word     — f_count (ocorrências entre os documentos retidos, sem
#              outliers), topic_connections (topic_n
#              dos tópicos conectados — para tooltip e modais), primary_topic
#              (tópico "dono" da palavra para fins de coloração: maior χ²
#              entre os vizinhos, com fallback para maior N-TF-IDF)
#   metadata — apenas os campos base
class EnrichedTopicNode(_StrictModel):
    kind: Literal["topic", "word", "metadata"]
    id: str
    label: str
    x: float
    y: float
    count: int
    topic_n: int | None
    community: int | None
    # Campos de tópico
    # Seis medidas, cada uma em escalado (fração do mais central da rede,
    # medida ÷ maior) e bruto ("central quanto" — o único que compara
    # entre redes e entre configurações da mesma rede).
    centrality_degree: float | None = None
    centrality_degree_raw: float | None = None
    centrality_strength: float | None = None
    centrality_strength_raw: float | None = None
    centrality_opsahl: float | None = None
    centrality_opsahl_raw: float | None = None
    centrality_closeness: float | None = None
    centrality_closeness_raw: float | None = None
    centrality_betweenness: float | None = None
    centrality_betweenness_raw: float | None = None
    centrality_eigenvector: float | None = None
    centrality_eigenvector_raw: float | None = None
    top_words: list[str] | None = None
    # Variáveis de metadado associadas ao tópico pelo χ², da mais
    # associada à menos. Não é o que o desenho mostra: o corte de
    # ``max_metadados_por_topico`` vale para os nós, não para esta lista.
    top_metadata: list[str] | None = None
    words_tfidf: list[str] | None = None
    words_simi: list[str] | None = None
    words_chi2: list[str] | None = None
    # Campos de palavra
    f_count: int | None = None
    topic_connections: list[int] | None = None
    primary_topic: int | None = None


# ``label`` carrega a string formatada já com prefixo do tipo de
# ligação: ``"Sim=0.42"`` para tópico↔tópico, ``"χ²=12.5"`` para
# tópico↔palavra e tópico↔metadado. ``kind`` permite o front colorir
# / estilizar diferentemente sem reparsear o label.
class EnrichedTopicEdge(_StrictModel):
    source: int
    target: int
    weight: float
    kind: Literal["topic-topic", "topic-word", "topic-metadata"]
    label: str
    # Valor original da ligação e o mesmo valor dividido pelo maior do seu
    # tipo nesta rede (0 a 1; negativo só na ponte). O bruto é o comparável
    # entre redes; o escalado é leitura heurística e só vale aqui.
    # Preenchidos na similaridade tópico↔tópico e no χ² tópico↔metadado
    # (nos dois, o escalado é o próprio ``weight``). ``None`` em
    # tópico↔palavra: o peso ali soma três lentes, e o χ² dela vai no
    # rótulo, já como "bruto | escalado".
    weight_raw: float | None = None
    weight_scaled: float | None = None
    # Tópico↔termo e tópico↔metadado: documentos do tópico com o termo ou
    # a categoria, e a significância do χ² ("*", "**", "***"; ``None`` se o
    # par não é significativo). ``None`` nos dois em tópico↔tópico.
    n_docs: int | None = None
    sig: str | None = None
    # Tópico↔termo: os escores de cada lente, ``None`` na lente que não pôs
    # o termo entre os do tópico. N-TF-IDF vem dividido pelo maior do
    # tópico; N-Simi e χ² vêm brutos (cosseno V3 absoluto) e divididos pelo
    # maior do tópico. O ``weight`` é a média das três lentes divididas
    # pelo maior do tópico (a lente ausente conta zero).
    tfidf: float | None = None
    simi: float | None = None
    simi_scaled: float | None = None
    chi2: float | None = None
    chi2_scaled: float | None = None
    # ``True`` quando a ligação veio da árvore máxima, ``False`` quando é
    # uma complementar reintroduzida pelo percentil. ``None`` quando a
    # árvore não se aplica — sem redução, ou ligação por χ² na rede
    # enriquecida. O filtro de visualização separa os dois recortes por
    # aqui, sem ida ao servidor.
    na_arvore: bool | None = None
    # ``True`` na ponte de "Manter a rede conectada": ligação fora do grafo
    # de base que une dois pedaços da rede (pode ser negativa). Nunca entra
    # no filtro de peso nem nas medidas, salvo a positiva no modo "sobre a
    # rede desenhada".
    bridge: bool = False


class EnrichedTopicsNetworkResult(_StrictModel):
    nodes: list[EnrichedTopicNode]
    edges: list[EnrichedTopicEdge]
    n_topics: int
    n_words: int
    n_metadata: int
    centrality_base: Literal["completo", "desenhado"] = "completo"
    # Pedaços do desenho (nó solto conta como um) e pontes acrescentadas
    # por "Manter a rede conectada". O cabeçalho mostra os dois.
    n_components: int = 0
    n_bridges: int = 0
    # Modularidade Q (gama = 1) da partição em comunidades, medida no mesmo
    # grafo em que ela foi encontrada; ``None`` sem detecção de comunidades.
    modularity: float | None = None
    # Versão do modelo que produziu a rede (ver ``GlobalWordNetworkResult``).
    model_version: str | None = None


# Um pedaço de texto representativo de tópico, com marcação inline
# preservada em spans estruturados (em vez de HTML pronto). O frontend
# estiliza cada span pela combinação de ``marks`` que carrega:
#
#   - ``"tfidf"`` — palavra está em ``topicos_iatexto`` (sublinhado)
#   - ``"simi"``  — palavra está em ``topicos_similaridades`` (itálico)
#   - ``"chi2"``  — palavra está em ``topicos_chi2`` com χ² > 0 (negrito)
#   - ``"search"`` — trecho que casa a busca, ou ocorrência do termo do
#     chip de especificidade ativo
#   - ``"target_far"`` — no modal de coocorrência com janela, ocorrência
#     de um dos dois termos sem o outro a até ``janela`` termos (realce
#     leve; a que tem o outro por perto fica com ``"target"``)
#
# Spans sem ``marks`` são texto puro (espaços, pontuação, palavras
# fora do vocabulário do tópico). Lista ordenada — concatenar ``text``
# de todos os spans em ordem reconstrói o texto bruto original.
# O grau de convergência (1/2/3) é simplesmente
# ``len(marks)`` — não duplicamos esse campo no schema.
class HighlightedSpan(_StrictModel):
    text: str
    marks: list[
        Literal[
            "tfidf",
            "simi",
            "chi2",
            "target",
            "target_far",
            "search",
        ]
    ]


# Item de metadado anexado a um texto representativo. ``associated``
# indica se essa string aparece em ``chi2.variaveis_associadas[topic_n]``
# (chi² > 0 contra o tópico) — o front a destaca com fonte mais escura.
class HighlightedMetadataItem(_StrictModel):
    value: str
    associated: bool


# Scores são ``None`` na variante sem recorte de tópico (busca no
# corpus geral) — não há N-TF-IDF/N-Simi/χ² tópico-agnósticos prontos.
#
# ``doc_topic_n`` só vem preenchido nessa mesma variante: é o tópico real
# do documento (``-1`` para não classificado), que a aba "Corpus geral"
# mostra como uma tag colorida no lugar da linha de escore que não existe
# ali. Nas variantes por tópico é sempre ``None`` — todo item da página já
# pertence ao único tópico que o cabeçalho do resultado nomeia, e repetir
# o número em cada linha não diria nada de novo.
class HighlightedTextDoc(_StrictModel):
    doc_id: str
    rank: int
    doc_topic_n: int | None = None
    score_tfidf: float | None = None
    score_simi: float | None = None
    score_chi2: float | None = None
    score: float | None = None
    metadata: list[HighlightedMetadataItem]
    spans: list[HighlightedSpan]
    # Modal de coocorrência com janela: ``True`` no documento que tem os
    # dois termos, mas nunca a até ``janela`` termos um do outro. ``None``
    # fora desse modal.
    out_of_window: bool | None = None


# ``topic_n``/``topic_color`` são ``None`` na variante de busca sem
# recorte de tópico (corpus geral) — ``topic_label`` vira "Corpus geral".
#
# ``total`` é a contagem exata de documentos que casam a consulta, e
# ``offset`` a posição do primeiro item de ``items`` dentro dela: o modal
# pagina sobre esses dois em vez de adivinhar quando a lista acabou.
class HighlightedTextsResult(_StrictModel):
    topic_n: int | None
    topic_label: str
    topic_color: str | None
    items: list[HighlightedTextDoc]
    total: int = 0
    offset: int = 0
    # Modal de coocorrência com janela: documentos com o par a até
    # ``janela`` termos (o N da ligação na rede) e com os dois termos em
    # qualquer posição. ``None`` fora desse modal.
    pair_near: int | None = None
    pair_any: int | None = None
    # Bytes médios do texto bruto por documento do corpus: o front estima
    # com eles o tamanho do conjunto exportado (aviso a partir de 2000).
    # Só os característicos e o tópico inicial preenchem.
    bytes_per_doc: float | None = None


# Um bloco de texto corrido dentro de um texto do corpus: um segmento, na
# posição em que ele aparece no texto original.
#
# ``topic_n`` é o tópico do documento (``-1`` para não classificado) e
# ``None`` quando o segmento NÃO virou documento — a retenção da Etapa 03
# o excluiu por não ter vocabulário válido. É o análogo do preto do
# IRaMuTeQ: o trecho continua na tela, em cinza, para o corpus lido ser o
# corpus inteiro. ``doc_id`` acompanha: preenchido só no bloco que é
# documento.
#
# Sem escore nenhum, de propósito: a aba é leitura corrida, e a única
# informação não-textual por bloco é a que diz onde ele foi parar.
class CorpusBlock(_StrictModel):
    doc_id: str | None = None
    topic_n: int | None = None
    spans: list[HighlightedSpan]


# Quanto de um texto cada tópico ocupa — uma entrada por tópico presente,
# em ordem decrescente. ``share`` é a fração dos BLOCOS do texto (inclusive
# os excluídos, que entram como ``topic_n: null``), então as entradas somam
# 1,0 e a barra de composição do cabeçalho cobre o texto inteiro.
class CorpusComposition(_StrictModel):
    topic_n: int | None = None
    share: float


# Um texto do corpus: o número que o analista lê, as variáveis de contexto
# e os blocos em ordem natural.
#
# ``metadata`` vem do PRIMEIRO documento do texto, e não bloco a bloco:
# segmentos do mesmo texto repetem as mesmas variáveis, e repeti-las em
# cada bloco enterraria o texto sob o cabeçalho. Sai vazia no texto que
# perdeu todos os segmentos na retenção — não há documento de onde lê-la,
# e inventar a linha a partir de outra fonte misturaria dois formatos de
# rótulo na mesma coluna da tela.
#
# ``associated`` é sempre ``false`` aqui: um texto pode atravessar vários
# tópicos, então não há um χ² único contra o qual testar a variável.
class CorpusText(_StrictModel):
    text_n: int
    metadata: list[HighlightedMetadataItem]
    n_docs: int
    composition: list[CorpusComposition]
    blocks: list[CorpusBlock]


# Uma página da aba "Corpus". ``total`` é o número de TEXTOS que casam a
# consulta (não de documentos), e ``offset`` a posição do primeiro item
# dentro dela.
#
# ``suggested_page_size`` é o padrão que o front adota na primeira abertura:
# o tamanho médio dos textos decide quantos cabem numa página legível. O
# usuário troca no seletor do rodapé como em qualquer outra consulta, e a
# escolha dele prevalece.
class CorpusTextsResult(_StrictModel):
    items: list[CorpusText]
    total: int = 0
    offset: int = 0
    suggested_page_size: int = 10
    # Bytes médios do texto bruto por texto do corpus, para a estimativa
    # de tamanho do export da aba.
    bytes_per_text: float | None = None


# Um valor de variável de contexto, do jeito que o filtro da aba "Corpus"
# precisa dele: ``value`` é o rótulo interno, que volta na consulta, e
# ``label`` é o que se lê — a categoria sem o nome da variável na frente.
#
# ``label`` vazio é a variável booleana, cuja dummy tem o nome puro da
# variável e cujo único valor é "está presente". Quem escreve esse texto é
# o front, que tem o i18n.
class CorpusFacetValue(_StrictModel):
    value: str
    label: str = ""
    n_texts: int = 0


# Os valores de UMA variável de contexto, do mais frequente ao menos.
# ``truncated`` avisa que a lista foi cortada no teto: uma variável
# descritiva pode ter quase um valor distinto por documento, e a lista
# inteira não seria nem filtro nem tela.
class CorpusFacetVariable(_StrictModel):
    name: str
    values: list[CorpusFacetValue]
    truncated: bool = False


# O que o modal de filtro da aba "Corpus" precisa saber antes de abrir: as
# variáveis com seus valores e o maior número de documentos que um texto
# tem, que é o teto do filtro por quantidade.
class CorpusFacetsResult(_StrictModel):
    variables: list[CorpusFacetVariable]
    max_docs: int = 0


# Uma modalidade de metadado para o editor de máscara da Etapa 07.
#
# ``display`` é a string EXATA que os payloads da Etapa 08 carregam — a
# dummy ``Coluna_Valor`` das modalidades da análise ou o ``Coluna: valor``
# das descritivas —, e é por ela que o front faz o lookup na renderização.
# ``key`` é a chave da máscara, ``"coluna original|valor original"``: o
# encurtamento de ``metadata_labels`` muda quando o teto de caracteres
# muda, e uma máscara chaveada pelo curto se desmancharia sozinha.
#
# ``original`` vem preenchido em TODA entrada, inclusive quando é igual ao
# curto. O mapa de ``metadados_rotulos`` só guarda o que foi encurtado, e
# deixar o front escolher entre ``mapa[curto]`` e ``curto`` plantaria do
# lado de cá da API a armadilha que o mapa já tem do lado de lá.
#
# ``boolean`` marca a única modalidade de uma variável booleana. Ela entra
# no χ² com o nome puro da variável, sem sufixo, e o ``label`` dela é a
# face verdadeira da coluna (``True`` ou ``1``) em vez de vazio — é o que
# o editor mostra, para que a linha diga qual face está sendo nomeada.
#
# ``n`` é o número de documentos da categoria, só nas de análise: a seleção
# de categorias da AC e da rede o mostra e ordena por ele.
class MetadataLabelValue(_StrictModel):
    key: str
    display: str
    label: str = ""
    original: str = ""
    boolean: bool = False
    n: int | None = None


# As modalidades de UMA variável de metadado, agrupadas pelo papel que ela
# tem nos resultados: ``analysis`` é o que pode virar variável associada
# (entra no χ², na AC e na rede tripartite), ``descriptive`` é o que só
# descreve o documento e aparece na linha de metadados, na aba "Corpus" e
# no hover do UMAP.
#
# ``rare`` conta as modalidades que caíram no piso de ocorrências das
# dummies: elas não aparecem em superfície nenhuma, então não viram
# entrada — só o número, para que a lista não pareça incompleta.
#
# ``key`` é a chave da máscara para o NOME da variável, que é uma entrada
# própria: "Gênero" vira "Gender" sem que nenhuma modalidade mude. Ela é
# ``"*coluna original"``, e não pode colidir com chave de modalidade
# porque toda chave de modalidade tem o separador ``"|"``.
#
# ``wizard_label`` é o rótulo que o usuário deu à variável na Etapa 01,
# vazio quando não renomeou. É a base que a máscara sobrepõe; vem na
# resposta e não no inventário memoizado, porque muda sem refazer o modelo.
class MetadataLabelVariable(_StrictModel):
    name: str
    key: str = ""
    original: str = ""
    group: str = "analysis"
    values: list[MetadataLabelValue]
    total: int = 0
    truncated: bool = False
    rare: int = 0
    wizard_label: str = ""


# Variável que não chega a superfície nenhuma dos resultados, com o motivo.
# Não tem modalidade para editar — está aqui como diagnóstico, porque dois
# dos motivos o usuário resolve retipando a variável na Etapa 01.
class MetadataLabelExcluded(_StrictModel):
    name: str
    original: str = ""
    reason: str
    modalities: int = 0


# O inventário de rótulos de metadado: tudo que o editor de máscara mostra
# e tudo que o front precisa para resolver a máscara na renderização.
class MetadataLabelsResult(_StrictModel):
    variables: list[MetadataLabelVariable]
    excluded: list[MetadataLabelExcluded] = []


# Um termo do núcleo do vocabulário. ``term`` é a chave da máscara e a
# string que os payloads da Etapa 08 carregam — as duas coisas, porque no
# vocabulário o termo canônico já é a chave.
#
# ``topics`` é em quantos tópicos o termo é característico e ``topic_ids``
# quais, em ordem crescente: é o que o editor usa para agrupar os termos
# por tópico. ``n_docs`` é o N da Etapa 08, o nº de documentos
# classificados em que o termo ocorre — a outra ordem do editor.
class VocabularyCoreTerm(_StrictModel):
    term: str
    topics: int = 0
    topic_ids: list[int] = Field(default_factory=list)
    n_docs: int = 0


# O núcleo do vocabulário — a união dos termos característicos dos
# tópicos. ``vocabulary_total`` é o tamanho do vocabulário atual inteiro,
# que é maior: o que está fora do núcleo entra pela busca ou pelo CSV.
class VocabularyCoreResult(_StrictModel):
    terms: list[VocabularyCoreTerm]
    vocabulary_total: int = 0


# A máscara de vocabulário confrontada com o vocabulário atual. Máscara
# não é podada automaticamente (o termo volta quando o ``min_df`` volta),
# então ``outside`` é o relato que substitui a poda: os termos com rótulo
# que a seleção atual não tem mais, para o usuário decidir.
class VocabularyMaskAudit(_StrictModel):
    name: str
    covered: int = 0
    vocabulary_total: int = 0
    outside: list[str] = []


# Quantos documentos de um tópico carregam a palavra. ``topic_n = -1`` é a
# faixa dos não classificados.
class WordTopicDocs(_StrictModel):
    topic_n: int
    docs: int


# Um tópico na fila de abas de um modal de textos — sempre um em que o
# alvo CARACTERIZA (vocabulário característico, para palavra; variáveis
# associadas, para metadado). Não há campo dizendo isso porque não há o
# contrário: tópicos onde o alvo só ocorre sem caracterizar, e a faixa de
# não classificados (que por definição nunca caracteriza nada), não geram
# linha aqui — esses documentos só aparecem na aba "Corpus geral".
#
# ``docs`` conta os documentos DAQUELE tópico que carregam o alvo, e é o
# que o subtítulo do modal mostra ao trocar de aba; ``label`` já vem sem o
# prefixo "N - ", que o modal repetiria ao lado do número.
class TargetTopicRow(_StrictModel):
    topic_n: int
    label: str
    docs: int
    chi2: float | None = None


# Onde um alvo (palavra ou categoria de metadado) vive no corpus. É o que
# o modal de textos consulta para montar a fila de abas, seja qual for a
# tela que o abriu. ``total_docs`` cobre o corpus inteiro, outliers
# incluídos, e é o total da aba "Corpus geral"; ``classified_docs`` é o
# subconjunto que caiu em algum tópico (exclui a faixa -1) e é o N
# (contingência) do título do modal — a mesma base da coluna N da tabela
# de vocabulário. ``total_occurrences`` é o F na mesma base, e só existe
# para palavra: metadado é atributo do documento, não tem ocorrência.
class TargetTopicsResult(_StrictModel):
    target: str
    topics: list[TargetTopicRow]
    total_docs: int
    classified_docs: int
    total_occurrences: int | None = None


# Live preview do pré-processamento.
# Request carrega o snapshot do PreprocInput que o usuário tem
# aberto na Etapa 03. O backend monta um PreProcessadorTexto
# único-uso e aplica ao primeiro doc do corpus carregado.
class PreprocPreviewRequest(_StrictModel):
    preproc: PreprocInput
    # A limpeza da Etapa 02 como está na tela; ausente, vale a do estado salvo.
    cleaning: CleaningInput | None = None
    # ``max_chars`` limita o trecho de entrada — desempenho importa
    # porque essa rota dispara on-change com debounce.
    max_chars: int = Field(default=300, ge=50, le=5000)
    doc_index: int = Field(default=0, ge=0)


# Stats da etapa de segmentação que a Etapa 02
# mostra após Executar. ``n_textos`` = nº de textos do load original;
# ``n_segmentos`` = nº de linhas em df_segmentado; ``foi_segmentado``
# indica se segmentação por parágrafos / janela mudou row count.
# ``n_paragrafos`` = unidades intermediárias (pós-split de parágrafos,
# pré-janela deslizante), 0 quando não houve segmentação por parágrafo;
# default para projetos salvos sem esta chave.
class SegmentStatsResult(_StrictModel):
    n_textos: int
    n_segmentos: int
    foi_segmentado: bool
    linguas_utilizadas: list[str]
    n_paragrafos: int = 0
    # Ajuste de sentenças e histograma:
    # totais do ajuste, distribuições em ocorrências (``{"n": quantos}``) e
    # a quebra de linha e a janela com que a etapa rodou, para o front
    # saber quando o histograma de sentenças não vale mais.
    contagem_sentencas: dict[str, int] = Field(default_factory=dict)
    distribuicao: dict[str, dict[str, int]] = Field(default_factory=dict)
    quebra_de_linha: Literal["ignore", "sentence", "paragraph"] | None = None
    janela: bool = False
    # Documentos que a Etapa 03 descartou sem vocabulário válido (0 antes
    # dela).
    n_segmentos_excluidos: int = 0
    # Documentos por texto (``minimo``, ``mediana``, ``media``, ``maximo``),
    # contando com zero o texto que não gerou nenhum.
    documentos_por_texto: dict[str, float] | None = None
    # O que a limpeza tirou do corpus, por tipo (S1): ``links``,
    # ``hashtags``, ``references``, ``emails``, ``emojis``.
    contagem_limpeza: dict[str, int] = Field(default_factory=dict)


# Um trecho que a segmentação excluiu, para o modal da Etapa 02. ``index``
# é o índice 0-based do texto de origem.
class ExcludedPassageRow(_StrictModel):
    index: int
    passage: str
    occurrences: int
    reason: Literal["short", "long", "noContent"]


# Página do modal de trechos excluídos. ``counts`` traz quantos há de cada
# motivo (sem o filtro), para os filtros do modal.
class ExcludedPassagesPage(_StrictModel):
    rows: list[ExcludedPassageRow]
    total: int
    counts: dict[str, int] = Field(default_factory=dict)
    page: int
    page_size: int


# Colunas de metadados que de fato contêm datas
# reconhecíveis — o seletor da série temporal lista só estas (em vez
# de todas, evitando o usuário escolher uma coluna não-temporal que
# só erraria ao clicar).
class DateColumn(_StrictModel):
    name: str
    valid_fraction: float  # fração dos valores que parseou como data
    n_total: int  # nº de valores não-nulos na coluna
    detection: DateFormatDetection | None = None


class DateColumnsResult(_StrictModel):
    columns: list[DateColumn]


# Faixa anotada do trecho original na pré-visualização da Etapa 03.
# ``kind`` diz o que o pipeline fez com o pedaço: ``sep`` para espaços e
# pontuação que nunca chegam a virar palavra, ``kept`` para a palavra que
# sobrevive e ``removed`` para a que é descartada. ``reason`` só aparece
# em ``removed`` (o frontend traduz o código para o tooltip) e ``form``
# só em ``kept``, quando a forma final difere da escrita no original.
class PreprocPreviewSpan(_StrictModel):
    text: str
    kind: Literal["sep", "kept", "removed"]
    reason: str | None = None
    form: str | None = None


class PreprocPreviewResult(_StrictModel):
    original: str
    processed: str
    lingua_usada: str
    doc_index: int
    total_docs: int
    # Cobre o ``original`` inteiro, em ordem: concatenar os ``text`` das
    # faixas reconstrói o trecho caractere a caractere. Vazio quando a
    # anotação falha, caso em que a UI cai para o texto sem marcação.
    spans: list[PreprocPreviewSpan] = Field(default_factory=list)
    # Lista efetiva de stopwords que será usada (idioma + customizações),
    # ordenada alfabeticamente. Vazia quando remocao_stopwords é False.
    effective_stopwords: list[str] = Field(default_factory=list)


# Live preview da segmentação — Etapa 02.
# Replica a lógica de ``segment.py`` num único documento sem
# exigir que o pipeline completo tenha rodado. ``lang`` é o idioma
# default para o sentencizer spaCy (sobrescrito por linguistica_series
# se disponível).
class SegmentPreviewRequest(_StrictModel):
    unit: UnitInput
    max_chars: int = Field(default=3000, ge=100, le=5000)
    doc_index: int = Field(default=0, ge=0)
    lang: str = Field(default="pt")


# O que o ajuste de sentenças fez num ponto do texto original da prévia:
# trecho excluído (com o motivo), curta fundida a uma vizinha, ou corte de
# uma longa (ponto, ``start == end``). Posições em caracteres de ``original``.
class SegmentMark(_StrictModel):
    start: int
    end: int
    kind: Literal["excluded", "merged", "cut"]
    reason: Literal["short", "long", "noContent"] | None = None


# O que a limpeza tira do original da prévia da Etapa 02, com o
# motivo. Posições em caracteres de ``original``.
class CleaningMark(_StrictModel):
    start: int
    end: int
    reason: Literal["link", "hashtag", "mention", "emoji", "underline"]


class SegmentPreviewResult(_StrictModel):
    original: str
    segments: list[str]
    marks: list[SegmentMark] = Field(default_factory=list)
    cleaned: list[CleaningMark] = Field(default_factory=list)
    # As mesmas faixas por documento, em posições de cada ``segments[i]``.
    segments_cleaned: list[list[CleaningMark]] = Field(default_factory=list)
    doc_index: int
    total_docs: int


# Tabelas paginadas pra Etapa 04.
class FormaAssociada(_StrictModel):
    # Uma forma original que colapsou no lema/stem, com quantas vezes
    # ela apareceu no corpus (valor de ``dict_formas_associadas[palavra]
    # [forma]``). É a "ocorrência em si" exibida na coluna da Etapa 04.
    forma: str
    contagem: int
    # Nome Unicode quando a forma é um emoji, para o balão.
    nome_emoji: str | None = None


class VocabularyStatsRow(_StrictModel):
    palavra: str
    # Nome Unicode quando o termo é um emoji, para o balão.
    nome_emoji: str | None = None
    contingencia: int  # N — número de documentos com a palavra
    frequencia: int  # F — contagem total
    tfidf_medio: float
    # Quando lemma/stem estão ativos,
    # cada palavra processada agrega várias formas originais.
    # ``formas_associadas`` é a lista das formas (top-N por contagem)
    # COM sua contagem de ocorrências — é o que a coluna "Formas
    # originais" da Etapa 04 exibe. ``n_formas`` é o nº TOTAL de formas
    # distintas que colapsaram (usado pelo front para o indicador "+N"
    # quando passa do cap). Ambos vazios/zero quando o pré-proc rodou
    # SEM lemma/stem (1 forma processada == 1 forma original).
    n_formas: int = 0
    formas_associadas: list[FormaAssociada] = Field(default_factory=list)
    # Idiomas de onde este token veio. Vazio em corpus monolíngue, onde a
    # informação seria redundante. Em multilíngue é o que distingue as duas
    # linhas que a mesma forma de superfície pode gerar: "genes" reduz a
    # "gene" em português e permanece "genes" em francês, e sem a marca de
    # idioma as duas linhas parecem um erro de deduplicação.
    linguas: list[str] = Field(default_factory=list)
    # A palavra é, ela mesma, uma forma que ocorre no corpus e que a
    # normalização reduz a OUTRA coisa — ``reduz_para`` é essa outra coisa, ou
    # ``None`` quando não é o caso; ``forma_e_stopword`` é a variante em que
    # ela é descartada em vez de reduzida.
    #
    # Acontece porque os dicionários de lema são encadeados ("avancées →
    # avancée → avancé → avancer") e a lematização aplica UM passo: o token
    # ``avancé`` desta linha é feito de "avancée", enquanto a forma "avancé"
    # do texto vai para "avancer" e vira outra linha. Sem a marca as duas
    # parecem uma falha de deduplicação, e a correção óbvia — escrever
    # ``avancé → avancer`` no dicionário do projeto — não é óbvia nenhuma.
    reduz_para: str | None = None
    forma_e_stopword: bool = False


class VocabularyStatsPage(_StrictModel):
    rows: list[VocabularyStatsRow]
    page: int
    page_size: int
    total: int


class StopwordRow(_StrictModel):
    stopword: str
    contagem: int
    # Por que a forma saiu, na configuração da última execução: ``lista``,
    # ``personalizada`` ou ``descarte`` (correção ``forma → ∅``). ``via`` é o
    # token pelo qual a remoção a alcançou, quando não foi a própria forma
    # (``sistemas`` sai pela lista via ``sistema``). ``grupo`` só vem na
    # personalizada escrita como a própria forma: quantas outras formas
    # voltariam junto se ela saísse da lista.
    motivo: str | None = None
    via: str | None = None
    grupo: int | None = None


class StopwordsPage(_StrictModel):
    rows: list[StopwordRow]
    page: int
    page_size: int
    total: int


class StopCandidatesRequest(_StrictModel):
    palavras: list[str] = Field(default_factory=list, max_length=5000)


# Uma forma de outra linha do vocabulário que a entrada também alcançaria.
class AlcanceExtra(_StrictModel):
    forma: str
    linha: str


# O que marcar uma linha do vocabulário como stopword grava na lista:
# ``tokens`` são os tokens de antes do stem e da remoção de acentos, que é
# onde a lista age; ``formas`` é a linha inteira, para achar palavras a
# preservar em conflito.
class StopCandidate(_StrictModel):
    tokens: list[str]
    formas: list[str]
    alcanca: list[AlcanceExtra] = Field(default_factory=list)


class StopCandidatesResult(_StrictModel):
    linhas: dict[str, StopCandidate]


__all__ = [
    "AlcanceExtra",
    "CleaningInput",
    "CoherenceInput",
    "CoherenceRun",
    "CoherenceRunRequest",
    "CoherenceState",
    "CoherenceTopicScore",
    "CorpusBlock",
    "CorpusComposition",
    "CorpusFacetValue",
    "CorpusFacetVariable",
    "CorpusFacetsResult",
    "CorpusFile",
    "CorpusInput",
    "CorpusText",
    "CorpusTextsResult",
    "CorpusUploadResponse",
    "CreateJobRequest",
    "DateColumn",
    "DateColumnsResult",
    "DendrogramJoin",
    "DendrogramLeaf",
    "DendrogramResult",
    "EmbedInput",
    "EnrichedTopicEdge",
    "EnrichedTopicNode",
    "EnrichedTopicsNetworkResult",
    "FormaAssociada",
    "FrontendState",
    "GlobalWordEdge",
    "GlobalWordNetworkResult",
    "GlobalWordNode",
    "HighlightedMetadataItem",
    "HighlightedSpan",
    "HighlightedTextDoc",
    "HighlightedTextsResult",
    "JobInfo",
    "LexicalInput",
    "LexicalResult",
    "MaskActivateRequest",
    "MaskActivateResponse",
    "MaskCreateRequest",
    "MaskPatchRequest",
    "MaskScopeResult",
    "MaskSummary",
    "MasksResult",
    "MetadataInput",
    "MetadataLabelExcluded",
    "MetadataLabelValue",
    "MetadataLabelVariable",
    "MetadataLabelsResult",
    "MetadataVariable",
    "OutliersPreviewResult",
    "PreFusionTopic",
    "PreprocInput",
    "PreprocPreviewRequest",
    "PreprocPreviewResult",
    "ProjectDetailsRequest",
    "ProjectImportResponse",
    "RefineExcludeRequest",
    "RefineFusionRequest",
    "RefineInput",
    "RefineLabelsRequest",
    "RefineOutliersRequest",
    "RefineResponse",
    "RefineState",
    "RefineTopicLabelRequest",
    "ResultsInput",
    "RunProgress",
    "RunStageRequest",
    "RunStageResponse",
    "RunStatusResponse",
    "SegmentPreviewRequest",
    "SegmentPreviewResult",
    "SegmentStatsResult",
    "SpreadsheetMeta",
    "StopCandidate",
    "StopCandidatesRequest",
    "StopCandidatesResult",
    "StopwordRow",
    "StopwordsPage",
    "TargetTopicRow",
    "TargetTopicsResult",
    "TopicDetailDoc",
    "TopicDetailResult",
    "TopicMetadataResult",
    "TopicMetadataRow",
    "TopicStatsSummary",
    "TopicSummary",
    "TopicVocabularyResult",
    "TopicVocabularyRow",
    "TopicsInput",
    "TopicsResult",
    "UmapPoint",
    "UmapResult",
    "UmapTopicCentroid",
    "UnitInput",
    "UpdateStateRequest",
    "VocabularyCoreResult",
    "VocabularyCoreTerm",
    "VocabularyMaskAudit",
    "VocabularyStatsPage",
    "VocabularyStatsRow",
    "WordTopicDocs",
    "exportable_state",
    "strip_local_paths",
]
