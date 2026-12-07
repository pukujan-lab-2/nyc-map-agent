import { afterEach, describe, expect, it, vi } from "vitest";
import { installAudioUnlock, pcm16ToWavBytes, unlockAudio } from "./audioUnlock";

describe("audioUnlock", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("wraps 16-bit mono PCM in a valid 44-byte WAV header and drops odd trailing byte", () => {
    const wav = pcm16ToWavBytes(new Uint8Array([0x01, 0x02, 0x03, 0x04, 0xff]), 24000);
    expect(wav.length).toBe(48);
    expect(String.fromCharCode(...wav.subarray(0, 4))).toBe("RIFF");
    expect(String.fromCharCode(...wav.subarray(8, 16))).toBe("WAVEfmt ");
    expect(String.fromCharCode(...wav.subarray(36, 40))).toBe("data");
    const dv = new DataView(wav.buffer);
    expect(dv.getUint32(4, true)).toBe(40);
    expect(dv.getUint16(20, true)).toBe(1);
    expect(dv.getUint16(22, true)).toBe(1);
    expect(dv.getUint32(24, true)).toBe(24000);
    expect(dv.getUint32(40, true)).toBe(4);
    expect([...wav.subarray(44)]).toEqual([0x01, 0x02, 0x03, 0x04]);
  });

  it("sets audioSession.type to playback and resumes a suspended/interrupted AudioContext on tap", () => {
    const resume = vi.fn(() => Promise.resolve());
    const start = vi.fn();
    const connect = vi.fn();
    const audioSession = { type: "ambient" };
    vi.stubGlobal("navigator", { audioSession });
    vi.stubGlobal("AudioContext", class {
      state = "suspended";
      sampleRate = 24000;
      destination = {};
      resume = resume;
      createBuffer = () => ({});
      createBufferSource = () => ({ buffer: null, connect, start });
    });
    const play = vi.fn(() => Promise.resolve());
    const pause = vi.fn();
    vi.stubGlobal("Audio", class {
      src = "";
      preload = "";
      play = play;
      pause = pause;
      removeAttribute = vi.fn();
    });

    const listeners: Record<string, Array<() => void>> = {};
    const fakeWin = {
      addEventListener: (e: string, fn: () => void) => { (listeners[e] ??= []).push(fn); },
      removeEventListener: vi.fn(),
    } as unknown as Window;

    const remove = installAudioUnlock(fakeWin);
    expect(Object.keys(listeners)).toEqual(["pointerdown", "touchend", "click", "keydown"]);
    unlockAudio();
    expect(audioSession.type).toBe("playback");
    expect(resume).toHaveBeenCalledTimes(1);
    expect(start).toHaveBeenCalledTimes(1);
    expect(play).toHaveBeenCalledTimes(1);
    remove();
  });
});
