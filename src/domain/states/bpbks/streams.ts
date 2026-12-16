import {map, catchError, filter, switchMap, concatMap, finalize} from 'rxjs/operators'
import {from, of, EMPTY} from 'rxjs'
import {isActionOf} from 'typesafe-actions'
import * as actions from '@app/domain/states/bpbks/actions'
import {StreamType} from '@app/domain/states/types'
import {IBPBKSFormDataCreate, IBPBKSFormDataUpdate} from '@app/models/eplant/BPBKS'
import uuid from 'react-native-uuid'
import RNFS from 'react-native-fs'
import {PHOTO_UPLOAD_CONCURRENCY} from '@app/domain/services/eplant/BPBKSService'
import {mapWithConcurrency} from '@app/domain/services/utils/concurrency'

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

          // Upload photos for each TPH after successful create, two TPHs at a time (all at once timed out on
          // weak connections with many TPHs)
          const uploadAll = mapWithConcurrency(tphForms, PHOTO_UPLOAD_CONCURRENCY, async (tph: any, i: number) => {
            const createdTph = api.bpbksService.findCreatedTph(createdTphs, tph.tphId, action.payload.data?.harvesterId, i)
            if (!createdTph?.id) return
            
            const photoFields = ['photoFruitFront', 'photoFruitBack', 'photoFruitSide', 'photoKrani'] as const
            const hasPhoto = photoFields.some(field => tph[field]?.uri)
            if (!hasPhoto) return

            // Validasi dan prepare foto dengan metadata lengkap
            const photos: any = {}
            for (const field of photoFields) {
              const photo = tph[field]
              if (photo?.uri) {
                try {
                  // Normalize URI: hapus prefix file:// agar RNFS.exists bisa baca path
                  const normalizedPath = photo.uri.startsWith('file://')
                    ? photo.uri.slice(7)
                    : photo.uri
                  const exists = await RNFS.exists(normalizedPath)
                  if (exists) {
                    photos[field] = {
                      uri: photo.uri,
                      type: photo.type || 'image/jpeg',
                      fileName: photo.fileName || `${field}_${Date.now()}.jpg`,
                    }
                  } else {
                    console.warn(`Photo ${field} not found: ${photo.uri}`)
                  }
                } catch (e) {
                  console.warn(`Error validating photo ${field}:`, e)
                }
              }
            }

            // Upload jika ada foto yang valid
            if (Object.keys(photos).length > 0) {
              try {
                await api.bpbksService.uploadPhotosWithRetry(createdTph.id, photos)
                console.log(`✅ Photos uploaded for TPH ${createdTph.id}`)
              } catch (e: any) {
                console.error(`❌ Photo upload failed for TPH ${createdTph.id}:`, e?.response?.status, e?.message)
              }
            }
          })

          return from(uploadAll).pipe(
            concatMap(() => {
              const result: any[] = [
                actions.createBPBKS.success({loading: false, data}),
                actions.clearFormBPBKSStatus(),
                actions.getBPBKSAll.request({loading: true, data: action.payload.data}),
                actions.syncBPBKS(),
              ]
              if (syncingTempId) result.unshift(actions.deleteBPBKSTemp(action.payload.data) as any)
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
        concatMap(data => [actions.deleteBPBKS.success({loading: false, data})]),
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
      return of(actions.clearBpbksDraft.success({loading: false, data: []}))
    }),
  )
}

export default [createBPBKS, editBPBKS, deleteBPBKS, syncBPBKS, getBPBKSAll, clearBpbksDraft, autoSyncOnOnline]
