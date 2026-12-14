// Les fichiers d'un dossier de Mix choisi par l'utilisateur, par chemin relatif à ce dossier :
// showDirectoryPicker(), avec repli sur <input webkitdirectory> (PRD M12, ticket 4).

/** Le chemin d'un fichier de <input webkitdirectory>, sans le dossier choisi qui le préfixe. */
export function cheminDansLeMix(cheminRelatif: string): string {
  return cheminRelatif.slice(cheminRelatif.indexOf("/") + 1);
}

/** Les fichiers choisis par <input webkitdirectory>. */
export function depuisInput(liste: FileList): Map<string, Blob> {
  return new Map([...liste].map((f) => [cheminDansLeMix(f.webkitRelativePath), f]));
}

/** Les fichiers d'un dossier choisi par showDirectoryPicker(), sous-dossiers compris. */
export async function depuisDossier(
  dossier: FileSystemDirectoryHandle,
  prefixe = "",
  fichiers = new Map<string, Blob>(),
): Promise<Map<string, Blob>> {
  for await (const entree of dossier.values()) {
    if (entree.kind === "file") {
      fichiers.set(prefixe + entree.name, await (entree as FileSystemFileHandle).getFile());
    } else {
      await depuisDossier(entree as FileSystemDirectoryHandle, `${prefixe}${entree.name}/`, fichiers);
    }
  }
  return fichiers;
}

declare global {
  interface Window {
    /** File System Access : Chrome et Edge seulement. */
    showDirectoryPicker?(options?: { mode?: "read" }): Promise<FileSystemDirectoryHandle>;
  }
}
