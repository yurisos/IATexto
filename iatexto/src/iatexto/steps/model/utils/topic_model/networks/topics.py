from __future__ import annotations
import re
import networkx as nx
import numpy as np
import pandas as pd
from iatexto._logging import get_logger
from iatexto.steps.model.utils.chi2 import categoria_selecionada
from iatexto.steps.model.utils.topic_model.networks.centralidades import (
    ROTULOS_CENTRALIDADE,
    calcular_centralidades,
    grafo_com_peso_bruto,
    grafo_de_distancias,
)
from iatexto.steps.model.utils.topic_model.networks.comunidades import (
    RESOLUCAO_PADRAO,
    detectar_comunidades,
)
from iatexto.steps.model.utils.topic_model.networks.helpers import _node_title_palavra
from iatexto.steps.model.utils.topic_model.networks.pontes import (
    buscar_pontes,
    contar_componentes,
    grafo_das_positivas,
    grafo_para_medidas,
)
from iatexto.topic_display import com_prefixo_de_exibicao, numero_de_exibicao

# Rede de tópicos (``RedeTopicos``).
#
# Constrói o grafo networkx em que os nós são tópicos e as arestas são
# similaridades inter-tópicos (semântica, coocorrência ou NPMI).
# Opcionalmente enriquece cada nó de tópico com as palavras mais
# significativas por χ², TF-IDF e similaridade, mais os metadados mais
# associados a aquele tópico por χ². Comunidades são detectadas com
# Louvain / Greedy Modularity / Label Propagation.
#
# Usado por ``extract_enriched_topics_network`` (API) após o modelo de
# tópicos ser fitado; o helper ``get_args_rede_topicos`` no fim deste
# módulo materializa as entradas que a classe precisa a partir de uma
# instância IATexto totalmente populada.


log = get_logger(__name__)

# ===========================================================================
# RedeTopicos
# ===========================================================================


# Classe para rede de tópicos baseada em matriz de similaridades ou coocorrências.
# Método para criação e visualização de rede de tópicos com pyvis.
# Parâmetros:
#     iatexto: objeto IAtexto
#     simi_palavras_df: DataFrame
#         Matriz de similaridades ou coocorrências entre palavras.
#     counts_vocabulario_df: DataFrame
#         Contagem de palavras por tópico.
class RedeTopicos:
    def __init__(
        self,
        iatexto,
        simi_palavras_df,
        counts_vocabulario_df,
    ):
        self.iatexto = iatexto
        if self.iatexto.modelo.topicos_chi2 is None:
            self.iatexto.modelo.set_topicos_chi2()
        self.simi_palavras_df = simi_palavras_df
        self.counts_vocabulario_df = counts_vocabulario_df
        self.max_palavras_por_topico = self.iatexto.kwargs_rede_topicos.get(
            "max_palavras_por_topico", 0
        )
        self.max_metadados_por_topico = self.iatexto.kwargs_rede_topicos.get(
            "max_metadados_por_topico", 5
        )
        self.min_count_topicos = self.iatexto.kwargs_rede_topicos.get("min_count_topicos", 3)
        self.min_count_palavras = self.iatexto.kwargs_rede_topicos.get("min_count_palavras", 3)
        self.min_count_metadados = self.iatexto.kwargs_rede_topicos.get("min_count_metadados", 3)
        self.metadados_selecionados = self.iatexto.kwargs_rede_topicos.get(
            "metadados_selecionados", None
        )
        self.categorias_excluidas = self.iatexto.kwargs_rede_topicos.get(
            "categorias_excluidas", None
        )
        self.peso_min_ligacoes = None  # definido posteriormente
        self.peso_min_complementares = None  # definido posteriormente
        self.percentil_min_ligacoes = self.iatexto.kwargs_rede_topicos.get(
            "percentil_min_ligacoes", 0
        )
        self.percentil_min_complementares = self.iatexto.kwargs_rede_topicos.get(
            "percentil_min_complementares", 80
        )
        self.arvore_maxima = self.iatexto.kwargs_rede_topicos.get("arvore_maxima", 0)
        self.centralidade_pos_mst = self.iatexto.kwargs_rede_topicos.get(
            "centralidade_pos_mst", True
        )
        self.ligacoes_complementares = self.iatexto.kwargs_rede_topicos.get(
            "ligacoes_complementares", 1
        )
        self.manter_conectada = self.iatexto.kwargs_rede_topicos.get("manter_conectada", True)
        self.identificar_comunidades = self.iatexto.kwargs_rede_topicos.get(
            "identificar_comunidades", 0
        )
        self.eliminar_palavras_repetidas = self.iatexto.kwargs_rede_topicos.get(
            "eliminar_palavras_repetidas", 1
        )
        self.metodo_comunidades = self.iatexto.kwargs_rede_topicos.get(
            "metodo_comunidades", "louvain"
        )
        self.resolucao = self.iatexto.kwargs_rede_topicos.get("resolucao", RESOLUCAO_PADRAO)
        self.min_scale = self.iatexto.kwargs_rede_topicos.get("min_scale", 10)
        self.max_scale = self.iatexto.kwargs_rede_topicos.get("max_scale", 40)
        self.rotulo_do_topico = self.iatexto.kwargs_rede_topicos.get("rotulo_do_topico", False)
        self.layout = self.iatexto.kwargs_rede_topicos.get("layout", "force_atlas_2based")
        self.tipo_rede = "semantica"
        self.grafo_nx = None
        self.grafo_completo = None
        self.grafo_medido = None
        self.arestas_arvore = None
        self.pontes = []
        self.n_componentes = 0
        self.centralidades = None
        self.stats_vocabulario_df = self.iatexto.bow.stats_vocabulario_df
        self.N_counts_retidos, self.F_counts_retidos = (
            self.iatexto.modelo._get_N_F_counts_retidos()
        )
        self.n_count_metadados_mapper = {}
        self.palavras_significativas_por_topico, self.metadados_significativos_por_topico = (
            self._set_resultados_chi2()
        )
        self.fig_html = None

    # Filtra pela variável de origem quando ``metadados_selecionados`` está
    # definido (None/vazio = todas as variáveis significativas) e tira as
    # ``categorias_excluidas`` (``chi2.categoria_selecionada``).
    def _metadado_esta_selecionado(self, nome_metadado):
        return categoria_selecionada(
            nome_metadado, self.metadados_selecionados, self.categorias_excluidas
        )

    # Total (N) de cada característica entre os classificados, na tabela do χ².
    # Metadados levam o prefixo ``*``.
    def _totais_chi2(self):
        return self.iatexto.modelo.chi2._df_contingencia["Total"].to_dict()

    # O vocabulário χ² que o modelo já selecionou (significância, piso no
    # tópico e teto), menos os termos abaixo da contagem mínima desta rede.
    # Tópicos sem termo aparecem com lista vazia.
    def _palavras_significativas(self, totais):
        return {
            topico: [(p, chi2) for p, chi2 in pares if totais.get(p, 0) >= self.min_count_palavras]
            for topico, pares in self.iatexto.modelo.chi2.topicos_chi2.items()
            if topico != -1
        }

    # As variáveis sobrerrepresentadas que o modelo já associou a cada tópico,
    # menos as abaixo da contagem mínima desta rede e as não selecionadas.
    # Preenche ``n_count_metadados_mapper`` porque os nós de metadado leem o
    # total de lá.
    def _metadados_significativos(self, totais):
        por_topico = {}
        for topico, pares in self.iatexto.modelo.chi2.ensure_variaveis_associadas().items():
            por_topico[topico] = []
            for metadado, chi2 in pares:
                total = totais.get(f"*{metadado}", 0)
                if chi2 > 0 and total >= self.min_count_metadados and (
                    self._metadado_esta_selecionado(metadado)
                ):
                    por_topico[topico].append((metadado, chi2))
                    self.n_count_metadados_mapper[metadado] = total
        return por_topico

    # Lê da seleção do χ² as palavras e os metadados desta rede.
    def _set_resultados_chi2(self):
        self.iatexto.modelo.chi2.ensure_tabelas()
        totais = self._totais_chi2()
        palavras = self._palavras_significativas(totais)
        self.n_count_metadados_mapper = {}
        try:
            metadados = self._metadados_significativos(totais)
        except (AttributeError, KeyError, ValueError, TypeError) as exc:
            log.debug("No significant metadata for topics (%s).", exc)
            metadados = None
        return palavras, metadados

    def get_nodes(self):
        ids = [indice for indice, _ in enumerate(self.simi_palavras_df.index)]
        sizes = [count for count in self.counts_vocabulario_df]
        outliers = self.iatexto.modelo.bertopic._outliers
        labels = self.iatexto.modelo.rotulos[outliers:]

        nodes = []
        for id, size in zip(ids, sizes, strict=False):
            words_iatexto, words_simi, words_chi2, _ = self.iatexto.modelo._get_vocabulario_topico(
                id
            )
            se_mais_de_50_palavras = " (Top 50)" if (len(words_chi2) > 50) else ""
            words_chi2 = words_chi2[:50]
            words_iatexto = ", ".join(words_iatexto)
            words_simi = ", ".join(words_simi)
            words_chi2 = ", ".join(words_chi2)
            # TODO: Quebrar texto em mais linhas
            words_iatexto = self.iatexto.modelo._quebrar_linhas_texto_hover(words_iatexto)
            words_simi = self.iatexto.modelo._quebrar_linhas_texto_hover(words_simi)
            words_chi2 = self.iatexto.modelo._quebrar_linhas_texto_hover(words_chi2)
            words_iatexto = f"<b>N-TF-IDF:</b><br>{words_iatexto}"
            words_simi = f"<b>N-Simi:</b><br>{words_simi}"
            words_chi2 = f"<b>Chi2{se_mais_de_50_palavras}:</b><br>{words_chi2}"

            metadados_significativos_topico = (
                self.metadados_significativos_por_topico.get(id, [])
                if self.metadados_significativos_por_topico
                else []
            )
            if metadados_significativos_topico:
                metadados_significativos_topico = [
                    f"{metadado} (χ2: {chi2:.2f})"
                    for metadado, chi2 in metadados_significativos_topico
                ]
                metadados_significativos_topico = ", ".join(metadados_significativos_topico)
                metadados_significativos_topico = self.iatexto.modelo._quebrar_linhas_texto_hover(
                    metadados_significativos_topico
                )
                metadados_significativos_topico = (
                    f"<b>Variáveis associadas:</b><br>{metadados_significativos_topico}<br>"
                )
            else:
                metadados_significativos_topico = ""

            # Rótulo do tópico, já com o número de exibição: ``labels``
            # traz o id cru como prefixo ("2 - saúde"), e o nó é texto na
            # tela e nos arquivos exportados da rede. O ``id`` do nó, esse
            # sim, continua cru — é por ele que o front resolve tudo.
            rotulo_inicial = (
                com_prefixo_de_exibicao(labels[id])
                if self.rotulo_do_topico
                else str(numero_de_exibicao(id))
            )
            rotulo_topico = re.sub(r" - ", ".", rotulo_inicial)
            if len(rotulo_topico.split(".")) > 5:
                rotulo_topico = ".".join(rotulo_topico.split(".")[:4])

            if self.min_count_topicos <= size:
                nodes.append(
                    {
                        "id": id,
                        "value": size,
                        "label": rotulo_topico,
                        "title": f'<span style="font-size: 20px;"><b>Tópico {rotulo_inicial}</b> (N={size})</span><br><br>{words_iatexto}<br><br>{words_simi}<br><br>{words_chi2}<br><br>{metadados_significativos_topico}',
                    }
                )
        return nodes

    # Matriz de similaridades entre tópicos como array denso, uma vez por
    # rede. Mesmo motivo do equivalente em ``words.py``: o acesso escalar
    # ``iloc[i, j]`` custa um desempacotamento por par, e o laço duplo
    # percorria todos os pares duas vezes.
    def _matriz_similaridades(self):
        if getattr(self, "_matriz_simi_cache", None) is None:
            self._matriz_simi_cache = self.simi_palavras_df.to_numpy(
                dtype=float, na_value=np.nan
            )
        return self._matriz_simi_cache

    # Os pares (i, j) com i < j e o peso de cada um, na mesma ordem em que o
    # laço duplo os produzia.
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
        pesos = pesos_pares[pesos_pares > 0]

        # ``pesos`` vazio = nenhum par passou do piso de associação. Acontece
        # quando o modelo tem um tópico só, ou quando todas as similaridades
        # entre tópicos são não-positivas. Sem pares não há percentil a
        # calcular — ``np.percentile([])`` estoura — nem aresta a desenhar.
        # Os cortes vão para infinito para que o caminho das ligações
        # complementares também não acrescente nada.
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

    # Ligações do corte por percentil com a similaridade bruta e a escalada
    # (bruta ÷ a maior da rede, 0 a 1). O escalado é o ``weight`` do grafo
    # (árvore máxima, balão) e só vale dentro desta rede; o bruto é o
    # comparável entre redes. Todas as ligações do corte são > 0, então o
    # ÷máximo não zera nenhuma e preserva a ordem (a árvore não muda).
    def _arestas_escaladas(self, nodes):
        edges = self.get_edges(nodes)
        if not edges:
            self._maior_peso = 1.0
            return []
        self._maior_peso = max(float(edge[2]) for edge in edges)
        return [
            (origem, destino, float(bruto), float(bruto) / self._maior_peso)
            for origem, destino, bruto in edges
        ]

    # Atributos de uma ligação tópico↔tópico (do corte ou ponte).
    def _dados_da_ligacao(self, similaridade, ponte=False):
        escalado = similaridade / (getattr(self, "_maior_peso", 0) or 1.0)
        dados = {
            "weight": escalado,
            "peso_bruto": similaridade,
            "peso_escalado": escalado,
            "label": f"Sim={similaridade:.3f}",
        }
        return {**dados, "ponte": True} if ponte else dados

    def get_grafo_nx(self):
        grafo = nx.Graph()
        nodes = self.get_nodes()
        for node in nodes:
            grafo.add_node(
                node["id"],
                label=node["label"],
                value=node["value"],
                title=node["title"],
                tipo="topico",
            )
        for origem, destino, similaridade, _ in self._arestas_escaladas(nodes):
            grafo.add_edge(origem, destino, **self._dados_da_ligacao(similaridade))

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

    # Grafo das medidas (``pontes.py``): por padrão, o desenho (todos os
    # cortes, não só a árvore; o nome ``centralidade_pos_mst`` é herança);
    # desligado, todos os pares de similaridade positiva, sem depender do
    # percentil. Sempre com a similaridade bruta: a
    # modularidade não é invariante a somar uma constante aos pesos.
    def _grafo_medido(self, nodes, reduzido):
        if self.centralidade_pos_mst:
            return grafo_com_peso_bruto(grafo_para_medidas(None, reduzido, True))
        ids = [node["id"] for node in nodes]
        return grafo_das_positivas(ids, *self._pares_e_pesos(ids))

    # Árvore máxima mais as ligações complementares acima do percentil —
    # a rede que vai para a tela. ``arestas_arvore`` guarda o recorte da
    # árvore antes das complementares, que a exportação usa para dizer de
    # onde veio cada ligação desenhada. Sem árvore, o desenho é uma cópia
    # do grafo de base e não há complementares (o percentil delas só se
    # aplica sobre a árvore).
    # Nós solitários ficam: na rede de tópicos um tópico sem ligação ainda
    # é um resultado a mostrar.
    def _reduzir_grafo(self, grafo, nodes):
        self.arestas_arvore = None
        if not self.arvore_maxima:
            return grafo.copy()
        reduzido = nx.maximum_spanning_tree(grafo, weight="weight", algorithm="kruskal")
        self.arestas_arvore = {frozenset(par) for par in reduzido.edges()}
        if not self.ligacoes_complementares:
            return reduzido
        for origem, destino, dados in list(grafo.edges(data=True)):
            if dados["peso_bruto"] >= self.peso_min_complementares:
                reduzido.add_edge(origem, destino, **{**dados, "color": "#A8A8A8"})
        return reduzido

    # Com "Manter a rede conectada", acrescenta ao desenho a ponte mais
    # forte entre cada par de pedaços do grafo de base (``pontes.py``).
    def _acrescentar_pontes(self, grafo, reduzido, nodes):
        self.pontes = []
        if not self.manter_conectada:
            return
        pares_i, pares_j, pesos = self._pares_e_pesos([node["id"] for node in nodes])
        for origem, destino, similaridade in buscar_pontes(grafo, pares_i, pares_j, pesos):
            reduzido.add_edge(origem, destino, **self._dados_da_ligacao(similaridade, True))
            self.pontes.append((origem, destino, similaridade))

    # Acrescenta ao tooltip de cada nó as seis centralidades, em bruto e
    # escaladas.
    def _anotar_centralidades(self, grafo):
        for no in grafo.nodes():
            medidas = "".join(
                f"{rotulo}: {self.centralidades[chave][no]:.3f}"
                f" | {self.centralidades[f'{chave}_escalado'][no]:.3f}<br>"
                for rotulo, chave in ROTULOS_CENTRALIDADE
            )
            grafo.nodes[no]["title"] = (
                f"{grafo.nodes[no]['title']}<br>"
                "<b>Centralidade do nó: Bruto | Fração do mais central</b><br>"
                f"{medidas}"
            )

    # Comunidades do grafo pelo método e resolução da rede.
    def get_comunidades_nx(self, grafo):
        return detectar_comunidades(grafo, self.metodo_comunidades, self.resolucao)

    # Combina N-TF-IDF, N-Simi e χ² num único ranking por tópico, para que
    # ``max_palavras_por_topico`` limite o total de palavras únicas no grafo
    # (e não até 3x esse valor, um corte independente por lente).
    #
    # Cada métrica é normalizada (min-max, por tópico) antes da soma: uma
    # palavra vitoriosa "de lavada" numa lente pesa mais que uma vitória
    # apertada, mas nenhuma lente domina por estar numa escala maior.
    def _selecionar_palavras_por_topico(self, topic_ids):
        topicos_tfidf = self.iatexto.modelo.topicos_iatexto
        topicos_simi = self.iatexto.modelo.topicos_similaridades
        topicos_chi2 = self.palavras_significativas_por_topico

        palavras_permitidas_por_topico: dict[int, set[str]] = {}
        for topico in topic_ids:
            scores: dict[str, float] = {}
            for fonte in (
                topicos_tfidf.get(topico, []),
                topicos_simi.get(topico, []),
                topicos_chi2.get(topico, []),
            ):
                if not fonte:
                    continue
                valores = [valor for _, valor in fonte]
                minimo, maximo = min(valores), max(valores)
                amplitude = (maximo - minimo) or 1.0
                for palavra, valor in fonte:
                    normalizado = (valor - minimo) / amplitude
                    scores[palavra] = scores.get(palavra, 0.0) + normalizado

            max_palavras = (
                self.max_palavras_por_topico
                if self.max_palavras_por_topico is not None
                else len(scores)
            )
            ranking = sorted(scores.items(), key=lambda item: item[1], reverse=True)
            palavras_permitidas_por_topico[topico] = {
                palavra for palavra, _ in ranking[:max_palavras]
            }
        return palavras_permitidas_por_topico

    # Adiciona as top_k palavras mais significativas por tópico com base no TF-IDF
    def _add_nodes_edges_palavras_tfidf(self, grafo, topic_ids, palavras_permitidas):
        topicos_tfidf = self.iatexto.modelo.topicos_iatexto
        for topico, resultado in topicos_tfidf.items():
            if topico in topic_ids:
                permitidas = palavras_permitidas.get(topico, set())
                for palavra, tfidf in resultado:
                    if palavra not in permitidas:
                        continue
                    label = f"{palavra}"
                    n_count = self.N_counts_retidos.get(palavra, 0)
                    f_count = self.F_counts_retidos.get(palavra, 0)
                    if palavra.isdigit():
                        palavra = f"{palavra}."  # Ponto para evitar conflito com números
                    # Verificar se a palavra é um número
                    if palavra not in grafo.nodes:
                        grafo.add_node(
                            palavra,
                            label=label,
                            value=int(n_count),
                            title=_node_title_palavra(
                                palavra,
                                n_count,
                                f_count,
                                self.iatexto.corpus.dict_formas_associadas.get(palavra, {}),
                            ),
                            tipo="palavra",
                        )
                    if not grafo.has_edge(topico, palavra):
                        weight = tfidf / 3
                        grafo.add_edge(
                            topico,
                            palavra,
                            weight=weight,
                            label=f"TF-IDF={tfidf:.2f}",
                            color="#d5d5d5",
                            tfidf=float(tfidf),
                        )

    # Adiciona as top_k palavras mais significativas por tópico com base na
    # similaridade semântica. No peso da ligação, o N-Simi entra dividido
    # pelo maior N-Simi do tópico, como o N-TF-IDF e o χ² já entram:
    # o cosseno V3 tem teto bem abaixo de 1 e pesaria menos na média dos
    # três. O rótulo e o campo ``simi`` seguem com o cosseno absoluto; o
    # dividido fica em ``simi_escalado``, para o cartão da ligação.
    def _add_nodes_edges_palavras_simi(self, grafo, topic_ids, palavras_permitidas):
        topicos_simi = self.iatexto.modelo.topicos_similaridades
        for topico, resultado in topicos_simi.items():
            if topico in topic_ids:
                maior = max((float(simi) for _, simi in resultado), default=0.0)
                maior = maior if maior > 0 else 1.0
                permitidas = palavras_permitidas.get(topico, set())
                for palavra, simi in resultado:
                    if palavra not in permitidas:
                        continue
                    label = f"{palavra}"
                    n_count = self.N_counts_retidos.get(palavra, 0)
                    f_count = self.F_counts_retidos.get(palavra, 0)
                    if palavra.isdigit():
                        palavra = f"{palavra}."  # Ponto para evitar conflito com números
                    if palavra not in grafo.nodes:
                        # n_count = self.stats_vocabulario_df.loc[palavra, "Contingência (N)"]
                        # f_count = self.stats_vocabulario_df.loc[palavra, "Frequência (F)"]
                        grafo.add_node(
                            palavra,
                            label=label,
                            value=int(n_count),
                            title=_node_title_palavra(
                                palavra,
                                n_count,
                                f_count,
                                self.iatexto.corpus.dict_formas_associadas.get(palavra, {}),
                            ),
                            tipo="palavra",
                        )
                    if not grafo.has_edge(topico, palavra):
                        weight = simi / maior / 3
                        grafo.add_edge(
                            topico,
                            palavra,
                            weight=weight,
                            label=f"Sim={simi:.2f}",
                            color="#d5d5d5",
                            simi=float(simi),
                            simi_escalado=float(simi / maior),
                        )
                    else:
                        label = grafo.get_edge_data(topico, palavra)["label"]
                        novo_label = f"{label}\nSim={simi:.2f}"
                        weight = grafo.get_edge_data(topico, palavra)["weight"]
                        novo_peso = weight + (simi / maior / 3)
                        edge_data = grafo.get_edge_data(topico, palavra)
                        edge_data["weight"] = novo_peso
                        edge_data["label"] = novo_label
                        edge_data["simi"] = float(simi)
                        edge_data["simi_escalado"] = float(simi / maior)

    # Adiciona as top_k palavras mais significativas por tópico com base no teste de qui-quadrado (χ²)
    def _add_nodes_edges_palavras_chi2(self, grafo, topic_ids, palavras_permitidas):
        for topico, resultado in self.palavras_significativas_por_topico.items():
            if topico in topic_ids:
                if not resultado:
                    continue
                chi2_values = [chi2 for _, chi2 in resultado]
                chi2_values_escalados = _dividir_pelo_maximo(chi2_values)
                chi2_map = dict(zip(chi2_values, chi2_values_escalados, strict=True))
                permitidas = palavras_permitidas.get(topico, set())
                for palavra, chi2 in resultado:
                    if palavra not in permitidas:
                        continue
                    label = f"{palavra}"
                    n_count = self.N_counts_retidos.get(palavra, 0)
                    f_count = self.F_counts_retidos.get(palavra, 0)
                    if palavra.isdigit():
                        palavra = f"{palavra}."  # Ponto para evitar conflito com números
                    if palavra not in grafo.nodes:
                        # verificar se não existe conexão entre o tópico e a palavra
                        grafo.add_node(
                            palavra,
                            label=label,
                            value=int(n_count),
                            title=_node_title_palavra(
                                palavra,
                                n_count,
                                f_count,
                                self.iatexto.corpus.dict_formas_associadas.get(palavra, {}),
                            ),
                            tipo="palavra",
                        )
                    label_chi2 = f"χ²={chi2:.2f} | {chi2_map.get(chi2, 0):.2f}"
                    escores_chi2 = {
                        "chi2": float(chi2),
                        "chi2_escalado": float(chi2_map.get(chi2, 0)),
                    }
                    if not grafo.has_edge(topico, palavra):
                        weight = chi2_map.get(chi2, 0) / 3
                        grafo.add_edge(
                            topico,
                            palavra,
                            weight=weight,
                            label=label_chi2,
                            color="#d5d5d5",
                            **escores_chi2,
                        )
                    else:
                        label = grafo.get_edge_data(topico, palavra)["label"]
                        novo_label = f"{label}\n{label_chi2}"
                        weight = grafo.get_edge_data(topico, palavra)["weight"]
                        novo_peso = weight + (chi2_map.get(chi2, 0) / 3)
                        edge_data = grafo.get_edge_data(topico, palavra)
                        edge_data["weight"] = novo_peso
                        edge_data["label"] = novo_label
                        edge_data.update(escores_chi2)

    # Ligações tópico↔metadado por χ². O escalado é o χ² dividido pelo
    # maior χ² de metadado DO TÓPICO (0 a 1, zero continua zero), a mesma
    # régua do termo em cada lente: o χ² cresce com o tamanho do tópico, e
    # o maior da rede deixaria os tópicos pequenos sempre com variáveis
    # fracas e afastadas. É o que se mostra ao lado do bruto e o ``weight``
    # do desenho. O front escala a espessura por tipo de ligação.
    def _add_nodes_edges_metadados_chi2(self, grafo, topic_ids):
        if self.metadados_significativos_por_topico is not None:
            for topico, resultado in self.metadados_significativos_por_topico.items():
                if topico in topic_ids and resultado:
                    chi2_values = [chi2 for _, chi2 in resultado]
                    chi2_map = dict(
                        zip(chi2_values, _dividir_pelo_maximo(chi2_values), strict=True)
                    )
                    max_metadados = (
                        self.max_metadados_por_topico
                        if self.max_metadados_por_topico is not None
                        else len(resultado)
                    )
                    if max_metadados > 0:
                        for metadado, chi2 in resultado[:max_metadados]:
                            chi2_escalado = float(chi2_map.get(chi2, 0))
                            str_metadado = str(metadado)
                            n_count = self.n_count_metadados_mapper.get(str_metadado, 0)
                            grafo.add_node(
                                str_metadado,
                                label=metadado,
                                value=int(n_count),
                                title=f'<b style="color: white;">*{metadado}</b> <span style="color: white;">(N = {n_count})</span>',
                                color="#333333",
                                tipo="metadado",
                            )
                            grafo.add_edge(
                                topico,
                                metadado,
                                weight=chi2_escalado,
                                peso_bruto=float(chi2),
                                peso_escalado=chi2_escalado,
                                label=f"χ²={chi2:.2f}",
                                dashes=[10, 10],
                            )


# χ² dividido pelo maior da lista (0 a 1). Era um MinMax para 0,1 a 1
# com um 0 artificial anexado, que é o mesmo que 0,1 + 0,9·χ²/máximo: a
# régua passa a ser a própria proporção.
def _dividir_pelo_maximo(valores):
    valores = np.asarray(valores, dtype=float)
    maximo = valores.max() if valores.size else 0
    return valores / maximo if maximo > 0 else np.zeros_like(valores)


# ===========================================================================
# Args builder
# ===========================================================================


def get_args_rede_topicos(iatexto):
    outliers = iatexto.modelo.bertopic._outliers
    rotulos_topicos = iatexto.modelo._gerar_rotulos_iatexto(
        n_palavras=10, prefixo=False, tamanho_palavra=10, separador=" - "
    )
    rotulos_topicos = rotulos_topicos[outliers:]
    counts_topicos = iatexto.modelo.topicos_info["N"][outliers:].to_list()
    simi_topicos_df = pd.DataFrame(
        iatexto.modelo.similaridades_topicos_x_topicos,
        columns=rotulos_topicos,
        index=rotulos_topicos,
    )
    return simi_topicos_df, counts_topicos
