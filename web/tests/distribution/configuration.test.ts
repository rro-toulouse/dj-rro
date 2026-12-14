// Seam : la configuration lue à l'exécution (PRD M19, ticket 1). Le bundle est le même dans le
// container et sur la démo ; seul `config.json`, à côté des pages, donne la base des URL de l'audio
// des Mix livrés. Sans ce fichier, la base est `/content/`, sur la même origine, comme dans le container.

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { BASE_DU_CONTENU, lireConfiguration } from "../../src/distribution/configuration";
import { utiliserLangue } from "../../src/i18n/i18n.svelte";

// Les erreurs affichées se lisent en français (PRD M18).
beforeAll(() => utiliserLangue("fr"));
afterAll(() => utiliserLangue("en"));

/** Un `fetch` qui répond `reponse` à `/config.json` et note les URL demandées. */
function serveur(reponse: () => Response) {
  const demandes: string[] = [];
  const f = (url: string | URL | Request) => {
    demandes.push(String(url));
    return Promise.resolve(reponse());
  };
  return { f, demandes };
}

describe("lireConfiguration", () => {
  it("lit la base du contenu dans /config.json", async () => {
    const { f, demandes } = serveur(() => Response.json({ contenu: "https://content.dj-rro.party/" }));

    expect(await lireConfiguration(f)).toEqual({ contenu: "https://content.dj-rro.party/" });
    expect(demandes).toEqual(["/config.json"]);
  });

  it("vaut /content/ sans config.json", async () => {
    const { f } = serveur(() => new Response("absent", { status: 404 }));

    expect(BASE_DU_CONTENU).toBe("/content/");
    expect(await lireConfiguration(f)).toEqual({ contenu: "/content/" });
  });

  it("vaut /content/ si le fichier ne donne pas de base", async () => {
    const { f } = serveur(() => Response.json({ autre: 1 }));

    expect(await lireConfiguration(f)).toEqual({ contenu: "/content/" });
  });

  it("ajoute le / final qui manque à la base", async () => {
    const { f } = serveur(() => Response.json({ contenu: "https://content.dj-rro.party" }));

    expect((await lireConfiguration(f)).contenu).toBe("https://content.dj-rro.party/");
  });

  it("lève une erreur lisible si config.json n'est pas du JSON", async () => {
    const { f } = serveur(() => new Response("<html>", { status: 200 }));

    await expect(lireConfiguration(f)).rejects.toThrow(/config\.json/);
  });

  it("lève une erreur lisible si le réseau échoue", async () => {
    const f = () => Promise.reject(new TypeError("Failed to fetch"));

    await expect(lireConfiguration(f)).rejects.toThrow(/config\.json/);
  });
});
