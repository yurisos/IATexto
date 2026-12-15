from __future__ import annotations
import json
import re
from functools import lru_cache
from pathlib import Path
from typing import Any

# i18n do backend · lê os MESMOS catálogos JSON do frontend
# (``iatexto-frontend/src/i18n/locales/<lang>/<ns>.json``), para que o
# texto de tudo que o usuário vê more num lugar só. Em desenvolvimento a
# pasta é lida direto do monorepo; no executável empacotado o PyInstaller
# a copia para ``iatexto/i18n_locales`` (ver ``packaging/iatexto-api.spec``).
#
# Reproduz o subconjunto do i18next que os catálogos usam: chave
# ``"ns:caminho.da.chave"``, interpolação ``{{var}}``, plural por
# ``count`` com sufixos ``_one``/``_other`` (``_many`` quando existir) e
# queda para o pt quando a chave falta no idioma pedido.
#
# Erros que o usuário vê saem daqui com CÓDIGO (``coded``): a mensagem
# embutida na exceção é o texto pt (logs, testes) e o código viaja até o
# frontend, que a traduz no idioma da UI com o mesmo catálogo.
#
# Os idiomas vêm do registro ``locales/idiomas.json``, o mesmo da UI e do
# Electron: código, tag BCP-47 (``<html lang>``) e separadores numéricos.

DEFAULT_LANG = "pt"
_PLACEHOLDER = re.compile(r"\{\{\s*([\w.]+)\s*\}\}")


# Primeiro candidato existente: a cópia empacotada ao lado do módulo, e
# depois a pasta do frontend no monorepo.
def _locales_dir() -> Path:
    aqui = Path(__file__).resolve()
    candidatos = (
        aqui.with_name("i18n_locales"),
        aqui.parents[3] / "iatexto-frontend" / "src" / "i18n" / "locales",
    )
    for candidato in candidatos:
        if (candidato / DEFAULT_LANG).is_dir():
            return candidato
    raise FileNotFoundError(
        "Catálogos de tradução não encontrados em: " + ", ".join(str(c) for c in candidatos)
    )


# Entradas do registro de idiomas, na ordem do arquivo.
def _registro() -> list[dict]:
    return json.loads((_locales_dir() / "idiomas.json").read_text(encoding="utf-8"))


_IDIOMAS = _registro()
LANGS = tuple(i["codigo"] for i in _IDIOMAS)
HTML_LANG = {i["codigo"]: i["bcp47"] for i in _IDIOMAS}
_SEPARADORES = {i["codigo"]: (i["milhar"], i["decimal"]) for i in _IDIOMAS}


# Reduz qualquer rótulo de idioma ("en-US", "pt_BR", None) a um de LANGS.
def normalize_lang(lang: str | None) -> str:
    base = (lang or "").strip().lower().replace("_", "-").split("-")[0]
    return base if base in LANGS else DEFAULT_LANG


# Um namespace de um idioma, lido uma vez por processo.
@lru_cache(maxsize=64)
def _catalog(lang: str, ns: str) -> dict:
    caminho = _locales_dir() / lang / f"{ns}.json"
    if not caminho.is_file():
        return {}
    return json.loads(caminho.read_text(encoding="utf-8"))


# Valor em ``caminho.da.chave`` dentro do namespace, ou None.
def _lookup(lang: str, ns: str, path: str) -> Any:
    node: Any = _catalog(lang, ns)
    for parte in path.split("."):
        if not isinstance(node, dict) or parte not in node:
            return None
        node = node[parte]
    return node


# Categoria plural CLDR dos idiomas do app (a mesma que o
# ``Intl.PluralRules`` devolve ao i18next). No francês, a parte inteira 0
# ou 1 já é singular ("1,5 terme"), inclusive com decimais.
def _plural_category(lang: str, count: Any) -> str:
    try:
        n = float(count)
    except (TypeError, ValueError):
        return "other"
    inteiro = n.is_integer()
    if lang == "pt":
        return "one" if inteiro and int(n) in (0, 1) else "other"
    if lang == "fr" and int(abs(n)) in (0, 1):
        return "one"
    if lang in ("es", "fr") and inteiro and n != 0 and int(n) % 1_000_000 == 0:
        return "many"
    return "one" if n == 1 else "other"


# Texto cru da chave num idioma, escolhendo a forma plural quando há ``count``.
def _resolve(lang: str, ns: str, path: str, params: dict) -> str | None:
    if "count" in params:
        categoria = _plural_category(lang, params["count"])
        for sufixo in (categoria, "other"):
            valor = _lookup(lang, ns, f"{path}_{sufixo}")
            if isinstance(valor, str):
                return valor
    valor = _lookup(lang, ns, path)
    return valor if isinstance(valor, str) else None


# Troca cada ``{{var}}`` pelo parâmetro; placeholder sem valor fica intacto.
def _interpolate(texto: str, params: dict) -> str:
    return _PLACEHOLDER.sub(
        lambda m: str(params[m.group(1)]) if m.group(1) in params else m.group(0), texto
    )


# Texto traduzido de ``"ns:caminho"``. Cai no pt e, por fim, na própria
# chave · nunca levanta, para que um texto faltando não derrube um export.
def tr(lang: str | None, key: str, /, **params: Any) -> str:
    ns, _, path = key.partition(":")
    idioma = normalize_lang(lang)
    for candidato in dict.fromkeys((idioma, DEFAULT_LANG)):
        texto = _resolve(candidato, ns, path, params)
        if texto is not None:
            return _interpolate(texto, params)
    return key


# Inteiro com separador de milhar do idioma (1.234 / 1,234).
def fmt_int(lang: str | None, valor: Any) -> str:
    milhar, _ = _SEPARADORES[normalize_lang(lang)]
    return f"{int(valor):,}".replace(",", milhar)


# Número com ``casas`` decimais e os separadores do idioma. ``casas=None``
# mantém os dígitos do valor como vieram (0.001 continua 0,001) e só troca
# o separador decimal.
def fmt_num(lang: str | None, valor: Any, casas: int | None = 2) -> str:
    milhar, decimal = _SEPARADORES[normalize_lang(lang)]
    if casas is None:
        return str(valor).replace(".", decimal)
    bruto = f"{float(valor):,.{casas}f}"
    return bruto.replace(",", "\0").replace(".", decimal).replace("\0", milhar)


# Duração legível: "45,2 s", "2 min 05 s", "1 h 03 min". Em etapas longas
# a contagem só em segundos chega às centenas e fica difícil de ler.
def fmt_duracao(lang: str | None, segundos: float) -> str:
    if round(segundos, 1) < 60:
        return f"{fmt_num(lang, segundos, 1)} s"
    total = round(segundos)
    horas, resto = divmod(total, 3600)
    minutos, segs = divmod(resto, 60)
    if horas:
        return f"{horas} h {minutos:02d} min"
    return f"{minutos} min {segs:02d} s"


# Lista legível no idioma: "a, b e c" / "a, b and c" / "a, b y c".
def fmt_list(lang: str | None, itens: list[str]) -> str:
    itens = [str(i) for i in itens]
    if len(itens) <= 1:
        return "".join(itens)
    conector = tr(lang, "exports:listAnd")
    return f"{', '.join(itens[:-1])} {conector} {itens[-1]}"


# Parâmetro de erro em forma que atravessa JSON e interpola igual nos dois lados.
def _param_jsonavel(valor: Any) -> Any:
    if valor is None or isinstance(valor, (bool, int, float, str)):
        return valor
    if isinstance(valor, (list, tuple, set)):
        return ", ".join(str(v) for v in valor)
    return str(valor)


# Exceção de ``exc_type`` que carrega um código de ``errors.json``. A
# mensagem é o texto pt; o frontend traduz pelo código.
def coded(exc_type: type[BaseException], code: str, /, **params: Any) -> BaseException:
    limpos = {k: _param_jsonavel(v) for k, v in params.items()}
    exc = exc_type(tr(DEFAULT_LANG, f"errors:{code}", **limpos))
    exc.i18n_code = code
    exc.i18n_params = limpos
    return exc


# Aviso com código (mesmo formato do ``detail`` de erro), para listas de
# avisos que a tela exibe.
def coded_message(code: str, /, **params: Any) -> dict:
    limpos = {k: _param_jsonavel(v) for k, v in params.items()}
    return {"code": code, "params": limpos, "message": tr(DEFAULT_LANG, f"errors:{code}", **limpos)}


# ``detail`` de uma resposta de erro: objeto com código quando a exceção
# foi criada por ``coded``, texto cru nos demais casos.
def error_detail(exc: BaseException) -> str | dict:
    code = getattr(exc, "i18n_code", None)
    if code is None:
        return str(exc)
    return {"code": code, "params": getattr(exc, "i18n_params", {}), "message": str(exc)}


__all__ = [
    "DEFAULT_LANG",
    "HTML_LANG",
    "LANGS",
    "coded",
    "coded_message",
    "error_detail",
    "fmt_int",
    "fmt_list",
    "fmt_num",
    "normalize_lang",
    "tr",
]
