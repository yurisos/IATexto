---
label: "Privacidade"
kicker: "Sobre"
keywords: "privacidade proteção de dados lgpd dados pessoais sigilo confidencialidade local offline sem internet rede corpus entrevistas comitê de ética cep telemetria coleta rastreamento atualização download modelo servidor"
---

O IATexto processa tudo **no seu computador**. O corpus, as variáveis, os
projetos e os resultados nunca são enviados a nenhum servidor, nem ao autor
do aplicativo ou terceiros. Não há conta, cadastro, telemetria ou coleta de
dados de uso.

## Resumo

| O quê | Sai do seu computador? |
|---|---|
| Corpus, textos e variáveis | Nunca |
| Projetos, modelos, tabelas, gráficos e redes | Nunca, a não ser que você exporte os resultados e compartilhe com outras pessoas |
| Uso do aplicativo (cliques, etapas, tempo de uso, erros) | Nunca: o aplicativo não tem telemetria |
| Registro de eventos e logs | Nunca: ficam na pasta do aplicativo |
| Pedido de download de um modelo de linguagem | Só na primeira vez que você usa o modelo |
| Pedido de download do suporte a GPU | Só se você ativar a GPU |
| Consulta de versão nova | Só se a verificação estiver ligada ou quando você clica em verificar |

## Processamento local

Todas as etapas rodam na sua máquina: a leitura do corpus, o
pré-processamento, as representações semânticas, a modelagem de tópicos, as
estatísticas e as redes. O mecanismo de análise é um programa portátil local
que comunica só com a interface por um endereço interno do próprio
computador (`127.0.0.1`). Ele não fica acessível pela rede, nem para outros
computadores da mesma rede.

Os projetos ficam na pasta que você escolher, ou na pasta `userdata` do
aplicativo. Nenhuma cópia é feita em outro lugar.

## Quando o aplicativo usa a internet

São apenas três situações e nenhuma envia qualquer dado ou informação do seu
computador ou do corpus:

- **Modelo de linguagem** (Etapa 05, SBERT ou Qwen3-Embedding): na primeira
  vez que um modelo é usado, o aplicativo o baixa do Hugging Face
  (`huggingface.co`). Depois disso, ele fica guardado na pasta do
  aplicativo.
- **Suporte a GPU**: se você ativar a GPU nas Configurações, o aplicativo
  baixa o PyTorch do servidor oficial (`download.pytorch.org`).
- **Atualizações**: o aplicativo consulta o site do IATexto
  (`iatexto.com.br`) ou o GitHub, ao abrir, se essa opção estiver ligada, e
  quando você clica em verificar. A nova versão é baixada do GitHub
  (`github.com`) só depois da sua confirmação.

Como em qualquer download pela internet, o site que entrega o arquivo
(Hugging Face, PyTorch, GitHub ou o site do IATexto) registra o endereço IP da conexão. O
GitHub também conta quantas vezes cada arquivo foi baixado, sem identificar
quem baixou.

Links para o site e para páginas externas abrem no seu navegador e seguem a
política de privacidade de cada site.

## Usar sem internet

Com os modelos já baixados, o IATexto funciona inteiramente sem conexão. As
representações LSA e Doc2Vec não baixam nada e o aplicativo funciona offline
desde o primeiro uso. A verificação de atualizações pode ser desligada em
Configurações › Atualizações.

## Dados sensíveis

- **Pacote de resultados e relatórios** exportados levam trechos dos textos
  (os documentos característicos de cada tópico).
- **O Registro do projeto**, copiado pelo botão **Copiar**, pode conter
  trechos do corpus citados em avisos.
- **A proteção dos arquivos** (senha, criptografia do disco, cópias de
  segurança) é a do sistema: o IATexto não acrescenta nem retira proteção.
