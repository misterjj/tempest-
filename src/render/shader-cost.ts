// Dev et tests : taille d'un shader une fois ses fonctions dépliées à chaque appel et ses boucles
// déroulées, comme le font Skia (pour son plafond) et le compilateur de Direct3D sous Windows. C'est
// elle, et non la longueur du code, qui fait durer une compilation. Unité : une opération.

const BUILTINS = /\b(?:length|dot|clamp|min|max|abs|mix|smoothstep|step|floor|fract|sin|cos|sqrt|exp|pow|normalize|distance|cross|radians|eval)\s*\(/g;
const OPERATORS = /[-+*/<>?]|==|&&|\|\|/g;

interface Fn {
  body: string;
}

const closing = (code: string, open: number) => {
  let depth = 0;
  for (let i = open; i < code.length; i++) {
    if (code[i] === "{") depth++;
    else if (code[i] === "}" && --depth === 0) return i;
  }
  return code.length;
};

export function shaderCost(sksl: string, entry = "main") {
  const code = sksl.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
  const functions = new Map<string, Fn>();
  const declaration = /\b(?:void|float|vec[234]|half4|bool|float[234])\s+(\w+)\s*\([^)]*\)\s*\{/g;
  for (let match = declaration.exec(code); match; match = declaration.exec(code)) {
    const open = match.index + match[0].length - 1;
    const end = closing(code, open);
    functions.set(match[1], { body: code.slice(open + 1, end) });
    declaration.lastIndex = end;
  }
  const memo = new Map<string, number>();
  const costOf = (name: string): number => {
    const known = memo.get(name);
    if (known !== undefined) return known;
    const cost = costOfBody(functions.get(name)!.body);
    memo.set(name, cost);
    return cost;
  };
  const costOfBody = (body: string): number => {
    const loop = /for\s*\(\s*int\s+\w+\s*=\s*0\s*;\s*\w+\s*<\s*(\d+)\s*;[^)]*\)\s*\{/.exec(body);
    if (loop) {
      const open = loop.index + loop[0].length - 1;
      const end = closing(body, open);
      return costOfBody(body.slice(0, loop.index)) + Number(loop[1]) * costOfBody(body.slice(open + 1, end)) + costOfBody(body.slice(end + 1));
    }
    let cost = (body.match(OPERATORS)?.length ?? 0) + (body.match(BUILTINS)?.length ?? 0);
    for (const [, name] of body.matchAll(/\b(\w+)\s*\(/g)) if (functions.has(name)) cost += costOf(name);
    return cost;
  };
  return { total: costOf(entry), of: (name: string) => (functions.has(name) ? costOf(name) : 0) };
}
