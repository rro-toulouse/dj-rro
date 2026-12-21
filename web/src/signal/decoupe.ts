// La découpe d'un Stem en Opus pour l'Extrait (ADR 0021) : décoder un Mix entier pour en écouter vingt
// secondes prendrait 70 Mo par Stem à chaque titre survolé. Les pages d'Ogg (RFC 3533) portent leur
// position : on garde les en-têtes et les pages du passage. `decodeAudioData` lit le résultat.
//
// Le décodeur coupe le début à sa façon (pre-skip) : c'est la fin du passage, `fin`, qui est exacte.

const ENTETE_PAGE = 27;
/** Drapeau d'une page qui commence par la suite d'un paquet. */
const SUITE = 0x01;
/** Un décodeur Opus converge en 80 ms (RFC 7845, §4.6) : une page de plus au début. */
const CONVERGENCE = 3_840;
/** Les pages OpusHead et OpusTags. */
const PAGES_ENTETE = 2;

interface Page {
  debut: number;
  fin: number;
  granule: number;
  suite: boolean;
}

const estOgg = (o: Uint8Array, i: number) => o[i] === 0x4f && o[i + 1] === 0x67 && o[i + 2] === 0x67 && o[i + 3] === 0x53;

/** Les pages de `octets`, ou `null` si ce n'est pas un flux Ogg Opus. */
function lirePages(octets: Uint8Array): { pages: Page[]; preSkip: number } | null {
  const v = new DataView(octets.buffer, octets.byteOffset, octets.byteLength);
  const pages: Page[] = [];
  let i = 0;
  while (i + ENTETE_PAGE <= octets.length && estOgg(octets, i)) {
    const segments = octets[i + 26];
    let fin = i + ENTETE_PAGE + segments;
    for (let s = 0; s < segments; s++) {
      fin += octets[i + ENTETE_PAGE + s];
    }
    if (fin > octets.length) {
      break;
    }
    pages.push({ debut: i, fin, granule: Number(v.getBigInt64(i + 6, true)), suite: (octets[i + 5] & SUITE) !== 0 });
    i = fin;
  }
  if (pages.length <= PAGES_ENTETE) {
    return null;
  }
  const tete = pages[0].debut + ENTETE_PAGE + octets[26];
  const opus = new TextDecoder().decode(octets.subarray(tete, tete + 8)) === "OpusHead";
  return opus ? { pages, preSkip: v.getUint16(tete + 10, true) } : null;
}

/** La durée du Stem `octets`, en frames à 48 kHz, ou `null` si ce n'est pas de l'Ogg Opus. */
export function dureeOpus(octets: Uint8Array): number | null {
  const lu = lirePages(octets);
  return lu && lu.pages.at(-1)!.granule - lu.preSkip;
}

/**
 * Les pages de `octets` qui couvrent `duree` frames à partir de `debut`, précédées des en-têtes.
 * `fin` est la position, dans le Mix, de la fin de l'audio gardé. `null` : pas de l'Ogg Opus.
 */
export function decouperOpus(octets: Uint8Array, debut: number, duree: number): { octets: Uint8Array<ArrayBuffer>; fin: number } | null {
  const lu = lirePages(octets);
  if (!lu) {
    return null;
  }
  const { pages, preSkip } = lu;
  // La première page gardée commence avant `debut`, au bord d'un paquet.
  let premiere = PAGES_ENTETE;
  for (let p = PAGES_ENTETE + 1; p < pages.length; p++) {
    if (pages[p - 1].granule - preSkip > debut - CONVERGENCE) {
      break;
    }
    if (!pages[p].suite) {
      premiere = p;
    }
  }
  let derniere = pages.findIndex((p, i) => i >= premiere && p.granule - preSkip >= debut + duree);
  if (derniere < 0) {
    derniere = pages.length - 1;
  }
  const entete = octets.subarray(0, pages[PAGES_ENTETE - 1].fin);
  const corps = octets.subarray(pages[premiere].debut, pages[derniere].fin);
  const resultat = new Uint8Array(entete.length + corps.length);
  resultat.set(entete);
  resultat.set(corps, entete.length);
  return { octets: resultat, fin: pages[derniere].granule - preSkip };
}
