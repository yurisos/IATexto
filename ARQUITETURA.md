# Arquitetura do IATexto

Como o código deste repositório está organizado, para quem o lê. O uso do
aplicativo está na [documentação](iatexto-docs/00-visao-geral.md); cada etapa
do mecanismo de análise tem um README próprio em
`iatexto/src/iatexto/steps/*/README.md`, com os contratos e as decisões de
implementação com efeito metodológico.

```
IATexto/
├── iatexto/             # Backend Python: API FastAPI + núcleo iatexto (pipeline em DAG)
│   ├── src/iatexto/      #   código do backend; um README por etapa em steps/
│   └── packaging/        #   build do executável do backend (PyInstaller)
├── iatexto-frontend/    # Interface: app desktop React + Electron e visualizador do pacote de resultados
└── iatexto-docs/        # Documentação do app (pt, en, es, fr)
```

## Visão geral: paridade entre interface e backend

O backend é organizado **por componente técnico** (`PreprocessConfig`,
`UMAPConfig`, `SVDConfig`, `HDBSCANConfig`, …): cada `*Config` espelha a
superfície de `**kwargs` de uma biblioteca de terceiros. A interface é
organizada **por etapa do assistente**. A camada de tradução
`iatexto/api/mapping.py` é a única costura onde os dois eixos se encontram:
cada campo do assistente mapeia para um campo do `IATextoConfig` e vice-versa.

## Pipeline em DAG (backend)

O núcleo do backend é um **DAG de estágios** orquestrado por
`iatexto/orchestrator.py`. A ordem é:

```
load → segment → preprocess → vectorize → embed → model
```

Cada `Stage` declara explicitamente seus `inputs` (chaves que lê do
`Context`) e seus `outputs` (chaves que publica). Os estágios não conhecem uns
aos outros: o `Orchestrator` é o único ponto que conhece a topologia e
mescla os contextos. Isso permite executar um estágio isoladamente, substituir
uma implementação (por exemplo, trocar `embed` por outra abordagem) sem tocar
nos vizinhos, e verificar os contratos de forma independente.

Os estágios concretos ficam em `iatexto/src/iatexto/steps/stepN_*/step_orchestration.py`.

## Pasta de projeto (backend)

Cada projeto vive numa pasta própria sob `~/.iatexto/projects/`. Cada
subpasta é um domínio, e o domínio diz o que o app pode fazer com ela:

```
~/.iatexto/projects/<job_id>/
├── meta.json           nome, datas, completed_stages, resumo de tópicos
├── state.json          a configuração do assistente
├── corpus/             ENTRADA: o upload, exatamente como recebido
├── usuario/            TRABALHO DO ANALISTA: o app nunca apaga
│   ├── lemma_dict/user_dict.json   dicionário de lemas
│   ├── masks.json                  máscaras de rótulos
│   ├── refine_journal.json         diário do refinamento
│   ├── layouts/                    vista das redes
│   └── topicos_externos/           conjuntos de tópicos importados
├── artifacts/<stage>/  PIPELINE: as saídas de cada estágio (ver abaixo)
├── cache/              DERIVADO: tudo recomputável
├── retratos/           RETRATOS DO MODELO: morrem com o modelo
└── logs/eventos.jsonl  registro do projeto
```

`cache/` é o que o `Context` chama de `output_folder`: projeções UMAP 2D
e 3D, o ajuste da AFC, as tabelas de χ², os escores, o índice do corpus
bruto, a árvore do HDBSCAN. Apagar a pasta inteira custa tempo de CPU e
nunca informação.

`retratos/` guarda o que descreve o modelo num instante e não se
recalcula depois do refinamento: os tópicos iniciais (prévia da Etapa 06), o
dendrograma pré-fusão e as avaliações de coerência. A invalidação do
estágio `model` apaga a pasta inteira.

O pacote leve leva `corpus/`, `state.json`, `usuario/` e a coerência de
`retratos/`; `artifacts/` e `cache/` são reconstruídos do outro lado.
O "liberar espaço" apaga `artifacts/`, `cache/` e `retratos/`.

`usuario/`, `retratos/` e `logs/` nascem sob demanda.

Algumas saídas de estágio não vão a disco de propósito: as derivadas
(`derived_outputs`, reconstruídas de outra chave na leitura) e as de
sessão (`session_outputs`, como o `output_folder`, um caminho absoluto
que a restauração recebe da pasta do projeto). Na leitura, só entram no
contexto as chaves que o estágio declara; e só o prefixo contíguo de
estágios com manifesto conta como concluído.

## Persistência de artefatos (backend)

As saídas de cada estágio são gravadas em disco logo após a execução,
em `~/.iatexto/projects/<job_id>/artifacts/<stage_id>/`. A serialização
é **por tipo**:

| Tipo Python | Formato em disco |
|---|---|
| `pd.DataFrame` / `pd.Series` | Parquet |
| `scipy.sparse` | `.npz` |
| `np.ndarray` (numérico) | `.npy` |
| `str / int / float / bool / dict / list` serializável em JSON | `.json` |
| todo o resto (sklearn, BERTopic, …) | `.joblib` (compress=3) |

Cada pasta de estágio tem um `manifest.json` com as chaves, os tipos e os
arquivos correspondentes. Na leitura, o manifesto diz qual desserializador
usar, sem inferência pela extensão do arquivo. Código em
`iatexto/src/iatexto/_artifacts.py`.

**Caso especial, `EmbedStage`:** o `SentenceTransformer` contém referências
CUDA e lambdas que não podem ser serializadas. O estágio anula o campo
`modelo` antes da gravação padrão e o recarrega sob demanda no próximo
acesso.

### Nada é gravado duas vezes

Duas regras mantêm uma cópia só de cada dado em disco:

**Chaves derivadas** (`Stage.derived_outputs`) são saídas que já são
projeção exata de outra saída do mesmo estágio, e por isso não vão a disco:
`textos` é a coluna de corpus de `raw_df`, e `bruto` é a coluna `Texto` de
`df_segmentado`. O estágio declara como reconstruí-las em
`derived_loaders`, e a reconstrução acontece na leitura, só quando pedida.

**Atributos elididos** são o mesmo princípio aplicado às instâncias que
`EmbedStage` e `ModelStage` serializam inteiras. `_embeddings_instance`
carrega os vetores de documentos e de palavras, as três matrizes da etapa de
vetorização e o corpus processado; `_modelo_instance` carrega o `CorpusPrims`
e o `BowPrims` completos. A gravação retira esses atributos do objeto, e a
releitura os traz do artefato onde de fato moram, na primeira vez que
alguém os lê (`Embeddings.__getattr__` e `ModelagemTopicos.__getattr__`,
via `_artifacts.read_elided`).

O que é alterado depois de produzido **não** pode ser elidido: a modelagem
escreve `df_segmentado["Tópico"]`, então o `df_segmentado` do modelo
difere do artefato do `segment` e continua indo a disco inteiro.

Ao final de cada gravação, `_artifacts.prune_unlisted` apaga da pasta do
estágio os arquivos que o manifesto recém-escrito não lista: é o que
impede que uma chave removida, ou uma que mudou de serializador, deixe um
arquivo órfão.

## Cache em memória (backend)

O `InMemoryJobStore` (`iatexto/api/internal/store.py`) mantém um **cache em
RAM das instâncias de `Orchestrator` já ajustadas** de cada projeto, de modo
que requisições consecutivas ao mesmo projeto (editar a configuração,
reexecutar o modelo, buscar resultados) reusam os objetos já construídos sem
recarregar do disco.

O disco é sempre a fonte da verdade, e nada aqui o apaga. Reabrir um
projeto **nunca** reexecuta o pipeline: o store lê `meta.json` e
`state.json` e reidrata os estágios sob demanda a partir dos
`.parquet`/`.npy`/`.joblib`. A política de memória decide apenas *o que fica
quente na RAM*, em três níveis, do mais brando ao mais duro:

| Gatilho | O que acontece | Custo de voltar |
|---|---|---|
| **abrir outro projeto** (`max_sessions=1`) | a sessão anterior sai da RAM na hora | reidratação sob demanda |
| **10 min sem acesso** (`idle_release_seconds`) | a sessão **continua viva**; só as chaves acima de 1 MiB e os atributos reidratados das instâncias voltam a ser lidos do disco | uma leitura de artefato, na primeira vez que alguém pedir |
| **2 h sem acesso** (`ttl_seconds`) | a sessão inteira sai da RAM | reidratação sob demanda |

A devolução por ociosidade (`Orchestrator.release_idle`) é o que permite um
tempo de vida longo. Ela atua nos dois lugares onde um artefato grande se
instala na RAM: as chaves materializadas do `Context` e os atributos que
`_embeddings_instance` / `_modelo_instance` reidrataram sob demanda. Soltar a
chave do `Context` não alcança esses atributos, porque quem os segura é o
objeto. Sessões com pipeline em execução nunca são tocadas.

O UMAP ajustado não vai a disco: ele retém os vetores de treino e o índice de
vizinhos do pynndescent, e nenhuma tela o consulta. As redes, o χ² e os mapas
operam sobre vetores já calculados.

A lista de `completed_stages` é espelhada em `meta.json`, para que o app,
ao reabrir (inclusive depois de reiniciar o backend), saiba quais estágios
já têm artefatos válidos em disco sem materializar nenhum dado.

## Invalidação do pipeline

Quando uma configuração muda de um jeito que invalida um estágio já
executado (por exemplo, trocar o modelo de embedding invalida todos os
estágios seguintes), o backend descarta o `Orchestrator` da sessão e apaga a
pasta de artefatos correspondente. Na próxima chamada a `/run`, o
`Orchestrator` é recriado a partir dos artefatos dos estágios anteriores que
continuam válidos.

Os estágios caros de reexecutar (em especial `embed`, que roda o
SentenceTransformer e o UMAP) são desacoplados de `model` de propósito: é
possível variar os parâmetros do agrupamento quantas vezes for preciso sem
recalcular os embeddings do corpus.

## Estado do assistente e `vizConfigs` (interface)

A interface mantém o estado de cada projeto em `project.state`, um objeto
livre sincronizado com o backend por `PATCH /api/jobs/{id}/state`
(com espera de 300 ms). O backend lê esse objeto antes de cada `/run`
para montar a `IATextoConfig`.

Dentro de `project.state`, o subobjeto **`vizConfigs`** guarda preferências
de visualização que sobrevivem à navegação entre etapas:

| Campo | Significado |
|---|---|
| `_modelKey` | Identificador opaco gerado ao concluir cada execução do modelo. As visualizações o usam para invalidar seus caches locais. |
| `viz`, `lastGlobalViz`, `lastTopicViz` | Aba ativa na Etapa 08 e a última aberta em cada modo (visão geral e tópico). |
| `abasGerais`, `abasTopico` | Abas abertas em cada modo. |
| `redesPalavras`, `redesTopicos`, `mapasSemanticos`, `analisesAc` | Os cards criados pelo "+": o id e a configuração de cada um. |
| `timeSeries`, `dendrogram`, `textsCount` | Configuração das abas correspondentes. |

`vizConfigs` vai pela mesma rota `PATCH /state` que os parâmetros do
pipeline. O backend grava o objeto sem deixá-lo afetar o pipeline, e o lê ao
montar o pacote de resultados.

Quando o modelo é reexecutado, um novo `_modelKey` é gerado. As listas de
cards, as abas abertas e a configuração delas passam para o modelo novo, e os
resultados são recalculados quando cada aba é acessada. A configuração das
abas ocultas é descartada.

## `StepResults` sempre montado (interface)

Diferente das demais etapas, que desmontam ao perder o foco, a
`StepResults` fica **sempre montada** no DOM, oculta com `display: none`
quando outra etapa está ativa. Assim, o estado interno das redes vis.js
(posição dos nós, zoom, resultado carregado) sobrevive à troca de etapa sem
nova consulta ao backend. Quando `!modelReady`, o componente retorna cedo,
sem instanciar nenhuma visualização.

Dentro da `StepResults`, as visualizações (UMAP, AFC, rede de tópicos, rede
de palavras) seguem o mesmo padrão: ficam montadas com `display: none` quando
fora de foco, em vez de renderização condicional.

## Cache das redes de tópicos (interface)

`network/topics.jsx` mantém um **`Map` no nível do módulo**
(`_topicNetCache`), com as últimas oito redes, indexado pelo `_modelKey`, pelo
id da rede e pelos parâmetros enviados ao backend. Por estar fora de qualquer
componente React, o cache sobrevive às remontagens: a rede reaparece sem nova
consulta, e mudar só a aparência não a refaz.
