from __future__ import annotations
from scipy.cluster import hierarchy

# Dados do dendrograma pré-fusão. As figuras Plotly que este mix-in
# montava no backend (histograma, UMAP 2D) saíram: os gráficos são
# montados no frontend a partir dos dados.


# Mix-in com os dados do dendrograma pré-fusão.
class PlotsMixin:
    # Dados do dendrograma PRÉ-fusão: calcula o linkage do estado atual,
    # resolve o ponto de corte (de ``n_topicos`` quando dado) e devolve o
    # payload de ``dados_dendrograma`` com o corte aplicado, tirando o
    # snapshot dos rótulos pré-fusão no caminho.
    # Quem chama (``apply_refine_fusion``) persiste o dict ANTES de
    # ``fundir_topicos`` mutar o modelo. Sem corte (0), nada é colorido.
    def dados_dendrograma_pre_fusao(self, distancia_corte=0, top_n=None, n_topicos=None):
        Z = hierarchy.linkage(
            self.distancias_topicos_x_topicos, method="average", optimal_ordering=True
        )
        len_topicos = len(self.topicos_info[self.topicos_info["Tópico"] != -1])
        if n_topicos is not None and n_topicos < len_topicos:
            distancia_corte = Z[-n_topicos, 2] + 0.00000001

        hierarchical_topics = self.bertopic.custom_hierarchical_topics(
            self.iatexto.corpus.processado, Z
        )
        dados = self.bertopic.dados_dendrograma(
            top_n_topics=top_n,
            color_threshold=distancia_corte,
            Z=Z,
            hierarchical_topics=hierarchical_topics,
        )
        self.snapshot_rotulos_pre_fusao()
        return dados
