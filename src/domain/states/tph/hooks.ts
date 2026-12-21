import {useSelector} from 'react-redux'
import {RootStateType} from '../store'

export const useTphByBlocksFull = (blockId?: string) => {
  const tphs = useSelector((state: RootStateType) => state.tph?.tphAll?.data || [])
  if (blockId && Array.isArray(tphs)) {
    return tphs.filter(e => e?.block?.id === blockId) || []
  }
  return []
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des']

/** "21 Des 2026, 10.15", or null when the TPH list has never been fetched from the server. */
export const formatTPHSyncedAt = (syncedAt?: number): string | null => {
  if (!syncedAt) return null
  const d = new Date(syncedAt)
  const pad = (n: number) => n.toString().padStart(2, '0')
  return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}, ${pad(d.getHours())}.${pad(d.getMinutes())}`
}

export const useTPHSyncedAt = () => useSelector((state: RootStateType) => state.tph?.tphAllSyncedAt)
