import RNFS from 'react-native-fs'

export interface IPhotoFile {
  uri: string
  type?: string
  fileName?: string
}

const toPath = (uri: string) => (uri.startsWith('file://') ? uri.slice(7) : uri)

const isAppDocument = (path: string) => path.startsWith(RNFS.DocumentDirectoryPath)

/**
 * Keeps a photo in the app's document folder until it is uploaded: camera and resize output lives in the cache,
 * which Android may clear while the photo is still waiting in the upload queue. Photos already there (offline
 * drafts) are returned as they are.
 */
export const persistPhotoFile = async (photo: IPhotoFile, fileName: string): Promise<IPhotoFile> => {
  const source = toPath(photo.uri)
  if (isAppDocument(source)) {
    return photo
  }
  const destination = `${RNFS.DocumentDirectoryPath}/${fileName}`
  await RNFS.copyFile(source, destination)
  return {uri: `file://${destination}`, type: photo.type || 'image/jpeg', fileName}
}

/** Removes a photo kept by persistPhotoFile once it is uploaded. Files outside the document folder are left alone. */
export const deletePhotoFile = async (photo?: IPhotoFile) => {
  if (!photo?.uri) {
    return
  }
  const path = toPath(photo.uri)
  if (!isAppDocument(path)) {
    return
  }
  try {
    if (await RNFS.exists(path)) {
      await RNFS.unlink(path)
    }
  } catch (e: any) {
    console.warn('Could not delete uploaded photo:', path, e?.message)
  }
}

export const photoFileExists = async (photo?: IPhotoFile) => {
  if (!photo?.uri) {
    return false
  }
  try {
    return await RNFS.exists(toPath(photo.uri))
  } catch {
    return false
  }
}
