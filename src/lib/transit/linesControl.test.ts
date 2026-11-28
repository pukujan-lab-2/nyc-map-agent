import { describe, expect, it, vi } from "vitest";
import { openLinesWhenReady, setLinesControl } from "./linesControl";

describe("lines control", () => {
  it("opens at once when the transit layer has registered", () => {
    const open = vi.fn();
    setLinesControl(open);
    openLinesWhenReady();
    expect(open).toHaveBeenCalledTimes(1);
    setLinesControl(null);
  });
  it("keeps a tap that comes before the transit layer registers, and opens once it does", () => {
    openLinesWhenReady();
    const open = vi.fn();
    setLinesControl(open);
    expect(open).toHaveBeenCalledTimes(1);
    setLinesControl(null);
    const again = vi.fn();
    setLinesControl(again);
    expect(again).not.toHaveBeenCalled();
    setLinesControl(null);
  });
});
