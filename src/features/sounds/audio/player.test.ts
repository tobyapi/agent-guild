// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { noteFrequency } from '../model/motif';
import { NOTE_GAP_S, TIMBRES } from './timbres';

class FakeParam {
  value = 0;
  setValueAtTime = vi.fn();
  exponentialRampToValueAtTime = vi.fn();
}

class FakeNode {
  connect = vi.fn((node: unknown) => node);
  disconnect = vi.fn();
}

class FakeOscillator extends FakeNode {
  type = 'sine';
  frequency = new FakeParam();
  start = vi.fn();
  stop = vi.fn();
}

class FakeGain extends FakeNode {
  gain = new FakeParam();
}

const contexts: FakeContext[] = [];

class FakeContext {
  state = 'running';
  currentTime = 2;
  destination = new FakeNode();
  oscillators: FakeOscillator[] = [];
  gains: FakeGain[] = [];
  resume = vi.fn(() => Promise.resolve());

  constructor() {
    contexts.push(this);
  }

  createOscillator(): FakeOscillator {
    const oscillator = new FakeOscillator();
    this.oscillators.push(oscillator);
    return oscillator;
  }

  createGain(): FakeGain {
    const gain = new FakeGain();
    this.gains.push(gain);
    return gain;
  }
}

/** 毎回、AudioContext をまだ作っていないプレイヤーを読み込む */
async function loadPlayer() {
  vi.resetModules();
  return import('./player');
}

/** 作られた AudioContext（1つだけのはず） */
function onlyContext(): FakeContext {
  expect(contexts).toHaveLength(1);
  const [ctx] = contexts;
  if (!ctx) throw new Error('AudioContext が作られていません');
  return ctx;
}

const startTime = (oscillator: FakeOscillator) => oscillator.start.mock.calls[0]?.[0] as number;
const pitch = (oscillator: FakeOscillator) => oscillator.frequency.setValueAtTime.mock.calls[0]?.[0] as number;

beforeEach(() => {
  contexts.length = 0;
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it('モチーフは、音色の倍音を2音ぶん、指定の音量で鳴らし、鳴り終わったらつなぎを外す', async () => {
  vi.stubGlobal('AudioContext', FakeContext);
  const { playMotif } = await loadPlayer();
  playMotif({ timbre: 'marimba', notes: [7, 12] }, 0.5);

  const ctx = onlyContext();
  expect(ctx.oscillators).toHaveLength(TIMBRES.marimba.length * 2);
  const [master] = ctx.gains;
  expect(master?.gain.value).toBeCloseTo(0.5 * 0.35, 6);
  expect(master?.connect).toHaveBeenCalledWith(ctx.destination);

  const starts = ctx.oscillators.map(startTime);
  const first = Math.min(...starts);
  expect(first).toBeGreaterThan(2);
  expect(Math.max(...starts) - first).toBeCloseTo(NOTE_GAP_S, 6);
  const pitches = ctx.oscillators.map(pitch);
  expect(pitches[0]).toBeCloseTo(noteFrequency(7), 6);
  expect(pitches.at(-1)).toBeCloseTo(noteFrequency(12) * 4, 6);

  expect(master?.disconnect).not.toHaveBeenCalled();
  vi.runAllTimers();
  expect(master?.disconnect).toHaveBeenCalledTimes(1);
});

it('音量 0 では鳴らさず、通知の音はこれまでどおり鳴る', async () => {
  vi.stubGlobal('AudioContext', FakeContext);
  const { playMotif, playSound } = await loadPlayer();
  playMotif({ timbre: 'bell', notes: [7, 12] }, 0);
  expect(contexts[0]?.oscillators ?? []).toHaveLength(0);

  playSound('chime', 2);
  expect(contexts[0]?.oscillators).toHaveLength(2);
  // 音量は 1 までに収める
  expect(contexts[0]?.gains[0]?.gain.value).toBeCloseTo(0.35, 6);
});

it('止められていた AudioContext は、鳴らす前に再開する', async () => {
  vi.stubGlobal('AudioContext', FakeContext);
  const { playMotif } = await loadPlayer();
  playMotif({ timbre: 'xylophone', notes: [9, 14] }, 0.5);
  const [ctx] = contexts;
  expect(ctx?.resume).not.toHaveBeenCalled();
  if (ctx) ctx.state = 'suspended';
  playMotif({ timbre: 'xylophone', notes: [9, 14] }, 0.5);
  expect(ctx?.resume).toHaveBeenCalledTimes(1);
});

it('AudioContext のない環境でも、失敗しない', async () => {
  vi.stubGlobal('AudioContext', undefined);
  const { playMotif } = await loadPlayer();
  expect(() => playMotif({ timbre: 'pizzicato', notes: [7, 12] }, 0.5)).not.toThrow();
  expect(contexts).toHaveLength(0);
});
