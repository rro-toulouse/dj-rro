// La version affichée dans les Réglages : le tag Git donné au build (RRO_VERSION, dans l'image et la
// démo), sinon celui du dépôt local.

import { describe, expect, it } from "vitest";
import { versionDuBuild } from "../../scripts/version";

const sansGit = (): string => {
  throw new Error("git absent");
};

describe("versionDuBuild", () => {
  it("prend le tag donné au build, sans lire Git", () => {
    expect(versionDuBuild({ RRO_VERSION: "v1.1.1" }, sansGit)).toBe("v1.1.1");
  });

  it("sans tag donné, ou vide, décrit le dépôt", () => {
    expect(versionDuBuild({}, () => "v1.1.0-7-gc3472b5\n")).toBe("v1.1.0-7-gc3472b5");
    expect(versionDuBuild({ RRO_VERSION: "" }, () => "v1.1.0\n")).toBe("v1.1.0");
  });

  it("sans tag ni Git, vaut « dev »", () => {
    expect(versionDuBuild({}, sansGit)).toBe("dev");
  });
});
