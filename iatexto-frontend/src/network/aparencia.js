// aparencia.js — campos da configuração das redes que só mudam o desenho.
//
// A configuração de uma rede mistura o que vai ao cálculo (janela, medida,
// comunidades, cortes) com o que só decide como os nós e as ligações são
// pintados (formato, tamanhos, larguras, contraste). Mudar um campo de
// aparência não pede dados novos nem uma rede nova: a rede viva recebe o
// estilo novo nó a nó e ligação a ligação, e zoom, disposição, seleção e
// física continuam onde estavam.
//
// A chave que decide buscar ou remontar é a configuração SEM os campos de
// aparência, e não uma lista dos campos de cálculo: um campo novo que ficar
// fora da lista de aparência só custa uma remontagem, enquanto um campo de
// cálculo esquecido deixaria a rede desatualizada.

import { useEffect, useMemo, useRef } from "react";

// Cópia de ``config`` sem os ``campos``.
function semCampos(config, campos) {
  const resto = { ...(config || {}) };
  campos.forEach((campo) => delete resto[campo]);
  return resto;
}

// Só os ``campos`` de ``config``, na ordem da lista.
function soCampos(config, campos) {
  return Object.fromEntries(campos.map((campo) => [campo, config?.[campo]]));
}

// Chave da configuração sem a aparência: muda só quando um campo de
// cálculo (ou de montagem) muda.
function chaveSemAparencia(config, campos) {
  return JSON.stringify(semCampos(config, campos));
}

// Aparência corrente de uma rede: o objeto dos ``campos`` de ``config``,
// estável enquanto o conteúdo não muda. O efeito que monta a rede lê
// ``ref.current`` em vez de pôr a aparência nas dependências e registra
// em ``aplicada.current`` a aparência com que a rede nasceu (``null`` ao
// desmontar).
function useAparencia(config, campos) {
  const chave = JSON.stringify(soCampos(config, campos));
  const aparencia = useMemo(() => JSON.parse(chave), [chave]);
  const ref = useRef(aparencia);
  ref.current = aparencia;
  const aplicada = useRef(null);
  return { aparencia, ref, aplicada };
}

// Leva cada mudança de aparência à rede que já está na tela, por
// ``aplicar(aparencia)``. Não faz nada sem rede montada nem quando a rede
// acabou de nascer com essa aparência. Vai DEPOIS do efeito que monta a
// rede: os efeitos rodam na ordem em que foram declarados, e numa troca de
// dados e de aparência ao mesmo tempo a rede nova já nasce certa.
function useAplicarAparencia({ aparencia, aplicada }, aplicar) {
  const aplicarRef = useRef(aplicar);
  aplicarRef.current = aplicar;
  useEffect(() => {
    if (aplicada.current == null || aplicada.current === aparencia) return;
    aplicarRef.current(aparencia);
    aplicada.current = aparencia;
  }, [aparencia, aplicada]);
}

export { chaveSemAparencia, semCampos, soCampos, useAparencia, useAplicarAparencia };
