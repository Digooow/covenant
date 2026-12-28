import {
  type SkyLightState,
  skyLightState as realSkyLightState,
} from '../services/world-sky-light.model';
import { VISTA_ENABLED } from './vista-mode';

/**
 * Luz da vista de dia: sol mais quente e forte, céu mais fraco e azul. A diferença entre os dois é
 * o que separa a encosta iluminada da sombreada; à noite nada muda.
 */
const VISTA_LIGHT = {
  KEY_GAIN: 1.12,
  FILL_GAIN: 0.78,
  FILL_TINT: [0.78, 0.92, 1.12],
} as const;

export function vistaLight(light: SkyLightState, enabled: boolean = VISTA_ENABLED): SkyLightState {
  if (!enabled || light.day <= 0) return light;
  const toward = (gain: number) => 1 + (gain - 1) * light.day;
  const [r, g, b] = light.fillColor;
  const [tr, tg, tb] = VISTA_LIGHT.FILL_TINT;
  return {
    ...light,
    keyIntensity: light.keyIntensity * toward(VISTA_LIGHT.KEY_GAIN),
    fillIntensity: light.fillIntensity * toward(VISTA_LIGHT.FILL_GAIN),
    fillColor: [r * toward(tr), g * toward(tg), b * toward(tb)],
  };
}

export type { SkyLightState } from '../services/world-sky-light.model';

/** Luz do céu real com o ajuste da vista, quando ela está ligada. */
export function skyLightState(...sky: Parameters<typeof realSkyLightState>): SkyLightState {
  return vistaLight(realSkyLightState(...sky));
}
