// La génération de cles/<écran>.ts depuis le catalogue anglais d'un écran (PRD M18) : `tsc` ne garde
// pas le texte d'un JSON importé, le nom des paramètres passe donc par ce fichier généré.

/** Les noms des paramètres `{nom}` d'un texte, ou de toutes les catégories d'un pluriel, triés. */
export function parametres(texte: unknown): string[] {
  const morceaux = typeof texte === "string" ? [texte] : Object.values((texte ?? {}) as Record<string, string>);
  return [...new Set(morceaux.flatMap((m) => [...m.matchAll(/\{(\w+)\}/g)].map((p) => p[1])))].sort();
}

/** Le source de cles/<ecran>.ts pour le catalogue anglais `catalogue`. */
export function typesDuCatalogue(ecran: string, catalogue: Record<string, unknown>): string {
  const lignes = Object.keys(catalogue)
    .sort()
    .map((cle) => {
      const noms = parametres(catalogue[cle]);
      return `      ${JSON.stringify(cle)}: ${noms.length === 0 ? "never" : noms.map((n) => JSON.stringify(n)).join(" | ")};`;
    });
  return [
    `// Généré depuis en/${ecran}.json par tests/i18n/catalogues.test.ts : ne pas modifier.`,
    "// `npx vitest run tests/i18n -u` le réécrit.",
    "",
    'declare module "../types" {',
    "  interface Catalogues {",
    `    ${ecran}: {`,
    ...lignes,
    "    };",
    "  }",
    "}",
    "",
    "export {};",
    "",
  ].join("\n");
}
