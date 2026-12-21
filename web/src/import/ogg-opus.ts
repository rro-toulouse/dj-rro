// Le conteneur Ogg d'un Stem en Opus (#10 ; RFC 3533 et 7845). WebCodecs rend des paquets Opus nus :
// ce module en fait le fichier `.opus` du format natif, que `decodeAudioData` et rro_page.wasm
// lisent. Le granule position final donne la durée à la frame près.

/** La durée d'un paquet : 20 ms à 48 kHz. */
export const FRAMES_PAR_PAQUET = 960;

const FREQUENCE = 48_000;
const CANAUX = 2;
/** Drapeaux de page : ouverture et fermeture du flux. */
const BOS = 0x02;
const EOS = 0x04;
const ENTETE_PAGE = 27;
/** Un paquet s'écrit en segments de 255 octets, terminés par un segment plus court. */
const SEGMENT = 255;
const SEGMENTS_PAR_PAGE = 255;
/** Une page par seconde d'audio, au plus : ce que recommande la RFC 7845. */
const PAQUETS_PAR_PAGE = 50;
/** Le numéro du flux. Il est fixe : le même audio donne les mêmes octets, donc la même Empreinte. */
const FLUX = 0x646a7272;

/** La table du CRC d'Ogg : polynôme 0x04c11db7, sans réflexion. */
const CRC = Uint32Array.from({ length: 256 }, (_, i) => {
  let c = i << 24;
  for (let bit = 0; bit < 8; bit++) {
    c = c & 0x80000000 ? (c << 1) ^ 0x04c11db7 : c << 1;
  }
  return c;
});

function crc(octets: Uint8Array): number {
  let c = 0;
  for (const o of octets) {
    c = (c << 8) ^ CRC[(c >>> 24) ^ o];
  }
  return c >>> 0;
}

const ascii = (texte: string) => new TextEncoder().encode(texte);

/** `OpusHead` (RFC 7845, §5.1) : stéréo, sans gain. */
function opusHead(preSkip: number): Uint8Array {
  const tete = new Uint8Array(19);
  const v = new DataView(tete.buffer);
  tete.set(ascii("OpusHead"));
  v.setUint8(8, 1);
  v.setUint8(9, CANAUX);
  v.setUint16(10, preSkip, true);
  v.setUint32(12, FREQUENCE, true);
  return tete;
}

/** `OpusTags` (RFC 7845, §5.2) : le nom du programme, aucun commentaire. */
function opusTags(): Uint8Array {
  const programme = ascii("dj-rro");
  const tags = new Uint8Array(16 + programme.length);
  tags.set(ascii("OpusTags"));
  new DataView(tags.buffer).setUint32(8, programme.length, true);
  tags.set(programme, 12);
  return tags;
}

const segmentsDe = (paquet: Uint8Array) => Math.floor(paquet.length / SEGMENT) + 1;

/** Écrit un flux Ogg/Opus stéréo, paquet par paquet. Il ne garde que les octets encodés. */
export class EcrivainOggOpus {
  private readonly pages: Uint8Array<ArrayBuffer>[] = [];
  private readonly paquets: Uint8Array[] = [];

  /** `preSkip` : les frames que le décodeur jette au début, le retard de l'encodeur. */
  constructor(private readonly preSkip: number) {
    this.page([opusHead(preSkip)], 0, BOS);
    this.page([opusTags()], 0, 0);
  }

  /** Ajoute le paquet suivant, de {@link FRAMES_PAR_PAQUET} frames. */
  ajouter(paquet: Uint8Array): void {
    this.paquets.push(paquet);
  }

  /**
   * Ferme le flux d'un audio de `frames` frames et rend le fichier. Les paquets qui commencent après
   * la fin sont écartés ; le décodeur coupe ce qui dépasse dans le dernier.
   */
  finir(frames: number): Blob {
    const granule = this.preSkip + frames;
    const voulus = Math.ceil(granule / FRAMES_PAR_PAQUET);
    if (this.paquets.length < voulus) {
      throw new Error(`${this.paquets.length} Opus packets for ${frames} frames, ${voulus} needed`);
    }
    for (let debut = 0; debut < voulus; ) {
      let fin = debut;
      let segments = 0;
      while (fin < Math.min(voulus, debut + PAQUETS_PAR_PAGE)) {
        segments += segmentsDe(this.paquets[fin]);
        if (segments > SEGMENTS_PAR_PAGE) break;
        fin++;
      }
      const derniere = fin === voulus;
      this.page(this.paquets.slice(debut, fin), derniere ? granule : fin * FRAMES_PAR_PAQUET, derniere ? EOS : 0);
      debut = fin;
    }
    return new Blob(this.pages, { type: "audio/ogg" });
  }

  /** Ajoute une page qui contient `paquets`, entiers. */
  private page(paquets: Uint8Array[], granule: number, drapeaux: number): void {
    const table = paquets.flatMap((p) => [...new Array<number>(segmentsDe(p) - 1).fill(SEGMENT), p.length % SEGMENT]);
    const debut = ENTETE_PAGE + table.length;
    const page = new Uint8Array(debut + paquets.reduce((n, p) => n + p.length, 0));
    const v = new DataView(page.buffer);
    page.set(ascii("OggS"));
    v.setUint8(5, drapeaux);
    v.setBigInt64(6, BigInt(granule), true);
    v.setUint32(14, FLUX, true);
    v.setUint32(18, this.pages.length, true);
    v.setUint8(26, table.length);
    page.set(table, ENTETE_PAGE);
    let i = debut;
    for (const p of paquets) {
      page.set(p, i);
      i += p.length;
    }
    v.setUint32(22, crc(page), true);
    this.pages.push(page);
  }
}
