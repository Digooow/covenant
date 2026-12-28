/** Números fixos da especificação WebGPU (o navegador os tem como globais, o TypeScript não). */
export const GPU_BUFFER_USE = {
  MAP_READ: 0x0001,
  COPY_SRC: 0x0004,
  COPY_DST: 0x0008,
  UNIFORM: 0x0040,
  STORAGE: 0x0080,
} as const;

export const GPU_TEXTURE_USE = { SAMPLED: 0x04, STORAGE: 0x08 } as const;
export const GPU_MAP_READ = 0x0001;
