from __future__ import annotations
import json
from datetime import UTC, datetime
from pathlib import Path
from typing import Any
from iatexto._logging import get_logger
from iatexto.api.internal.workspace import _atomic_write_json, pasta_do_usuario
from iatexto.i18n import coded

# Máscaras de rótulos — conjuntos nomeados de rótulos alternativos para a
# mesma análise, gravados na pasta do projeto.
#
# O rótulo personalizado de tópico já existia, mas formava um conjunto
# só: quem queria a mesma análise nomeada de duas maneiras (dois idiomas,
# dois sistemas de categorização, duas dimensões do fenômeno) tinha de
# sobrescrever o que tinha. Uma máscara é esse conjunto, com nome.
#
# Quatro escopos, com chaves de natureza diferente:
#
#     topics       número interno do tópico no modelo atual
#     pre_fusion   número interno do tópico no modelo anterior à fusão
#     vocabulary   termo canônico
#     metadata     "coluna|valor original" (o valor ORIGINAL, não o
#                  rótulo curto de ``metadata_labels``, que muda quando o
#                  encurtamento muda)
#
# Escopos de rótulo fora de ``topics`` e ``pre_fusion`` são lidos,
# gravados e preservados aqui, para que um CSV traduzido fora do app não
# perca nada.
#
# Formato — ``masks.json`` na raiz da pasta do projeto:
#
#     {"schema_version": 1,
#      "active": "Inglês",
#      "masks": {"Inglês": {"created_at": "...", "stale": false,
#                           "topics": {"0": "Health"},
#                           "pre_fusion": {}, "vocabulary": {},
#                           "metadata": {}}}}
#
# Um arquivo só, e não um por máscara como em ``network_layouts``: o
# volume é pequeno e trocar a máscara ativa é uma escrita sobre o
# conjunto, que precisa ser atômica.
#
# ``active`` ausente ou ``null`` significa ``Original`` — os rótulos
# canônicos que o modelo gera sozinho. ``Original`` não é uma máscara
# gravada: é a ausência de máscara, e por isso é imutável e impossível de
# excluir. A ordem de inserção do dict é a ordem das subabas na tela.
#
# Nada aqui toca o modelo. Aplicar uma máscara é chamar
# ``set_novos_rotulos`` com o escopo ``topics``, o que é reversível por
# construção (ver ``mixins/topics.py``): rótulo personalizado nunca foi
# destrutivo, e é isso que torna a troca de máscara barata.
#
# ``stale`` marca a máscara cujas chaves de tópico podem ter deixado de
# valer — um ``/run`` renumera os tópicos, e é por isso que o diário de
# refino é limpo nesse momento. Aqui a máscara NÃO é apagada: traduzir
# quarenta tópicos é trabalho humano caro, e a marca deixa o usuário
# revisar em vez de perder tudo.

log = get_logger(__name__)

MASKS_FILENAME = "masks.json"
SCHEMA_VERSION = 1

# Nome reservado da ausência de máscara. Nunca é gravado em disco.
ORIGINAL = "Original"

# Escopos aceitos, na ordem em que a tela os apresenta.
ESCOPOS = ("topics", "pre_fusion", "vocabulary", "metadata")

# Tetos. Uma máscara é uma etiqueta por tópico ou termo, não um texto.
MAX_MASCARAS = 20
MAX_TAMANHO_NOME = 60
MAX_TAMANHO_ROTULO = 200

# Teto da CHAVE, que é outra coisa: o nome da máscara é escolhido pelo
# usuário, mas a chave descreve o que está sendo rotulado e vem pronta da
# análise. A de metadado é ``"coluna original|valor original"`` e passa de
# 60 caracteres com facilidade; cortá-la pelo teto do nome gravava uma
# chave que o lookup da exibição nunca mais encontrava, e o rótulo sumia
# sem erro nenhum.
MAX_TAMANHO_CHAVE = 300
MAX_ENTRADAS_POR_ESCOPO = 5000


# Documento vazio — a forma devolvida quando não há arquivo.
def _vazio() -> dict[str, Any]:
    return {
        "schema_version": SCHEMA_VERSION,
        "active": None,
        "masks": {},
        "exclusion_snapshot": {},
        "fusion_snapshot": {},
    }


# Caminho do arquivo de máscaras de um projeto.
def _caminho(raiz: Path) -> Path:
    return pasta_do_usuario(raiz) / MASKS_FILENAME


# Nome de máscara utilizável: texto não vazio, dentro do teto e diferente
# do reservado.
def normalizar_nome(nome: Any) -> str:
    limpo = str(nome or "").strip()[:MAX_TAMANHO_NOME]
    if not limpo:
        raise coded(ValueError, "maskNameEmpty")
    if limpo.casefold() == ORIGINAL.casefold():
        raise coded(ValueError, "maskNameReserved", name=ORIGINAL)
    return limpo


# Mantém só pares chave→rótulo de texto, dentro dos tetos.
def _normalizar_escopo(rotulos: Any) -> dict[str, str]:
    if not isinstance(rotulos, dict):
        return {}
    validos = {
        str(chave)[:MAX_TAMANHO_CHAVE]: valor.strip()[:MAX_TAMANHO_ROTULO]
        for chave, valor in rotulos.items()
        if isinstance(valor, str) and valor.strip()
    }
    return dict(list(validos.items())[:MAX_ENTRADAS_POR_ESCOPO])


# Máscara normalizada, com os quatro escopos sempre presentes.
def _normalizar_mascara(mascara: Any) -> dict[str, Any]:
    mascara = mascara if isinstance(mascara, dict) else {}
    saida: dict[str, Any] = {
        "created_at": str(mascara.get("created_at") or _agora()),
        "stale": bool(mascara.get("stale", False)),
    }
    for escopo in ESCOPOS:
        saida[escopo] = _normalizar_escopo(mascara.get(escopo))
    return saida


# Documento normalizado: máscaras válidas no teto de quantidade e uma
# ativa que exista de fato.
def _normalizar(doc: Any) -> dict[str, Any]:
    doc = doc if isinstance(doc, dict) else {}
    brutas = doc.get("masks")
    mascaras: dict[str, Any] = {}
    if isinstance(brutas, dict):
        for nome, mascara in list(brutas.items())[:MAX_MASCARAS]:
            try:
                mascaras[normalizar_nome(nome)] = _normalizar_mascara(mascara)
            except ValueError:
                continue
    ativa = doc.get("active")
    ativa = ativa if isinstance(ativa, str) and ativa in mascaras else None
    fusao = doc.get("fusion_snapshot")
    fusao = fusao if isinstance(fusao, dict) else {}
    return {
        "schema_version": SCHEMA_VERSION,
        "active": ativa,
        "masks": mascaras,
        "exclusion_snapshot": _normalizar_snapshot(doc.get("exclusion_snapshot"), mascaras),
        "fusion_snapshot": (
            {"exclusion_snapshot": _normalizar_snapshot(fusao.get("exclusion_snapshot"), mascaras)}
            if fusao
            else {}
        ),
    }


# Snapshot de rótulos de tópico por máscara, só das máscaras que existem.
def _normalizar_snapshot(bruto: Any, mascaras: dict[str, Any]) -> dict[str, Any]:
    return {
        nome: _normalizar_escopo(rotulos)
        for nome, rotulos in (bruto.items() if isinstance(bruto, dict) else [])
        if nome in mascaras
    }


def _agora() -> str:
    return datetime.now(UTC).isoformat()


# Conjunto de máscaras do projeto; arquivo ausente ou ilegível vira
# conjunto vazio, que equivale a trabalhar em ``Original``.
def ler(raiz: Path) -> dict[str, Any]:
    caminho = _caminho(raiz)
    if not caminho.is_file():
        return _vazio()
    try:
        with caminho.open(encoding="utf-8") as f:
            return _normalizar(json.load(f))
    except (OSError, ValueError) as exc:
        log.warning("Arquivo de máscaras ilegível em %s (%s); ignorado.", caminho, exc)
        return _vazio()


# Substitui o conjunto inteiro. Conjunto vazio apaga o arquivo.
def gravar(raiz: Path, doc: Any) -> dict[str, Any]:
    normalizado = _normalizar(doc)
    caminho = _caminho(raiz)
    if not normalizado["masks"]:
        caminho.unlink(missing_ok=True)
        return normalizado
    _atomic_write_json(caminho, normalizado)
    return normalizado


# Nome da máscara ativa, ou None quando o projeto está em ``Original``.
def nome_ativo(raiz: Path) -> str | None:
    return ler(raiz)["active"]


# Máscara pelo nome, com erro nomeado quando ela não existe.
def _exigir(doc: dict[str, Any], nome: str) -> dict[str, Any]:
    mascara = doc["masks"].get(nome)
    if mascara is None:
        raise coded(ValueError, "maskNotFound", name=nome)
    return mascara


# Rótulos de um escopo da máscara indicada — ou dict vazio em
# ``Original``, que é o que devolve os canônicos do modelo.
def rotulos(raiz: Path, escopo: str, nome: str | None = None) -> dict[str, str]:
    if escopo not in ESCOPOS:
        raise coded(ValueError, "maskScopeUnknown", scope=escopo)
    doc = ler(raiz)
    alvo = nome if nome is not None else doc["active"]
    if alvo is None:
        return {}
    return dict(_exigir(doc, alvo)[escopo])


# Mesmos rótulos, com a chave convertida para int — a forma que
# ``set_novos_rotulos`` e ``set_rotulos_pre_fusao`` esperam.
def rotulos_de_topico(raiz: Path, escopo: str, nome: str | None = None) -> dict[int, str]:
    saida: dict[int, str] = {}
    for chave, valor in rotulos(raiz, escopo, nome).items():
        try:
            saida[int(chave)] = valor
        except (TypeError, ValueError):
            continue
    return saida


# Cria uma máscara, opcionalmente copiando os rótulos de outra.
#
# Por padrão a nova máscara nasce ativa. ``ativar`` falso é o caminho da
# Etapa 07, onde abrir uma máscara para editar não troca o que os
# resultados exibem.
def criar(raiz: Path, nome: str, *, origem: str | None = None, ativar: bool = True) -> dict[str, Any]:
    doc = ler(raiz)
    limpo = normalizar_nome(nome)
    if limpo in doc["masks"]:
        raise coded(ValueError, "maskNameTaken", name=limpo)
    if len(doc["masks"]) >= MAX_MASCARAS:
        raise coded(ValueError, "maskLimitReached", limit=MAX_MASCARAS)
    nova = _normalizar_mascara(None)
    if origem is not None:
        base = _exigir(doc, origem)
        for escopo in ESCOPOS:
            nova[escopo] = dict(base[escopo])
    doc["masks"][limpo] = nova
    if ativar:
        doc["active"] = limpo
    return gravar(raiz, doc)


# Renomeia preservando a posição na ordem das subabas.
def renomear(raiz: Path, nome: str, novo_nome: str) -> dict[str, Any]:
    doc = ler(raiz)
    _exigir(doc, nome)
    limpo = normalizar_nome(novo_nome)
    if limpo != nome and limpo in doc["masks"]:
        raise coded(ValueError, "maskNameTaken", name=limpo)
    doc["masks"] = {(limpo if k == nome else k): v for k, v in doc["masks"].items()}
    if doc["active"] == nome:
        doc["active"] = limpo
    return gravar(raiz, doc)


# Exclui a máscara; excluir a ativa devolve o projeto a ``Original``.
def excluir(raiz: Path, nome: str) -> dict[str, Any]:
    doc = ler(raiz)
    _exigir(doc, nome)
    del doc["masks"][nome]
    if doc["active"] == nome:
        doc["active"] = None
    return gravar(raiz, doc)


# Define a máscara ativa. ``None`` (ou ``Original``) volta aos canônicos.
def definir_ativa(raiz: Path, nome: str | None) -> dict[str, Any]:
    doc = ler(raiz)
    if nome is None or nome.strip().casefold() == ORIGINAL.casefold():
        doc["active"] = None
        return gravar(raiz, doc)
    _exigir(doc, nome)
    doc["active"] = nome
    return gravar(raiz, doc)


# Substitui um escopo inteiro da máscara e tira a marca de defasagem —
# gravar rótulos é justamente a revisão que a marca pedia.
def gravar_escopo(raiz: Path, nome: str, escopo: str, novos: Any) -> dict[str, Any]:
    if escopo not in ESCOPOS:
        raise coded(ValueError, "maskScopeUnknown", scope=escopo)
    doc = ler(raiz)
    mascara = _exigir(doc, nome)
    mascara[escopo] = _normalizar_escopo(novos)
    mascara["stale"] = False
    return gravar(raiz, doc)


# Grava ou apaga (rótulo vazio) uma chave do escopo, sem tocar nas outras
# nem na marca de defasagem. Quem renomeia um tópico na Etapa 08 revisou
# aquele tópico, não a máscara, por isso a máscara defasada recusa a
# escrita em vez de dar a revisão por feita.
def gravar_rotulo(raiz: Path, nome: str, escopo: str, chave: str, rotulo: str) -> dict[str, Any]:
    if escopo not in ESCOPOS:
        raise coded(ValueError, "maskScopeUnknown", scope=escopo)
    doc = ler(raiz)
    mascara = _exigir(doc, nome)
    if mascara["stale"]:
        raise coded(RuntimeError, "maskStaleNoWrite", name=nome)
    atuais = dict(mascara[escopo])
    if rotulo.strip():
        atuais[str(chave)] = rotulo
    else:
        atuais.pop(str(chave), None)
    mascara[escopo] = _normalizar_escopo(atuais)
    return gravar(raiz, doc)


# Reescreve as chaves de tópico de TODAS as máscaras segundo o de-para de
# um refit que renumerou os tópicos.
#
# Todas, e não só a ativa, porque as máscaras compartilham o mesmo espaço
# de chaves: o número do tópico é do modelo, não da máscara. Deixar as
# inativas para depois seria adiar a corrupção até a próxima troca.
#
# Tópico que sumiu no refit (virou outlier) não está no de-para, e o
# rótulo dele é descartado — é o mesmo destino que o ``rotulo_mapper`` do
# modelo dá, e manter a chave antiga a faria colidir com outro tópico.
#
# Só o escopo ``topics`` muda. ``pre_fusion`` descreve o modelo anterior à
# fusão, que o refit não toca; vocabulário e metadados têm chaves estáveis.
def remapear_topicos(raiz: Path, de_para: dict[int, int]) -> None:
    doc = ler(raiz)
    if not doc["masks"] or not de_para:
        return
    traducao = {str(antes): str(depois) for antes, depois in de_para.items()}
    for mascara in doc["masks"].values():
        mascara["topics"] = {
            traducao[chave]: rotulo
            for chave, rotulo in mascara["topics"].items()
            if chave in traducao
        }
    gravar(raiz, doc)


# Move os rótulos de tópico de todas as máscaras para o escopo pré-fusão.
#
# A fusão mescla N tópicos em um: não existe de-para, e o próprio modelo
# joga fora o ``rotulo_mapper`` nessa hora (``fundir_topicos``). Mas o
# trabalho não se perde — os tópicos que foram nomeados continuam
# existindo no dendrograma pré-fusão da Etapa 08, que é exatamente o que o
# escopo ``pre_fusion`` endereça. Os tópicos novos, fundidos, nascem sem
# rótulo porque são tópicos novos.
#
# Sem efeito quando a máscara já tem rótulos pré-fusão: a fusão é one-shot
# e uma segunda chamada só poderia sobrescrever o que a primeira gravou.
def mover_para_pre_fusao(raiz: Path) -> None:
    doc = ler(raiz)
    if not doc["masks"]:
        return
    tocou = False
    for mascara in doc["masks"].values():
        if mascara["topics"] and not mascara["pre_fusion"]:
            mascara["pre_fusion"] = mascara["topics"]
            mascara["topics"] = {}
            tocou = True
    if tocou:
        gravar(raiz, doc)


# Guarda os rótulos de tópico de todas as máscaras antes da primeira
# exclusão.
#
# Existe porque a exclusão é a única operação reversível que descarta
# chave: o tópico excluído sai do de-para, e ``remapear_topicos`` larga o
# rótulo dele. Restaurar devolvia o tópico com nome automático, e o
# trabalho de nomeá-lo tinha sumido — o modelo fazia o mesmo com o
# ``rotulo_mapper``, então isso é anterior às máscaras.
#
# Só a PRIMEIRA exclusão guarda, como o ``topicos_lista_original`` do
# modelo: a segunda exclusão acontece sobre um estado que o snapshot já
# descreve.
def guardar_snapshot_de_exclusao(raiz: Path) -> None:
    doc = ler(raiz)
    if not doc["masks"] or doc["exclusion_snapshot"]:
        return
    doc["exclusion_snapshot"] = {
        nome: dict(mascara["topics"]) for nome, mascara in doc["masks"].items()
    }
    gravar(raiz, doc)


# Devolve os rótulos de tópico guardados e esvazia o snapshot.
#
# A restauração refita a partir da atribuição pré-exclusão, então a
# numeração volta a ser exatamente a do snapshot — é o que torna a
# devolução direta, sem de-para.
def restaurar_snapshot_de_exclusao(raiz: Path) -> None:
    doc = ler(raiz)
    snapshot = doc["exclusion_snapshot"]
    if not snapshot:
        return
    for nome, mascara in doc["masks"].items():
        if nome in snapshot:
            mascara["topics"] = dict(snapshot[nome])
    doc["exclusion_snapshot"] = {}
    gravar(raiz, doc)


# Descarta o snapshot. Chamado por toda operação que o modelo também
# recusa restaurar depois (fusão, redução de outliers e ``/run``): ali o
# snapshot deixou de descrever uma numeração alcançável.
def descartar_snapshot_de_exclusao(raiz: Path) -> None:
    doc = ler(raiz)
    if not doc["exclusion_snapshot"]:
        return
    doc["exclusion_snapshot"] = {}
    gravar(raiz, doc)


# Guarda, no instante da fusão, o que desfazê-la precisa devolver e que a
# própria fusão descarta: o snapshot de exclusão. Os rótulos de tópico não
# entram aqui porque já sobrevivem no escopo ``pre_fusion``.
def guardar_snapshot_de_fusao(raiz: Path) -> None:
    doc = ler(raiz)
    if not doc["masks"]:
        return
    doc["fusion_snapshot"] = {"exclusion_snapshot": dict(doc["exclusion_snapshot"])}
    gravar(raiz, doc)


# Desfaz a fusão nas máscaras: o escopo ``pre_fusion`` volta a ser o de
# tópicos, com as chaves traduzidas pelo de-para do refit que restaurou o
# modelo, e o snapshot de exclusão da época volta a valer. Os rótulos dos
# tópicos fundidos se perdem: aqueles tópicos deixaram de existir.
def desfazer_fusao(raiz: Path, de_para: dict[int, int]) -> None:
    doc = ler(raiz)
    if not doc["masks"]:
        return
    traducao = {str(antes): str(depois) for antes, depois in (de_para or {}).items()}
    for mascara in doc["masks"].values():
        mascara["topics"] = {
            traducao.get(chave, chave): rotulo for chave, rotulo in mascara["pre_fusion"].items()
        }
        mascara["pre_fusion"] = {}
    doc["exclusion_snapshot"] = dict((doc["fusion_snapshot"] or {}).get("exclusion_snapshot") or {})
    doc["fusion_snapshot"] = {}
    gravar(raiz, doc)


# Descarta o snapshot da fusão. Chamado no ``/run``, que destrói o modelo
# em que a fusão poderia ser desfeita.
def descartar_snapshot_de_fusao(raiz: Path) -> None:
    doc = ler(raiz)
    if not doc["fusion_snapshot"]:
        return
    doc["fusion_snapshot"] = {}
    gravar(raiz, doc)


# Marca toda máscara com rótulos de tópico como defasada.
#
# Chamada quando o stage ``model`` é invalidado: um ``/run`` renumera os
# tópicos, e as chaves gravadas podem ter passado a apontar para outro
# tópico. Vocabulário e metadados não sofrem — as chaves deles são
# estáveis —, então uma máscara só desses escopos não é marcada.
def marcar_defasadas(raiz: Path) -> None:
    doc = ler(raiz)
    if not doc["masks"]:
        return
    tocou = False
    for mascara in doc["masks"].values():
        if (mascara["topics"] or mascara["pre_fusion"]) and not mascara["stale"]:
            mascara["stale"] = True
            tocou = True
    if tocou:
        gravar(raiz, doc)


# Quantos rótulos a máscara preenche em cada escopo, para o indicador de
# cobertura da tela.
def cobertura(mascara: dict[str, Any]) -> dict[str, int]:
    return {escopo: len(mascara.get(escopo) or {}) for escopo in ESCOPOS}


# Arquivo de máscaras do projeto, para o pacote leve.
def arquivos_de_mascara(raiz: Path) -> list[Path]:
    caminho = _caminho(raiz)
    return [caminho] if caminho.is_file() else []


__all__ = [
    "ESCOPOS",
    "MASKS_FILENAME",
    "MAX_MASCARAS",
    "ORIGINAL",
    "arquivos_de_mascara",
    "cobertura",
    "criar",
    "definir_ativa",
    "descartar_snapshot_de_exclusao",
    "descartar_snapshot_de_fusao",
    "desfazer_fusao",
    "excluir",
    "gravar",
    "gravar_escopo",
    "guardar_snapshot_de_exclusao",
    "guardar_snapshot_de_fusao",
    "ler",
    "marcar_defasadas",
    "mover_para_pre_fusao",
    "nome_ativo",
    "normalizar_nome",
    "remapear_topicos",
    "renomear",
    "restaurar_snapshot_de_exclusao",
    "rotulos",
    "rotulos_de_topico",
]
