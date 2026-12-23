// Les outils de production du contenu (PRD M17, ticket 4) : `tools/publish-content.mjs` et
// `tools/fetch-content.mjs`, en Node sans dépendance. Ils calculent les Empreintes comme le jeu
// (`src/bibliotheque/empreintes.ts`), vérifié ici sur des golden. CA-3 : l'audio récupéré a
// l'Empreinte du manifeste, et un écart est refusé. CA-9 : le manifeste correspond aux Charts de
// `content/`.

import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { execFile } from "node:child_process";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { dureeDuStem } from "../../src/bibliotheque/duree";
import { calculerEmpreintes as empreintesDuJeu } from "../../src/bibliotheque/empreintes";
import { lireManifeste as lireManifesteDuJeu } from "../../src/distribution/manifeste";
import { calculerEmpreintes } from "../../../tools/contenu/empreintes.mjs";
import { recupererContenu } from "../../../tools/fetch-content.mjs";
import { publierContenu } from "../../../tools/publish-content.mjs";

const GOLDEN = fileURLToPath(new URL("../../../engine/tests/golden/", import.meta.url));

/** Ces tests hachent l'audio des golden, et le dernier lance `node` : sur le runner de la CI, chargé,
 * ils dépassaient les 5 s par défaut de Vitest (CI de la PR #357). */
const DELAI = 30_000;

/** Les fichiers d'un dossier, par chemin relatif. */
function fichiers(dossier: string): Map<string, Buffer> {
  return new Map(
    readdirSync(dossier, { recursive: true, withFileTypes: true })
      .filter((f) => f.isFile())
      .map((f) => {
        const chemin = join(f.parentPath, f.name);
        return [relative(dossier, chemin).split(sep).join("/"), readFileSync(chemin)];
      }),
  );
}

describe("calculerEmpreintes des outils", { timeout: DELAI }, () => {
  it.each(["mixes/judge/taps", "mixes/fx", "mixes/opus/sinus-3-lanes"])("donne les Empreintes du jeu sur le golden %s", async (golden) => {
    const mix = fichiers(join(GOLDEN, golden));
    const duJeu = await empreintesDuJeu(new Map([...mix].map(([c, o]) => [c, new Blob([new Uint8Array(o)])])));

    expect(calculerEmpreintes(mix)).toEqual(duJeu);
  });
});

// --- fetch-content ---

const TAPS = join(GOLDEN, "mixes/judge/taps");
const BASE = "https://contenu.test/";
const LICENCE = { spdx: "CC-BY-4.0", auteur: "dj-rro", source: "https://github.com/rro-toulouse/dj-rro" };

/** Un `content/` de test : le Mix livré `taps` (mix.json et Charts du golden) et son manifeste, dont
 * les Empreintes viennent du calcul du jeu. Renvoie aussi son audio, par chemin. */
async function contenuDeTest() {
  const racine = mkdtempSync(join(tmpdir(), "content-"));
  const mix = fichiers(TAPS);
  const { empreinte, charts } = await empreintesDuJeu(new Map([...mix].map(([c, o]) => [c, new Blob([new Uint8Array(o)])])));
  mkdirSync(join(racine, "taps"));
  const meta = { ...JSON.parse(mix.get("mix.json")!.toString("utf8")), title: "Taps", artist: "dj-rro", licence: LICENCE };
  writeFileSync(join(racine, "taps", "mix.json"), JSON.stringify(meta));
  for (const [chemin, octets] of mix) {
    if (chemin.startsWith("chart_")) writeFileSync(join(racine, "taps", chemin), octets);
  }
  const audio = new Map([...mix].filter(([c]) => !c.endsWith(".json")));
  const manifeste = {
    format: 1,
    mixes: [
      {
        slug: "taps",
        empreinte,
        titre: "Taps",
        artiste: "dj-rro",
        licence: LICENCE,
        charts: Object.entries(charts).map(([difficulte, empreinteChart]) => ({ difficulte, empreinteChart })),
        audio: [...audio.keys()],
        taille: [...audio.values()].reduce((n, o) => n + o.length, 0),
        duree: (await dureeDuStem(new Blob([new Uint8Array(audio.get("red.flac")!)])))!,
      },
    ],
  };
  writeFileSync(join(racine, "manifeste.json"), JSON.stringify(manifeste));
  return { racine, empreinte, audio, manifeste };
}

/** Un `fetch` qui sert `audio` sous `<BASE><empreinte>/`, et note les URL demandées. */
function origine(empreinte: string, audio: Map<string, Buffer>) {
  const demandes: string[] = [];
  const f = async (url: string) => {
    demandes.push(url);
    const chemin = url.startsWith(`${BASE}${empreinte}/`) ? url.slice(`${BASE}${empreinte}/`.length) : "";
    const octets = audio.get(chemin);
    return octets ? new Response(new Uint8Array(octets)) : new Response(null, { status: 404 });
  };
  return { f, demandes };
}

describe("recupererContenu (fetch-content)", { timeout: DELAI }, () => {
  const temporaires: string[] = [];
  const temporaire = (d: string) => (temporaires.push(d), d);
  afterEach(() => temporaires.splice(0).forEach((d) => rmSync(d, { recursive: true, force: true })));

  it("CA-3 : range l'audio sous <sortie>/<empreinte>/ quand il a l'Empreinte du manifeste", async () => {
    const { racine, empreinte, audio } = await contenuDeTest();
    const sortie = temporaire(mkdtempSync(join(tmpdir(), "sortie-")));
    temporaire(racine);

    await recupererContenu({ content: racine, base: BASE, sortie, fetch: origine(empreinte, audio).f });

    expect(fichiers(join(sortie, empreinte))).toEqual(audio);
  });
  it("CA-3 : refuse un audio qui n'a pas l'Empreinte du manifeste, et ne range rien", async () => {
    const { racine, empreinte, audio } = await contenuDeTest();
    const sortie = temporaire(mkdtempSync(join(tmpdir(), "sortie-")));
    temporaire(racine);
    const altere = new Map(audio);
    const red = Buffer.from(audio.get("red.flac")!);
    red[red.length - 1] ^= 1;
    altere.set("red.flac", red);

    await expect(recupererContenu({ content: racine, base: BASE, sortie, fetch: origine(empreinte, altere).f })).rejects.toThrow(/taps .* refusé[\s\S]*Empreinte/);
    expect(readdirSync(sortie)).toEqual([]);
  });

  it("CA-9 : refuse un Chart retouché tant que le manifeste n'est pas republié", async () => {
    const { racine, empreinte, audio } = await contenuDeTest();
    const sortie = temporaire(mkdtempSync(join(tmpdir(), "sortie-")));
    temporaire(racine);
    writeFileSync(join(racine, "taps", "chart_easy.json"), `${readFileSync(join(racine, "taps", "chart_easy.json"), "utf8")}
`);

    await expect(recupererContenu({ content: racine, base: BASE, sortie, fetch: origine(empreinte, audio).f })).rejects.toThrow(/publish-content/);
  });

  it("CA-9 : refuse un Mix de content/ absent du manifeste, ou un titre qui n'est plus celui du mix.json", async () => {
    const { racine, empreinte, audio, manifeste } = await contenuDeTest();
    const sortie = temporaire(mkdtempSync(join(tmpdir(), "sortie-")));
    temporaire(racine);
    const { f } = origine(empreinte, audio);

    writeFileSync(join(racine, "manifeste.json"), JSON.stringify({ ...manifeste, mixes: [{ ...manifeste.mixes[0], titre: "Ancien titre" }] }));
    await expect(recupererContenu({ content: racine, base: BASE, sortie, fetch: f })).rejects.toThrow(/titre "Taps" au lieu de "Ancien titre"/);

    writeFileSync(join(racine, "manifeste.json"), JSON.stringify({ ...manifeste, mixes: [] }));
    await expect(recupererContenu({ content: racine, base: BASE, sortie, fetch: f })).rejects.toThrow(/taps : dans content\/ mais pas dans le manifeste/);
  });

  it("refuse un fichier audio introuvable sur l'origine", async () => {
    const { racine, empreinte } = await contenuDeTest();
    const sortie = temporaire(mkdtempSync(join(tmpdir(), "sortie-")));
    temporaire(racine);

    await expect(recupererContenu({ content: racine, base: BASE, sortie, fetch: origine(empreinte, new Map()).f })).rejects.toThrow(/\.flac : HTTP 404/);
  });

  it("ne retélécharge pas un audio déjà rangé, mais le vérifie encore", async () => {
    const { racine, empreinte, audio } = await contenuDeTest();
    const sortie = temporaire(mkdtempSync(join(tmpdir(), "sortie-")));
    temporaire(racine);
    await recupererContenu({ content: racine, base: BASE, sortie, fetch: origine(empreinte, audio).f });

    const second = origine(empreinte, audio);
    await recupererContenu({ content: racine, base: BASE, sortie, fetch: second.f });
    expect(second.demandes).toEqual([]);

    writeFileSync(join(sortie, empreinte, "blue.flac"), "abîmé");
    await expect(recupererContenu({ content: racine, base: BASE, sortie, fetch: second.f })).rejects.toThrow(/refusé/);
    expect(readdirSync(sortie)).toEqual([]);
  });
});

// --- publish-content ---

describe("publierContenu (publish-content)", { timeout: DELAI }, () => {
  const temporaires: string[] = [];
  const temporaire = (d: string) => (temporaires.push(d), d);
  afterEach(() => temporaires.splice(0).forEach((d) => rmSync(d, { recursive: true, force: true })));

  /** Un Mix livré `sinus` : Stems Opus d'un golden, Chart et samples d'un autre. Le mix.json et le
   * Chart dans `content/`, l'audio encodé dans `audio/sinus/`, hors du repo. */
  function production() {
    const content = temporaire(mkdtempSync(join(tmpdir(), "content-")));
    const audio = temporaire(mkdtempSync(join(tmpdir(), "audio-")));
    mkdirSync(join(content, "sinus"));
    writeFileSync(join(content, "sinus", "mix.json"), JSON.stringify({ format: 1, title: "Sinus", artist: "dj-rro", licence: LICENCE }));
    writeFileSync(join(content, "sinus", "chart_expert.json"), readFileSync(join(GOLDEN, "mixes/fx/chart_expert.json")));
    writeFileSync(join(content, "CREDITS.md"), "# Crédits\n");
    writeFileSync(join(content, "manifeste.json"), JSON.stringify({ format: 1, mixes: [] }));
    mkdirSync(join(audio, "sinus", "samples"), { recursive: true });
    for (const stem of ["green.opus", "blue.opus", "red.opus"]) {
      writeFileSync(join(audio, "sinus", stem), readFileSync(join(GOLDEN, "mixes/opus/sinus-3-lanes", stem)));
    }
    for (const sample of ["01.wav", "02.wav"]) {
      writeFileSync(join(audio, "sinus", "samples", sample), readFileSync(join(GOLDEN, "mixes/fx/samples", sample)));
    }
    return { content, audio };
  }

  /** Un téléverseur qui note ce qu'il reçoit. */
  function bucket(deja: string[] = []) {
    const envois: { cle: string; type: string; octets: number }[] = [];
    return {
      envois,
      existe: async (cle: string) => deja.includes(cle),
      envoyer: async (cle: string, fichier: string, type: string) => {
        envois.push({ cle, type, octets: readFileSync(fichier).length });
      },
    };
  }

  it("régénère le manifeste avec les Empreintes du jeu, lisible par le jeu", async () => {
    const { content, audio } = production();

    await publierContenu({ content, audio, ...bucket() });

    const [livre] = lireManifesteDuJeu(JSON.parse(readFileSync(join(content, "manifeste.json"), "utf8")));
    const mix = new Map([...fichiers(join(audio, "sinus")), ["chart_expert.json", readFileSync(join(content, "sinus", "chart_expert.json"))]]);
    const { empreinte, charts } = await empreintesDuJeu(new Map([...mix].map(([c, o]) => [c, new Blob([new Uint8Array(o)])])));
    expect(livre).toEqual({
      slug: "sinus",
      empreinte,
      titre: "Sinus",
      artiste: "dj-rro",
      licence: LICENCE,
      charts: [{ difficulte: "expert", empreinteChart: charts.expert }],
      audio: ["green.opus", "blue.opus", "red.opus", "samples/01.wav", "samples/02.wav"],
      taille: [...fichiers(join(audio, "sinus")).values()].reduce((n, o) => n + o.length, 0),
      duree: 4,
    });
  });

  it("pousse l'audio sous <empreinte>/, avec son type, sauf ce que le bucket a déjà", async () => {
    const { content, audio } = production();
    const b = bucket();
    await publierContenu({ content, audio, ...b });
    const { empreinte } = JSON.parse(readFileSync(join(content, "manifeste.json"), "utf8")).mixes[0];

    expect(b.envois.map((e) => [e.cle, e.type])).toEqual([
      [`${empreinte}/green.opus`, "audio/ogg; codecs=opus"],
      [`${empreinte}/blue.opus`, "audio/ogg; codecs=opus"],
      [`${empreinte}/red.opus`, "audio/ogg; codecs=opus"],
      [`${empreinte}/samples/01.wav`, "audio/wav"],
      [`${empreinte}/samples/02.wav`, "audio/wav"],
    ]);

    const deja = bucket([`${empreinte}/green.opus`, `${empreinte}/samples/01.wav`]);
    await publierContenu({ content, audio, ...deja });
    expect(deja.envois.map((e) => e.cle)).toEqual([`${empreinte}/blue.opus`, `${empreinte}/red.opus`, `${empreinte}/samples/02.wav`]);
  });

  it("ce qu'il publie, fetch-content le récupère et le vérifie (CA-3 de bout en bout)", async () => {
    const { content, audio } = production();
    const sortie = temporaire(mkdtempSync(join(tmpdir(), "sortie-")));
    await publierContenu({ content, audio, ...bucket() });
    const { empreinte } = JSON.parse(readFileSync(join(content, "manifeste.json"), "utf8")).mixes[0];

    await recupererContenu({ content, base: BASE, sortie, fetch: origine(empreinte, fichiers(join(audio, "sinus"))).f });

    expect(fichiers(join(sortie, empreinte))).toEqual(fichiers(join(audio, "sinus")));
  });

  it("refuse un Mix sans ses trois Stems Opus, ou avec un fichier hors du format", async () => {
    const { content, audio } = production();
    rmSync(join(audio, "sinus", "red.opus"));
    writeFileSync(join(audio, "sinus", "red.flac"), "flac");
    const b = bucket();

    await expect(publierContenu({ content, audio, ...b })).rejects.toThrow(/sinus : .*red\.opus/);
    await expect(publierContenu({ content, audio, ...b })).rejects.toThrow(/sinus : .*red\.flac/);
    expect(b.envois).toEqual([]);
    expect(JSON.parse(readFileSync(join(content, "manifeste.json"), "utf8")).mixes).toEqual([]);
  });

  it("refuse un Mix de content/ sans audio encodé", async () => {
    const { content, audio } = production();
    rmSync(join(audio, "sinus"), { recursive: true });

    await expect(publierContenu({ content, audio, ...bucket() })).rejects.toThrow(/sinus : .*introuvable/);
  });
});

// --- la CLI de fetch-content, telle que la lancent le Dockerfile et la CI ---

describe("node tools/fetch-content.mjs", { timeout: DELAI }, () => {
  const SCRIPT = fileURLToPath(new URL("../../../tools/fetch-content.mjs", import.meta.url));
  const lancer = (args: string[]) =>
    new Promise<{ code: number; sortie: string }>((ok) => {
      execFile(process.execPath, [SCRIPT, ...args], (e, stdout, stderr) => ok({ code: e ? Number(e.code) : 0, sortie: stdout + stderr }));
    });

  it("vérifie l'audio servi par HTTP (code 0), et refuse un Chart retouché (code 1)", async () => {
    const { racine, empreinte, audio } = await contenuDeTest();
    const sortie = mkdtempSync(join(tmpdir(), "sortie-"));
    const serveur = createServer((req, res) => {
      const octets = audio.get((req.url ?? "").replace(`/${empreinte}/`, ""));
      res.statusCode = octets ? 200 : 404;
      res.end(octets);
    });
    await new Promise<void>((ok) => serveur.listen(0, "127.0.0.1", ok));
    const base = `http://127.0.0.1:${(serveur.address() as AddressInfo).port}/`;
    try {
      const bon = await lancer(["--content", racine, "--base", base, "--sortie", sortie]);
      expect(bon).toEqual({ code: 0, sortie: expect.stringContaining(`taps : ${empreinte} vérifié`) });
      expect(fichiers(join(sortie, empreinte))).toEqual(audio);

      writeFileSync(join(racine, "taps", "chart_expert.json"), "{}");
      const retouche = await lancer(["--content", racine, "--base", base, "--sortie", mkdtempSync(join(tmpdir(), "sortie-"))]);
      expect(retouche).toEqual({ code: 1, sortie: expect.stringContaining("publish-content") });
    } finally {
      serveur.close();
      [racine, sortie].forEach((d) => rmSync(d, { recursive: true, force: true }));
    }
  });
});
