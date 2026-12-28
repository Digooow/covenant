/**
 * Escreve em WGSL as funções GLSL da cor do chão. As plantas do kit usam o PBR nativo em WGSL no
 * WebGPU; com uma conta só, traduzida aqui, chão, grama e plantas não saem do mesmo tom.
 */
const TYPES: Readonly<Record<string, string>> = {
  float: 'f32',
  vec2: 'vec2f',
  vec3: 'vec3f',
  vec4: 'vec4f',
};
const wgslType = (type: string): string => TYPES[type] ?? type;

function signatureToWgsl(line: string): string | null {
  const match = /^(float|vec[234]) (\w+)\((.*)\) \{$/.exec(line);
  if (!match) return null;
  const [, type = '', name = '', list = ''] = match;
  const params = list.split(', ').map((param) => param.split(' '));
  const head = params.map(([kind = '', id = '']) => `${id}In: ${wgslType(kind)}`).join(', ');
  // Em WGSL o parâmetro não muda de valor; em GLSL sim (`tone = mix(tone, ...)`).
  const copies = params.map(([, id = '']) => `  var ${id} = ${id}In;`).join('\n');
  return `fn ${name}(${head}) -> ${wgslType(type)} {\n${copies}`;
}

function lineToWgsl(line: string): string {
  return (
    signatureToWgsl(line) ??
    line
      .replace(/^( *)if \((.*?)\) return (.*);$/, '$1if ($2) { return $3; }')
      .replace(/= ([^?;]+) \? (.+) : (.+);$/, '= select($3, $2, $1);')
      .replace(/^( *)(float|vec[234]) (\w+) =/, (_, pad: string, type: string, name: string) =>
        [pad, 'var ', name, ': ', wgslType(type), ' ='].join(''),
      )
      .replace(/\bvec([234])\(/g, 'vec$1f(')
      .replace(/\btextureLod\((\w+), /g, 'textureSampleLevel($1, $1Sampler, ')
  );
}

export function groundToneToWgsl(glsl: string, samplers: readonly string[]): string {
  return glsl
    .split('\n')
    .flatMap((line) => {
      const sampler = samplers.find((name) => line === `uniform sampler2D ${name};`);
      return sampler
        ? [`var ${sampler}Sampler: sampler;`, `var ${sampler}: texture_2d<f32>;`]
        : [lineToWgsl(line)];
    })
    .join('\n');
}
