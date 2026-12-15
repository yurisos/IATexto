from __future__ import annotations
import numpy as np
import scipy.sparse as sp

# Substep 5e — Extrai as palavras mais relevantes de cada tópico.
#
# Para cada tópico, calcula duas listas:
#   - N-TF-IDF: o TF-IDF médio do termo nos documentos do tópico (× IDF
#     entre tópicos, com ``ponderar_idf``), dividido pelo maior do tópico;
#   - N-Simi: o cosseno V3 entre o vetor do termo e o centroide do tópico
#     (``similaridades_palavras_x_topicos``, step5d), na escala absoluta.
#
# As duas vão para ``modelo.topicos_iatexto`` e
# ``modelo.topicos_similaridades``, consumidas downstream pelo relatório,
# pelas redes e pelos escores dos documentos. Depois chama
# ``modelo._atualizar_rotulos_e_topicos_info()`` (``TopicsMixin``), que
# regenera os rótulos textuais.
#
# ``palavras_tfidf_medio`` aplica o critério do N-TF-IDF a um recorte
# qualquer de documentos: as junções do dendrograma (a união dos tópicos
# fundidos) e os pontos da série temporal (o tópico num período).
# ``escores_ntfidf`` (o escore sem a divisão) serve também ao tamanho das
# nuvens.
#
# Vocabulário característico dos tópicos: candidatos, pisos e pesos.

MIN_PALAVRAS_RECORRENTES = 5

# Degraus de recorrência do N-Simi: fração dos documentos do tópico em
# que o termo precisa estar (``>``), do mais exigente ao mais permissivo.
# Depois deles vem o piso n >= 2.
DEGRAUS_NSIMI = (0.10, 0.05, 0.01)

# Piso de exibição do N-Simi: um termo que entra na lista nunca aparece
# como 0,00.
PISO_NSIMI = 0.01


# Candidatos do N-TF-IDF num recorte de documentos: os termos em ao menos
# 2 documentos dele. É o mesmo piso local do χ² (MIN_N_CHI2 em chi2.py):
# palavra de um documento só descreve o documento, não o recorte. A média
# sobre os documentos já penaliza o termo raro, então não há degraus
# relativos (o top-10 sai idêntico com ou sem eles). Recorte minúsculo:
# se o piso não rende ``MIN_PALAVRAS_RECORRENTES`` termos (ou o
# ``top_n``, se menor), entram os de ocorrência única e o teto baixa para
# esse número, porque dez termos de um documento só descreveriam o recorte
# por acaso. Devolve os índices do vocabulário e o teto efetivo.
def _vocabulario_recorrente(modelo, idx_docs, top_n):
    bow_recorte = np.asarray(modelo.iatexto.bow.ohe_vectors[idx_docs, :].sum(axis=0)).ravel()
    idx_vocabulario = np.flatnonzero(bow_recorte > 1)
    minimo = min(top_n, MIN_PALAVRAS_RECORRENTES)
    if idx_vocabulario.size < minimo:
        return np.flatnonzero(bow_recorte > 0), minimo
    return idx_vocabulario, top_n


# IDF entre tópicos, pela fórmula do c-TF-IDF do BERTopic (Grootendorst,
# 2022): ``log(1 + A/f)``, com A = média de ocorrências por tópico e f =
# ocorrências do termo somadas em todos os tópicos, sobre o vocabulário
# inteiro. Só entram os documentos dos tópicos: a classe −1 (outliers e
# excluídos) não é um tópico. Termo ausente de todos os tópicos fica
# com peso 0 (nunca chega a uma lista). Vetor na ordem do vocabulário do
# BoW, memoizado na sessão para os recortes que não são tópicos
# (dendrograma, série temporal); ``extract_topicos_iatexto`` o descarta a
# cada partição nova.
def idf_entre_topicos(modelo):
    if getattr(modelo, "_idf_entre_topicos_cache", None) is not None:
        return modelo._idf_entre_topicos_cache
    topicos = np.asarray(modelo.topicos_lista)
    nos_topicos = np.flatnonzero(topicos != -1)
    contagens = sp.csr_matrix(modelo.iatexto.bow.count_vectors)[nos_topicos]
    f = np.asarray(contagens.sum(axis=0), dtype=float).ravel()
    n_topicos = max(len(set(topicos[nos_topicos].tolist())), 1)
    media = f.sum() / n_topicos
    idf = np.zeros_like(f)
    presentes = f > 0
    idf[presentes] = np.log1p(media / f[presentes])
    modelo._idf_entre_topicos_cache = idf
    return idf


# N-TF-IDF bruto dos termos ``idx_vocabulario`` num recorte: o TF-IDF
# médio nos documentos dele, multiplicado pelo IDF entre tópicos quando o
# modelo pede a ponderação. Sem reescala: a nuvem o usa como proporção.
def escores_ntfidf(modelo, idx_docs, idx_vocabulario):
    bow = modelo.iatexto.bow
    tfidf_medio = np.asarray(
        bow.tfidf_vectors[idx_docs, :][:, idx_vocabulario].mean(axis=0)
    ).ravel()
    if modelo.iatexto.kwargs_modelo["ponderar_idf"]:
        tfidf_medio = tfidf_medio * idf_entre_topicos(modelo)[idx_vocabulario]
    return tfidf_medio


# N-TF-IDF do recorte sobre o vocabulário selecionado, dividido pelo maior
# (normalização pelo máximo; Salton e Buckley, 1988): zero continua zero e
# as proporções ficam ("0,3" = 30% do peso do termo mais característico).
# Devolve as ``top_n`` palavras com o escore arredondado.
def _ranking_tfidf_medio(modelo, idx_docs, idx_vocabulario, top_n):
    tfidf_medio = escores_ntfidf(modelo, idx_docs, idx_vocabulario)
    maximo = tfidf_medio.max() if tfidf_medio.size else 0
    if maximo > 0:
        tfidf_medio = tfidf_medio / maximo
    indices = np.argsort(tfidf_medio, kind="stable")[::-1][:top_n]
    vocabulario = modelo.iatexto.bow.vocabulario
    return [(vocabulario[idx_vocabulario[i]], round(float(tfidf_medio[i]), 3)) for i in indices]


# As ``top_n`` palavras de um recorte de documentos (índices de linha do
# BoW) pelo critério do N-TF-IDF. Lista vazia para recorte vazio.
def palavras_tfidf_medio(modelo, idx_docs, top_n):
    if len(idx_docs) == 0:
        return []
    idx_vocabulario, top_n_efetivo = _vocabulario_recorrente(modelo, idx_docs, top_n)
    if idx_vocabulario.size == 0:
        return []
    return _ranking_tfidf_medio(modelo, idx_docs, idx_vocabulario, top_n_efetivo)


# Linha de ``similaridades_palavras_x_topicos`` de cada termo do BoW, ou
# −1 quando o termo não tem vetor (no Doc2Vec, os abaixo do ``min_count``
# do encoder). Nos outros modelos as linhas são o próprio BoW.
def linhas_dos_vetores_de_palavra(modelo):
    vocabulario = modelo.iatexto.bow.vocabulario
    if modelo.iatexto.nome_modelo != "Doc2Vec":
        return np.arange(len(vocabulario))
    posicao = {p: i for i, p in enumerate(modelo.embeddings_instance.vocabulario_modelo)}
    return np.array([posicao.get(p, -1) for p in vocabulario])


# Escada do N-Simi na leitura "completar": entram primeiro os termos
# em mais de 10% dos documentos do tópico, pelo cosseno; se faltam vagas
# para o ``top_n``, completam-se com os de mais de 5%, depois 1%, depois
# n >= 2, sem tirar os já escolhidos. O cosseno não sabe a frequência: sem
# a escada, o SBERT punha termos de um documento só no topo. Só contam os
# cossenos positivos: termo que não é mais próximo do tópico do que do
# típico do corpus não o caracteriza. Recorte minúsculo: se
# nem assim chega a ``MIN_PALAVRAS_RECORRENTES`` (ou ao ``top_n``), os de
# ocorrência única completam até esse número. Devolve os índices do BoW
# escolhidos.
def _escada_nsimi(contagens, cossenos, tamanho, top_n):
    positivos = cossenos > 0
    limites = [max(int(tamanho * p), 1) for p in DEGRAUS_NSIMI] + [1]
    escolhidos: list[int] = []
    for limite in limites:
        degrau = np.flatnonzero(positivos & (contagens > limite))
        novos = [
            i for i in degrau[np.argsort(-cossenos[degrau], kind="stable")] if i not in escolhidos
        ]
        escolhidos.extend(novos[: top_n - len(escolhidos)])
        if len(escolhidos) >= top_n:
            return escolhidos
    minimo = min(top_n, MIN_PALAVRAS_RECORRENTES)
    if len(escolhidos) < minimo:
        unicos = np.flatnonzero(positivos & (contagens == 1))
        escolhidos.extend(
            unicos[np.argsort(-cossenos[unicos], kind="stable")][: minimo - len(escolhidos)]
        )
    return escolhidos


# Lista do N-Simi de um tópico: os termos da escada, do maior cosseno V3
# ao menor, com o piso de exibição. Lista vazia quando nenhum termo tem
# afinidade positiva (ou vetor).
def _ranking_simi(modelo, idx_no_topico, cossenos_topico, top_n):
    contagens = np.asarray(modelo.iatexto.bow.ohe_vectors[idx_no_topico, :].sum(axis=0)).ravel()
    escolhidos = _escada_nsimi(contagens, cossenos_topico, len(idx_no_topico), top_n)
    escolhidos = sorted(escolhidos, key=lambda i: -cossenos_topico[i])
    vocabulario = modelo.iatexto.bow.vocabulario
    return [
        (vocabulario[i], round(max(float(cossenos_topico[i]), PISO_NSIMI), 3)) for i in escolhidos
    ]


# Cosseno V3 de cada termo do BoW com o centroide do ``topico``; termo sem
# vetor fica com 0 (nunca entra).
def _cossenos_do_topico(modelo, topico, linhas):
    coluna = np.asarray(modelo.similaridades_palavras_x_topicos[:, topico], dtype=float)
    cossenos = np.zeros(len(linhas))
    tem_vetor = linhas >= 0
    cossenos[tem_vetor] = coluna[linhas[tem_vetor]]
    return cossenos


def extract_topicos_iatexto(modelo, top_n=None):
    if top_n is None:
        top_n = modelo.top_n_words
    n_topicos = modelo.similaridades_palavras_x_topicos.shape[1]
    linhas = linhas_dos_vetores_de_palavra(modelo)
    modelo._idf_entre_topicos_cache = None

    topicos_similaridades = {}
    topicos_tfidf = {}
    for topico in range(n_topicos):
        idx_no_topico = modelo._get_indices_textos_no_topico(topico)
        topicos_tfidf[topico] = palavras_tfidf_medio(modelo, idx_no_topico, top_n)
        if len(idx_no_topico) == 0:
            topicos_similaridades[topico] = []
            continue
        topicos_similaridades[topico] = _ranking_simi(
            modelo, idx_no_topico, _cossenos_do_topico(modelo, topico, linhas), top_n
        )

    modelo.topicos_iatexto = topicos_tfidf
    modelo.topicos_similaridades = topicos_similaridades
    modelo._atualizar_rotulos_e_topicos_info()
