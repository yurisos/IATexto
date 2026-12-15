# IATexto: Análise de Dados Textuais com Lexicometria e Aprendizado de Máquina

Português · [English](README.en.md) · [Español](README.es.md) · [Français](README.fr.md)

O **IATexto** é um sistema integrado de análise de dados textuais que combina
lexicometria e aprendizado de máquina. A ferramenta facilita a identificação
de temas e de padrões de relação entre os conteúdos e o vocabulário de um
conjunto de textos. Sem usar IA generativa em nenhuma etapa da análise, os
resultados oferecem indicadores e visualizações que apoiam decisões
contextualizadas e interpretações fundamentadas nos dados.

Todo o processamento ocorre no computador em que o aplicativo está instalado,
sem envio de dados a servidores externos.

[Baixar](https://github.com/yurisos/IATexto/releases) ·
[Documentação](iatexto-docs/00-visao-geral.md) ·
[Histórico de versões](CHANGELOG.md) · [Site](https://iatexto.com.br)

## Etapas

A estrutura de análise do IATexto segue 8 etapas integradas:

| Etapa | O que faz |
| --- | --- |
| [01 · Banco de dados](iatexto-docs/01-banco-de-dados.md) | Carrega o arquivo e define o tipo de cada variável: texto, categórica, descritiva, temporal, linguística ou tópico. |
| [02 · Preparação do texto](iatexto-docs/02-unidade-de-analise.md) | Limpa o texto, define o idioma e segmenta o corpus em documentos. |
| [03 · Pré-processamento](iatexto-docs/03-pre-processamento.md) | Define os termos do vocabulário, as palavras vazias (stopwords) e a normalização lexical. |
| [04 · Estatísticas lexicais](iatexto-docs/04-estatisticas-lexicais.md) | Apresenta indicadores quantitativos sobre o vocabulário resultante do pré-processamento e permite ajustar as listas de palavras vazias. |
| [05 · Representação semântica](iatexto-docs/05-representacao-semantica.md) | Calcula representações numéricas em vetores densos que codificam propriedades semânticas dos documentos e dos termos do vocabulário. |
| [06 · Modelagem de tópicos](iatexto-docs/06-modelagem-de-topicos.md) | Agrupa os documentos em tópicos e extrai o vocabulário característico de cada tópico. |
| [07 · Refinamento](iatexto-docs/07-refinamento.md) | Funde, exclui ou renomeia tópicos e classifica os não classificados por similaridade semântica. |
| [08 · Resultados](iatexto-docs/08-resultados.md) | Reúne resultados detalhados e visualizações do modelo final e exporta relatórios e arquivos complementares. |

A interface, a documentação e o relatório metodológico estão em português,
inglês, espanhol e francês.

## Instalação

| Item | Mínimo | Recomendado |
| --- | --- | --- |
| Sistema | Windows 10 ou 11, 64 bits | Windows 11 |
| Sistema (Mac) | macOS 12 ou mais recente, com chip Apple (M1 ou posterior) | · |
| Memória (RAM) | 8 GB | 16 GB |
| Espaço livre em disco | 4 GB | 6 GB ou mais |
| Placa de vídeo | Não é necessária | · |

### Windows

O IATexto é um aplicativo portátil: não tem instalador e não grava nada fora
da própria pasta.

1. Baixe `IATexto-<versão>-win-x64.7z` nas
   [Releases](https://github.com/yurisos/IATexto/releases) ou em
   [iatexto.com.br](https://iatexto.com.br).
2. Extraia o arquivo em uma pasta com permissão de escrita, como *Documentos*.
3. Abra **IATexto.exe** na pasta extraída.
4. Se o Windows exibir “O Windows protegeu o computador”, use *Mais
   informações* › *Executar assim mesmo*, porque o aplicativo ainda não tem
   assinatura digital.

### macOS

1. Baixe `IATexto-<versão>-mac-arm64.zip` nas
   [Releases](https://github.com/yurisos/IATexto/releases) ou em
   [iatexto.com.br](https://iatexto.com.br).
2. Abra o `.zip` e arraste o **IATexto** para a pasta *Aplicativos*.
3. Na primeira abertura, o macOS bloqueia o aplicativo, porque ele ainda não
   tem assinatura da Apple. Vá em *Ajustes do Sistema* › *Privacidade e
   Segurança* › *Abrir Mesmo Assim*.
4. Se o macOS informar que o aplicativo está danificado, rode no Terminal
   `xattr -dr com.apple.quarantine /Applications/IATexto.app` e abra de novo.

No macOS, os projetos, os modelos e as preferências ficam em
`~/Library/Application Support/IATexto`, fora do aplicativo.

Os modelos de linguagem da Etapa 05 são baixados uma única vez, na primeira
execução com cada um. Detalhes em
[Instalação e dados](iatexto-docs/00-visao-geral/01-instalacao-e-dados.md).

## Documentação

A [documentação](iatexto-docs/00-visao-geral.md) é a mesma exibida dentro do
aplicativo, em português, e também em [inglês](iatexto-docs/en/),
[espanhol](iatexto-docs/es/) e [francês](iatexto-docs/fr/). Ela descreve cada
etapa, cada parâmetro e seus efeitos nos resultados.

## Privacidade

O corpus, as variáveis, os projetos e os resultados nunca são enviados a
nenhum servidor. Não há conta, cadastro, telemetria ou coleta de dados de uso.
A internet só é usada para baixar os modelos de linguagem, o suporte a GPU e
versões novas. Detalhes em [Privacidade](iatexto-docs/13-privacidade.md).

## Como citar

Ao relatar uma análise, cite o software com a versão usada: parâmetros e
procedimentos mudam entre versões.

> Sousa, Y. S. O. (ano). *IATexto: Análise de Dados Textuais com
> Lexicometria e Aprendizado de Máquina* (Versão X.Y.Z) [Software].
> https://iatexto.com.br

A referência com o ano e a versão em uso já preenchidos está no aplicativo,
em **Configurações › Como citar**, e no fim do relatório metodológico. Os
dados para gerenciadores de referências estão em
[`CITATION.cff`](CITATION.cff).

## Suporte

Dúvidas e relatos de problemas vão para <contato@iatexto.com.br> ou para as
[Issues](https://github.com/yurisos/IATexto/issues), que são públicas.
**Nunca anexe o corpus nem dados de pesquisa.**

Este repositório publica o código-fonte de cada versão para leitura. Ele não
é um ambiente de desenvolvimento e não aceita contribuições de código.

## Código-fonte

| Pasta | Conteúdo |
| --- | --- |
| [`iatexto/`](iatexto/) | Mecanismo de análise em Python (API FastAPI e pipeline), com um README por etapa em `src/iatexto/steps/` |
| [`iatexto-frontend/`](iatexto-frontend/) | Interface (React e Electron) e visualizador do pacote de resultados |
| [`iatexto-docs/`](iatexto-docs/) | Documentação do aplicativo |

A organização do código está em [`ARQUITETURA.md`](ARQUITETURA.md).

### Gerar o executável do mecanismo de análise

O mecanismo de análise é software livre (GPL-3.0-or-later). Para gerar o
executável `iatexto-api` a partir deste código, no Windows com PowerShell e
Python 3.11+:

```powershell
cd iatexto
python -m venv .venv
.\.venv\Scripts\pip install torch==<versão> --index-url https://download.pytorch.org/whl/cpu
.\.venv\Scripts\pip install -e ".[api]" pyinstaller
cd ..
.\iatexto\packaging\build_backend.ps1
```

A versão do torch é a fixada em [`iatexto/pyproject.toml`](iatexto/pyproject.toml);
o script recusa outra. A saída fica em `iatexto/packaging/dist/iatexto-api/`,
com `versoes-python.txt`, a lista exata dos pacotes usados no build, e
`licencas-python/`, as licenças deles. O executável distribuído em cada
versão traz os dois.

Para rodar a API direto do código, sem gerar o executável:

```powershell
cd iatexto
.\.venv\Scripts\iatexto-api            # sobe em http://127.0.0.1:8000
```

Variáveis de ambiente: `IATEXTO_API_HOST` (padrão `127.0.0.1`),
`IATEXTO_API_PORT` (`8000`) e `IATEXTO_WORKSPACE` (pasta de projetos; padrão
`~/.iatexto/projects`).

## Uso de IA no desenvolvimento

O código e a documentação técnica são escritos com assistência de IA
generativa, sob especificação do autor, e podem conter erros. As decisões
metodológicas são autorais. O que é feito com IA e como é verificado está em
[`USO-DE-IA.md`](USO-DE-IA.md).

## Licença

O IATexto tem licenças diferentes para cada parte (resumo no
[`LICENSE.md`](LICENSE.md)):

| Parte | Licença | O que permite |
|---|---|---|
| `iatexto/` (mecanismo de análise, inclusive o build em `packaging/`) | [GPL-3.0-or-later](iatexto/LICENSE.md), software livre | Usar para qualquer fim, estudar, modificar e redistribuir; derivados distribuídos continuam GPL, com código-fonte |
| `iatexto-frontend/` (interface, aplicativo desktop, visualizador do pacote de resultados) e este leia-me | [PolyForm Strict 1.0.0](iatexto-frontend/LICENSE.md), código disponível, **não** open source | Só uso não comercial (pessoal, pesquisa, ensino, instituições sem fins lucrativos e públicas); sem modificação e sem redistribuição |
| `iatexto-docs/` (documentação) | [CC BY-NC 4.0](iatexto-docs/LICENSE.md) | Copiar, redistribuir, traduzir e adaptar, com crédito e sem fins comerciais |

Bibliotecas e dados de terceiros (inclusive os dicionários do IRaMuTeQ, sob
GNU GPL) mantêm as próprias licenças: ver [`THIRD-PARTY.md`](THIRD-PARTY.md).
A explicação para quem usa o aplicativo está em
[Licença](iatexto-docs/12-licenca.md).

## Autoria

Titular dos direitos: Yuri Sá Oliveira Sousa ([`AUTHORS.md`](AUTHORS.md)).
Financiamento e colaborações: [`ACKNOWLEDGEMENTS.md`](ACKNOWLEDGEMENTS.md).
