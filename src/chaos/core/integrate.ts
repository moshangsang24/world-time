export type Derivative = (state: Float64Array, out: Float64Array) => void;

/** 四阶龙格–库塔。缓冲区复用，几百个系统每帧算几步也不产生垃圾 */
export const createStepper = (size: number, derivative: Derivative) => {
  const k1 = new Float64Array(size);
  const k2 = new Float64Array(size);
  const k3 = new Float64Array(size);
  const k4 = new Float64Array(size);
  const probe = new Float64Array(size);
  return (state: Float64Array, dt: number) => {
    derivative(state, k1);
    for (let i = 0; i < size; i++) probe[i] = state[i] + (dt / 2) * k1[i];
    derivative(probe, k2);
    for (let i = 0; i < size; i++) probe[i] = state[i] + (dt / 2) * k2[i];
    derivative(probe, k3);
    for (let i = 0; i < size; i++) probe[i] = state[i] + dt * k3[i];
    derivative(probe, k4);
    for (let i = 0; i < size; i++) {
      state[i] += (dt / 6) * (k1[i] + 2 * k2[i] + 2 * k3[i] + k4[i]);
    }
  };
};
