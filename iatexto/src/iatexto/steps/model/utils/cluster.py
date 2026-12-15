from pathlib import Path
from hdbscan import HDBSCAN
from joblib import parallel_config

# Wrapper de clustering HDBSCAN usado por ``ModelagemTopicos``.
#
# Por que um wrapper em vez de usar HDBSCAN direto: centraliza a
# dependência de ``doc_vectors_reduzido`` para que o HDBSCAN nunca veja
# embeddings crus (sempre os reduzidos por UMAP).
#
# A árvore de ligação do HDBSCAN (a parte cara, ~1 min em 75 mil
# documentos) fica em cache em disco, em ``PASTA_CACHE_HDBSCAN`` dentro
# do ``output_folder``. Ela depende dos vetores, de ``min_samples`` e dos
# parâmetros da busca, mas não de ``min_cluster_size`` nem do método de
# seleção: trocar só esses dois reaproveita a árvore e roda em ~1 s. A
# chave do cache inclui o hash dos vetores, então embeddings novos nunca
# leem a árvore antiga.


PASTA_CACHE_HDBSCAN = "hdbscan_arvore"


# Pasta do cache da árvore, ou None sem ``output_folder`` (testes e uso
# em memória rodam sem cache). Vai como string para o HDBSCAN: um objeto
# ``Memory`` seria serializado junto do modelo.
def pasta_cache_hdbscan(output_folder) -> str | None:
    if not output_folder:
        return None
    return str(Path(output_folder) / PASTA_CACHE_HDBSCAN)


# Wrapper fino sobre HDBSCAN que fita nos doc vectors reduzidos.
class ClusterIATexto:
    def __init__(self, iatexto):
        self.iatexto = iatexto
        self.output_folder = self.iatexto.output_folder
        self.kwargs_hdbscan = self.iatexto.kwargs_hdbscan
        self.hdbscan = None

    # Lê ``embeddings_instance`` do modelo a cada acesso, em vez de guardar
    # a referência no ``__init__``.
    #
    # ``ModelStage.persist`` esvazia ``doc_vectors``/``word_vectors`` antes
    # de serializar — eles já são artefatos próprios do EmbedStage e não
    # precisam ir junto. Mas esvaziar é *rebind*: ``dc_replace`` cria um
    # ``EmbeddingsPrims`` novo e o atribui a ``modelo.embeddings_instance``.
    # Um alias capturado no ``__init__`` continuava apontando para o objeto
    # antigo, que era serializado inteiro junto do modelo — a limpeza não
    # surtia efeito nenhum. Num corpus de 44.962 documentos isso custava
    # 53 MB em disco e em RAM, medidos, por cópia que ninguém lê.
    #
    # Como propriedade, existe um único objeto e o alias não tem como
    # envelhecer.
    @property
    def embeddings(self):
        return self.iatexto.embeddings_instance

    # Fita HDBSCAN em ``doc_vectors_reduzido`` e retorna o modelo.
    #
    # Chamado por ``clusterize`` (step5a) para fazer o passo de
    # clustering *inicial* antes do BERTopic. O BERTopic então recebe
    # os rótulos fitados (via ``hdbscan_model=BaseCluster()``) e os usa
    # para calcular representações c-TF-IDF por cluster.
    #
    # O cálculo paralelo das distâncias de núcleo roda em threads: o
    # backend de processos do joblib abria um interpretador por núcleo
    # (~170 MB cada) e está desligado no executável empacotado. A busca na
    # KD-tree do scikit-learn solta o GIL, então as threads rendem o mesmo.
    def pre_clusterizar_hdbscan(self):
        memoria = pasta_cache_hdbscan(self.output_folder)
        kwargs = dict(self.kwargs_hdbscan)
        if memoria is not None:
            kwargs["memory"] = memoria
        self.hdbscan = HDBSCAN(**kwargs)
        with parallel_config(backend="threading"):
            self.hdbscan.fit(self.embeddings.doc_vectors_reduzido)
        print(
            "Shape dos vetores utilizados no Clusterizador=",
            getattr(self.embeddings.doc_vectors_reduzido, "shape", None),
        )
        return self.hdbscan
