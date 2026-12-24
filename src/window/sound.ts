import { clamp } from './core/math';

/** 雨、风、雷都现场合成，没有音频文件。第一次打开时才创建 */
export class Ambience {
  private context: AudioContext | null = null;
  private master: GainNode | null = null;
  private rain: GainNode | null = null;
  private patter: GainNode | null = null;
  private wind: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  private nextDrip = 0;

  /** 要在点击事件里调用，否则浏览器不让出声 */
  setEnabled(enabled: boolean) {
    if (enabled && !this.context) this.create();
    const { context, master } = this;
    if (!context || !master) return;
    if (enabled) void context.resume();
    master.gain.cancelScheduledValues(context.currentTime);
    master.gain.setTargetAtTime(enabled ? 0.9 : 0, context.currentTime, 0.4);
  }

  /** 每帧跟着天气调整 */
  update(rain: number, snow: number, muffled: number) {
    const { context } = this;
    if (!context || context.state !== 'running') return;
    const now = context.currentTime;
    // 积雪吸声，街上会安静下来
    const open = 1 - 0.55 * muffled;
    this.rain?.gain.setTargetAtTime(0.34 * rain ** 0.8 * open, now, 0.6);
    this.patter?.gain.setTargetAtTime(0.16 * rain, now, 0.6);
    this.wind?.gain.setTargetAtTime(
      (0.028 + 0.05 * rain + 0.05 * snow) *
        (1 + 0.5 * Math.sin(now * 0.23) + 0.3 * Math.sin(now * 0.61)),
      now,
      0.8
    );
    // 近处的水珠打在玻璃和窗台上
    if (rain > 0.05 && now > this.nextDrip) {
      this.nextDrip = now + (0.03 + Math.random() * 0.22) / (0.3 + rain);
      this.tick(rain);
    }
  }

  thunder(distance: number) {
    const { context, master, noise } = this;
    if (!context || !master || !noise || context.state !== 'running') return;
    const start = context.currentTime + distance * 2.6;
    const source = this.play(noise, start, 0.55);
    const filter = context.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(520 - 340 * distance, start);
    filter.frequency.exponentialRampToValueAtTime(60, start + 5);
    const gain = context.createGain();
    gain.gain.setValueAtTime(0, start);
    let at = start;
    for (const level of [1, 0.35, 0.7, 0.3, 0.45, 0.12]) {
      at += 0.08 + Math.random() * 0.45;
      gain.gain.linearRampToValueAtTime(
        level * (1.5 - 0.9 * distance) * (0.8 + 0.4 * Math.random()),
        at
      );
    }
    gain.gain.exponentialRampToValueAtTime(0.0008, at + 3.5);
    source.connect(filter).connect(gain).connect(master);
    source.stop(at + 3.6);
  }

  dispose() {
    void this.context?.close();
    this.context = null;
  }

  // ---------- 内部 ----------

  private create() {
    const context = new AudioContext();
    this.context = context;
    this.master = context.createGain();
    this.master.gain.value = 0;
    this.master.connect(context.destination);

    // 粉红噪声：高频少一点，更像自然的声音
    const seconds = 6;
    this.noise = context.createBuffer(
      1,
      context.sampleRate * seconds,
      context.sampleRate
    );
    const data = this.noise.getChannelData(0);
    let [a, b, c] = [0, 0, 0];
    for (let index = 0; index < data.length; index++) {
      const white = Math.random() * 2 - 1;
      a = 0.997 * a + white * 0.03;
      b = 0.963 * b + white * 0.075;
      c = 0.57 * c + white * 0.27;
      data[index] = (a + b + c + white * 0.13) * 0.5;
    }
    // 首尾接上，循环时没有“啪”的一声
    const seam = Math.floor(context.sampleRate * 0.3);
    for (let index = 0; index < seam; index++) {
      const t = index / seam;
      const tail = data.length - seam + index;
      data[tail] = data[tail] * (1 - t) + data[index] * t;
    }

    this.rain = this.layer('lowpass', 2600, 1);
    this.patter = this.layer('bandpass', 5200, 1.4);
    this.wind = this.layer('bandpass', 260, 0.7);
  }

  private play(buffer: AudioBuffer, start: number, rate: number) {
    const source = this.context!.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    source.loopStart = 0.3;
    source.playbackRate.value = rate;
    source.start(start, Math.random() * 4);
    return source;
  }

  private layer(
    type: 'lowpass' | 'bandpass',
    frequency: number,
    rate: number
  ): GainNode {
    const context = this.context!;
    const filter = context.createBiquadFilter();
    filter.type = type;
    filter.frequency.value = frequency;
    filter.Q.value = type === 'bandpass' ? 0.6 : 0.2;
    const gain = context.createGain();
    gain.gain.value = 0;
    this.play(this.noise!, 0, rate)
      .connect(filter)
      .connect(gain)
      .connect(this.master!);
    return gain;
  }

  private tick(rain: number) {
    const context = this.context!;
    const now = context.currentTime;
    const tone = context.createOscillator();
    const pitch = 900 + Math.random() * 2600;
    tone.frequency.setValueAtTime(pitch, now);
    tone.frequency.exponentialRampToValueAtTime(pitch * 0.55, now + 0.05);
    const gain = context.createGain();
    gain.gain.setValueAtTime(clamp(0.006 + 0.02 * Math.random() * rain), now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.06);
    tone.connect(gain).connect(this.master!);
    tone.start(now);
    tone.stop(now + 0.07);
  }
}
