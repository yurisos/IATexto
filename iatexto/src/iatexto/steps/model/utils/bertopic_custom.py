import numpy as np
import pandas as pd
import plotly.figure_factory as ff
from bertopic import BERTopic as OriginalBERTopic
from bertopic._utils import (
    check_documents_type,
    check_is_fitted,
)
from scipy.cluster import hierarchy
from scipy.cluster.hierarchy import fcluster
from scipy.spatial.distance import squareform
from iatexto.steps.model.topicos_iatexto import palavras_tfidf_medio
from iatexto.steps.model.utils import geometria
from iatexto.topic_display import (
    com_prefixo_de_exibicao,
)

# RASCUNHO CustomBERTopic
# Customização da classe BERTopic para integração com IATexto
# Original disponível em: https://github.com/MaartenGr/BERTopic
# Autor original: Maarten Grootendorst


class CustomBERTopic(OriginalBERTopic):
    def __init__(self, iatexto=None, *args, **kwargs):
        self.iatexto = iatexto
        super().__init__(*args, **kwargs)

    ### VISUALIZAÇÃO ###

    # Função adaptada de hierarchical_topics do BERTopic original para criar uma hierarquia de tópicos baseada em centroides.
    # O nome de cada junção são as palavras de maior TF-IDF médio nos
    # documentos dos tópicos agrupados, o mesmo critério do N-TF-IDF, e
    # não o c-TF-IDF do BERTopic.
    def custom_hierarchical_topics(
        self,
        docs,
        Z,
    ):
        check_documents_type(docs)
        topicos_por_doc = np.asarray(self.topics_)

        # Extrai clusters
        hier_topics = pd.DataFrame(
            columns=[
                "Parent_ID",
                "Parent_Name",
                "Topics",
                "Child_Left_ID",
                "Child_Left_Name",
                "Child_Right_ID",
                "Child_Right_Name",
            ]
        )

        for index in range(len(Z)):
            # Encontra documentos clusterizados
            clusters = fcluster(Z, t=Z[index][2], criterion="distance") - self._outliers

            nr_clusters = len(clusters)

            # Extrai o primeiro tópico que encontrarmos para obter o conjunto de tópicos em um tópico mesclado
            topic = None
            val = Z[index][0]
            while topic is None:
                if val - len(clusters) < 0:
                    topic = int(val)
                else:
                    val = Z[int(val - len(clusters))][0]
            clustered_topics = [i for i, x in enumerate(clusters) if x == clusters[topic]]

            # Palavras do pai pelo TF-IDF médio dos documentos agrupados
            idx_docs = np.flatnonzero(np.isin(topicos_por_doc, clustered_topics))
            palavras = palavras_tfidf_medio(self.iatexto.modelo, idx_docs, 5)

            # Extrai nome e ID do pai
            parent_id = index + len(clusters)
            parent_name = " - ".join(palavra for palavra, _ in palavras)

            # Extrai nome e ID do filho
            Z_id = Z[index][0]
            child_left_id = Z_id if Z_id - nr_clusters < 0 else Z_id - nr_clusters

            if Z_id - nr_clusters < 0:
                child_left_name = " - ".join([x[0] for x in self.get_topic(Z_id)][:5])
            else:
                child_left_name = hier_topics.iloc[int(child_left_id)].Parent_Name

            # Extrai nome e ID do filho
            Z_id = Z[index][1]
            child_right_id = Z_id if Z_id - nr_clusters < 0 else Z_id - nr_clusters

            if Z_id - nr_clusters < 0:
                child_right_name = " - ".join([x[0] for x in self.get_topic(Z_id)][:5])
            else:
                child_right_name = hier_topics.iloc[int(child_right_id)].Parent_Name

            # Salva os resultados
            hier_topics.loc[len(hier_topics), :] = [
                parent_id,
                parent_name,
                clustered_topics,
                int(Z[index][0]),
                child_left_name,
                int(Z[index][1]),
                child_right_name,
            ]

        hier_topics["Distance"] = Z[:, 2]
        hier_topics = hier_topics.sort_values("Parent_ID", ascending=False)
        hier_topics[["Parent_ID", "Child_Left_ID", "Child_Right_ID"]] = hier_topics[
            ["Parent_ID", "Child_Left_ID", "Child_Right_ID"]
        ].astype(str)

        return hier_topics

    # Dados da figura do dendrograma: seleção de tópicos, linkage UPGMA,
    # anotações de hierarquia e o LAYOUT do dendrograma (posições dos
    # segmentos, via ``ff.create_dendrogram`` — posição é geometria e
    # fica no backend), mais a atribuição de cor
    # por segmento como ÍNDICE na escala (0 = neutro; 1+ = clusters sob o
    # ponto de corte). Ticks, barras, escala de cores concreta e todo o
    # resto do desenho são apresentação (src/charts/dendrogram.js). As
    # folhas saem na ordem dos ticks, com id cru, contagem, percentual e
    # o rótulo corrente sem prefixo numérico. ``linkage`` dado (a árvore da
    # CHD) substitui o UPGMA sobre os centroides no desenho.
    #
    # A distância é a da fusão: 1 − cos V3 entre os centroides de
    # ``topic_embeddings_`` (já centralizados e em L2), para que o
    # desenho e o corte da Etapa 07 leiam a mesma matriz.
    def dados_dendrograma(
        self,
        topics: list[int] | None = None,
        top_n_topics: int | None = None,
        color_threshold: float = 0,
        Z: np.ndarray = None,
        hierarchical_topics: pd.DataFrame = None,
        linkage: np.ndarray | None = None,
    ) -> dict:
        check_is_fitted(self)

        def distance_function(x):
            cos = geometria.cosseno_entre(x)
            np.fill_diagonal(cos, 1)
            return geometria.distancia_de_cosseno(cos)

        def linkage_function(x):
            if linkage is not None:
                return linkage
            return hierarchy.linkage(x, method="average", optimal_ordering=True)

        freq_df = self.get_topic_freq()
        freq_df = freq_df.loc[freq_df.Topic != -1, :]
        if topics is not None:
            topics = list(topics)
        elif top_n_topics is not None:
            topics = sorted(freq_df.Topic.to_list()[:top_n_topics])
        else:
            topics = sorted(freq_df.Topic.to_list())

        all_topics = sorted(list(self.get_topics().keys()))
        indices = np.array([all_topics.index(topic) for topic in topics])
        embeddings = np.asarray(self.topic_embeddings_)[indices]

        if hierarchical_topics is not None and len(topics) == len(freq_df.Topic.to_list()):
            annotations = self._get_annotations(
                hierarchical_topics=hierarchical_topics,
                orientation="left",
                custom_labels=True,
                Z=Z,
            )
        else:
            annotations = None

        def distance_function_viz(x):
            return self._custom_validate_distance_matrix(distance_function(x), embeddings.shape[0])

        # A escala concreta é do cliente; aqui só precisamos de UMA lista
        # com a mesma CARDINALIDADE da que o cliente monta (neutro +
        # len(topics) posições), para o ff atribuir cores distintas por
        # cluster e nós convertermos cada cor de volta em índice.
        colorscale = [f"#{i:06X}" for i in range(len(topics) + 1)]
        fig = ff.create_dendrogram(
            embeddings,
            orientation="left",
            distfun=distance_function_viz,
            colorscale=colorscale,
            linkagefun=linkage_function,
            hovertext=annotations,
            color_threshold=color_threshold,
        )
        indice_da_cor = {cor: i for i, cor in enumerate(colorscale)}

        links = []
        for data in fig.data:
            links.append(
                {
                    "x": [float(v) for v in data["x"]],
                    "y": [float(v) for v in data["y"]],
                    "color_index": indice_da_cor.get(str(data["marker"]["color"]).upper(), 0),
                    "text": list(data["text"]) if data["text"] is not None else None,
                }
            )

        tickvals = [float(v) for v in fig.layout.yaxis.tickvals]
        porcentagens = self.iatexto.modelo.topico_porcentagem_mapper
        leaves = []
        for posicao, tick in zip(fig.layout.yaxis.ticktext, tickvals, strict=True):
            topico = topics[int(posicao)]
            rotulo_cru = self.custom_labels_[topico + self._outliers]
            _, rotulo = rotulo_cru.split(" - ", 1)
            leaves.append(
                {
                    "n": int(topico),
                    "tickval": tick,
                    "count": int(self.topic_sizes_.get(topico, 0)),
                    "pct": float(porcentagens.get(topico, 0.0)),
                    "label": rotulo,
                }
            )

        return {
            "color_threshold": float(color_threshold) if color_threshold else None,
            "links": links,
            "leaves": leaves,
        }

    # Tópicos ao longo do tempo: para cada período (intervalo de datas ou
    # categoria), quantos documentos cada tópico tem e quais são. Os termos
    # específicos de cada ponto são o χ² do período dentro do tópico, que o
    # chamador calcula sobre esses ids (``especificidades`` em chi2.py).
    #
    # ``doc_indices`` são as linhas do BoW dos documentos de ``docs`` (o
    # chamador tira os documentos sem data); o tópico de cada um sai delas,
    # e sem elas vale a posição na lista. ``timestamps`` em string têm o
    # formato inferido, ou ``datetime_format``. ``nr_bins`` agrupa as datas
    # em intervalos iguais; ``periodo`` (frequência do pandas: "D", "W",
    # "M", "Q", "Y"), em unidades de calendário. O período leva o início e
    # o fim do intervalo.
    #
    # Devolve um DataFrame com tópico, frequência, período, fim do período (nulo sem ``nr_bins``), frequência
    # relativa, total do período e os ids dos documentos do ponto.
    def custom_topics_over_time(
        self,
        docs: list[str],
        timestamps: list[str] | list[int],
        nr_bins: int | None = None,
        datetime_format: str | None = None,
        doc_indices: list[int] | None = None,
        periodo: str | None = None,
    ) -> pd.DataFrame:
        check_is_fitted(self)
        check_documents_type(docs)
        ids = np.arange(len(docs)) if doc_indices is None else np.asarray(doc_indices)
        documents = pd.DataFrame(
            {"ID": ids, "Topic": np.asarray(self.topics_)[ids], "Timestamps": timestamps}
        )

        if isinstance(timestamps[0], str):
            # ``format``:
            # ``None`` → pandas infere o formato; string → parsing estrito.
            # Quando um formato estrito falha (datas em outro layout),
            # cai para inferência com ``errors='coerce'`` em vez de
            # estourar — valores não-parseáveis viram NaT.
            ts_col = documents["Timestamps"]
            if datetime_format:
                parsed = pd.to_datetime(ts_col, format=datetime_format, errors="coerce")
                if parsed.isna().all():
                    parsed = pd.to_datetime(ts_col, errors="coerce")
            else:
                parsed = pd.to_datetime(ts_col, errors="coerce")
            documents["Timestamps"] = parsed

        if nr_bins:
            # Timestamp não-parseável virou NaT acima; ``pd.cut`` devolve NaN
            # de bin para ele e o ``.left`` do intervalo estouraria
            # ``AttributeError: 'float' object has no attribute 'left'``. O
            # documento sem data sai da série — o resto do DataFrame (tópico,
            # texto) acompanha a linha, então nada desalinha.
            documents = documents.loc[documents.Timestamps.notna(), :].copy()
            if documents.empty:
                raise ValueError("Nenhum timestamp válido para montar a série temporal.")
            documents["Bins"] = pd.cut(documents.Timestamps, bins=nr_bins)
            documents = documents.loc[documents.Bins.notna(), :].copy()
            documents["Fim"] = documents.apply(lambda row: row.Bins.right, 1)
            documents["Timestamps"] = documents.apply(lambda row: row.Bins.left, 1)
        elif periodo:
            documents = documents.loc[documents.Timestamps.notna(), :].copy()
            if documents.empty:
                raise ValueError("Nenhum timestamp válido para montar a série temporal.")
            datas = documents.Timestamps
            if datas.dt.tz is not None:
                datas = datas.dt.tz_localize(None)
            periodos = datas.dt.to_period(periodo)
            documents["Fim"] = periodos.dt.end_time.dt.normalize()
            documents["Timestamps"] = periodos.dt.start_time
        else:
            documents["Fim"] = None

        # Ordena documentos em ordem cronológica
        documents = documents.sort_values("Timestamps")

        topics_over_time = []
        for timestamp in documents.Timestamps.unique():
            selection = documents.loc[documents.Timestamps == timestamp, :]
            frequencia = selection.groupby("Topic").size()
            total = int(frequencia[frequencia.index != -1].sum())
            for topic, n in frequencia.items():
                ids_topico = selection.loc[selection.Topic == topic, "ID"].to_numpy()
                topics_over_time.append(
                    (
                        topic,
                        int(n),
                        timestamp,
                        selection.Fim.iloc[0],
                        n / total if total > 0 else 0,
                        total,
                        [int(i) for i in ids_topico],
                    )
                )
        return pd.DataFrame(
            topics_over_time,
            columns=[
                "Topic",
                "Frequency",
                "Timestamp",
                "TimestampEnd",
                "FreqRelativa",
                "FreqTotal",
                "IDs",
            ],
        )

    # Visualiza tópicos ao longo do tempo.
    #
    # Argumentos:
    #     topic_model: Uma instância BERTopic já fitada.
    #     topics_over_time: Os tópicos a visualizar com a representação
    #                     de tópico correspondente.
    #     top_n_topics: Para visualizar os tópicos mais frequentes em
    #                     vez de todos.
    #     topics: Seleciona quais tópicos visualizar.
    #     normalize_frequency: Se deve normalizar a frequência de cada
    #                     tópico individualmente.
    #     custom_labels: Se bool, se deve usar rótulos customizados de
    #                     tópico definidos via `topic_model.set_topic_labels`.
    #                     Se `str`, usa rótulos de outros aspectos, ex.: "Aspect1".
    #     title: Título do plot.
    #     width: A largura da figura.
    #     height: A altura da figura.
    #
    # Retorna:
    #     Um plotly.graph_objects.Figure incluindo todos os traces.
    #
    # Exemplos:
    #
    # Para visualizar os tópicos ao longo do tempo, basta rodar:
    #
    # ```python
    # topics_over_time = topic_model.topics_over_time(docs, timestamps)
    # topic_model.visualize_topics_over_time(topics_over_time)
    # ```
    #
    # Ou para salvar a figura resultante:
    #
    # ```python
    # fig = topic_model.visualize_topics_over_time(topics_over_time)
    # fig.write_html("path/to/file.html")
    # ```
    # <iframe src="../../getting_started/visualization/trump.html"
    # style="width:1000px; height: 680px; border: 0px;""></iframe>
        # Função adaptada de _get_annotations do BERTopic original para obter anotações replicando o cálculo da função de ligação em scipy.
    def _get_annotations(
        self,
        hierarchical_topics: pd.DataFrame,
        orientation: str,
        custom_labels: bool = False,
        Z: np.ndarray = None,
    ) -> list[list[str]]:
        df = hierarchical_topics.loc[hierarchical_topics.Parent_Name != "Top", :]

        P = hierarchy.dendrogram(Z, orientation=orientation, no_plot=True)

        # armazena o no. do tópico (folhas) correspondente aos x-ticks no dendrograma
        x_ticks = np.arange(5, len(P["leaves"]) * 10 + 5, 10)
        x_topic = dict(zip(P["leaves"], x_ticks, strict=True))

        topic_vals = dict()
        for key, val in x_topic.items():
            topic_vals[val] = [key]

        parent_topic = dict(zip(df.Parent_ID, df.Topics, strict=True))

        # itera por cada trace (scatter plot) no dendrograma
        text_annotations = []
        for trace in P["icoord"]:
            fst_topic = topic_vals[trace[0]]
            scnd_topic = topic_vals[trace[2]]

            if len(fst_topic) == 1:
                if isinstance(custom_labels, str):
                    fst_name = f"{fst_topic[0]}_" + "_".join(
                        next(zip(*self.topic_aspects_[custom_labels][fst_topic[0]], strict=True))[:3]
                    )
                elif self.custom_labels_ is not None and custom_labels:
                    fst_name = com_prefixo_de_exibicao(
                        self.custom_labels_[fst_topic[0] + self._outliers]
                    )
                else:
                    fst_name = "_".join([word for word, _ in self.get_topic(fst_topic[0])][:5])
            else:
                for key, value in parent_topic.items():
                    if set(value) == set(fst_topic):
                        fst_name = df.loc[df.Parent_ID == key, "Parent_Name"].values[0]

            if len(scnd_topic) == 1:
                if isinstance(custom_labels, str):
                    scnd_name = f"{scnd_topic[0]}_" + "_".join(
                        next(zip(*self.topic_aspects_[custom_labels][scnd_topic[0]], strict=True))[:3]
                    )
                elif self.custom_labels_ is not None and custom_labels:
                    scnd_name = com_prefixo_de_exibicao(
                        self.custom_labels_[scnd_topic[0] + self._outliers]
                    )
                else:
                    scnd_name = "_".join([word for word, _ in self.get_topic(scnd_topic[0])][:5])
            else:
                for key, value in parent_topic.items():
                    if set(value) == set(scnd_topic):
                        scnd_name = df.loc[df.Parent_ID == key, "Parent_Name"].values[0]

            text_annotations.append([fst_name, "", "", scnd_name])

            center = (trace[0] + trace[2]) / 2
            topic_vals[center] = fst_topic + scnd_topic

        return text_annotations

    # Valida a matriz de distâncias e converte para a matriz de
    # distâncias condensada se necessário.
    #
    # Uma matriz de distâncias válida é uma matriz quadrada com formato
    # (n_samples, n_samples) com zeros na diagonal e valores não-negativos,
    # ou uma matriz de distâncias condensada com formato
    # (n_samples * (n_samples - 1) / 2,) contendo o triangular superior da
    # matriz de distâncias.
    #
    # Argumentos:
    #     X: Matriz de distâncias a validar.
    #     n_samples: Número de amostras no dataset.
    #
    # Retorna:
    #     X: Matriz de distâncias validada.
    #
    # Levanta:
    #     ValueError: Se a matriz de distâncias não for válida.
    def _custom_validate_distance_matrix(self, X, n_samples):
        # Modificação para forçar a matriz a ser simétrica e evitar problemas com pequenas diferenças numéricas
        # Garante que é a matriz de distâncias condensada 1-D com zeros na diagonal
        s = X.shape
        if len(s) == 1:
            # verifica se tem o tamanho correto
            n = s[0]
            if n != (n_samples * (n_samples - 1) / 2):
                raise ValueError("The condensed distance matrix must have shape (n*(n-1)/2,).")
        elif len(s) == 2:
            # verifica se tem o tamanho correto
            if (s[0] != n_samples) or (s[1] != n_samples):
                raise ValueError(
                    "The distance matrix must be of shape (n, n) where n is the number of samples."
                )

            # Força a matriz a ser simétrica, pois pequenas diferenças numéricas podem ocorrer em alguns casos
            X = (X + X.T) / 2
            np.fill_diagonal(X, 0)
            X = squareform(X)
        else:
            raise ValueError(
                "The distance matrix must be either a 1-D condensed "
                "distance matrix of shape (n*(n-1)/2,) or a "
                "2-D square distance matrix of shape (n, n)."
                "where n is the number of documents."
                f"Got a distance matrix of shape {s!s}"
            )

        # Garante que as entradas são não-negativas
        if np.any(X < 0):
            raise ValueError("Distance matrix cannot contain negative values.")

        return X
