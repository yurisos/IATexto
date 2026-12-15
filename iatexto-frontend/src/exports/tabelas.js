// exports/tabelas.js — tabelas que o front já tem inteiras (vizinhos do
// mapa semântico, tópicos da Etapa 06, Perfil do tópico, vocabulário
// associado dos modais), mandadas prontas ao backend, que só escreve o
// arquivo com a aba "Sobre" e o nome no padrão único. Os nomes de aba e de
// coluna saem de ``exports:view``, os mesmos que o backend usa nas tabelas
// que ele monta.

import i18n from "../i18n/index.js";

// Texto de ``exports:view.<chave>``.
function rotuloDoExport(chave, valores) {
  return i18n.t(`exports:view.${chave}`, valores);
}

// Uma tabela: ``nome`` e ``colunas`` são chaves de ``sheets`` e ``cols``
// (ou textos prontos, quando começam com "=").
function tabela(nome, colunas, linhas) {
  const texto = (grupo, c) => (c.startsWith("=") ? c.slice(1) : rotuloDoExport(`${grupo}.${c}`));
  return { nome: texto("sheets", nome), colunas: colunas.map((c) => texto("cols", c)), linhas };
}

// Número do tópico no recorte do nome do arquivo: ``t03``.
function recorteDoTopico(numero) {
  return `t${String(numero).padStart(2, "0")}`;
}

// Baixa as tabelas. ``vista`` é a chave de ``exports:view.names`` (e de
// ``exports:files``); ``parametros`` são pares [chave, valor] do "Sobre",
// com as chaves já traduzidas.
function baixarTabelas(backend, { vista, recorte = [], modo = "tela", parametros = [], tabelas }, formato) {
  const pedido = {
    vista,
    recorte: [].concat(recorte).filter(Boolean),
    modo,
    parametros: parametros.filter(([, v]) => v != null && v !== ""),
    tabelas,
  };
  return backend.api.downloadTables(backend.project.id, pedido, formato, `exports:files.${vista}`);
}

export { baixarTabelas, recorteDoTopico, rotuloDoExport, tabela };
