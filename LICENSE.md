# IATexto — licenciamento

Copyright (c) 2024-2026 Yuri Sá Oliveira Sousa (ver [`AUTHORS.md`](AUTHORS.md)).

Este repositório reúne partes com licenças diferentes. Cada pasta é regida
pela licença indicada abaixo; o texto integral está no arquivo apontado.

| Pasta | Conteúdo | Licença | Texto integral |
| --- | --- | --- | --- |
| `iatexto/` | Backend (pipeline de análise, API e build do executável) | GNU General Public License, versão 3 ou (a seu critério) qualquer versão posterior — SPDX `GPL-3.0-or-later` | [`iatexto/LICENSE.md`](iatexto/LICENSE.md) |
| `iatexto-frontend/` | Interface (aplicação web, app desktop Electron e viewer standalone dos pacotes exportados) | PolyForm Strict License 1.0.0 | [`iatexto-frontend/LICENSE.md`](iatexto-frontend/LICENSE.md) |
| `iatexto-docs/` | Wiki exibida dentro do app (pt, en, es) | Creative Commons Atribuição-NãoComercial 4.0 Internacional (CC BY-NC 4.0) | [`iatexto-docs/LICENSE.md`](iatexto-docs/LICENSE.md) |
| `README.md`, `ARQUITETURA.md` | Leia-me e descrição do código | PolyForm Strict License 1.0.0 | [`iatexto-frontend/LICENSE.md`](iatexto-frontend/LICENSE.md) |

Em resumo: o backend é software livre (GPL); a interface é
"source-available" — o código é público para leitura, mas só pode ser
usado para fins não comerciais e não pode ser modificado nem
redistribuído. A PolyForm Strict NÃO é uma licença open source. Duas
[permissões adicionais](iatexto-frontend/PERMISSOES-ADICIONAIS.md) do
titular se somam a ela: compartilhar o pacote de resultados exportado e
prestar serviços (inclusive remunerados) usando o app. A wiki pode
ser copiada, traduzida e adaptada, com crédito e sem fins comerciais.

Backend e interface são programas separados, que conversam por HTTP; são
distribuídos juntos como agregado (GPL-3.0, seção 5), e a licença de um
não se estende ao outro.

O código-fonte do backend de cada versão distribuída está em
<https://github.com/yurisos/IATexto>, na tag da versão (`v` mais o número),
com o script que gera o executável em `iatexto/packaging/`.

Componentes de terceiros mantêm as próprias licenças — ver
[`THIRD-PARTY.md`](THIRD-PARTY.md) (inclusive os dicionários de
lematização do IRaMuTeQ, distribuídos sob a GNU GPL).

Para uso não coberto por estas licenças (por exemplo, uso comercial da
interface), fale com os autores: https://iatexto.com.br
