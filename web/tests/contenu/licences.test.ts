// CA-2 (PRD M17) : chaque Mix livré a une licence acceptée dans son mix.json et une entrée dans
// CREDITS.md. Le test tourne sur le vrai `content/`, qu'il ait déjà des Mix ou non, et la vérification
// elle-même sur des dossiers de test.

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { entreesCredits, mixLivres, verifierLicences } from "./licences";

const CONTENT = fileURLToPath(new URL("../../../content/", import.meta.url));

describe("CA-2 sur content/", () => {
  it("chaque Mix livré a une licence acceptée et une entrée dans CREDITS.md", () => {
    expect(verifierLicences(CONTENT)).toEqual([]);
  });
});

describe("verifierLicences", () => {
  let racine: string;
  const licence = { spdx: "CC-BY-4.0", auteur: "Une Artiste", source: "https://exemple.org/morceau" };
  const credits = (texte: string) => writeFileSync(join(racine, "CREDITS.md"), texte);
  const mix = (slug: string, meta: object) => {
    mkdirSync(join(racine, slug));
    writeFileSync(join(racine, slug, "mix.json"), JSON.stringify({ format: 1, ...meta }));
  };
  const ENTREE = "# Crédits\n\n## morceau\n\n- « Le morceau », Une Artiste, CC-BY-4.0, https://exemple.org/morceau\n";

  beforeEach(() => {
    racine = mkdtempSync(join(tmpdir(), "content-"));
  });
  afterEach(() => rmSync(racine, { recursive: true, force: true }));

  it("passe sans Mix livré", () => {
    credits("# Crédits\n");
    expect(verifierLicences(racine)).toEqual([]);
  });

  it("exige CREDITS.md", () => {
    expect(verifierLicences(racine)).toEqual(["CREDITS.md manque"]);
  });

  it("passe pour un Mix livré sous licence acceptée, cité dans CREDITS.md", () => {
    mix("morceau", { title: "Le morceau", licence });
    credits(ENTREE);
    expect(verifierLicences(racine)).toEqual([]);
  });

  it("refuse un Mix livré sans licence", () => {
    mix("morceau", { title: "Le morceau" });
    credits(ENTREE);
    expect(verifierLicences(racine)).toEqual([expect.stringMatching(/morceau\/mix\.json : licence manquante/)]);
  });

  it("refuse une licence NC ou ND", () => {
    for (const spdx of ["CC-BY-NC-4.0", "CC-BY-ND-4.0"]) {
      rmSync(join(racine, "morceau"), { recursive: true, force: true });
      mix("morceau", { title: "Le morceau", licence: { ...licence, spdx } });
      credits(ENTREE.replace("CC-BY-4.0", spdx));
      expect(verifierLicences(racine), spdx).toEqual([expect.stringMatching(new RegExp(`${spdx} refusée`))]);
    }
  });

  it("refuse un Mix livré sans entrée dans CREDITS.md, ou dont l'entrée ne le cite pas", () => {
    mix("morceau", { title: "Le morceau", licence });
    credits("# Crédits\n\n## autre\n\n- « Le morceau », Une Artiste, CC-BY-4.0, https://exemple.org/morceau\n");
    expect(verifierLicences(racine)).toEqual([expect.stringMatching(/pas d'entrée « ## morceau »/)]);

    credits("# Crédits\n\n## morceau\n\n- « Le morceau », CC-BY-4.0\n");
    expect(verifierLicences(racine)).toEqual([
      expect.stringMatching(/auteur « Une Artiste »/),
      expect.stringMatching(/source « https:\/\/exemple.org\/morceau »/),
    ]);
  });

  it("ignore les fichiers et les dossiers sans mix.json", () => {
    mkdirSync(join(racine, "outils"));
    writeFileSync(join(racine, "manifeste.json"), "{}");
    credits("# Crédits\n");
    expect(mixLivres(racine)).toEqual([]);
    expect(verifierLicences(racine)).toEqual([]);
  });
});

describe("entreesCredits", () => {
  it("découpe CREDITS.md par titre de niveau 2, sans le texte d'introduction", () => {
    const e = entreesCredits("# Crédits\n\nIntro.\n\n## a\n\nUn.\n### Détail\nDeux.\n## b\nTrois.\n");
    expect([...e.keys()]).toEqual(["a", "b"]);
    expect(e.get("a")).toContain("Un.");
    expect(e.get("a")).toContain("Deux.");
    expect(e.get("a")).not.toContain("Trois.");
  });

  it("ignore les titres d'un bloc de code, comme le modèle d'entrée", () => {
    const credits = ["# Crédits", "", "```markdown", "## <slug>", "- Titre", "```", "", "## a", "Un."].join("\n");
    expect([...entreesCredits(credits).keys()]).toEqual(["a"]);
  });
});
