import { describe, expect, it } from "vitest";
import { normalize, typedHit } from "@/components/add/typed";
import { fold } from "@/lib/text";

describe("fold", () => {
  it("keeps Latin text as it always was, so saved keys don't change", () => {
    expect(fold("  Café Society! ")).toBe("cafe society");
    expect(fold("The Name of the Wind")).toBe("the name of the wind");
    expect(fold("Don't Look Up")).toBe("don t look up");
  });

  it("keeps the letters of every script", () => {
    expect(fold("صخره یقین در اقیانوس شک")).toBe("صخره یقین در اقیانوس شک");
    expect(fold("Война и мир")).toBe(fold("ВОЙНА И МИР"));
    expect(fold("Война и мир")).toMatch(/^во.на и мир$/);
    expect(fold("गोदान")).toBe("गोदान");
    expect(fold("ノルウェイの森")).toBe("ノルウェイの森");
    expect(fold("Ἰλιάς")).toBe("ιλιας");
  });

  it("writes Persian and Arabic letters one way", () => {
    // Arabic yeh and kaf, as many catalogs type Persian, are the Persian letters.
    expect(fold("صخره يقين در اقيانوس شك")).toBe(fold("صخره یقین در اقیانوس شک"));
    expect(fold("آسمان")).toBe("اسمان");
    expect(fold("كتابخانهٔ")).toBe("کتابخانه");
    expect(fold("می‌خواهم")).toBe("می خواهم");
    expect(fold("۱۹۸۴")).toBe("1984");
    expect(fold("ســلام")).toBe("سلام");
  });
});

describe("typed-in books", () => {
  it("get a key of their own in any script, so a second Persian book isn't taken for the first", () => {
    const a = typedHit("book", { title: "صخره یقین در اقیانوس شک" });
    const b = typedHit("book", { title: "بوف کور", author: "صادق هدایت" });
    expect(a.key).not.toBe(b.key);
    expect(a.key).toBe("typed:صخره یقین در اقیانوس شک|");
    expect(normalize("بوف كور")).toBe(normalize("بوف کور"));
  });
});
