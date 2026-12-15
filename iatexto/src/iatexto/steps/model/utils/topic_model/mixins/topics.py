from __future__ import annotations
import numpy as np
from iatexto.steps.model.utils.coherence import FONTES

# Extração de tópicos (chi², vocabulário IATexto, recálculo de escores).

# Coluna de escore, atributo que guarda o vocabulário do tópico e se os
# pesos daquele critério já saem normalizados de step5e.
FONTES_DE_ESCORE = (
    ("N-TF-IDF", "topicos_iatexto", True),
    ("N-Simi", "topicos_similaridades", True),
    ("Chi2", "topicos_chi2", False),
)
# Escore combinado, que ordena todas as consultas de texto da Etapa 08 (Resultados).
COLUNA_ESCORE = "Escore"
# Termos do rótulo automático de cada tópico (o relatório o declara).
TERMOS_POR_ROTULO = 7


# Mix-in para ``set_topicos_chi2``, ``set_topicos_iatexto``, ``set_escores_topicos``, ``_atualizar_rotulos_e_topicos_info``.
class TopicsMixin:
    def set_topicos_chi2(self):
        if not self.chi2.load_from_disk():
            self.chi2.set_resultados()
        palavras_topicos_chi2 = [
            ", ".join([token for token, _ in self.topicos_chi2[topico] if token != ""])
            for topico in self.topicos_chi2
        ]
        if self.bertopic._outliers:
            palavras_topicos_chi2[0] = "N/A"
        self.topicos_info["Chi2"] = palavras_topicos_chi2

    # Delegador para o substep file topicos_iatexto.
    def set_topicos_iatexto(self, top_n=None):
        from iatexto.steps.model.topicos_iatexto import extract_topicos_iatexto

        extract_topicos_iatexto(self, top_n=top_n)

    # Vetores de peso dos três critérios do tópico, já numa escala comum.
    def _get_vetores_de_peso(self, idx_topico):
        return {
            coluna: self._get_vetor_pesos(
                self._get_pesos_normalizados(
                    (getattr(self, atributo, None) or {}).get(idx_topico, []), ja_normalizado
                )
            )
            for coluna, atributo, ja_normalizado in FONTES_DE_ESCORE
        }

    # Representatividade de cada texto no seu tópico: uma coluna por
    # critério e a média delas, que é a chave de ordenação. Cada critério
    # é dividido pelo maior do tópico antes de entrar na média: os três
    # ficam com o mesmo teto, e a escala própria de cada um (o N-Simi não
    # chega a 1) se cancela. A divisão iguala o teto, não o espalhamento:
    # o critério que separa pouco os documentos mexe menos na ordem, e isso
    # é leitura real dos dados, não desequilíbrio a corrigir. Em troca, o
    # teto da média deixa de ser garantido — e passa a significar
    # convergência: só marca 1 o texto que for o topo dos três ao mesmo tempo.
    def set_escores_topicos(self):
        if self.topicos_chi2 is None:
            self.set_topicos_chi2()
        df_documentos = self.iatexto.df_documentos
        for idx_topico in self.topicos_iatexto:
            idx_no_topico = self._get_indices_textos_no_topico(idx_topico)
            if not idx_no_topico:
                continue
            por_criterio = {
                coluna: self._escalar_escores_topico(
                    self._get_escores_brutos_topico(idx_no_topico, vetor)
                )
                for coluna, vetor in self._get_vetores_de_peso(idx_topico).items()
            }
            for coluna, escalados in por_criterio.items():
                df_documentos.loc[idx_no_topico, coluna] = escalados
            df_documentos.loc[idx_no_topico, COLUNA_ESCORE] = np.round(
                np.mean(list(por_criterio.values()), axis=0), 3
            )

    # Rótulos em vigor por tópico, com o prefixo "N - ": os do Original
    # (``rotulo_mapper``) e, por cima, os da máscara ativa. Vazio quando
    # nenhum dos dois nomeia tópico algum.
    def _mapa_de_rotulos(self):
        mapa = dict(self.rotulo_mapper or {})
        for topico, rotulo in (getattr(self, "rotulos_mascara", None) or {}).items():
            mapa[int(topico)] = f"{int(topico)} - {rotulo}"
        return mapa

    # Regera os rótulos automáticos e aplica os em vigor. A lista vai
    # inteira ao BERTopic: com um dicionário parcial ele toma como base os
    # rótulos da chamada anterior, e o nome que uma máscara deu a um tópico
    # sobrevivia à troca para outra que não o nomeia.
    def _atualizar_rotulos_e_topicos_info(self):
        self.rotulos = self._gerar_rotulos_iatexto(
            n_palavras=TERMOS_POR_ROTULO, prefixo=True, tamanho_palavra=None, separador=" - "
        )
        self.rotulos_longos = self._gerar_rotulos_iatexto(
            n_palavras=10, prefixo=True, tamanho_palavra=10, separador=" - "
        )
        mapa = self._mapa_de_rotulos()
        if mapa:
            unicos = sorted(set(self.bertopic.topics_))
            self.bertopic.set_topic_labels(
                [mapa.get(int(t)) or padrao for t, padrao in zip(unicos, self.rotulos, strict=False)]
            )
            self.topicos_info["Nome"] = self.bertopic.custom_labels_
            self.rotulos = self.bertopic.custom_labels_
        else:
            self.bertopic.set_topic_labels(self.rotulos)
            self.topicos_info["Nome"] = self.rotulos

        palavras_topicos_iatexto = [
            ", ".join([token for token, _ in self.topicos_iatexto[topico] if token != ""])
            for topico in self.topicos_iatexto
        ]

        palavras_topicos_bertopic = [
            ", ".join([token for token, _ in self.topicos_bertopic[topico] if token != ""])
            for topico in self.topicos_bertopic
        ]

        palavras_topicos_similaridades = [
            ", ".join([token for token, _ in self.topicos_similaridades[topico] if token != ""])
            for topico in self.topicos_similaridades
        ]

        if self.bertopic._outliers:
            palavras_topicos_iatexto = ["N/A", *palavras_topicos_iatexto]
            palavras_topicos_bertopic[0] = "N/A"
            palavras_topicos_similaridades = ["N/A", *palavras_topicos_similaridades]

        self.topicos_info["IATexto"] = palavras_topicos_iatexto
        self.topicos_info["BERTopic"] = palavras_topicos_bertopic
        self.topicos_info["Similaridades"] = palavras_topicos_similaridades

        self.topicos_info = self.topicos_info.drop(
            columns=["Representative_Docs", "Representation", "Name", "CustomName"]
        ).rename(columns={"Topic": "Tópico", "Count": "N"})

        # Mapper de porcentagem de tópicos
        self.topico_porcentagem_mapper = {}
        total_count = self.docs_classificados_count
        for t, n in zip(self.topicos_info["Tópico"], self.topicos_info["N"], strict=True):
            if t != -1:
                self.topico_porcentagem_mapper[t] = round((n / total_count) * 100, 2)

    # Troca o vocabulário dos rótulos automáticos e os regenera, sem
    # re-modelar: as quatro listas já existem (o χ² é calculado aqui na
    # primeira vez). Rótulos do Original e da máscara seguem por cima.
    def aplicar_fonte_rotulos(self, fonte):
        if fonte not in FONTES:
            raise ValueError(f"Fonte de rótulos desconhecida: {fonte!r}")
        self.fonte_rotulos = fonte
        if fonte == "chi2" and self.topicos_chi2 is None:
            self.set_topicos_chi2()
        self.topicos_info = self.bertopic.get_topic_info()
        self._atualizar_rotulos_e_topicos_info()

    # Depois de um fit ou refit o χ² volta a ``None`` (o anterior descrevia
    # outra partição) e os rótulos saem pelo recuo ao N-TF-IDF; com o χ²
    # escolhido, calcula-o agora e regenera os rótulos. O reset do χ² vem
    # antes de ``set_topicos_iatexto`` para os rótulos nunca lerem o χ² de
    # tópicos com outra numeração.
    def _rotulos_pelo_chi2_se_escolhido(self):
        if getattr(self, "fonte_rotulos", None) == "chi2":
            self.aplicar_fonte_rotulos("chi2")

    # Lista de termos de cada tópico (sem o -1) de onde saem os rótulos
    # automáticos, na ordem de ``topicos_iatexto``. Tópico sem termo na
    # fonte escolhida (χ² sem palavra significativa, ou ainda não
    # calculado num refit) recua para o N-TF-IDF; os números desses
    # tópicos ficam em ``topicos_com_recuo_rotulo`` para o relato.
    def _vocabulario_dos_rotulos(self):
        fonte = getattr(self, "fonte_rotulos", None) or "ntfidf"
        escolhida = getattr(self, FONTES.get(fonte, "topicos_iatexto"), None) or {}
        vocabulario, recuo = {}, []
        for topico, padrao in self.topicos_iatexto.items():
            termos = [(p, w) for p, w in (escolhida.get(topico) or []) if p]
            if not termos:
                termos = padrao
                if fonte != "ntfidf":
                    recuo.append(int(topico))
            vocabulario[topico] = termos
        self.topicos_com_recuo_rotulo = recuo
        return vocabulario

    # Função inspirada em generate_topic_labels do BERTopic, adaptada ao IATexto
    def _gerar_rotulos_iatexto(
        self,
        n_palavras=5,
        prefixo=True,
        tamanho_palavra=None,
        separador=" - ",
    ):
        topicos_iatexto = self._vocabulario_dos_rotulos()
        topic_labels = []
        for topico in topicos_iatexto:
            words = [word for word, _ in topicos_iatexto[topico]]
            if tamanho_palavra:
                words = [word[:tamanho_palavra] for word in words][:n_palavras]
            else:
                words = list(words)[:n_palavras]
            if prefixo:
                topic_label = f"{topico}{separador}" + separador.join(words)
            else:
                topic_label = separador.join(words)
            topic_labels.append(topic_label)
        if self.bertopic._outliers:
            outlier_label = f"-1{separador}Outliers" if prefixo else "Outliers"
            topic_labels = [outlier_label, *topic_labels]
        return topic_labels
