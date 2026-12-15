import os
import numpy as np
import pandas as pd
from scipy import sparse
from scipy.stats import chi2 as scipy_chi2_dist
from iatexto._artifacts import PARQUET_COMPRESSION
from iatexto._logging import get_logger
from iatexto.steps.model.utils.impressao import impressao_do_modelo

# CLASSE Chi2_IATexto


log = get_logger(__name__)

# Chave da impressão digital do modelo nos metadados dos parquets.
CHAVE_IMPRESSAO = "iatexto_impressao"

# Valores críticos de χ² com um grau de liberdade para p < 0,05, p < 0,01 e
# p < 0,001. Acima do primeiro a diferença entre observado e esperado deixa
# de ser atribuível ao acaso.
CHI2_SIGNIFICATIVO = 3.841
CHI2_P01 = 6.635
CHI2_P001 = 10.828

# Mínimo de documentos classificados em que um termo ou modalidade precisa
# ocorrer para entrar no teste e na tabela de associações. É o mesmo padrão
# do ``min_df`` da Etapa 03: o vocabulário começa com N >= 3 no corpus, mas
# parte desses documentos pode ter ficado sem classificação. Não garante
# contagem esperada alta, então o χ² segue menos confiável em termos raros.
MIN_N_CORPUS_CHI2 = 3

# Mínimo de documentos DO TÓPICO para um termo ou modalidade sobrerrepresentados
# entrarem na seleção. Um documento só caracteriza o documento. Mesmo piso
# do N-TF-IDF (``_vocabulario_recorrente`` em step5e) e do último degrau da
# escada do N-Simi (``_escada_nsimi``). Não vale para a sub-representação,
# em que n baixo é o próprio sinal.
MIN_N_CHI2 = 2

# Teto padrão do vocabulário χ² por tópico. Com N grande quase toda
# sobrerrepresentação vira significativa e o vocabulário incha; o teto corta
# pelo ranking de χ² (abordagem IRaMuTeQ). A tabela de associações não passa
# por ele: segue com todas as palavras testadas.
MAX_PALAVRAS_CHI2 = 100

# Nomes dos Parquets de cache das tabelas de χ². O sufixo de geração impede
# um projeto salvo com pisos anteriores de reabrir com tabela velha: os
# arquivos antigos não são lidos, e ``_invalidate_parquet_cache`` os apaga.
PARQUETS_CHI2 = ("chi2_escores_n3.parquet", "chi2_contingencia_n3.parquet")

# Parquets das gerações anteriores, apagados ao reiniciar o modelo.
PARQUETS_CHI2_OBSOLETOS = (
    "chi2_escores.parquet",
    "chi2_contingencia.parquet",
    "chi2_escores_retidos.parquet",
    "chi2_contingencia_retidos.parquet",
)


# Marca de significância de um χ² (régua única do app). Compara o escore já
# arredondado a 2 casas, o único que sobrevive no Parquet: assim a marca é a
# mesma ao rodar e ao reabrir, e bate com o valor exibido. O sinal do χ² só
# indica o sentido da associação, e a significância depende da magnitude.
def marca_de_significancia(chi2) -> str:
    absoluto = abs(chi2)
    if absoluto > CHI2_P001:
        return "***"
    if absoluto > CHI2_P01:
        return "**"
    if absoluto > CHI2_SIGNIFICATIVO:
        return "*"
    return ""


# Separador entre variável e categoria no rótulo canônico: ``escola:
# pública``. Um "_" apareceria dentro de nomes de coluna e tornaria a
# separação ambígua.
SEPARADOR_CATEGORIA = ": "


# Rótulo canônico de uma categoria: ``variável: valor``. A booleana de dummy
# única não passa por aqui: entra com o nome puro da variável.
def rotulo_da_categoria(variavel, valor) -> str:
    return f"{variavel}{SEPARADOR_CATEGORIA}{valor}"


# Variável e categoria de um rótulo canônico, dadas as colunas possíveis.
# Casa o MAIOR nome de coluna que seja prefixo seguido do separador, para o
# caso de um nome de coluna conter o próprio separador. Booleana (nome puro)
# volta com categoria vazia; rótulo que não é de nenhuma coluna volta inteiro.
def separar_rotulo(rotulo, colunas) -> tuple[str, str]:
    rotulo = str(rotulo)
    if rotulo in colunas:
        return rotulo, ""
    candidatas = [c for c in colunas if rotulo.startswith(f"{c}{SEPARADOR_CATEGORIA}")]
    if not candidatas:
        return rotulo, ""
    coluna = max(candidatas, key=len)
    return coluna, rotulo[len(coluna) + len(SEPARADOR_CATEGORIA) :]


# Se o rótulo de metadado do χ² pertence a uma das variáveis. Categórica
# vira ``variável: valor``, mas booleana (0/1, True/False) entra com o nome
# puro da coluna: casar só pelo prefixo com o separador descartava toda
# variável booleana de qualquer filtro por seleção.
def rotulo_da_variavel(rotulo, variaveis) -> bool:
    rotulo = str(rotulo)
    return any(
        rotulo == nome or rotulo.startswith(f"{nome}{SEPARADOR_CATEGORIA}") for nome in variaveis
    )


# Se uma categoria entra num gráfico (AC, rede de tópicos): a variável dela
# está marcada (``variaveis`` vazio ou ``None`` = todas) e ela não está entre
# as ``excluidas``. A seleção guarda as
# exclusões, e não as incluídas, para que a categoria nova de um modelo
# refeito entre marcada junto com a variável dela. Aceita o rótulo com o
# ``*`` que marca metadado nas tabelas do χ².
def categoria_selecionada(rotulo, variaveis=None, excluidas=None) -> bool:
    rotulo = str(rotulo).removeprefix("*")
    if excluidas and rotulo in excluidas:
        return False
    return not variaveis or rotulo_da_variavel(rotulo, variaveis)


# Formas de booleana e as que contam como o lado verdadeiro.
FORMAS_BOOLEANAS = ("True", "False", "1", "0")
FORMAS_VERDADEIRAS = ("True", "1")


# Valores de metadado como texto aparado, com o vazio (ausente ou só
# espaços) como NaN: é o único "sem valor" que as regras abaixo conhecem.
def valores_como_texto(metadados_df):
    texto = metadados_df.astype(object).apply(lambda serie: serie.astype(str).str.strip())
    vazio = metadados_df.isna() | texto.eq("")
    return texto.mask(vazio)


# Se uma coluna (já em texto) é booleana de dummy única: só formas booleanas e o "não" inequívoco — sem
# vazio, ou com vazio mas só a forma verdadeira presente. 1/0 com vazio NÃO
# é: o 0 é categoria válida e o vazio não pode ser confundido com ele.
def booleana_de_dummy_unica(serie) -> bool:
    presentes = set(serie.dropna().unique())
    if not presentes or not presentes <= set(FORMAS_BOOLEANAS):
        return False
    return not serie.isna().any() or presentes <= set(FORMAS_VERDADEIRAS)


# Dummies de um DataFrame de metadados (ver ``dummies_de_variaveis``). A
# booleana de dummy única entra com o nome puro: a dummy da negação seria o
# complemento exato dela — no χ² ela duplicaria a linha com o sinal trocado,
# e na AC vira um ponto espelhado na origem. Categoria nomeada (``sexo``)
# vira uma dummy por valor. O vazio não marca categoria nenhuma: fica no
# "não" de todas as dummies da variável. Esparsa porque uma variável com
# milhares de modalidades ocupa uma entrada por documento, não
# ``documentos × modalidades``. Devolve (matriz CSC, rótulos).
def dummies_esparsas(metadados_df):
    texto = valores_como_texto(metadados_df)
    n_linhas = len(texto)
    booleanas = [col for col in texto.columns if booleana_de_dummy_unica(texto[col])]
    linhas, colunas, rotulos = [], [], []
    for col in booleanas:
        verdadeiras = np.flatnonzero(texto[col].isin(FORMAS_VERDADEIRAS).to_numpy())
        linhas.append(verdadeiras)
        colunas.append(np.full(verdadeiras.size, len(rotulos)))
        rotulos.append(col)
    for col in [c for c in texto.columns if c not in booleanas]:
        codigos, niveis = pd.factorize(texto[col], sort=True)
        preenchidas = np.flatnonzero(codigos >= 0)
        linhas.append(preenchidas)
        colunas.append(codigos[preenchidas] + len(rotulos))
        rotulos.extend(rotulo_da_categoria(col, nivel) for nivel in niveis)
    if not rotulos:
        return sparse.csc_matrix((n_linhas, 0), dtype=np.int32), []
    linhas = np.concatenate(linhas)
    matriz = sparse.csc_matrix(
        (np.ones(linhas.size, dtype=np.int32), (linhas, np.concatenate(colunas))),
        shape=(n_linhas, len(rotulos)),
    )
    return matriz, rotulos


# Colunas de metadado testáveis: fora as descritivas (descrevem o documento,
# não são hipótese) e fora as constantes (sem variância, χ² indefinido). O
# vazio conta como um estado: a coluna "1 ou vazio" de um checklist
# varia. Não há teto de modalidades: a associação entre entrevista (um
# identificador) e tópico é uma pergunta legítima, e quem quer a variável
# fora do teste e visível na leitura tipa como "descritiva".
def colunas_testaveis(metadados_df, descritivas=None):
    fora = set(descritivas or [])
    testaveis = metadados_df.drop(columns=[c for c in metadados_df.columns if c in fora])
    texto = valores_como_texto(testaveis)
    estados = texto.nunique() + texto.isna().any().astype(int)
    return testaveis.loc[:, estados[estados > 1].index]


# Ponto de entrada único das dummies de variáveis: χ², AC, rede, linha
# do documento e inventário de rótulos passam por aqui, para nenhum deles
# tratar o vazio de outro jeito. A testabilidade é medida no frame inteiro,
# antes do recorte de ``linhas``, para que a seleção não dependa de quem
# ficou fora da classificação.
def dummies_de_variaveis(metadados_df, descritivas=None, linhas=None):
    testaveis = colunas_testaveis(metadados_df, descritivas)
    if linhas is not None:
        testaveis = testaveis.loc[linhas]
    return dummies_esparsas(testaveis)


# Teto do vocabulário χ² configurado no modelo, com o padrão quando a
# configuração não traz a chave.
def teto_vocabulario_chi2(kwargs_modelo) -> int:
    return int((kwargs_modelo or {}).get("max_palavras_chi2") or MAX_PALAVRAS_CHI2)


# Ordena triplas (palavra, χ², contingência no tópico) e devolve os pares
# (palavra, χ²) das ``teto`` primeiras. O empate de χ² (arredondado a 2
# casas, então frequente) cai para a contingência e depois para a palavra:
# sem desempate explícito, a palavra da posição do corte dependeria da
# ordem de chegada, que difere entre rodar o modelo e reabrir o projeto.
def limitar_vocabulario_chi2(triplas, teto):
    ordenadas = sorted(triplas, key=lambda t: (-t[1], -t[2], str(t[0])))
    return [(palavra, chi2) for palavra, chi2, _ in ordenadas[:teto]]


# Resultado do χ² de todas as tabelas 2×2 (tópico × característica), guardado
# em arrays: em corpus grande são centenas de milhares de células, e criar uma
# tupla Python por célula era o maior custo do cálculo. Iterar devolve as
# tuplas (tópico, característica, χ², p, esperado, observado, total, marca),
# por tópico e em χ² decrescente, para quem precisa delas. Não há aviso de
# caselas com n < 5: os pisos ``MIN_N_CORPUS_CHI2`` e ``MIN_N_CHI2`` são a
# resposta do app a contagens pequenas.
class TabelaChi2:
    def __init__(self, topicos, caracteristicas, observados, tamanhos, totais, n_linhas):
        self.topicos = list(topicos)
        self.caracteristicas = list(caracteristicas)
        self.observados = observados
        self.tamanhos = tamanhos
        self.totais = totais
        self.n_linhas = n_linhas
        self.chi2_cheio, self.escores = self._calcular()

    # χ² 2×2 em forma fechada, com o sinal de sub-representação no escore
    # arredondado. n00·n11 − n01·n10 é igual a N·n11 − a·b. O denominador é
    # produto de floats: em inteiros ele transbordava perto de 110 mil
    # documentos. Margem zero dá χ² = 0.
    def _calcular(self):
        a = self.tamanhos[:, None]
        b = self.totais[None, :]
        det = (self.n_linhas * self.observados.astype(np.int64) - a * b).astype(np.float64)
        denominador = ((self.n_linhas - a) * a).astype(np.float64) * (
            (self.n_linhas - b) * b
        ).astype(np.float64)
        with np.errstate(divide="ignore", invalid="ignore"):
            cheio = np.where(denominador != 0, self.n_linhas * det * det / denominador, 0.0)
        arredondado = np.round(cheio, 2)
        return cheio, np.where(det < 0, -arredondado, arredondado)

    def __len__(self):
        return self.escores.size

    def __iter__(self):
        for i, topico in enumerate(self.topicos):
            yield from self._linhas_do_topico(i, topico)

    # Tuplas de um tópico em χ² decrescente, com empate na ordem das colunas.
    # O p vem da estatística cheia (gl = 1), arredondado a 3 casas.
    def _linhas_do_topico(self, i, topico):
        ordem = np.argsort(-self.escores[i], kind="stable")
        n11 = self.observados[i].astype(np.int64)[ordem]
        a = int(self.tamanhos[i])
        b = self.totais[ordem]
        escores = self.escores[i][ordem].tolist()
        return zip(
            [topico] * ordem.size,
            [self.caracteristicas[j] for j in ordem.tolist()],
            escores,
            np.round(scipy_chi2_dist.sf(self.chi2_cheio[i][ordem], 1), 3).tolist(),
            ((a * b) / self.n_linhas).astype(int).tolist(),
            n11.tolist(),
            b.tolist(),
            [marca_de_significancia(escore) for escore in escores],
            strict=True,
        )

    # Linhas em ordem alfabética, colunas por tópico. ``prefixo`` é o ``*``
    # que distingue metadado de palavra no pivot.
    def _pivot(self, valores, prefixo):
        rotulos = pd.Index([f"{prefixo}{c}" for c in self.caracteristicas], name="Característica")
        ordem = rotulos.argsort()
        return pd.DataFrame(valores.T[ordem], index=rotulos[ordem], columns=self.topicos)

    def pivot_escores(self, prefixo=""):
        return self._pivot(self.escores, prefixo)

    def pivot_contingencia(self, prefixo=""):
        return self._pivot(self.observados.astype(np.int64), prefixo)


# Teto de células (partes × termos testados) de uma tabela de
# especificidades calculada de uma vez. A série com muitos períodos (por
# dia, em anos de dados) faria matrizes densas de centenas de MB; acima
# disto, quem testa muitas partes divide em blocos (``linhas_por_bloco``).
MAX_CELULAS_POR_BLOCO = 2_000_000


# Quantas partes cabem num bloco, com a contagem da referência dada: só as
# colunas testadas (N >= 3 nela) viram matriz densa.
def linhas_por_bloco(contagem_referencia) -> int:
    testadas = int(np.count_nonzero(np.asarray(contagem_referencia) >= MIN_N_CORPUS_CHI2))
    return max(1, MAX_CELULAS_POR_BLOCO // max(1, testadas))


# Especificidades de uma parte de documentos dentro de uma referência que a
# contém (o período dentro do tópico, os documentos com c ou com w dentro do
# tópico, ou dentro do corpus): o χ² 2×2 da presença de cada termo, com as
# margens tiradas da referência. A não-parte é o resto da referência, então
# comparar com o todo e com o resto é o mesmo teste. Entra todo o
# vocabulário da referência com N >= 3 nela; sobrerrepresentados pedem n >= 2
# na parte, sub-representados não têm piso. Parte vazia ou igual à
# referência não tem complemento e devolve listas vazias. ``matriz`` é
# binária (documentos × termos); ``excluir`` tira termos da lista (o próprio
# w no recorte por termo). ``idx_referencia`` nulo é o corpus inteiro: soma
# as colunas direto, sem ordenar os índices de todos os documentos nem
# copiar a matriz (eram dois terços do tempo da aba Corpus geral).
def especificidades(matriz, idx_parte, idx_referencia, rotulos, excluir=()):
    matriz = sparse.csr_matrix(matriz)
    parte = np.unique(np.asarray(idx_parte, dtype=np.int64))
    if idx_referencia is None:
        tamanho_referencia = matriz.shape[0]
        contagem_referencia = np.ravel(matriz.sum(axis=0)).astype(np.int64)
    else:
        referencia = np.unique(np.asarray(idx_referencia, dtype=np.int64))
        parte = np.intersect1d(parte, referencia, assume_unique=True)
        tamanho_referencia = referencia.size
        contagem_referencia = np.ravel(matriz[referencia].sum(axis=0)).astype(np.int64)
    contagem_parte = np.ravel(matriz[parte].sum(axis=0)).astype(np.int64)
    return especificidades_das_partes(
        contagem_parte[None, :], [parte.size], contagem_referencia, tamanho_referencia, rotulos, excluir
    )[0]


# Núcleo de ``especificidades`` para várias partes da mesma referência de uma
# vez (os pontos de um tópico na série): uma ``TabelaChi2`` com uma linha
# por parte. ``contagens_partes`` é partes × termos, densa ou esparsa (só as
# colunas testadas viram densas). Devolve, por parte, o
# tamanho da parte e da referência e as listas ``sobre`` (χ² decrescente) e
# ``sub`` (do mais negativo), com termo, χ² com sinal, marca, n na parte e N
# na referência. Quem tem muitas partes divide em blocos (``linhas_por_bloco``).
def especificidades_das_partes(
    contagens_partes, tamanhos_partes, contagem_referencia, tamanho_referencia, rotulos, excluir=()
):
    tamanhos = np.asarray(tamanhos_partes, dtype=np.int64)
    saidas = [
        {"parte": int(t), "referencia": int(tamanho_referencia), "sobre": [], "sub": []}
        for t in tamanhos.tolist()
    ]
    colunas = _colunas_testadas(contagem_referencia, rotulos, excluir)
    validas = np.flatnonzero((tamanhos > 0) & (tamanhos < tamanho_referencia))
    if not colunas.size or not validas.size:
        return saidas
    n = _contagens_testadas(contagens_partes, validas, colunas)
    totais = contagem_referencia[colunas]
    escores = TabelaChi2(
        validas.tolist(), colunas, n, tamanhos[validas], totais, int(tamanho_referencia)
    ).escores
    significativos = np.abs(escores) > CHI2_SIGNIFICATIVO
    sobre = significativos & (escores > 0) & (n >= MIN_N_CHI2)
    sub = significativos & (escores < 0)
    for linha, i in enumerate(validas.tolist()):
        campos = (escores[linha], n[linha], colunas, totais, rotulos)
        saidas[i]["sobre"] = _termos_especificos(np.flatnonzero(sobre[linha]), *campos, -1)
        saidas[i]["sub"] = _termos_especificos(np.flatnonzero(sub[linha]), *campos, 1)
    return saidas


# As contagens das partes válidas nas colunas testadas, densas e em int64.
def _contagens_testadas(contagens_partes, validas, colunas):
    if sparse.issparse(contagens_partes):
        recorte = sparse.csr_matrix(contagens_partes)[validas][:, colunas].toarray()
    else:
        recorte = np.atleast_2d(np.asarray(contagens_partes))[np.ix_(validas, colunas)]
    return recorte.astype(np.int64, copy=False)


# Colunas testadas: N >= 3 na referência, fora os termos de ``excluir``.
def _colunas_testadas(contagem_referencia, rotulos, excluir):
    colunas = np.flatnonzero(np.asarray(contagem_referencia) >= MIN_N_CORPUS_CHI2)
    if excluir and colunas.size:
        nomes = np.asarray(rotulos, dtype=object)[colunas]
        colunas = colunas[~np.isin(nomes, list(excluir))]
    return colunas


# Linhas de uma das listas de ``especificidades_das_partes``, ordenadas pela
# magnitude do χ² (``sentido`` -1 para o maior primeiro, 1 para o mais
# negativo primeiro), com empate pelo n na parte e depois pelo termo, para
# a ordem não depender da ordem do vocabulário. Só os significativos viram
# dicionário.
def _termos_especificos(posicoes, escores, n, colunas, totais, rotulos, sentido):
    linhas = [
        {
            "term": str(rotulos[colunas[k]]),
            "chi2": float(escores[k]),
            "sig": marca_de_significancia(escores[k]),
            "n": int(n[k]),
            "N": int(totais[k]),
        }
        for k in posicoes.tolist()
    ]
    linhas.sort(key=lambda t: (sentido * t["chi2"], sentido * t["n"], t["term"]))
    return linhas


class Chi2_IATexto:
    def __init__(self, iatexto):
        self.iatexto = iatexto
        self.resultados_chi2_metadados = None
        self.resultados_chi2_palavras = None
        self.topicos_chi2 = None
        self.variaveis_associadas = None
        self._df_chi2 = None
        self._df_contingencia = None
        self.iatexto.modelo.topicos_chi2 = self.topicos_chi2
        self._invalidate_parquet_cache()

    # χ² de cada par (coluna de A, coluna de B) entre duas matrizes binárias
    # de mesmo número de linhas, densas ou esparsas. Só as contagens observadas
    # dependem das matrizes, e o produto esparso as obtém sem densificar.
    def calcular_chi2_matrizes(self, matrix_A, matrix_B, feature_names_A, feature_names_B):
        matrix_A = sparse.csr_matrix(matrix_A, dtype=np.int64)
        matrix_B = sparse.csc_matrix(matrix_B, dtype=np.int64)
        if matrix_A.shape[0] != matrix_B.shape[0]:
            raise ValueError(
                f"Dimension mismatch: matrix_A has {matrix_A.shape[0]} rows, "
                f"matrix_B has {matrix_B.shape[0]} rows."
            )
        return TabelaChi2(
            feature_names_A,
            feature_names_B,
            (matrix_A.T @ matrix_B).toarray().astype(np.int32),
            np.ravel(matrix_A.sum(axis=0)).astype(np.int64),
            np.ravel(matrix_B.sum(axis=0)).astype(np.int64),
            matrix_A.shape[0],
        )

    # Índices das linhas RETIDAS na classificação (tópico != -1). O χ² do
    # IATexto segue o do IRaMuTeQ: a tabela de contingência de um tópico o
    # compara aos demais documentos CLASSIFICADOS, não ao corpus inteiro.
    # Com os outliers dentro da base, excluir um tópico não mexia em nada —
    # os documentos dele só trocavam de rótulo para -1 e seguiam contando
    # nas margens de todas as tabelas 2×2, deixando os escores idênticos.
    # Mesma fatia que a AFC (``idx_linhas_classificadas``) e que o N/F do
    # vocabulário (``_get_N_F_arrays_retidos``) já usam.
    def _indices_classificados(self):
        return np.flatnonzero(np.asarray(self.iatexto.modelo.topicos_lista) != -1)

    # Tópicos dos documentos retidos, como matriz binária esparsa e rótulos em
    # ordem crescente. Sem coluna -1: a faixa dos não classificados não
    # é tópico nem linha da base.
    def _topicos_retidos(self, indices):
        codigos, rotulos = pd.factorize(
            np.asarray(self.iatexto.modelo.topicos_lista)[indices], sort=True
        )
        matriz = sparse.csr_matrix(
            (np.ones(codigos.size, dtype=np.int64), (np.arange(codigos.size), codigos)),
            shape=(codigos.size, rotulos.size),
        )
        return matriz, rotulos.tolist()

    # Dummies esparsas das variáveis que o χ² testa, com os rótulos delas.
    # Tira os brancos das strings, tira a coluna de tópicos manuais (ela É o
    # desfecho, testá-la contra ele não diria nada), seleciona as testáveis e
    # corta as modalidades raras.
    #
    # ``indices``: quando dado, restringe as linhas ao corpus retido ANTES
    # do corte das dummies raras — a seleção de variáveis que entram no χ²
    # não pode depender de quem ficou fora da classificação. Quem só quer
    # os metadados por documento (a linha de metadados dos textos) chama
    # sem ele e recebe o corpus inteiro.
    def _get_metadados_dummies_e_rotulos(self, indices=None):
        metadados_df = self.iatexto.metadados_df.map(
            lambda x: x.strip() if isinstance(x, str) else x
        )
        topicos_manuais = self.iatexto.kwargs_modelo["topicos_manuais"]
        if topicos_manuais is not None and topicos_manuais in metadados_df.columns:
            metadados_df = metadados_df.drop(columns=[topicos_manuais], inplace=False)

        linhas = self.iatexto.df_documentos["Índice"].to_numpy()
        if indices is not None:
            linhas = linhas[indices]
        matriz, rotulos = dummies_de_variaveis(
            metadados_df, getattr(self.iatexto, "metadados_descritivas", None), linhas
        )
        mantidas = np.flatnonzero(matriz.getnnz(axis=0) >= MIN_N_CORPUS_CHI2)
        return matriz[:, mantidas], [rotulos[j] for j in mantidas.tolist()]

    def get_chi2_metadados_topicos(self):
        indices = self._indices_classificados()
        metadados, rotulos_metadados = self._get_metadados_dummies_e_rotulos(indices)
        topicos, rotulos_topicos = self._topicos_retidos(indices)
        return self.calcular_chi2_matrizes(topicos, metadados, rotulos_topicos, rotulos_metadados)

    # Todos os termos com ao menos ``MIN_N_CORPUS_CHI2`` documentos entre os
    # classificados, contra cada tópico. É a tabela de associações inteira: a
    # seleção do vocabulário característico acontece depois, sobre ela.
    def get_chi2_palavras_topicos(self):
        indices = self._indices_classificados()
        topicos, rotulos_topicos = self._topicos_retidos(indices)
        ohe_retido = self.iatexto.bow.ohe_vectors[indices, :].tocsc()
        testados = np.flatnonzero(ohe_retido.getnnz(axis=0) >= MIN_N_CORPUS_CHI2)
        vocabulario = self.iatexto.bow.vocabulario
        return self.calcular_chi2_matrizes(
            topicos,
            ohe_retido[:, testados],
            rotulos_topicos,
            [vocabulario[j] for j in testados.tolist()],
        )

    # Teto do vocabulário χ² deste modelo.
    def _teto(self):
        return teto_vocabulario_chi2(getattr(self.iatexto, "kwargs_modelo", None))

    # Semente do mapa por tópico com a faixa dos não classificados vazia,
    # primeira chave para preservar a ordem de ``topicos_info``. Os
    # outliers saíram da base do χ² e não têm mais vocabulário
    # característico, mas quem indexa ``topicos_chi2[-1]`` continua
    # recebendo lista em vez de ``KeyError``.
    def _faixa_outliers_vazia(self):
        tem_outliers = any(topico == -1 for topico in self.iatexto.modelo.topicos_lista)
        return {-1: []} if tem_outliers else {}

    # ``load_from_disk`` repõe as tabelas de χ² mas não este mapa, que fica
    # ``None`` ao reabrir um projeto; sem ele, o negrito dos metadados
    # característicos sumiria da linha de metadados dos textos. Reconstrói do Parquet, uma vez
    # por modelo: as linhas de metadado são as prefixadas com ``*``. Só
    # tópicos retidos entram: a faixa dos não classificados não tem
    # metadados característicos porque não é mais parte da base do teste.
    def ensure_variaveis_associadas(self):
        if self.variaveis_associadas is not None:
            return self.variaveis_associadas
        if self._df_chi2 is None:
            return None
        linhas_metadado = self._df_chi2.loc[self._df_chi2.index.str.startswith("*")]
        self.variaveis_associadas = {
            topico: self._metadados_significativos(linhas_metadado[coluna], coluna)
            for topico, coluna in self._colunas_por_topico()
        }
        return self.variaveis_associadas

    # Pares (número do tópico, nome da coluna) do pivot de χ². Só tópicos
    # retidos: a faixa dos não classificados não é coluna da tabela,
    # porque a base do teste é o corpus classificado.
    def _colunas_por_topico(self):
        for col in self._df_chi2.columns:
            if not str(col).startswith("Tópico "):
                continue
            try:
                yield int(str(col).split(" ", 1)[1]), col
            except ValueError:
                continue

    # Metadados significativos de uma coluna do pivot, do maior χ² ao menor e
    # com o sinal preservado: quem consome decide se a sub-representação conta.
    # Sobrerrepresentação exige ``MIN_N_CHI2`` documentos do tópico; na
    # sub-representação n baixo é o próprio sinal, e não há piso.
    def _metadados_significativos(self, serie, coluna):
        serie = serie.dropna()
        serie = serie[serie.abs() > CHI2_SIGNIFICATIVO]
        n = self._n_no_topico(serie.index, coluna)
        serie = serie[(serie < 0) | (n >= MIN_N_CHI2)].sort_values(ascending=False, kind="stable")
        return [(str(nome)[1:], float(valor)) for nome, valor in serie.items()]

    # Pivot de escores χ² (termos × tópicos), com os metadados prefixados por
    # ``*`` depois dos termos e colunas nomeadas "Tópico N".
    def _build_df_chi2(self) -> pd.DataFrame:
        return self._pivot_conjunto(TabelaChi2.pivot_escores)

    # Pivot de frequências observadas, no mesmo formato, com a coluna "Total".
    def _build_df_contingencia(self) -> pd.DataFrame:
        pivot = self._pivot_conjunto(TabelaChi2.pivot_contingencia)
        pivot["Total"] = pivot.sum(axis=1)
        return pivot

    # Junta os pivots de termos e de metadados de uma mesma medida.
    def _pivot_conjunto(self, medida) -> pd.DataFrame:
        partes = []
        if self.resultados_chi2_palavras is not None:
            partes.append(medida(self.resultados_chi2_palavras))
        if self.resultados_chi2_metadados is not None:
            partes.append(medida(self.resultados_chi2_metadados, "*"))
        pivot = pd.concat(partes) if partes else pd.DataFrame()
        pivot.columns = [f"Tópico {c}" if isinstance(c, int) else c for c in pivot.columns]
        pivot.index.name = "Característica"
        return pivot

    # Remove parquets chi2 do disco quando o modelo é reiniciado. Os nomes das
    # gerações anteriores entram na lista: as tabelas gravadas por eles têm
    # outra base ou outros pisos, e projeto reaberto tem que recomputar.
    def _invalidate_parquet_cache(self) -> None:
        folder = getattr(self.iatexto, "output_folder", None)
        if not folder:
            return
        for name in (*PARQUETS_CHI2, *PARQUETS_CHI2_OBSOLETOS):
            path = os.path.join(folder, name)
            if os.path.exists(path):
                os.remove(path)

    # Salva as duas tabelas pivot em Parquet na output_folder do job, cada
    # uma com a impressão do modelo que as produziu.
    def _save_parquet(self, df_chi2: pd.DataFrame, df_cont: pd.DataFrame) -> None:
        folder = self.iatexto.output_folder
        if not folder:
            return
        impressao = impressao_do_modelo(self.iatexto.modelo)
        for tabela, nome in zip((df_chi2, df_cont), PARQUETS_CHI2, strict=True):
            carimbada = tabela.copy()
            carimbada.attrs = {CHAVE_IMPRESSAO: impressao}
            carimbada.to_parquet(os.path.join(folder, nome), compression=PARQUET_COMPRESSION)

    # Carrega as tabelas do disco se já existirem, evitando recomputação.
    # Retorna True se carregou com sucesso, False se os arquivos não existem
    # ou não são deste modelo. A limpeza na reexecução e no refino apaga os
    # arquivos, mas a impressão é o que garante: um app fechado entre um
    # refino e a gravação do modelo deixava tabelas do modelo seguinte ao
    # lado do anterior, e elas eram lidas como dele.
    def load_from_disk(self) -> bool:
        folder = self.iatexto.output_folder
        if not folder:
            return False
        nome_escores, nome_cont = PARQUETS_CHI2
        path_chi2 = os.path.join(folder, nome_escores)
        path_cont = os.path.join(folder, nome_cont)
        if not (os.path.exists(path_chi2) and os.path.exists(path_cont)):
            return False
        try:
            df_chi2 = pd.read_parquet(path_chi2)
            df_cont = pd.read_parquet(path_cont)
            impressao = impressao_do_modelo(self.iatexto.modelo)
            if any(t.attrs.get(CHAVE_IMPRESSAO) != impressao for t in (df_chi2, df_cont)):
                log.info("chi² tables on disk belong to another model; recomputing.")
                return False
            self._df_chi2 = df_chi2
            self._df_contingencia = df_cont
            # Reconstrói topicos_chi2 a partir do Parquet para uso interno
            if self.topicos_chi2 is None:
                self._selecionar_topicos_chi2()
            self.iatexto.modelo.topicos_chi2 = self.topicos_chi2
            log.info("chi² tables loaded from disk (skipping recomputation).")
            return True
        except Exception as exc:
            log.warning("Could not load chi² tables from disk (%s); will recompute.", exc)
            return False

    # Monta topicos_chi2 (dict {topic: [(word, chi2)]}) a partir dos pivots:
    # linha de termo (as de metadado levam ``*`` e não são vocabulário),
    # sobrerrepresentação significativa, ``MIN_N_CHI2`` documentos do tópico e
    # os maiores χ² até o teto. É o único caminho, ao rodar e ao reabrir, para
    # os dois verem o mesmo vocabulário.
    def _selecionar_topicos_chi2(self) -> None:
        df = self._df_chi2
        palavras = df.loc[~df.index.str.startswith("*")]
        teto = self._teto()
        result: dict = self._faixa_outliers_vazia()
        for topic_id, col in self._colunas_por_topico():
            serie = palavras[col].dropna()
            serie = serie[serie > CHI2_SIGNIFICATIVO]
            n = self._n_no_topico(serie.index, col)
            serie = serie[n >= MIN_N_CHI2]
            triplas = zip(
                serie.index.tolist(), serie.tolist(), n[serie.index].tolist(), strict=True
            )
            result[topic_id] = limitar_vocabulario_chi2(triplas, teto)
        self.topicos_chi2 = result

    # Contingência das características numa coluna do pivot. Sem a tabela em
    # memória o corte por ``n`` não tem como ser aplicado — devolve contagem
    # alta para não descartar vocabulário por falta de dado.
    def _n_no_topico(self, indice, coluna):
        cont = self._df_contingencia
        if cont is None or coluna not in cont.columns:
            return pd.Series(MIN_N_CHI2, index=indice)
        return cont[coluna].reindex(indice).fillna(0)

    # Pivots e vocabulário prontos, do disco ou calculados.
    def ensure_tabelas(self):
        if self._df_chi2 is None and not self.load_from_disk():
            self.set_resultados()
        if self.topicos_chi2 is None:
            self._selecionar_topicos_chi2()

    def set_resultados(self):
        self.resultados_chi2_palavras = self.get_chi2_palavras_topicos()
        self.variaveis_associadas = None
        self.resultados_chi2_metadados = None
        if len(self.iatexto.metadados_df.columns) >= 1:
            try:
                self.resultados_chi2_metadados = self.get_chi2_metadados_topicos()
            except (AttributeError, KeyError, ValueError, TypeError) as exc:
                log.warning(
                    "chi² over metadata could not be computed (%s); skipping metadata block.",
                    exc,
                )
        self._df_chi2 = self._build_df_chi2()
        self._df_contingencia = self._build_df_contingencia()
        self._selecionar_topicos_chi2()
        if self.resultados_chi2_metadados is not None:
            self.ensure_variaveis_associadas()
        self._save_parquet(self._df_chi2, self._df_contingencia)
        self.iatexto.modelo.topicos_chi2 = self.topicos_chi2
