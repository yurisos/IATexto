// plano_config.jsx · popover de um mapa semântico dos resultados ou de uma AC.
// É o mesmo formulário para os dois: o descritor do tipo
// (``planos_estado.js``) diz as camadas e os campos.
//
// Três colunas, na largura da rede de tópicos: o ajuste (2D/3D, extremos e o
// que só um dos dois tem) e as caixas de "Exibir"; o Top N de cada camada
// ligada e as variáveis; a aparência. No pacote (``standalone``) não há
// backend para refazer o recorte: fica só a aparência (e, no mapa, a
// compressão dos extremos).

import React, { useState } from "react";
import { useTranslation } from "react-i18next";
import { ConfigPopover, EditableNumber, PLOT_DIM_MIN_HEIGHT, PlotDimensions, PlotLabels, PlotPoints, SectionSwitch, SeletorDeVariaveis, Trilho, lerNaFaixa, opacidadeNoCampo, parseEscalaPontos, parseLimiteRotulos, parseOpacidade, parsePlotDimension, variaveisMarcadas } from "./orchestration/primitives.jsx";
import { FONTE_PADRAO, LIMITE_VISIVEIS_PADRAO, OPACIDADE_PONTO, OPACIDADE_TERMO } from "./charts/rotulos.js";
import { NETWORK_CONFIG_WIDTH_3COL } from "./network/config_popover.jsx";
import { AC, MAPA, calculoDoPlano } from "./planos_estado.js";

const FONTE = { min: 4, max: 50, padraoMin: FONTE_PADRAO.min, padraoMax: FONTE_PADRAO.max };
const ROTULO_DO_TOPICO = { min: 6, max: 50, padrao: 12 };
const PRESENCA = { min: 1, max: 100 };
// O 3D da AC precisa do terceiro eixo, que só existe a partir de 4 tópicos.
const MIN_TOPICOS_3D_DA_AC = 4;

const INPUT = {
  width: "100%", boxSizing: "border-box", padding: "3px 6px",
  fontFamily: "var(--mono)", fontSize: 12,
  border: "1px solid var(--border)", borderRadius: 3,
  background: "var(--surface)", color: "var(--ink)",
};
const ROTULO = { fontSize: 11, color: "var(--ink-3)" };
const SECAO = { ...ROTULO, textTransform: "uppercase", letterSpacing: "0.05em", marginBottom: 6 };
const NOVA_SECAO = { ...SECAO, marginTop: 10, paddingTop: 10, borderTop: "1px solid var(--line)" };
// ``minmax(0, …)`` nas duas faixas segura a largura do popover: com ``auto``
// cru, a faixa do rótulo não encolhe abaixo do próprio texto.
const GRADE = { display: "grid", gridTemplateColumns: "minmax(0, auto) minmax(0, 1fr)", gap: "5px 8px", alignItems: "center", marginBottom: 8 };

// Caixa de marcar com rótulo.
function Caixa({ rotulo, valor, onChange }) {
  return (
    <label style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 8, cursor: "pointer" }}>
      <input type="checkbox" checked={valor} onChange={(e) => onChange(e.target.checked)} />
      <span style={{ color: "var(--ink-2)", fontSize: 12 }}>{rotulo}</span>
    </label>
  );
}

// Linha rotulada de um campo numérico, na grade de duas faixas.
function Numero({ rotulo, valor, onChange, ...extra }) {
  return (
    <>
      <span style={ROTULO}>{rotulo}</span>
      <input type="number" value={valor} onChange={(e) => onChange(e.target.value)} style={INPUT} aria-label={rotulo} {...extra} />
    </>
  );
}

// Amostra de documentos por tópico, em porcentagem.
function Amostra({ valor, onChange }) {
  const { t } = useTranslation("results");
  return (
    <label style={{ display: "block", marginBottom: 10 }}>
      <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 4 }}>
        <span style={{ color: "var(--ink-2)", fontSize: 12 }}>{t("semanticMapConfig.samplePerTopic")}</span>
        <EditableNumber
          style={{ color: "var(--ink)", fontWeight: 600 }}
          inputClassName="val-input val-input--inline"
          value={Math.round(parseFloat(valor) * 100)}
          min={1}
          max={100}
          format={(v) => `${v}%`}
          onChange={(v) => onChange(v / 100)}
        />
      </div>
      <Trilho min={0.01} max={1} step={0.01} value={valor} onChange={(v) => onChange(Number(v))} />
    </label>
  );
}

// Presença mínima do termo na AC, empilhada: o rótulo leva a unidade e não
// cabe ao lado do campo.
function PresencaMinima({ valor, onChange }) {
  const { t } = useTranslation("results");
  return (
    <label style={{ display: "block", marginBottom: 10 }} title={t("afcConfig.minWordPresenceHint")}>
      <div style={{ ...ROTULO, marginBottom: 3 }}>{t("afcConfig.minWordPresence")}</div>
      <input type="number" {...PRESENCA} step="1" value={valor} onChange={(e) => onChange(e.target.value)} style={INPUT} />
    </label>
  );
}

// No mapa a compressão é do cliente, e vale também no pacote; na AC, do
// backend.
function ComprimirExtremos({ campos, com }) {
  const { t } = useTranslation("results");
  return <Caixa rotulo={t("afcConfig.reduceExtremes")} valor={campos.reduzir_extremos} onChange={com("reduzir_extremos")} />;
}

// O primeiro grupo: 2D/3D, comprimir extremos e o que é próprio do tipo
// (presença mínima na AC).
function Ajuste({ tipo, campos, com, nTopicos }) {
  const { t } = useTranslation("results");
  const sem3d = tipo === AC && nTopicos < MIN_TOPICOS_3D_DA_AC;
  return (
    <>
      <div style={SECAO}>{t(tipo === AC ? "afcConfig.caFit" : "semanticMapConfig.fit")}</div>
      <div style={{ marginBottom: 10 }}>
        <SectionSwitch
          options={[[2, "2D"], [3, "3D", sem3d && t("afcConfig.no3dHint")]]}
          value={sem3d ? 2 : campos.n_dim}
          onChange={com("n_dim")}
        />
      </div>
      {tipo === AC && <PresencaMinima valor={campos.min_presenca_palavra} onChange={com("min_presenca_palavra")} />}
      <ComprimirExtremos campos={campos} com={com} />
    </>
  );
}

// As caixas do que entra no plano.
function Exibir({ camadas, campos, com }) {
  const { t } = useTranslation("results");
  return (
    <>
      <div style={NOVA_SECAO}>{t("afcConfig.display")}</div>
      {camadas.map(({ campo, rotulo }) => (
        <Caixa key={campo} rotulo={t(rotulo)} valor={campos[campo]} onChange={com(campo)} />
      ))}
    </>
  );
}

// Os recortes das camadas ligadas: o Top N de cada uma, a amostra de
// documentos e, com as variáveis, quais delas. No mapa, o Top N de tópicos também vale para os documentos
// deles.
function Recortes({ tipo, camadas, campos, com, metadataVariables, categorias }) {
  const { t } = useTranslation("results");
  const comTopN = camadas.filter(({ campo, topN }) => topN && campos[campo]);
  return (
    <>
      {comTopN.length > 0 && (
        <>
          <div style={SECAO}>{t("afcConfig.topN")}</div>
          <div style={{ ...ROTULO, marginBottom: 4 }}>{t("afcConfig.contingency")}</div>
          <div style={GRADE}>
            {comTopN.map(({ rotulo, topN }) => (
              <Numero key={topN} rotulo={t(rotulo)} valor={campos[topN]} onChange={com(topN)} min={0} step={rotulo === "common:terms.words" ? 10 : 1} />
            ))}
          </div>
        </>
      )}
      {tipo === MAPA && campos.documentos && <Amostra valor={campos.amostra} onChange={com("amostra")} />}
      {metadataVariables.length > 0 && campos[tipo.variaveis] && (
        <>
          <div style={NOVA_SECAO}>{t("afcConfig.metadataVariables")}</div>
          <SeletorDeVariaveis
            variaveis={metadataVariables}
            selecao={campos.metadados_selecionados}
            onChange={com("metadados_selecionados")}
            rotulo={t("afcConfig.showOnPlane")}
            categorias={categorias}
            excluidas={campos.categorias_excluidas ?? []}
            onExcluidasChange={com("categorias_excluidas")}
          />
        </>
      )}
    </>
  );
}

// Os campos de aparência, comuns ao app e ao pacote. No mapa, os documentos
// têm a escala e a opacidade deles.
function Aparencia({ tipo, campos, com }) {
  const { t } = useTranslation("results");
  const pontos = (rotulo, grupo) => ({
    rotulo,
    escala: campos[`escala_${grupo}`],
    onEscala: com(`escala_${grupo}`),
    opacidade: campos[`opacidade_${grupo}`],
    onOpacidade: com(`opacidade_${grupo}`),
  });
  return (
    <>
      <div style={SECAO}>{t("afcConfig.fontSize")}</div>
      <div style={GRADE}>
        <Numero rotulo={t("afcConfig.min")} valor={campos.font_size_min} onChange={com("font_size_min")} min={FONTE.min} max={FONTE.max} step={1} />
        <Numero rotulo={t("afcConfig.max")} valor={campos.font_size_max} onChange={com("font_size_max")} min={FONTE.min} max={FONTE.max} step={1} />
        <Numero rotulo={t("afcConfig.circleLabels")} valor={campos.topic_label_size} onChange={com("topic_label_size")} min={ROTULO_DO_TOPICO.min} max={ROTULO_DO_TOPICO.max} step={1} />
      </div>
      <PlotLabels
        limite={campos.limite_rotulos}
        onLimiteChange={com("limite_rotulos")}
        folga={campos.folga_rotulos}
        onFolgaChange={com("folga_rotulos")}
        limiteVariaveis={campos.limite_rotulos_variaveis}
        onLimiteVariaveisChange={com("limite_rotulos_variaveis")}
      />
      <PlotPoints
        linhas={tipo === MAPA
          ? [pontos(t("common:terms.documents"), "documentos"), pontos(t("app:plotPoints.termsAndVariables"), "pontos")]
          : [pontos(null, "pontos")]}
      />
      <PlotDimensions width={campos.width} onWidthChange={com("width")} height={campos.height} onHeightChange={com("height")} />
    </>
  );
}

// Valores iniciais dos campos, a partir da config do plano.
function camposDe(tipo, config) {
  return {
    ...calculoDoPlano(tipo, config),
    reduzir_extremos: config?.reduzir_extremos ?? false,
    font_size_min: config?.font_size_min ?? FONTE.padraoMin,
    font_size_max: config?.font_size_max ?? FONTE.padraoMax,
    topic_label_size: config?.topic_label_size ?? ROTULO_DO_TOPICO.padrao,
    limite_rotulos: config?.limite_rotulos ?? LIMITE_VISIVEIS_PADRAO,
    limite_rotulos_variaveis: config?.limite_rotulos_variaveis ?? LIMITE_VISIVEIS_PADRAO,
    folga_rotulos: config?.folga_rotulos ?? "normal",
    escala_pontos: config?.escala_pontos ?? 1,
    opacidade_pontos: opacidadeNoCampo(config?.opacidade_pontos ?? OPACIDADE_TERMO),
    ...(tipo === MAPA ? {
      escala_documentos: config?.escala_documentos ?? config?.escala_pontos ?? 1,
      opacidade_documentos: opacidadeNoCampo(config?.opacidade_documentos ?? OPACIDADE_PONTO),
    } : {}),
    width: config?.width ?? "",
    height: config?.height ?? "",
  };
}

// A aparência lida dos campos, com as faixas aplicadas. Máximo da fonte
// abaixo do mínimo sobe até ele.
function aparenciaDe(tipo, campos) {
  const fonteMin = lerNaFaixa(campos.font_size_min, FONTE.min, FONTE.max, FONTE.padraoMin, { inteiro: false });
  const fonteMax = lerNaFaixa(campos.font_size_max, FONTE.min, FONTE.max, FONTE.padraoMax, { inteiro: false });
  return {
    reduzir_extremos: campos.reduzir_extremos,
    font_size_min: fonteMin,
    font_size_max: Math.max(fonteMax, fonteMin),
    topic_label_size: lerNaFaixa(campos.topic_label_size, ROTULO_DO_TOPICO.min, ROTULO_DO_TOPICO.max, ROTULO_DO_TOPICO.padrao),
    limite_rotulos: parseLimiteRotulos(campos.limite_rotulos),
    limite_rotulos_variaveis: parseLimiteRotulos(campos.limite_rotulos_variaveis),
    folga_rotulos: campos.folga_rotulos,
    escala_pontos: parseEscalaPontos(campos.escala_pontos),
    opacidade_pontos: parseOpacidade(campos.opacidade_pontos, OPACIDADE_TERMO),
    ...(tipo === MAPA ? {
      escala_documentos: parseEscalaPontos(campos.escala_documentos),
      opacidade_documentos: parseOpacidade(campos.opacidade_documentos, OPACIDADE_PONTO),
    } : {}),
    width: parsePlotDimension(campos.width),
    height: parsePlotDimension(campos.height, PLOT_DIM_MIN_HEIGHT),
  };
}

// O cálculo lido dos campos. Nenhuma variável marcada desliga a camada (na
// API, lista vazia quer dizer todas); Top N vazio vale 0, todos. No mapa, sem
// a camada de tópicos o Top N deles não corta os documentos: o campo não está
// à vista.
function calculoDe(tipo, campos, variaveis, nTopicos) {
  const marcadas = variaveisMarcadas(variaveis, campos.metadados_selecionados);
  const comVariaveis = campos[tipo.variaveis] && marcadas.length > 0;
  const tetos = tipo.camadas.filter(({ topN }) => topN).map(({ topN }) => [topN, Math.max(parseInt(campos[topN], 10) || 0, 0)]);
  return {
    ...calculoDoPlano(tipo, campos),
    ...Object.fromEntries(tetos),
    ...(tipo === MAPA ? {
      amostra: lerNaFaixa(campos.amostra, 0.01, 1, 1, { inteiro: false }),
      ...(campos.topicos ? {} : { top_n_topicos: 0 }),
    } : {}),
    ...(tipo === AC ? {
      min_presenca_palavra: lerNaFaixa(campos.min_presenca_palavra, PRESENCA.min, PRESENCA.max, tipo.padrao.min_presenca_palavra),
      n_dim: nTopicos < MIN_TOPICOS_3D_DA_AC ? 2 : campos.n_dim,
    } : {}),
    [tipo.variaveis]: comVariaveis,
    metadados_selecionados: comVariaveis && marcadas.length < variaveis.length ? marcadas : null,
    categorias_excluidas: comVariaveis && campos.categorias_excluidas?.length ? campos.categorias_excluidas : null,
  };
}

// O popover. ``tipo`` é ``MAPA`` ou ``AC``; ``config``, a do plano em edição,
// ou a de partida de um novo; ``metadataVariables``, as variáveis categóricas
// do projeto, e ``categorias``, os valores de cada uma.
export function PlanoConfig({ tipo, open, anchorRef, config, onApply, onClose, title, nTopicos = 0, metadataVariables = [], categorias = {}, standalone = false }) {
  const [campos, setCampos] = useState(() => camposDe(tipo, config));
  const com = (chave) => (v) => setCampos((atuais) => ({ ...atuais, [chave]: v }));
  const aplicar = () => onApply({
    ...(standalone ? calculoDoPlano(tipo, config) : calculoDe(tipo, campos, metadataVariables, nTopicos)),
    ...aparenciaDe(tipo, campos),
  });
  const popover = { open, anchorRef, onClose, onSubmit: aplicar, title };

  if (standalone) {
    return (
      <ConfigPopover {...popover} width={280}>
        {tipo === MAPA && <ComprimirExtremos campos={campos} com={com} />}
        <Aparencia tipo={tipo} campos={campos} com={com} />
      </ConfigPopover>
    );
  }
  const camadas = tipo.camadas.filter(({ campo }) => campo !== tipo.variaveis || metadataVariables.length > 0);
  return (
    <ConfigPopover {...popover} width={NETWORK_CONFIG_WIDTH_3COL} fixarLargura>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: "0 18px" }}>
        <div>
          <Ajuste tipo={tipo} campos={campos} com={com} nTopicos={nTopicos} />
          <Exibir camadas={camadas} campos={campos} com={com} />
        </div>
        <div><Recortes tipo={tipo} camadas={camadas} campos={campos} com={com} metadataVariables={metadataVariables} categorias={categorias} /></div>
        <div><Aparencia tipo={tipo} campos={campos} com={com} /></div>
      </div>
    </ConfigPopover>
  );
}
