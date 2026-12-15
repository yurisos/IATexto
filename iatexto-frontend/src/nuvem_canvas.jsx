// nuvem_canvas.jsx — nuvem de palavras de um tópico desenhada no canvas, a
// partir do arranjo que o servidor calcula.
//
// O PNG do servidor sai do Pillow, que sem o ``raqm`` parte as sequências
// de emoji (🤦‍♀ vira 🤦 + ♀, a bandeira vira duas letras). Desenhando aqui,
// com a fonte de emoji do app, cada emoji sai inteiro, e o PNG baixado é
// o próprio canvas. O arranjo é o mesmo do PNG e do SVG (semente fixa).
//
// Sem arranjo (pacote exportado antes dele) ou sem a fonte em que ele foi
// medido (a ``IATexto Nuvem``, que não carregou), mostra o PNG do servidor.

import React, { forwardRef, useEffect, useImperativeHandle, useRef, useState } from "react";
import { baixarBlob } from "./exports/arquivos.js";
import { pngComDpi } from "./exports/png_dpi.js";
import { carregarFonte, desenharTermos } from "./network/node_cloud.js";

// Desenha ``layout`` em ``canvas`` na resolução da tela.
function desenhar(canvas, layout) {
  const escala = window.devicePixelRatio || 1;
  canvas.width = Math.round(layout.width * escala);
  canvas.height = Math.round(layout.height * escala);
  const ctx = canvas.getContext("2d");
  ctx.scale(escala, escala);
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, layout.width, layout.height);
  ctx.save();
  desenharTermos(ctx, layout, layout.width / 2, layout.height / 2, layout.width, layout.height);
  ctx.restore();
}

// ``layout`` é ``{ width, height, terms }``; ``imagemB64`` é o PNG de
// reserva. A ref expõe ``baixarPng(nome)``.
const NuvemCanvas = forwardRef(function NuvemCanvas(
  { layout, imagemB64, alt, className, style },
  ref,
) {
  const canvasRef = useRef(null);
  const [pronta, setPronta] = useState(false);
  const [semFonte, setSemFonte] = useState(false);

  useEffect(() => {
    if (!layout) return undefined;
    let cancelado = false;
    setPronta(false);
    setSemFonte(false);
    carregarFonte()
      .then(() => {
        if (cancelado || !canvasRef.current) return;
        desenhar(canvasRef.current, layout);
        setPronta(true);
      })
      .catch(() => { if (!cancelado) setSemFonte(true); });
    return () => { cancelado = true; };
  }, [layout]);

  useImperativeHandle(ref, () => ({
    baixarPng(nome) {
      const canvas = canvasRef.current;
      if (!canvas || !pronta) return;
      canvas.toBlob((blob) => {
        if (blob) pngComDpi(blob).then((comDpi) => baixarBlob(comDpi, nome));
      }, "image/png");
    },
  }), [pronta]);

  if (!layout || (semFonte && imagemB64)) {
    return imagemB64
      ? <img className={className} src={`data:image/png;base64,${imagemB64}`} alt={alt} style={style} />
      : null;
  }
  return (
    <canvas
      ref={canvasRef}
      className={className}
      role="img"
      aria-label={alt}
      style={{ aspectRatio: `${layout.width} / ${layout.height}`, width: layout.width, ...style }}
    />
  );
});

export { NuvemCanvas };
