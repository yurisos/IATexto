---
label: "08 · Resultados e exportação"
kicker: "Etapa 08"
keywords: "resultados visão geral tópico em detalhe abas trilho renomear rótulo gestos mouse plotly zoom por área arrastar duplo clique 3d girar câmera nome do tópico"
---

Reúne as visualizações do modelo final, depois do refinamento da [Etapa 07](07-refinamento.md), e a exportação. O trilho de tópicos à esquerda alterna entre a **visão geral**, com as visualizações do corpus e do modelo, e o **tópico em detalhe**, com as abas de cada tópico.

Para renomear um tópico, basta dar duplo clique no item dele no trilho ou clicar no lápis que aparece com o mouse sobre o item. **Enter** confirma e **Esc** cancela. O rótulo é gravado na máscara exibida ou, sem máscara, nos rótulos do Original. Apagar o texto e confirmar restaura o rótulo de base, que é o automático no Original e o do Original na máscara. Uma máscara marcada com `⚠` não aceita renomeação nesta etapa.

## Abas

A barra mostra apenas as abas abertas. A visão geral começa com **Rede de tópicos** e **Corpus**, e o tópico em detalhe, com **Perfil** e **Documentos**. O **+**, no fim da barra, abre o catálogo dos resultados, com o nome completo e uma descrição de cada item. Um olho em carmim indica a aba aberta, e um olho riscado indica o resultado guardado no projeto sem aba. Corpus e Documentos ficam sempre por último.

O **×** da aba oculta a aba depois de uma confirmação, mas o resultado continua no projeto e pode ser reaberto pelo **+**. A opção **Não perguntar de novo nesta sessão** dispensa a confirmação até o aplicativo ser fechado.

As abas abertas e a aba ativa ficam salvas no projeto e são as mesmas para todos os tópicos. Com um modelo novo, cada aba aberta mantém a configuração e é recalculada quando acessada, enquanto uma aba oculta volta sem resultado e pede nova configuração. As redes, os mapas semânticos e as análises de correspondência são exceção, porque as suas configurações (os botões numerados ao lado do título) continuam guardadas e são recalculados ao abrir.

Os itens que não se aplicam ao corpus aparecem desabilitados no catálogo, com o motivo. Por exemplo, a série temporal exige uma variável marcada como temporal na [Etapa 01](01-banco-de-dados.md), e a Análise de Correspondência não se aplica a corpus multilíngue.

| Aba | No catálogo | O que mostra |
| --- | --- | --- |
| Rede de tópicos | [Rede de tópicos](08-resultados/01-rede-de-topicos.md) | Tópicos, termos e variáveis associados em um só grafo. |
| Dendrograma | [Dendrograma](08-resultados/02-dendrograma.md) | Árvore de proximidade entre os tópicos, final e pré-fusão. |
| Mapa semântico | [Mapa semântico](08-resultados/03-mapa-semantico.md) | Documentos, tópicos, termos e variáveis no mesmo espaço semântico, em 2D ou 3D. |
| AC | [Análise de Correspondência (AC)](08-resultados/04-correspondencias.md) | Tópicos, termos e variáveis projetados no mesmo plano fatorial. |
| Série temporal | [Série temporal](08-resultados/05-serie-temporal.md) | Frequência dos tópicos ao longo do tempo ou de rótulos ordenados. |
| Rede de palavras | [Rede de palavras do corpus](08-resultados/06-rede-de-palavras.md) | Termos do corpus ligados por NPMI, Jaccard, coocorrência ou similaridade semântica. |
| χ² | [Associações estatísticas (χ²)](08-resultados/08-associacoes.md) | Todas as associações testadas entre tópicos e termos ou variáveis. |
| Avaliação | [Coerência e diversidade](08-resultados/09-coerencia-e-diversidade.md) | Coerência e diversidade dos tópicos do modelo final. |
| Corpus | [Corpus textual](08-resultados/10-corpus.md) | O corpus inteiro na ordem original, com cada documento na cor do seu tópico. |

A aba mostra o nome curto. A interação comum às três redes está em [Redes: interação e filtros](08-resultados/07-redes-interacao-e-filtros.md), as abas do tópico estão em [Tópico em detalhe](08-resultados/11-topico-em-detalhe.md) e o pacote de resultados está em [Exportação](08-resultados/12-exportacao.md).

Dendrograma, mapa semântico e série temporal identificam o tópico da mesma forma, com o número, o rótulo e a proporção do tópico entre os documentos classificados (`3 · rótulo · 18,3%`). Nas legendas do mapa e da série, o rótulo é cortado em 40 caracteres e o rótulo inteiro aparece no trilho de tópicos.

## Gestos nos gráficos

O mouse funciona da mesma forma em todos os gráficos que não são redes (mapa semântico, Análise de Correspondência, dendrograma, série temporal e curva de coerência):

| Gesto | 2D | 3D |
| --- | --- | --- |
| Roda | Zoom (exceto na curva de coerência) | Aproxima e afasta |
| Arrastar | Move o plano, mesmo a partir de um ponto | Gira a cena |
| Arrastar com o botão direito | Move o plano | Move a cena |
| Ctrl + arrastar | **Zoom por área**, com o retângulo desenhado como nova vista | Move a cena |
| Shift + arrastar | Zoom por área, como o Ctrl | Gira a cena |
| Duplo clique | Volta ao enquadramento inicial | Volta à câmera inicial |

O cursor indica o efeito do gesto: mão aberta no fundo, mão fechada durante o arraste, mão de clique sobre o que abre um painel e mira com o Ctrl pressionado. Os gráficos não têm barra de ferramentas, e a imagem e os dados são exportados pelo ícone de download do cabeçalho (ver [Exportação](08-resultados/12-exportacao.md)). Os gestos das redes estão em [Redes: interação e filtros](08-resultados/07-redes-interacao-e-filtros.md).
