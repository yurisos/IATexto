from __future__ import annotations
from collections import Counter
from functools import lru_cache
from typing import Any
from iatexto._logging import get_logger
from iatexto.termos import e_emoji

# Cobertura de emojis pelo tokenizador do encoder.
#
# Com "Emojis como conteúdo" ligada, o encoder da Etapa 05 lê os emojis do
# texto. Um tokenizador que não conhece um emoji o troca pelo símbolo
# desconhecido (``unk_token_id``): todos os desconhecidos viram o MESMO
# símbolo, e o modelo não distingue 🤬 de 🤮. A medida é exata e barata:
# cada forma de emoji do vocabulário passa uma vez pelo tokenizador, e a
# proporção é a das OCORRÊNCIAS. Não afirma nada sobre a qualidade do
# vetor de quem é reconhecido.
#
# Só lê o tokenizador já baixado (``local_files_only``): o aviso não pode
# disparar um download de centenas de MB. Modelo ainda não baixado devolve
# ``None``, e a tela não mostra aviso. Tokenizador sem símbolo desconhecido
# (BPE em bytes, como o do Qwen3) reconhece tudo.

log = get_logger(__name__)

_MAX_EXEMPLOS = 5


# Tokenizador do modelo, só do disco. ``None`` quando não está baixado. O
# nome curto (``paraphrase-multilingual-MiniLM-L12-v2``) é procurado também
# sob ``sentence-transformers/``, como o ``SentenceTransformer`` faz.
@lru_cache(maxsize=4)
def _tokenizador(nome_modelo: str):
    from transformers import AutoTokenizer

    nomes = [nome_modelo]
    if "/" not in nome_modelo:
        nomes.append(f"sentence-transformers/{nome_modelo}")
    for nome in nomes:
        try:
            return AutoTokenizer.from_pretrained(nome, local_files_only=True)
        except Exception as exc:
            log.info("tokenizador de %s indisponível sem rede: %s", nome, exc)
    return None


# Ocorrências de cada forma de emoji no vocabulário da Etapa 03.
def _ocorrencias_de_emoji(dict_formas_associadas: dict | None) -> Counter:
    contagem: Counter = Counter()
    for formas in (dict_formas_associadas or {}).values():
        for forma, n in formas.items():
            if e_emoji(forma):
                contagem[forma] += int(n)
    return contagem


# Se ``forma`` vira o símbolo desconhecido no tokenizador.
def _desconhecida(tokenizador, forma: str) -> bool:
    ids = tokenizador(forma, add_special_tokens=False)["input_ids"]
    return tokenizador.unk_token_id in ids


# A cobertura para ``nome_modelo``, ou ``None`` quando não há o que medir
# (sem emojis, modelo não baixado, abordagem que não usa tokenizador).
def cobertura_de_emojis(
    nome_modelo: str, dict_formas_associadas: dict | None
) -> dict[str, Any] | None:
    if not nome_modelo or nome_modelo == "Doc2Vec" or nome_modelo.startswith("LSA_"):
        return None
    ocorrencias = _ocorrencias_de_emoji(dict_formas_associadas)
    total = sum(ocorrencias.values())
    if not total:
        return None
    tokenizador = _tokenizador(nome_modelo)
    if tokenizador is None:
        return None
    desconhecidas = Counter()
    if tokenizador.unk_token_id is not None:
        desconhecidas = Counter(
            {forma: n for forma, n in ocorrencias.items() if _desconhecida(tokenizador, forma)}
        )
    n_desconhecidas = sum(desconhecidas.values())
    return {
        "model": nome_modelo,
        "occurrences": total,
        "forms": len(ocorrencias),
        "unknown_occurrences": n_desconhecidas,
        "unknown_forms": len(desconhecidas),
        "unknown_share": n_desconhecidas / total,
        "examples": [forma for forma, _ in desconhecidas.most_common(_MAX_EXEMPLOS)],
    }
