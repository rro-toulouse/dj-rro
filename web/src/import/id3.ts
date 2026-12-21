// Le titre et l'artiste d'un tag ID3v2.3 ou 2.4 (frames TIT2 et TPE1), en tête d'un mp3 (#12). Rien
// d'autre n'est lu ; un fichier sans tag, ou un tag abîmé, ne donne rien.

export interface Tags {
  titre?: string;
  artiste?: string;
}

const CHAMPS: Readonly<Record<string, keyof Tags>> = { TIT2: "titre", TPE1: "artiste" };
/** Les encodages d'une frame de texte, par leur octet de tête. */
const ENCODAGES = ["latin1", "utf-16", "utf-16be", "utf-8"];
const ENTETE = 10;

/** Un entier de 4 octets ; `synchsafe` : 7 bits utiles par octet. */
const entier = (o: Uint8Array, i: number, synchsafe: boolean) => o.subarray(i, i + 4).reduce((n, b) => n * (synchsafe ? 128 : 256) + b, 0);

export async function lireTags(fichier: Blob): Promise<Tags> {
  const tete = new Uint8Array(await fichier.slice(0, ENTETE).arrayBuffer());
  const version = tete[3];
  if (String.fromCharCode(...tete.subarray(0, 3)) !== "ID3" || (version !== 3 && version !== 4)) {
    return {};
  }
  const octets = new Uint8Array(await fichier.slice(ENTETE, ENTETE + entier(tete, 6, true)).arrayBuffer());
  const tags: Tags = {};
  for (let i = 0; i + ENTETE <= octets.length && octets[i] !== 0; ) {
    const id = String.fromCharCode(...octets.subarray(i, i + 4));
    const taille = entier(octets, i + 4, version === 4);
    const debut = i + ENTETE;
    i = debut + taille;
    const champ = CHAMPS[id];
    const codage = ENCODAGES[octets[debut]];
    if (champ && codage && i <= octets.length) {
      const texte = new TextDecoder(codage).decode(octets.subarray(debut + 1, i)).split("\0")[0].trim();
      if (texte) tags[champ] = texte;
    }
  }
  return tags;
}
