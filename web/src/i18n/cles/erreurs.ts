// Généré depuis en/erreurs.json par tests/i18n/catalogues.test.ts : ne pas modifier.
// `npx vitest run tests/i18n -u` le réécrit.

declare module "../types" {
  interface Catalogues {
    erreurs: {
      "audio.sansSortie": never;
      "bibliotheque.indisponible": "cause";
      "configuration.illisible": "detail";
      "import.charts": "detail";
      "import.durees": never;
      "import.encodage": "detail";
      "import.illisible": "detail" | "fichier";
      "import.opusImpossible": never;
      "import.plusieursMixJson": never;
      "import.sansMixJson": never;
      "import.troisFichiers": never;
      "import.tropCourt": "fichier";
      "import.tropLong": "fichier";
      "import.zipIllisible": "detail";
      "inattendue": "detail";
      "livre.empreinte": "titre";
      "livre.http": "statut" | "titre" | "url";
      "livre.nonTelecharge": "cause" | "titre";
      "livre.reseau": "detail" | "titre" | "url";
      "livres.indisponibles": "cause";
      "manifeste.doublon": "titre";
      "manifeste.format": "format";
      "manifeste.illisible": never;
      "manifeste.indisponible": "statut";
      "manifeste.invalide": "mix" | "raison";
      "manifeste.sansListe": never;
      "mix.AnalyseAbsente": never;
      "mix.AudioIllisible": "detail" | "fichier";
      "mix.BpmInvalide": never;
      "mix.ChartInvalide": "detail" | "fichier";
      "mix.ChartInvalide.element": "detail" | "element" | "fichier" | "index";
      "mix.CodecsMelanges": "fichier" | "reference";
      "mix.DifficulteInconnue": "difficulte";
      "mix.DureeDifferente": "fichier" | "frames" | "framesReference" | "reference";
      "mix.DureeInvalide": "frames";
      "mix.FichierManquant": "fichier";
      "mix.FormatInconnu": "attendu" | "fichier" | "format";
      "mix.FrequenceInvalide": "attendue" | "fichier" | "frequence";
      "mix.Io": "detail" | "fichier";
      "mix.JsonIllisible": "detail" | "fichier";
      "mix.LaneInconnue": "lane";
      "mix.MixTropCourt": never;
      "mix.PasStereo": "fichier" | "n";
      "mix.SlotInconnu": "slot";
      "mix.StemDouble": "flac" | "opus";
      "mix.StemManquant": "lane";
      "mix.StemsDeDureesDifferentes": never;
      "mix.TempoIntrouvable": never;
      "mix.TexteNonUtf8": "fichier";
      "partie.chartManquant": "difficulte" | "titre";
      "partie.scoreNonGarde": "cause";
      "playlist.lancement": "cause";
      "playlist.livreAbsent": "empreinte";
      "quota": "libre" | "necessaire";
      "sauvegarde.bibliothequeIndisponible": never;
      "sauvegarde.mixNonRestaure": "cause" | "titre";
      "sauvegarde.pasUnZip": "detail";
      "sauvegarde.pasUneSauvegarde": "fichier";
      "sauvegarde.restauration": never;
      "sauvegarde.sectionIllisible": "section";
      "sauvegarde.tropRecente": "max" | "version";
      "sauvegarde.versionInvalide": "fichier";
      "separation.echec": "detail";
      "separation.modeleCorrompu": "fichier";
      "separation.modeleIndisponible": "cause";
      "wii.ecritureRejetee": "code" | "etape";
      "wii.envoiRefuse": "detail" | "etape" | "rapport";
      "wii.extensionInconnue": "id";
      "wii.lectureRejetee": "code" | "etape";
      "wii.sansReponse": "etape";
    };
  }
}

export {};
