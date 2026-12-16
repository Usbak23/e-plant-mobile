import {BPBKS_PHOTO_FIELDS, IBPBKSPhotoUpload} from '@app/models/eplant/BPBKS'
import {persistPhotoFile} from '@app/domain/services/utils/photoFiles'

/**
 * Turns the TPHs of a BPBKS the server just saved into photo upload queue entries. Each photo is kept in the app's
 * document folder until it is uploaded, so a photo still waiting in the queue survives the cache being cleared.
 */
export const buildBPBKSPhotoUploads = async (
  tphForms: any[],
  findCreatedTph: (tph: any, index: number) => any,
): Promise<IBPBKSPhotoUpload[]> => {
  const uploads: IBPBKSPhotoUpload[] = []
  for (let i = 0; i < tphForms.length; i++) {
    const tph = tphForms[i]
    const createdTph = findCreatedTph(tph, i)
    if (!createdTph?.id) {
      continue
    }
    const photos: IBPBKSPhotoUpload['photos'] = {}
    for (const field of BPBKS_PHOTO_FIELDS) {
      const photo = tph?.[field]
      if (!photo?.uri) {
        continue
      }
      try {
        photos[field] = await persistPhotoFile(photo, `bpbks_photo_${createdTph.id}_${field}_${Date.now()}.jpg`)
      } catch (e: any) {
        // Keep the original file: it still uploads unless Android clears the cache first.
        console.warn(`Could not keep photo ${field} for upload:`, e?.message)
        photos[field] = {uri: photo.uri, type: photo.type || 'image/jpeg', fileName: photo.fileName || `${field}.jpg`}
      }
    }
    if (Object.keys(photos).length > 0) {
      uploads.push({bpbksTphId: createdTph.id, photos, status: 'pending', createdAt: Date.now()})
    }
  }
  return uploads
}
