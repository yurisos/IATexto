// legend.js — o nome de um tópico em legenda e eixo dos gráficos da
// Etapa 08, no mesmo formato em todos: "3 · rótulo · 18,3%".
//
// O número é o de exibição (``n + 1``); o percentual é a fatia do tópico
// entre os documentos classificados, a mesma base do subtítulo do modal
// de tópico. Funções puras: o idioma do número vem em ``locale``.

// Teto do rótulo nas legendas laterais (mapa, AC e série temporal), que
// disputam largura com o gráfico.
export const MAX_ROTULO_NA_LEGENDA = 28;

// Teto do rótulo no eixo dos dendrogramas (Etapas 07 e 08): mais folgado
// que o das legendas, porque ali o rótulo é a leitura da folha, mas com
// limite, porque rótulo inteiro espremia a árvore.
export const MAX_ROTULO_NO_DENDROGRAMA = 60;

// Corta o rótulo na última fronteira de palavra antes do teto, sem
// separador pendurado ("revolução -"), com reticências — o rótulo
// inteiro segue na lista de tópicos.
export function cortarRotulo(texto, max = MAX_ROTULO_NA_LEGENDA) {
  const rotulo = String(texto ?? "");
  if (!max || rotulo.length <= max) return rotulo;
  const corte = rotulo.slice(0, max);
  const fronteira = corte.lastIndexOf(" ");
  const cortado = fronteira > 0 ? corte.slice(0, fronteira) : corte;
  return `${cortado.replace(/[\s\-·,;]+$/, "")}…`;
}

// "18,3%" — uma casa decimal, no idioma da interface.
export function formatarPct(pct, locale = "pt-BR") {
  return `${formatarDecimal(pct, 1, locale)}%`;
}

// Decimal com ``casas`` fixas no separador do ``locale``. Os builders não
// importam o i18n (rodam também nos testes em Node), por isso o locale
// chega como parâmetro.
export function formatarDecimal(valor, casas = 2, locale = "pt-BR") {
  return Number(valor).toLocaleString(locale, { minimumFractionDigits: casas, maximumFractionDigits: casas });
}

// "3 · rótulo · 18,3%". Sem ``pct`` (tópico vazio, dado ausente) a fatia sai.
export function legendaDeTopico({ n, rotulo, pct = null, max = MAX_ROTULO_NA_LEGENDA, locale = "pt-BR" }) {
  const partes = [String(n + 1), cortarRotulo(rotulo, max)];
  if (pct != null && Number.isFinite(Number(pct))) partes.push(formatarPct(pct, locale));
  return partes.join(" · ");
}
