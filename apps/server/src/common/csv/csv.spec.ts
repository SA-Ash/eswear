import { csvObjects, parseCsv, toCsv } from "./csv";

describe("csv", () => {
  it("parses quotes, escaped quotes, commas and newlines inside fields, CRLF and a BOM", () => {
    const text = '﻿a,b,c\r\n1,"x, y","say ""hi"""\r\n2,"two\nlines",\r\n\r\n';
    expect(parseCsv(text)).toEqual([
      ["a", "b", "c"],
      ["1", "x, y", 'say "hi"'],
      ["2", "two\nlines", ""],
    ]);
    expect(csvObjects(text)[1]).toEqual({ a: "2", b: "two\nlines", c: "" });
  });

  it("round-trips and neutralises spreadsheet formulas", () => {
    const out = toCsv(
      ["n", "v"],
      [
        { n: "ES-1", v: 'a,"b"' },
        { n: "=HYPERLINK()", v: null },
      ],
    );
    expect(out).toBe('n,v\r\nES-1,"a,""b"""\r\n\'=HYPERLINK(),\r\n');
    expect(csvObjects(out)).toEqual([
      { n: "ES-1", v: 'a,"b"' },
      { n: "'=HYPERLINK()", v: "" },
    ]);
  });
});
