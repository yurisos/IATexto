// rail_label.jsx — rótulo do tópico editável no painel lateral da Etapa 08
//
// Duplo clique no item do tópico (ou o lápis, que só aparece com o mouse
// sobre ele) vira o rótulo num campo com o texto atual selecionado. Enter grava
// onde o rótulo é visto: na máscara exibida, se houver, senão no Original.
// Esc ou clicar fora cancela. Campo vazio volta ao rótulo de baixo (o
// automático no Original, o do Original na máscara).
//
// Quem decide o alvo é o backend (``POST /refine/labels/topic``); a tela só
// diz qual máscara acha que está exibida, para o pedido ser recusado se ela
// mudou. A resposta traz o sumário de tópicos já com o rótulo novo, e é a
// lista viva de tópicos que toda viz da etapa consulta para rotular
// (``topicos.js``): trocar a lista basta para rail, cabeçalho, redes,
// gráficos e modais acompanharem, sem refazer busca nenhuma.

import React from "react";
import { useTranslation } from "react-i18next";
import { useMascaraMudou } from "../mask_bus.js";

// Lápis do traço dos ícones do trilho.
function IconPencil() {
  return (
    <svg width="11" height="11" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M11.5 2.5 13.5 4.5 5.5 12.5 2.5 13.5 3.5 10.5Z" />
    </svg>
  );
}

// Onde a renomeação grava: ``{ pronto, mask, stale, recarregar }``, com
// ``mask`` nulo em Original. Relido a cada aviso de máscara, porque a pílula do
// cabeçalho e a Etapa 07 trocam a exibida sem remontar esta etapa.
function useAlvoDosRotulos(backend) {
  const [alvo, setAlvo] = React.useState({ pronto: false, mask: null, stale: false });
  const api = backend.api;
  const id = backend.project.id;
  const standalone = Boolean(backend.standalone);
  const carregar = React.useCallback(() => {
    if (standalone || !api.getMasks) return Promise.resolve();
    return api
      .getMasks(id)
      .then((doc) => {
        const ativa = (doc && doc.active) || null;
        const mascara = ativa ? (doc.masks || []).find((m) => m.name === ativa) : null;
        setAlvo({ pronto: true, mask: ativa, stale: Boolean(mascara && mascara.stale) });
      })
      .catch(() => setAlvo({ pronto: false, mask: null, stale: false }));
  }, [api, id, standalone]);
  React.useEffect(() => {
    carregar();
  }, [carregar]);
  useMascaraMudou(carregar);
  return { ...alvo, recarregar: carregar };
}

// Rótulo do item do trilho. ``onGravar(rotulo)`` faz o pedido e devolve a
// promessa; o campo fica aberto até ela resolver, e aberto com o erro no
// balão se ela falhar. A ref expõe ``abrir``: o duplo clique em qualquer
// ponto do item (as palavras abaixo do rótulo incluídas) abre o campo.
const RotuloDoTrilho = React.forwardRef(function RotuloDoTrilho({ tp, alvo, editavel, onGravar }, ref) {
  const { t } = useTranslation("results");
  const [editando, setEditando] = React.useState(false);
  const [valor, setValor] = React.useState("");
  const [gravando, setGravando] = React.useState(false);
  const [erro, setErro] = React.useState(null);
  const campo = React.useRef(null);
  const rotulo = tp.label || "";
  const pode = editavel && alvo.pronto && !alvo.stale;

  React.useEffect(() => {
    if (!editando || !campo.current) return;
    campo.current.focus();
    campo.current.select();
  }, [editando]);

  const abrir = () => {
    if (!pode) return;
    setValor(rotulo);
    setErro(null);
    setEditando(true);
  };
  React.useImperativeHandle(ref, () => ({ abrir }));
  const fechar = () => {
    setEditando(false);
    setErro(null);
  };
  const gravar = () => {
    const novo = valor.trim();
    if (novo === rotulo.trim()) return fechar();
    setGravando(true);
    setErro(null);
    onGravar(novo)
      .then(fechar)
      .catch((e) => setErro(e.message || String(e)))
      .finally(() => setGravando(false));
  };
  const aoTeclar = (e) => {
    if (e.key !== "Enter" && e.key !== "Escape") return;
    e.preventDefault();
    e.stopPropagation();
    if (gravando) return;
    if (e.key === "Enter") gravar();
    else fechar();
  };
  const parar = (e) => e.stopPropagation();

  if (editando) {
    return (
      <input
        ref={campo}
        type="text"
        className={"label r7-rail-input" + (erro ? " is-error" : "")}
        value={valor}
        maxLength={200}
        readOnly={gravando}
        placeholder={t(alvo.mask ? "rail.renameEmptyMask" : "rail.renameEmpty")}
        aria-label={t(alvo.mask ? "rail.renameInMask" : "rail.rename", { name: alvo.mask })}
        title={erro || undefined}
        onChange={(e) => setValor(e.target.value)}
        onKeyDown={aoTeclar}
        onBlur={() => { if (!gravando) fechar(); }}
        onClick={parar}
        onDoubleClick={parar}
      />
    );
  }

  const dica = alvo.stale && editavel ? `${rotulo}\n${t("rail.renameStale")}` : undefined;
  return (
    <>
      <span className="label" title={dica} onDoubleClick={(e) => { e.stopPropagation(); abrir(); }}>{rotulo}</span>
      {pode && (
        <button
          type="button"
          className="r7-rail-edit"
          title={t(alvo.mask ? "rail.renameInMask" : "rail.rename", { name: alvo.mask })}
          aria-label={t(alvo.mask ? "rail.renameInMask" : "rail.rename", { name: alvo.mask })}
          onClick={(e) => { e.stopPropagation(); abrir(); }}
        >
          <IconPencil />
        </button>
      )}
    </>
  );
});

export { RotuloDoTrilho, useAlvoDosRotulos };
