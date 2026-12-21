import {useEffect, useRef} from 'react'
import {AppState} from 'react-native'
import NetInfo, {NetInfoState} from '@react-native-community/netinfo'
import {useDispatch, useStore} from 'react-redux'
import * as tphActions from '@app/domain/states/tph/actions'
import * as blockActions from '@app/domain/states/block/actions'
import {RootStateType} from '@app/domain/states/store'

/** Do not refetch if the TPH list was fetched less than this long ago. */
const MIN_SYNC_INTERVAL_MS = 5 * 60 * 1000

const isOnline = (state: NetInfoState) => !!state.isConnected && state.isInternetReachable !== false

/**
 * Refreshes the offline TPH and block cache used by the QR scanner when the phone comes back online
 * or the app returns to the foreground. Home already refreshes it whenever it is opened.
 */
export const useTPHAutoSync = () => {
  const dispatch = useDispatch()
  const store = useStore<RootStateType>()
  const wasOnline = useRef<boolean | null>(null)

  useEffect(() => {
    const syncIfStale = () => {
      const tph = store.getState().tph
      const syncedAt = tph?.tphAllSyncedAt || 0
      if (tph?.tphAll?.loading || Date.now() - syncedAt < MIN_SYNC_INTERVAL_MS) return
      dispatch(tphActions.getTPHAll.request({loading: false}))
      dispatch(blockActions.getAllBlock.request({loading: false}))
    }

    const unsubscribeNet = NetInfo.addEventListener(state => {
      const online = isOnline(state)
      if (online && wasOnline.current === false) syncIfStale()
      wasOnline.current = online
    })

    const appStateSub = AppState.addEventListener('change', next => {
      if (next !== 'active') return
      NetInfo.fetch().then(state => {
        if (isOnline(state)) syncIfStale()
      })
    })

    return () => {
      unsubscribeNet()
      appStateSub.remove()
    }
  }, [dispatch, store])
}
