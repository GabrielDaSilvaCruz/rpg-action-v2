// O navegador pode conceder a captura depois que o botão já foi solto.
export function createAimPointer(canvas: HTMLCanvasElement, onLost: () => void) {
  const doc = canvas.ownerDocument;
  let wanted = false;
  let acquired = false;
  const locked = () => doc.pointerLockElement === canvas;
  const change = () => {
    if (locked()) {
      if (!wanted) doc.exitPointerLock();
      else acquired = true;
    } else if (acquired) {
      acquired = false;
      onLost();
    }
  };
  function release() {
    wanted = acquired = false;
    if (locked()) doc.exitPointerLock();
  }
  doc.addEventListener('pointerlockchange', change);
  return {
    locked,
    request() {
      wanted = true;
      // Sem suporte ou permissão, continua valendo o arrasto comum.
      try {
        canvas.requestPointerLock?.()?.then(change).catch(() => {});
      } catch {
        // Alguns navegadores recusam a captura de forma síncrona.
      }
    },
    release,
    dispose() {
      release();
      doc.removeEventListener('pointerlockchange', change);
    },
  };
}
