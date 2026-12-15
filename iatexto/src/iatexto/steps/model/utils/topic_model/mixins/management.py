from __future__ import annotations
from collections import Counter
import numpy as np
from scipy.cluster import hierarchy
from scipy.cluster.hierarchy import fcluster
from iatexto.i18n import coded
from iatexto.steps.model.bertopic import (
    att_bertopic_embeddings,
    fit_bertopic,
)
from iatexto.steps.model.similarities import (
    compute_similaridades_palavras_x_topicos,
    compute_similaridades_textos_x_topicos,
    compute_similaridades_topicos_x_topicos,
)
from iatexto.steps.model.topics_info import (
    build_topics_info,
    compute_centroides_topicos,
    get_args_rede_topicos_originais,
)
from iatexto.steps.model.utils import geometria
from iatexto.steps.model.utils.chi2 import Chi2_IATexto
from iatexto.topic_display import numero_de_exibicao

# Gerenciamento de tópicos (fusão, relabeling, redução de outliers).


# Mix-in para ``fundir_topicos``, ``fundir_topicos_por_selecao``,
# ``restaurar_fusao``, ``set_novos_rotulos``, ``reduzir_outliers_similaridade``,
# ``restaurar_reducao_outliers``, ``excluir_topicos`` e
# ``restaurar_topicos_excluidos``.
class ManagementMixin:
    # Estado da exclusão de tópicos como defaults de classe: instâncias
    # restauradas de artefatos gravados antes desta versão não têm esses
    # atributos no ``__dict__``, e a herança cobre a leitura sem exigir
    # ``getattr`` com default em cada ponto de uso. Os tipos imutáveis
    # forçam reatribuição no lugar de mutação in-place — mutar aqui
    # vazaria o estado de uma sessão para todas as outras.
    topicos_lista_original = None
    estado_refino_no_snapshot = None
    rotulos_topicos_excluidos = ()
    # Um registro por tópico excluído, gravado na hora da exclusão: rótulo,
    # tamanho, termos e se foi antes ou depois da fusão (a lista de tópicos
    # completa do export; a exclusão renumera e o resto se perderia).
    registro_topicos_excluidos = ()
    docs_excluidos_idx = frozenset()
    rotulos_pre_fusao = None
    rotulos_pre_fusao_base = None
    rotulos_pre_fusao_original = None
    # Camada da máscara ativa, por cima dos rótulos do Original
    # (``rotulo_mapper`` e ``rotulos_pre_fusao``). Vem de ``masks.json`` e
    # é reposta pela API depois de cada operação de refino.
    rotulos_mascara = None
    rotulos_pre_fusao_mascara = None
    tamanhos_pre_fusao = None
    # Atribuição por documento no instante da fusão. É dela que sai o
    # destino de cada tópico pré-fusão, cruzando com a atribuição atual.
    topicos_pre_fusao = None
    fusao_manual = False
    # O que ``restaurar_fusao`` devolve além da atribuição: rótulos em
    # vigor, flag de outliers e o estado da exclusão no instante da fusão.
    estado_pre_fusao = None
    outliers_reduzidos_antes_da_fusao = False
    contagem_classificados_antes_reducao_outliers = None
    # Atribuição por documento antes da redução de outliers, e o estado em
    # que ela rodou (fusão feita, nº de exclusões). É o que permite
    # ``restaurar_reducao_outliers`` enquanto nada destrutivo veio depois.
    topicos_antes_reducao_outliers = None
    estado_na_reducao_outliers = None
    # Similaridade mínima com que a redução rodou, para a Etapa 07 relatar.
    limiar_reducao_outliers = None
    # De-para ``tópico antes -> tópico depois`` do último refit que
    # renumerou os tópicos. Lido de fora (``api/internal/results.py``)
    # para reescrever as máscaras de rótulos com as mesmas chaves que o
    # ``rotulo_mapper`` acabou de receber.
    de_para_ultimo_refit = None
    # Rótulos personalizados em vigor no instante da primeira exclusão,
    # sem o prefixo "N - ". O refit da exclusão descarta o rótulo do
    # tópico excluído (ele sai do de-para), e restaurar devolvia o tópico
    # com nome automático: o trabalho de nomeá-lo tinha sumido.
    rotulos_no_snapshot = None

    # Função para fundir tópicos com base em uma distância de corte ou número de tópicos.
    #
    # Os grupos saem do corte UPGMA, mas a fusão em si é o refit por
    # atribuição (``_fundir_grupos``), o mesmo da fusão por seleção: as
    # palavras do tópico fundido são recalculadas sobre os documentos
    # unidos, e a fusão pode ser desfeita.
    #
    # O UPGMA (``average``) roda sobre a distância de cosseno V3 entre os
    # centroides, 1 − cos, a mesma matriz que o dendrograma desenha: cada
    # junção vale 1 − similaridade média entre os tópicos dos dois grupos.
    # Sem corte padrão: a chamada diz ``distancia_corte`` ou ``n_topicos``.
    def fundir_topicos(self, distancia_corte=None, n_topicos=None):
        if self.fusao_realizada:
            print("Uma fusão de tópicos já foi realizada. Não é possível repetir o procedimento.")
            return
        if distancia_corte is None and n_topicos is None:
            raise ValueError("fundir_topicos exige distancia_corte ou n_topicos.")

        distancias = self.distancias_topicos_x_topicos

        labels = []
        for _, row in self.topicos_info.iterrows():
            if row["Tópico"] != -1:
                labels.append(row["Nome"])
        Z = hierarchy.linkage(distancias, method="average", optimal_ordering=True)

        if n_topicos is not None and n_topicos < len(labels):
            clusters = fcluster(Z, t=n_topicos, criterion="maxclust")
        elif n_topicos is not None and n_topicos >= len(labels):
            print(
                "Não foi possível realizar a fusão, pois o número de tópicos deve ser menor do que a quantidade atual de agrupamentos"
            )
            return
        else:
            clusters = fcluster(Z, distancia_corte, criterion="distance")
        num_clusters = len(set(clusters))

        # Obter lista de clusters que podem ser fundidos
        topicos_a_fundir = [[] for _ in range(num_clusters)]
        for i, cluster in enumerate(clusters):
            topicos_a_fundir[cluster - 1].append(labels[i].split()[0])
        topicos_a_fundir = [agrupamento for agrupamento in topicos_a_fundir if len(agrupamento) > 1]
        topicos_a_fundir = [
            [int(elemento) for elemento in agrupamento] for agrupamento in topicos_a_fundir
        ]
        if len(topicos_a_fundir) > 0:
            self.topicos_a_fundir = topicos_a_fundir
            # print quantidade de tópicos depois da fusão
            print(
                f"Número de tópicos após fusão: {len(set(clusters)) - len(topicos_a_fundir) + len(topicos_a_fundir)}"
            )
        else:
            self.topicos_a_fundir = None

        if self.topicos_a_fundir is not None:
            grupos = self.topicos_a_fundir
            self.topicos_a_fundir = None
            self._fundir_grupos(grupos)
            self.fusao_manual = False
        else:
            print("Não há tópicos a fundir")

    # Funde grupos de tópicos escolhidos à mão, num refit só. Tem os mesmos
    # efeitos da fusão CHA (trava nova fusão, snapshot pré-fusão, rótulos
    # automáticos), mas passa pelo refit por atribuição em vez do
    # ``merge_topics``. Devolve o id novo de cada grupo, na ordem dada.
    def fundir_topicos_por_selecao(self, grupos):
        if self.fusao_realizada:
            raise coded(RuntimeError, "fusionAlreadyApplied")
        novos = self._fundir_grupos(self._validar_grupos_da_fusao(grupos))
        self.fusao_manual = True
        return novos

    # Caminho comum às duas fusões: snapshot pré-fusão, estado a devolver
    # na restauração e refit com cada grupo levado ao primeiro tópico dele.
    # Devolve o id novo de cada grupo.
    def _fundir_grupos(self, grupos):
        self.snapshot_rotulos_pre_fusao()
        self._guardar_estado_pre_fusao()
        self.args_rede_topicos_originais = get_args_rede_topicos_originais(self)
        self.rotulo_mapper = None
        self.rotulos_mascara = None
        self._refit_com_topicos_manuais(self._atribuicao_da_fusao(grupos))
        self.fusao_realizada = True
        return [self.de_para_ultimo_refit.get(grupo[0]) for grupo in grupos]

    # Estado que a fusão não carrega na atribuição e que a restauração tem
    # de devolver: os rótulos em vigor, a redução de outliers e a exclusão
    # como estavam antes dela. Por isso uma exclusão ou redução de outliers
    # feita depois da fusão é desfeita junto com ela.
    def _guardar_estado_pre_fusao(self):
        self.estado_pre_fusao = {
            "rotulo_mapper": dict(self.rotulo_mapper or {}),
            "reduziu_outliers": self.reduziu_outliers,
            "contagem_classificados_antes_reducao_outliers": (
                self.contagem_classificados_antes_reducao_outliers
            ),
            "topicos_lista_original": self.topicos_lista_original,
            "estado_refino_no_snapshot": self.estado_refino_no_snapshot,
            "rotulos_no_snapshot": self.rotulos_no_snapshot,
            "rotulos_topicos_excluidos": self.rotulos_topicos_excluidos,
            "registro_topicos_excluidos": self.registro_topicos_excluidos,
            "docs_excluidos_idx": self.docs_excluidos_idx,
            "topicos_antes_reducao_outliers": self.topicos_antes_reducao_outliers,
            "estado_na_reducao_outliers": self.estado_na_reducao_outliers,
            "limiar_reducao_outliers": self.limiar_reducao_outliers,
        }

    # Desfaz a fusão, em qualquer modo, e tudo o que veio depois dela:
    # refita a partir da atribuição pré-fusão e devolve o estado guardado.
    # Os tópicos voltam com os rótulos pré-fusão em vigor — inclusive os
    # editados depois da fusão. Devolve o de-para ``tópico pré-fusão ->
    # tópico restaurado`` (o BERTopic renumera por frequência).
    def restaurar_fusao(self):
        if not self.fusao_realizada:
            raise coded(RuntimeError, "fusionNothingToRestore")
        if self.estado_pre_fusao is None or not self.topicos_pre_fusao:
            raise coded(RuntimeError, "fusionRestoreUnavailable")
        antes = list(self.topicos_pre_fusao)
        rotulos = self._rotulos_pre_fusao_em_vigor()
        estado = self.estado_pre_fusao
        self.rotulo_mapper = None
        self.rotulos_mascara = None
        self._refit_com_topicos_manuais(antes)
        de_para = self._de_para_por_documento(antes, self.bertopic.topics_)
        self.de_para_ultimo_refit = de_para
        self.rotulo_mapper = None
        for atributo, valor in estado.items():
            if atributo != "rotulo_mapper":
                setattr(self, atributo, valor)
        self._limpar_estado_de_fusao()
        remapeados = {de_para[t]: r for t, r in rotulos.items() if t in de_para}
        if remapeados:
            self.set_novos_rotulos(remapeados)
        return de_para

    # Rótulos que os tópicos pré-fusão têm agora: os personalizados no
    # instante da fusão, com as edições feitas depois por cima (as
    # posições em que o rótulo pré-fusão difere do congelado na figura).
    def _rotulos_pre_fusao_em_vigor(self):
        rotulos = {
            int(t): str(r).split(" - ", 1)[-1]
            for t, r in (self.estado_pre_fusao or {}).get("rotulo_mapper", {}).items()
        }
        base = self._inicio_pre_fusao()
        for congelado, atual in zip(base, self.rotulos_pre_fusao or base, strict=False):
            if congelado == atual:
                continue
            numero, _, texto = str(atual).partition(" - ")
            try:
                rotulos[int(numero)] = texto
            except ValueError:
                continue
        rotulos.pop(-1, None)
        return rotulos

    # Zera tudo que só existe enquanto há uma fusão aplicada.
    def _limpar_estado_de_fusao(self):
        self.fusao_realizada = False
        self.fusao_manual = False
        self.estado_pre_fusao = None
        self.topicos_pre_fusao = None
        self.rotulos_pre_fusao = None
        self.rotulos_pre_fusao_base = None
        self.rotulos_pre_fusao_original = None
        self.rotulos_pre_fusao_mascara = None
        self.tamanhos_pre_fusao = None
        self.outliers_reduzidos_antes_da_fusao = False
        self.args_rede_topicos_originais = None

    # De-para por documento entre duas atribuições, ignorando o -1.
    @staticmethod
    def _de_para_por_documento(antes, depois):
        de_para = {}
        for a, d in zip(antes, depois, strict=False):
            if a != -1 and d != -1:
                de_para.setdefault(int(a), int(d))
        return de_para

    # Todos os tópicos de um grupo passam a ser o primeiro dele; os demais
    # documentos ficam onde estão.
    def _atribuicao_da_fusao(self, grupos):
        destino = {t: grupo[0] for grupo in grupos for t in grupo}
        return [destino.get(int(t), int(t)) for t in self.bertopic.topics_]

    # Grupos com ao menos 2 tópicos existentes, disjuntos, deixando ao
    # menos 2 tópicos no modelo. O -1 nunca entra num grupo.
    def _validar_grupos_da_fusao(self, grupos):
        grupos = [[int(t) for t in grupo] for grupo in grupos or []]
        if not grupos:
            raise coded(ValueError, "fusionNoGroups")
        if any(len(set(grupo)) < 2 for grupo in grupos):
            raise coded(ValueError, "fusionGroupTooSmall")
        todos = [t for grupo in grupos for t in grupo]
        if len(todos) != len(set(todos)):
            raise coded(ValueError, "fusionGroupsOverlap")
        atuais = {int(t) for t in self.bertopic.topics_ if t != -1}
        inexistentes = sorted(set(todos) - atuais)
        if inexistentes:
            raise coded(
                ValueError,
                "excludeTopicsNotFound",
                topics=[numero_de_exibicao(t) for t in inexistentes],
            )
        if len(atuais) - len(todos) + len(grupos) < 2:
            raise coded(ValueError, "fusionWouldLeaveOneTopic")
        return grupos

    ### PLOTS ###

    # Histograma

    # Formato do dicionário de rótulos: {tópicoID: 'rótulo'}
    def set_novos_rotulos(self, dicionario_rotulos):
        self.rotulo_mapper = (
            {k: f"{k} - {v}" for k, v in dicionario_rotulos.items()} if dicionario_rotulos else None
        )
        self.topicos_info = self.bertopic.get_topic_info()
        self.rotulos = self.bertopic.custom_labels_
        self._atualizar_rotulos_e_topicos_info()

    # Congela os rótulos do modelo inicial para o dendrograma pré-fusão.
    # Chamado no instante da fusão, quando ``self.rotulos`` ainda descreve
    # os tópicos originais: ``base`` guarda o texto exato que foi impresso
    # na figura Plotly capturada, e é o que permite trocar os rótulos
    # depois por substituição literal, sem refazer a figura.
    #
    # Os rótulos editáveis partem do Original, não do que foi impresso: com
    # uma máscara ativa na hora da fusão, a figura sai com os nomes dela, e
    # eles não podem virar rótulos do Original.
    def snapshot_rotulos_pre_fusao(self):
        self.rotulos_pre_fusao_base = list(self.rotulos or [])
        self.rotulos_pre_fusao_original = self._rotulos_sem_mascara()
        self.rotulos_pre_fusao = list(self.rotulos_pre_fusao_original)
        self.tamanhos_pre_fusao = dict(self.bertopic.topic_sizes_)
        self.topicos_pre_fusao = [int(t) for t in self.bertopic.topics_]
        self.outliers_reduzidos_antes_da_fusao = self.reduziu_outliers

    # Renomeia tópicos do modelo pré-fusão. Formato do dicionário:
    # {tópicoID: 'rótulo'}; dict vazio restaura todos os rótulos originais.
    #
    # Atualiza apenas os tópicos informados, em vez de tratar o dicionário
    # como o conjunto completo: o editor da Etapa 07 perde seu rascunho a
    # cada reload, e substituir em bloco apagaria silenciosamente os
    # rótulos dados numa sessão anterior.
    def set_rotulos_pre_fusao(self, dicionario_rotulos):
        if not self.rotulos_pre_fusao_base:
            raise coded(RuntimeError, "noPreFusionSnapshot")
        if not dicionario_rotulos:
            self.rotulos_pre_fusao = list(self._inicio_pre_fusao())
            return
        self.rotulos_pre_fusao = list(self.rotulos_pre_fusao or self._inicio_pre_fusao())
        posicoes = self._posicoes_rotulos_pre_fusao()
        for topico, rotulo in dicionario_rotulos.items():
            posicao = posicoes.get(int(topico))
            if posicao is not None:
                self.rotulos_pre_fusao[posicao] = f"{int(topico)} - {rotulo}"

    # Índice ``tópico -> posição`` na lista de rótulos pré-fusão, lido do
    # prefixo numérico que todo rótulo carrega ("3 - saúde - hospital").
    def _posicoes_rotulos_pre_fusao(self):
        posicoes = {}
        for posicao, rotulo in enumerate(self.rotulos_pre_fusao_base or []):
            prefixo = str(rotulo).split(" - ", 1)[0].strip()
            try:
                posicoes[int(prefixo)] = posicao
            except ValueError:
                continue
        return posicoes

    # Rótulos pré-fusão do Original no instante da fusão. Artefatos de
    # antes da separação entre Original e máscara só têm a lista impressa.
    def _inicio_pre_fusao(self):
        return self.rotulos_pre_fusao_original or self.rotulos_pre_fusao_base or []

    # Rótulos de cada tópico sem a máscara: os do Original onde ele nomeia,
    # os automáticos no resto. Mesma ordem de ``self.rotulos``.
    def _rotulos_sem_mascara(self):
        automaticos = self._gerar_rotulos_iatexto(
            n_palavras=7, prefixo=True, tamanho_palavra=None, separador=" - "
        )
        mapper = self.rotulo_mapper or {}
        unicos = sorted(set(self.bertopic.topics_))
        return [mapper.get(int(t)) or a for t, a in zip(unicos, automaticos, strict=False)]

    # Rótulos pré-fusão como a tela os mostra: os do Original com os da
    # máscara ativa por cima.
    def rotulos_pre_fusao_exibidos(self):
        rotulos = list(self.rotulos_pre_fusao or [])
        mascara = self.rotulos_pre_fusao_mascara or {}
        if not mascara:
            return rotulos
        posicoes = self._posicoes_rotulos_pre_fusao()
        for topico, rotulo in mascara.items():
            posicao = posicoes.get(int(topico))
            if posicao is not None and posicao < len(rotulos):
                rotulos[posicao] = f"{int(topico)} - {rotulo}"
        return rotulos

    # Põe a máscara ativa por cima do Original, sem tocar nele: o
    # ``rotulo_mapper`` e os rótulos pré-fusão continuam sendo só do
    # Original, e a máscara é uma camada que se troca inteira. Dicionários
    # vazios tiram a camada. Formato: {tópicoID: 'rótulo'}, sem o prefixo.
    def set_rotulos_da_mascara(self, topicos=None, pre_fusao=None):
        validos = {int(t) for t in self.bertopic.topics_}
        self.rotulos_mascara = {
            int(t): str(r) for t, r in (topicos or {}).items() if int(t) in validos
        } or None
        self.rotulos_pre_fusao_mascara = {int(t): str(r) for t, r in (pre_fusao or {}).items()} or None
        self.topicos_info = self.bertopic.get_topic_info()
        self._atualizar_rotulos_e_topicos_info()

    # Realoca os outliers pela regra do BERTopic (``reduce_outliers``,
    # estratégia ``embeddings``), no espaço original como no Top2Vec: cada
    # outlier vai para o centroide de maior cosseno V3 e é aceito se esse
    # cosseno for >= ``min_similaridade`` (o τ que o usuário escolhe no
    # histograma da Etapa 07). Documentos de tópicos excluídos pelo usuário
    # nunca são realocados: eles foram mandados para -1 de propósito.
    def reduzir_outliers_similaridade(self, min_similaridade):
        if self.reduziu_outliers:
            print("Outliers já foram reduzidos. Não é possível repetir o procedimento.")
            return
        topics = list(self.bertopic.topics_)
        if self.bertopic._outliers == 0:
            print("Não há outliers para reduzir")
            return
        outlier_ids = self._outliers_realocaveis()
        if not outlier_ids:
            print("Não há outliers para reduzir")
            return
        self.contagem_classificados_antes_reducao_outliers = (
            sum(1 for t in topics if t != -1),
            len(topics),
        )
        self.topicos_antes_reducao_outliers = [int(t) for t in topics]
        self.estado_na_reducao_outliers = self._estado_para_restaurar_outliers()
        destinos, melhores = self.destinos_dos_outliers(outlier_ids)
        novos_topicos = list(topics)
        for doc_id, destino, cos in zip(outlier_ids, destinos, melhores, strict=True):
            novos_topicos[doc_id] = int(destino) if cos >= min_similaridade else -1
        self._refit_com_topicos_manuais(novos_topicos)
        self.reduziu_outliers = True
        self.limiar_reducao_outliers = float(min_similaridade)

    # Índices dos outliers que a redução pode realocar (os de tópicos
    # excluídos ficam de fora).
    def _outliers_realocaveis(self):
        return [
            index
            for index, topic in enumerate(self.bertopic.topics_)
            if topic == -1 and index not in self.docs_excluidos_idx
        ]

    # Para cada documento de ``ids``, o tópico de centroide mais próximo e
    # o cosseno V3 até ele. Serve à redução e à prévia do histograma.
    def destinos_dos_outliers(self, ids):
        documentos = self.vetores_originais("doc_vectors")
        cossenos = geometria.cossenos(
            np.asarray(documentos[np.asarray(ids, dtype=int)]),
            self.media_documentos,
            self.centroides_topicos,
        )
        destinos = cossenos.argmax(axis=1)
        return destinos, cossenos[np.arange(len(ids)), destinos]

    # Valor inicial do τ: o p20 do cosseno V3 dos documentos classificados
    # ao centroide do próprio tópico, todos os tópicos juntos ("o outlier
    # entra se estiver ao menos tão perto do tópico quanto 80% dos
    # documentos já classificados"). Convenção, não derivação. None sem
    # documento classificado.
    def referencia_limiar_outliers(self, percentil=20):
        cossenos = self._cossenos_dos_membros()
        return None if cossenos is None else float(np.percentile(cossenos, percentil))

    # Os percentis 0 a 100 do mesmo cosseno: a prévia da realocação diz,
    # para qualquer τ, a fração dos classificados que ficam abaixo dele.
    # Lista vazia sem documento classificado.
    def quantis_dos_membros(self):
        cossenos = self._cossenos_dos_membros()
        if cossenos is None:
            return []
        return [float(q) for q in np.percentile(cossenos, np.arange(101))]

    # Cosseno V3 de cada documento classificado ao centroide do próprio
    # tópico; None sem documento classificado ou sem similaridades.
    def _cossenos_dos_membros(self):
        topicos = np.asarray(self.bertopic.topics_)
        membros = np.where(topicos != -1)[0]
        if membros.size == 0 or self.similaridades_textos_x_topicos is None:
            return None
        return self.similaridades_textos_x_topicos[membros, topicos[membros]]

    # O que não pode ter mudado desde a redução para ela ser desfeita: uma
    # fusão ou uma exclusão posterior partem da atribuição reduzida, e
    # voltar à de antes as deixaria apontando para documentos que já não
    # estão onde elas os encontraram.
    def _estado_para_restaurar_outliers(self):
        return (bool(self.fusao_realizada), len(self.rotulos_topicos_excluidos or ()))

    # Diz se a redução de outliers ainda pode ser desfeita.
    def pode_restaurar_outliers(self):
        return (
            bool(self.reduziu_outliers)
            and self.topicos_antes_reducao_outliers is not None
            and self.estado_na_reducao_outliers == self._estado_para_restaurar_outliers()
        )

    # Desfaz a redução de outliers, refitando a partir da atribuição de
    # antes dela. Os rótulos seguem o remapeamento do refit, como em
    # qualquer outro: os tópicos continuam os mesmos, só perdem os
    # documentos que tinham recebido.
    def restaurar_reducao_outliers(self):
        if not self.reduziu_outliers:
            raise coded(RuntimeError, "outliersNothingToRestore")
        if not self.pode_restaurar_outliers():
            raise coded(RuntimeError, "outliersRestoreBlocked")
        self._refit_com_topicos_manuais(self.topicos_antes_reducao_outliers)
        self.reduziu_outliers = False
        self.contagem_classificados_antes_reducao_outliers = None
        self.topicos_antes_reducao_outliers = None
        self.estado_na_reducao_outliers = None
        self.limiar_reducao_outliers = None

    # Documentos que a redução de outliers levou a cada tópico, na
    # numeração atual. Só existe enquanto a redução pode ser desfeita:
    # depois de uma fusão ou exclusão, a atribuição de antes fala de outra
    # numeração e a contagem misturaria tópicos.
    def realocados_por_topico(self):
        if not self.pode_restaurar_outliers():
            return {}
        antes = self.topicos_antes_reducao_outliers
        atual = [int(t) for t in self.bertopic.topics_]
        if len(antes) != len(atual):
            return {}
        contagem = {}
        for de, para in zip(antes, atual, strict=True):
            if de == -1 and para != -1:
                contagem[para] = contagem.get(para, 0) + 1
        return contagem

    # Exclui tópicos do modelo: os documentos dos tópicos escolhidos voltam
    # para o tópico -1 e o modelo é refitado a partir dessa atribuição.
    # Acumulativo — cada chamada exclui mais tópicos sobre o estado atual.
    # O snapshot da atribuição anterior à primeira exclusão é o que permite
    # ``restaurar_topicos_excluidos``.
    def excluir_topicos(self, topicos):
        alvos = {int(t) for t in topicos if int(t) != -1}
        if not alvos:
            raise coded(ValueError, "excludeNoValidTopic")
        atuais = {int(t) for t in self.bertopic.topics_ if t != -1}
        inexistentes = sorted(alvos - atuais)
        if inexistentes:
            raise coded(
                ValueError,
                "excludeTopicsNotFound",
                topics=[numero_de_exibicao(t) for t in inexistentes],
            )
        if not atuais - alvos:
            raise coded(RuntimeError, "excludeWouldEmptyModel")
        if self.topicos_lista_original is None:
            self.topicos_lista_original = list(self.bertopic.topics_)
            self.estado_refino_no_snapshot = (self.reduziu_outliers, self.fusao_realizada)
            self.rotulos_no_snapshot = {
                topico: rotulo.split(" - ", 1)[-1]
                for topico, rotulo in (self.rotulo_mapper or {}).items()
            }
        self.rotulos_topicos_excluidos = (
            *self.rotulos_topicos_excluidos,
            *self._descrever_topicos(alvos),
        )
        self.registro_topicos_excluidos = (
            *self.registro_topicos_excluidos,
            *self._registrar_exclusao(alvos),
        )
        self.docs_excluidos_idx = frozenset(self.docs_excluidos_idx) | {
            index for index, topic in enumerate(self.bertopic.topics_) if topic in alvos
        }
        novos_topicos = [-1 if topic in alvos else topic for topic in self.bertopic.topics_]
        self._refit_com_topicos_manuais(novos_topicos)

    # Desfaz todas as exclusões, refitando a partir do snapshot tirado
    # antes da primeira delas. Só é coerente enquanto nenhuma outra
    # operação destrutiva rodou depois do snapshot — uma fusão posterior
    # renumera e mescla os tópicos, e o snapshot deixaria de bater com o
    # modelo em memória.
    def restaurar_topicos_excluidos(self):
        if self.topicos_lista_original is None:
            raise coded(RuntimeError, "restoreNothingExcluded")
        if self.estado_refino_no_snapshot != (self.reduziu_outliers, self.fusao_realizada):
            raise coded(RuntimeError, "restoreBlocked")
        rotulos = self.rotulos_no_snapshot
        self._refit_com_topicos_manuais(self.topicos_lista_original)
        if rotulos:
            self.set_novos_rotulos(rotulos)
        self.rotulos_no_snapshot = None
        self.topicos_lista_original = None
        self.estado_refino_no_snapshot = None
        self.rotulos_topicos_excluidos = ()
        self.registro_topicos_excluidos = ()
        self.docs_excluidos_idx = frozenset()

    # Refita o BERTopic a partir de uma atribuição manual de tópicos e
    # reconstrói tudo que depende dela (info, centroides, similaridades,
    # vocabulário por tópico, χ²). Caminho compartilhado pela redução de
    # outliers, pela exclusão de tópicos e pela restauração.
    def _refit_com_topicos_manuais(self, novos_topicos):
        topicos_antes = list(self.bertopic.topics_)
        self.topicos_manuais = list(novos_topicos)
        fit_bertopic(self)
        build_topics_info(self)
        att_bertopic_embeddings(self)
        compute_centroides_topicos(self)
        compute_similaridades_topicos_x_topicos(self)
        compute_similaridades_textos_x_topicos(self)
        compute_similaridades_palavras_x_topicos(self)
        self._remapear_rotulos(topicos_antes, self.topicos_lista)
        self.chi2 = Chi2_IATexto(self.iatexto)
        self.set_topicos_iatexto()
        self._rotulos_pelo_chi2_se_escolhido()
        self.lda_comparativo = None

    # O BERTopic renumera os tópicos por frequência a cada fit
    # (``_sort_mappings_by_frequency``), então um ``rotulo_mapper`` montado
    # antes do refit apontaria para os tópicos errados. Pareia a atribuição
    # por documento antes/depois para descobrir o de-para e reescreve o
    # mapper; tópicos que viraram -1 no caminho perdem o rótulo. Precisa
    # rodar antes de ``set_topicos_iatexto``, que é quem lê o mapper. A
    # camada da máscara passa pelo mesmo de-para, para o refit não desenhar
    # os nomes dela sobre os tópicos errados antes de a API a repor.
    #
    # O de-para fica guardado em ``de_para_ultimo_refit`` mesmo quando não
    # há mapper a remapear: as máscaras de rótulos vivem em disco, fora do
    # modelo, e precisam da mesma correspondência para não apontarem para
    # tópicos alheios depois do refit.
    def _remapear_rotulos(self, topicos_antes, topicos_depois):
        de_para = {}
        for antes, depois in zip(topicos_antes, topicos_depois, strict=False):
            if antes != -1 and depois != -1:
                de_para.setdefault(int(antes), int(depois))
        self.de_para_ultimo_refit = de_para
        if self.rotulos_mascara:
            self.rotulos_mascara = {
                de_para[t]: r for t, r in self.rotulos_mascara.items() if t in de_para
            } or None
        if not self.rotulo_mapper:
            return
        remapeado = {
            de_para[topico]: f"{de_para[topico]} - {rotulo.split(' - ', 1)[-1]}"
            for topico, rotulo in self.rotulo_mapper.items()
            if topico in de_para
        }
        self.rotulo_mapper = remapeado or None

    # Registro dos tópicos que vão ser excluídos, lido antes do refit:
    # rótulo sem o prefixo, número de exibição, documentos, os termos do
    # rótulo e o momento ("antes" ou "depois" da fusão).
    def _registrar_exclusao(self, topicos):
        contagem = Counter(int(t) for t in self.bertopic.topics_)
        rotulos = dict(zip(sorted(topicos), self._descrever_topicos(topicos), strict=False))
        momento = "depois" if self.fusao_realizada else "antes"
        return tuple(
            {
                "numero": numero_de_exibicao(topico),
                "rotulo": str(rotulos.get(topico, "")).split(" - ", 1)[-1],
                "tamanho": int(contagem.get(topico, 0)),
                "termos": self._termos_do_topico(topico),
                "momento": momento,
            }
            for topico in sorted(topicos)
        )

    # Termos de um tópico na ordem do rótulo automático (``topicos_iatexto``,
    # indexado pelo id), ou os do BERTopic quando não há.
    def _termos_do_topico(self, topico, k=10):
        lista = getattr(self, "topicos_iatexto", None) or []
        if 0 <= topico < len(lista):
            return [str(par[0]) for par in lista[topico][:k]]
        return [str(p) for p, _ in (self.bertopic.get_topic(topico) or [])[:k]]

    # Rótulos atuais dos tópicos dados, para a UI listar o que foi excluído.
    def _descrever_topicos(self, topicos):
        offset = self.bertopic._outliers
        rotulos = self.rotulos or []
        return [
            rotulos[topico + offset]
            for topico in sorted(topicos)
            if 0 <= topico + offset < len(rotulos)
        ]
