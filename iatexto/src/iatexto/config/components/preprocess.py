from __future__ import annotations
from typing import Literal
from pydantic import Field
from iatexto.config.base import IATextoBaseModel

# Configuração de pré-processamento (segmentação + limpeza em nível de token).


# Knobs para ``Corpus.processar_texto``.
#
# Agrupamento dos campos (sem efeito de comportamento, só para
# deixar a lista longa legível):
#
# - **Segmentação**: ``segmentar_paragrafos``, ``aplicar_janela_deslizante``,
#   ``n_segmentos_por_janela``, ``passos_janela_deslizante``,
#   ``quebra_linha_como_sentenca`` e o ajuste de tamanho
#   (``sentencas_curtas``, ``sentencas_longas`` e os três limites em
#   ocorrências).
# - **Idiomas**: ``linguas`` (um ou mais códigos ISO 639-1,
#   separados por vírgula/espaço/pipe), ``coluna_lingua`` (coluna
#   de hint por documento).
# - **Limpeza regex em bulk**: ``remover_underlines``, ``remover_links``,
#   ``remover_hashtags``, ``remover_referencias``, ``remover_numeros``.
# - **Nível de token**: ``lowercase``, ``remocao_stopwords``,
#   ``lematizacao``, ``stemizacao``, ``remocao_acentos``.
#
# Corpora multilíngues (mais de uma entrada em ``linguas``) são
# lematizados e stemmizados **por idioma**: o dict de lema e o
# SnowballStemmer são presos a idioma, então a Etapa 02 constrói um
# processador para cada um e roteia cada documento para o seu. O
# resultado normal é parcial — lematiza os idiomas cuja fonte tem
# dicionário e deixa os outros nas formas originais, com a Etapa 03
# nomeando quais ficaram de fora. ``coluna_lingua`` é necessário para
# que o segmenter escolha o tokenizer certo por documento.
class PreprocessConfig(IATextoBaseModel):
    # Segmentação
    segmentar_paragrafos: bool = Field(
        default=False,
        description="Divide cada texto de entrada em quebras de linha, tratando cada parágrafo como seu próprio segmento.",
    )
    aplicar_janela_deslizante: bool = Field(
        default=False,
        description=(
            "Desliza uma janela de ``n_segmentos_por_janela`` sentenças por cada texto "
            "(via sentencizer do spaCy). Útil para documentos longos onde o contexto local importa."
        ),
    )
    n_segmentos_por_janela: int = Field(
        default=3, ge=1, description="Número de sentenças consecutivas por sliding window."
    )
    # Passo = janela: sem sobreposição, nenhuma sentença conta duas vezes.
    passos_janela_deslizante: int = Field(
        default=3, ge=1, description="Stride (em sentenças) entre janelas consecutivas."
    )
    # Trata a quebra de linha como fim de sentença.
    quebra_linha_como_sentenca: bool = Field(
        default=False,
        description=(
            "Fora da segmentação por parágrafo, a quebra de linha encerra a sentença "
            "(fronteira branda: a janela ainda junta linhas vizinhas)."
        ),
    )
    sentencas_curtas: Literal["fundir", "excluir", "manter"] = Field(
        default="fundir",
        description=(
            "Sentença abaixo de ``ocorrencias_minimas_sentenca``: ``fundir`` na anterior, "
            "``excluir`` (fronteira da janela) ou ``manter``."
        ),
    )
    sentencas_longas: Literal["partir", "excluir", "manter"] = Field(
        default="partir",
        description=(
            "Sentença acima de ``ocorrencias_maximas_sentenca``: ``partir`` perto de "
            "``alvo_corte_sentenca``, ``excluir`` (fronteira da janela) ou ``manter``."
        ),
    )
    ocorrencias_minimas_sentenca: int = Field(
        default=3, ge=1, le=100, description="Sentença com menos ocorrências que isto é curta."
    )
    alvo_corte_sentenca: int = Field(
        default=30, ge=1, le=1000, description="Tamanho, em ocorrências, buscado ao partir uma sentença longa."
    )
    ocorrencias_maximas_sentenca: int = Field(
        default=60, ge=2, le=2000, description="Sentença com mais ocorrências que isto é longa."
    )

    # Idiomas
    linguas: str = Field(
        default="pt",
        description=(
            "Códigos ISO 639-1 de idioma, separados por vírgula/espaço/pipe (ex.: ``'pt'``, ``'pt, en'``). "
            "Runs multilíngues aplicam lematização e stemização por idioma, e exigem "
            "``coluna_lingua`` para saber o idioma de cada documento."
        ),
    )
    coluna_lingua: str | None = Field(
        default=None,
        description="Coluna de metadados opcional com hints de idioma por documento, usada em runs multilíngues.",
    )

    # Limpeza regex em bulk
    remover_underlines: bool = Field(
        default=True, description="Substitui underscores por espaços antes da tokenização."
    )
    remover_links: bool = Field(default=True, description="Remove URLs (``http(s)://...``).")
    remover_hashtags: bool = Field(default=False, description="Remove ``#hashtags``.")
    remover_referencias: bool = Field(default=True, description="Remove ``@menções``.")
    # Desligada, os emojis saem do texto em todas as rotas, como os links;
    # ligada, cada emoji é um termo e texto só de emoji é conteúdo.
    emojis_como_conteudo: bool = Field(
        default=False, description="Emojis são conteúdo (termos) em vez de serem removidos."
    )
    remover_numeros: bool = Field(
        default=True, description="Remove números soltos (``covid19`` e ``mp3`` ficam)."
    )

    # Nível de token
    # Palavras com símbolo entre letras (``pol#tica``, ``tod@s``, ``P&G``):
    # inteiras ou divididas no símbolo.
    manter_simbolos_internos: bool = Field(
        default=True, description="Palavra com símbolo entre letras é um termo só."
    )
    lowercase: bool = Field(default=True, description="Tokens em lowercase.")
    remocao_stopwords: bool = Field(
        default=True,
        description="Remove stopwords para cada idioma listado em ``linguas`` (carregadas dos dicionários JSON).",
    )
    # O default é o literal e não ``stopword_sources.FONTE_PADRAO`` porque
    # importar o step aqui fecha um ciclo (``preprocess/__init__``
    # importa o orquestrador, que importa este config). O teste
    # ``test_default_de_fontes_bate_com_o_registry`` prende os dois valores.
    stopwords_fontes: list[str] = Field(
        default_factory=lambda: ["iatexto"],
        description=(
            "Fontes das listas de stopwords, unidas entre si para cada idioma: "
            "``iatexto`` (classes fechadas segundo as treebanks Universal Dependencies, "
            "28 idiomas), ``iramuteq`` (formas suplementares do IRaMuTeQ, 13 idiomas), "
            "``iso`` (stopwords-iso, 58 idiomas) e ``spacy`` (71 idiomas). Fontes sem "
            "cobertura para o idioma são ignoradas."
        ),
    )
    lematizacao: bool = Field(
        default=True,
        description=(
            "Lematiza via dicionário de formas→lema. Em corpus multilíngue vale "
            "por idioma: cada um usa o dicionário da sua língua, e os que a fonte "
            "não cobre ficam nas formas originais."
        ),
    )
    # Diferente de ``stopwords_fontes``, que une as fontes marcadas, aqui vale
    # UMA só: dois dicionários discordariam sobre o lema do mesmo token. O
    # default é um literal (importar o step aqui fecha um ciclo); o teste
    # ``test_default_de_fonte_lema_bate_com_o_registry`` prende os dois.
    lematizacao_fonte: str = Field(
        default="iramuteq",
        description=(
            "Fonte embarcada do dicionário de lemas: ``iramuteq`` (dicts do "
            "IRaMuTeQ, 6 idiomas) ou ``simplemma`` (50 idiomas). Se a fonte não "
            "cobre o idioma, não há lematização — sem fallback silencioso para "
            "outra fonte. A chave legada ``outro``, de quando o dicionário do "
            "usuário substituía a fonte, é lida como o default."
        ),
    )
    lematizacao_dict_usuario: str | None = Field(
        default=None,
        description=(
            "Caminho do dicionário do usuário (``{lingua: {forma: lema}}``), "
            "aplicado como OVERLAY sobre a fonte escolhida: o que o usuário "
            "escreveu ganha, o resto vem da fonte. Preenchido pelo servidor a "
            "partir da pasta do projeto — o wizard não manda caminhos."
        ),
    )
    stemizacao: bool = Field(
        default=False,
        description=(
            "Stemmer Snowball. Em corpus multilíngue vale por idioma, com o "
            "stemmer de cada língua. Off por default — geralmente agressivo "
            "demais para pesquisa."
        ),
    )
    stemizacao_lingua: str | None = Field(
        default=None,
        description=(
            "Idioma Snowball a usar quando o corpus NÃO tem idioma definido "
            "(nem em ``linguas``, nem por coluna linguística) — ao contrário do "
            "dicionário de lemas, o Snowball é um algoritmo por regras fixas, "
            "sem dependência de dicionário embarcado, então escolher o idioma "
            "aqui é o que basta para stemizar sem passar pela Etapa 02. Ignorado "
            "quando o corpus já tem idioma: nesse caso vale o dele."
        ),
    )
    remocao_acentos: bool = Field(
        default=False, description="Remove diacríticos de letras latinas e gregas (``step2d.sem_acentos``)."
    )

    # Listas de stopwords fornecidas pelo usuário. Empilham sobre os
    # defaults do idioma. O adapter do pipeline junta esta lista com
    # vírgulas antes de encaminhar.
    stopwords_adicionadas: list[str] = Field(
        default_factory=list,
        description="Stopwords extras a adicionar sobre os defaults do idioma.",
    )
    stopwords_removidas: list[str] = Field(
        default_factory=list,
        description="Palavras a manter mesmo se aparecerem na lista de stopwords do idioma.",
    )

    # Só os DESVIOS do default. Forma ausente = "desconsiderar a
    # divergência", que é a política padrão; forma presente = "unificar
    # neste token". Guardar só os desvios mantém o state pequeno mesmo em
    # corpus com centenas de empates, e faz reabrir o modal sem mexer em
    # nada ser um no-op para a invalidação.
    lemas_unificados: dict[str, str] = Field(
        default_factory=dict,
        description=(
            "Decisões de unificação para as formas cujo token efetivo diverge "
            "entre os idiomas do corpus: ``{forma: token}``. Uma forma sem "
            "entrada não é reduzida em idioma algum. Escolha que não bate com "
            "nenhum token observado é ignorada — mudar a fonte de lemas ou "
            "ligar a stemização muda os candidatos."
        ),
    )
