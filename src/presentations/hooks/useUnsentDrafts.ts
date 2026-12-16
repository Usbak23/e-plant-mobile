import {useSelector} from 'react-redux'
import {RootStateType} from '@app/domain/states/store'

// Offline drafts that are still only on this phone. Logout (also forced after a password change) clears
// all of them, so screens use this to warn the user before that data is lost.
export const useUnsentDrafts = () => {
  const drafts = useSelector((state: RootStateType) => [
    {label: 'BPBKS', count: state?.bpbks?.bpbksListTemp?.length || 0},
    // Saved BPBKS whose photos are still in the background upload queue.
    {label: 'foto TPH BPBKS', count: state?.bpbks?.photoUploadQueue?.length || 0},
    {label: 'BKM', count: state?.bkm?.bkmListTemp?.length || 0},
    {label: 'BKM Perawatan', count: state?.bkmTakeCare?.bkmTakeCareListTemp?.length || 0},
    {label: 'RKH', count: state?.rkh?.rkhListTemp?.length || 0},
    {label: 'RKH Perawatan', count: state?.rkhTakeCare?.rkhTakeCareListTemp?.length || 0},
    {label: 'Absensi', count: state?.attendanceReducer?.attendanceTemp?.length || 0},
    {label: 'AKP', count: state?.akp?.akpListTemp?.length || 0},
  ], (a, b) => a.every((item, i) => item.count === b[i].count))
  const unsent = drafts.filter(item => item.count > 0)
  const total = unsent.reduce((sum, item) => sum + item.count, 0)
  // e.g. "3 BPBKS, 1 Absensi"
  const summary = unsent.map(item => `${item.count} ${item.label}`).join(', ')
  return {total, summary}
}
