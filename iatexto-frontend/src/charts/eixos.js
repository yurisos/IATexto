// eixos.js — regras de eixo comuns a todas as figuras Plotly do app.

// Rótulo inclinado do eixo: 45° subindo para a direita, terminando no seu
// ponto, como no matplotlib, no ggplot e no Excel (no Plotly, ângulo
// negativo gira no sentido anti-horário). A 45°, rótulos vizinhos a
// ~30 px ainda não se tocam; a 30°, ficam no limite.
export const ANGULO_DO_ROTULO_INCLINADO = -45;

// Giro automático do eixo x: quando os rótulos horizontais não cabem, o
// Plotly gira 30° descendo. Com isto, ele só escolhe entre horizontal e
// 45° subindo. Vale para eixos 2D; as cenas 3D não têm a opção.
export const GIRO_DO_EIXO_X = { autotickangles: [0, ANGULO_DO_ROTULO_INCLINADO] };
