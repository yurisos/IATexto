// charts/ — builders das figuras Plotly montadas no cliente. Espelha o
// papel de src/network/ para o vis.js: cada builder é função pura
// (dados, ctx) -> { data, layout }, sem React e sem DOM, e é conferido
// contra o spec congelado por ``npm run test:charts``.

export * from "./theme.js";
