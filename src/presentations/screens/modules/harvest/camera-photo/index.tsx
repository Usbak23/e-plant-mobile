import React, { useRef, useState, useEffect } from 'react'
import { StyleSheet, View, TouchableOpacity, ActivityIndicator } from 'react-native'
import { Camera, useCameraDevice, useCameraFormat } from 'react-native-vision-camera'
import { useNavigation, useRoute } from '@react-navigation/native'
import Icon from 'react-native-vector-icons/MaterialIcons'
import ImageResizer from '@bam.tech/react-native-image-resizer'
import { theme } from '@app/presentations/utils/styles'

// The server stores photos at max 1200px, so anything larger only slows the upload on field networks.
const PHOTO_MAX_SIZE = 1200
const PHOTO_JPEG_QUALITY = 70

/** Shrinks a captured photo to ~150-300KB. Falls back to the original so a resize error never loses the photo. */
const compressPhoto = async (uri: string): Promise<string> => {
  try {
    const resized = await ImageResizer.createResizedImage(
      uri, PHOTO_MAX_SIZE, PHOTO_MAX_SIZE, 'JPEG', PHOTO_JPEG_QUALITY, 0, null, false,
      { mode: 'contain', onlyScaleDown: true },
    )
    return resized.uri
  } catch (e: any) {
    console.warn('Photo compression failed, using the original:', e?.message)
    return uri
  }
}

const CameraPhotoScreen = () => {
  const navigation: any = useNavigation()
  const route: any = useRoute()
  const [cameraPosition, setCameraPosition] = useState<'back' | 'front'>('back')
  const device = useCameraDevice(cameraPosition)
  // Full-res photos (12-50MP, 3-8MB) are too big to upload over field networks and the server
  // downsizes to 1200px anyway, so capture at ~1080p.
  const format = useCameraFormat(device, [{ photoResolution: { width: 1920, height: 1080 } }])
  const camera = useRef<Camera>(null)
  const [hasPermission, setHasPermission] = useState(false)
  const [processing, setProcessing] = useState(false)

  useEffect(() => {
    (async () => {
      const status = await Camera.requestCameraPermission()
      setHasPermission(status === 'granted')
    })()
  }, [])

  const takePhoto = async () => {
    if (processing) return
    setProcessing(true)
    try {
      const photo = await camera.current?.takePhoto({ enableShutterSound: false })
      if (photo && route.params?.onPhotoCaptured) {
        const uri = await compressPhoto(`file://${photo.path}`)
        route.params.onPhotoCaptured({ uri, type: 'image/jpeg', fileName: 'photo.jpg' })
        navigation.goBack()
        return
      }
    } catch (e) {}
    setProcessing(false)
  }

  if (!hasPermission || !device) {
    return (
      <View style={styles.container}>
        <ActivityIndicator size="large" color={theme.colors.accent} />
      </View>
    )
  }

  return (
    <View style={styles.container}>
      <Camera ref={camera} style={StyleSheet.absoluteFill} device={device} format={format} isActive photo />
      <View style={styles.overlay}>
        <TouchableOpacity style={styles.closeButton} onPress={() => navigation.goBack()}>
          <Icon name="close" size={30} color="white" />
        </TouchableOpacity>
        <TouchableOpacity
          style={styles.flipButton}
          onPress={() => setCameraPosition(p => p === 'back' ? 'front' : 'back')}>
          <Icon name="flip-camera-ios" size={30} color="white" />
        </TouchableOpacity>
        <TouchableOpacity style={styles.captureButton} onPress={takePhoto} disabled={processing}>
          {processing ? <ActivityIndicator size="large" color="white" /> : <View style={styles.captureInner} />}
        </TouchableOpacity>
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: 'black', justifyContent: 'center', alignItems: 'center' },
  overlay: { ...StyleSheet.absoluteFillObject, justifyContent: 'flex-end', alignItems: 'center', paddingBottom: 50 },
  closeButton: { position: 'absolute', top: 50, right: 20 },
  flipButton: { position: 'absolute', top: 50, left: 20 },
  captureButton: {
    width: 70, height: 70, borderRadius: 35,
    borderWidth: 4, borderColor: 'white',
    justifyContent: 'center', alignItems: 'center',
  },
  captureInner: { width: 54, height: 54, borderRadius: 27, backgroundColor: 'white' },
})

export default CameraPhotoScreen
