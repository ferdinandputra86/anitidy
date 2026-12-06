/** Folder di root library yang bukan judul anime: folder proyek aplikasi ini sendiri dan folder sistem/tersembunyi. */
export const APP_FOLDER = 'AnimeRename'

export function isIgnoredName(name: string): boolean {
  return (
    name.toLowerCase() === APP_FOLDER.toLowerCase() ||
    /^[._$]/.test(name) ||
    /^(System Volume Information|\$RECYCLE\.BIN)$/i.test(name)
  )
}
