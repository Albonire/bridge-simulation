import * as THREE from 'three';
import { MaterialId, WATER_LEVEL_Y } from '../simulation/trussEngine';
import {
  AudioInputState,
  computeAudioMix,
  computeDeckSeamThumpGain,
} from '../audio/audioParams';

/**
 * Cinema-grade procedural 3D spatial audio engine built natively on Three.js AudioListener,
 * THREE.Audio, and THREE.PositionalAudio (100% Web Audio API synthesis, zero external assets).
 *
 * Acoustic architecture:
 * - Master soft DynamicsCompressor + procedural Stereo Canyon Gorge Convolver Reverb (cliff slapback + valley tail)
 * - Dual-band alpine canyon wind (deep sub-rumble + swirling mid-rush + dual-harmonic aeolian steel truss whistle)
 * - Layered alpine river flow (deep rapids body + sparkling foam ripples)
 * - Heavy 4-stroke turbocharged diesel ballast truck (waveshaped chug + cylinder modulation + turbo whine + asphalt tires + dual-axle bridge joint thumps)
 * - 3-tier physically modeled structural stress acoustics (clamped-beam modal steel pings, stick-slip torsion groans, plastic rivet-pop crackles)
 * - 5-layer fracture/buckling rupture impacts (sub shockwave + shear crack + 4-partial modal steel clang + cascading debris/concrete patter + canyon echo)
 */
export class BridgeAudioEngine {
  private listener: THREE.AudioListener;
  private camera: THREE.Camera;
  private riverAnchor: THREE.Object3D;
  private truckAnchor: THREE.Object3D;
  private stressAnchor: THREE.Object3D;
  private eventAnchor: THREE.Object3D;

  private initialized = false;
  private disposed = false;
  private muted = false;

  // Master dynamics & procedural stereo canyon reverb send
  private reverbNode: ConvolverNode | null = null;
  private reverbSendGain: GainNode | null = null;
  private compressorNode: DynamicsCompressorNode | null = null;

  // Continuous Three.js audio nodes & Web Audio modulation handles
  private windAudio: THREE.Audio | null = null;
  private windGainNode: GainNode | null = null;
  private windSubGainNode: GainNode | null = null;
  private windLowFilter: BiquadFilterNode | null = null;
  private windBandFilter: BiquadFilterNode | null = null;
  private whistleOscA: OscillatorNode | null = null;
  private whistleOscB: OscillatorNode | null = null;
  private whistleGainNode: GainNode | null = null;
  private whistleFilter: BiquadFilterNode | null = null;

  private riverAudio: THREE.PositionalAudio | null = null;
  private riverGainNode: GainNode | null = null;

  private truckAudio: THREE.PositionalAudio | null = null;
  private tireGainNode: GainNode | null = null;
  private tireFilter: BiquadFilterNode | null = null;
  private engineOscA: OscillatorNode | null = null;
  private engineOscB: OscillatorNode | null = null;
  private engineChugLfo: OscillatorNode | null = null;
  private engineFilter: BiquadFilterNode | null = null;
  private engineGainNode: GainNode | null = null;
  private turboOsc: OscillatorNode | null = null;
  private turboGainNode: GainNode | null = null;

  private creakAudio: THREE.PositionalAudio | null = null;
  private eventAudio: THREE.PositionalAudio | null = null;

  private pinkNoiseBuffer: AudioBuffer | null = null;
  private whiteNoiseBuffer: AudioBuffer | null = null;
  private brownNoiseBuffer: AudioBuffer | null = null;

  private creakAccumulator = 0;
  private lastSeamIndex = -999;

  constructor(
    camera: THREE.Camera,
    scene: THREE.Scene,
    truckGroup: THREE.Object3D,
    initiallyMuted = false
  ) {
    this.camera = camera;
    this.muted = initiallyMuted;
    this.listener = new THREE.AudioListener();
    this.camera.add(this.listener);

    this.riverAnchor = new THREE.Object3D();
    this.riverAnchor.position.set(0, WATER_LEVEL_Y, 0);
    scene.add(this.riverAnchor);

    this.truckAnchor = truckGroup;

    this.stressAnchor = new THREE.Object3D();
    this.stressAnchor.position.set(0, 2.5, 0);
    scene.add(this.stressAnchor);

    this.eventAnchor = new THREE.Object3D();
    scene.add(this.eventAnchor);
  }

  public unlock(): void {
    if (this.disposed) return;

    try {
      const ctx = this.listener.context;
      if (ctx.state === 'suspended') {
        void ctx.resume();
      }
      if (!this.initialized) {
        this.buildAudioGraph(ctx);
        this.initialized = true;
      }
      this.applyMasterMute(ctx);
    } catch {
      // Gracefully ignore in headless / audio-restricted environments
    }
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (!this.muted) {
      this.unlock();
    } else if (this.initialized) {
      this.applyMasterMute(this.listener.context);
    }
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public isReady(): boolean {
    return this.initialized && this.listener.context.state === 'running';
  }

  private applyMasterMute(ctx: AudioContext): void {
    const now = ctx.currentTime;
    const target = this.muted ? 0 : 0.9;
    this.listener.gain.gain.cancelScheduledValues(now);
    this.listener.gain.gain.setTargetAtTime(target, now, 0.04);
  }

  private createNoiseAndImpulseBuffers(ctx: AudioContext): AudioBuffer {
    const sr = ctx.sampleRate;
    const duration = 3.2;
    const length = Math.floor(sr * duration);

    // 1. Pink noise (wind mid-rush, river body, asphalt rolling)
    const pinkBuf = ctx.createBuffer(1, length, sr);
    const pinkData = pinkBuf.getChannelData(0);
    let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.99886 * b0 + white * 0.0555179;
      b1 = 0.99332 * b1 + white * 0.0750759;
      b2 = 0.96900 * b2 + white * 0.1538520;
      b3 = 0.86650 * b3 + white * 0.3104856;
      b4 = 0.55000 * b4 + white * 0.5329522;
      b5 = -0.7616 * b5 - white * 0.0168980;
      pinkData[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.085;
      b6 = white * 0.115926;
    }

    // 2. Brown noise (deep canyon wind sub-rumble & turbulent river bass)
    const brownBuf = ctx.createBuffer(1, length, sr);
    const brownData = brownBuf.getChannelData(0);
    let lastBrown = 0;
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
      lastBrown = (lastBrown + 0.028 * white) / 1.028;
      brownData[i] = lastBrown * 2.4;
    }

    const fade = Math.min(2048, Math.floor(length / 8));
    for (let i = 0; i < fade; i++) {
      const t = i / fade;
      pinkData[length - fade + i] = pinkData[length - fade + i] * (1 - t) + pinkData[i] * t;
      brownData[length - fade + i] = brownData[length - fade + i] * (1 - t) + brownData[i] * t;
    }
    this.pinkNoiseBuffer = pinkBuf;
    this.brownNoiseBuffer = brownBuf;

    // 3. White noise (metal shear cracks, rivet pops, river rapids sparkle, debris patter)
    const whiteBuf = ctx.createBuffer(1, Math.floor(sr * 1.8), sr);
    const whiteData = whiteBuf.getChannelData(0);
    for (let i = 0; i < whiteData.length; i++) {
      whiteData[i] = (Math.random() * 2 - 1) * 0.72;
    }
    this.whiteNoiseBuffer = whiteBuf;

    // 4. Procedural Stereo Canyon Gorge Impulse Response (cliff-wall slapbacks + 1.5s valley decay)
    const irDur = 1.55;
    const irLen = Math.floor(sr * irDur);
    const irBuf = ctx.createBuffer(2, irLen, sr);
    for (let ch = 0; ch < 2; ch++) {
      const chData = irBuf.getChannelData(ch);
      let lp = 0;
      for (let i = 0; i < irLen; i++) {
        const t = i / sr;
        const decay = Math.exp(-t * 2.85);
        const raw = (Math.random() * 2 - 1) * decay;
        // Progressive high-frequency air absorption over canyon distance
        const alpha = 0.22 + 0.55 * Math.exp(-t * 3.0);
        lp = lp + alpha * (raw - lp);
        chData[i] = lp * 0.42;
      }
      // Distinct left/right canyon cliff-wall early slapback echoes
      const taps =
        ch === 0
          ? [
              [0.048, 0.36],
              [0.115, 0.24],
              [0.21, 0.14],
            ]
          : [
              [0.062, 0.34],
              [0.138, 0.22],
              [0.245, 0.13],
            ];
      for (const [tapSec, tapGain] of taps) {
        const idx = Math.floor(tapSec * sr);
        for (let j = 0; j < 180 && idx + j < irLen; j++) {
          const env = Math.sin((j / 180) * Math.PI);
          chData[idx + j] += (Math.random() * 2 - 1) * tapGain * env;
        }
      }
    }
    return irBuf;
  }

  private createSaturationCurve(amount: number): Float32Array<ArrayBuffer> {
    const samples = 256;
    const curve = new Float32Array(new ArrayBuffer(samples * 4));
    for (let i = 0; i < samples; i++) {
      const x = (i * 2) / samples - 1;
      curve[i] = ((1 + amount) * x) / (1 + amount * Math.abs(x));
    }
    return curve;
  }

  private buildAudioGraph(ctx: AudioContext): void {
    const canyonIr = this.createNoiseAndImpulseBuffers(ctx);
    if (!this.pinkNoiseBuffer || !this.brownNoiseBuffer || !this.whiteNoiseBuffer) return;

    // Master dynamics compressor & canyon reverb send routed into AudioListener master gain
    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.value = -12;
    compressor.knee.value = 18;
    compressor.ratio.value = 4.5;
    compressor.attack.value = 0.004;
    compressor.release.value = 0.16;

    const reverb = ctx.createConvolver();
    reverb.buffer = canyonIr;

    const reverbSend = ctx.createGain();
    reverbSend.gain.value = 0.36;

    const reverbReturnFilter = ctx.createBiquadFilter();
    reverbReturnFilter.type = 'lowpass';
    reverbReturnFilter.frequency.value = 2600;

    reverbSend.connect(reverb);
    reverb.connect(reverbReturnFilter);
    reverbReturnFilter.connect(compressor);
    compressor.connect(this.listener.gain);

    this.reverbNode = reverb;
    this.reverbSendGain = reverbSend;
    this.compressorNode = compressor;

    // 1. DUAL-BAND CANYON WIND + DUAL-HARMONIC AEOLIAN TRUSS WHISTLE
    const windAudio = new THREE.Audio(this.listener);
    const windBus = ctx.createGain();
    windBus.gain.value = 1.0;

    // 1a. Mid-frequency swirling gorge wind
    const windSrc = ctx.createBufferSource();
    windSrc.buffer = this.pinkNoiseBuffer;
    windSrc.loop = true;

    const windLowFilter = ctx.createBiquadFilter();
    windLowFilter.type = 'lowpass';
    windLowFilter.frequency.value = 440;
    windLowFilter.Q.value = 0.7;

    const windBandFilter = ctx.createBiquadFilter();
    windBandFilter.type = 'bandpass';
    windBandFilter.frequency.value = 340;
    windBandFilter.Q.value = 1.1;

    const windGain = ctx.createGain();
    windGain.gain.value = 0.04;

    windSrc.connect(windLowFilter);
    windLowFilter.connect(windBandFilter);
    windBandFilter.connect(windGain);
    windGain.connect(windBus);

    // 1b. Deep low-frequency gorge draft pressure rumble
    const windSubSrc = ctx.createBufferSource();
    windSubSrc.buffer = this.brownNoiseBuffer;
    windSubSrc.loop = true;
    const windSubFilter = ctx.createBiquadFilter();
    windSubFilter.type = 'lowpass';
    windSubFilter.frequency.value = 150;
    const windSubGain = ctx.createGain();
    windSubGain.gain.value = 0.03;
    windSubSrc.connect(windSubFilter);
    windSubFilter.connect(windSubGain);
    windSubGain.connect(windBus);

    // 1c. Dual-harmonic aeolian whistling through steel I-beam flanges
    const whistleOscA = ctx.createOscillator();
    whistleOscA.type = 'sine';
    whistleOscA.frequency.value = 480;
    const whistleOscB = ctx.createOscillator();
    whistleOscB.type = 'triangle';
    whistleOscB.frequency.value = 720;

    const whistleFilter = ctx.createBiquadFilter();
    whistleFilter.type = 'bandpass';
    whistleFilter.frequency.value = 500;
    whistleFilter.Q.value = 7.2;

    const whistleGain = ctx.createGain();
    whistleGain.gain.value = 0;

    whistleOscA.connect(whistleFilter);
    whistleOscB.connect(whistleFilter);
    whistleFilter.connect(whistleGain);
    whistleGain.connect(windBus);

    windAudio.setNodeSource(windBus as unknown as AudioScheduledSourceNode);
    windSrc.start();
    windSubSrc.start();
    whistleOscA.start();
    whistleOscB.start();

    this.windAudio = windAudio;
    this.windGainNode = windGain;
    this.windSubGainNode = windSubGain;
    this.windLowFilter = windLowFilter;
    this.windBandFilter = windBandFilter;
    this.whistleOscA = whistleOscA;
    this.whistleOscB = whistleOscB;
    this.whistleFilter = whistleFilter;
    this.whistleGainNode = whistleGain;

    // 2. LAYERED SPATIAL ALPINE RIVER (DEEP RAPIDS + BUBBLING FOAM SPARKLE)
    const riverAudio = new THREE.PositionalAudio(this.listener);
    riverAudio.setRefDistance(24);
    riverAudio.setRolloffFactor(0.72);
    riverAudio.setDistanceModel('inverse');

    const riverGain = ctx.createGain();
    riverGain.gain.value = 0.08;

    const riverDeepSrc = ctx.createBufferSource();
    riverDeepSrc.buffer = this.brownNoiseBuffer;
    riverDeepSrc.loop = true;
    const riverDeepFilter = ctx.createBiquadFilter();
    riverDeepFilter.type = 'bandpass';
    riverDeepFilter.frequency.value = 260;
    riverDeepFilter.Q.value = 0.65;
    riverDeepSrc.connect(riverDeepFilter);
    riverDeepFilter.connect(riverGain);

    const riverFoamSrc = ctx.createBufferSource();
    riverFoamSrc.buffer = this.pinkNoiseBuffer;
    riverFoamSrc.loop = true;
    const riverFoamFilter = ctx.createBiquadFilter();
    riverFoamFilter.type = 'bandpass';
    riverFoamFilter.frequency.value = 1480;
    riverFoamFilter.Q.value = 0.9;
    const riverFoamLevel = ctx.createGain();
    riverFoamLevel.gain.value = 0.34;
    riverFoamSrc.connect(riverFoamFilter);
    riverFoamFilter.connect(riverFoamLevel);
    riverFoamLevel.connect(riverGain);

    riverAudio.setNodeSource(riverGain as unknown as AudioScheduledSourceNode);
    riverDeepSrc.start();
    riverFoamSrc.start();
    this.riverAnchor.add(riverAudio);

    this.riverAudio = riverAudio;
    this.riverGainNode = riverGain;

    // 3. SPATIAL HEAVY TURBO-DIESEL BALLAST TRUCK (WAVESHAPED CHUG + TURBO WHINE + ASPHALT TIRES)
    const truckAudio = new THREE.PositionalAudio(this.listener);
    truckAudio.setRefDistance(17);
    truckAudio.setRolloffFactor(0.82);
    truckAudio.setDistanceModel('inverse');

    const truckBus = ctx.createGain();
    truckBus.gain.value = 1.0;

    // 3a. Dual-band asphalt tire rolling noise
    const tireSrc = ctx.createBufferSource();
    tireSrc.buffer = this.pinkNoiseBuffer;
    tireSrc.loop = true;
    const tireFilter = ctx.createBiquadFilter();
    tireFilter.type = 'bandpass';
    tireFilter.frequency.value = 390;
    tireFilter.Q.value = 0.85;
    const tireGain = ctx.createGain();
    tireGain.gain.value = 0;

    tireSrc.connect(tireFilter);
    tireFilter.connect(tireGain);
    tireGain.connect(truckBus);

    // 3b. Waveshaped 4-stroke diesel engine with cylinder firing amplitude chug
    const engineOscA = ctx.createOscillator();
    engineOscA.type = 'sawtooth';
    engineOscA.frequency.value = 46;

    const engineOscB = ctx.createOscillator();
    engineOscB.type = 'square';
    engineOscB.frequency.value = 23.2;

    const engineShaper = ctx.createWaveShaper();
    engineShaper.curve = this.createSaturationCurve(2.4);

    const engineFilter = ctx.createBiquadFilter();
    engineFilter.type = 'lowpass';
    engineFilter.frequency.value = 180;
    engineFilter.Q.value = 2.8;

    const engineChugGain = ctx.createGain();
    engineChugGain.gain.value = 0.82;

    const engineChugLfo = ctx.createOscillator();
    engineChugLfo.type = 'sine';
    engineChugLfo.frequency.value = 14.5;
    const engineChugDepth = ctx.createGain();
    engineChugDepth.gain.value = 0.22;
    engineChugLfo.connect(engineChugDepth);
    engineChugDepth.connect(engineChugGain.gain);

    const engineGain = ctx.createGain();
    engineGain.gain.value = 0.04;

    engineOscA.connect(engineShaper);
    engineOscB.connect(engineShaper);
    engineShaper.connect(engineFilter);
    engineFilter.connect(engineChugGain);
    engineChugGain.connect(engineGain);
    engineGain.connect(truckBus);

    // 3c. Heavy industrial diesel turbocharger spooling whine
    const turboOsc = ctx.createOscillator();
    turboOsc.type = 'sine';
    turboOsc.frequency.value = 1950;
    const turboFilter = ctx.createBiquadFilter();
    turboFilter.type = 'bandpass';
    turboFilter.frequency.value = 2200;
    turboFilter.Q.value = 3.5;
    const turboGain = ctx.createGain();
    turboGain.gain.value = 0;

    turboOsc.connect(turboFilter);
    turboFilter.connect(turboGain);
    turboGain.connect(truckBus);

    truckAudio.setNodeSource(truckBus as unknown as AudioScheduledSourceNode);
    tireSrc.start();
    engineOscA.start();
    engineOscB.start();
    engineChugLfo.start();
    turboOsc.start();
    this.truckAnchor.add(truckAudio);

    this.truckAudio = truckAudio;
    this.tireGainNode = tireGain;
    this.tireFilter = tireFilter;
    this.engineOscA = engineOscA;
    this.engineOscB = engineOscB;
    this.engineChugLfo = engineChugLfo;
    this.engineFilter = engineFilter;
    this.engineGainNode = engineGain;
    this.turboOsc = turboOsc;
    this.turboGainNode = turboGain;

    // 4. SPATIAL METALLIC CREAK & ONE-SHOT RUPTURE IMPACT BUSES (BOTH SENT TO CANYON REVERB)
    const creakAudio = new THREE.PositionalAudio(this.listener);
    creakAudio.setRefDistance(22);
    creakAudio.setRolloffFactor(0.72);
    const creakBus = ctx.createGain();
    creakBus.gain.value = 1.0;
    creakAudio.setNodeSource(creakBus as unknown as AudioScheduledSourceNode);
    creakAudio.getOutput().connect(reverbSend);
    this.stressAnchor.add(creakAudio);
    this.creakAudio = creakAudio;

    const eventAudio = new THREE.PositionalAudio(this.listener);
    eventAudio.setRefDistance(28);
    eventAudio.setRolloffFactor(0.58);
    const eventBus = ctx.createGain();
    eventBus.gain.value = 1.0;
    eventAudio.setNodeSource(eventBus as unknown as AudioScheduledSourceNode);
    eventAudio.getOutput().connect(reverbSend);
    this.eventAnchor.add(eventAudio);
    this.eventAudio = eventAudio;
  }

  public update(
    dt: number,
    input: Omit<AudioInputState, 'muted'>,
    truckX: number,
    peakStressPos: { x: number; y: number; z: number },
    timeScale = 1.0
  ): void {
    if (!this.initialized || this.disposed) return;
    const ctx = this.listener.context;
    if (ctx.state !== 'running') return;

    const mix = computeAudioMix({ ...input, muted: this.muted });
    const now = ctx.currentTime;
    const acousticScale = 0.58 + 0.42 * Math.max(0.15, Math.min(1.0, timeScale));
    const loadNorm = Math.max(0, Math.min(1, (input.loadTons - 5) / 145));
    const speedNorm = Math.max(0, Math.min(1, Math.abs(input.truckSpeedMs) / 6.0));

    this.stressAnchor.position.set(peakStressPos.x, peakStressPos.y, peakStressPos.z);

    // Dual-band wind + dual-harmonic aeolian whistle
    if (this.windGainNode && this.windSubGainNode && this.windBandFilter && this.windLowFilter) {
      this.windGainNode.gain.setTargetAtTime(mix.windGain, now, 0.08);
      this.windSubGainNode.gain.setTargetAtTime(mix.windGain * 0.72, now, 0.12);
      this.windBandFilter.frequency.setTargetAtTime(mix.windFilterHz * acousticScale, now, 0.1);
      this.windLowFilter.frequency.setTargetAtTime(mix.windFilterHz * 1.48 * acousticScale, now, 0.1);
    }
    if (this.whistleGainNode && this.whistleOscA && this.whistleOscB && this.whistleFilter) {
      this.whistleGainNode.gain.setTargetAtTime(mix.windWhistleGain, now, 0.12);
      this.whistleOscA.frequency.setTargetAtTime(mix.windWhistleHz * acousticScale, now, 0.12);
      this.whistleOscB.frequency.setTargetAtTime(mix.windWhistleHz * 1.498 * acousticScale, now, 0.12);
      this.whistleFilter.frequency.setTargetAtTime(mix.windWhistleHz * 1.15 * acousticScale, now, 0.12);
    }

    if (this.riverGainNode) {
      this.riverGainNode.gain.setTargetAtTime(mix.riverGain, now, 0.15);
    }

    // Truck tires, 4-stroke diesel chug & load-dependent turbocharger whine
    if (this.tireGainNode && this.tireFilter) {
      this.tireGainNode.gain.setTargetAtTime(mix.tireRollGain, now, 0.05);
      this.tireFilter.frequency.setTargetAtTime(mix.tireFilterHz * acousticScale, now, 0.06);
    }
    if (
      this.engineGainNode &&
      this.engineOscA &&
      this.engineOscB &&
      this.engineChugLfo &&
      this.engineFilter
    ) {
      this.engineGainNode.gain.setTargetAtTime(mix.truckEngineGain, now, 0.07);
      this.engineOscA.frequency.setTargetAtTime(mix.truckEngineFreqHz * acousticScale, now, 0.07);
      this.engineOscB.frequency.setTargetAtTime(mix.truckEngineFreqHz * 0.504 * acousticScale, now, 0.07);
      this.engineChugLfo.frequency.setTargetAtTime(
        (11 + speedNorm * 14 + loadNorm * 4) * acousticScale,
        now,
        0.08
      );
      this.engineFilter.frequency.setTargetAtTime(
        (145 + mix.truckEngineFreqHz * 1.85 + loadNorm * 45) * acousticScale,
        now,
        0.08
      );
    }
    if (this.turboOsc && this.turboGainNode) {
      const turboLevel = input.collapsed ? 0 : (0.004 + speedNorm * 0.022) * (0.35 + loadNorm * 0.65);
      this.turboGainNode.gain.setTargetAtTime(turboLevel, now, 0.09);
      this.turboOsc.frequency.setTargetAtTime(
        (1650 + speedNorm * 1250 + loadNorm * 480) * acousticScale,
        now,
        0.09
      );
    }

    // Dual-axle realistic bridge expansion-joint thump ("ba-dump... ba-dump!")
    const seamIndex = Math.floor((truckX + 24) / 6.0);
    if (this.lastSeamIndex !== -999 && seamIndex !== this.lastSeamIndex && !input.collapsed) {
      const thumpGain = computeDeckSeamThumpGain(input.loadTons, input.truckSpeedMs);
      if (thumpGain > 0.01 && !this.muted) {
        this.triggerDualAxleSeamThump(thumpGain, input.truckSpeedMs);
      }
    }
    this.lastSeamIndex = seamIndex;

    // 3-Tier physically modeled metallic structural stress acoustics
    if (mix.creakIntensity > 0.02 && !this.muted) {
      this.creakAccumulator += dt * mix.creakRateHz;
      if (this.creakAccumulator >= 1.0) {
        this.creakAccumulator = Math.random() * 0.35;
        this.triggerLayeredStressSound(
          mix.creakIntensity,
          input.maxStressPercent,
          mix.materialPitchMul,
          input.material
        );
      }
    } else {
      this.creakAccumulator = 0;
    }
  }

  /**
   * Dual-axle bridge seam thump: front steering axle hit + delayed heavier rear tridem bogie impact + steel deck resonance.
   */
  private triggerDualAxleSeamThump(gainAmount: number, speedMs: number): void {
    if (!this.truckAudio || !this.pinkNoiseBuffer) return;
    const ctx = this.listener.context;
    const dest = this.truckAudio.getOutput();
    const now = ctx.currentTime;
    const axleDelay = Math.max(0.08, Math.min(0.28, 3.8 / Math.max(1.2, Math.abs(speedMs))));

    const strikeAxle = (startTime: number, weightMul: number, pitchHz: number) => {
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(pitchHz, startTime);
      osc.frequency.exponentialRampToValueAtTime(29, startTime + 0.13);

      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, startTime);
      env.gain.linearRampToValueAtTime(gainAmount * 0.48 * weightMul, startTime + 0.01);
      env.gain.exponentialRampToValueAtTime(0.0001, startTime + 0.16);

      osc.connect(env);
      env.connect(dest);
      osc.start(startTime);
      osc.stop(startTime + 0.17);

      // Subtle steel bridge deck clang ring on expansion joint impact
      const ring = ctx.createOscillator();
      ring.type = 'sine';
      ring.frequency.setValueAtTime(215 + Math.random() * 40, startTime);
      const ringEnv = ctx.createGain();
      ringEnv.gain.setValueAtTime(gainAmount * 0.09 * weightMul, startTime);
      ringEnv.gain.exponentialRampToValueAtTime(0.0001, startTime + 0.18);
      ring.connect(ringEnv);
      ringEnv.connect(dest);
      ring.start(startTime);
      ring.stop(startTime + 0.19);
    };

    strikeAxle(now, 0.72, 86 + Math.random() * 10);
    strikeAxle(now + axleDelay, 1.05, 68 + Math.random() * 10);
  }

  /**
   * 3-Tier physically modeled metallic stress synthesis:
   * - Modal steel beam pings (clamped Euler-Bernoulli partials [1, 2.756, 5.404])
   * - Stick-slip FM torsion girder groan
   * - High-tension rivet pop crackles above 88% stress
   */
  private triggerLayeredStressSound(
    intensity: number,
    stressPercent: number,
    pitchMul: number,
    material: MaterialId
  ): void {
    if (!this.creakAudio || !this.whiteNoiseBuffer) return;
    const ctx = this.listener.context;
    const dest = this.creakAudio.getOutput();
    const now = ctx.currentTime;

    const peakGain = (0.05 + intensity * 0.20) * (0.85 + Math.random() * 0.3);

    // Tier A: Modal steel beam resonance ping (always contributes crisp engineering realism)
    if (stressPercent < 78 || Math.random() < 0.45) {
      const f0 = (260 + Math.random() * 240) * pitchMul;
      const partials = [1.0, 2.756, 5.404];
      partials.forEach((ratio, idx) => {
        const osc = ctx.createOscillator();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(f0 * ratio, now);
        osc.frequency.exponentialRampToValueAtTime(f0 * ratio * 0.985, now + 0.42);
        const env = ctx.createGain();
        const g = (peakGain * 0.42) / (idx + 1);
        env.gain.setValueAtTime(0.0001, now);
        env.gain.linearRampToValueAtTime(g, now + 0.005);
        env.gain.exponentialRampToValueAtTime(0.0001, now + (0.36 - idx * 0.09));
        osc.connect(env);
        env.connect(dest);
        osc.start(now);
        osc.stop(now + 0.44);
      });
    }

    // Tier B: Deep FM stick-slip girder torsion groan
    const dur = 0.28 + Math.random() * 0.42;
    const baseFreq = (135 + Math.random() * 185) * pitchMul;

    const carrier = ctx.createOscillator();
    carrier.type = 'sawtooth';
    carrier.frequency.setValueAtTime(baseFreq, now);
    carrier.frequency.exponentialRampToValueAtTime(baseFreq * (0.74 + Math.random() * 0.14), now + dur);

    const mod = ctx.createOscillator();
    mod.type = 'sine';
    mod.frequency.setValueAtTime(24 + Math.random() * 22, now);
    const modDepth = ctx.createGain();
    modDepth.gain.setValueAtTime(18 + intensity * 42, now);
    mod.connect(modDepth);
    modDepth.connect(carrier.frequency);

    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(baseFreq * 2.2, now);
    bp.Q.value = material === 'aluminum' ? 11.0 : 8.2;

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(peakGain * 0.85, now + dur * 0.24);
    env.gain.exponentialRampToValueAtTime(0.0001, now + dur);

    carrier.connect(bp);
    bp.connect(env);
    env.connect(dest);

    carrier.start(now);
    mod.start(now);
    carrier.stop(now + dur + 0.03);
    mod.stop(now + dur + 0.03);

    // Tier C: Imminent plastic-yield sharp rivet-pop crackle (> 86% stress)
    if (stressPercent > 86) {
      const popSrc = ctx.createBufferSource();
      popSrc.buffer = this.whiteNoiseBuffer;
      const popFilter = ctx.createBiquadFilter();
      popFilter.type = 'bandpass';
      popFilter.frequency.setValueAtTime((2400 + Math.random() * 1600) * pitchMul, now);
      popFilter.Q.value = 4.2;
      const popEnv = ctx.createGain();
      popEnv.gain.setValueAtTime(peakGain * 0.95, now);
      popEnv.gain.exponentialRampToValueAtTime(0.0001, now + 0.045);
      popSrc.connect(popFilter);
      popFilter.connect(popEnv);
      popEnv.connect(dest);
      popSrc.start(now, Math.random() * 0.7, 0.055);
    }
  }

  /**
   * 5-Layer Cinema-Grade Structural Fracture & Buckling Impact:
   * 1. Sub-bass shockwave punch (85Hz -> 22Hz)
   * 2. Supersonic steel shear snap / rifle-crack transient
   * 3. 4-Partial inharmonic steel H-beam clang resonating through the canyon
   * 4. Cascading falling metallic shard & concrete crumble debris patter (staggered micro-impacts)
   * 5. Automatic slow-motion pitch deepening & time-stretching
   */
  public triggerFailureSound(
    x: number,
    y: number,
    z: number,
    mode: 'tension' | 'buckling',
    timeScale = 1.0
  ): void {
    if (!this.initialized || this.muted || !this.eventAudio || !this.whiteNoiseBuffer) return;
    const ctx = this.listener.context;
    if (ctx.state !== 'running') return;

    this.eventAnchor.position.set(x, y, z);
    const dest = this.eventAudio.getOutput();
    const now = ctx.currentTime;
    const pitch = 0.54 + 0.46 * Math.max(0.2, Math.min(1.0, timeScale));
    const stretch = 1.0 / pitch;

    // Layer 1: Deep structural recoil sub-bass shockwave
    const sub = ctx.createOscillator();
    sub.type = 'sine';
    sub.frequency.setValueAtTime((mode === 'tension' ? 115 : 88) * pitch, now);
    sub.frequency.exponentialRampToValueAtTime(22 * pitch, now + 0.44 * stretch);
    const subEnv = ctx.createGain();
    subEnv.gain.setValueAtTime(0.68, now);
    subEnv.gain.exponentialRampToValueAtTime(0.0001, now + 0.52 * stretch);
    sub.connect(subEnv);
    subEnv.connect(dest);
    sub.start(now);
    sub.stop(now + 0.55 * stretch);

    // Layer 2: Razor-sharp steel fracture shear crack
    const crackSrc = ctx.createBufferSource();
    crackSrc.buffer = this.whiteNoiseBuffer;
    crackSrc.playbackRate.value = pitch;
    const crackFilter = ctx.createBiquadFilter();
    crackFilter.type = 'bandpass';
    crackFilter.frequency.setValueAtTime((mode === 'tension' ? 2800 : 1550) * pitch, now);
    crackFilter.frequency.exponentialRampToValueAtTime(280 * pitch, now + 0.28 * stretch);
    crackFilter.Q.value = 1.25;

    const crackEnv = ctx.createGain();
    crackEnv.gain.setValueAtTime(0.75, now);
    crackEnv.gain.exponentialRampToValueAtTime(0.0001, now + 0.34 * stretch);

    crackSrc.connect(crackFilter);
    crackFilter.connect(crackEnv);
    crackEnv.connect(dest);
    crackSrc.start(now, 0, Math.min(1.5, 0.36 * stretch));

    // Layer 3: 4-Partial inharmonic steel H-beam clang
    const fBase = (mode === 'tension' ? 310 : 195) * pitch;
    const beamPartials = [1.0, 2.31, 4.18, 6.72];
    beamPartials.forEach((ratio, idx) => {
      const osc = ctx.createOscillator();
      osc.type = idx === 0 ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(fBase * ratio, now);
      osc.frequency.exponentialRampToValueAtTime(fBase * ratio * 0.92, now + 0.72 * stretch);

      const env = ctx.createGain();
      env.gain.setValueAtTime(0.24 / (idx + 1), now);
      env.gain.exponentialRampToValueAtTime(0.0001, now + (0.76 - idx * 0.13) * stretch);

      osc.connect(env);
      env.connect(dest);
      osc.start(now);
      osc.stop(now + 0.8 * stretch);
    });

    // Layer 4: Staggered metallic shard & pulverized concrete debris patter bouncing on the deck
    const debrisHits = 5;
    for (let d = 0; d < debrisHits; d++) {
      const hitAt = now + (0.09 + d * 0.085 + Math.random() * 0.05) * stretch;
      const isMetalShard = d % 2 === 0;

      if (isMetalShard) {
        const ping = ctx.createOscillator();
        ping.type = 'sine';
        ping.frequency.setValueAtTime((1350 + Math.random() * 1400) * pitch, hitAt);
        const pEnv = ctx.createGain();
        pEnv.gain.setValueAtTime(0.085, hitAt);
        pEnv.gain.exponentialRampToValueAtTime(0.0001, hitAt + 0.09 * stretch);
        ping.connect(pEnv);
        pEnv.connect(dest);
        ping.start(hitAt);
        ping.stop(hitAt + 0.1 * stretch);
      } else {
        // Concrete dust / chunk crumble puff
        const grit = ctx.createBufferSource();
        grit.buffer = this.whiteNoiseBuffer;
        grit.playbackRate.value = pitch * 0.85;
        const gFilt = ctx.createBiquadFilter();
        gFilt.type = 'bandpass';
        gFilt.frequency.setValueAtTime((620 + Math.random() * 480) * pitch, hitAt);
        gFilt.Q.value = 1.8;
        const gEnv = ctx.createGain();
        gEnv.gain.setValueAtTime(0.16, hitAt);
        gEnv.gain.exponentialRampToValueAtTime(0.0001, hitAt + 0.16 * stretch);
        grit.connect(gFilt);
        gFilt.connect(gEnv);
        gEnv.connect(dest);
        grit.start(hitAt, Math.random() * 0.4, Math.min(0.6, 0.18 * stretch));
      }
    }
  }

  /**
   * Layered spatialized river plunge splash (deep water displacement thump + cascading spray foam hiss).
   */
  public triggerSplashSound(x: number, z: number, timeScale = 1.0): void {
    if (!this.initialized || this.muted || !this.eventAudio || !this.whiteNoiseBuffer) return;
    const ctx = this.listener.context;
    if (ctx.state !== 'running') return;

    this.eventAnchor.position.set(x, WATER_LEVEL_Y, z);
    const dest = this.eventAudio.getOutput();
    const now = ctx.currentTime;
    const pitch = 0.6 + 0.4 * Math.max(0.2, Math.min(1.0, timeScale));
    const stretch = 1.0 / pitch;

    // 1. Deep water plunge displacement thud
    const thud = ctx.createOscillator();
    thud.type = 'sine';
    thud.frequency.setValueAtTime(110 * pitch, now);
    thud.frequency.exponentialRampToValueAtTime(34 * pitch, now + 0.24 * stretch);
    const thudEnv = ctx.createGain();
    thudEnv.gain.setValueAtTime(0.42, now);
    thudEnv.gain.exponentialRampToValueAtTime(0.0001, now + 0.28 * stretch);
    thud.connect(thudEnv);
    thudEnv.connect(dest);
    thud.start(now);
    thud.stop(now + 0.3 * stretch);

    // 2. Wide surging foam & spray burst
    const splashSrc = ctx.createBufferSource();
    splashSrc.buffer = this.whiteNoiseBuffer;
    splashSrc.playbackRate.value = pitch;

    const splashFilter = ctx.createBiquadFilter();
    splashFilter.type = 'bandpass';
    splashFilter.frequency.setValueAtTime(1350 * pitch, now);
    splashFilter.frequency.exponentialRampToValueAtTime(220 * pitch, now + 0.95 * stretch);
    splashFilter.Q.value = 0.65;

    const splashEnv = ctx.createGain();
    splashEnv.gain.setValueAtTime(0.001, now);
    splashEnv.gain.linearRampToValueAtTime(0.52, now + 0.045 * stretch);
    splashEnv.gain.exponentialRampToValueAtTime(0.0001, now + Math.min(1.55, 1.05 * stretch));

    splashSrc.connect(splashFilter);
    splashFilter.connect(splashEnv);
    splashEnv.connect(dest);
    splashSrc.start(now, Math.random() * 0.2, Math.min(1.6, 1.1 * stretch));
  }

  public dispose(): void {
    this.disposed = true;
    try {
      this.whistleOscA?.stop();
      this.whistleOscB?.stop();
      this.engineOscA?.stop();
      this.engineOscB?.stop();
      this.engineChugLfo?.stop();
      this.turboOsc?.stop();
      this.windAudio?.disconnect();
      this.riverAudio?.disconnect();
      this.truckAudio?.disconnect();
      this.creakAudio?.disconnect();
      this.eventAudio?.disconnect();
      this.reverbSendGain?.disconnect();
      this.reverbNode?.disconnect();
      this.compressorNode?.disconnect();
      this.camera.remove(this.listener);
      if (this.listener.context.state !== 'closed') {
        void this.listener.context.close();
      }
    } catch {
      // Ignore cleanup errors if context was never started
    }
  }
}
