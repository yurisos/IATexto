from itertools import cycle
import numpy as np
import pandas as pd
import prince
from scipy import sparse
from iatexto._logging import get_logger
from iatexto.steps.model.utils.chi2 import (
    categoria_selecionada,
    dummies_de_variaveis,
)
from iatexto.steps.model.utils.cores import clarear_cor

# Análise de Correspondências


log = get_logger(__name__)

# Constantes do fit da CA. Ficam fixas de propósito: o painel da Etapa 08
# expõe UM campo que refaz o cálculo (``min_presenca_palavra``); todo o
# resto filtra ou estiliza o que já foi calculado.
#
# ``N_COMPONENTES`` é 3 mesmo no gráfico 2D, e não 2. O SVD devolve os
# componentes já ordenados por inércia, então pedir 3 não muda quais são
# os dois primeiros — mas o ``randomized_svd`` do sklearn projeta num
# subespaço de ``n_components + 10``, e pedir 2 num modo e 3 no outro
# faria o plano D1xD2 mudar de leve ao alternar 2D/3D em modelos com mais
# de ~12 tópicos. Fixo em 3, os dois modos partilham um único fit e um
# único cache, e alternar a dimensão não recalcula nada. O prince trunca
# sozinho em ``min(X.shape) - 1``, então modelos com poucos tópicos
# devolvem menos componentes e o 3D fica indisponível.
#
# ``CA_ENGINE`` segue "sklearn" (randomizado) e não "scipy": o prince
# chama ``scipy.linalg.svd`` sem ``full_matrices=False``, o que
# materializa um V de pxp — centenas de MB numa tabela lexical de
# milhares de colunas. E o randomizado aqui é exato na prática: o posto
# da matriz de resíduos padronizados é no máximo ``n_tópicos - 1``,
# abaixo do subespaço de 13 que o oversampling padrão já cobre. Com
# ``CA_RANDOM_STATE`` fixo o resultado é determinístico.
#
# ``CA_N_ITER`` são as iterações de potência, generosas perto do padrão do
# sklearn (4 a 7 no modo "auto"), para os modelos grandes onde o posto
# passa do subespaço amostrado.
N_COMPONENTES = 3
CA_ENGINE = "sklearn"
CA_N_ITER = 20
CA_RANDOM_STATE = 42

# Em quantos segmentos classificados uma palavra precisa aparecer para
# entrar na análise como coluna ativa. Ver ``_tabela_vocabulario``.
MIN_PRESENCA_PALAVRA_PADRAO = 3


# Compressão de extremos de um plano, a mesma do UMAP da Etapa 08
# (``compressorDoEixo`` em charts/umap.js): por eixo, sinal·log1p da
# distância à mediana dividida pelo desvio absoluto mediano, calibrados em
# ``referencia`` (por padrão, os próprios pontos). Só a vista muda: a ordem
# dos pontos em cada eixo fica. Serve à AFC e ao mapa semântico da Etapa 05.
def comprimir_extremos(matriz, referencia=None):
    valores = np.asarray(matriz, dtype=float)
    base = valores if referencia is None else np.asarray(referencia, dtype=float)
    if valores.size == 0 or base.size == 0:
        return valores
    centro = np.median(base, axis=0)
    escala = np.median(np.abs(base - centro), axis=0)
    escala[escala == 0] = 1.0
    desvio = valores - centro
    return np.sign(desvio) * np.log1p(np.abs(desvio) / escala)

# Quantas ocorrências uma modalidade precisa ter, dos dois lados, para
# virar ponto suplementar. Continua fixo — os metadados não moldam os
# eixos, então afrouxá-lo não mudaria o mapa, só encheria a legenda.
#
# Não há teto de modalidades: quais variáveis são testáveis é decisão de
# ``colunas_testaveis``, no chi2, a mesma que o χ² usa.
MIN_OCORRENCIAS_MODALIDADE = 5


# Tabela tópico × coluna a partir de uma matriz esparsa documento × coluna:
# ``topicos`` traz o tópico de cada linha, e a tabela sai com um tópico por
# linha, em ordem. Só o resultado é denso, e ele tem poucas linhas.
def _somar_por_topico(matriz, topicos, colunas):
    unicos, posicoes = np.unique(topicos, return_inverse=True)
    n_linhas = matriz.shape[0]
    linha_topico = sparse.csr_matrix(
        (np.ones(n_linhas, dtype=np.int64), (np.arange(n_linhas), posicoes)),
        shape=(n_linhas, unicos.size),
    )
    return pd.DataFrame(
        (linha_topico.T @ matriz.astype(np.int64)).toarray(),
        index=pd.Index(unicos, name="cluster"),
        columns=colunas,
    )


class AFC_IATexto:
    # ``fit`` reconstrói a instância a partir de um ``get_args_afc`` já
    # calculado (o cache em disco da API), pulando os dois trechos caros:
    # a densificação da matriz OHE e o fit do ``prince.CA``. Sem ele o
    # comportamento é o de sempre — fita na construção.
    #
    # ``min_presenca_palavra`` é o único argumento que muda o fit, então é
    # também o único que precisa entrar na chave do cache de quem chama.
    def __init__(self, iatexto, fit=None, min_presenca_palavra=None):
        self.iatexto = iatexto
        self.output_folder = self.iatexto.output_folder
        self.cores_classes = self.iatexto.cores_classes
        self.topic_sizes = self.iatexto.modelo.bertopic.topic_sizes_
        self.topicos_lista = self.iatexto.modelo.topicos_lista
        self.palavras_topico_iatexto = self.iatexto.modelo.topicos_iatexto
        self.palavras_topico_similaridades = self.iatexto.modelo.topicos_similaridades
        self.palavras_topico_chi2 = self.iatexto.modelo.topicos_chi2
        self.min_presenca_palavra = (
            MIN_PRESENCA_PALAVRA_PADRAO
            if min_presenca_palavra is None
            else max(int(min_presenca_palavra), 1)
        )

        (
            self.ac_prince,
            self.dtm_agrupado,
            self.idx_cols_vocabulario,
            self.idx_cols_metadados,
        ) = fit if fit is not None else self.get_args_afc()

    # O quarteto que ``plot_afc`` e os extratores da API consomem — é o
    # que basta cachear para dispensar ``get_args_afc`` numa próxima
    # instância sobre o mesmo modelo.
    @property
    def fit(self):
        return (
            self.ac_prince,
            self.dtm_agrupado,
            self.idx_cols_vocabulario,
            self.idx_cols_metadados,
        )

    # Quantos componentes o fit realmente devolveu. Pode ser menor que
    # ``N_COMPONENTES`` em modelos com poucos tópicos, e é o que decide se
    # o gráfico 3D está disponível.
    @property
    def n_componentes(self):
        return len(self.ac_prince.eigenvalues_)

    # Bloco lexical da tabela: segmentos classificados x vocabulário,
    # agregado por tópico.
    #
    # ``min_presenca_palavra`` corta antes da agregação, e é o único
    # parâmetro exposto que altera o fit. O corte importa porque a CA
    # posiciona a palavra pelo PERFIL dela entre os tópicos, não pela
    # frequência: uma palavra presente em dois segmentos tem perfil
    # concentrado em um tópico só — o mais excêntrico possível — e vai
    # parar na borda do plano. Às centenas, essas palavras formam um halo
    # de ruído na periferia, espremem o vocabulário útil no centro e
    # inflam a inércia total, que é o denominador da "% da variância" dos
    # eixos. Filtrar na exibição não desfaz nada disso: como colunas
    # ativas, elas já moldaram os eixos antes de qualquer Top N.
    def _tabela_vocabulario(self, idx_linhas_classificadas, topicos_selecionados):
        ohe = self.iatexto.bow.ohe_vectors[idx_linhas_classificadas, :].tocsc()
        presenca = np.asarray(ohe.sum(axis=0)).ravel()
        mantidas = np.flatnonzero(presenca >= self.min_presenca_palavra)
        vocabulario = self.iatexto.bow.vocabulario
        return _somar_por_topico(
            ohe[:, mantidas], topicos_selecionados, [vocabulario[j] for j in mantidas.tolist()]
        )

    # Bloco de metadados: dummies das variáveis categóricas, agregadas por
    # tópico. O ``*`` no nome da coluna é o que distingue metadado de
    # palavra no resto do módulo.
    #
    # As dummies saem do mesmo construtor do χ² (``dummies_de_variaveis``) para
    # que as duas rotas não divirjam, e esparsas para que uma variável com
    # milhares de modalidades, como um identificador, caiba na memória. O
    # ponto exige ``MIN_OCORRENCIAS_MODALIDADE`` documentos dos dois lados.
    #
    # Sem nenhuma variável de metadado o bloco sai vazio, sem tocar no
    # frame: um ``metadados_df`` sem colunas perde as linhas no parquet
    # (volta 0x0 do disco) e o ``.loc`` pelos índices dos documentos
    # estourava ``KeyError``.
    def _tabela_metadados(self, topicos_selecionados):
        topicos = np.unique(topicos_selecionados)
        indice_topicos = pd.Index(topicos, name="cluster")
        if len(self.iatexto.metadados_df.columns) < 1:
            return pd.DataFrame(index=indice_topicos)
        selecionados = np.isin(self.iatexto.modelo.topicos_lista, topicos)
        indices_metadados = self.iatexto.df_documentos["Índice"].to_numpy()[selecionados]
        dummies, rotulos = dummies_de_variaveis(
            self.iatexto.metadados_df,
            getattr(self.iatexto, "metadados_descritivas", None),
            indices_metadados,
        )
        if not rotulos:
            return pd.DataFrame(index=indice_topicos)
        presentes = dummies.getnnz(axis=0)
        mantidas = np.flatnonzero(
            (presentes >= MIN_OCORRENCIAS_MODALIDADE)
            & (dummies.shape[0] - presentes >= MIN_OCORRENCIAS_MODALIDADE)
        )
        return _somar_por_topico(
            dummies[:, mantidas], topicos_selecionados, [f"*{rotulos[j]}" for j in mantidas.tolist()]
        )

    # Monta a tabela tópico x (vocabulário + metadados) e fita a CA.
    #
    # A CA é fitada SÓ no bloco de vocabulário: os metadados entram como
    # elementos suplementares (ilustrativos), projetados depois no espaço
    # já definido pela tabela lexical. É a prática da análise textual à
    # francesa (Benzécri, Lebart, Reinert), e aqui resolve um efeito
    # colateral concreto — enquanto as dummies eram colunas ativas, marcar
    # "Metadados" no painel deslocava a posição de TODAS as palavras,
    # porque os eixos passavam a ser definidos por léxico e metadado
    # juntos. Suplementares, o fit é o mesmo com ou sem metadados: um só
    # cálculo, um só cache, e o mapa das palavras não se mexe.
    #
    # ``X`` continua carregando os dois blocos porque é dele que saem as
    # coordenadas de coluna dos dois grupos; ``idx_cols_*`` marcam onde
    # cada um começa.
    def get_args_afc(self):

        topicos_counts_dict = self.topic_sizes
        topicos_lista = self.topicos_lista
        idx_linhas_classificadas = [i for i, top in enumerate(topicos_lista) if top != -1]
        topicos_selecionados = [
            top for top in topicos_lista if topicos_counts_dict[top] >= 1 and top != -1
        ]

        bow_df = self._tabela_vocabulario(idx_linhas_classificadas, topicos_selecionados)
        metadados_df = self._tabela_metadados(topicos_selecionados)

        X = pd.concat([bow_df, metadados_df], axis=1)
        idx_cols_vocabulario = [i for i, col in enumerate(X.columns) if col in bow_df.columns]
        idx_cols_metadados = [i for i, col in enumerate(X.columns) if col in metadados_df.columns]

        ca = prince.CA(
            n_components=N_COMPONENTES,
            n_iter=CA_N_ITER,
            check_input=True,
            engine=CA_ENGINE,
            random_state=CA_RANDOM_STATE,
        )
        ac_prince = ca.fit(X.iloc[:, idx_cols_vocabulario])
        dtm_agrupado = X
        return ac_prince, dtm_agrupado, idx_cols_vocabulario, idx_cols_metadados

    # Aplica jitter às coordenadas duplicadas para evitar sobreposição de
    # marcadores no gráfico. Considera todos os componentes exibidos: dois
    # pontos só colidem se coincidirem em todos eles.
    def _jitter_duplicatas(self, coords, componentes, jitter_amount=0.0001):
        np.random.seed(42)
        coords_jittered = coords.copy()
        duplicatas = coords_jittered.duplicated(subset=list(componentes), keep=False)
        n_duplicatas = int(duplicatas.sum())
        if not n_duplicatas:
            return coords_jittered
        for componente in componentes:
            coords_jittered.loc[duplicatas, componente] += np.random.normal(
                0, jitter_amount, size=n_duplicatas
            )
        return coords_jittered

    # Recorta o DataFrame aos ``n`` maiores valores de ``coluna``. ``n``
    # ausente ou <= 0 significa "todas" — é o 0 do formulário.
    def _top_n(self, df, coluna, n):
        n = int(n or 0)
        if n <= 0 or len(df) <= n or coluna not in df.columns:
            return df
        return df.nlargest(n, coluna)

    # Coordenadas de um bloco de colunas (vocabulário ou metadados), já
    # renomeadas para ``component N``, com jitter e a contagem da tabela
    # de contingência anexada.
    def _coords_colunas(self, idx_cols, componentes, n_dim):
        X = self.dtm_agrupado
        coords = self.ac_prince.column_coordinates(X.iloc[:, idx_cols])
        coords.columns = [f"component {i}" for i in coords.columns]
        coords = coords.assign(
            variable=coords.index.name or "column",
            value=coords.index.astype(str),
        )
        coords = self._jitter_duplicatas(coords, componentes)
        coords["count"] = X.iloc[:, idx_cols].sum()
        return coords

    # Contribuição de cada palavra a cada eixo exibido (fração da inércia
    # do eixo), na ordem do índice: o balão mostra "D1 2,4% · D2 0,7%".
    def _contribuicoes_por_eixo(self, indice, n_dim):
        contribuicoes = self.ac_prince.column_contributions_.iloc[:, :n_dim]
        alinhadas = contribuicoes.reindex(indice).fillna(0.0)
        return [[float(v) for v in linha] for linha in alinhadas.to_numpy()]

    # Variáveis associadas a cada tópico, as mesmas da aba de resultados e das
    # redes. Vêm das tabelas do χ², que existem também em projeto reaberto.
    def _metadados_significativos(self):
        chi2 = self.iatexto.modelo.chi2
        chi2.ensure_tabelas()
        return chi2.ensure_variaveis_associadas() or {}

    # Coordenadas dos tópicos com contagem, cor e cor de hover resolvidas.
    def _coords_topicos(self, componentes, top_n_cont_topicos):
        X = self.dtm_agrupado
        coords = self.ac_prince.row_coordinates(X)
        coords.columns = [f"component {i}" for i in coords.columns]
        coords = coords.assign(variable=coords.index.name or "row", value=coords.index.astype(str))
        coords = self._jitter_duplicatas(coords, componentes)
        coords["count"] = coords.index.map(lambda x: self.topic_sizes.get(x, 0))
        coords = self._top_n(coords, "count", top_n_cont_topicos)
        if coords.empty:
            return coords

        cores_dict = dict(zip(coords.index, cycle(self.cores_classes)))
        coords["color"] = coords.index.map(lambda x: cores_dict.get(x, "gray"))
        coords["cor_clara"] = coords["color"].map(lambda x: clarear_cor(x, fator=0.60))
        return coords

    # Coordenadas de referência da compressão de extremos: tópicos e termos
    # ativos do ajuste inteiro, sem os recortes da figura, para a vista não
    # mudar de escala a cada filtro.
    def _referencia_da_compressao(self, n_dim):
        X = self.dtm_agrupado
        linhas = self.ac_prince.row_coordinates(X).iloc[:, :n_dim]
        colunas = self.ac_prince.column_coordinates(X.iloc[:, self.idx_cols_vocabulario])
        return np.vstack([linhas.to_numpy(float), colunas.iloc[:, :n_dim].to_numpy(float)])

    # Dados da figura da AFC: fit/coordenadas/jitter, filtros
    # top_n_*, contagens, formas associadas por palavra, listas
    # de palavras e metadados significativos por tópico, e a compressão
    # de extremos. Escalas de fonte/cinza, cores, anotações,
    # hovertemplates e layout são apresentação (src/charts/afc.js). A
    # ordem do bloco ``topics`` é significativa: a paleta é ciclada por
    # POSIÇÃO nessa lista. ``categorias_excluidas`` tira categorias de uma
    # variável marcada (``chi2.categoria_selecionada``); só a exibição
    # muda, porque as variáveis são pontos suplementares.
    def dados_figura(
        self,
        exibir_topicos=True,
        exibir_palavras=True,
        exibir_metadados=False,
        metadados_selecionados=None,
        categorias_excluidas=None,
        reduzir_extremos=False,
        vocabulario_modelo=None,
        n_dim=2,
        top_n_cont_topicos=0,
        top_n_cont_palavras=0,
        top_n_cont_metadados=0,
    ):
        n_dim = 3 if int(n_dim) == 3 and self.n_componentes >= 3 else 2
        componentes = [f"component {i}" for i in range(n_dim)]
        eig = self.ac_prince._eigenvalues_summary.to_dict(orient="index")
        referencia = self._referencia_da_compressao(n_dim) if reduzir_extremos else None

        def _bloco_coords(coords):
            valores = coords[componentes].to_numpy(float)
            if referencia is not None:
                valores = comprimir_extremos(valores, referencia)
            bloco = {eixo: valores[:, i].tolist() for i, eixo in enumerate("xyz"[:n_dim])}
            bloco["count"] = [int(v) for v in coords["count"]]
            return bloco

        words = None
        if exibir_palavras:
            coords = self._coords_colunas(self.idx_cols_vocabulario, componentes, n_dim)
            if vocabulario_modelo is not None:
                coords = coords[coords.index.isin(vocabulario_modelo)]
            coords = self._top_n(coords, "count", top_n_cont_palavras)
            if not coords.empty:
                frequencias = self.iatexto.modelo._get_N_F_counts_retidos()[1]
                words = {
                    "labels": [str(p) for p in coords.index],
                    **_bloco_coords(coords),
                    "freq": [int(frequencias.get(p, 0)) for p in coords.index],
                    "forms": self.iatexto.modelo.get_formas_retidas(coords.index),
                    "contrib_axes": self._contribuicoes_por_eixo(coords.index, n_dim),
                }

        metadata = None
        if exibir_metadados and len(self.idx_cols_metadados) > 0:
            try:
                coords = self._coords_colunas(self.idx_cols_metadados, componentes, n_dim)
                if metadados_selecionados is not None or categorias_excluidas:
                    coords = coords[
                        [
                            categoria_selecionada(r, metadados_selecionados, categorias_excluidas)
                            for r in coords.index
                        ]
                    ]
                coords = self._top_n(coords, "count", top_n_cont_metadados)
                if not coords.empty:
                    metadata = {
                        "labels": [str(m) for m in coords.index],
                        **_bloco_coords(coords),
                    }
            except (AttributeError, KeyError, ValueError, TypeError) as exc:
                log.debug("AFC metadata block could not be built (%s).", exc)
                metadata = None

        topics = None
        if exibir_topicos:
            coords = self._coords_topicos(componentes, top_n_cont_topicos)
            if not coords.empty:
                significativos = self._metadados_significativos()
                topics = {
                    "n": [int(t) for t in coords.index],
                    **_bloco_coords(coords),
                    "ntfidf_words": [
                        [w for w, _ in self.palavras_topico_iatexto[t]] for t in coords.index
                    ],
                    "nsimi_words": [
                        [w for w, _ in self.palavras_topico_similaridades[t]]
                        for t in coords.index
                    ],
                    "chi2_words": [
                        [w for w, _ in self.palavras_topico_chi2[t]][:50] for t in coords.index
                    ],
                    "chi2_total": [len(self.palavras_topico_chi2[t]) for t in coords.index],
                    "sig_metadata": [
                        [
                            {"label": str(m), "chi2": float(v)}
                            for m, v in significativos.get(t, [])
                        ]
                        for t in coords.index
                    ],
                }

        return {
            "n_dim": n_dim,
            "n_classified": sum(1 for top in self.topicos_lista if top != -1),
            "variance_pct": [float(eig[i]["% of variance"]) for i in range(n_dim)],
            "words": words,
            "metadata": metadata,
            "topics": topics,
        }
