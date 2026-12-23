/**
 * Giro da câmera do mundo com o botão direito ou do meio do mouse.
 *
 * Não passa pelo input de ponteiro do Babylon. Com pointer lock ele só gira se registrou o
 * aperto do botão, e apaga esse registro quando a janela perde o foco. Na primeira trava do
 * ponteiro o navegador mostra o aviso "Esc para sair" e a janela perde o foco por um instante,
 * então o primeiro arraste com o botão direito não girava nada. Aqui o arraste vale enquanto
 * `buttons` disser que o botão segue apertado, com ou sem trava, e cada movimento soma o
 * deslocamento no mesmo acumulador que o Babylon usa, com a mesma sensibilidade.
 */
export const MOUSE_ORBIT_DRAG = {
  RIGHT_BUTTON: 2,
  RIGHT_MASK: 2,
  MIDDLE_BUTTON: 1,
  MIDDLE_MASK: 4,
} as const;

const MOUSE_POINTER_TYPES = new Set(['mouse', 'pen']);

export interface OrbitDragCamera {
  readonly movement: {
    activeInput: boolean;
    readonly rotationAccumulatedPixels: { x: number; y: number };
  };
}

export function orbitButtonMask(button: number): number {
  if (button === MOUSE_ORBIT_DRAG.RIGHT_BUTTON) return MOUSE_ORBIT_DRAG.RIGHT_MASK;
  if (button === MOUSE_ORBIT_DRAG.MIDDLE_BUTTON) return MOUSE_ORBIT_DRAG.MIDDLE_MASK;
  return 0;
}

export function bindMouseOrbitDrag(
  canvas: HTMLCanvasElement,
  camera: OrbitDragCamera,
  sensibility: number,
): () => void {
  const page = canvas.ownerDocument;
  let heldMask = 0;

  const onPointerDown = (event: PointerEvent) => {
    if (!MOUSE_POINTER_TYPES.has(event.pointerType)) return;
    heldMask |= orbitButtonMask(event.button);
  };
  const onPointerMove = (event: PointerEvent) => {
    if (heldMask === 0) return;
    // O navegador pode engolir o pointerup (trava do ponteiro, foco perdido); `buttons` não mente.
    heldMask &= event.buttons;
    if (heldMask === 0) return;
    const rotation = camera.movement.rotationAccumulatedPixels;
    rotation.x -= (event.movementX || 0) / sensibility;
    rotation.y -= (event.movementY || 0) / sensibility;
    camera.movement.activeInput = true;
  };
  const onPointerUp = (event: PointerEvent) => {
    heldMask &= ~orbitButtonMask(event.button);
  };
  const onPointerCancel = () => {
    heldMask = 0;
  };

  canvas.addEventListener('pointerdown', onPointerDown);
  page.addEventListener('pointermove', onPointerMove);
  page.addEventListener('pointerup', onPointerUp);
  page.addEventListener('pointercancel', onPointerCancel);

  return () => {
    heldMask = 0;
    canvas.removeEventListener('pointerdown', onPointerDown);
    page.removeEventListener('pointermove', onPointerMove);
    page.removeEventListener('pointerup', onPointerUp);
    page.removeEventListener('pointercancel', onPointerCancel);
  };
}
