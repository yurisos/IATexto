// exports/imagem_plotly.js — o grupo "Imagem" do menu de download para os
// gráficos Plotly.
//
// O ícone mora no cabeçalho da seção e o gráfico, no corpo dela. Em vez de
// passar uma ref por cada componente de gráfico, o ícone procura o gráfico
// no próprio bloco: a seção (``.r7-panel-section``) ou um bloco marcado com
// ``data-grafico`` (os vários gráficos da curva de coerência).

import { exportarFigura, imagemDaFigura, tamanhoDoPng } from "../charts/exportar.js";
import { importarPlotly } from "../charts/plotly_emoji.js";
import i18n from "../i18n/index.js";

// Gráfico Plotly do bloco em que ``ancora`` está, ou ``null``.
function graficoDoBloco(ancora) {
  const bloco = ancora?.closest?.("[data-grafico], .r7-panel-section");
  return bloco?.querySelector(".js-plotly-plot") || null;
}

// Grupo "Imagem" (PNG e SVG) do gráfico do bloco. ``vista`` é o código da
// vista no nome do arquivo; ``resumo`` dá o tamanho do PNG para o menu.
function imagemDoGrafico(vista) {
  return {
    formatos: ["png", "svg"],
    resumo: (ancora) => {
      const gd = graficoDoBloco(ancora);
      return gd ? tamanhoDoPng(gd) : "";
    },
    baixar: async (formato, ancora) => {
      const gd = graficoDoBloco(ancora);
      if (!gd) throw new Error(i18n.t("common:downloadMenu.noPlot"));
      const Plotly = await importarPlotly();
      await exportarFigura(Plotly, gd, { format: formato, vista });
    },
  };
}

// PNG e SVG (data URLs) de figuras que não estão na tela, como o gráfico
// da tela sairia: cada figura (``{ nome, data, layout, config }``) é
// desenhada num bloco fora da vista, com ``largura``, e apagada depois.
async function imagensDeFiguras(figuras, largura) {
  const Plotly = await importarPlotly();
  const imagens = [];
  for (const { nome, data, layout, config } of figuras) {
    const bloco = document.createElement("div");
    bloco.style.cssText = `position:fixed;left:-20000px;top:0;width:${largura}px;height:${layout.height}px`;
    document.body.appendChild(bloco);
    try {
      await Plotly.newPlot(bloco, data, { ...layout, width: largura }, config);
      for (const formato of ["png", "svg"]) {
        imagens.push({ nome, formato, dados: await imagemDaFigura(Plotly, bloco, formato) });
      }
    } finally {
      Plotly.purge(bloco);
      bloco.remove();
    }
  }
  return imagens;
}

export { graficoDoBloco, imagemDoGrafico, imagensDeFiguras };
