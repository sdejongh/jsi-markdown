import { describe, expect, it, vi } from "vitest";
import { dispatchFileDrag, registerFileDropTarget, type FileDropTarget } from "./file-drop";

function fakeTarget(taken: (path: string) => boolean): FileDropTarget & { calls: string[] } {
  const calls: string[] = [];
  return {
    calls,
    over: () => (calls.push("over"), true),
    leave: () => void calls.push("leave"),
    drop: async (paths) => (calls.push("drop"), paths.filter((path) => !taken(path))),
  };
}

const settled = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("dispatchFileDrag", () => {
  it("opens every dropped file when there is no target", async () => {
    const open = vi.fn();
    dispatchFileDrag({ type: "drop", paths: ["/a.md", "/b.png"], x: 0, y: 0 }, open);
    await settled();
    expect(open).toHaveBeenCalledWith(["/a.md", "/b.png"]);
  });

  it("opens only what the target leaves", async () => {
    const target = fakeTarget((path) => path.endsWith(".png"));
    const unregister = registerFileDropTarget(target);
    const open = vi.fn();
    dispatchFileDrag({ type: "over", paths: ["/b.png"], x: 1, y: 2 }, open);
    dispatchFileDrag({ type: "drop", paths: ["/a.md", "/b.png"], x: 1, y: 2 }, open);
    dispatchFileDrag({ type: "leave" }, open);
    await settled();
    expect(target.calls).toEqual(["over", "drop", "leave"]);
    expect(open).toHaveBeenCalledTimes(1);
    expect(open).toHaveBeenCalledWith(["/a.md"]);

    open.mockClear();
    dispatchFileDrag({ type: "drop", paths: ["/b.png"], x: 1, y: 2 }, open);
    await settled();
    expect(open).not.toHaveBeenCalled();

    unregister();
    dispatchFileDrag({ type: "drop", paths: ["/b.png"], x: 1, y: 2 }, open);
    await settled();
    expect(open).toHaveBeenCalledWith(["/b.png"]);
  });
});
