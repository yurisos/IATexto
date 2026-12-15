from __future__ import annotations
from datetime import UTC, datetime
from pathlib import Path
from typing import TYPE_CHECKING
from jinja2 import Environment, FileSystemLoader, select_autoescape
from iatexto import __version__ as iatexto_version
from iatexto.api.internal.summary import build_methodology_summary, formatar_data
from iatexto.fontes import css_das_fontes
from iatexto.i18n import HTML_LANG, normalize_lang, tr

if TYPE_CHECKING:
    from iatexto.api.internal.store import JobSession

# Renderiza o relatório metodológico em HTML autocontido (sem Plotly,
# sem viz) a partir da síntese de ``summary.py``. Autoescape ligado —
# nomes de projeto e valores de config são texto do usuário.
#
# Chegou a existir uma variante PDF (via xhtml2pdf, revertida — o
# usuário achou o resultado feio). HTML autocontido continua sendo o
# único formato exportado.

_TEMPLATES_DIR = Path(__file__).parent / "templates"

# Faces das fontes do app que o relatório usa, embutidas no lugar do
# marcador do template: abre com o desenho do app em qualquer máquina.
_FACES = (
    "sans:400",
    "sans:600",
    "titulo:400",
    "titulo:500",
    "titulo:600",
    "serif:400",
    "serif:700",
    "serif:400i",
    "serif:700i",
    "mono:400",
)
_MARCADOR_DAS_FONTES = "/*FONTES-DO-APP*/"
_env = Environment(
    loader=FileSystemLoader(str(_TEMPLATES_DIR)),
    autoescape=select_autoescape(["html", "jinja"]),
)


# Constrói o HTML do relatório para ``session``. Puro — não toca disco
# além de ler o template; o caller decide se serve, salva ou embute no
# pacote de resultados. ``texts_limit`` é quantos documentos
# característicos por tópico entram na seção "Resultados" (``0`` omite);
# ``lang`` é o idioma do texto (o template recebe ``t`` para os rótulos).
# ``pacote`` diz o que acompanha o relatório no pacote de resultados
# (``tabelas``, ``visualizador``); ``None``, o relatório avulso, omite as
# menções ao pacote.
def render_report_html(
    session: JobSession,
    *,
    texts_limit: int = 20,
    lang: str | None = None,
    pacote: dict[str, bool] | None = None,
) -> str:
    resumo = build_methodology_summary(session, texts_limit=texts_limit, lang=lang, pacote=pacote)
    template = _env.get_template("report.html.jinja")
    t = lambda chave, **params: tr(lang, f"report:{chave}", **params)  # noqa: E731
    html = template.render(
        projeto=resumo["projeto"],
        introducao=resumo["introducao"],
        secoes=resumo["secoes"],
        gerado_em=formatar_data(t, datetime.now(UTC), longa=True),
        iatexto_version=iatexto_version,
        html_lang=HTML_LANG[normalize_lang(lang)],
        t=t,
    )
    return html.replace(_MARCADOR_DAS_FONTES, css_das_fontes(_FACES, html), 1)


__all__ = ["render_report_html"]
