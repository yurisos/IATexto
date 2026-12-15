from __future__ import annotations
from collections import OrderedDict
from typing import NamedTuple
import networkx as nx
import numpy as np
import pandas as pd
from iatexto._logging import get_logger
from iatexto.steps.model.utils import geometria
from iatexto.steps.model.utils.topic_model.networks.centralidades import (
    ROTULOS_CENTRALIDADE,
    calcular_centralidades,
    grafo_de_distancias,
)
from iatexto.steps.model.utils.topic_model.networks.comunidades import (
    RESOLUCAO_PADRAO,
    detectar_comunidades,
)
from iatexto.steps.model.utils.topic_model.networks.helpers import _formas_associadas_html
from iatexto.steps.model.utils.topic_model.networks.npmi import (
    contagens_do_texto,
    jaccard_da_matriz,
    npmi_da_matriz,
)
from iatexto.steps.model.utils.topic_model.networks.pontes import (
    buscar_pontes,
    contar_componentes,
    grafo_das_positivas,
    grafo_para_medidas,
)

# Rede de palavras (``RedePalavras``).
#
# Constrói o grafo networkx onde nós são palavras e arestas codificam
# um dos quatro tipos de relação, escolhido por ``tipo_rede``:
#
# - ``"semantica"``     — similaridade baseada em embedding.
# - ``"coocorrencia"``  — documentos com o par a até k termos.
# - ``"npmi"``          — Normalized Pointwise Mutual Information.
# - ``"jaccard"``       — n_ab / (n_a + n_b − n_ab), na unidade do NPMI.
#
# A classe em si é única, mas o rendering e a semântica do peso das
# arestas ramifica em ``tipo_rede``. ``get_args_rede_palavras`` no fim
# deste módulo monta as quatro matrizes mais as contagens de vocabulário
# filtradas que a classe precisa. As contagens saem de ``npmi.py``
# (documento ou janela deslizante, numa leitura só do texto), e nas
# quatro matrizes o par n-grama × parte dele fica zerado.


log = get_logger(__name__)

# ===========================================================================
# RedePalavras
# ===========================================================================


# Classe para rede de palavras baseada em matriz de similaridades.
# Método para criação e visualização de rede de palavras com pyvis.
# Parâmetros:
# - simi_palavras_df: DataFrame de similaridades ou coocorrências entre palavras.
# - counts_vocabulario_selecionado: array de contagens de palavras correspondente ao vocabulário.
# - tipo_rede: Tipo de rede ('semantica' ou 'coocorrencia').
# - min_fonte: Tamanho mínimo da fonte das palavras na rede.
# - max_fonte: Tamanho máximo da fonte das palavras na rede.
# - min_count: Contagem mínima para inclusão de palavras na rede.
# - max_count: Contagem máxima para inclusão de palavras na rede.
# - percentil_min_ligacoes: Peso mínimo para ligações entre palavras.
# - arvore_maxima: Se True, a rede será uma árvore máxima.
# - ligacoes_complementares: Se True, adiciona ligações complementares à árvore máxima.
# - percentil_min_complementares: Peso mínimo para ligações complementares.
# - manter_conectada: Se True, liga os pedaços da rede por pontes (``pontes.py``).
# - identificar_comunidades: Se True, identifica comunidades na rede.
# - metodo_comunidades: Método para identificação de comunidades (``comunidades.py``).
# - resolucao: Resolução (gama) da modularidade nas comunidades.
# - min_scale: Tamanho mínimo dos nós na rede.
# - max_scale: Tamanho máximo dos nós na rede.
class RedePalavras:
    def __init__(
        self, iatexto, simi_palavras_df, counts_vocabulario_selecionado, tipo_rede=None, **kwargs
    ):
        self.iatexto = iatexto
        self.simi_palavras_df = simi_palavras_df
        self.counts_vocabulario_selecionado = counts_vocabulario_selecionado
        self.tipo_rede = tipo_rede
        if not kwargs:
            if self.tipo_rede == "semantica":
                kwargs = self.iatexto.kwargs_rede_palavras_semantica
            elif self.tipo_rede == "coocorrencia":
                kwargs = self.iatexto.kwargs_rede_palavras_coocorrencia
            elif self.tipo_rede in ("npmi", "jaccard"):
                kwargs = self.iatexto.kwargs_rede_palavras_npmi

        self.min_count = kwargs.get("min_count", 10)
        self.max_count = kwargs.get("max_count", 0)
        self.percentil_min_ligacoes = kwargs.get("percentil_min_ligacoes", 0)
        self.peso_min_ligacoes = None  # ponto de corte ligações iniciais
        self.arvore_maxima = kwargs.get("arvore_maxima", True)
        self.centralidade_pos_mst = kwargs.get("centralidade_pos_mst", True)
        self.ligacoes_complementares = kwargs.get("ligacoes_complementares", True)
        self.percentil_min_complementares = kwargs.get("percentil_min_complementares", 80)
        self.peso_min_complementares = None  # ponto de corte complementares
        self.manter_conectada = kwargs.get("manter_conectada", True)
        self.identificar_comunidades = kwargs.get("identificar_comunidades", True)
        self.metodo_comunidades = kwargs.get("metodo_comunidades", "louvain")
        self.resolucao = kwargs.get("resolucao", RESOLUCAO_PADRAO)
        self.min_scale = kwargs.get("min_scale", 10)
        self.max_scale = kwargs.get("max_scale", 40)
        self.formato_nodes = kwargs.get("formato_nodes", "box")
        self.layout = kwargs.get("layout", "force_atlas_2based")
        self.idx_topico = kwargs.get("idx_topico", None)
        self.cor_topico = kwargs.get("cor_topico", None)
        self.matriz_infos_complementares = kwargs.get("matriz_infos_complementares", None)

        self.grafo_nx = None
        self.grafo_completo = None
        self.grafo_medido = None
        self.arestas_arvore = None
        self.pontes = []
        self.n_componentes = 0
        self.centralidades = None
        self.fig_html = None

    def get_nodes(self):
        rotulos = [palavra for palavra in pd.Series(self.simi_palavras_df.index)]
        ids = [indice for indice, _ in enumerate(rotulos)]
        titulos = [str(palavra) for palavra in rotulos]
        sizes = [n_count for n_count in self.counts_vocabulario_selecionado]
        # Diferencia casos de uso (rede por tópico ou rede geral)
        info_count = "n" if self.cor_topico else "N"
        max_count = max(sizes) if self.max_count == 0 else self.max_count
        nodes = []
        for id, size, titulo in zip(
            ids, sizes, titulos, strict=False
        ):  # TODO Filtrar quando chamar os argumentos da rede para poder aplicar top_n_words APÓS selecionar as palavras com base no min_count e max_count. Refatorar para aplicar top_n_words antes de selecionar as palavras.
            if self.min_count <= size <= max_count:
                nodes.append(
                    {
                        "id": id,
                        "value": int(size),
                        "label": titulo,
                        "title": (
                            f'<span style="font-size: 18px;"><b>{titulo.upper()}</b></span>'
                            + f'<span style="font-size: 16px; font-weight: bold;"> ({info_count} = {size})<br><br></span>'
                        ),
                    }
                )
        return nodes

    # Matriz de similaridades como array denso, materializada uma vez por
    # rede. O acesso escalar ``iloc[i, j]`` desempacota um valor por par, e
    # a matriz costuma vir com backend Arrow, onde cada desempacotamento é
    # caro: 900 nós dão 404 mil pares, e o laço duplo percorria todos eles
    # duas vezes — 23 s contra 29 ms na forma vetorizada.
    def _matriz_similaridades(self):
        if getattr(self, "_matriz_simi_cache", None) is None:
            self._matriz_simi_cache = self.simi_palavras_df.to_numpy(
                dtype=float, na_value=np.nan
            )
        return self._matriz_simi_cache

    # Os pares (i, j) com i < j e o peso de cada um, na mesma ordem em que o
    # laço duplo os produzia (percorrendo ``ids_nos`` em linha).
    def _pares_e_pesos(self, ids_nos):
        ids = np.asarray(ids_nos, dtype=int)
        bloco = self._matriz_similaridades()[np.ix_(ids, ids)]
        mask = ids[:, None] < ids[None, :]
        pares_i = np.broadcast_to(ids[:, None], mask.shape)[mask]
        pares_j = np.broadcast_to(ids[None, :], mask.shape)[mask]
        return pares_i, pares_j, np.round(bloco[mask], 4)

    def get_edges(self, nodes):
        ids_nos = [node["id"] for node in nodes]
        pares_i, pares_j, pesos_pares = self._pares_e_pesos(ids_nos)
        # Piso 0 em todo tipo de rede: 1 coocorrência já conta como
        # ligação, senão uma palavra com "Contagem mín." = 1 no front
        # some silenciosamente por falta de par elegível (grau 0 pós-MST).
        piso = 0
        pesos = pesos_pares[pesos_pares > piso]

        # ``pesos`` vazio = nenhum par passou do piso de associação. Acontece
        # com corpus esparso (nenhum par coocorre), com npmi todo
        # negativo, ou quando o filtro de contagem deixa um nó só. Sem pares
        # não há percentil a calcular — ``np.percentile([])`` estoura — nem
        # aresta a desenhar. Os cortes vão para infinito para que o caminho
        # das ligações complementares também não acrescente nada.
        if not pesos.size:
            self.peso_min_ligacoes = float("inf")
            self.peso_min_complementares = float("inf")
            return []

        # Calcular o ponto de corte inicial e complementar (uso posterior)
        self.peso_min_ligacoes = np.percentile(pesos, self.percentil_min_ligacoes)
        self.peso_min_complementares = np.percentile(pesos, self.percentil_min_complementares)

        # Acrescentar as arestas com base no ponto de corte
        selecionados = pesos_pares >= self.peso_min_ligacoes
        return list(
            zip(
                pares_i[selecionados].tolist(),
                pares_j[selecionados].tolist(),
                pesos_pares[selecionados].tolist(),
                strict=True,
            )
        )

    # Rede desenhada, com as medidas anotadas. Nós solitários ficam, como na
    # rede de tópicos: escondê-los é o filtro "Ocultar nós solitários" do
    # front, e cada um conta como um pedaço.
    def get_grafo_nx(self):
        grafo = nx.Graph()
        nodes = self.get_nodes()
        for node in nodes:
            grafo.add_node(
                node["id"], label=node["label"], value=node["value"], title=node["title"]
            )
        edges = self.get_edges(nodes)
        for edge in edges:
            grafo.add_edge(edge[0], edge[1], weight=edge[2])

        grafo_reduzido = self._reduzir_grafo(grafo, nodes)
        self._acrescentar_pontes(grafo, grafo_reduzido, nodes)
        self.grafo_medido = self._grafo_medido(nodes, grafo_reduzido)
        self.centralidades = calcular_centralidades(
            self.grafo_medido, grafo_de_distancias(self.grafo_medido)
        )
        self._anotar_centralidades(grafo_reduzido)
        self.n_componentes = contar_componentes(grafo_reduzido)
        self.grafo_nx = grafo_reduzido
        self.grafo_completo = grafo
        return grafo_reduzido

    # Grafo das medidas (``pontes.py``). Por padrão, o desenho: o grafo
    # depois de todos os cortes (percentil, árvore, complementares, pontes),
    # sem as pontes negativas; o nome ``centralidade_pos_mst`` é
    # herança. Desligado, todos os pares positivos (o grafo do percentil
    # 0): o percentil e a árvore mudam só o desenho, e a intermediação não
    # vira topologia da árvore.
    def _grafo_medido(self, nodes, reduzido):
        if self.centralidade_pos_mst:
            return grafo_para_medidas(None, reduzido, True)
        ids = [node["id"] for node in nodes]
        return grafo_das_positivas(ids, *self._pares_e_pesos(ids))

    # Árvore máxima mais as ligações complementares acima do percentil —
    # a rede que vai para a tela. ``arestas_arvore`` guarda o recorte da
    # árvore antes das complementares, que a exportação usa para dizer de
    # onde veio cada ligação desenhada. Sem árvore máxima devolve uma cópia
    # do grafo (as pontes não podem cair no grafo de base) e não há
    # complementares; as duas bases de centralidade coincidem.
    def _reduzir_grafo(self, grafo, nodes):
        self.arestas_arvore = None
        if not self.arvore_maxima:
            return grafo.copy()
        reduzido = nx.maximum_spanning_tree(grafo, weight="weight", algorithm="kruskal")
        self.arestas_arvore = {frozenset(par) for par in reduzido.edges()}
        if self.ligacoes_complementares:
            for origem, destino, peso in self.get_edges(nodes):
                if peso >= self.peso_min_complementares:
                    reduzido.add_edge(origem, destino, weight=peso)
        return reduzido

    # Com "Manter a rede conectada", acrescenta ao desenho a ponte mais
    # forte entre cada par de pedaços do grafo de base (``pontes.py``).
    def _acrescentar_pontes(self, grafo, reduzido, nodes):
        self.pontes = []
        if not self.manter_conectada:
            return
        pares_i, pares_j, pesos = self._pares_e_pesos([node["id"] for node in nodes])
        elegiveis = self._elegiveis_para_ponte(pares_i, pares_j, pesos)
        for origem, destino, peso in buscar_pontes(grafo, pares_i, pares_j, pesos, elegiveis):
            reduzido.add_edge(origem, destino, weight=peso, ponte=True)
            self.pontes.append((origem, destino, peso))

    # Quem pode virar ponte. Coocorrência, NPMI e Jaccard: só o par que
    # coocorre ao menos uma vez (o NPMI do par sem coocorrência é 0 na
    # matriz, e uma ponte sem coocorrência não descreve nada do corpus); na
    # coocorrência e no Jaccard isso é o peso positivo. Semântica: par com
    # cosseno exatamente 0 é termo sem vetor (fora do ``min_count`` do
    # Doc2Vec) e também fica de fora.
    def _elegiveis_para_ponte(self, pares_i, pares_j, pesos):
        if self.tipo_rede in ("coocorrencia", "jaccard"):
            return pesos > 0
        if self.tipo_rede == "npmi":
            coocorrencias = self._matriz_coocorrencias()
            if coocorrencias is not None:
                return coocorrencias[pares_i, pares_j] > 0
        return pesos != 0

    # Coocorrências alinhadas aos nós desta rede (posição na matriz de
    # pesos), lidas de ``matriz_infos_complementares`` na rede NPMI.
    def _matriz_coocorrencias(self):
        infos = self.matriz_infos_complementares
        if infos is None:
            return None
        rotulos = self.simi_palavras_df.index
        alinhada = infos.reindex(index=rotulos, columns=rotulos)
        return alinhada.to_numpy(dtype=float, na_value=0.0)

    # Acrescenta ao tooltip de cada nó as formas flexionadas e as seis
    # centralidades, em bruto e escaladas.
    #
    # ``dict_formas_associadas`` é indexado por CONSULTA, e não por acesso
    # direto: ele é construído sobre unigramas no pré-processamento, e com
    # ``ngram_range`` acima de ``(1, 1)`` o vocabulário traz nós como
    # "eugenia positivo", que não têm entrada nenhuma ali. O acesso direto
    # levantava ``KeyError`` no primeiro n-grama que entrasse na rede, e a
    # aba inteira — por tópico e global — morria em 404.
    def _anotar_centralidades(self, grafo):
        for no in grafo.nodes():
            medidas = "".join(
                f"{rotulo}: {self.centralidades[chave][no]:.3f}"
                f" | {self.centralidades[f'{chave}_escalado'][no]:.3f}<br>"
                for rotulo, chave in ROTULOS_CENTRALIDADE
            )
            grafo.nodes[no]["title"] = (
                f"{grafo.nodes[no]['title']}"
                f"{self._bloco_de_formas(str(grafo.nodes[no]['label']))}"
                "<b>Centralidade do nó: Bruto | Fração do mais central</b><br>"
                f"{medidas}"
            )

    # Bloco "Ocorrências no corpus (F)" do tooltip de um nó, vazio quando a
    # palavra não tem formas de superfície mapeadas — o caso de todo n-grama
    # de dois tokens ou mais (ver ``_formas_associadas_html``).
    def _bloco_de_formas(self, label):
        formas = self.iatexto.corpus.dict_formas_associadas.get(label) or {}
        html = _formas_associadas_html(formas)
        if not html:
            return ""
        return f"{html.replace('Ocorrências (F)', 'Ocorrências no corpus (F)')}<br><br>"

    # Comunidades do grafo pelo método e resolução da rede.
    def get_comunidades_nx(self, grafo):
        return detectar_comunidades(grafo, self.metodo_comunidades, self.resolucao)


# ===========================================================================
# Pares por contenção
# ===========================================================================


# Pares em que um termo está contido no outro: os tokens de um são
# subsequência contígua dos do outro ("banco" e "central" ⊂ "banco
# central"). Toda ocorrência do n-grama conta também como a da parte, na
# mesma posição, e o Doc2Vec compõe o vetor do n-grama pela média das
# partes: nas três redes a ligação viria da construção, não do corpus.
# Sobreposição parcial ("banco central" × "central europeu") não entra.
def pares_por_contencao(vocabulario) -> list[tuple[str, str]]:
    termos = {str(termo) for termo in vocabulario}
    pares = []
    for termo in termos:
        tokens = termo.split(" ")
        partes = {
            " ".join(tokens[i:j])
            for i in range(len(tokens))
            for j in range(i + 1, len(tokens) + 1)
            if j - i < len(tokens)
        }
        pares.extend((termo, parte) for parte in partes & termos)
    return pares


# Zera, fora da diagonal, os pares termo × parte dele numa matriz V × V
# indexada pelos termos: não viram ligação, ponte,
# nem entram nas medidas.
def _zerar_pares_por_contencao(matriz: pd.DataFrame) -> None:
    posicao = {str(termo): i for i, termo in enumerate(matriz.index)}
    pares = pares_por_contencao(matriz.index)
    if not pares:
        return
    linhas = [posicao[a] for a, b in pares] + [posicao[b] for a, b in pares]
    colunas = [posicao[b] for a, b in pares] + [posicao[a] for a, b in pares]
    valores = matriz.to_numpy(copy=True)
    valores[linhas, colunas] = 0
    matriz.iloc[:, :] = valores


# ===========================================================================
# Args builder
# ===========================================================================


# As matrizes de uma rede de palavras, todas V × V na ordem alfabética dos
# termos, e as contagens dos termos na mesma ordem.
class MatrizesRede(NamedTuple):
    simi: pd.DataFrame
    cooc: pd.DataFrame
    npmi: pd.DataFrame
    jaccard: pd.DataFrame
    contagens: tuple

    # A matriz de pesos de cada tipo de rede.
    def do_tipo(self, tipo_rede: str) -> pd.DataFrame:
        return {
            "semantica": self.simi,
            "coocorrencia": self.cooc,
            "npmi": self.npmi,
            "jaccard": self.jaccard,
        }[tipo_rede]


# Matrizes guardadas por rede (escopo, janela, vocabulário). Uma segunda
# rede com a mesma janela e o mesmo vocabulário não lê o texto de novo
# inteiro. Fica no modelo, como os demais caches
# de sessão: um modelo novo o descarta junto. O teto é em células (V² por
# entrada, 4 matrizes de 8 bytes): 1 milhão dá ~32 MB, umas 11 redes do
# corpus de 300 termos ou centenas de tópicos de 50.
MAX_CELULAS_CACHEADAS = 1_000_000


# Matrizes do cache de ``dono`` ou recém-calculadas por ``calcular``.
# ``identidade`` distingue o vocabulário dentro do escopo: no tópico, os
# próprios termos, que mudam com o top-N; no corpus, o top-N.
def matrizes_cacheadas(dono, escopo, janela, identidade, calcular) -> MatrizesRede:
    cache = getattr(dono, "_matrizes_rede_cache", None)
    if cache is None:
        cache = OrderedDict()
        dono._matrizes_rede_cache = cache
    chave = (escopo, int(janela or 0), tuple(identidade))
    if chave not in cache:
        cache[chave] = calcular()
        while len(cache) > 1 and sum(len(m.npmi) ** 2 for m in cache.values()) > (
            MAX_CELULAS_CACHEADAS
        ):
            cache.popitem(last=False)
    cache.move_to_end(chave)
    return cache[chave]


# As matrizes recortadas a ``termos`` (subconjunto dos termos delas), na
# ordem alfabética, com as contagens alinhadas.
def _fatia(matrizes: MatrizesRede, termos) -> MatrizesRede:
    ordem = sorted(termos)
    posicao = {termo: i for i, termo in enumerate(matrizes.npmi.index)}
    return MatrizesRede(
        *(m.loc[ordem, ordem] for m in (matrizes.simi, matrizes.cooc, matrizes.npmi, matrizes.jaccard)),
        tuple(matrizes.contagens[posicao[t]] for t in ordem),
    )


# Matrizes de ``termos`` no cache de ``dono`` por (escopo, janela), que
# guarda as do maior vocabulário já pedido: o valor de um par não depende
# dos outros termos (unidades contadas na sequência inteira do documento,
# cosseno pela média do vocabulário inteiro), então um vocabulário contido
# no guardado sai fatiado, sem ler o texto. Um vocabulário que não cabe no
# guardado é calculado (``calcular``) e passa a ser o guardado. É o cache
# da rede do corpus, em que o top-N é um prefixo do mesmo ranking.
def matrizes_fatiadas(dono, escopo, janela, termos, calcular) -> MatrizesRede:
    cache = getattr(dono, "_matrizes_rede_cache", None)
    if cache is None:
        cache = OrderedDict()
        dono._matrizes_rede_cache = cache
    chave = (escopo, int(janela or 0), "fatiavel")
    guardadas = cache.get(chave)
    if guardadas is None or not set(termos) <= set(guardadas.npmi.index):
        cache[chave] = guardadas = calcular()
        while len(cache) > 1 and sum(len(m.npmi) ** 2 for m in cache.values()) > (
            MAX_CELULAS_CACHEADAS
        ):
            cache.popitem(last=False)
    cache.move_to_end(chave)
    if len(guardadas.npmi.index) == len(termos):
        return guardadas
    return _fatia(guardadas, termos)


# Os ``top_n_words`` termos de maior contagem.
def _filtrar_vocabulario(vocabulario, counts_vocabulario, top_n_words):
    sorted_indices = np.argsort(counts_vocabulario)[::-1][:top_n_words]
    return [vocabulario[idx] for idx in sorted_indices if idx < len(vocabulario)]


# Cosseno V3 entre os termos: vetores originais centralizados pela média
# do vocabulário, de −1 a 1, sem reescala (o MinMax por coluna que havia
# aqui deixava a matriz assimétrica). Termo sem vetor (fora do
# ``min_count`` do Doc2Vec) fica com a linha nula: cosseno 0, nenhuma
# ligação.
def _similaridades(iatexto, termos) -> np.ndarray:
    if iatexto.nome_modelo == "Doc2Vec":
        vocabulario_vetores = list(iatexto.embeddings_instance.vocabulario_modelo)
    else:
        vocabulario_vetores = list(iatexto.vocabulario)
    posicao = {palavra: i for i, palavra in enumerate(vocabulario_vetores)}
    palavras = iatexto.vetores_originais("word_vectors")
    media = getattr(iatexto, "media_palavras", None)
    if media is None:
        media = geometria.media(palavras)
    linhas = [posicao.get(palavra, -1) for palavra in termos]
    presentes = [i for i, linha in enumerate(linhas) if linha >= 0]
    vetores = np.zeros((len(linhas), palavras.shape[1]), dtype=np.float32)
    if presentes:
        vetores[presentes] = geometria.centralizados(
            palavras, media, [linhas[i] for i in presentes]
        )
    similaridades = geometria.cosseno_entre(vetores)
    np.fill_diagonal(similaridades, 1)
    return similaridades


# Contagem de cada termo de ``termos``, lida de ``count_tokens_processado``
# (alinhado a ``iatexto.vocabulario``). Termo ausente fica com 0.
def _contagens_dos_termos(iatexto, count_tokens_processado, termos) -> tuple:
    posicao = {palavra: i for i, palavra in enumerate(termos)}
    contagens = [0] * len(termos)
    for palavra, count in zip(
        iatexto.vocabulario, np.ravel(count_tokens_processado), strict=False
    ):
        if palavra in posicao:
            contagens[posicao[palavra]] = count
    return tuple(contagens)


# As quatro matrizes da rede de palavras sobre os ``top_n_words`` termos de
# maior contagem, em ordem alfabética:
#
# - semântica: cosseno V3 (``_similaridades``);
# - coocorrência: documentos com o par a até ``janela_contexto`` termos (o
#   documento inteiro com janela 0); a diagonal é o nº de documentos com o
#   termo;
# - NPMI e Jaccard: na mesma unidade (documento ou janela deslizante,
#   ``npmi.py``). O valor de um par não depende do top-N: o total de
#   unidades não depende do vocabulário.
#
# O texto é lido uma vez para as três contagens. A semântica é
# calculada na ordem do top-N e depois reordenada: em
# float32 a ordem das linhas mexe na sétima casa, e o peso da ligação é
# arredondado a quatro. Nas quatro matrizes o par n-grama × parte dele fica
# zerado.
def get_args_rede_palavras(
    iatexto,
    vocabulario,
    counts_vocabulario,
    corpus,
    count_tokens_processado,
    janela_contexto=None,
    top_n_words=200,
) -> MatrizesRede:
    filtrados = _filtrar_vocabulario(vocabulario, counts_vocabulario, top_n_words)
    termos = sorted(filtrados)
    similaridades = pd.DataFrame(
        _similaridades(iatexto, filtrados), index=filtrados, columns=filtrados
    ).loc[termos, termos]
    contagens, total_unidades, coocorrencias = contagens_do_texto(
        corpus, termos, janela_contexto
    )
    matrizes = [
        pd.DataFrame(valores, index=termos, columns=termos)
        for valores in (
            similaridades.to_numpy(),
            coocorrencias.astype(np.int64),
            npmi_da_matriz(contagens, total_unidades),
            jaccard_da_matriz(contagens),
        )
    ]
    for matriz in matrizes:
        _zerar_pares_por_contencao(matriz)
    return MatrizesRede(
        *matrizes, _contagens_dos_termos(iatexto, count_tokens_processado, termos)
    )
