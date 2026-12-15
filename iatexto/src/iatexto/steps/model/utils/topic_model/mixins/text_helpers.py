from __future__ import annotations
import math
import numpy as np
import pandas as pd
from sklearn.feature_extraction.text import CountVectorizer
from iatexto.steps.model.topicos_iatexto import palavras_tfidf_medio
from iatexto.steps.model.utils.chi2 import (
    FORMAS_VERDADEIRAS,
    booleana_de_dummy_unica,
    marca_de_significancia,
    rotulo_da_categoria,
    valores_como_texto,
)
from iatexto.steps.preprocess.clean_regex import limpar_texto, padroes_ativos
from iatexto.termos import canonizar_forma, padrao_termo_texto

# Helpers de formatação de texto e HTML usados pelo pipeline de modelagem de tópicos.
#
# Métodos em ``TextHelpersMixin`` constroem frames de vocabulário por
# tópico, formatam destaques de tokens, buscam strings de metadados e
# montam o HTML estilizado que o relatório / renderização de rede
# consomem. São puramente read-only — não mutam o estado do
# ``ModelagemTopicos``.

# Metadados exibidos no balão de hover de um documento. O corte é de
# QUANTIDADE — o comprimento de cada rótulo já vem limitado da carga
# (``api.internal.metadata_labels``). Os que sobram viram um "(+N)".
MAX_METADADOS_HOVER = 10
# Inclinação da normalização pivotada de comprimento (Singhal). 1 é o
# cosseno puro, que favorece o segmento curto porque nele cada palavra
# característica ocupa fatia grande da norma; 0 é a soma bruta, que
# favorece o longo.
INCLINACAO_PIVO = 0.3


# Mixin de helpers de formatação texto/HTML (ver docstring do módulo).
class TextHelpersMixin:
    ### MÉTODOS POR TÓPICO ###
    # Função para obter os índices dos textos de um tópico
    def _get_indices_textos_no_topico(self, idx_topico):
        return [i for i, top in enumerate(self.topicos_lista) if top == idx_topico]

    # Função para obter o vocabulário de um tópico
    def _get_vocabulario_topico(self, idx_topico):
        words_iatexto = [token for token, _ in self.topicos_iatexto[idx_topico] if token != ""]
        words_simi = [token for token, _ in self.topicos_similaridades[idx_topico] if token != ""]
        # ``topicos_chi2`` pode chegar de um artefato gravado por versão
        # anterior, onde a reconstrução do Parquet deixava passar as linhas
        # de metadado (prefixadas com ``*``). Elas não são vocabulário: não
        # existem no BOW, e entravam na tabela do tópico como palavras de
        # contagem zero. Barrar aqui vale para qualquer procedência do mapa.
        words_chi2 = [
            token
            for token, chi2 in self.chi2.topicos_chi2[idx_topico]
            if token != "" and chi2 > 0 and not str(token).startswith("*")
        ]
        vocabulario_topico = set(words_iatexto) | set(words_simi) | set(words_chi2)
        return words_iatexto, words_simi, words_chi2, vocabulario_topico

    # Função para obter um dicionário com palavra: token no tópico
    def _get_dict_palavra_token_no_topico(self, vocabulario_topico):
        tokens_mapper = self.iatexto.corpus.tokens_mapper
        dict_palavra_token_no_topico = {
            palavra: token
            for palavra, token in tokens_mapper.items()
            if token in vocabulario_topico
        }
        return dict_palavra_token_no_topico

    # Função para calcular o grau de convergência entre três métodos de extração de características para os tokens processados de um tópico
    def _get_dict_token_grau_convergencia(
        self, words_iatexto, words_simi, words_chi2, vocabulario_topico
    ):
        dict_token_grau_convergencia = {}
        for token in vocabulario_topico:
            in_iatexto = token in words_iatexto
            in_simi = token in words_simi
            in_chi2 = token in words_chi2
            count = in_iatexto + in_simi + in_chi2
            dict_token_grau_convergencia[token] = count
        return dict_token_grau_convergencia

    # Somas do corpus classificado (documentos retidos, sem outliers) por
    # token: contingência (N) e frequência (F), como vetores densos na ordem
    # do vocabulário. Uma passada sobre as matrizes esparsas, guardada na
    # instância — antes cada chamada de _get_n_f_counts_topico refazia essas
    # duas somas do corpus inteiro, uma vez por tópico.
    def _get_N_F_arrays_retidos(self):
        if getattr(self, "_N_F_retidos_cache", None) is None:
            indices = [index for index, top in enumerate(self.topicos_lista) if top != -1]
            self._N_F_retidos_cache = (
                np.ravel(self.iatexto.bow.ohe_vectors[indices, :].sum(axis=0)),
                np.ravel(self.iatexto.bow.count_vectors[indices, :].sum(axis=0)),
            )
        return self._N_F_retidos_cache

    # Posição de cada token no vocabulário do BOW, para trocar a varredura
    # do vocabulário inteiro por consulta direta.
    def _get_indice_por_palavra(self):
        if getattr(self, "_indice_por_palavra_cache", None) is None:
            self._indice_por_palavra_cache = {
                palavra: index for index, palavra in enumerate(self.iatexto.bow.vocabulario)
            }
        return self._indice_por_palavra_cache

    # Mapas palavra → N/F do corpus classificado, em int nativo para a API.
    # É a base de toda estatística ligada ao modelo de tópicos:
    # stats_vocabulario_df cobre o corpus inteiro (é montado na etapa de
    # vetorização, antes de haver tópicos) e só cabe na rede global de
    # palavras, onde os outliers contam.
    def _get_N_F_counts_retidos(self):
        if getattr(self, "_N_F_counts_retidos_cache", None) is None:
            N_array, F_array = self._get_N_F_arrays_retidos()
            vocabulario = list(self.iatexto.bow.vocabulario)
            self._N_F_counts_retidos_cache = (
                dict(zip(vocabulario, N_array.tolist(), strict=True)),
                dict(zip(vocabulario, F_array.tolist(), strict=True)),
            )
        return self._N_F_counts_retidos_cache

    # Contagem de cada FORMA DE SUPERFÍCIE por documento, sobre o corpus
    # bruto inteiro — esparsa, montada uma vez e reusada por todos os
    # tópicos. Antes cada tópico refazia um ``fit_transform`` sobre os seus
    # textos brutos a cada requisição, e ainda densificava o resultado com
    # ``.toarray()``; visitar N tópicos custava N varreduras do corpus.
    #
    # O vocabulário é o ``tokens_mapper`` completo, que é justamente o
    # conjunto de formas que qualquer tópico pode pedir — ``dict_palavra_
    # token_no_topico`` é sempre um recorte dele.
    #
    # ``lowercase`` segue o toggle do usuário porque o sklearn minusculiza o
    # TEXTO mas não o ``vocabulary`` que recebe: fixo em ``True``, com a
    # minusculização desligada nenhuma forma capitalizada do mapper voltava a
    # casar, e a coluna "Formas orig." zerava em silêncio.
    def _get_matriz_formas_originais(self):
        if getattr(self, "_matriz_formas_cache", None) is None:
            formas = list(self.iatexto.corpus.tokens_mapper.keys())
            vectorizer = CountVectorizer(
                vocabulary=formas,
                binary=False,
                lowercase=self._lowercase_do_pipeline(),
                token_pattern=padrao_termo_texto(self.iatexto.corpus.kwargs_processar_texto),
                min_df=1,
                ngram_range=(1, 1),
            )
            matriz = vectorizer.fit_transform(self._bruto_como_o_pipeline_viu()).tocsr()
            self._matriz_formas_cache = (matriz, {f: i for i, f in enumerate(formas)})
        return self._matriz_formas_cache

    # Ocorrências de cada forma de superfície nos documentos classificados,
    # como {forma: contagem}. Uma soma só, guardada na instância.
    def _get_ocorrencias_formas_retidas(self):
        if getattr(self, "_formas_retidas_cache", None) is None:
            matriz, posicao_da_forma = self._get_matriz_formas_originais()
            indices = [i for i, top in enumerate(self.topicos_lista) if top != -1]
            somas = np.ravel(matriz[indices, :].sum(axis=0)).tolist()
            self._formas_retidas_cache = {f: somas[j] for f, j in posicao_da_forma.items()}
        return self._formas_retidas_cache

    # Formas de cada termo nos documentos classificados, da mais à menos
    # frequente: uma lista de [forma, ocorrências] por termo, na ordem de
    # ``termos``. Quais formas são de cada termo vem da tokenização
    # (``dict_formas_associadas``); forma que só ocorre em documento não
    # classificado fica de fora. É o que os balões da AC e do mapa semântico
    # mostram ao lado de N e F, que têm a mesma base.
    def get_formas_retidas(self, termos):
        associadas = self.iatexto.corpus.dict_formas_associadas or {}
        ocorrencias = self._get_ocorrencias_formas_retidas()
        listas = (
            [[str(f), int(ocorrencias.get(f, 0))] for f in associadas.get(termo) or {}]
            for termo in termos
        )
        return [
            sorted((par for par in lista if par[1] > 0), key=lambda par: par[1], reverse=True)
            for lista in listas
        ]

    # Estado do toggle de minusculização com que o corpus foi tokenizado.
    # ``True`` quando o pipeline não registrou a flag — é o default da config.
    def _lowercase_do_pipeline(self):
        return bool((self.iatexto.corpus.kwargs_processar_texto or {}).get("lowercase", True))

    # ``corpus.bruto`` com os cleanups do substep 2b aplicados.
    #
    # ``bruto`` é ENTRADA do PreprocessStage, não saída: a limpeza reatribui
    # a lista dentro do stage e o contexto segue com o texto original — o que
    # é certo para os modais, que exibem o texto como ele foi escrito. Só que
    # a contagem de formas por tópico é feita aqui sobre esse mesmo texto, e
    # aí a diferença passa a importar: com ``remover_underlines`` ligado, o
    # pipeline conta ``science`` e ``fiction`` separados, mas ``\w`` inclui o
    # underscore, então aqui ``science_fiction`` casava como um token só que
    # não está no vocabulário — e as ocorrências coladas simplesmente sumiam
    # da coluna "Formas orig.", que ficava menor que o ``f`` ao lado. O emoji
    # perde o seletor de variação, como nas formas do vocabulário.
    #
    # Gerador, e não lista: duplicar o corpus bruto em memória para uma
    # matriz que já é esparsa seria caro num corpus grande, e o
    # ``CountVectorizer`` consome o iterável uma vez só.
    def _bruto_como_o_pipeline_viu(self):
        padroes = padroes_ativos(self.iatexto.corpus.kwargs_processar_texto or {})
        return (canonizar_forma(limpar_texto(texto, padroes)) for texto in self.iatexto.corpus.bruto)

    # Função para obter as ocorrências de palavras no tópico
    #
    # Soma as linhas do tópico de uma vez — recorte de linhas é a operação
    # barata numa CSR — e só então indexa as colunas das formas pedidas no
    # vetor denso resultante, evitando o fancy-index de colunas na esparsa.
    def _get_ocorrencias_palavras_topico(self, idx_no_topico, dict_palavra_token_no_topico) -> dict:
        matriz, posicao_da_forma = self._get_matriz_formas_originais()
        somas_por_forma = np.ravel(matriz[idx_no_topico, :].sum(axis=0))
        formas = [f for f in dict_palavra_token_no_topico if f in posicao_da_forma]
        somas = somas_por_forma[[posicao_da_forma[f] for f in formas]]
        return {forma: somas[i] for i, forma in enumerate(formas) if somas[i] > 0}

    def _get_texto_ocorrencias_counts_topico(
        self, palavra, ocorrencias_counts_topico, dict_palavra_token_no_topico
    ):
        palavras_counts_final = {}
        for forma_original, count in ocorrencias_counts_topico.items():
            if (dict_palavra_token_no_topico.get(forma_original, "") == palavra) and (count > 0):
                palavras_counts_final[forma_original] = count
        texto_ocorrencias_counts_topico = ", ".join(
            [
                f"{forma} ({palavras_counts_final[forma]})"
                for forma in sorted(
                    palavras_counts_final, key=palavras_counts_final.get, reverse=True
                )
            ]
        )
        return texto_ocorrencias_counts_topico

    # Função para obter dicionários de contingências (n, N) e frequências (f, F) de palavras no tópico e no total de textos classificados (sem outliers)
    def _get_n_f_counts_topico(self, idx_no_topico, vocabulario_topico):
        # Vetores BOW do tópico
        ohe_bow_topico = np.ravel(self.iatexto.bow.ohe_vectors[idx_no_topico, :].sum(axis=0))
        count_bow_topico = np.ravel(self.iatexto.bow.count_vectors[idx_no_topico, :].sum(axis=0))

        # Totais dos textos classificados (sem outliers): vêm do cache, não
        # dependem do tópico
        ohe_bow_total_sem_outliers, count_bow_sem_outliers = self._get_N_F_arrays_retidos()
        indice_por_palavra = self._get_indice_por_palavra()

        # Armazenar contingências (n, N) e frequências (f, F) de palavras (tópico, total)
        palavras_n_counts_topico = {}
        palavras_N_counts_total = {}
        palavras_f_counts_topico = {}
        palavras_F_counts_total = {}
        for palavra in vocabulario_topico:
            index = indice_por_palavra.get(palavra)
            if index is not None:
                palavras_n_counts_topico[palavra] = ohe_bow_topico[index]
                palavras_N_counts_total[palavra] = ohe_bow_total_sem_outliers[index]
                palavras_f_counts_topico[palavra] = count_bow_topico[index]
                palavras_F_counts_total[palavra] = count_bow_sem_outliers[index]

        return (
            palavras_n_counts_topico,
            palavras_N_counts_total,
            palavras_f_counts_topico,
            palavras_F_counts_total,
        )

    # Função para obter um DataFrame com as informações do vocabulário de um tópico
    def _get_df_vocabulario_topico(
        self,
        i,
        vocabulario_topico,
        palavras_n_counts_topico,
        palavras_N_counts_total,
        palavras_f_counts_topico,
        palavras_F_counts_total,
        ocorrencias_counts_topico,
        dict_palavra_token_no_topico,
    ):
        data_table_vocabulario_topico = []

        for palavra in vocabulario_topico:
            n_count = palavras_n_counts_topico.get(palavra, 0)
            N_count = palavras_N_counts_total.get(palavra, 0)
            f_count = palavras_f_counts_topico.get(palavra, 0)
            F_count = palavras_F_counts_total.get(palavra, 0)
            n_porcentagem = (n_count / N_count * 100).round(2) if N_count > 0 else 0
            f_porcentagem = (f_count / F_count * 100).round(2) if F_count > 0 else 0
            w_tfidf = next((wtfidf for p, wtfidf in self.topicos_iatexto[i] if p == palavra), "")
            w_simi = next((wsimi for p, wsimi in self.topicos_similaridades[i] if p == palavra), "")
            chi2_value = next((chi2 for p, chi2 in self.chi2.topicos_chi2[i] if p == palavra), "")

            sig = marca_de_significancia(chi2_value) if chi2_value else ""

            texto_ocorrencias_counts_topico = self._get_texto_ocorrencias_counts_topico(
                palavra, ocorrencias_counts_topico, dict_palavra_token_no_topico
            )

            data_table_vocabulario_topico.append(
                [
                    palavra,
                    texto_ocorrencias_counts_topico,
                    f_count,
                    F_count,
                    f_porcentagem,
                    n_count,
                    N_count,
                    n_porcentagem,
                    w_tfidf,
                    w_simi,
                    chi2_value,
                    sig,
                ]
            )

        df_vocabulario_topico = pd.DataFrame(
            data_table_vocabulario_topico,
            columns=[
                "Palavra",
                "Ocorrências",
                "f",
                "F",
                "f%",
                "n",
                "N",
                "n%",
                "N-TF-IDF",
                "N-SIMI",
                "χ²",
                "Sig",
            ],
        )
        return df_vocabulario_topico

    # Pesos das palavras características de um critério, de 0 a 1. O
    # N-TF-IDF já vem dividido pelo maior do tópico (step5e); o N-Simi vem
    # como cosseno V3 absoluto, com teto abaixo de 1, e entra assim porque
    # o escore de cada critério é dividido pelo maior do tópico depois
    # (``_escalar_escores_topico``), o que cancela qualquer fator constante.
    # O χ² vem bruto e de cauda pesada, e é dividido pelo maior do tópico:
    # zero continua zero e "metade do melhor" continua metade, ao contrário
    # do MinMax, que punha o pior sempre no piso.
    def _get_pesos_normalizados(self, palavras_com_escore, ja_normalizado):
        pares = [
            (palavra, float(escore))
            for palavra, escore in palavras_com_escore
            if palavra and escore != "" and escore is not None
        ]
        if not pares or ja_normalizado:
            return dict(pares)
        maximo = max(escore for _, escore in pares)
        if maximo <= 0:
            return dict.fromkeys((palavra for palavra, _ in pares), 0.0)
        return {palavra: escore / maximo for palavra, escore in pares}

    # Vetor de pesos sobre o vocabulário inteiro.
    def _get_vetor_pesos(self, pesos_por_palavra):
        indice_por_palavra = self._get_indice_por_palavra()
        vetor = np.zeros(len(indice_por_palavra))
        for palavra, peso in pesos_por_palavra.items():
            index = indice_por_palavra.get(palavra)
            if index is not None:
                vetor[index] = peso
        return vetor

    # TF, IDF e a norma L2 do TF-IDF *não* normalizado de cada documento.
    # A norma é o comprimento que a pivotada precisa e não sai de
    # ``tfidf_vectors``, que já vem dividido por ela.
    def _get_componentes_tfidf(self):
        if getattr(self, "_componentes_tfidf_cache", None) is None:
            bow = self.iatexto.bow
            tf = bow.count_vectors.astype(np.float64).tocsr()
            if getattr(bow.tfidf_vectorizer, "sublinear_tf", False):
                tf.data = 1.0 + np.log(tf.data)
            idf = getattr(bow.tfidf_vectorizer, "idf_", None)
            idf = np.ones(tf.shape[1]) if idf is None else np.asarray(idf, dtype=np.float64)
            normas = np.sqrt(np.ravel(tf.multiply(tf).dot(idf**2)))
            self._componentes_tfidf_cache = (tf, idf, normas)
        return self._componentes_tfidf_cache

    # Escore bruto de cada texto do tópico: afinidade com o vetor de pesos
    # dividida pelo comprimento pivotado.
    def _get_escores_brutos_topico(self, idx_no_topico, vetor_pesos):
        tf, idf, normas = self._get_componentes_tfidf()
        afinidade = np.ravel(tf[idx_no_topico].dot(idf * vetor_pesos))
        normas_topico = normas[idx_no_topico]
        pivo = float(normas_topico.mean()) or 1.0
        divisor = (1 - INCLINACAO_PIVO) * pivo + INCLINACAO_PIVO * normas_topico
        return afinidade / np.where(divisor > 0, divisor, 1.0)

    # Divisão pelo maior escore do tópico: o texto mais afim vale 1, e 0
    # volta a significar "sem nenhuma palavra característica". Um texto
    # sozinho, ou textos que empatam, valem 1: são os mais representativos
    # do tópico. Tópico sem afinidade nenhuma fica todo em 0.
    def _escalar_escores_topico(self, valores):
        valores = np.asarray(valores, dtype=float).ravel()
        if valores.size == 0:
            return np.array([])
        maximo = float(valores.max())
        if maximo <= 0:
            return np.zeros(valores.size)
        return np.round(valores / maximo, 3)

    # Um recorte qualquer de documentos (linhas do BoW) visto como se fosse
    # um tópico, só pelo N-TF-IDF: as palavras que o caracterizam pelo
    # TF-IDF médio e os documentos do mais ao menos representativo diante
    # delas, com o mesmo escore pivotado da coluna N-TF-IDF. Serve ao tópico
    # inicial do dendrograma pré-fusão, que não tem vocabulário guardado.
    # Devolve ``(ids ordenados, escores na mesma ordem, palavras)``.
    def ranking_do_recorte(self, idx_docs, top_n=None):
        idx_docs = np.asarray(idx_docs, dtype=int)
        com_peso = palavras_tfidf_medio(self, idx_docs, top_n or self.top_n_words)
        palavras = [p for p, _ in com_peso]
        if not idx_docs.size or not palavras:
            return [int(i) for i in idx_docs], [None] * idx_docs.size, palavras
        pesos = self._get_pesos_normalizados(com_peso, True)
        escores = self._escalar_escores_topico(
            self._get_escores_brutos_topico(idx_docs, self._get_vetor_pesos(pesos))
        )
        ordem = np.argsort(-escores, kind="stable")
        return [int(idx_docs[i]) for i in ordem], [float(escores[i]) for i in ordem], palavras

    # FUNÇÕES PARA OBTENÇÃO DE TEXTOS FORMATADOS
    def _quebrar_linhas_texto_hover(self, doc, max_palavras_linha=15):
        if doc is None:
            return ""
        palavras = doc.split()
        total_palavras = len(palavras)
        if total_palavras <= 5:
            return doc
        num_linhas = math.ceil(total_palavras / max_palavras_linha)
        if num_linhas > 1:
            palavras_por_linha = math.ceil(total_palavras / num_linhas)
        else:
            palavras_por_linha = total_palavras
        if palavras_por_linha > 0:
            doc_formatado = "<br>".join(
                [
                    " ".join(palavras[i : i + palavras_por_linha])
                    for i in range(0, total_palavras, palavras_por_linha)
                ]
            )
        else:
            doc_formatado = ""

        return doc_formatado

    # Linha de variáveis de cada documento,
    # montada dos VALORES e não das dummies do χ²: entram todas as colunas de
    # ``metadados_df`` (categóricas, descritivas e as de papel), inclusive a
    # categoria abaixo do piso e a variável constante, que o teste descarta
    # mas que descrevem o documento. Cada item é o rótulo canônico, o mesmo
    # do χ², para o negrito e os filtros casarem pela string. Testáveis
    # primeiro, descritivas depois.
    def _get_lista_metadados_docs(self):
        metadados_df = self.iatexto.metadados_df
        indice = self.iatexto.df_documentos["Índice"]
        if metadados_df is None or not len(metadados_df.columns):
            return [[] for _ in range(len(indice))]
        texto = valores_como_texto(metadados_df)
        descritivas = set(getattr(self.iatexto, "metadados_descritivas", None) or [])
        colunas = [c for c in texto.columns if c not in descritivas]
        colunas += [c for c in texto.columns if c in descritivas]
        por_coluna = [
            self._itens_da_coluna(texto[c], c).loc[indice].to_numpy(dtype=object) for c in colunas
        ]
        return [[item for item in linha if isinstance(item, str)] for linha in zip(*por_coluna, strict=True)]

    # Item de cada texto numa coluna: ``variável: valor``, ou nada sem valor.
    # A booleana de dummy única só aparece verdadeira, pelo nome puro, como
    # no χ²; o lado falso é o complemento e não descreve nada novo.
    @staticmethod
    def _itens_da_coluna(serie, coluna):
        if booleana_de_dummy_unica(serie):
            return serie.map(lambda v: coluna if v in FORMAS_VERDADEIRAS else None)
        return serie.map(lambda v: rotulo_da_categoria(coluna, v), na_action="ignore")

    # Metadados que cabem no balão de hover, e quantos ficaram de fora.
    # Um corpus com dezenas de variáveis produzia uma linha mais alta que
    # a tela e respondia por boa parte do JSON do gráfico. As variáveis que
    # o χ² associou ao tópico têm prioridade sobre as demais — são elas que
    # o negrito da linha promete.
    def _metadados_do_balao(self, itens, associadas):
        if len(itens) <= MAX_METADADOS_HOVER:
            return itens, 0
        associadas = set(associadas)
        ordenados = [item for item in itens if item in associadas]
        ordenados += [item for item in itens if item not in associadas]
        return ordenados[:MAX_METADADOS_HOVER], len(itens) - MAX_METADADOS_HOVER
