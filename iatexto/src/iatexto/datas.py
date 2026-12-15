import re
import unicodedata
from dataclasses import dataclass
from datetime import date
import numpy as np
import pandas as pd

# Leitura das datas da coluna temporal por um catálogo fechado de formatos.
# Sem inferência livre: o que nenhum formato lê fica fora e é contado. Cada
# formato é uma ou mais regex com grupos nomeados (dia, mês, ano, nome do
# mês, hora...), montadas em ``Timestamp`` aqui mesmo, sem o parser do
# pandas, que completa o ano faltante com o ano 1 e só conhece nomes de mês
# em inglês. O fuso escrito no valor é ignorado: vale a hora local, como
# está escrita.

ANO_FICTICIO = 2000

_MESES = {
    1: ("jan", "janeiro", "january", "ene", "enero"),
    2: ("fev", "fevereiro", "feb", "february", "febrero"),
    3: ("mar", "marco", "march", "marzo"),
    4: ("abr", "abril", "apr", "april"),
    5: ("mai", "maio", "may", "mayo"),
    6: ("jun", "junho", "june", "junio"),
    7: ("jul", "julho", "july", "julio"),
    8: ("ago", "agosto", "aug", "august"),
    9: ("set", "setembro", "sep", "sept", "september", "septiembre", "setiembre"),
    10: ("out", "outubro", "oct", "october", "octubre"),
    11: ("nov", "novembro", "november", "noviembre"),
    12: ("dez", "dezembro", "dec", "december", "dic", "diciembre"),
}
_NUMERO_DO_MES = {nome: n for n, nomes in _MESES.items() for nome in nomes}

_D = r"(?P<d>\d{1,2})"
_M = r"(?P<m>\d{1,2})"
_Y4 = r"(?P<y>\d{4})"
_Y2 = r"(?P<yy>\d{2})"
_MES = r"(?P<mes>[^\W\d_]{3,10})\.?"
_SEP = r"[-/.]"
_SEP_SEM_ANO = r"[-/]"
_DE = r"(?:\s*de\s+|\s*[-/.,]?\s*)"
_SEMANA = r"(?:[^\W\d_]{3,13}\.?,?\s+)?"
_FUSO = r"(?:\s*(?:z|utc|gmt|[+-]\d{2}(?::?\d{2})?))?"
_HORA = (
    r"(?:(?:[ T]+|\s*,\s*)(?P<H>\d{1,2}):(?P<Mi>\d{2})"
    r"(?::(?P<S>\d{2})(?:[.,](?P<f>\d{1,9}))?)?"
    r"\s*(?P<p>[ap]\.?\s?m\.?)?" + _FUSO + r")?"
)
_TRI = r"(?P<q>[1-4])"


# Um formato do catálogo. ``ordem`` marca os pares ambíguos dia/mês
# ("dm") e mês/dia ("md"); ``automatico`` falso deixa o formato só no
# seletor da Etapa 08; ``tipo`` diz se é lido por regex ou é número.
@dataclass(frozen=True)
class FormatoDeData:
    id: str
    padroes: tuple = ()
    sem_ano: bool = False
    automatico: bool = True
    ordem: str | None = None
    tipo: str = "regex"


# Compila os padrões de um formato, inteiros e sem diferença de caixa.
def _formato(id_: str, *padroes: str, **kw) -> FormatoDeData:
    compilados = tuple(re.compile(p, re.IGNORECASE) for p in padroes)
    return FormatoDeData(id=id_, padroes=compilados, **kw)


CATALOGO: tuple[FormatoDeData, ...] = (
    _formato("aaaa-mm-dd", _Y4 + _SEP + _M + _SEP + _D + _HORA),
    _formato("aaaammdd", r"(?P<y>\d{4})(?P<m>\d{2})(?P<d>\d{2})"),
    _formato("dd/mm/aaaa", _D + _SEP + _M + _SEP + _Y4 + _HORA, ordem="dm"),
    _formato("mm/dd/aaaa", _M + _SEP + _D + _SEP + _Y4 + _HORA, ordem="md"),
    _formato("dd/mm/aa", _D + _SEP + _M + _SEP + _Y2 + _HORA, ordem="dm"),
    _formato("mm/dd/aa", _M + _SEP + _D + _SEP + _Y2 + _HORA, ordem="md"),
    _formato(
        "dd mes aaaa",
        _SEMANA + _D + _DE + _MES + _DE + "(?:" + _Y4 + "|" + _Y2 + ")" + _HORA,
    ),
    _formato(
        "mes dd aaaa",
        _SEMANA + _MES + r"\s*" + _D + r"(?:st|nd|rd|th)?,?\s+" + _Y4 + _HORA,
        _SEMANA
        + _MES
        + r"\s+"
        + _D
        + r"\s+(?P<H>\d{1,2}):(?P<Mi>\d{2}):(?P<S>\d{2})"
        + _FUSO
        + r"\s+"
        + _Y4,
    ),
    _formato("aaaa-mm", _Y4 + _SEP + _M),
    _formato("mm/aaaa", _M + _SEP + _Y4),
    _formato("mes aaaa", _MES + _DE + _Y4),
    _formato("aaaa", _Y4),
    _formato(
        "trimestre",
        _Y4 + r"\s*[-/ ]?\s*[qt]" + _TRI,
        r"[qt]" + _TRI + r"\s*[-/ ]?\s*" + _Y4,
    ),
    _formato("dd/mm", _D + _SEP_SEM_ANO + _M, sem_ano=True, ordem="dm"),
    _formato("mm/dd", _M + _SEP_SEM_ANO + _D, sem_ano=True, ordem="md"),
    _formato("dd mes", _D + _DE + _MES, sem_ano=True),
    _formato("mes dd", _MES + r"\s*" + _D, sem_ano=True),
    FormatoDeData(id="unix", automatico=False, tipo="unix"),
    FormatoDeData(id="excel", automatico=False, tipo="excel"),
)
POR_ID = {f.id: f for f in CATALOGO}
_PAR_AMBIGUO = {
    "dd/mm/aaaa": "mm/dd/aaaa",
    "mm/dd/aaaa": "dd/mm/aaaa",
    "dd/mm/aa": "mm/dd/aa",
    "mm/dd/aa": "dd/mm/aa",
    "dd/mm": "mm/dd",
    "mm/dd": "dd/mm",
}
_AMOSTRA_DA_DETECCAO = 5000
_EXEMPLOS_NAO_LIDOS = 3


# Os valores como texto aparado, com vazio e nulo como ``NaN``. Data que
# já chega como data (célula do Excel) vira ISO; número inteiro guardado
# como float (``2020.0``) perde o ``.0``. Coluna só de textos vai pelo
# caminho vetorizado; as outras, valor a valor.
def como_texto(valores: pd.Series) -> pd.Series:
    if pd.api.types.infer_dtype(valores, skipna=True) in ("string", "empty"):
        texto = valores.astype(object).str.strip()
        return texto.where(texto.str.len() > 0, np.nan).astype(object)
    return pd.Series([_valor_como_texto(v) for v in valores], index=valores.index, dtype=object)


# Um valor como texto, ou ``NaN`` se vazio.
def _valor_como_texto(v):
    if v is None or (not isinstance(v, str) and pd.isna(v)):
        return np.nan
    if isinstance(v, pd.Timestamp | date):
        return pd.Timestamp(v).isoformat(sep=" ")
    if isinstance(v, float) and v.is_integer():
        return str(int(v))
    texto = str(v).strip()
    return texto or np.nan


# Mês por nome, sem caixa, acento nem ponto final; ``NaN`` se não é mês.
def _numero_do_mes(nome) -> float:
    if not isinstance(nome, str):
        return np.nan
    base = unicodedata.normalize("NFKD", nome.lower().rstrip("."))
    base = "".join(c for c in base if not unicodedata.combining(c))
    return float(_NUMERO_DO_MES.get(base, np.nan))


# Ano de 2 dígitos no século 2000, salvo se passar do ano corrente.
def _ano_de_dois_digitos(yy: pd.Series) -> pd.Series:
    ano = 2000 + yy
    return ano.where(ano <= date.today().year, ano - 100)


# Um grupo capturado como número; ``NaN`` se o padrão não tem o grupo.
def _num(capturas: pd.DataFrame, nome: str) -> pd.Series:
    if nome not in capturas:
        return pd.Series(np.nan, index=capturas.index)
    return pd.to_numeric(capturas[nome], errors="coerce")


# O ano: de 4 dígitos (menor que 1000 é data vazia, como ``0001-01-01``),
# de 2 dígitos, ou o fictício nos formatos sem ano.
def _ano(capturas: pd.DataFrame, formato: FormatoDeData) -> pd.Series:
    if formato.sem_ano:
        return pd.Series(float(ANO_FICTICIO), index=capturas.index)
    ano = _num(capturas, "y").where(lambda y: y >= 1000)
    if "yy" in capturas:
        ano = ano.fillna(_ano_de_dois_digitos(_num(capturas, "yy")))
    return ano


# O mês: por número, por nome ou pelo trimestre; 1 quando o formato não
# tem mês (só o ano).
def _mes(capturas: pd.DataFrame) -> pd.Series:
    if "mes" in capturas:
        return capturas["mes"].map(_numero_do_mes)
    if "q" in capturas:
        return (_num(capturas, "q") - 1) * 3 + 1
    if "m" in capturas:
        return _num(capturas, "m")
    return pd.Series(1.0, index=capturas.index)


# As partes de cada data capturada, nos nomes que o ``pd.to_datetime``
# monta. Sem dia, o dia 1; sem hora, meia-noite.
def _partes(capturas: pd.DataFrame, formato: FormatoDeData) -> pd.DataFrame:
    dia = _num(capturas, "d") if "d" in capturas else pd.Series(1.0, index=capturas.index)
    return pd.DataFrame(
        {
            "year": _ano(capturas, formato),
            "month": _mes(capturas),
            "day": dia,
            "hour": _hora_24(_num(capturas, "H").fillna(0), capturas.get("p")),
            "minute": _num(capturas, "Mi").fillna(0),
            "second": _num(capturas, "S").fillna(0),
            "us": _microssegundos(capturas.get("f"), capturas.index),
        },
        index=capturas.index,
    )


# Hora em 24 h. Com AM/PM, a hora escrita tem de estar entre 1 e 12.
def _hora_24(hora: pd.Series, ampm) -> pd.Series:
    if ampm is None:
        return hora
    tem = ampm.notna()
    pm = ampm.fillna("").str.lower().str.startswith("p").astype(int)
    invalida = tem & ((hora < 1) | (hora > 12))
    return hora.where(~tem, hora % 12 + 12 * pm).where(~invalida)


# Frações de segundo em microssegundos (até 6 dígitos).
def _microssegundos(fracao, indice) -> pd.Series:
    if fracao is None:
        return pd.Series(0.0, index=indice)
    return pd.to_numeric(fracao.fillna("0").str[:6].str.ljust(6, "0"), errors="coerce")


# Monta os ``Timestamp`` das partes; data impossível vira ``NaT``.
def _montar(partes: pd.DataFrame) -> pd.Series:
    validas = partes.notna().all(axis=1)
    validas &= partes["month"].between(1, 12) & partes["day"].between(1, 31)
    validas &= partes["hour"].between(0, 23) & partes["minute"].between(0, 59)
    validas &= partes["second"].between(0, 60)
    saida = pd.Series(pd.NaT, index=partes.index, dtype="datetime64[us]")
    if not validas.any():
        return saida
    lidas = pd.to_datetime(partes.loc[validas].astype("int64"), errors="coerce")
    saida.loc[validas] = lidas.astype("datetime64[us]")
    return saida


# Lê textos distintos por um formato de regex: cada valor pelo primeiro
# padrão que o casa por inteiro.
def _ler_por_regex(textos: pd.Series, formato: FormatoDeData) -> pd.Series:
    saida = pd.Series(pd.NaT, index=textos.index, dtype="datetime64[us]")
    restantes = textos
    for padrao in formato.padroes:
        if restantes.empty:
            break
        capturas = restantes.str.extract("^(?:" + padrao.pattern + ")$", flags=re.IGNORECASE)
        casou = capturas.notna().any(axis=1)
        if casou.any():
            saida.loc[casou[casou].index] = _montar(_partes(capturas.loc[casou], formato))
        restantes = restantes.loc[~casou]
    return saida


# Lê números: segundos ou milissegundos desde 1970 (Unix, UTC), ou dias
# desde 30/12/1899 (número de série do Excel). Fora de 1970-2100 não lê.
def _ler_numero(textos: pd.Series, formato: FormatoDeData) -> pd.Series:
    num = pd.to_numeric(textos, errors="coerce")
    if formato.tipo == "unix":
        em_ms = num.abs() >= 1e11
        lidas = pd.to_datetime(num.where(~em_ms), unit="s", errors="coerce")
        lidas = lidas.where(~em_ms, pd.to_datetime(num.where(em_ms), unit="ms", errors="coerce"))
    else:
        lidas = pd.to_datetime(num.where(num >= 1), unit="D", origin="1899-12-30", errors="coerce")
    lidas = lidas.astype("datetime64[us]")
    return lidas.where((lidas.dt.year >= 1970) & (lidas.dt.year <= 2100))


# Lê textos distintos (aparados, sem nulos) por um formato do catálogo.
def _ler_textos(textos: pd.Series, formato: FormatoDeData) -> pd.Series:
    if formato.tipo == "regex":
        return _ler_por_regex(textos.astype(str), formato)
    return _ler_numero(textos, formato)


# Lê uma coluna de datas por um formato do catálogo, alinhada ao índice:
# ``NaT`` onde o valor está vazio ou o formato não o lê. Cada valor
# distinto é lido uma vez.
def ler_datas(valores: pd.Series, formato_id: str) -> pd.Series:
    formato = POR_ID[formato_id]
    texto = como_texto(valores)
    distintos = pd.Series(texto.dropna().unique(), dtype=object)
    lidas = _ler_textos(distintos, formato)
    mapa = pd.Series(lidas.to_numpy(), index=distintos.to_numpy())
    return pd.Series(texto.map(mapa).to_numpy(), index=valores.index, dtype="datetime64[us]")


# Lê uma coluna como números para a série ordinal; ``NaN`` no que não é
# número.
def ler_ordinal(valores: pd.Series) -> pd.Series:
    texto = como_texto(valores)
    return pd.to_numeric(texto.str.replace(",", ".", regex=False), errors="coerce")


# Quantos textos cada formato automático lê, nos valores distintos mais
# frequentes, pesados pela contagem.
def _pontuar(contagem: pd.Series) -> dict[str, int]:
    distintos = pd.Series(contagem.index[:_AMOSTRA_DA_DETECCAO], dtype=object)
    pesos = contagem.to_numpy()[:_AMOSTRA_DA_DETECCAO]
    pontos = {}
    for formato in CATALOGO:
        if formato.automatico:
            lidas = _ler_textos(distintos, formato)
            pontos[formato.id] = int(pesos[lidas.notna().to_numpy()].sum())
    return pontos


# O formato vencedor: o que lê mais textos; no empate, a ordem do
# catálogo, que põe dia-primeiro antes de mês-primeiro.
def _vencedor(pontos: dict[str, int]) -> str | None:
    melhor = max(pontos.values(), default=0)
    if melhor == 0:
        return None
    return next(f.id for f in CATALOGO if pontos.get(f.id) == melhor)


# Detecta o formato de uma coluna. Devolve o formato (ou ``None``),
# quantos textos ele lê de quantos não vazios, até três exemplos dos não
# lidos, se dia/mês é ambíguo (e a alternativa) e se falta o ano.
def detectar_formato(valores: pd.Series) -> dict:
    texto = como_texto(valores)
    contagem = texto.dropna().value_counts()
    total = int(contagem.sum())
    pontos = _pontuar(contagem) if total else {}
    return resumo_da_leitura(texto, _vencedor(pontos), total=total, pontos=pontos)


# Resumo da leitura de uma coluna por um formato: lidos, total, exemplos
# dos não lidos, falta de ano e, na detecção (``pontos`` da amostra), a
# ambiguidade dia/mês: a alternativa lê exatamente os mesmos textos. Só se
# confere na coluna inteira quando a amostra já empata.
def resumo_da_leitura(
    texto: pd.Series, formato_id: str | None, *, total: int, pontos: dict | None = None
) -> dict:
    distintos = pd.Series(texto.dropna().unique(), dtype=object)
    resumo = {
        "formato": formato_id,
        "lidos": 0,
        "total": total,
        "nao_lidos": distintos.head(_EXEMPLOS_NAO_LIDOS).tolist(),
        "ambiguo": False,
        "alternativa": None,
        "sem_ano": False,
    }
    if formato_id is None:
        return resumo
    lidos, nao_lidos = _lidos(texto, distintos, formato_id)
    resumo.update(lidos=lidos, nao_lidos=nao_lidos, sem_ano=POR_ID[formato_id].sem_ano)
    alternativa = _PAR_AMBIGUO.get(formato_id)
    empata = pontos is not None and pontos.get(alternativa) == pontos.get(formato_id)
    if empata and _lidos(texto, distintos, alternativa)[0] == lidos:
        resumo.update(ambiguo=True, alternativa=alternativa)
    return resumo


# Quantos textos um formato lê e até três exemplos dos valores que não lê.
def _lidos(texto: pd.Series, distintos: pd.Series, formato_id: str) -> tuple[int, list]:
    ok = _ler_textos(distintos, POR_ID[formato_id]).notna().to_numpy()
    lidos = int(texto.isin(set(distintos[ok].tolist())).sum())
    return lidos, distintos[~ok].head(_EXEMPLOS_NAO_LIDOS).tolist()
