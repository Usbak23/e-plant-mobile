import {map, catchError, filter, switchMap, concatMap, finalize, mergeMap} from 'rxjs/operators'
import {from, of, EMPTY, concat, defer} from 'rxjs'
import {isActionOf} from 'typesafe-actions'
import * as actions from '@app/domain/states/bpbks/actions'
import {StreamType} from '@app/domain/states/types'
import {
  BPBKS_PHOTO_FIELDS,
  IBPBKSFormDataCreate,
  IBPBKSFormDataUpdate,
  IBPBKSPhotoUpload,
} from '@app/models/eplant/BPBKS'
import uuid from 'react-native-uuid'
import {PHOTO_UPLOAD_CONCURRENCY} from '@app/domain/services/eplant/BPBKSService'
import {deletePhotoFile, photoFileExists} from '@app/domain/services/utils/photoFiles'
import {buildBPBKSPhotoUploads} from './photo-queue'

const autoSyncOnOnline: StreamType = (action$, state$) => {
  return action$.pipe(
    filter((action: any) => action.type === '@@network-connectivity/CONNECTION_CHANGE'),
    filter(() => state$?.value?.network.isConnected),
    concatMap(() => {
      const listTemporary = state$?.value?.bpbks?.bpbksListTemp || []
      const hasPending = listTemporary.some((item: any) => item.syncStatus === 'pending' || item.syncStatus === 'failed')
      if (hasPending) {
        console.log('🔄 Network online: Auto-syncing BPBKS...')
        return of(actions.syncBPBKS())
      }
      return EMPTY
    }),
  )
}

// tempIds of offline BPBKS currently being sent. syncBPBKS is triggered from several places (interval, back
// online, list screen, sync button) and formBPBKSStatus.loading can be cleared by a screen mid-request, so the
// same item used to be sent twice at once and saved twice on the server.
const inFlightSyncTempIds = new Set<string>()

const syncBPBKS: StreamType = (action$, state$) => {
  return action$.pipe(
    filter(isActionOf(actions.syncBPBKS)),
    concatMap(action => {
      const loading = state$?.value?.bpbks.formBPBKSStatus?.loading
      const data = state$?.value?.bpbks.formBPBKSStatus?.data
      const isConnected = state$?.value?.network.isConnected
      const listTemporary = state$?.value?.bpbks?.bpbksListTemp || []
      if (!isConnected || loading || listTemporary.length === 0) {
        return EMPTY
      }

      // A manual retry gives drafts the server rejected one more chance: clear the flag, then sync as usual.
      const rejected = listTemporary.filter(item => item.syncRejected && item.tempId)
      if (action.payload?.retryRejected && rejected.length > 0) {
        return [
          ...rejected.map(item =>
            actions.updateBPBKSTempStatus({tempId: item.tempId!, syncStatus: 'failed', syncRejected: false}),
          ),
          actions.syncBPBKS(),
        ]
      }

      // Oldest first (new drafts are added at the front). Drafts the server rejected are skipped so one bad draft
      // no longer blocks the rest, and drafts that failed on a network or server error go after untried ones.
      const candidates = [...listTemporary]
        .reverse()
        .filter(
          item =>
            item.tempId && item.tempId !== data?.tempId && !inFlightSyncTempIds.has(item.tempId) && !item.syncRejected,
        )
      const next = candidates.find(item => item.syncStatus !== 'failed') || candidates[0]
      if (!next?.tempId) {
        return EMPTY
      }
      inFlightSyncTempIds.add(next.tempId)
      return [
        actions.updateBPBKSTempStatus({tempId: next.tempId, syncStatus: 'syncing'}),
        actions.createBPBKS.request({loading: true, data: next}),
      ]
    }),
  )
}

const createBPBKS: StreamType = (action$, state$, api) => {
  return action$.pipe(
    filter(isActionOf(actions.createBPBKS.request)),
    // concatMap, not switchMap: a newer request must not drop the result of one already sent to the server
    concatMap(action => {
      const newData = !action.payload.data?.tempId
      const isConnected = state$?.value?.network.isConnected
      const tempId = uuid.v4()
      if (!isConnected && newData) {
        const tphs = action.payload.data?.tphs?.map(item => ({
          ...item,
          tempId,
          employeeTempId: uuid.v4(),
        }))
        Object.assign(action.payload.data ?? {}, {tempId, tphs}) 

        return of(
          actions.addBPBKSTemp(action.payload.data),
          actions.createBPBKS.success({
            loading: false,
            //@ts-ignore
            data: {data: {status: 'success', code: 200, response: action.payload.data}},
          }),
          actions.clearFormBPBKSStatus(),
          actions.syncBPBKS(),
        )
      }
      return from(api.bpbksService.createBPBKS(action.payload.data as IBPBKSFormDataCreate)).pipe(
        concatMap((data: any) => {
          const syncingTempId = action.payload.data?.tempId
          const createdTphs = data?.data?.response?.tphs || []
          const tphForms = action.payload.data?.tphs || []

          // The BPBKS is saved: queue its photos for the background uploader instead of making the next draft wait
          // for them (see processPhotoQueue).
          const findCreatedTph = (tph: any, i: number) =>
            api.bpbksService.findCreatedTph(createdTphs, tph.tphId, action.payload.data?.harvesterId, i)
          return from(buildBPBKSPhotoUploads(tphForms, findCreatedTph)).pipe(
            concatMap(photoUploads => {
              const result: any[] = [
                actions.createBPBKS.success({loading: false, data}),
                actions.clearFormBPBKSStatus(),
                actions.getBPBKSAll.request({loading: true, data: action.payload.data}),
                actions.syncBPBKS(),
              ]
              if (syncingTempId) result.unshift(actions.deleteBPBKSTemp(action.payload.data) as any)
              if (photoUploads.length > 0) result.unshift(actions.enqueueBPBKSPhotos(photoUploads))
              return result
            }),
          )
        }),
        catchError(error => {
          const syncingTempId = action.payload.data?.tempId
          if (newData && error.message === 'Network Error') {
            Object.assign(action.payload.data ?? {}, {tempId: uuid.v4()})
            return of(
              actions.addBPBKSTemp(action.payload.data),
              actions.createBPBKS.success({
                loading: false,
                //@ts-ignore
                data: {data: {status: 'success', code: 200, response: action.payload.data}},
              }),
              actions.clearFormBPBKSStatus(),
            )
          }
          // kalau sync retry gagal, tandai failed
          if (syncingTempId) {
            // The server answered and refused this draft (duplicate, validation...): sending it again will not
            // help, so mark it and move on to the next draft. Network/server errors stop here and retry later.
            const status = error?.response?.status
            const syncRejected = Boolean(status && status >= 400 && status < 500 && ![401, 403, 408, 429].includes(status))
            return of(
              actions.updateBPBKSTempStatus({
                tempId: syncingTempId,
                syncStatus: 'failed',
                syncError: error?.message,
                syncRejected,
              }),
              actions.createBPBKS.failure({loading: false, error}),
              actions.clearFormBPBKSStatus(),
              ...(syncRejected ? [actions.syncBPBKS()] : []),
            )
          }
          return of(actions.createBPBKS.failure({loading: false, error}), actions.clearFormBPBKSStatus())
        }),
        finalize(() => {
          const syncingTempId = action.payload.data?.tempId
          if (syncingTempId) inFlightSyncTempIds.delete(syncingTempId)
        }),
      )
    }),
  )
}

// bpbksTphIds whose photos are being uploaded right now. Kept outside the store: a persisted 'uploading' status
// from a run the app was closed in must not block the item after a restart.
const inFlightPhotoUploads = new Set<string>()

// The server refused the photos for good (invalid file, TPH deleted, too large): retrying on its own will not help.
// Other errors, including other 4xx such as an expired session, are retried on the next start, reconnect or tap.
const isRejectedPhotoUpload = (status?: number) => [400, 404, 413, 415, 422].includes(status as number)

const uploadQueuedPhotos = (item: IBPBKSPhotoUpload, api: any) =>
  concat(
    of(actions.updateBPBKSPhotoUpload({bpbksTphId: item.bpbksTphId, status: 'uploading'})),
    defer(async () => {
      const photos: IBPBKSPhotoUpload['photos'] = {}
      for (const field of BPBKS_PHOTO_FIELDS) {
        const photo = item.photos[field]
        if (photo && (await photoFileExists(photo))) {
          photos[field] = photo
        } else if (photo) {
          console.warn(`Queued photo ${field} for TPH ${item.bpbksTphId} no longer exists: ${photo.uri}`)
        }
      }
      // Nothing left to send (files gone): drop the entry instead of failing forever.
      if (Object.keys(photos).length > 0) {
        await api.bpbksService.uploadPhotosWithRetry(item.bpbksTphId, photos)
      }
      await Promise.all(Object.values(item.photos).map(photo => deletePhotoFile(photo)))
    }).pipe(
      mergeMap(() => {
        inFlightPhotoUploads.delete(item.bpbksTphId)
        return [actions.removeBPBKSPhotoUpload({bpbksTphIds: [item.bpbksTphId]}), actions.processBPBKSPhotoQueue()]
      }),
      catchError((error: any) => {
        inFlightPhotoUploads.delete(item.bpbksTphId)
        const status = error?.response?.status
        console.warn(`Photo upload failed for TPH ${item.bpbksTphId}:`, status, error?.message)
        return of(
          actions.updateBPBKSPhotoUpload({
            bpbksTphId: item.bpbksTphId,
            status: 'failed',
            error: error?.response?.data?.message || error?.message,
            rejected: isRejectedPhotoUpload(status),
          }),
          actions.processBPBKSPhotoQueue(),
        )
      }),
      finalize(() => inFlightPhotoUploads.delete(item.bpbksTphId)),
    ),
  )

/**
 * Uploads queued BPBKS photos in the background, PHOTO_UPLOAD_CONCURRENCY TPHs at a time, oldest first. Runs when
 * photos are queued and when an upload finishes. Failed uploads are skipped here so a dead connection does not
 * spin; processBPBKSPhotoQueue({retryFailed}) puts them back as pending (see the reducer and retryPhotoQueue).
 */
const processPhotoQueue: StreamType = (action$, state$, api) => {
  return action$.pipe(
    filter(isActionOf([actions.enqueueBPBKSPhotos, actions.processBPBKSPhotoQueue])),
    mergeMap(() => {
      if (!state$?.value?.network?.isConnected) {
        return EMPTY
      }
      const free = PHOTO_UPLOAD_CONCURRENCY - inFlightPhotoUploads.size
      if (free <= 0) {
        return EMPTY
      }
      const queue: IBPBKSPhotoUpload[] = state$?.value?.bpbks?.photoUploadQueue || []
      const next = queue
        .filter(item => !inFlightPhotoUploads.has(item.bpbksTphId) && item.status !== 'failed')
        .slice(0, free)
      // Claim them now: another trigger in the same tick must not pick the same TPH.
      next.forEach(item => inFlightPhotoUploads.add(item.bpbksTphId))
      return from(next).pipe(mergeMap(item => uploadQueuedPhotos(item, api)))
    }),
  )
}

/** App start and back online: give failed photo uploads another chance (refused ones wait for the user). */
const retryPhotoQueue: StreamType = (action$, state$) => {
  return action$.pipe(
    filter(
      (action: any) =>
        (action.type === 'persist/REHYDRATE' && action.key === 'bpbks') ||
        action.type === '@@network-connectivity/CONNECTION_CHANGE',
    ),
    mergeMap((action: any) => {
      const result: any[] = []
      if (action.type === 'persist/REHYDRATE') {
        result.push(actions.resetStaleBPBKSPhotoUploads())
      }
      const hasQueue = (state$?.value?.bpbks?.photoUploadQueue || []).length > 0
      if (state$?.value?.network?.isConnected && hasQueue) {
        result.push(actions.processBPBKSPhotoQueue({retryFailed: true}))
      }
      return result
    }),
  )
}

const editBPBKS: StreamType = (action$, state$, api) => {
  return action$.pipe(
    filter(isActionOf(actions.editBPBKS.request)),
    switchMap(action => {
      const isTemp = action.payload.data?.tempId
      if (isTemp) {
        return [
          actions.editBPBKSTemp(action.payload.data),
          actions.editBPBKS.success({
            loading: false,
            //@ts-ignore
            data: {data: {status: 'success', code: 200, response: action.payload.data}},
          }),
          actions.clearFormBPBKSStatus(),
        ]
      }
      return from(api.bpbksService.editBPBKS(action.payload.data as IBPBKSFormDataUpdate)).pipe(
        concatMap((data: any) => [
          actions.getBPBKSAll.request({loading: true, data: action.payload.data}),
          actions.editBPBKS.success({loading: false, data}),
          actions.clearFormBPBKSStatus(),
        ]),
        catchError(error => of(actions.editBPBKS.failure({loading: false, error}), actions.clearFormBPBKSStatus())),
      )
    }),
  )
}

const deleteBPBKS: StreamType = (action$, state$, api) => {
  return action$.pipe(
    filter(isActionOf(actions.deleteBPBKS.request)),
    switchMap(action => {
      const isTemp = action.payload.data?.tempId != undefined || Boolean(action.payload.data?.isTemp)
      if (isTemp) {
        return of(
          actions.deleteBPBKSEmployeeTemp(action.payload.data),
          actions.deleteBPBKS.success({loading: false, data: action.payload.data}),
        )
      }
      return from(api.bpbksService.deleteBPBKS(action.payload.data?.id as string)).pipe(
        //@ts-ignore
        // The list screen clears the status after handling it. Clearing here, right after success/failure,
        // gets batched into one render, so the screen never sees the result and does not refresh.
        concatMap(data => {
          // Photos still queued for this TPH would only get a 404 now: drop them with their files.
          const tphId = action.payload.data?.id as string
          const queued = (state$?.value?.bpbks?.photoUploadQueue || []).filter(
            (item: IBPBKSPhotoUpload) => item.bpbksTphId === tphId,
          )
          queued.forEach((item: IBPBKSPhotoUpload) => Object.values(item.photos).forEach(photo => deletePhotoFile(photo)))
          return [
            ...(queued.length > 0 ? [actions.removeBPBKSPhotoUpload({bpbksTphIds: [tphId]})] : []),
            actions.deleteBPBKS.success({loading: false, data: data as any}),
          ]
        }),
        catchError(error => of(actions.deleteBPBKS.failure({loading: false, error}))),
      )
    }),
  )
}

const getBPBKSAll: StreamType = (action$, state$, api) => {
  return action$.pipe(
    filter(isActionOf(actions.getBPBKSAll.request)),
    switchMap(action =>
      from(api.bpbksService.getBPBKSAll(action.payload.data as any)).pipe(
        map(({data}: any) =>
          actions.getBPBKSAll.success({loading: false, data: {...data.response, ...action.payload.data}}),
        ),
        catchError(error => {
          return of(actions.getBPBKSAll.failure({loading: false, error}))
        }),
      ),
    ),
  )
}

const clearBpbksDraft: StreamType = (action$, state$) => {
  return action$.pipe(
    filter(isActionOf(actions.clearBpbksDraft.request)),
    switchMap(() => {
      // Logout: the queued photos are dropped (the user was warned), so remove their files too.
      const queue: IBPBKSPhotoUpload[] = state$?.value?.bpbks?.photoUploadQueue || []
      queue.forEach(item => Object.values(item.photos).forEach(photo => deletePhotoFile(photo)))
      return of(actions.clearBpbksDraft.success({loading: false, data: []}))
    }),
  )
}

export default [
  createBPBKS,
  editBPBKS,
  deleteBPBKS,
  syncBPBKS,
  getBPBKSAll,
  clearBpbksDraft,
  autoSyncOnOnline,
  processPhotoQueue,
  retryPhotoQueue,
]
