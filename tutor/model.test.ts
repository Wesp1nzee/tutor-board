import { formMatrix, parsePages, ranges, pixels, viewport } from "./model";
describe("Tutor Board", () => {
  it.each(["", "0", "-1", "1-0", "3-2", "a", "51", "1,", "1-2-3", "1.5"])(
    "rejects %s",
    (v) => expect(() => parsePages(v, 50)).toThrow(),
  );
  it("orders unique pages", () =>
    expect(ranges(parsePages(" 9, 3-5,1, 4,2 ", 10))).toBe("1-5, 9"));
  it("does not truncate late ranges", () =>
    expect(parsePages("350-365", 500)).toHaveLength(16));
  it("bounds pixel count without resizing the scene", () =>
    expect(pixels({ width: 4000, height: 5000 }, 3).count).toBeLessThanOrEqual(
      10000001,
    ));
  it("centers in scene units", () =>
    expect(
      viewport(
        { x: 100, y: -120, width: 600, height: 400 },
        1000,
        800,
        "center",
        2,
      ).scrollX,
    ).toBe(-150));
});

describe("PDF viewport", () => {
  it.each([
    [
      [1, 0, 0, -1, -10, 220],
      [0.75, 0, 0, 0.75, -7.5, -15],
    ],
    [
      [0, 1, 1, 0, -20, -10],
      [0, -0.75, 0.75, 0, -15, 157.5],
    ],
    [
      [-1, 0, 0, 1, 110, -20],
      [-0.75, 0, 0, -0.75, 82.5, 165],
    ],
    [
      [0, -1, -1, 0, 220, 110],
      [0, 0.75, -0.75, 0, 165, 67.5],
    ],
  ])("inverts y and preserves crop for %j", (transform, expected) => {
    const area = { width: 100, height: 200, x: 50, y: -500 };
    expect(formMatrix({ ...area, transform }, area).map((v) => v || 0)).toEqual(
      expected,
    );
  });
});
