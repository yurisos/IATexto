// refine/metadata_scope.jsx — o escopo "Metadados" da máscara
//
// O alvo da máscara é o que aparece nos RESULTADOS · o que conta como
// possível variável associada, não a linha de metadados dos textos. Mas
// esconder o resto seria mentir sobre o que está na tela, então o editor
// abre em duas seções:
//
//   Modalidades da análise   o que pode virar variável associada — entra
//                            no χ², na AC e na rede tripartite. Nasce
//                            aberta: é a seção que importa.
//   Descritivas              o que aparece na aba Corpus, na linha de
//                            metadados e no hover do UMAP, mas nunca
//                            caracteriza tópico. Nasce recolhida.
//
// O que não chega a superfície nenhuma não vira campo: uma variável
// constante e uma modalidade abaixo do piso de ocorrências não aparecem em
// lugar algum, e um rótulo para elas não mudaria nada. Elas saem como
// diagnóstico no rodapé, com o motivo.
//
// A chave é o par (coluna, valor ORIGINAL), e quem a monta é o backend: o
// encurtamento de rótulo muda quando o teto de caracteres muda, e uma
// máscara chaveada pelo rótulo curto se desmancharia sozinha.
//
// Cada variável tem DOIS níveis de campo: o nome dela, no cabeçalho, e uma
// modalidade por linha. "Gênero" vira "Gender" sem que modalidade nenhuma
// mude, e a chave do nome (``"*coluna"``) fica fora do espaço das
// modalidades, que sempre têm o separador "|".

import React from "react";
import { useTranslation } from "react-i18next";

import { comporComposto } from "../../metadata_mask.jsx";
import { labelGridStyle, noteStyle } from "./shared.jsx";

// O inventário de rótulos de metadado, pedido uma vez por projeto. Não
// depende de tópico nem de refino, então não recarrega com o snapshot.
function useMetadataLabels(backend) {
  const [inventario, setInventario] = React.useState(null);
  const [erro, setErro] = React.useState(null);
  const id = backend.project.id;
  React.useEffect(() => {
    let cancelado = false;
    backend.api
      .getMetadataLabels(id)
      .then((doc) => !cancelado && setInventario(doc))
      .catch((e) => !cancelado && setErro(e.message || String(e)));
    return () => {
      cancelado = true;
    };
  }, [id]);
  return { inventario, erro };
}

// Quantos campos o editor mostra ao todo — o denominador da cobertura da
// máscara neste escopo. Cada variável conta uma vez pelo NOME, que é um
// campo próprio, e uma vez por modalidade.
function contarModalidades(inventario) {
  return ((inventario && inventario.variables) || []).reduce((n, v) => n + v.values.length + 1, 0);
}

// Uma modalidade casa a busca pelo que se lê na tela e pelo valor original,
// que é o que o usuário tem à mão quando traduz de uma planilha.
function casa(entrada, alvo, atual) {
  if (!alvo) return true;
  return (
    String(entrada.label || "").toLowerCase().includes(alvo) ||
    String(entrada.original || "").toLowerCase().includes(alvo) ||
    String(entrada.display || "").toLowerCase().includes(alvo) ||
    String(atual || "").toLowerCase().includes(alvo)
  );
}

// A busca casa o nome da variável pelo que se lê, pelo nome original e
// pelo rótulo em digitação — o nome é um campo editável, então tem de ser
// alcançável sozinho.
function casaVariavel(variavel, alvo, atual) {
  if (!alvo) return true;
  return (
    String(variavel.name || "").toLowerCase().includes(alvo) ||
    String(variavel.wizard_label || "").toLowerCase().includes(alvo) ||
    String(variavel.original || "").toLowerCase().includes(alvo) ||
    String(atual || "").toLowerCase().includes(alvo)
  );
}

// O filtro por estado numa modalidade: pendente é sem rótulo, feita é com.
function passaNoFiltro(filtro, valor) {
  const rotulado = !!String(valor || "").trim();
  if (filtro === "pending") return !rotulado;
  if (filtro === "done") return rotulado;
  return true;
}

// Filtra as variáveis de um grupo pela busca e pelo estado, descartando as
// que ficaram sem nenhuma modalidade visível. Variável cujo NOME casa a
// busca sai inteira: a busca ali é por ela, não por uma modalidade dela. O
// estado vale sempre por modalidade.
function filtrarGrupo(variaveis, grupo, alvo, values, filtro = "all") {
  return variaveis
    .filter((v) => v.group === grupo)
    .map((v) => ({
      ...v,
      values: v.values.filter(
        (e) =>
          passaNoFiltro(filtro, values[e.key]) &&
          (casaVariavel(v, alvo, values[v.key]) || casa(e, alvo, values[e.key])),
      ),
    }))
    .filter((v) => v.values.length > 0);
}

// O editor inteiro do escopo, na subaba Metadados da aba. ``filterValues``
// é a foto do rascunho que o filtro e a busca leem (ver ``MasksTab``).
function MetadataScope({ inventario, erro, busca, filtro, values, filterValues, onChange, onSubmit, disabled, readOnly }) {
  const { t } = useTranslation("modeling");
  const [descritivasAbertas, setDescritivasAbertas] = React.useState(false);

  if (erro) return <div style={noteStyle}>⚠ {erro}</div>;
  if (!inventario) return <div className="nota-painel nota-painel--compacta">{t("refine.masks.metadata.loading")}</div>;

  const alvo = busca.trim().toLowerCase();
  const foto = filterValues || values;
  const analise = filtrarGrupo(inventario.variables, "analysis", alvo, foto, filtro);
  const descritivas = filtrarGrupo(inventario.variables, "descriptive", alvo, foto, filtro);
  const excluidas = inventario.excluded || [];

  if (!inventario.variables.length && !excluidas.length) {
    return <div style={noteStyle}>{t("refine.masks.metadata.none")}</div>;
  }

  const comum = { values, onChange, onSubmit, disabled, readOnly };
  return (
    <>
      <div className="mask-meta-group-title">
        {t("refine.masks.metadata.analysis")}{" "}
        <span className="mask-vocab-hint mono">{t("refine.masks.metadata.analysisHint")}</span>
      </div>
      {analise.length ? (
        analise.map((v) => <Variavel key={v.name} variavel={v} {...comum} />)
      ) : (
        <div style={noteStyle}>{t("refine.masks.metadata.noMatch")}</div>
      )}

      {descritivas.length > 0 && (
        <>
          <button
            type="button"
            className="mask-meta-group-title mask-meta-toggle"
            onClick={() => setDescritivasAbertas((v) => !v)}
          >
            {descritivasAbertas ? "▾" : "▸"} {t("refine.masks.metadata.descriptive")}
          </button>
          {descritivasAbertas && (
            <>
              <div className="mask-vocab-hint mono">{t("refine.masks.metadata.descriptiveHint")}</div>
              {descritivas.map((v) => (
                <Variavel key={v.name} variavel={v} {...comum} />
              ))}
            </>
          )}
        </>
      )}

      {excluidas.length > 0 && (
        <div style={noteStyle}>
          <strong>{t("refine.masks.metadata.excludedTitle")}</strong>{" "}
          {t("refine.masks.metadata.excludedHint")}
          <br />
          {excluidas.map((v, i) => (
            <React.Fragment key={v.name}>
              {i > 0 && " · "}
              {t("refine.masks.metadata.excludedItem", {
                name: v.name,
                n: v.modalities,
                reason: t(`refine.masks.metadata.reason.${v.reason}`),
              })}
            </React.Fragment>
          ))}
        </div>
      )}
    </>
  );
}

// Uma variável com suas modalidades. O cabeçalho carrega o nome original
// no ``title``: o nome que aparece na tela pode ter sido encurtado.
//
// O nome da variável é um campo próprio, ao lado do nome atual: "Gênero"
// vira "Gender" sem que nenhuma modalidade mude. Ele tem chave própria na
// máscara (``"*coluna"``), fora do espaço das modalidades. O nome atual é
// o rótulo da Etapa 01 quando o usuário renomeou a variável lá.
function Variavel({ variavel, values, onChange, onSubmit, disabled, readOnly }) {
  const { t } = useTranslation("modeling");
  const nomeAtual = variavel.wizard_label || variavel.name;
  return (
    <div className="mask-meta-var">
      <div className="mask-meta-var-head" title={variavel.original || variavel.name}>
        <span className="mask-meta-var-name">{nomeAtual}</span>
        <input
          className="input mono mask-meta-var-input"
          placeholder={t("refine.masks.metadata.namePlaceholder")}
          title={t("refine.masks.metadata.nameTitle")}
          value={values[variavel.key] || ""}
          readOnly={readOnly}
          disabled={disabled}
          onChange={(e) => onChange && onChange(variavel.key, e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && onSubmit) {
              e.preventDefault();
              onSubmit();
            }
          }}
        />
        <span className="mask-meta-var-count">
          {variavel.truncated
            ? t("refine.masks.metadata.truncated", {
                shown: variavel.values.length,
                total: variavel.total,
              })
            : variavel.values.length}
          {variavel.rare > 0 && ` · ${t("refine.masks.metadata.rare", { count: variavel.rare })}`}
        </span>
      </div>
      <div style={labelGridStyle}>
        {variavel.values.map((entrada) => (
          <Modalidade
            key={entrada.key}
            entrada={entrada}
            sugestao={comporComposto(values[variavel.key] || nomeAtual, entrada, variavel.group)}
            valor={values[entrada.key] || ""}
            onChange={onChange}
            onSubmit={onSubmit}
            disabled={disabled}
            readOnly={readOnly}
          />
        ))}
      </div>
    </div>
  );
}

// Uma modalidade: o que se lê hoje à esquerda, o rótulo da máscara à
// direita. Campo vazio herda o rótulo atual — mesmo contrato dos tópicos.
//
// O rótulo nomeia a LINHA INTEIRA, então o campo nasce preenchido com o
// composto canônico ao receber o foco: quem quer manter o nome da variável
// acrescenta o separador e o resto, quem não quer apaga tudo e escreve uma
// palavra só. As duas intenções cabem no mesmo campo.
//
// E volta a ficar vazio se sair do foco igual ao que entrou. Sem isso,
// tabular pela lista gravaria um rótulo explícito idêntico ao canônico em
// toda modalidade da tela — o que enche a máscara de ruído e, pior, tira o
// efeito do rótulo do NOME da variável, que só vale para quem não tem
// rótulo próprio.
function Modalidade({ entrada, sugestao, valor, onChange, onSubmit, disabled, readOnly }) {
  const { t } = useTranslation("modeling");
  const atual = entrada.label || t("refine.masks.metadata.boolean");
  return (
    <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
      <span className="mask-meta-modality" title={entrada.original || entrada.display}>
        {atual}
      </span>
      <input
        className="input mono"
        style={{ flex: 1, minWidth: 0, fontSize: 12, padding: "4px 8px" }}
        placeholder={sugestao}
        title={entrada.display}
        value={valor}
        readOnly={readOnly}
        disabled={disabled}
        onFocus={() => {
          if (!valor && !readOnly && onChange) onChange(entrada.key, sugestao);
        }}
        onBlur={() => {
          if (valor.trim() === sugestao && onChange) onChange(entrada.key, "");
        }}
        onChange={(e) => onChange && onChange(entrada.key, e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && onSubmit) {
            e.preventDefault();
            onSubmit();
          }
        }}
      />
    </div>
  );
}

export { MetadataScope, contarModalidades, useMetadataLabels };
