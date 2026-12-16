import {createReducer, isActionOf} from 'typesafe-actions'
import * as actions from '@app/domain/states/bpbks/actions'
import {ActionsType} from '@app/domain/states/store'
import {IEffectAction, IEffectPayload} from '@app/domain/states/types'
import {IBPBKSFormDataCreate, IBPBKSPhotoUpload, IBPBKSResponse, Doc} from '@app/models/eplant/BPBKS'
import {data} from './data'

type bkmTemp = IBPBKSFormDataCreate

export interface IRSBPBKS {
  formBPBKSStatus?: IEffectPayload
  deleteBPBKSStatus?: IEffectPayload
  bpbksAll?: IEffectPayload<IBPBKSResponse>
  bpbksListTemp?: bkmTemp[]
  // Oldest first. Persisted, so uploads continue after the app is closed.
  photoUploadQueue?: IBPBKSPhotoUpload[]
}

const DEFAULT_STATE = {
  // bpbksAll: data,
}

const bkmReducer = createReducer<IRSBPBKS, ActionsType>(DEFAULT_STATE as IRSBPBKS)
  .handleAction(
    [
      actions.createBPBKS.request,
      actions.createBPBKS.failure,
      actions.createBPBKS.success,
      actions.editBPBKS.request,
      actions.editBPBKS.failure,
      actions.editBPBKS.success,
      actions.clearFormBPBKSStatus,
    ],
    (state: IRSBPBKS, action: any) => {
      const payload = (action as IEffectAction).payload
      return {
        ...state,
        formBPBKSStatus: payload,
      }
    },
  )
  .handleAction(
    [
      actions.deleteBPBKS.request,
      actions.deleteBPBKS.failure,
      actions.deleteBPBKS.success,
      actions.clearDeleteBPBKSStatus,
    ],
    (state: IRSBPBKS, action: any) => {
      const payload = (action as IEffectAction).payload
      return {
        ...state,
        deleteBPBKSStatus: payload,
      }
    },
  )
  .handleAction(
    [actions.getBPBKSAll.request, actions.getBPBKSAll.failure, actions.getBPBKSAll.success],
    (state: IRSBPBKS, action: any) => {
      const payload = (action as IEffectAction).payload
      if (payload?.data?.bpbks?.id) {
        return {
          ...state,
          bpbksAll: payload,
        }
      }
      return {
        ...state,
        bpbksAll: {
          ...payload,
          data: state?.bpbksAll?.data,
        },
      }
    },
  )
  .handleType(actions.addBPBKSTemp, (state: IRSBPBKS, action: any) => {
    const payload = action.payload
    return {
      ...state,
      bpbksListTemp: [{...payload, syncStatus: 'pending'}, ...(state?.bpbksListTemp || [])],
    }
  })
  .handleType(actions.editBPBKSTemp, (state: IRSBPBKS, action: any) => {
    const payload = action.payload
    const found = state.bpbksListTemp?.find((e: bkmTemp) => e.tempId === payload.tempId)
    if (found) {
      const tphs = found?.tphs?.map((e: any) => (e.employeeTempId === payload?.employeeTempId ? {...e, ...payload} : e))
      state.bpbksListTemp = state.bpbksListTemp?.map((e: bkmTemp) => (e.tempId === payload.tempId ? {...e, tphs} : e))
    }
    return {
      ...state,
    }
  })
  .handleType(actions.deleteBPBKSEmployeeTemp, (state: IRSBPBKS, action: any) => {
    const payload = action.payload
    const found = state.bpbksListTemp?.find((e: bkmTemp) => e.tempId === payload.tempId)
    if (found) {
      // Without employeeTempId the whole draft was deleted (the list card sends the draft itself). Drafts from the
      // form have no employeeTempId on their TPHs, so filtering by it used to drop every TPH and leave an empty
      // draft that could not be deleted. A draft left with no TPH is removed too.
      const tphs = payload?.employeeTempId
        ? found?.tphs?.filter((e: any) => e.employeeTempId !== payload.employeeTempId)
        : []
      if (!tphs?.length) {
        state.bpbksListTemp = state.bpbksListTemp?.filter((e: bkmTemp) => e.tempId !== payload.tempId)
      } else {
        state.bpbksListTemp = state.bpbksListTemp?.map((e: bkmTemp) => (e.tempId === payload.tempId ? {...e, tphs} : e))
      }
    }
    return {
      ...state,
    }
  })
  .handleType(actions.deleteBPBKSTemp, (state: IRSBPBKS, action: any) => {
    const payload = action.payload
    state.bpbksListTemp = state.bpbksListTemp?.filter((e: bkmTemp) => e.tempId !== payload.tempId)
    return {
      ...state,
    }
  })
  .handleType(actions.updateBPBKSTempStatus, (state: IRSBPBKS, action: any) => {
    const {tempId, syncStatus, syncError, syncRejected} = action.payload
    return {
      ...state,
      bpbksListTemp: state.bpbksListTemp?.map((e: bkmTemp) =>
        e.tempId === tempId
          ? {...e, syncStatus, syncError: syncError || undefined, syncRejected: Boolean(syncRejected)}
          : e,
      ),
    }
  })
  .handleType(
    [actions.clearBpbksDraft.request, actions.clearBpbksDraft.success, actions.clearBpbksDraft.failure],
    (state: IRSBPBKS, action: any) => {
      return {
        ...state,
        bpbksListTemp: [],
        // Logout: queued photos go too (the stream deletes their files on request, then clears them here).
        photoUploadQueue: isActionOf(actions.clearBpbksDraft.success)(action) ? [] : state.photoUploadQueue,
      }
    },
  )
  .handleType(actions.enqueueBPBKSPhotos, (state: IRSBPBKS, action: any) => {
    const items: IBPBKSPhotoUpload[] = action.payload || []
    // A TPH queued again (e.g. a draft resent after a timeout) replaces its earlier entry instead of uploading twice.
    const ids = new Set(items.map(item => item.bpbksTphId))
    return {
      ...state,
      photoUploadQueue: [...(state.photoUploadQueue || []).filter(item => !ids.has(item.bpbksTphId)), ...items],
    }
  })
  .handleType(actions.updateBPBKSPhotoUpload, (state: IRSBPBKS, action: any) => {
    const {bpbksTphId, status, error, rejected} = action.payload
    return {
      ...state,
      photoUploadQueue: state.photoUploadQueue?.map(item =>
        item.bpbksTphId === bpbksTphId ? {...item, status, error: error || undefined, rejected: Boolean(rejected)} : item,
      ),
    }
  })
  .handleType(actions.processBPBKSPhotoQueue, (state: IRSBPBKS, action: any) => {
    const {retryFailed, retryRejected} = action.payload || {}
    if (!retryFailed && !retryRejected) {
      return state
    }
    // Reset every failed upload here, not only the ones picked now: the uploader takes two at a time and its
    // follow-up runs skip failed entries, so the rest would otherwise stay failed.
    return {
      ...state,
      photoUploadQueue: state.photoUploadQueue?.map(item =>
        item.status === 'failed' && (item.rejected ? retryRejected : retryFailed)
          ? {...item, status: 'pending', error: undefined, rejected: false}
          : item,
      ),
    }
  })
  .handleType(actions.resetStaleBPBKSPhotoUploads, (state: IRSBPBKS) => {
    return {
      ...state,
      photoUploadQueue: state.photoUploadQueue?.map(item =>
        item.status === 'uploading' ? {...item, status: 'pending'} : item,
      ),
    }
  })
  .handleType(actions.removeBPBKSPhotoUpload, (state: IRSBPBKS, action: any) => {
    const ids = new Set<string>(action.payload?.bpbksTphIds || [])
    return {
      ...state,
      photoUploadQueue: state.photoUploadQueue?.filter(item => !ids.has(item.bpbksTphId)),
    }
  })
  .handleType(actions.clearBPBKSAll, (state: IRSBPBKS) => {
    return {
      ...state,
      bpbksAll: undefined,
    }
  })

export default bkmReducer
