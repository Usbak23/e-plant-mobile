import qs from 'query-string'
import IStdResponse from '@app/models/commons/IStdResponse'
import BaseService from '@app/domain/services/BaseServices'
import {IBPBKSFormDataCreate, IBPBKSFormDataUpdate, IBPBKSResponse} from '@app/models/eplant/BPBKS'
import {AxiosResponse} from 'axios'
import {IRESTApiResponse} from '../types'
import {GET, POST} from '../utils/http'

const PHOTO_UPLOAD_TIMEOUT_MS = 90 * 1000
// TPHs whose photos upload at the same time. More splits a weak field connection until requests time out.
export const PHOTO_UPLOAD_CONCURRENCY = 2

export default class BKMService extends BaseService {
  private get d() {
    return this.config
  }

  createBPBKS(formData: IBPBKSFormDataCreate): Promise<AxiosResponse<IRESTApiResponse<IStdResponse>>> {
    const data = {
      divisionId: formData?.divisionId,
      date: formData?.date,
      foremanId: formData?.foremanId,
      harvesterId: formData?.harvesterId,
      cutNumber: formData?.cutNumber,
      gardenTonnageId: formData?.gardenTonnageId,
      // Lets the server recognise a retry of a submission it already saved and return it instead of a duplicate.
      tempId: formData?.tempId,
      tphs: formData?.tphs?.map((e: IBPBKSFormDataCreate['tphs'][number]) => ({
        tphId: e?.tphId,
        blockId: e?.blockId,
        plantingYear: e?.plantingYear,
        numberOfLength: parseInt(e?.numberOfLength?.toString() || '0', 10),
        loose: parseInt(e?.loose?.toString() || '0', 10),
        ripeFruitChecked: parseInt(e?.ripeFruitChecked?.toString() || '0', 10),
        rawFruitChecked: parseInt(e?.rawFruitChecked?.toString() || '0', 10),
        lateRipeChecked: parseInt(e?.lateRipeChecked?.toString() || '0', 10),
        rottenFruitChecked: parseInt(e?.rottenFruitChecked?.toString() || '0', 10),
        longHandleChecked: parseInt(e?.longHandleChecked?.toString() || '0', 10),
        looseChecked: parseFloat(e?.looseChecked?.toString() || '0'),
      })),
    }

    return POST(`${this.d.eplantDomain}/api/eplant-server/web/v0/bpbks/create`, data)
  }

  editBPBKS(formData: IBPBKSFormDataUpdate): Promise<AxiosResponse<IRESTApiResponse<IStdResponse>>> {
    return POST(`${this.d.eplantDomain}/api/eplant-server/web/v0/bpbks/update/${formData.id}`, formData)
  }

  getBPBKSAll(param: {
    page: number
    limit: number
    foremanId?: string
    organizationId?: string
    divisionId?: string
    date?: string
    sort?: string
  }): Promise<AxiosResponse<IRESTApiResponse<IBPBKSResponse>>> {
    return GET(`${this.d.eplantDomain}/api/eplant-server/web/v0/bpbks/list?${qs.stringify(param)}`)
  }

  deleteBPBKS(id: string): Promise<AxiosResponse<IRESTApiResponse<IStdResponse>>> {
    return POST(`${this.d.eplantDomain}/api/eplant-server/web/v0/bpbks/delete/${id}`)
  }

  exportBPBKSURL(param: {divisionId?: string; date?: string; foremanId?: string}): string {
    return `${this.d.eplantDomain}/api/eplant-server/web/v0/bpbks/export?${qs.stringify(param)}`
  }

  exportBPBKS(param: {
    divisionId?: string
    date?: string
    foremanId?: string
  }): Promise<AxiosResponse<IRESTApiResponse>> {
    return GET(this.exportBPBKSURL(param), {
      responseType: 'blob',
    })
  }

  scanQRCode(qrCode: string): Promise<AxiosResponse<IRESTApiResponse>> {
    return POST(`${this.d.eplantDomain}/api/eplant-server/web/v0/bpbks/scan-qr`, { qrCode })
  }

  uploadPhotos(bpbksTphId: string, photos: {
    photoFruitFront?: any
    photoFruitBack?: any
    photoFruitSide?: any
    photoKrani?: any
  }): Promise<AxiosResponse<IRESTApiResponse>> {
    const formData = new FormData()
    formData.append('bpbksTphsId', bpbksTphId)
    const fields = ['photoFruitFront', 'photoFruitBack', 'photoFruitSide', 'photoKrani'] as const
    for (const field of fields) {
      const photo = photos[field]
      if (photo) formData.append(field, { uri: photo.uri, type: photo.type || 'image/jpeg', name: photo.fileName || `${field}.jpg` } as any)
    }
    // Up to 4 photos per request over field networks: the default 15s timeout cuts them off.
    return POST(
      `${this.d.eplantDomain}/api/eplant-server/web/v0/bpbks/upload-photos`,
      formData,
      { 'Content-Type': 'multipart/form-data' },
      { timeout: PHOTO_UPLOAD_TIMEOUT_MS },
    )
  }

  /**
   * bpbks/create returns every bpbksTphs of the BPBKS header (shared by several harvesters),
   * so match the created row by TPH + harvester instead of by array index.
   */
  findCreatedTph(createdTphs: any[], tphId?: string, harvesterId?: string, fallbackIndex?: number): any {
    const rowTphId = (ct: any) => ct?.tph?.id ?? ct?.tphId
    const rowHarvesterId = (ct: any) => ct?.harvester?.id ?? ct?.harvesterId
    if (tphId) {
      const exact = createdTphs.find(ct => rowTphId(ct) === tphId && (!harvesterId || rowHarvesterId(ct) === harvesterId))
      if (exact) return exact
      const byTph = createdTphs.find(ct => rowTphId(ct) === tphId)
      if (byTph) return byTph
    }
    return fallbackIndex !== undefined ? createdTphs[fallbackIndex] : undefined
  }

  /** uploadPhotos with retries (field networks are flaky). Throws the last error if every attempt fails. */
  async uploadPhotosWithRetry(
    bpbksTphId: string,
    photos: Parameters<BKMService['uploadPhotos']>[1],
    retries = 1,
  ): Promise<AxiosResponse<IRESTApiResponse>> {
    let lastError: any
    for (let attempt = 0; attempt <= retries; attempt++) {
      try {
        return await this.uploadPhotos(bpbksTphId, photos)
      } catch (e: any) {
        lastError = e
        console.warn(
          `Photo upload attempt ${attempt + 1} failed for TPH ${bpbksTphId}:`,
          e?.response?.status,
          e?.response?.data?.message || e?.message,
        )
      }
    }
    throw lastError
  }
}
