---
label: "Instalação e dados"
kicker: "IATexto"
keywords: "requisitos instalação windows portátil 7z memória ram disco download modelo de linguagem userdata pasta do app projetos exportar importar versão nova hf_cache torch liberar espaço reabrir projeto pasta do projeto"
---

## Requisitos

| Item | Mínimo | Recomendado |
| --- | --- | --- |
| Sistema | Windows 10 ou 11, 64 bits | Windows 11 |
| Memória (RAM) | 8 GB | 16 GB |
| Espaço livre em disco | 5 GB | 6 GB ou mais |
| Placa de vídeo | Não é necessária | · |
| Internet | Para baixar o aplicativo e os modelos de linguagem e, se a opção estiver ligada, para procurar novas versões | · |

O aplicativo ocupa cerca de 1,8 GB após a extração. Os modelos SBERT (0,5 a 1,4 GB) e o Qwen3-Embedding (cerca de 1,2 GB) são baixados uma única vez, na primeira execução da Etapa 05 com cada um. LSA e Doc2Vec não exigem download.

## Instalação (Windows)

O IATexto é um aplicativo portátil: não tem instalador e não grava nada fora da própria pasta.

1. Baixe `IATexto-<versão>-win-x64.7z` em www.iatexto.com.br.
2. Extraia o arquivo em uma pasta com permissão de escrita, como *Documentos*. Em pastas protegidas, como *Arquivos de Programas*, os projetos não podem ser gravados.
3. Abra **IATexto.exe** na pasta extraída.
4. Se o Windows exibir “O Windows protegeu o computador”, use *Mais informações* › *Executar assim mesmo*, porque o aplicativo ainda não tem assinatura digital.

## Onde ficam os dados

Projetos, modelos baixados e preferências ficam na pasta `userdata`, dentro da pasta do aplicativo, de modo que mover ou apagar a pasta do aplicativo move ou apaga os projetos. A atualização pelo próprio aplicativo (**Configurações › Atualizações**) leva projetos, modelos baixados, suporte à GPU e preferências para a nova versão. **Exportar projeto** e **Importar**, na tela de projetos, transferem um projeto para outra pasta ou outro computador. A pasta de projetos pode ser alterada em **Configurações**.

**Liberar espaço**, na tela de projetos, apaga os resultados processados de um projeto e mantém o corpus e a configuração.

## Reabrir um projeto

Ao reabrir um projeto, as etapas concluídas são restauradas do disco, sem reprocessamento. O botão 📁 ao lado do nome do projeto abre a sua pasta.
