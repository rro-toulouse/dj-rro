// Un texte que renvoie un modèle de vue (PRD M18) : une clé et ses paramètres, écrits dans la langue
// active au moment de l'affichage. Un paramètre peut être un autre message, ou un nombre avec son
// format `Intl.NumberFormat`.

import { afterAll, describe, expect, it } from "vitest";
import { utiliserLangue } from "../../src/i18n/i18n.svelte";
import { message, tm } from "../../src/i18n/message";

describe("message", () => {
  afterAll(() => utiliserLangue("en"));

  it("s'écrit dans la langue active au moment de l'affichage", async () => {
    const m = message("langue.titre");
    await utiliserLangue("en");
    expect(tm(m)).toBe("Language");
    await utiliserLangue("fr");
    expect(tm(m)).toBe("Langue");
  });

  it("écrit un message en paramètre dans la même langue", async () => {
    const m = message("langue.auto", { langue: message("langue.en") });
    await utiliserLangue("fr");
    expect(tm(m)).toBe("Automatique (English)");
  });

  it("écrit un nombre en paramètre avec son format, dans la langue", async () => {
    const m = message("langue.auto", {
      langue: { nombre: 7.84, format: { minimumFractionDigits: 1, maximumFractionDigits: 1, signDisplay: "exceptZero" } },
    });
    await utiliserLangue("fr");
    expect(tm(m)).toBe("Automatique (+7,8)");
    await utiliserLangue("en");
    expect(tm(m)).toBe("Automatic (+7.8)");
  });

  it("garde une chaîne ou un nombre simple tels quels", async () => {
    await utiliserLangue("en");
    expect(tm(message("langue.auto", { langue: "x" }))).toBe("Automatic (x)");
    expect(tm(message("langue.auto", { langue: 1200 }))).toBe("Automatic (1,200)");
  });
});
