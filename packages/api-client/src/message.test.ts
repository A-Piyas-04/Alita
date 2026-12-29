import { describe, expect, it } from "vitest";
import { inParts, joined } from "./index";

describe("long messages", () => {
  it("stay whole when they fit", () => {
    expect(inParts("  hello  ", 100)).toEqual(["hello"]);
    expect(inParts("", 100)).toEqual([]);
  });
  it("lose no word, and split where a thought ends", () => {
    const text = Array.from({ length: 80 }, (_, i) => `Thought number ${i} is here.`).join(" ");
    const parts = inParts(text, 400);
    expect(parts.length).toBeGreaterThan(5);
    expect(parts.every((p) => p.length <= 400 && p.endsWith("."))).toBe(true);
    expect(parts.join(" ")).toBe(text);
  });
  it("prefer a new paragraph", () => {
    const [first, second] = inParts(`${"a ".repeat(30)}end.\n\n${"b ".repeat(30)}`, 80);
    expect(first!.endsWith("end.")).toBe(true);
    expect(second!.startsWith("b")).toBe(true);
  });
  it("cut one endless word rather than stop", () => {
    expect(inParts("x".repeat(250), 100).map((p) => p.length)).toEqual([100, 100, 50]);
  });
});

describe("what was heard", () => {
  it("is joined without saying anything twice", () => {
    expect(joined("call the bank", "and pay rent")).toBe("call the bank and pay rent");
    expect(joined("call the", "Call the bank")).toBe("Call the bank");
    expect(joined("", " hi ")).toBe("hi");
  });
});
