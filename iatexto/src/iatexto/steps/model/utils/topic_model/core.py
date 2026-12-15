from __future__ import annotations
import copy
from typing import TYPE_CHECKING, Any
from iatexto._logging import get_logger
from iatexto.config import CORES_CLASSES, IATextoConfig
from iatexto.documentos import COLUNA_PROCESSADO, COLUNA_TEXTO, verificar_alinhamento
from iatexto.exceptions import CentroidComputationError
from iatexto.i18n import coded
from iatexto.steps.model.bertopic import att_bertopic_embeddings, fit_bertopic
from iatexto.steps.model.similarities import (
    compute_similaridades_palavras_x_topicos,
    compute_similaridades_textos_x_topicos,
    compute_similaridades_topicos_x_topicos,
)
from iatexto.steps.model.topics_info import (
    build_topics_info,
    compute_centroides_topicos,
)
from iatexto.steps.model.utils.chi2 import Chi2_IATexto
from iatexto.steps.model.utils.cluster import ClusterIATexto
from iatexto.steps.model.utils.topic_model.mixins.management import ManagementMixin
from iatexto.steps.model.utils.topic_model.mixins.networks_dispatch import RedesDispatchMixin
from iatexto.steps.model.utils.topic_model.mixins.plots import PlotsMixin
from iatexto.steps.model.utils.topic_model.mixins.text_helpers import TextHelpersMixin
from iatexto.steps.model.utils.topic_model.mixins.topics import TopicsMixin

if TYPE_CHECKING:
    # ``Prims`` dataclasses vivem no orchestrator do step (mesmo módulo
    # que define ``ModelInput``). Como esse arquivo é importado durante
    # a montagem da função ``model_corpus``, importação direta criaria
    # ciclo — usamos TYPE_CHECKING porque ``from __future__ import
    # annotations`` já transformou todas as anotações em strings.
    from iatexto.steps.model.step_orchestration import (
        BowPrims,
        CorpusPrims,
        EmbeddingsPrims,
    )

# Orquestrador ``ModelagemTopicos``: este arquivo tem o ``__init__`` e o
# ``set_processamento_inicial``; cada outra responsabilidade (tópicos, gestão
# do modelo, plots, despacho das redes e helpers de texto) vive num mixin em
# ``mixins/``.
#
# Recebe primitivos direto de
# :func:`iatexto.steps.model.step_orchestration.model_corpus`, que
# popula ``self.iatexto.{df_documentos, vocabulario, corpus, bow,
# embeddings}`` e os dicts ``kwargs_{hdbscan, modelo, afc, rede_*}``, lidos
# pelos utils em ``self.iatexto.<attr>``.


log = get_logger(__name__)


# Orquestrador da modelagem de tópicos.
#
# Inspirado em três famílias de abordagens:
#     - **Top2Vec** — clusterização de embeddings de documentos +
#       similaridade palavra-vs-cluster para selecionar palavras
#       dos tópicos.
#     - **BERTopic** — usado como engine subjacente via o
#       ``CustomBERTopic`` customizado, pra que possamos passar
#       nossos próprios embeddings, redução UMAP e labels HDBSCAN
#       (pulando os defaults do BERTopic).
#     - **Alceste / IRaMuTeQ** — χ² para palavras distintivas por
#       tópico e AFC (análise de correspondência) para o mapa
#       tópico × metadados.
#
# Ciclo de vida:
#     1. ``__init__``                      — recebe os primitivos.
#     2. ``set_clusterizador()``           — fitta HDBSCAN.
#     3. ``set_processamento_inicial()``   — fitta BERTopic, extrai
#                                            tópicos + chi² +
#                                            similaridades + plots.
#
# Cada capacidade vive num mixin dedicado (ver o início do módulo).
# A classe em si só possui ``__init__`` e o entry point do ciclo
# de vida ``set_processamento_inicial``; o resto é herdado.
# Atributos que ``ModelStage.persist`` retira da instância antes do dump
# porque são cópia de artefatos de outras stages, mapeados para a função
# que os reconstrói a partir de ``ler(stage, chave, coluna=None)``.
#
# A instância tem o corpus e o BoW inteiros por dentro: as três
# matrizes esparsas de ``vectorize``, o corpus segmentado, o processado, o
# vocabulário. Nada disso é produzido pelo pacote ``model``: é entrada, já em disco
# no manifesto da stage que a produziu.
def _reconstruir_corpus(ler):
    from iatexto.steps.model.step_orchestration import CorpusPrims

    return CorpusPrims(
        bruto=ler("vectorize", "df_documentos", COLUNA_TEXTO),
        processado=ler("vectorize", "df_documentos", COLUNA_PROCESSADO),
        foi_segmentado=bool(ler("segment", "foi_segmentado")),
        dict_formas_associadas=ler("preprocess", "dict_formas_associadas") or {},
        tokens_mapper=ler("preprocess", "tokens_mapper") or {},
        kwargs_processar_texto=ler("preprocess", "kwargs_processar_texto") or {},
        relatorio=ler("preprocess", "corpus_relatorio") or "",
        pre_processador_texto=None,
    )


def _reconstruir_bow(ler):
    from iatexto.steps.model.step_orchestration import BowPrims

    return BowPrims(
        vocabulario=ler("vectorize", "vocabulary"),
        count_vectorizer=ler("vectorize", "count_vectorizer"),
        tfidf_vectorizer=ler("vectorize", "tfidf_vectorizer"),
        count_vectors=ler("vectorize", "count_vectors"),
        ohe_vectors=ler("vectorize", "ohe_vectors"),
        tfidf_vectors=ler("vectorize", "tfidf_vectors"),
        stats_vocabulario_df=ler("vectorize", "stats_vocabulario_df"),
        count_tokens_processado=ler("vectorize", "count_tokens_processado"),
        count_tokens_textos_df_original=ler("vectorize", "count_tokens_textos_df_original"),
        dict_tokens_counts=ler("vectorize", "dict_tokens_counts") or {},
        tamanho_vocabulario_original=ler("vectorize", "tamanho_vocabulario_original") or 0,
        tfidf_medio_tokens=ler("vectorize", "tfidf_medio_tokens"),
        relatorio=ler("vectorize", "bow_relatorio") or "",
    )


# ``corpus.bruto``/``corpus.processado`` são os DOCUMENTOS, lidos do
# artefato do vectorize — nunca do segment/preprocess, que guardam os
# segmentos antes da retenção e teriam outro número de linhas.
#
# ``df_documentos`` NÃO entra aqui: o step5c escreve
# ``df_documentos["Tópico"] = topicos_lista``, então o DataFrame do
# modelo tem uma coluna que o artefato do vectorize não tem. Remontá-lo
# do disco devolveria a versão sem a atribuição de tópico, que é o que a
# Etapa 08 e as exportações leem. Só as colunas de texto dele, idênticas
# às do vectorize, ficam fora do arquivo (``_sem_textos_gravados``).
ELIDIVEIS_MODELO = {
    "corpus": _reconstruir_corpus,
    "bow": _reconstruir_bow,
    "textos_df": lambda ler: ler("load", "raw_df", "Texto"),
}

# Colunas de ``df_documentos`` que o modelo só copia do vectorize.
COLUNAS_DE_TEXTO = (COLUNA_TEXTO, COLUNA_PROCESSADO)


# Cópia de ``df_documentos`` sem as colunas de texto, para o dump. Devolve
# a tabela intacta quando o parquet do vectorize não está lá com as mesmas
# linhas e colunas: sem de onde reler, o texto tem de ir junto.
def _sem_textos_gravados(df: Any, raiz: str | None) -> Any:
    if raiz is None or df is None:
        return df
    from pathlib import Path
    import pyarrow.parquet as pq
    from iatexto._artifacts import read_manifest

    pasta = Path(raiz) / "vectorize"
    manifesto = read_manifest(pasta)
    entrada = manifesto.keys.get("df_documentos") if manifesto is not None else None
    if entrada is None or entrada.get("serializer") != "parquet":
        return df
    try:
        arquivo = pq.read_metadata(pasta / entrada["file"])
    except (OSError, ValueError):
        return df
    gravadas = set(arquivo.schema.to_arrow_schema().names)
    if arquivo.num_rows != len(df) or not gravadas.issuperset(COLUNAS_DE_TEXTO):
        return df
    return df.drop(columns=list(COLUNAS_DE_TEXTO), errors="ignore")


# Memoizações de runtime que a API e os mixins penduram na instância.
# Nenhuma é estado do modelo: todas são refeitas na primeira leitura, e
# ``__getstate__`` as deixa fora do pickle. ``_corpus_reader`` segura um
# arquivo aberto e um mmap, que não piclam — o dump falhava no meio e
# deixava o ``.joblib`` truncado. As demais só inchariam o artefato (a
# lista do corpus bruto inteiro, por exemplo).
#
# Cache novo pendurado no modelo entra aqui.
CACHES_DE_SESSAO = (
    "_corpus_reader",
    "_bytes_do_corpus",
    "_bow_column_index",
    "_vocabulario_tokens",
    "_nucleo_vocabulario",
    "_inventario_rotulos_metadado",
    "_facetas_corpus",
    "_mapa_corpus_textos",
    "_segmentos_descartados_cache",
    "_topic_text_context_cache",
    "_network_cache",
    "_matrizes_rede_cache",
    "_impressao_das_redes_cache",
    "_text_query_cache",
    "_lista_metadados_docs_cache",
    "_docs_por_categoria_cache",
    "_N_F_retidos_cache",
    "_N_F_counts_retidos_cache",
    "_formas_retidas_cache",
    "_idf_entre_topicos_cache",
    "_indice_por_palavra_cache",
    "_matriz_formas_cache",
    # Cópia em float64 da matriz de contagens inteira: entrava no joblib de
    # todo modelo gravado depois de os escores terem sido calculados.
    "_componentes_tfidf_cache",
    "_vocabulario_do_corpus",
    "_impressao_dos_dados_cache",
    "_afc_cache",
    "_dendrograma_cache",
    "_serie_temporal_cache",
)


class ModelagemTopicos(
    TopicsMixin,
    ManagementMixin,
    PlotsMixin,
    RedesDispatchMixin,
    TextHelpersMixin,
):
    def __init__(
        self,
        *,
        config: IATextoConfig,
        # Bundles primitivos, e não instâncias das classes das outras etapas.
        corpus: CorpusPrims,
        bow: BowPrims,
        embeddings: EmbeddingsPrims,
        df_documentos,
        textos_df,
        nome_modelo: str | None = None,
        cores_classes: list[str] | None = None,
        output_folder: str | None = None,
        metadados_df=None,
        metadados_descritivas=None,
        topico_manual_series=None,
        dados_relatorio: str | None = None,
        dados_nome_arquivo: str | None = None,
        # Dicts-override opcionais, recebidos por referência: mutações do
        # caller (``kwargs_modelo["topicos_manuais"] = X``) continuam
        # visíveis.
        kwargs_modelo: dict | None = None,
        kwargs_hdbscan: dict | None = None,
        kwargs_umap: dict | None = None,
        kwargs_svd: dict | None = None,
        kwargs_afc: dict | None = None,
        kwargs_count_vectorizer: dict | None = None,
        kwargs_tfidf_vectorizer: dict | None = None,
        kwargs_doc2vec: dict | None = None,
    ) -> None:
        # Bundles primitivos vindos do orchestrator.
        # ``self.corpus`` / ``self.bow`` / ``self.embeddings_instance``
        # apontam para os dataclasses primitivos — leituras dos mixins
        # tipo ``self.iatexto.bow.vocabulario`` (via self-shim →
        # ``self.bow.vocabulario``) continuam funcionando porque o
        # campo existe no dataclass.
        self.config = config
        self.corpus = corpus
        self.bow = bow
        self.embeddings_instance = embeddings
        self.df_documentos = df_documentos
        self.textos_df = textos_df
        self.nome_modelo = nome_modelo
        # Raiz dos artifacts, preenchida por ``ModelStage.load`` quando a
        # instância vem do disco. Numa instância recém-fitada fica None:
        # nada foi elidido, e ``__getattr__`` não tem o que reidratar.
        self._artifacts_root: str | None = None
        # ``cores_classes`` cai no default global quando o caller não passa.
        self.cores_classes = (
            list(cores_classes) if cores_classes is not None else list(CORES_CLASSES)
        )
        self.output_folder = output_folder
        self.metadados_df = metadados_df
        # Colunas de ``metadados_df`` que descrevem o documento sem
        # serem hipótese: χ² e AFC as descartam, a linha de metadados do
        # documento e o export as mantêm.
        self.metadados_descritivas = list(metadados_descritivas or [])
        self.topico_manual_series = topico_manual_series

        # Stub ``self.dados`` — o relatório final lê
        # ``self.iatexto.dados.relatorio`` e ``.nome_arquivo``. Em vez
        # de carregar o loader Dados (acoplamento com ``load``), recebemos
        # esses dois primitivos e expomos via um SimpleNamespace.
        from types import SimpleNamespace

        self.dados = SimpleNamespace(
            relatorio=dados_relatorio or "",
            nome_arquivo=dados_nome_arquivo or "",
        )

        # ``vocabulario_inicial`` — snapshot do vocab do BoW pra
        # contraste com vocab do bertopic. Lido por alguns mixins.
        self.vocabulario_inicial = bow.vocabulario

        # Espelhos dict do config tipado — usa overrides recebidos do
        # caller (referência compartilhada) ou faz dump fresco do config.
        self.kwargs_modelo = (
            kwargs_modelo if kwargs_modelo is not None else config.modelo.model_dump()
        )
        self.kwargs_hdbscan = (
            kwargs_hdbscan if kwargs_hdbscan is not None else config.hdbscan.model_dump()
        )
        self.kwargs_umap = kwargs_umap if kwargs_umap is not None else config.umap.model_dump()
        self.kwargs_svd = kwargs_svd if kwargs_svd is not None else config.svd.model_dump()
        self.kwargs_afc = kwargs_afc if kwargs_afc is not None else config.afc.model_dump()
        self.kwargs_rede_topicos = config.rede_topicos.model_dump()
        self.kwargs_rede_palavras_semantica = config.rede_palavras_semantica.model_dump()
        self.kwargs_rede_palavras_coocorrencia = config.rede_palavras_coocorrencia.model_dump()
        self.kwargs_rede_palavras_npmi = config.rede_palavras_npmi.model_dump()
        # ``kwargs_processar_texto`` é lido por alguns mixins (relatório
        # final, helpers de texto) — vem do CorpusPrims ou default.
        self.kwargs_processar_texto = corpus.kwargs_processar_texto
        # ``kwargs_count_vectorizer`` / ``kwargs_tfidf_vectorizer`` /
        # ``kwargs_doc2vec`` — overrides opcionais; sem eles, dump do
        # config. Passam por referência para preservar mutações
        # do caller (ex: smooth_idf auto-heal).
        self.kwargs_count_vectorizer = (
            kwargs_count_vectorizer
            if kwargs_count_vectorizer is not None
            else config.count_vectorizer.model_dump()
        )
        self.kwargs_tfidf_vectorizer = (
            kwargs_tfidf_vectorizer
            if kwargs_tfidf_vectorizer is not None
            else config.tfidf_vectorizer.model_dump()
        )
        self.kwargs_doc2vec = (
            kwargs_doc2vec if kwargs_doc2vec is not None else config.doc2vec.model_dump()
        )

        # Self-shim — leituras ``self.iatexto.X`` resolvem para
        # ``self.X`` (estado próprio) ou ``self.corpus.X`` /
        # ``self.bow.X`` / ``self.embeddings_instance.X`` (cross-class).
        # ``self.embeddings`` é sobrescrito logo abaixo pelo vetor doc
        # reduzido por UMAP — o atributo ``embeddings_instance`` mantém
        # o handle do objeto cross-stage.
        self.iatexto = self
        # ``self.modelo = self`` — utils (AFC, Chi2, Coherence,
        # Topics) escrevem em ``self.iatexto.modelo.X`` quando chamados
        # do contexto do modelo. Esse alias deixa essas escritas
        # caírem em ``self`` sem reescrever os utils.
        self.modelo = self

        self.embeddings = self.embeddings_instance.doc_vectors_reduzido
        self.top_n_words = self.iatexto.kwargs_modelo["top_n_words"]
        self.topicos_manuais = self.iatexto.kwargs_modelo["topicos_manuais"]
        self.fonte_rotulos = self.iatexto.kwargs_modelo["fonte_rotulos"]

        # Atualizar parâmetros do clusterizador com valores passados no modelo
        self.iatexto.kwargs_hdbscan["min_cluster_size"] = self.iatexto.kwargs_modelo[
            "min_cluster_size"
        ]
        self.iatexto.kwargs_hdbscan["min_samples"] = self.iatexto.kwargs_modelo["min_samples"]
        self.iatexto.kwargs_hdbscan["cluster_selection_method"] = self.iatexto.kwargs_modelo[
            "cluster_selection_method"
        ]
        self.iatexto.kwargs_hdbscan["leaf_size"] = self.iatexto.kwargs_modelo["leaf_size"]
        # ``allow_single_cluster`` segue o que o ``HDBSCANConfig`` carrega;
        # o default seguro (``False``) está no nível do config.
        self.clusterizacao = ClusterIATexto(self.iatexto)
        self.clusterizador = self.clusterizacao.hdbscan

        self.count_vectorizer_bertopic = copy.deepcopy(self.iatexto.bow.count_vectorizer)
        self.count_vectorizer_bertopic.set_params(min_df=1, vocabulary=self.iatexto.bow.vocabulario)
        self.bertopic = None
        self.topicos_y = None
        self.topicos_lista = None
        self.vocabulario = None

        self.probabilidades = None
        self.rotulos = None
        self.rotulos_longos = None
        self.rotulo_mapper = None

        self.topicos_iatexto = None
        self.topicos_bertopic = None
        self.topicos_chi2 = None
        self.topicos_similaridades = None

        self.lda_comparativo = None  # Modelo LDA para comparação

        self.topicos_info = None
        self.topico_cor_mapper = None

        self.topicos_a_fundir = None
        self.fusao_realizada = False
        self.reduziu_outliers = False

        self.docs_classificados_count = None
        self.docs_total_count = None
        self.docs_classificados_porcentagem = None
        self.topico_porcentagem_mapper = None

        # Médias da geometria V3 (``utils/geometria.py``): a dos documentos
        # retidos e a dos vetores do vocabulário, um vetor cada.
        self.media_documentos = None
        self.media_palavras = None

        self.centroides_topicos = None
        self.similaridades_palavras_x_palavras = None
        self.similaridades_topicos_x_topicos = None
        self.similaridades_palavras_x_topicos = None
        self.similaridades_textos_x_topicos = None

        # self.pesos_topicos_iatexto = None

        self.args_rede_topicos_originais = None


    # Reidrata na primeira leitura um atributo que o persist elidiu,
    # remontando-o a partir dos artefatos das stages upstream.
    #
    # Só é alcançado quando o atributo não está no ``__dict__`` — numa
    # instância viva ele está, e este caminho nunca roda. Guardar o
    # resultado no ``__dict__`` faz a remontagem acontecer uma vez por
    # instância, não por leitura.
    def __getattr__(self, nome: str) -> Any:
        if nome.startswith("__") or nome not in ELIDIVEIS_MODELO:
            raise AttributeError(nome)
        raiz = self.__dict__.get("_artifacts_root")
        if raiz is None:
            raise AttributeError(nome)
        from pathlib import Path as _Path
        from iatexto._artifacts import read_elided

        def ler(stage, chave, coluna=None):
            return read_elided(_Path(raiz), stage, chave, coluna)

        valor = ELIDIVEIS_MODELO[nome](ler)
        self._verificar_remontado(nome, valor)
        self.__dict__[nome] = valor
        return valor

    # Estado a picklar: o ``__dict__`` sem os ``CACHES_DE_SESSAO``. Filtra
    # uma cópia em vez de remover da instância viva, porque o persist roda
    # em segundo plano enquanto requisições leem esses caches. A cópia vem
    # antes do filtro: ``dict.copy`` é atômica sob o GIL, e iterar o
    # ``__dict__`` direto estourava "dictionary changed size during
    # iteration" se uma consulta pendurasse um cache novo no meio do dump.
    def __getstate__(self) -> dict[str, Any]:
        estado = self.__dict__.copy()
        if "df_documentos" in estado:
            estado["df_documentos"] = _sem_textos_gravados(
                estado["df_documentos"], estado.get("_artifacts_root")
            )
        return {k: v for k, v in estado.items() if k not in CACHES_DE_SESSAO}

    # Devolve a ``df_documentos`` as colunas de texto que o dump deixou no
    # vectorize, na posição que elas têm lá. Não faz nada quando a tabela
    # já as tem: instância viva ou modelo gravado com os textos.
    def repor_textos(self) -> None:
        df = self.__dict__.get("df_documentos")
        raiz = self.__dict__.get("_artifacts_root")
        if df is None or raiz is None or set(COLUNAS_DE_TEXTO) <= set(df.columns):
            return
        from pathlib import Path
        from iatexto._artifacts import read_elided

        origem = read_elided(Path(raiz), "vectorize", "df_documentos")
        if origem is None:
            return
        verificar_alinhamento("model (restore textos)", df_documentos=df, vectorize=origem)
        for posicao, coluna in enumerate(origem.columns):
            if coluna in COLUNAS_DE_TEXTO and coluna not in df.columns:
                df.insert(min(posicao, df.shape[1]), coluna, origem[coluna].array)

    # Confere que o que ``__getattr__`` remontou do disco tem uma linha
    # por documento do modelo. É o ponto em que um leitor apontado para o
    # artefato errado (segmentos em vez de documentos) apareceria.
    def _verificar_remontado(self, nome: str, valor: Any) -> None:
        if nome == "corpus":
            por_documento = {"bruto": valor.bruto, "processado": valor.processado}
        elif nome == "bow":
            por_documento = {
                "count_vectors": valor.count_vectors,
                "ohe_vectors": valor.ohe_vectors,
                "tfidf_vectors": valor.tfidf_vectors,
            }
        else:
            return
        verificar_alinhamento(
            f"model (restore {nome})",
            df_documentos=self.__dict__.get("df_documentos"),
            **por_documento,
        )

    # Vetores originais da Etapa 05 (``doc_vectors`` ou ``word_vectors``,
    # já em L2), base da geometria V3. Na sessão que acabou de rodar o
    # pipeline eles estão na instância de embeddings; num projeto reaberto
    # o persist os tirou dali, e são abertos do ``.npy`` mapeado em
    # memória, sem ficar residentes. None se não houver de onde ler.
    def vetores_originais(self, qual: str) -> Any:
        valor = getattr(self.embeddings_instance, qual, None)
        if valor is not None:
            return valor
        raiz = self.__dict__.get("_artifacts_root")
        if raiz is None:
            return None
        from pathlib import Path as _Path
        from iatexto._artifacts import open_npy_mmap

        return open_npy_mmap(_Path(raiz), "embed", qual)

    # Contrapeso do ``__getattr__``: descarta os atributos remontados,
    # devolvendo a leitura ao disco. Só age quando há de onde reler.
    def soltar_elididos(self) -> set[str]:
        if self.__dict__.get("_artifacts_root") is None:
            return set()
        soltos = set()
        for nome in ELIDIVEIS_MODELO:
            if self.__dict__.pop(nome, None) is not None:
                soltos.add(nome)
        return soltos

    # Roda o pipeline completo de modelagem de tópicos depois do HDBSCAN fittado.
    #
    # Chama os substeps em ordem.
    def set_processamento_inicial(self):
        fit_bertopic(self)
        build_topics_info(self)
        # Caso degenerado: o HDBSCAN classificou TODOS os documentos como
        # outliers (rótulo -1), restando zero tópicos reais. Os passos
        # seguintes (centroides, similaridades) falhariam com erros
        # crípticos. Levanta cedo, com mensagem acionável que aponta o
        # parâmetro a ajustar — é a causa nº 1 do "rodei e não atualizou
        # o número de tópicos" (o run errava de forma pouco clara).
        n_topicos_reais = int((self.topicos_info["Topic"] != -1).sum())
        if n_topicos_reais == 0:
            raise coded(CentroidComputationError, "noTopicsFormed")
        try:
            att_bertopic_embeddings(self)
            compute_centroides_topicos(self)
        except (ValueError, IndexError, AttributeError) as exc:
            log.warning(
                "Centroid computation failed (%d topic embedding(s) found).",
                len(getattr(self.bertopic, "topic_embeddings_", []) or []),
                exc_info=exc,
            )
            raise coded(CentroidComputationError, "centroidsFailed") from exc
        compute_similaridades_topicos_x_topicos(self)
        compute_similaridades_textos_x_topicos(self)
        compute_similaridades_palavras_x_topicos(self)
        self.chi2 = Chi2_IATexto(self.iatexto)
        self.set_topicos_iatexto()
        self._rotulos_pelo_chi2_se_escolhido()
        self.lda_comparativo = None
