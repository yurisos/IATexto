// mask_bus.js — o aviso de que a máscara mudou
//
// Duas telas mexem na máscara (o editor da Etapa 07 e a pílula da Etapa
// 08) e quatro leem o resultado: as duas tabelas que resolvem a máscara
// na ponta que exibe, a lista de tópicos do cabeçalho e a própria pílula.
//
// Um aviso explícito é necessário porque a Etapa 08 fica SEMPRE montada,
// oculta por CSS (ver ``orchestration/app.jsx``): nada remonta quando o
// usuário volta para ela, então a tabela carregada no primeiro mount
// ficaria lá para sempre. Era isso que fazia trocar de máscara ou salvar
// rótulos na Etapa 07 não mudar nada nos resultados.
//
// Um Set de funções, e não um contexto React: quem avisa e quem escuta
// estão em subárvores diferentes, e o provider mais alto que serviria aos
// dois seria a raiz do app.

import React from "react";

const ouvintes = new Set();

// Avisa que a máscara ativa mudou, ou que os rótulos dela mudaram. Chamado
// por toda tela que muta máscara, depois da resposta.
function avisarMascaraMudou() {
  for (const ouvinte of [...ouvintes]) ouvinte();
}

// Assina o aviso enquanto o componente estiver montado. ``aoMudar`` tem de
// ser estável (``useCallback``), senão a assinatura se refaz a cada render.
function useMascaraMudou(aoMudar) {
  React.useEffect(() => {
    if (!aoMudar) return undefined;
    ouvintes.add(aoMudar);
    return () => {
      ouvintes.delete(aoMudar);
    };
  }, [aoMudar]);
}

export { avisarMascaraMudou, useMascaraMudou };
