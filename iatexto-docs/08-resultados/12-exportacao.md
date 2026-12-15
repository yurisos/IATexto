---
label: "Exportação"
kicker: "Etapa 08 · Resultados"
keywords: "exportar pacote de resultados zip completo só visualizações só tabelas avançado viewer visualizador interativo standalone relatório metodológico relatorio.html config.json base classificada vocabulário chi2 contingência xlsx csv corpus iramuteq alceste bruto processado graphml gephi cytoscape nós ligações peso_bruto peso_escalado imagem png svg plotly ícone de download 4x 8x dpi 600 dpi tamanho impresso revista dados no mapa na figura na nuvem top-n sobre json zip contribuição cos² coordenadas desenhadas visualizações omitidas execução reprodutível semente versão nome do arquivo salvar como pasta downloads tabelas da tela vocabulário removido vizinhos perfil lista de tópicos antes da fusão excluídos vocabulário associado sub-representados esperado nuvem de palavras tela"
---

O botão **Exportar pacote de resultados**, no cabeçalho, abre a janela **Pacote de resultados**, que gera um arquivo `.zip`. O pacote segue a máscara de rótulos exibida no momento da exportação.

## Conteúdo do pacote

O pacote sempre inclui o relatório metodológico (`relatorio.html`) e a configuração da análise (`config.json`). Os demais itens são escolhidos.

| Linha | Formatos | Conteúdo |
| --- | --- | --- |
| Visualizador interativo | `.html` | O visualizador, com parte dos documentos característicos de cada tópico embutidos. O arquivo se chama `Visualizador - <Projeto> - <data e hora>.html`, e o cabeçalho dele mostra a mesma data. |
| Vistas | · | Apenas com o visualizador. Lista as vistas que podem ser incluídas, com as abas abertas no aplicativo já marcadas. As demais aparecem desmarcadas e podem ser incluídas, e a vista com resultado guardado, mas sem aba, recebe a marca **oculta**. Perfil e Documentos são sempre incluídos. |
| Dados dos gráficos | `.csv` · `.json` | Apenas com o visualizador, nas pastas `dados/json` e `dados/csv`. Inclui os dados de cada gráfico do visualizador (dendrogramas, mapas semânticos, análises de correspondência e série temporal), com o "Sobre", pelas mesmas regras do download de cada gráfico e com a configuração em que ele foi gerado. As redes não são incluídas, e o GraphML e as planilhas delas são exportados pelo ícone de download de cada rede. |
| Tabelas | `.xlsx` · `.csv` | Ver [Tabelas](#tabelas). |
| Corpus Alceste/IRaMuTeQ | bruto · processado | Ver [Tabelas](#tabelas). Com os dois marcados, são gerados dois arquivos. |
| Documentos característicos, todos | `.html` · `.txt` bruto · `.txt` processado | Na pasta `documentos`, um arquivo por tópico e formato (`t01.html`, `t01.txt`, `t01-processado.txt`), como no download da aba (ver [Conjuntos de documentos](#conjuntos-de-documentos)). |

Os atalhos do topo (**Completo**, **Só visualizações** e **Só tabelas**) preenchem o visualizador, as tabelas e o corpus, e o atalho fica marcado enquanto as opções correspondem a ele.

| Atalho | Visualizador | Tabelas | Corpus |
| --- | --- | --- | --- |
| **Completo** | sim | `.xlsx` e `.csv` | bruto |
| **Só visualizações** | sim | · | · |
| **Só tabelas** | · | `.xlsx` e `.csv` | bruto |

| Campo | Padrão | O que faz |
| --- | --- | --- |
| Documentos por tópico no relatório | 20 | Número de documentos característicos apresentados na seção de resultados do relatório. O valor `0` omite o bloco. |
| Documentos por tópico (visualizador) | 100 | Número de documentos embutidos no visualizador. É o mesmo valor do ⚙ da aba Documentos característicos e alterá-lo aqui afeta apenas este download. |

## Relatório metodológico

O `relatorio.html` descreve o banco de dados, a preparação do texto, o pré-processamento, as estatísticas lexicais, a representação semântica, a modelagem (modelo inicial, não classificados e coerência) e o refinamento. A seção de resultados descreve o **modelo final**, com uma síntese por tópico que reúne o vocabulário característico pelos três critérios, as variáveis sobrerrepresentadas e sub-representadas e os documentos característicos, marcados como na aba Documentos característicos. Seguem um apêndice com a Análise de Correspondência (inércia e termos extremos de cada eixo), quando calculada, o ambiente de execução e a forma de citar o IATexto. O relatório não inclui figuras.

O cabeçalho identifica a execução, com a **versão do IATexto**, o **nome do modelo** de linguagem, a **semente aleatória** e o campo *Execução reprodutível (sem paralelismo)*, que indica **não** quando alguma etapa foi executada em paralelo (UMAP com `n_jobs` diferente de 1, Doc2Vec com vários *workers* ou SVD randomizado) e **sim** nos demais casos (ver [Etapa 05](../05-representacao-semantica.md)).

## Visualizador interativo

O visualizador é um arquivo HTML único e independente, que abre com duplo clique, sem o IATexto instalado e sem servidor. Ele reproduz as redes (de tópicos, de palavras do corpus e de palavras do tópico, todas as criadas pelo +), o dendrograma, os mapas semânticos e as análises de correspondência, também em botões numerados, as nuvens de palavras e o perfil de cada tópico, com os dados vistos no aplicativo. A prévia da Etapa 05, exploratória, não é incluída.

As visualizações são exportadas com a **última configuração aplicada** no aplicativo (filtros de contagem, árvore máxima, comunidades, rótulo no nó do tópico, presença mínima da AC e 2D ou 3D). Mapas semânticos e análises de correspondência são incluídos apenas se já tiverem sido calculados no projeto, e a rede de tópicos, a rede de palavras do corpus e a coerência também são opcionais. O pacote inclui o que foi marcado em **Vistas**, e o visualizador não tem **+**, de modo que as suas abas são apenas as que o pacote incluiu.

Dentro de um tópico, o clique em um nó de termo ou em uma linha da tabela de vocabulário abre o painel de textos, com os documentos característicos embutidos daquele tópico que contêm o termo. Em relação ao aplicativo, o visualizador tem as seguintes limitações.

- Os menus de configuração recalculam apenas parâmetros de aparência (tamanho do rótulo e da fonte, formato do nó, largura e altura da figura).
- A busca por termo filtra pelo texto do documento, e não pelo lema.
- Não há painel de textos no Corpus geral, nas ligações entre dois termos nem nas variáveis, porque o pacote não inclui o corpus inteiro.

### Downloads no visualizador

O ícone de download funciona no visualizador e gera os arquivos no próprio navegador, a partir do conteúdo do pacote.

- **Gráficos e redes.** Apenas a imagem (`.png` e, nos gráficos que o têm no aplicativo, `.svg`). Os dados estão na pasta `dados` do pacote, quando exportado com "Dados dos gráficos".
- **Tabelas** (χ² e Perfil do tópico). `.csv` e `.json`, no mesmo formato do aplicativo, sem o `.xlsx`.
- **Documentos característicos.** `.html`, `.csv` e `.json`, com os documentos embutidos do tópico, até o número escolhido em "Documentos por tópico (visualizador)". O `.txt` Alceste/IRaMuTeQ não está disponível, porque depende da base classificada, e no CSV e no JSON as variáveis ficam em uma única coluna, como os rótulos da tela.

O "Sobre" desses arquivos informa a data do pacote.

## Tabelas

As tabelas (base classificada, lista de tópicos, vocabulário, χ², contingência e trechos excluídos) são exportadas em uma ou nas duas formas, ambas dentro da pasta `tabelas`.

- **Pasta `tabelas/xlsx`**, para o Excel, em que números continuam números em qualquer configuração regional e textos como `=soma` ou `1-2` não são convertidos em fórmula nem em data.
- **Pasta `tabelas/csv`**, com vírgula como separador, ponto decimal e UTF-8, como cópia integral. Como a célula do Excel guarda até 32.767 caracteres e a planilha, cerca de 1 milhão de linhas, a tabela que excede esse limite é exportada em CSV mesmo quando apenas o `.xlsx` foi marcado.

A base classificada traz as duas numerações de tópico, `Tópico`, com o número interno (0 a K-1), e `Tópico (nº)`, com o número da interface (1 a K). Os demais arquivos, inclusive a marca `*T_` do corpus Alceste/IRaMuTeQ e as colunas de tópico das exportações de rede, usam apenas a numeração da interface. Os documentos excluídos por falta de vocabulário aparecem na base com o status "Excluído (sem vocabulário válido)".

A base traz também os escores de cada documento no seu tópico (N-TF-IDF, N-Simi, χ² e Escore) e o **Posto** dentro do tópico, de modo que ordenar o tópico pelo posto reproduz a ordem da aba Documentos característicos. O documento não classificado fica sem escore e sem posto.

A **lista de tópicos** é exportada apenas no pacote. A planilha tem as abas abaixo, e a pasta `csv` tem um arquivo por aba (`lista-de-topicos-atuais.csv`, `lista-de-topicos-vocabulario.csv` etc.).

| Aba | Conteúdo |
| --- | --- |
| Atuais | Nº, rótulo, documentos, %, os termos de cada critério (N-TF-IDF, N-Simi e χ², do maior escore ao menor) e as variáveis associadas |
| Similaridade entre tópicos | A matriz completa da similaridade usada na rede de tópicos (cosseno entre os centroides, de −1 a 1), sem o corte da rede |
| Vocabulário | O vocabulário de todos os tópicos com as colunas do Perfil, em uma linha por termo e tópico |
| Antes da fusão | Quando houve fusão, cada tópico inicial com o tópico atual que recebeu a maior parte dos seus documentos e a distribuição completa |
| Excluídos | Quando houve exclusão na Etapa 07, cada tópico excluído com o número, o rótulo, os documentos e os termos que tinha no momento da exclusão, e se ela ocorreu antes ou depois da fusão |

O **corpus Alceste/IRaMuTeQ** (`.txt`) fica na raiz do `.zip`. A opção **bruto** grava o texto de cada documento como foi segmentado, e **processado** grava, em um arquivo à parte (`corpus-iramuteq-processado.txt`), o texto em minúsculas, sem palavras vazias, lematizado e sem os n-gramas. Na marca `*T_`, o tópico aparece com o número e as três primeiras palavras do rótulo, unidas por `_` e com até 30 caracteres (`*T_12_saúde_família_cuidado`), porque o rótulo inteiro não cabe nas tabelas do IRaMuTeQ.

O **`config.json`** traz o estado do assistente e os parâmetros efetivos de cada etapa.

## Exportação das redes

Cada rede tem um ícone de download no cabeçalho, ao lado do ⚙, que exporta a rede em tela, com os parâmetros do formulário. Os filtros de visualização não são aplicados, e o arquivo inclui a rede inteira.

| Formato | Conteúdo |
| --- | --- |
| Imagem `.png` | A rede como está na tela, em alta resolução. O menu define o enquadramento (vista atual ou rede inteira) e a ampliação. |
| `.graphml` | Para Gephi, Cytoscape, igraph, yEd ou NetworkX, com o rótulo, o tipo, as ocorrências, a comunidade (número e nome) e as seis centralidades de cada nó, em valor bruto e escalado, e o peso de cada ligação. |
| `.xlsx` | Abas de nós, de ligações e "Sobre", com os parâmetros, a modularidade e o número de comunidades. |
| `.csv` | Um `.zip` com o CSV de nós, o de ligações e o `sobre.csv`. |
| `.json` | Formato node-link (NetworkX, D3), com `nodes`, `links` e `sobre`. |

A tabela de nós traz rótulo, tipo, ocorrências, `comunidade`, `comunidade_rotulo` e as centralidades. A coluna `comunidade` traz o número, enquanto `comunidade_rotulo`, exibe o nome em tela no momento da exportação, automático ou digitado.

A opção **Tela** inclui os nós e as ligações do desenho, em todos os formatos. A opção **Completo** inclui todos os nós do escopo da rede, inclusive os que ficaram sem ligação no desenho, e todos os pares de peso positivo entre eles, com as medidas já calculadas. Três colunas identificam as camadas. `no_desenho` indica se a ligação está no desenho, `acima_do_percentil` indica se ela supera o percentil mínimo de ligações (a ponte de "Manter a rede conectada" pode não superá-lo) e `na_arvore` indica se a ligação pertence à árvore máxima ou às complementares. Na rede de tópicos, `acima_do_percentil` e `na_arvore` ficam em branco nas ligações entre tópico e termo e entre tópico e variável, que não passam pelo percentil nem pela árvore. Cada ligação traz ainda `peso`, `peso_bruto` e `peso_escalado`. Com "Centralidades e comunidades sobre a rede desenhada" ligado, as centralidades são as do desenho, e o "Sobre" informa essa condição.

O escopo da rede de palavras do corpus são os termos do vocabulário do modelo com mais documentos (N), até o **Máximo de termos** do formulário (0 = todos, até 1000).

## Imagem e dados dos gráficos

Os gráficos que não são redes (prévia do mapa semântico, mapa semântico, Análise de Correspondência, dendrograma e série temporal) têm um ícone de download no cabeçalho, ao lado do ⚙, com dois grupos de formatos:

| Grupo | Formatos |
| --- | --- |
| Imagem | PNG, como está na tela, ampliado de 4× a 8× e gravado a 600 dpi · SVG vetorial, editável no Inkscape ou no Illustrator |
| Dados | `.xlsx` (uma aba por tabela e a aba "Sobre") · `.csv` (um arquivo, ou um `.zip` com um CSV por tabela e o `sobre.csv`) · `.json` (uma chave por tabela e a chave `sobre`) |

A imagem reproduz o tamanho e o enquadramento da tela, com o zoom aplicado. No SVG, os pontos desenhados em WebGL voltam a ser vetoriais e os rótulos em tela são incluídos. Nos gráficos 3D, o SVG traz a cena como imagem em 4× e o texto como vetor.

O PNG é ampliado até que o lado maior chegue a cerca de 6000 px, entre 4× e 8× o tamanho da tela. Por exemplo, um gráfico de 1280 px de largura é exportado com 5120 px, e um de 700 px, com 5600 px. Nos gráficos 3D, a ampliação é de 4×, a resolução em que a cena é renderizada. O arquivo registra a densidade de **600 dpi**, o mínimo exigido pelas revistas para figuras com texto, de modo que abre no Word e nos sistemas de submissão no tamanho de impressão correto. O menu mostra os pixels e esse tamanho (por exemplo, "5.120 × 3.200 px · ≈ 21,7 × 13,5 cm a 600 dpi"). A largura e a altura da figura, no ⚙ de cada gráfico, alteram o layout antes da exportação. Redes, nuvens de palavras e os demais gráficos desenhados pelo aplicativo também são exportados a 600 dpi.

Os dados incluem tudo o que foi usado no cálculo, sem os cortes de exibição. Quando a vista mostra apenas uma parte, uma coluna identifica o que está nela, e o recorte da tela pode ser recuperado por um filtro na planilha. O `.xlsx` fica desabilitado acima do limite do Excel (1.048.576 linhas). A aba "Sobre" registra projeto, etapa, vista, máscara exibida, data e parâmetros da vista.

| Vista | Dados | O que está na tela |
| --- | --- | --- |
| Prévia do mapa semântico (Etapa 05) | Todos os termos com vetor (termo, F, N, TF-IDF médio e coordenadas) e, com a compressão de extremos, também as coordenadas desenhadas | Coluna "No mapa", com os termos que atendem aos filtros de N |
| Dendrograma | Folhas (ordem, tópico, documentos) e fusões (ramos, altura, tópicos, documentos) da árvore de todos os tópicos e, na árvore da CHD, também as divisões | Com o máximo de tópicos, a árvore desses tópicos é exportada em abas próprias, "Folhas (top N)" e "Fusões (top N)", porque é calculada apenas com eles |
| Mapa semântico | Uma tabela por camada ligada. Documentos com documento, tópico e coordenadas de todos, e Tópicos, Termos e Variáveis com rótulo, contagens e coordenadas. Com a compressão de extremos, também as coordenadas desenhadas | Coluna "No mapa", com o que atende aos filtros. A amostra não é incluída, porque é sorteada a cada desenho |
| Análise de Correspondência | Eixos (autovalor, % da inércia), Pontos (tipo, papel, frequência, massa, coordenadas do ajuste e desenhadas, contribuição e cos² por eixo) e Tabela de contingência, do ajuste completo | Coluna "Na figura" nos Pontos |
| Série temporal | Documentos do tópico por período, total do período e %, de todos os tópicos | A seleção de tópicos pode ser recuperada pela coluna do tópico |

Na Análise de Correspondência, as coordenadas do ajuste são as da análise, mas as coordenadas desenhadas incluem a compressão de extremos e o afastamento de pontos sobrepostos. As variáveis são pontos suplementares, sem massa nem contribuição, e o cos² mede a qualidade da projeção delas.

### Coerência e diversidade

A aba de coerência (Etapas 06 e 08) tem o ícone de download ao lado do menu **⋯**. Os dados são os da subaba aberta, em `.xlsx`, `.csv` ou `.json`, com a **ficha da avaliação** no "Sobre" (modelo avaliado, métricas, N pedido e efetivo, janela efetiva, corpus de referência, aproveitamento, data e versão):

| Subaba | Dados |
| --- | --- |
| Matriz | Matriz (vocabulário × métrica, TD, IRBO, aproveitamento) e Por tópico (o escore de cada tópico em cada rodada) |
| Curva por N | Um ponto por linha, com vocabulário, métrica, janela, N pedido e efetivo, escore, TD e IRBO, de todas as janelas guardadas. A janela exibida pode ser recuperada pela coluna da janela |

O menu oferece ainda dois arquivos `.zip`.

- **Tudo**, na curva, com os dois gráficos (coerência e diversidade) em PNG e SVG, desenhados como na tela, e a planilha da curva.
- **Vocabulários**, com as listas de termos dos tópicos, um CSV por vocabulário (N-TF-IDF, N-Simi, χ² e o C-TF-IDF do BERTopic), no formato lido pela importação de tópicos externos. A opção não aparece na Etapa 06 depois do refinamento, porque o modelo vigente já é o refinado.

Cada gráfico da curva tem também o próprio ícone, apenas de imagem. A nuvem de palavras está descrita em [Imagem e dados](11-topico-em-detalhe.md).

### Histogramas e dendrograma de corte

O histograma de tamanho da Etapa 02, o histograma dos não classificados e o dendrograma da fusão da Etapa 07 têm o mesmo ícone, no cabeçalho de cada um. A imagem reproduz a tela, em PNG (de 4× a 8×, a 600 dpi) ou SVG, e o arquivo indica a fonte do aplicativo, substituída pela próxima fonte da lista quando ela não está instalada. Os dados são os do desenho:

| Gráfico | Dados | "Sobre" |
| --- | --- | --- |
| Histograma de tamanho (Etapa 02) | A distribuição da visão aberta, com cada tamanho, em ocorrências, o número de sentenças (antes e depois do ajuste) e a faixa em relação ao mínimo e ao máximo, ou o número de documentos | Visão, mínimo, máximo e o tratamento das sentenças curtas e longas |
| Não classificados (Etapa 07) | A similaridade de cada documento não classificado ao tópico mais próximo, o tópico e se o limiar atual o classifica | Limiar, referência (percentil 20 dos classificados) e total |
| Dendrograma de corte (Etapa 07) | Folhas (ordem, tópico, rótulo, documentos, %), Fusões (ramos, distância, tópicos abaixo) e Grupos do corte (o grupo de cada tópico depois da fusão) | Árvore, corte e tópicos depois da fusão |

## Tabelas das vistas

As tabelas da tela têm o mesmo ícone de download no cabeçalho, com `.xlsx` e `.csv`, e, quando há várias tabelas, o CSV é exportado em um `.zip`. O arquivo inclui a tabela inteira, com todas as páginas e na ordem da tela, e a busca e o grupo podem ser recuperados por um filtro na planilha.

| Onde | Tabela |
| --- | --- |
| Etapa 02 · Trechos excluídos | Texto, trecho, motivo e ocorrências e, depois da Etapa 03, os documentos sem vocabulário |
| Etapa 04 · Vocabulário do corpus | Termo, formas originais (todas, com a contagem), F, N e TF-IDF médio |
| Etapa 04 · Vocabulário removido | Forma e F |
| Etapa 05 · vizinhos (painel da prévia) | Posição, termo, cosseno, F e, no escopo do vocabulário, se o termo está no mapa |
| Etapa 06 · tópicos | Nº, rótulo, documentos, % dos classificados e termos e, na CHD, também as divisões, com os parâmetros dela no "Sobre" |
| Etapa 08 · Perfil | Vocabulário, variáveis ou sub-representados do tópico, com todas as colunas da tela |
| Etapa 08 · Associações (χ²) | Abas "χ²" e "Contingência", com as mesmas linhas |
| Painéis · vocabulário associado | Sobrerrepresentados e sub-representados, com n no conjunto, N na referência, esperado, χ² e significância |

O ícone do vocabulário associado fica logo depois do botão "Vocabulário associado" do painel. O esperado é o N do termo multiplicado pela proporção do conjunto na referência, isto é, o valor que o conjunto teria sem associação.

## Conjuntos de documentos

Os documentos característicos, os documentos de um tópico inicial (folha do dendrograma pré-fusão) e a aba Corpus têm um ícone de download que exporta os documentos da tela, na mesma ordem e com a mesma busca. Nos documentos característicos, o ícone fica ao lado do ⚙ da aba e no topo do painel do tópico. Na aba Corpus, o ícone fica no topo, e o arquivo considera também o filtro.

| Formato | Uso | Conteúdo |
| --- | --- | --- |
| `.html` | Leitura, busca com Ctrl+F e impressão (inclusive em PDF, pela impressão do navegador) | O cabeçalho (projeto, data, ordem, quantidade e máscara, se houver) e, para cada documento, posto, escores, variáveis e o texto com as marcas da tela. Na aba Corpus, os textos em sequência, com o tópico de cada trecho |
| `.txt (Alceste/IRaMuTeQ)` | Nova análise do subcorpus no IRaMuTeQ | O formato do corpus do pacote, com a linha `****` com as variáveis estreladas e a marca `*T_`, e o texto como foi segmentado |
| `.txt (Alceste/IRaMuTeQ, processado)` | Nova análise do subcorpus processado | O texto processado, como no corpus processado do pacote |
| `.csv` | Planilhas e scripts | Uma linha por documento, com ID, texto de origem, tópico, posto, escores, variáveis e texto |
| `.json` | Código (pandas, `datasets`, spaCy) | `{sobre, documentos}`, cada documento com `id`, `texto_n`, `tópico`, `posto`, `escores`, `variáveis` e `texto` |

Não há `.xlsx`, porque a célula do Excel corta textos acima de 32.767 caracteres.

Nos documentos característicos, o menu pede a **quantidade** (100 por padrão) ou **Todos**. Os documentos de um tópico inicial têm apenas o N-TF-IDF, e cada um indica o tópico em que está atualmente. Na aba Corpus, a ordem é a do corpus, sem escores, e o trecho excluído por falta de vocabulário aparece em cinza no HTML e como "Excluído" nos demais formatos. A partir de **2000 documentos** (ou textos, na aba Corpus), o menu mostra o total e o tamanho estimado pelo tamanho médio dos textos.

## Nome e local dos arquivos

Todo arquivo exportado segue o mesmo padrão de nome:

```
<projeto>_<vista>[_<recorte>]_<AAAAMMDD-HHMM>.<extensão>
ex.: entrevistas-saude_mapa-semantico-resultados-1-2d_20261115-1432.png
     entrevistas-saude_rede-palavras_t03_npmi_20261115-1432.png
```

| Parte | Conteúdo |
| --- | --- |
| projeto | Nome do projeto sem acentos, em minúsculas, com até 24 caracteres. |
| vista | O que foi exportado (`dendrograma`, `base-classificada`, `rede-topicos` etc.). |
| recorte | Apenas quando necessário para distinguir arquivos, com o tópico pelo número (`t03`), a rede, a máscara ou `completo` (redes). |
| data e hora | Momento do download, até o minuto. |

No aplicativo instalado, cada download abre a janela **Salvar como** na última pasta escolhida no projeto. No primeiro download do projeto, a janela abre na pasta do arquivo original do corpus ou, se essa pasta não existir mais, na última pasta usada em qualquer projeto e, na falta dela, em Downloads. Depois de salvar, o rodapé mostra **Salvo** com o nome do arquivo e dois botões, **Abrir**, que abre o arquivo no programa padrão do sistema, e **Mostrar na pasta**, que abre o Explorer (ou o Finder) com o arquivo selecionado. O aviso desaparece depois de alguns segundos. O visualizador do pacote usa o download padrão do navegador.
