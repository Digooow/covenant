import type { PlatformModuleMeta } from '@covenant/shared';

const ICONS_BASE_PATH = '/assets/icons';

export const PLATFORM_MODULE_ICONS: Readonly<Record<PlatformModuleMeta['id'], string>> = {
  character: `${ICONS_BASE_PATH}/icon-helmet.png`,
  world: `${ICONS_BASE_PATH}/icon-map.png`,
  combat: `${ICONS_BASE_PATH}/icon-arena.png`,
};

export const HOME_HUB_ICON = `${ICONS_BASE_PATH}/icon-compass.png`;
export const DEVKIT_ASSISTANT_ICON = `${ICONS_BASE_PATH}/icon-chat.png`;
