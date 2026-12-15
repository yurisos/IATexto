from __future__ import annotations
import unicodedata
from dataclasses import dataclass, field
import pandas as pd
from unidecode import unidecode
from iatexto.i18n import coded
from iatexto.steps.load.utils.loaders import COLUNA_CODIGO

# Normaliza o DataFrame carregado: resolve qual coluna carrega o corpus,
# promove-a ao nome canônico ``Texto``, descarta as linhas sem texto,
# reseta o índice (o relatório usa ``iloc[0]``) e separa textos
# de metadados.
#
# A resolução da coluna tem três níveis de precedência — escolha
# explícita do usuário → coluna ``IATexto`` → coluna com mais palavras (última coluna só se nenhuma tiver texto). Promover
# sempre a última coluna erraria em silêncio em planilhas que não foram
# preparadas para isso. Por isso ``NormalizeResult`` carrega
# também a origem e o motivo da escolha, que sobem até a API.

# Nome sob o qual o corpus circula no resto do pipeline. A coluna de
# origem é renomeada para cá em vez de propagar o nome do usuário —
# ``df_segmentado["Texto"]``, ``corpus.bruto`` e os demais stages
# referenciam essa string literalmente.
COLUNA_TEXTO = "Texto"

# Único nome reconhecido automaticamente → motivo reportado. Qualquer
# outra coluna, inclusive uma chamada ``Texto``, passa pelo critério das
# palavras. A comparação ignora caixa, acentos e espaços/underscores,
# então ``IA Texto``, ``ia_texto`` e ``IATEXTO`` casam com ``iatexto``.
_NOMES_AUTOMATICOS = {"iatexto": "nome IATexto"}

# Motivos que não vêm de ``_NOMES_AUTOMATICOS``.
MOTIVO_ESCOLHA_USUARIO = "escolha do usuário"
MOTIVO_MAIS_PALAVRAS = "mais palavras"
MOTIVO_ULTIMA_COLUNA = "última coluna"

# Linhas sorteadas para medir as colunas no palpite automático.
_AMOSTRA_DETECCAO = 2000
MOTIVO_CODIGOS = "códigos -*"

# Fonte dos blocos de um corpus do IRaMuTeQ sem ``-*`` acima deles. É um
# código como os outros: o usuário pode renomear ou excluir na Etapa 01.
# O projeto grava o nome no idioma da interface do upload; este é o nome
# de quem não gravou nenhum.
SEM_CODIGO = "Sem código"

# Rótulo dado a uma coluna pré-existente chamada ``Texto`` quando o
# corpus veio de outra coluna: libera o nome canônico sem descartar o
# conteúdo, que segue disponível como metadado.
_ROTULO_COLISAO = "Texto (variável)"

# Nome da binária de uma fonte de texto chamada ``Texto``, que não pode
# ficar com o nome canônico dos textos.
_ROTULO_BINARIA_TEXTO = "Texto (fonte)"

# Colunas auxiliares da ordenação do empilhamento; saem antes do retorno.
_ORDEM_LINHA = "__linha_original__"
_ORDEM_FONTE = "__posicao_da_fonte__"


# Resultado de ``normalize_dataframe``: DataFrame normalizado, a coluna
# ``Texto`` isolada, tudo o que não é ``Texto`` como metadados e a
# procedência da escolha (nome de origem, motivo, células descartadas por
# não terem texto). ``colunas_origem`` lista as fontes de texto na ordem da
# planilha, e ``descartados_por_fonte`` conta as células vazias de cada uma.
@dataclass
class NormalizeResult:
    df: pd.DataFrame
    textos: pd.Series
    metadados: pd.DataFrame
    coluna_origem: str
    motivo: str
    n_descartados: int
    colunas_origem: list[str] = field(default_factory=list)
    descartados_por_fonte: dict[str, int] = field(default_factory=dict)
    # Todos os códigos ``-*`` de um corpus do IRaMuTeQ, ativos e excluídos,
    # na ordem de aparição; vazio fora desse caso.
    codigos: list[str] = field(default_factory=list)


# Reduz um nome de coluna à forma comparável — sem acentos, sem caixa e
# sem os separadores que usuários intercalam ao digitar o cabeçalho.
def _normalizar(nome: object) -> str:
    return unidecode(str(nome)).lower().replace(" ", "").replace("_", "").strip()


# Escolhe a coluna de corpus e devolve ``(nome de origem, motivo)``. A
# escolha do usuário só é honrada se a coluna existir de fato — planilha
# re-enviada com outro cabeçalho recai no automático em vez de quebrar.
# O mapa de nomes é construído ao contrário para que a PRIMEIRA coluna
# vença quando duas normalizam para o mesmo nome.
def resolver_coluna_texto(df: pd.DataFrame, coluna_escolhida: str | None = None) -> tuple[str, str]:
    if len(df.columns) == 0:
        raise coded(ValueError, "fileNoColumns")
    if coluna_escolhida and coluna_escolhida in df.columns:
        return str(coluna_escolhida), MOTIVO_ESCOLHA_USUARIO
    por_nome = {_normalizar(c): c for c in reversed(list(df.columns))}
    for alvo, motivo in _NOMES_AUTOMATICOS.items():
        if alvo in por_nome:
            return str(por_nome[alvo]), motivo
    maior = _coluna_com_mais_palavras(df)
    if maior is not None:
        return str(maior), MOTIVO_MAIS_PALAVRAS
    return str(df.columns[-1]), MOTIVO_ULTIMA_COLUNA


# Coluna textual com mais palavras numa amostra fixa de linhas, ou ``None``
# se nenhuma tem palavra. Palavras, e não caracteres, para que URLs, JSON e
# caminhos não vençam um texto corrido; o TOTAL, e não a média, para que
# uma coluna quase vazia com poucas células longas perca para uma cheia.
# A amostra (semente fixa, para o palpite não mudar a cada carga) deixa o
# custo constante em milissegundos, qualquer que seja o tamanho do arquivo.
# Empate fica com a primeira coluna.
def _coluna_com_mais_palavras(df: pd.DataFrame) -> object | None:
    amostra = df if len(df) <= _AMOSTRA_DETECCAO else df.sample(n=_AMOSTRA_DETECCAO, random_state=0)
    melhor, maior_total = None, 0
    for coluna in amostra.columns:
        valores = amostra[coluna]
        if not (pd.api.types.is_object_dtype(valores) or pd.api.types.is_string_dtype(valores)):
            continue
        total = int(valores.dropna().astype(str).str.split().str.len().sum())
        if total > maior_total:
            melhor, maior_total = coluna, total
    return melhor


# Renomeia uma coluna pré-existente ``Texto`` quando o corpus veio de
# outra: sem isso a promoção sobrescreveria os valores dela.
def _liberar_nome_canonico(df: pd.DataFrame, origem: str) -> pd.DataFrame:
    if origem == COLUNA_TEXTO or COLUNA_TEXTO not in df.columns:
        return df
    return df.rename(columns={COLUNA_TEXTO: _ROTULO_COLISAO})


# Células de texto preenchidas. O ``dropna`` vem ANTES do ``astype(str)``:
# na ordem inversa, ``NaN`` já teria virado a string ``"nan"`` e a célula
# vazia entraria no corpus como o documento ``nan``.
def _celulas_preenchidas(valores: pd.Series) -> pd.Series:
    return valores.notna() & valores.astype(str).str.strip().ne("")


# Descarta as linhas em que a coluna de corpus está vazia.
def _descartar_linhas_sem_texto(df: pd.DataFrame, origem: str) -> tuple[pd.DataFrame, int]:
    preenchidas = _celulas_preenchidas(df[origem])
    n_descartados = int((~preenchidas).sum())
    if not n_descartados:
        return df, 0
    return df.loc[preenchidas].copy(), n_descartados


# Nome da coluna binária que marca os textos vindos de uma fonte: o próprio
# nome da fonte, livre em ``metadados`` porque a coluna de origem sai dali
# ao empilhar. A exceção é a fonte chamada ``Texto``, cujo nome passa a ser
# o da coluna canônica dos textos empilhados.
def coluna_da_binaria(fonte: str) -> str:
    return _ROTULO_BINARIA_TEXTO if fonte == COLUNA_TEXTO else fonte


# Nome que uma coluna de contexto do wizard tem depois da normalização. Só
# muda a coluna ``Texto`` quando ela não é fonte de texto: ela foi renomeada
# para liberar o nome canônico (``_liberar_nome_canonico`` e ``_empilhar``),
# e o wizard segue chamando-a pelo nome do arquivo.
def coluna_normalizada(coluna: str, fontes: list[str]) -> str:
    if coluna == COLUNA_TEXTO and COLUNA_TEXTO not in fontes:
        return _ROTULO_COLISAO
    return coluna


# As colunas de texto marcadas que existem no DataFrame, na ordem da
# planilha (não na ordem em que foram marcadas).
def _fontes_presentes(df: pd.DataFrame, colunas_texto: list[str] | None) -> list[str]:
    marcadas = {str(c) for c in colunas_texto or []}
    return [str(c) for c in df.columns if str(c) in marcadas]


# Os textos de UMA fonte, com as variáveis da linha original, a binária de
# cada fonte (verdadeira só na sua) e a posição para a ordenação final.
def _textos_da_fonte(
    df: pd.DataFrame, base: pd.DataFrame, fontes: list[str], posicao: int
) -> tuple[pd.DataFrame, int]:
    fonte = fontes[posicao]
    preenchidas = _celulas_preenchidas(df[fonte])
    parte = base.loc[preenchidas].copy()
    for outra in fontes:
        parte[coluna_da_binaria(outra)] = outra == fonte
    parte[COLUNA_TEXTO] = df.loc[preenchidas, fonte].astype(str)
    parte[_ORDEM_LINHA] = parte.index
    parte[_ORDEM_FONTE] = posicao
    return parte, int((~preenchidas).sum())


# Empilha várias colunas de texto: cada célula preenchida vira um texto,
# com as variáveis da linha original e uma binária por fonte. A ordem é a
# das linhas e, dentro da linha, a das fontes na planilha. Célula vazia sai
# sozinha; a linha original só some se todas as fontes estiverem vazias.
# Feito aqui, antes de tudo, para que as séries de papel e os índices de
# metadado se alinhem sozinhos por posição. Devolve o DataFrame e os
# descartados por fonte.
def _empilhar(df: pd.DataFrame, fontes: list[str]) -> tuple[pd.DataFrame, dict[str, int]]:
    df = df.reset_index(drop=True)
    base = df.drop(columns=fontes)
    if COLUNA_TEXTO in base.columns:
        base = base.rename(columns={COLUNA_TEXTO: _ROTULO_COLISAO})
    partes, descartados = [], {}
    for posicao, fonte in enumerate(fontes):
        parte, n_vazias = _textos_da_fonte(df, base, fontes, posicao)
        partes.append(parte)
        descartados[fonte] = n_vazias
    empilhado = pd.concat(partes).sort_values([_ORDEM_LINHA, _ORDEM_FONTE], kind="stable")
    return empilhado.drop(columns=[_ORDEM_LINHA, _ORDEM_FONTE]).reset_index(drop=True), descartados


# Os textos como string, na forma Unicode composta (NFC). Texto vindo de
# PDF, do macOS ou colado da web chega às vezes DECOMPOSTO (NFD): o acento
# é um caractere à parte, que a Etapa 03 descarta como pontuação. "Não"
# virava "Na o" e "pública", "pu blica", e as listas de palavras vazias e
# os dicionários de lema, gravados compostos, deixavam de casar. Visualmente
# as duas formas são idênticas, então compor aqui não muda o que se lê.
def _como_texto_nfc(valores: pd.Series) -> pd.Series:
    return valores.astype(str).map(lambda texto: unicodedata.normalize("NFC", texto))


# Move a coluna de origem para o nome canônico. Mover e não copiar é
# deliberado: o texto integral também em ``metadados`` reapareceria como
# "variável" de milhares de modalidades.
def _promover_coluna_texto(df: pd.DataFrame, origem: str) -> pd.DataFrame:
    if origem != COLUNA_TEXTO:
        df = df.rename(columns={origem: COLUNA_TEXTO})
    df[COLUNA_TEXTO] = _como_texto_nfc(df[COLUNA_TEXTO])
    return df.reset_index(drop=True)


# Aplica a normalização e devolve textos + metadados separados, com a
# procedência da coluna escolhida. ``coluna_texto`` é a escolha do
# usuário vinda do wizard; ``None`` deixa a detecção automática decidir.
# ``colunas_texto`` com duas ou mais colunas existentes empilha os textos.
def normalize_dataframe(
    df: pd.DataFrame,
    coluna_texto: str | None = None,
    colunas_texto: list[str] | None = None,
    codigos_excluidos: list[str] | None = None,
    nome_sem_codigo: str | None = None,
) -> NormalizeResult:
    if COLUNA_CODIGO in df.columns:
        return _normalizar_codigos(df, codigos_excluidos or [], nome_sem_codigo or SEM_CODIGO)
    fontes = _fontes_presentes(df, colunas_texto)
    if len(fontes) >= 2:
        return _normalizar_empilhado(df, fontes)
    df = df.copy()
    origem, motivo = resolver_coluna_texto(df, coluna_texto)
    df = _liberar_nome_canonico(df, origem)
    df, n_descartados = _descartar_linhas_sem_texto(df, origem)
    df = _promover_coluna_texto(df, origem)
    return NormalizeResult(
        df=df,
        textos=df[COLUNA_TEXTO],
        metadados=df.drop(columns=COLUNA_TEXTO),
        coluna_origem=origem,
        motivo=motivo,
        n_descartados=n_descartados,
        colunas_origem=[origem],
        descartados_por_fonte={origem: n_descartados},
    )


# O código de cada bloco de um corpus do IRaMuTeQ, já como nome de fonte,
# e a lista das fontes na ordem de aparição. Bloco sem ``-*`` acima dele
# fica em ``sem_codigo``. Um código com o nome de uma variável do cabeçalho ganha
# sufixo, porque o nome dele vira o da coluna binária.
def _fontes_dos_codigos(df: pd.DataFrame, sem_codigo: str) -> tuple[pd.Series, list[str]]:
    ocupados = {str(c) for c in df.columns if c != COLUNA_CODIGO}
    brutos = df[COLUNA_CODIGO].where(df[COLUNA_CODIGO].notna(), sem_codigo).astype(str)
    nomes: dict[str, str] = {}
    for nome in dict.fromkeys(brutos):
        final, n = nome, 2
        while final in ocupados:
            final, n = f"{nome} ({n})", n + 1
        ocupados.add(final)
        nomes[nome] = final
    return brutos.map(nomes), list(nomes.values())


# A normalização de um corpus do IRaMuTeQ com códigos ``-*``: cada código é
# uma fonte de texto, que o usuário mantém ou exclui na Etapa 01. Os blocos
# dos códigos excluídos não viram texto; com dois ou mais códigos ativos,
# cada um ganha a sua binária, como as colunas de texto de uma planilha.
# Excluir todos não vale (a Etapa 01 não deixa): nesse caso nada sai.
def _normalizar_codigos(df: pd.DataFrame, excluidos: list[str], sem_codigo: str) -> NormalizeResult:
    df = df.reset_index(drop=True)
    codigos, todos = _fontes_dos_codigos(df, sem_codigo)
    ativos = [c for c in todos if c not in set(excluidos)] or todos
    manter = codigos.isin(ativos)
    df = df.loc[manter].drop(columns=COLUNA_CODIGO)
    codigos = codigos[manter]
    if len(ativos) >= 2:
        for codigo in ativos:
            df[coluna_da_binaria(codigo)] = (codigos == codigo).to_numpy()
    df = _promover_coluna_texto(df, COLUNA_TEXTO)
    return NormalizeResult(
        df=df,
        textos=df[COLUNA_TEXTO],
        metadados=df.drop(columns=COLUNA_TEXTO),
        coluna_origem=ativos[0],
        motivo=MOTIVO_CODIGOS,
        n_descartados=0,
        colunas_origem=ativos,
        descartados_por_fonte={},
        codigos=todos,
    )


# A normalização com várias fontes de texto: empilha e monta o resultado.
# A "coluna de origem" singular é a primeira fonte, para quem ainda lê um
# nome só (relatório antigo, resumo).
def _normalizar_empilhado(df: pd.DataFrame, fontes: list[str]) -> NormalizeResult:
    df, descartados = _empilhar(df, fontes)
    df[COLUNA_TEXTO] = _como_texto_nfc(df[COLUNA_TEXTO])
    return NormalizeResult(
        df=df,
        textos=df[COLUNA_TEXTO],
        metadados=df.drop(columns=COLUNA_TEXTO),
        coluna_origem=fontes[0],
        motivo=MOTIVO_ESCOLHA_USUARIO,
        n_descartados=sum(descartados.values()),
        colunas_origem=fontes,
        descartados_por_fonte=descartados,
    )
