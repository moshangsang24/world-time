export const createProgram = (
  gl: WebGL2RenderingContext,
  vertex: string,
  fragment: string
): WebGLProgram => {
  const program = gl.createProgram()!;
  for (const [type, source] of [
    [gl.VERTEX_SHADER, vertex],
    [gl.FRAGMENT_SHADER, fragment],
  ] as const) {
    const shader = gl.createShader(type)!;
    gl.shaderSource(shader, `#version 300 es\nprecision highp float;\n${source}`);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
    gl.deleteShader(shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS) && !gl.isContextLost()) {
    const logs = (gl.getAttachedShaders(program) ?? []).map(shader =>
      gl.getShaderInfoLog(shader)
    );
    throw new Error(`着色器编译失败：${logs.join('\n')}`);
  }
  return program;
};
