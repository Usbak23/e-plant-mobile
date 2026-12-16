import React, {useCallback, useEffect, useRef, useState} from 'react'
import {ActivityIndicator, Alert, FlatList, RefreshControl, SafeAreaView, TouchableOpacity, View} from 'react-native'
import styles from '@app/presentations/screens/modules/attendance/attendance-list/styles'
import {
  Header,
  ListFilterAlt,
  Loader,
  ModalAsk,
  ModalInfo,
  SortPopup,
  Text,
} from '@app/presentations/_shared-components'
import {useNavigation, useRoute, useIsFocused} from '@react-navigation/native'
import moment from 'moment'
import {sortOptions} from './sort-options'
import {MenuOption, MenuOptions} from 'react-native-popup-menu'
import {theme} from '@app/presentations/utils/styles'
import AntDesign from 'react-native-vector-icons/AntDesign'
import Card from './bpbks-card'
import Routes from '@app/presentations/navigation/Routes'
import {showErrorToast, showSuccessToast} from '@app/presentations/_shared-components/Toast'
import {writeFile} from '@app/presentations/utils/writeFile'
import System from '@app/domain/services/System'
import {useDispatch, useSelector} from 'react-redux'
import {actions, RootStateType} from '@app/domain/states/store'
import {Doc} from '@app/models/eplant/BPBKS'
import {filterData} from '@app/presentations/utils/filterData'
import EmptyList from '@app/presentations/_shared-components/Empty'
import DetailInfo from './bpbks-detail-info'
import {IRSBPBKS} from '@app/domain/states/bpbks/reducer'
import {useBPBKSLists} from '@app/domain/states/bpbks/hooks'
import downloadFile from '@app/presentations/utils/downloadFile'
import {useIsAllowedToOrganizeBPBKS} from '@app/domain/states/user/hooks'
import {deletePhotoFile} from '@app/domain/services/utils/photoFiles'
import * as notifications from '@utils/notifications/eksportNotification'
import * as c from '@utils/notifications/constantsNotificationt'

const BPBKSList = () => {
  const isAllowedToOrganizeBPBKS = useIsAllowedToOrganizeBPBKS()
  const navigation: any = useNavigation()
  const dispatch: any = useDispatch()
  const route: any = useRoute()
  const isFocused = useIsFocused()
  const bpbksData = route.params?.bpbksData
  const divisionName = bpbksData?.division?.name || ''

  const [query, setQuery] = useState({
    sort: '',
    search: '',
  })
  const params = {
    organizationId: bpbksData?.organization?.value,
    divisionId: bpbksData?.division?.id,
    foremanId: bpbksData?.foreman?.id,
    date: bpbksData?.date,
  }

  const [isDownloading, setDownloading] = useState(false)
  const [modalExport, setModalExport] = useState(false)
  const [modalInfo, setModalInfo] = useState<{isOpen: boolean; isDanger: boolean; message: string}>({
    isOpen: false,
    isDanger: false,
    message: '',
  })

  const [selected, setSelected] = useState<Doc>()

  const withSort = (datas: any) => {
    if (!datas || !datas?.length) {
      return []
    }
    if (query.sort === 'name:asc') {
      return datas.sort((a: any, b: any) =>
        a?.harvester?.name.toLowerCase() > b?.harvester?.name.toLowerCase() ? 1 : -1,
      )
    }
    if (query.sort === 'name:desc') {
      return datas.sort((a: any, b: any) =>
        a?.harvester?.name.toLowerCase() < b?.harvester?.name.toLowerCase() ? 1 : -1,
      )
    }
    return datas
  }

  const {deleteBPBKSStatus, formBPBKSStatus, bpbksAll, bpbksListTemp, photoUploadQueue}: IRSBPBKS = useSelector(
    (state: RootStateType) => state?.bpbks || {},
  )
  const isConnected = useSelector((state: RootStateType) => state?.network.isConnected)

  const {docs, hasOffline} = useBPBKSLists(params)

  // Gabungkan data dari server dengan data offline (temp)
  const allDocs = [
    ...(bpbksListTemp || []).map((temp: any) => ({
      ...temp,
      isTemp: true,
      syncStatus: temp.syncStatus || 'pending',
    })),
    ...docs,
  ].filter(item => item && (item.id || item.tempId)) // Filter item yang valid

  const withFilter = (d: any[] = [], option = '', sortBy = '') => {
    const filtered = d.filter(item => {
      const cutNumber = item?.cutNumber != undefined ? item?.cutNumber.toString() : ''
      return (
        cutNumber.includes(option.toLowerCase()) ||
        Object.keys(item).some(
          key =>
            typeof item[key] === 'string' &&
            item[key].toString().toLowerCase().includes(option.toString().toLowerCase()),
        )
      )
    })
    return filtered
  }

  const filteredData = withSort(withFilter(allDocs, query.search))

  const drafts: any[] = bpbksListTemp || []
  const isUploadingDrafts = Boolean(formBPBKSStatus?.loading) && drafts.length > 0
  const failedDrafts = drafts.filter(draft => draft?.syncStatus === 'failed')
  // Draft count when the current upload run started; drafts are removed as they are sent, so this lets the
  // banner show "2 dari 5" instead of only how many are left.
  const [uploadRunTotal, setUploadRunTotal] = useState(0)
  useEffect(() => {
    if (isUploadingDrafts) {
      setUploadRunTotal(total => Math.max(total, drafts.length))
      return
    }
    // The loading flag drops briefly between two drafts; wait before ending the run so the count does not restart.
    const timer = setTimeout(() => setUploadRunTotal(0), 1500)
    return () => clearTimeout(timer)
  }, [isUploadingDrafts, drafts.length])

  // Photos of saved BPBKS still uploading in the background (see processPhotoQueue).
  const photoQueue = photoUploadQueue || []
  const isUploadingPhotos = photoQueue.some(item => item.status === 'uploading')
  const failedPhotos = photoQueue.filter(item => item.status === 'failed')
  const [photoRunTotal, setPhotoRunTotal] = useState(0)
  useEffect(() => {
    if (isUploadingPhotos) {
      setPhotoRunTotal(total => Math.max(total, photoQueue.length))
      return
    }
    // Same as drafts: no TPH is uploading for a moment between two uploads.
    const timer = setTimeout(() => setPhotoRunTotal(0), 1500)
    return () => clearTimeout(timer)
  }, [isUploadingPhotos, photoQueue.length])

  const getData = useCallback(() => {
    // Clear state lama sebelum fetch data baru
    dispatch(actions.clearBPBKSAll())
    dispatch(actions.getBPBKSAll.request({loading: true, data: params}))
  }, [params.organizationId, params.divisionId, params.foremanId, params.date])

  // The list was loaded before the photos arrived: reload once the queue is empty so the cards show them.
  const previousPhotoQueueLength = useRef(photoQueue.length)
  useEffect(() => {
    if (previousPhotoQueueLength.current > 0 && photoQueue.length === 0 && isFocused) {
      getData()
    }
    previousPhotoQueueLength.current = photoQueue.length
  }, [photoQueue.length])

  const handleSearch = (search: string) => {
    setQuery({...query, search})
  }

  const handleDelete = () => {
    dispatch(actions.deleteBPBKS.request({loading: true, data: selected}))
    setSelected(undefined)
  }

  const handleSort = (sort: string) => {
    const newState = {...query, sort}
    setQuery(newState)
  }

  const headerTitle = () => {
    return `BPBKS`
  }

  const contentTitle = () => {
    return `${divisionName}  ${bpbksData?.foreman?.name} - ${bpbksData?.foreman?.nip} - ${bpbksData?.foreman?.typeEmployee?.name}`
  }

  const SortOptions = () => (
    <MenuOptions
      customStyles={{
        optionsContainer: {
          padding: 8,
          borderRadius: 8,
        },
      }}>
      <SortPopup onSelect={handleSort} options={sortOptions} selectedValue={query.sort} />
    </MenuOptions>
  )

  const AltOptions = () => (
    <MenuOptions
      customStyles={{
        optionsContainer: {
          padding: 8,
          borderRadius: 8,
        },
      }}>
      <MenuOption key={0} onSelect={() => setModalExport(true)}>
        <View style={styles.popupLabel}>
          <AntDesign name="download" size={15} color={theme.colors.textThinBlack} />
          <Text style={styles.text} color={theme.colors.textThinBlack} type="semibold">
            Ekspor .xls
          </Text>
        </View>
      </MenuOption>
      {isAllowedToOrganizeBPBKS && (
        <MenuOption
          key={2}
          onSelect={() => {
            navigation.navigate(Routes.BPBKS_FORM, {bpbksData, tphs: docs})
          }}>
          <View style={styles.popupLabel}>
            <AntDesign name="plus" size={15} color={theme.colors.textThinBlack} />
            <Text style={styles.text} color={theme.colors.textThinBlack} type="semibold">
              Tambah BPBKS
            </Text>
          </View>
        </MenuOption>
      )}
    </MenuOptions>
  )

  const handleExport = async () => {
    setModalExport(false)
    setDownloading(true)
    try {
      const fileName = `PMB ${bpbksData?.organization?.label} ${moment(params?.date).format(
        'DD-MM-YYYY',
      )} ${contentTitle()}.xls`
      const res = await downloadFile(System.instance.bpbksService.exportBPBKSURL(params), fileName)
      notifications
        .onDisplayNotificationExportFile(c.NOTIF_TITLE, 'PMB berhasil diekspor', c.EXPORT_NOTIFICATION_ID, {
          path: res,
        })
        .then(res => {})
        .catch(e => {})
      showSuccessToast('Success exported at ' + res)
    } catch (error: any) {
      showErrorToast(error?.message || 'Gagal saat mengekspor csv')
    } finally {
      setDownloading(false)
    }
  }

  useEffect(() => {
    const error = deleteBPBKSStatus?.error
    setSelected(undefined)
    if (!error) return
    setModalInfo({
      ...modalInfo,
      isDanger: true,
      isOpen: true,
      message: error.message,
    })
    dispatch(actions.clearDeleteBPBKSStatus())
  }, [deleteBPBKSStatus?.error])

  useEffect(() => {
    setSelected(undefined)
    if (!deleteBPBKSStatus?.data) return
    if (deleteBPBKSStatus.data?.data?.code == 200) {
      getData()
      setModalInfo({
        ...modalInfo,
        isDanger: false,
        isOpen: true,
        message: '',
      })
    }
    dispatch(actions.clearDeleteBPBKSStatus())
  }, [deleteBPBKSStatus?.data])

  useEffect(() => {
    const error = formBPBKSStatus?.error
    if (error) {
      showErrorToast(error.message)
    }
  }, [formBPBKSStatus?.error])

  useEffect(() => {
    if (isFocused) {
      getData()
    }
  }, [isFocused])

  useEffect(() => {
    // Clear first: clearing after syncBPBKS reset the in-flight loading flag and let another trigger
    // send the same offline BPBKS again.
    dispatch(actions.clearFormBPBKSStatus())
    if (isConnected && hasOffline) {
      dispatch(actions.syncBPBKS())
    }
    if (isConnected && photoQueue.length > 0) {
      dispatch(actions.processBPBKSPhotoQueue({retryFailed: true}))
    }
  }, [])

  useEffect(() => {
    const data = formBPBKSStatus?.data?.data
    if (data?.code == 200) {
      getData()
    }
  }, [formBPBKSStatus?.data])

  const ModalDelete = () => (
    <ModalAsk
      onPositiveButtonTap={handleDelete}
      isDanger
      isOpen={selected != undefined}
      onTouchOutside={() => setSelected(undefined)}
      title={'Anda yakin ingin menghapus Pemanen di PMB ini?'}
      description={'Menghapus Pemanen di PMB ini akan menghapus data di dalamnya dan tidak dapat dikembalikan'}
      positiveButtonText={'Hapus'}
    />
  )

  const ModalExport = () => (
    <ModalAsk
      onPositiveButtonTap={() => handleExport()}
      isOpen={modalExport}
      onTouchOutside={() => setModalExport(false)}
      title={'Anda yakin ingin mengekspor BPBKS?'}
      description={'Data BPBKS akan diekspor dalam format excel'}
      positiveButtonText={'Ekspor'}
    />
  )

  const totalDeliveryLength =
    bpbksAll?.data?.bpbks?.totalReadyToSend ??
    (allDocs || []).reduce((acc: number, item: Doc) => {
      const numLength = Number(item?.numberOfLength) || 0
      const rawFruit = Number(item?.rawFruitChecked) || 0
      const rottenFruit = Number(item?.rottenFruitChecked) || 0
      const lateRipe = Number(item?.lateRipeChecked) || 0
      const abnormalFruit = Number(item?.abnormalFruitChecked) || 0
      const readyToSend = Math.max(0, numLength - rawFruit - rottenFruit - lateRipe - abnormalFruit)
      return acc + readyToSend
    }, 0)

  const ListHeaderComponent = () => (
    <View style={{marginHorizontal: 18, marginTop: 16, marginBottom: 6}}>
      <DetailInfo 
        bpbksData={{
          ...bpbksData, 
          totalLength: bpbksAll?.data?.bpbks?.totalLength,
          totalDeliveryLength,
          gardenTonnage: bpbksAll?.data?.bpbks?.gardenTonnage
        }} 
      />
      {hasOffline ? <OfflineView /> : null}
      {photoQueue.length > 0 ? <PhotoUploadView /> : null}
    </View>
  )

  const OfflineView = () => {
    const total = Math.max(uploadRunTotal, drafts.length)
    const done = total - drafts.length
    const hasFailed = !isUploadingDrafts && failedDrafts.length > 0
    const color = hasFailed ? theme.colors.redDark : theme.colors.tealDark

    let title = `${drafts.length} draft belum diunggah`
    let subtitle = 'Ketuk Unggah untuk mengirim ke server'
    let actionLabel = 'Unggah'
    if (isUploadingDrafts) {
      title = `Mengunggah draft ${Math.min(done + 1, total)} dari ${total}...`
      subtitle = 'Termasuk foto TPH. Jangan tutup aplikasi sampai selesai'
    } else if (!isConnected) {
      title = `${drafts.length} draft menunggu koneksi`
      subtitle = 'Akan diunggah otomatis saat kembali online'
    } else if (hasFailed) {
      const rejected = failedDrafts.find(draft => draft?.syncRejected)
      title = `${failedDrafts.length} dari ${drafts.length} draft gagal diunggah`
      subtitle = rejected
        ? `Ditolak server: ${rejected.syncError || 'data tidak valid'}. Hapus draft jika datanya sudah ada`
        : failedDrafts[0]?.syncError || 'Periksa koneksi lalu coba lagi'
      actionLabel = 'Coba lagi'
    }

    return (
      <TouchableOpacity
        disabled={isUploadingDrafts}
        onPress={() => {
          if (!isConnected) {
            return showErrorToast('Anda dalam mode offline')
          }
          // Pressed by the user, so drafts the server rejected are sent again too.
          dispatch(actions.syncBPBKS({retryRejected: true}))
        }}
        style={[
          styles.syncView,
          {flexDirection: 'column'},
          hasFailed && {backgroundColor: theme.colors.redSemiTransparent},
        ]}>
        <View style={{flexDirection: 'row', alignItems: 'center'}}>
          {isUploadingDrafts ? (
            <ActivityIndicator size="small" color={color} style={{marginRight: 8}} />
          ) : (
            <AntDesign
              name={hasFailed ? 'exclamationcircleo' : isConnected ? 'cloudupload' : 'disconnect'}
              size={16}
              color={color}
              style={{marginRight: 8}}
            />
          )}
          <View style={{flex: 1}}>
            <Text type="semibold" size={12} color={color}>
              {title}
            </Text>
            <Text size={11} color={color} maxLines={2}>
              {subtitle}
            </Text>
          </View>
          {!isUploadingDrafts && isConnected && (
            <Text color={color} type="semibold" size={12} style={{marginLeft: 8}}>
              {actionLabel}
            </Text>
          )}
        </View>
        {isUploadingDrafts && total > 0 && (
          <View style={{height: 4, borderRadius: 2, marginTop: 8, backgroundColor: theme.colors.white, overflow: 'hidden'}}>
            <View style={{height: 4, width: `${(done / total) * 100}%`, backgroundColor: color}} />
          </View>
        )}
      </TouchableOpacity>
    )
  }

  const PhotoUploadView = () => {
    const total = Math.max(photoRunTotal, photoQueue.length)
    const done = total - photoQueue.length
    const hasFailed = !isUploadingPhotos && failedPhotos.length > 0
    const color = hasFailed ? theme.colors.redDark : theme.colors.tealDark

    let title = `Foto ${photoQueue.length} TPH belum terkirim`
    let subtitle = 'Data BPBKS sudah tersimpan. Ketuk Kirim untuk mengirim fotonya'
    let actionLabel = 'Kirim'
    if (isUploadingPhotos) {
      title = `Mengirim foto TPH ${Math.min(done + 1, total)} dari ${total}...`
      subtitle = 'Data BPBKS sudah tersimpan. Foto dikirim di latar belakang'
    } else if (!isConnected) {
      title = `Foto ${photoQueue.length} TPH menunggu koneksi`
      subtitle = 'Akan dikirim otomatis saat kembali online'
    } else if (hasFailed) {
      const rejected = failedPhotos.find(item => item.rejected)
      title = `Foto ${failedPhotos.length} TPH gagal terkirim`
      subtitle = rejected
        ? `Ditolak server: ${rejected.error || 'foto tidak valid'}`
        : failedPhotos[0]?.error || 'Periksa koneksi lalu coba lagi'
      actionLabel = 'Coba lagi'
    }

    const retry = () => dispatch(actions.processBPBKSPhotoQueue({retryFailed: true, retryRejected: true}))
    const onPress = () => {
      if (!isConnected) {
        return showErrorToast('Anda dalam mode offline')
      }
      const rejected = photoQueue.filter(item => item.rejected)
      // Resending what the server refused rarely helps, so also offer to drop those photos (the BPBKS stays).
      if (rejected.length > 0 && rejected.length === photoQueue.length) {
        return Alert.alert(
          'Foto ditolak server',
          `Foto ${rejected.length} TPH ditolak server${rejected[0].error ? `: ${rejected[0].error}` : ''}. Data BPBKS tetap tersimpan.`,
          [
            {text: 'Batal', style: 'cancel'},
            {
              text: 'Buang foto',
              style: 'destructive',
              onPress: () => {
                rejected.forEach(item => Object.values(item.photos).forEach(photo => deletePhotoFile(photo)))
                dispatch(actions.removeBPBKSPhotoUpload({bpbksTphIds: rejected.map(item => item.bpbksTphId)}))
              },
            },
            {text: 'Kirim ulang', onPress: retry},
          ],
        )
      }
      retry()
    }

    return (
      <TouchableOpacity
        disabled={isUploadingPhotos}
        onPress={onPress}
        style={[
          styles.syncView,
          {flexDirection: 'column'},
          hasFailed && {backgroundColor: theme.colors.redSemiTransparent},
        ]}>
        <View style={{flexDirection: 'row', alignItems: 'center'}}>
          {isUploadingPhotos ? (
            <ActivityIndicator size="small" color={color} style={{marginRight: 8}} />
          ) : (
            <AntDesign
              name={hasFailed ? 'exclamationcircleo' : isConnected ? 'picture' : 'disconnect'}
              size={16}
              color={color}
              style={{marginRight: 8}}
            />
          )}
          <View style={{flex: 1}}>
            <Text type="semibold" size={12} color={color}>
              {title}
            </Text>
            <Text size={11} color={color} maxLines={2}>
              {subtitle}
            </Text>
          </View>
          {!isUploadingPhotos && isConnected && (
            <Text color={color} type="semibold" size={12} style={{marginLeft: 8}}>
              {actionLabel}
            </Text>
          )}
        </View>
        {isUploadingPhotos && total > 0 && (
          <View style={{height: 4, borderRadius: 2, marginTop: 8, backgroundColor: theme.colors.white, overflow: 'hidden'}}>
            <View style={{height: 4, width: `${(done / total) * 100}%`, backgroundColor: color}} />
          </View>
        )}
      </TouchableOpacity>
    )
  }

  const renderItem = ({item}: any) => {
    return (
      <Card
        isAllowedToOrganizeBPBKS={isAllowedToOrganizeBPBKS}
        key={item.id}
        item={item}
        bpbksData={bpbksData}
        onPopupEdit={() => navigation.navigate(Routes.BPBKS_FORM, {bpbksData, item})}
        onPopupDelete={() => setSelected(item)}
        onTap={() => navigation.navigate(Routes.BPBKS_EMPLOYEE_DETAIL, {bpbksData, item, tphs: docs})}
      />
    )
  }
  return (
    <SafeAreaView style={styles.root}>
      <Header title={headerTitle()} />
      <ListFilterAlt
        style={styles.filter}
        searchValue={query.search}
        onChangeSearch={handleSearch}
        sortOptions={SortOptions}
        alts={AltOptions}
      />
      <FlatList
        ListHeaderComponent={ListHeaderComponent}
        data={filteredData}
        renderItem={renderItem}
        refreshControl={
          <RefreshControl colors={[theme.colors.primary]} refreshing={false} onRefresh={() => getData()} />
        }
        ListEmptyComponent={EmptyList}
      />
      <ModalDelete />
      <ModalExport />
      <ModalInfo
        title={modalInfo.isDanger ? 'Anda tidak dapat menghapus Pemanen ini' : 'Pemanen berhasil dihapus'}
        description={modalInfo.isDanger ? modalInfo.message : undefined}
        isDanger={modalInfo.isDanger}
        isOpen={modalInfo.isOpen}
        onTouchOutside={() => setModalInfo({...modalInfo, isOpen: false})}
        onPositiveButtonTap={() => setModalInfo({...modalInfo, isOpen: false})}
      />

      <Loader loading={isDownloading} />
    </SafeAreaView>
  )
}

export default BPBKSList
