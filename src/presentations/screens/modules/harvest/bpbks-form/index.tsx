import { theme } from '@app/presentations/utils/styles'
import { Button, Header, SelectInput, Text, TextInput } from '@app/presentations/_shared-components'
import SyncIndicatorBadge from '@app/presentations/_shared-components/SyncIndicatorBadge'
import SyncStatusModal from '@app/presentations/_shared-components/SyncStatusModal'
import React, { useEffect, useState, useRef } from 'react'
import { Alert, Image, SafeAreaView, ScrollView, TouchableOpacity, View } from 'react-native'
import AntDesign from 'react-native-vector-icons/AntDesign'
import Icon from 'react-native-vector-icons/MaterialIcons'
import { KeyboardAwareScrollView } from 'react-native-keyboard-aware-scroll-view'
import { useForm } from 'react-hook-form'
import useYupValidationResolver from '@app/presentations/hooks/useYupValidationResolver'
import { useNavigation } from '@react-navigation/core'
import { useDispatch, useSelector } from 'react-redux'
import { useUsersByDivision } from '@app/domain/states/user/hooks'
import flux, { actions, RootStateType } from '@domain/states/store'
import { showErrorToast, showInfoToast, showSuccessToast } from '@app/presentations/_shared-components/Toast'
import { useRoute } from '@react-navigation/native'
import * as schema from '@utils/validation/bpbks-form-validation'
import { styles } from './style'
import { IBPBKSFormDataCreate, IBPBKSFormDataUpdate } from '@app/models/eplant/BPBKS'
import { useBlockOptions, useBlocksWithPlantingYearByDivisionStd } from '@app/domain/states/block/hooks'
import moment from 'moment'
import { checkIfDuplicateExists } from '@app/presentations/utils/check'
import IOption from '@app/models/commons/IOption'
import { useBPBKSLists } from '@app/domain/states/bpbks/hooks'
import System from '@app/domain/services/System'
import {PHOTO_UPLOAD_CONCURRENCY} from '@app/domain/services/eplant/BPBKSService'
import {mapWithConcurrency} from '@app/domain/services/utils/concurrency'
import Routes from '@app/presentations/navigation/Routes'
import NetInfo from '@react-native-community/netinfo'
import RNFS from 'react-native-fs'

const BPBKSForm = () => {
  const route: any = useRoute()
  const scrollViewRef: any = useRef()

  const item = route.params?.item
  let bpbksData = route.params?.bpbksData
  const params = {
    organizationId: bpbksData?.organization?.value,
    divisionId: bpbksData?.division?.id,
    foremanId: bpbksData?.foreman?.id,
    date: bpbksData?.date,
  }

  const { docs, hasOffline } = useBPBKSLists(params)
  const tphs = route.params?.tphs
  const isEdit = Boolean(item?.id || item?.tempId)

  const navigation = useNavigation()
  const dispatch = useDispatch()
  const resolver = useYupValidationResolver(schema.bpbksValidationSchema)

  const {
    handleSubmit,
    control,
    setValue,
    formState: { errors, isValid, isDirty },
  } = useForm({
    resolver,
    mode: 'onChange',
    defaultValues: {
      ...item,
      id: item?.id,
      date: bpbksData?.date,
      harvesterId: item?.harvester?.id || item?.harvesterId,
      cutNumber: item?.cutNumber?.toString(),
      organizationId: bpbksData?.organization?.value,
      divisionId: bpbksData?.division?.id,
      foremanId: bpbksData?.foreman?.id,
      numberOfLength: item?.tph[0]?.numberOfLength != null ? String(Number(item.tph[0].numberOfLength)) : '',
      loose: item?.tph[0]?.loose != null ? String(Number(item.tph[0].loose)) : '',
      ripeFruitChecked: item?.tph[0]?.ripeFruitChecked != null ? String(Number(item.tph[0].ripeFruitChecked)) : '',
      rawFruitChecked: item?.tph[0]?.rawFruitChecked != null ? String(Number(item.tph[0].rawFruitChecked)) : '',
      lateRipeChecked: item?.tph[0]?.lateRipeChecked != null ? String(Number(item.tph[0].lateRipeChecked)) : '',
      rottenFruitChecked: item?.tph[0]?.rottenFruitChecked != null ? String(Number(item.tph[0].rottenFruitChecked)) : '',
      longHandleChecked: item?.tph[0]?.longHandleChecked != null ? String(Number(item.tph[0].longHandleChecked)) : '',
      looseChecked: item?.tph[0]?.looseChecked != null ? String(Number(item.tph[0].looseChecked)) : '',
      plantingYear: item?.tph[0]?.plantingYear != undefined ? item.tph[0].plantingYear.toString() : '2012'
    },
  })

  const [selectedUser, setSelectedUser] = useState(item?.harvester?.id || item?.harvesterId || '')
  const [defaultTph, setDefaultTph] = useState([])
  const [syncModalVisible, setSyncModalVisible] = useState(false)
  const [tphForm, setTphForm] = useState(isEdit ? [
    {
      blockId: item?.tph?.block?.id || item?.blockId,
      plantingYear: item?.plantingYear,
      tphId: item?.tph?.id || item?.tphId,
      numberOfLength: item?.numberOfLength != null ? String(Number(item.numberOfLength)) : '',
      ripeFruitChecked: item?.ripeFruitChecked != null ? String(Number(item.ripeFruitChecked)) : '',
      rawFruitChecked: item?.rawFruitChecked != null ? String(Number(item.rawFruitChecked)) : '',
      lateRipeChecked: item?.lateRipeChecked != null ? String(Number(item.lateRipeChecked)) : '',
      rottenFruitChecked: item?.rottenFruitChecked != null ? String(Number(item.rottenFruitChecked)) : '',
      longHandleChecked: item?.longHandleChecked != null ? String(Number(item.longHandleChecked)) : '',
      looseChecked: item?.looseChecked != null ? String(Number(item.looseChecked)) : '',
      abnormalFruitChecked: item?.abnormalFruitChecked != null ? String(Number(item.abnormalFruitChecked)) : '',
      sunburnFruitChecked: item?.sunburnFruitChecked != null ? String(Number(item.sunburnFruitChecked)) : '',
    },
  ] : [])

  const formBPBKSStatus = useSelector((state: RootStateType) => state.bpbks.formBPBKSStatus)
  const userAll = useSelector((state: RootStateType) => state.user?.userAll?.data || [])
  const tphAll = useSelector((state: RootStateType) => {
    return state.tph?.tphAll?.data || []
  })
  const user = userAll.find(e => e.id === selectedUser)
  const blockAll = useSelector((state: RootStateType) => state.block?.blockAll?.data || [])
  const users = useUsersByDivision(bpbksData?.division?.id)
  const blocks = useBlocksWithPlantingYearByDivisionStd(bpbksData?.division?.id)

  const isConnected = useSelector((state: RootStateType) => state.network.isConnected)

  // DEBUG: Log untuk cek data
  useEffect(() => {
    if (!isEdit && bpbksData?.organization?.value && bpbksData?.date) {
      if (!isConnected) {
        console.log('⚠️ Offline: Will use cached draft options')
        console.log('⚠️ WARNING: Data mungkin tidak up-to-date!')
      } else {
        console.log('🌐 Online: Fetching fresh draft options from server')
      }
    }
  }, [bpbksData?.organization?.value, bpbksData?.date, isConnected])

  useEffect(() => {
    if (!isEdit && selectedUser) {
      const data = tphs
        ?.filter((e: any) => e?.harvester?.id === selectedUser)
        .map((e: any) => {
          return {
            blockId: e?.tph?.block?.id || e?.blockId,
            plantingYear: e?.plantingYear?.toString(),
            tphId: e?.tph?.id || e?.tphId,
            numberOfLength: e?.numberOfLength?.toString(),
            ripeFruitChecked: e?.ripeFruitChecked?.toString(),
            rawFruitChecked: e?.rawFruitChecked?.toString(),
            lateRipeChecked: e?.lateRipeChecked?.toString(),
            rottenFruitChecked: e?.rottenFruitChecked?.toString(),
            longHandleChecked: e?.longHandleChecked?.toString(),
            looseChecked: e?.looseChecked?.toString(),
            abnormalFruitChecked: e?.abnormalFruitChecked != null ? String(Number(e.abnormalFruitChecked)) : '',
            sunburnFruitChecked: e?.sunburnFruitChecked != null ? String(Number(e.sunburnFruitChecked)) : '',
            viewOnly: true,
          }
        })


      setDefaultTph(data)
    }
  }, [selectedUser])

  const checkIsBlockAndPlantingYearIsSame = (arr: any[]) => {
    for (let i = 0; i < arr.length; i++) {
      const isFound = arr.find((a, j) => {
        return a.tphId == arr[i].tphId && j != i
      })
      if (isFound) {
        return true
      }
    }
    return false
  }

  const checkIsAlreadyUsedByOtherData = () => {

  }

  const validateTPH = () => {
    if (tphForm.length === 0) {
      showErrorToast('Harap tambah TPH terlebih dahulu!')
      return false
    }

    const all = [...tphForm, ...defaultTph]

    if (checkIsBlockAndPlantingYearIsSame(all)) {
      showErrorToast('Tidak boleh ada TPH yang sama!')
      return false
    }

    // if (checkIsBlockAndPlantingYearAndTPHIsSame()) {
    //   return
    // }
    const fieldTph = [
      'tphId',
      'blockId',
      'plantingYear',
      'numberOfLength',
      'rawFruitChecked',
      'lateRipeChecked',
      'rottenFruitChecked',
      'longHandleChecked',
      'looseChecked',
      'abnormalFruitChecked',
      'sunburnFruitChecked',
    ]
    if (tphForm.some((e: any) => !fieldTph.every((f: string) => e[f] !== undefined && e[f] !== null && String(e[f]).trim() !== ''))) {
      showErrorToast('Harap lengkapi semua data TPH!')
      return false
    }

    if (isEdit) {
      for (let i = 0; i < docs?.length; i++) {
        //@ts-ignore
        if (docs[i].block?.id == tphForm[0].blockId && docs[i]?.plantingYear == tphForm[0]?.plantingYear) {
          if (item?.employeeTempId) {
            //@ts-ignore
            if (item?.employeeTempId != docs[i]?.employeeTempId) {
              showErrorToast('Data Blok dan Tahun Tanam sudah dipakai.')
              return
            }
          }
        }
      }
    }
    if (!isEdit && tphForm.some((e: any) => !e.photoFruitFront || !e.photoFruitBack || !e.photoFruitSide || !e.photoKrani)) {
      showErrorToast('Foto Buah (depan, belakang, samping) dan Foto Krani wajib diisi!')
      return false
    }

    const isRipeFruiteLessThanZero = tphForm.some((e: any) => {
      const ripeFruitChecked = calculateRipeFruit(e)
      if (ripeFruitChecked < 0) {
        return true
      }
      return false
    })
    if (isRipeFruiteLessThanZero) {
      showErrorToast('Buah Matang tidak boleh kurang dari 0!')
      return false
    }
    return true
  }
  const constructToFormDataCreate = (value: any) => {
    const data: IBPBKSFormDataCreate = {
      // ...value,
      harvesterId: selectedUser,
      divisionId: value.divisionId,
      cutNumber: value.cutNumber,
      foremanId: value.foremanId,
      date: moment(value.date).format('YYYY-MM-DD'),
      tphs: tphForm.map((e: any, index: number) => {
        const tph = tphAll.find(w => w.id === e.tphId)
        const block = blockAll.find(b => b.id === e.blockId)
        return {
          ...e,
          ripeFruitChecked: calculateRipeFruit(e),
          tph: tph,
          block: block,
          harvester: user,
          harvesterId: selectedUser,
        }
      }),
    }
    return data
  }
  const constructToFormDataUpdate = (value: any) => {
    const [tph] = tphForm
    const ripeFruitChecked = calculateRipeFruit(tph)
    const data: IBPBKSFormDataUpdate = {
      ...value,
      foremanId: value.foremanId,
      harvesterId: selectedUser,
      cutNumber: value.cutNumber,
      harvester: user,
      ...tph,
      ripeFruitChecked,
      abnormalFruitChecked: parseInt(tph?.abnormalFruitChecked || '0') || 0,
      sunburnFruitChecked: parseInt(tph?.sunburnFruitChecked || '0') || 0,
    }
    return data
  }

  // Online create calls the API directly (not through redux), so formBPBKSStatus.loading never turns on.
  // Without this guard a second tap while the request is in flight sends the same BPBKS twice, and both
  // requests pass the server's duplicate check because neither has been saved yet.
  const submittingRef = useRef(false)
  const [submitting, setSubmitting] = useState(false)
  // One tempId per submission. Kept when a save fails without a server answer (timeout / network), so the
  // retry is recognised by the server if the first attempt did reach it; renewed after a server answer.
  const tempIdRef = useRef(`BPBKS_${Date.now()}`)

  const onSubmit = async (value: any) => {
    if (submittingRef.current) return
    submittingRef.current = true
    setSubmitting(true)
    let saved = false
    try {
      saved = await submitBPBKS(value)
    } finally {
      // Stay locked once saved: the screen is closing and another tap must not save again.
      if (!saved) {
        submittingRef.current = false
        setSubmitting(false)
      }
    }
  }

  /** Returns true when the BPBKS was saved (online or offline) and the screen is closing. */
  const submitBPBKS = async (value: any): Promise<boolean> => {
    // Double-check koneksi langsung dari device
    const netInfoState = await NetInfo.fetch()
    const isActuallyConnected = netInfoState.isConnected && netInfoState.isInternetReachable !== false
    
    console.log('🔍 Network Debug:')
    console.log('  - isConnected from Redux:', isConnected)
    console.log('  - isConnected from NetInfo:', netInfoState.isConnected)
    console.log('  - isInternetReachable:', netInfoState.isInternetReachable)
    console.log('  - Connection type:', netInfoState.type)
    console.log('  - Actually connected:', isActuallyConnected)
    
    
    // Validasi TPH
    if (!validateTPH()) {
      return false
    }
    
    // Mode Edit
    if (isEdit) {
      const requestBody = constructToFormDataUpdate(value)
      dispatch(actions.editBPBKS.request({ loading: true, data: requestBody }))
      return false
    }

    // Mode Create
    const requestBodyCreate = { ...constructToFormDataCreate(value), tempId: tempIdRef.current }
    
    // GUNAKAN NetInfo langsung untuk deteksi koneksi yang lebih akurat
    if (!isActuallyConnected) {
      const tempId = tempIdRef.current
      
      // Persist foto ke DocumentDirectory agar URI tetap valid setelah restart
      const persistedTphs = await Promise.all(
        requestBodyCreate.tphs.map(async (tph: any, index: number) => {
          const photoFields = ['photoFruitFront', 'photoFruitBack', 'photoFruitSide', 'photoKrani'] as const
          const persisted: any = { ...tph }
          for (const field of photoFields) {
            const photo = tph[field]
            if (photo?.uri) {
              try {
                const timestamp = Date.now()
                const fileName = `bpbks_${tempId}_tph${index}_${field}_${timestamp}.jpg`
                const destPath = `${RNFS.DocumentDirectoryPath}/${fileName}`
                const normalizedSrc = photo.uri.startsWith('file://')
                  ? photo.uri.slice(7)
                  : photo.uri
                await RNFS.copyFile(normalizedSrc, destPath)
                
                // Simpan metadata lengkap agar bisa di-upload saat sync
                persisted[field] = {
                  uri: `file://${destPath}`,
                  type: photo.type || 'image/jpeg',
                  fileName: fileName,
                }
              } catch (error) {
                console.error(`Failed to persist photo ${field}:`, error)
                // Jika gagal copy, tetap pakai URI asli dengan metadata
                persisted[field] = {
                  uri: photo.uri,
                  type: photo.type || 'image/jpeg',
                  fileName: photo.fileName || `${field}.jpg`,
                }
              }
            }
          }
          return persisted
        })
      )

      // Simpan ke local state (bpbksListTemp) agar muncul di list
      const firstTph = persistedTphs?.[0]
      dispatch(actions.addBPBKSTemp({
        ...requestBodyCreate,
        tphs: persistedTphs,
        tempId: tempId,
        syncStatus: 'pending',
        tph: firstTph?.tph ? { ...firstTph.tph, block: firstTph.block } : null,
        plantingYear: firstTph?.plantingYear,
        harvester: user,
        cutNumber: requestBodyCreate.cutNumber,
        bpbks: {},
      }))

      // Tambahkan ke syncQueue agar SyncStatusModal menampilkan status (jika ada)
      if (actions.syncQueue?.addToSyncQueue) {
        dispatch(actions.syncQueue.addToSyncQueue({
          id: tempId,
          type: 'BPBKS',
          data: { ...requestBodyCreate, tphs: persistedTphs, tempId },
          timestamp: Date.now(),
          status: 'pending',
        }))
      }
      
      showSuccessToast(`✅ Data BPBKS ${user?.name || ''} berhasil disimpan (offline). Akan tersinkronisasi saat online.`)
      
      // Delay navigation agar toast muncul
      setTimeout(() => {
        navigation.goBack()
      }, 100)
      return true
    }

    // ONLINE MODE: Direct API call
    try {
      console.log('🌐 ONLINE: Submitting BPBKS to server')
      const res: any = await System.instance.bpbksService.createBPBKS(requestBodyCreate)
      const createdTphs = res?.data?.response?.tphs || []
      
      // Upload photos untuk setiap TPH, two TPHs at a time
      let failedPhotoUploads = 0
      let lastPhotoError = ''
      await mapWithConcurrency(tphForm as any[], PHOTO_UPLOAD_CONCURRENCY, async (tph: any, i: number) => {
        const createdTph = System.instance.bpbksService.findCreatedTph(createdTphs, tph.tphId, selectedUser, i)
        if (createdTph?.id && (tph.photoFruitFront || tph.photoFruitBack || tph.photoFruitSide || tph.photoKrani)) {
          try {
            await System.instance.bpbksService.uploadPhotosWithRetry(createdTph.id, {
              photoFruitFront: tph.photoFruitFront,
              photoFruitBack: tph.photoFruitBack,
              photoFruitSide: tph.photoFruitSide,
              photoKrani: tph.photoKrani,
            })
          } catch (photoError: any) {
            failedPhotoUploads++
            lastPhotoError = photoError?.message || ''
            console.error('Failed to upload photo:', photoError?.response?.status, photoError?.message)
          }
        }
      })
      
      // Refresh list BPBKS setelah create berhasil
      dispatch(actions.getBPBKSAll.request({
        loading: false,
        data: {
          organizationId: params.organizationId,
          divisionId: params.divisionId,
          foremanId: params.foremanId,
          date: params.date,
        },
      }))
      
      showSuccessToast('✅ Berhasil disimpan')
      if (failedPhotoUploads > 0) {
        Alert.alert(
          'Foto belum terupload',
          `BPBKS tersimpan, tapi foto untuk ${failedPhotoUploads} TPH gagal diupload. Periksa koneksi internet dan laporkan ke admin bila berulang.${lastPhotoError ? `\n\nDetail: ${lastPhotoError}` : ''}`,
        )
      }
      navigation.goBack()
      return true
    } catch (e: any) {
      console.error('❌ Failed to submit BPBKS:', e)
      // The server answered (e.g. 409): this attempt was not saved, so the next one is a new submission.
      if (e?.response) tempIdRef.current = `BPBKS_${Date.now()}`
      showErrorToast(e?.message || 'Gagal menyimpan')
      return false
    }
  }

  const setFieldTphForm = (index: number, field: any, value: any) => {
    const newTphForm = tphForm.map((e, i) => (i === index ? { ...e, [field]: value } : e))
    setTphForm(newTphForm)
  }

  // Sync tphForm state to react-hook-form so SelectInput (controlled) shows correct values
  useEffect(() => {
    tphForm.forEach((tph: any, index: number) => {
      setValue(`[${index}]blockId`, tph.blockId)
      setValue(`[${index}]plantingYear`, tph.plantingYear?.toString())
      setValue(`[${index}]tphId`, tph.tphId)
    })
  }, [tphForm])

  useEffect(() => {
    console.log('🚀 Initializing BPBKS Form - Fetching master data...')
    dispatch(actions.clearFormBPBKSStatus())
    
    // Force refresh master data setiap kali form dibuka
    dispatch(actions.getOrganizationAll.request({ loading: true }))
    dispatch(actions.getAllDivision.request({ loading: true }))
    dispatch(actions.getAllUser.request({ loading: true }))
    dispatch(actions.getTPHAll.request({ loading: true }))
    dispatch(actions.getAllBlock.request({ loading: true }))
    
    // Pre-fetch draft options jika ada organization dan date
    console.log('✅ Master data fetch dispatched')
  }, [])

  useEffect(() => {
    const error = formBPBKSStatus?.error
    if (error) {
      showErrorToast(error.message)
    }
  }, [formBPBKSStatus?.error])

  useEffect(() => {
    const data = formBPBKSStatus?.data?.data
    if (data?.code == 200) {
      showSuccessToast(`${isEdit ? 'Berhasil diperbarui' : 'Berhasil disimpan'}`)
      navigation.goBack()
    }
  }, [formBPBKSStatus?.data])

  const isFormValid = React.useMemo(() => {
    // 1. Validasi header utama (React Hook Form + pemanen terpilih)
    if (!isValid || !selectedUser) {
      return false
    }

    // 2. Minimal 1 TPH
    if (!tphForm || tphForm.length === 0) {
      return false
    }

    // 3. Cek TPH duplikat
    const all = [...tphForm, ...defaultTph]
    if (checkIsBlockAndPlantingYearIsSame(all)) {
      return false
    }

    // 4. Periksa setiap item TPH
    const mandatoryFields = [
      'tphId',
      'blockId',
      'plantingYear',
      'numberOfLength',
      'rawFruitChecked',
      'lateRipeChecked',
      'rottenFruitChecked',
      'longHandleChecked',
      'looseChecked',
      'abnormalFruitChecked',
      'sunburnFruitChecked',
    ]

    for (const tph of tphForm) {
      const isComplete = mandatoryFields.every((f: string) => {
        const val = (tph as any)?.[f]
        return val !== undefined && val !== null && String(val).trim() !== ''
      })
      if (!isComplete) {
        return false
      }

      const ripeFruit = calculateRipeFruit(tph)
      if (ripeFruit < 0) {
        return false
      }

      if (!isEdit) {
        const itemTph = tph as any
        if (!itemTph.photoFruitFront || !itemTph.photoFruitBack || !itemTph.photoFruitSide || !itemTph.photoKrani) {
          return false
        }
      }
    }

    return true
  }, [isValid, selectedUser, tphForm, defaultTph, isEdit])

  const HeaderView = () => (
    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 12 }}>
      <Header title={isEdit ? 'Ubah BPBKS' : 'Tambah BPBKS'} />
      <TouchableOpacity onPress={() => setSyncModalVisible(true)}>
        <SyncIndicatorBadge size="small" showLabel={false} />
      </TouchableOpacity>
    </View>
  )

  return (
    <SafeAreaView style={styles.root}>
      <HeaderView />
      <SyncStatusModal visible={syncModalVisible} onClose={() => setSyncModalVisible(false)} />
      <ScrollView
        style={styles.container}
        ref={scrollViewRef}
        contentContainerStyle={styles.scrollView}
        showsVerticalScrollIndicator={false}>
        <Row>
          <TextInput
            label="Tanggal"
            control={control}
            name="date"
            disabled
            disabledText={moment(bpbksData?.date).format('D MMMM YYYY')}
            value={bpbksData?.date}
            isRequired
          />
          <TextInput
            label="Organisasi"
            control={control}
            name="organizationId"
            disabledText={bpbksData?.organization?.label || '-'}
            value={bpbksData?.organization?.value}
            disabled
            isRequired
          />
        </Row>
        <Row>
          <TextInput
            label="Divisi"
            control={control}
            name="divisionId"
            disabledText={bpbksData?.division?.name}
            value={bpbksData?.division?.id}
            disabled
            isRequired
          />
          <TextInput
            label="Mandor"
            control={control}
            name="foremanId"
            disabledText={bpbksData?.foreman?.name}
            value={bpbksData?.foreman?.id}
            disabled
            isRequired
          />
        </Row>
        <Row>
          <SelectInput
            label="Nama Karyawan"
            placeholder={users.length === 0 ? 'Loading karyawan...' : 'Contoh : Dedi'}
            control={control}
            items={users}
            disabled={isEdit}
            disabledText={item?.harvester?.name || user?.name}
            name="harvesterId"
            onChange={v => setSelectedUser(v)}
            isRequired
            noItemsText="Tidak ada karyawan di divisi ini"
          />
          <TextInput
            isFloat={false}
            label="No. Potong"
            control={control}
            placeholder="Contoh: 12345"
            name="cutNumber"
            isRequired
            isNumber
          />
        </Row>
        {defaultTph?.map((v, i) => (
          <TPHView
            item={v}
            key={i}
            index={i}
            blocks={blocks}
            tphAll={tphAll}
            isEdit={isEdit}
            control={control}
            setValue={setValue}
            blockAll={blockAll}
          />
        ))}
        {tphForm.map((v, i) => (
          <TPHView
            item={v}
            key={i}
            index={i}
            blocks={blocks}
            tphAll={tphAll}
            isEdit={isEdit}
            control={control}
            setValue={setValue}
            blockAll={blockAll}
            onDelete={() => {
              const newTphForm = tphForm.filter((_, idx) => idx !== i)
              setTphForm(newTphForm)
            }}
            setFieldTphForm={setFieldTphForm}
          />
        ))}

        {!isEdit && (
          <TouchableOpacity
            style={{ alignSelf: 'flex-start', marginBottom: 16, padding: 12, backgroundColor: theme.colors.accent, borderRadius: 8, flexDirection: 'row', alignItems: 'center' }}
            onPress={() => {
              navigation.navigate(Routes.QR_SCANNER, {
                onScanSuccess: (data: any) => {
                  setTphForm((prev: any) => [
                    ...prev,
                    {
                      blockId: data.blockId,
                      plantingYear: data.plantingYear?.[0]?.toString() || '',
                      tphId: data.tphId,
                      numberOfLength: '',
                      ripeFruitChecked: '',
                      rawFruitChecked: '',
                      lateRipeChecked: '',
                      rottenFruitChecked: '',
                      longHandleChecked: '',
                      looseChecked: '',
                      abnormalFruitChecked: '',
                      sunburnFruitChecked: '',
                      photoFruitFront: null,
                      photoFruitBack: null,
                      photoFruitSide: null,
                      photoKrani: null,
                      fromScan: true,
                    },
                  ])
                },
              })
            }}>
            <Icon name="qr-code-scanner" size={20} color="white" />
            <Text color="white" style={{ marginLeft: 8, fontSize: 13 }}>Scan QR TPH</Text>
          </TouchableOpacity>
        )}
      </ScrollView>
      <View style={styles.wrapSubmitButton}>
        <Button
          style={{ marginBottom: 26 }}
          disabled={Boolean(submitting || formBPBKSStatus?.loading || !isFormValid)}
          onPress={handleSubmit(onSubmit)}>
          <Text color="white">{submitting || formBPBKSStatus?.loading ? 'Loading...' : 'Simpan'}</Text>
        </Button>
      </View>
    </SafeAreaView>
  )
}

const TPHView = ({ isEdit, index, setFieldTphForm, control, blocks, blockAll, tphAll, onDelete, item }: any) => {
  const navigation: any = useNavigation()
  const blockDetail = blockAll.find((e: any) => e.id === item?.blockId)
  const ripeFruitChecked = `${calculateRipeFruit(item)}`
  const tphByBlock = tphAll?.filter((e: any) => e.block?.id === item?.blockId)
  const tphDetail = tphByBlock?.find((e: any) => e.id === item?.tphId)
  const tphOptions = tphByBlock?.map((e: any) => ({ value: e.id, label: e.name }))

  const transformPlantingYears = (): IOption[] => {
    const plantingYears = (blocks || [])?.find((b: any) => b.value == item?.blockId)?.plantingYear || []
    return plantingYears
  }

  return (
    <View
      style={{ backgroundColor: theme.colors.light2, padding: 16, borderRadius: 10, marginBottom: 16, paddingTop: 20 }}>
      {!isEdit && !item?.viewOnly && (
        <TouchableOpacity onPress={onDelete} style={{ position: 'absolute', right: 0, top: 0, padding: 16 }}>
          <AntDesign name={'delete'} size={18} color={theme.colors.black} />
        </TouchableOpacity>
      )}

      <Row>
        <SelectInput
          label="Blok"
          control={control}
          items={blocks}
          value={item?.blockId}
          disabled={item?.viewOnly || isEdit || item?.fromScan}
          disabledText={blockDetail?.code}
          placeholder="Pilih Blok"
          name={`[${index}]blockId`}
          errorText={item?.blockId?.length === 0 ? 'Blok harus diisi' : undefined}
          onChange={(value: any) => {
            setFieldTphForm(index, 'tphId', '')
            setFieldTphForm(index, 'plantingYear', '')
            setFieldTphForm(index, 'blockId', value)

          }}
          isRequired
        />
        <SelectInput
          disabled={item?.viewOnly || item?.fromScan}
          disabledText={item?.plantingYear?.toString()}
          isRequired
          items={transformPlantingYears() || []}
          value={item?.plantingYear != undefined ? item.plantingYear.toString() : ''}
          defaultValue={item?.plantingYear != undefined ? item.plantingYear.toString() : ''}
          control={control}
          label="Tahun Tanam"
          placeholder="Pilih Tahun Tanam"
          name={`[${index}]plantingYear`}
          errorText={item?.plantingYear?.length === 0 ? 'Tahun Tanam harus diisi' : undefined}
          onChange={v => {
            setFieldTphForm(index, 'plantingYear', v)
          }}
        />
      </Row>

      <Row>
        <SelectInput
          label={`TPH`}
          control={control}
          items={tphOptions}
          disabled={item?.viewOnly || item?.fromScan}
          disabledText={tphDetail?.name}
          value={item?.tphId}
          defaultValue={item?.tphId}
          placeholder="Pilih TPH"
          name={`[${index}]tphId`}
          errorText={item?.tphId?.length === 0 ? 'TPH harus diisi' : undefined}
          onChange={(value: any) => {
            setFieldTphForm(index, 'tphId', value)
          }}
          isRequired
        />
        <TextInput
          maxLines={1}
          label="Jumlah Janjang (JJG)"
          control={control}
          disabled={item?.viewOnly}
          disabledText={item?.numberOfLength}
          placeholder="0"
          name={`[${index}]numberOfLength`}
          defaultValue=""
          errorText={item?.numberOfLength?.length === 0 ? 'Jumlah Janjang harus diisi' : undefined}
          value={item?.numberOfLength}
          onChangeText={(value: any) => {
            setFieldTphForm(index, 'numberOfLength', value)
          }}
          isRequired
          isNumber
        />
      </Row>
      <Text size={12} type="bold" style={{ marginVertical: 8 }}>
        Masukan Hasil Panen
      </Text>
      <Row>
        <TextInput
          label="Buah Matang (Janjang)"
          control={control}
          placeholder="0"
          name={`[${index}]ripeFruitChecked`}
          disabledText={ripeFruitChecked}
          value={ripeFruitChecked}
          errorText={
            parseInt(ripeFruitChecked) < 0
              ? 'Buah Matang (Janjang) tidak boleh kurang dari 0'
              : undefined
          }
          disabled
          isRequired
          isNumber
        />
        <TextInput
          label="Buah Mentah (Janjang)"
          control={control}
          disabled={item?.viewOnly}
          disabledText={item?.rawFruitChecked}
          placeholder="0"
          name={`[${index}]rawFruitChecked`}
          defaultValue=""
          errorText={item?.rawFruitChecked?.length === 0 ? 'Buah Mentah harus diisi' : undefined}
          value={item?.rawFruitChecked}
          onChangeText={(value: any) => {
            setFieldTphForm(index, 'rawFruitChecked', value)
          }}
          isRequired
          isNumber
        />
      </Row>
      <Row>
        <TextInput
          label="Buah Overripe (JJG)"
          maxLines={1}
          control={control}
          disabled={item?.viewOnly}
          disabledText={item?.lateRipeChecked}
          placeholder="0"
          name={`[${index}]lateRipeChecked`}
          defaultValue=""
          errorText={item?.lateRipeChecked?.length === 0 ? 'Lewat Matang harus diisi' : undefined}
          value={item?.lateRipeChecked}
          onChangeText={(value: any) => {
            setFieldTphForm(index, 'lateRipeChecked', value)
          }}
          isRequired
          isNumber
        />
        <TextInput
          label="Buah Busuk (JJG)"
          control={control}
          disabled={item?.viewOnly}
          disabledText={item?.rottenFruitChecked}
          placeholder="0"
          name={`[${index}]rottenFruitChecked`}
          defaultValue=""
          errorText={item?.rottenFruitChecked?.length === 0 ? 'Buah Busuk harus diisi' : undefined}
          value={item?.rottenFruitChecked}
          onChangeText={(value: any) => {
            setFieldTphForm(index, 'rottenFruitChecked', value)
          }}
          isRequired
          isNumber
        />
      </Row>
      <Row>
        <TextInput
          label="Brondolan (Kg)"
          control={control}
          disabled={item?.viewOnly}
          disabledText={item?.looseChecked}
          placeholder="0"
          name={`[${index}]looseChecked`}
          defaultValue=""
          errorText={item?.looseChecked?.length === 0 ? 'Brondolan harus diisi' : undefined}
          value={item?.looseChecked}
          onChangeText={(value: string) => {
            setFieldTphForm(index, 'looseChecked', value)
          }}
          isRequired
          isNumber
          isFloat={true}
          precisionDigit={1}
        />
        <TextInput
          label="Total JJG Siap Angkut"
          control={control}
          disabled
          disabledText={String(Math.max(0,
            parseInt(item?.numberOfLength || '0', 10) -
            parseInt(item?.rawFruitChecked || '0', 10) -
            parseInt(item?.rottenFruitChecked || '0', 10) -
            parseInt(item?.lateRipeChecked || '0', 10) -
            parseInt(item?.abnormalFruitChecked || '0', 10)
          ))}
          value={String(Math.max(0,
            parseInt(item?.numberOfLength || '0', 10) -
            parseInt(item?.rawFruitChecked || '0', 10) -
            parseInt(item?.rottenFruitChecked || '0', 10) -
            parseInt(item?.lateRipeChecked || '0', 10) -
            parseInt(item?.abnormalFruitChecked || '0', 10)
          ))}
          name={`[${index}]totalJJGSiapAngkut`}
          isNumber
        />
      </Row>
      <Text size={12} type="bold" style={{ marginVertical: 8 }}>
        Kualitas Panen
      </Text>
      <Row>
        <TextInput
          label="Gagang Panjang"
          control={control}
          disabled={item?.viewOnly}
          disabledText={item?.longHandleChecked}
          placeholder="0"
          name={`[${index}]longHandleChecked`}
          defaultValue=""
          errorText={item?.longHandleChecked?.length === 0 ? 'Gagang Panjang harus diisi' : undefined}
          value={item?.longHandleChecked}
          onChangeText={(value: any) => {
            setFieldTphForm(index, 'longHandleChecked', value)
          }}
          isRequired
          isNumber
        />
        <TextInput
          label="Buah Abnormal (Janjang)"
          control={control}
          disabled={item?.viewOnly}
          disabledText={item?.abnormalFruitChecked}
          placeholder="0"
          name={`[${index}]abnormalFruitChecked`}
          defaultValue=""
          errorText={item?.abnormalFruitChecked?.length === 0 ? 'Buah Abnormal harus diisi' : undefined}
          value={item?.abnormalFruitChecked ?? ''}
          onChangeText={(value: any) => {
            setFieldTphForm(index, 'abnormalFruitChecked', value)
          }}
          isRequired
          isNumber
        />
      </Row>
      <Row>
        <TextInput
          label="Buah Matahari (Janjang)"
          control={control}
          disabled={item?.viewOnly}
          disabledText={item?.sunburnFruitChecked}
          placeholder="0"
          name={`[${index}]sunburnFruitChecked`}
          defaultValue=""
          errorText={item?.sunburnFruitChecked?.length === 0 ? 'Buah Matahari harus diisi' : undefined}
          value={item?.sunburnFruitChecked ?? ''}
          onChangeText={(value: any) => {
            setFieldTphForm(index, 'sunburnFruitChecked', value)
          }}
          isRequired
          isNumber
        />
        <View style={{ flex: 1 }} />
      </Row>
      {!item?.viewOnly && !isEdit && (
        <View style={{ marginTop: 8 }}>
          <View style={{ flexDirection: 'row', gap: 8, marginBottom: 8 }}>
            <View style={{ flex: 1 }}>
              <Text size={12} type="semibold" style={{ marginBottom: 4 }}>Foto Krani (Selfi Depan Buah Di TPH)</Text>
              <PhotoField
                label="Krani"
                photo={item?.photoKrani}
                onPress={() => navigation.navigate(Routes.CAMERA_PHOTO, {
                  onPhotoCaptured: (photo: any) => setFieldTphForm(index, 'photoKrani', photo),
                })}
                isRequired
              />
            </View>
            <View style={{ flex: 1 }}>
              <Text size={12} type="semibold" style={{ marginBottom: 4 }}>Foto Buah</Text>
              <PhotoField
                label="Depan"
                photo={item?.photoFruitFront}
                onPress={() => navigation.navigate(Routes.CAMERA_PHOTO, {
                  onPhotoCaptured: (photo: any) => setFieldTphForm(index, 'photoFruitFront', photo),
                })}
                isRequired
              />
            </View>
          </View>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <View style={{ flex: 1 }}>
              <PhotoField
                label="Belakang"
                photo={item?.photoFruitBack}
                onPress={() => navigation.navigate(Routes.CAMERA_PHOTO, {
                  onPhotoCaptured: (photo: any) => setFieldTphForm(index, 'photoFruitBack', photo),
                })}
                isRequired
              />
            </View>
            <View style={{ flex: 1 }}>
              <PhotoField
                label="Samping"
                photo={item?.photoFruitSide}
                onPress={() => navigation.navigate(Routes.CAMERA_PHOTO, {
                  onPhotoCaptured: (photo: any) => setFieldTphForm(index, 'photoFruitSide', photo),
                })}
                isRequired
              />
            </View>
          </View>
        </View>
      )}
    </View>
  )
}

const Row = ({ children }: any) => (
  <View style={{ flexDirection: 'row' }}>
    <View style={{ marginRight: 5, flex: 1 }}>{React.Children.toArray(children)[0]}</View>
    <View style={{ marginLeft: 5, flex: 1 }}>{React.Children.toArray(children)[1]}</View>
  </View>
)

const PhotoField = ({ label, photo, onPress }: { label: string; photo: any; onPress: () => void; isRequired?: boolean }) => (
  <TouchableOpacity
    onPress={onPress}
    style={{ flex: 1, height: 100, borderRadius: 8, borderWidth: 1, borderColor: photo?.uri ? theme.colors.light2 : theme.colors.danger || 'red', overflow: 'hidden', justifyContent: 'center', alignItems: 'center', backgroundColor: theme.colors.light2 }}>
    {photo?.uri ? (
      <Image source={{ uri: photo.uri }} style={{ width: '100%', height: '100%' }} resizeMode="cover" />
    ) : (
      <>
        <Icon name="camera-alt" size={28} color={theme.colors.accent} />
        <Text size={11} style={{ marginTop: 4 }}>{label} *</Text>
      </>
    )}
  </TouchableOpacity>
)

export const calculateRipeFruit = (item: any) => {
  return (
    parseInt(item?.numberOfLength || '0') -
    (parseInt(item?.rawFruitChecked || '0') +
      parseInt(item?.lateRipeChecked || '0') +
      parseInt(item?.rottenFruitChecked || '0'))
    // +parseInt(item?.longHandleChecked || '0'))
  )
}

export default BPBKSForm
