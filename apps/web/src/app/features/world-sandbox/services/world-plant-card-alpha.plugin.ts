import { MaterialDefines } from '@babylonjs/core/Materials/materialDefines';
import { MaterialPluginBase } from '@babylonjs/core/Materials/materialPluginBase';
import type { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import { ShaderLanguage } from '@babylonjs/core/Materials/shaderLanguage';
import cardsData from './world-plant-cards.data.json';

const PLUGIN_NAME = 'PlantCardAlpha';
const PLUGIN_PRIORITY = 220;
/** Recorte das fotos (metade do alfa). */
export const PLANT_CARD_ALPHA_CUTOFF = 0.5;
/** Quanto o alfa sobe por nível de redução da foto, para as folhas finas não sumirem de longe. */
export const PLANT_CARD_ALPHA_BOOST_PER_MIP = 0.08;

class PlantCardAlphaDefines extends MaterialDefines {
  PLANT_CARD_ALPHA = false;
}

function glslFloat(value: number): string {
  return Number.isInteger(value) ? value.toFixed(1) : String(value);
}

/**
 * Recorte dos cartazes das plantas com a cobertura das folhas finas preservada. Com o recorte
 * comum do PBR, a placa de vídeo reduz a foto para o tamanho da tela (mipmap) e as lâminas finas
 * viram uma média quase transparente: de longe o capim ficava falhado e ia adensando conforme o
 * herói andava (relato do Rodrigo, 2026-12-25). Aqui o alfa sobe com o nível de redução, como já
 * faz o shader das folhas das árvores, e o recorte é feito antes de qualquer conta de luz.
 */
export class PlantCardAlphaPlugin extends MaterialPluginBase {
  constructor(material: PBRMaterial) {
    super(material, PLUGIN_NAME, PLUGIN_PRIORITY, { PLANT_CARD_ALPHA: false });
    this._enable(true);
  }

  override getClassName(): string {
    return 'PlantCardAlphaPlugin';
  }

  override isCompatible(shaderLanguage: ShaderLanguage): boolean {
    return shaderLanguage === ShaderLanguage.GLSL || shaderLanguage === ShaderLanguage.WGSL;
  }

  override prepareDefines(defines: MaterialDefines): void {
    (defines as unknown as PlantCardAlphaDefines).PLANT_CARD_ALPHA = true;
  }

  override getCustomCode(
    shaderType: string,
    shaderLanguage?: ShaderLanguage,
  ): Record<string, string> | null {
    if (shaderType !== 'fragment') return null;
    const w = glslFloat(cardsData.cols * cardsData.tilePx);
    const h = glslFloat(cardsData.rows * cardsData.tilePx);
    const boost = glslFloat(PLANT_CARD_ALPHA_BOOST_PER_MIP);
    const cutoff = glslFloat(PLANT_CARD_ALPHA_CUTOFF);
    if (shaderLanguage === ShaderLanguage.WGSL) {
      return {
        CUSTOM_FRAGMENT_MAIN_BEGIN: `
#if defined(PLANT_CARD_ALPHA) && defined(ALBEDO)
  let plantCardTexel = fragmentInputs.vAlbedoUV * vec2f(${w}, ${h});
  let plantCardDx = dpdx(plantCardTexel);
  let plantCardDy = dpdy(plantCardTexel);
  let plantCardMip = max(0.5 * log2(max(dot(plantCardDx, plantCardDx), dot(plantCardDy, plantCardDy))), 0.0);
  let plantCardAlpha = textureSample(albedoSampler, albedoSamplerSampler, fragmentInputs.vAlbedoUV).a * (1.0 + plantCardMip * ${boost});
  if (plantCardAlpha < ${cutoff}) { discard; }
#endif
`,
      };
    }
    return {
      CUSTOM_FRAGMENT_MAIN_BEGIN: `
#if defined(PLANT_CARD_ALPHA) && defined(ALBEDO)
  vec2 plantCardTexel = vAlbedoUV * vec2(${w}, ${h});
  vec2 plantCardDx = dFdx(plantCardTexel);
  vec2 plantCardDy = dFdy(plantCardTexel);
  float plantCardMip = max(0.5 * log2(max(dot(plantCardDx, plantCardDx), dot(plantCardDy, plantCardDy))), 0.0);
  float plantCardAlpha = texture2D(albedoSampler, vAlbedoUV).a * (1.0 + plantCardMip * ${boost});
  if (plantCardAlpha < ${cutoff}) discard;
#endif
`,
    };
  }
}

export function attachPlantCardAlpha(material: PBRMaterial): PlantCardAlphaPlugin {
  return new PlantCardAlphaPlugin(material);
}
