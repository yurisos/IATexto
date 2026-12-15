# Utilitário de cor das figuras e nuvens do pacote ``model`` — a única cópia do
# clareamento de cor no backend. ``clarearCor`` em
# iatexto-frontend/src/charts/theme.js tem de dar o mesmo resultado.


# Mistura a cor hex com branco pelo fator, truncando como o ``int()``
# clássico, e devolve hex maiúsculo.
def clarear_cor(cor: str, fator: float = 0.5) -> str:
    r = int(cor[1:3], 16)
    g = int(cor[3:5], 16)
    b = int(cor[5:7], 16)
    r = int(r + (255 - r) * fator)
    g = int(g + (255 - g) * fator)
    b = int(b + (255 - b) * fator)
    return f"#{r:02X}{g:02X}{b:02X}"
