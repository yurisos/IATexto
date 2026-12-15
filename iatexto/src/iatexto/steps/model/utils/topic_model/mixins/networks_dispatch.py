from __future__ import annotations
import numpy as np
from iatexto.steps.model.utils.topic_model.networks import get_args_rede_palavras
from iatexto.steps.model.utils.topic_model.networks.words import matrizes_fatiadas

# Wrappers em torno dos builders de rede em :mod:`iatexto.redes`.


# Mix-in para o wrapper ``carregar_rede_palavras``.
class RedesDispatchMixin:
    # Vocabulário que a rede de palavras do corpus pode usar e a contagem de
    # cada termo (N, documentos com o termo: a contagem do nó e a do
    # top-N), alinhados. No Doc2Vec, só os termos com vetor.
    def vocabulario_da_rede_palavras(self) -> tuple[np.ndarray, np.ndarray]:
        bow = self.iatexto.bow
        contagens = np.ravel(np.asarray(bow.ohe_vectors.sum(axis=0)))
        if self.iatexto.nome_modelo != "Doc2Vec":
            return np.array(bow.vocabulario), contagens
        posicao = {palavra: i for i, palavra in enumerate(bow.vocabulario)}
        com_vetor = [p for p in self.embeddings_instance.vocabulario_modelo if p in posicao]
        return np.array(com_vetor), np.array([contagens[posicao[p]] for p in com_vetor])

    # Matrizes da rede de palavras do corpus (``MatrizesRede``) para a
    # janela pedida, sobre ``termos`` (o escopo já recortado por quem chama:
    # vocabulário do modelo e top-N). O cache guarda as do maior escopo já
    # pedido na janela e fatia as menores (``matrizes_fatiadas``).
    def carregar_rede_palavras(self, janela_contexto=None, termos=()):
        termos = list(termos)
        vocabulario, contagens = self.vocabulario_da_rede_palavras()
        posicao = {palavra: i for i, palavra in enumerate(vocabulario)}
        contagens_dos_termos = np.array([contagens[posicao[t]] for t in termos])
        return matrizes_fatiadas(
            self,
            "corpus",
            janela_contexto,
            termos,
            lambda: get_args_rede_palavras(
                iatexto=self.iatexto,
                vocabulario=np.array(termos),
                counts_vocabulario=contagens_dos_termos,
                corpus=self.iatexto.corpus.processado,
                count_tokens_processado=self.iatexto.bow.ohe_vectors.sum(axis=0),
                janela_contexto=janela_contexto,
                top_n_words=len(termos),
            ),
        )
