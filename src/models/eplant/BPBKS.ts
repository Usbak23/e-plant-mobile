export interface Organization {
  id: string
  name: string
  address: string
  phone: string
  createdAt: Date
  updatedAt: Date
  deletedAt?: any
}

export interface Division {
  id: string
  name: string
  area: number
  createdAt: Date
  updatedAt: Date
  deletedAt?: any
  organization: Organization
}

// 353
export interface Role {
  id: string
  name: string
  // roleCategory: string
  roleCategory: string[]
  createdAt: Date
  updatedAt: Date
}

export interface Foreman {
  id: string
  nip: string
  email: string
  password: string
  passwordGenerate?: any
  name: string
  address: string
  phoneNumber: string
  gender: string
  organization?: any
  approver: string
  token?: any
  tokenExpired?: any
  isApproved: boolean
  isActive: boolean
  registerDate: Date
  isEmailConfirm: boolean
  deletedAt?: any
  role: Role
}

export interface Bpbks {
  id: string
  date: Date
  totalLength: number
  totalReadyToSend?: number
  division: Division
  foreman: Foreman
}

export interface Harvester {
  id: string
  nip: string
  email: string
  password: string
  passwordGenerate?: any
  name: string
  address: string
  phoneNumber: string
  gender: string
  organization?: any
  approver: string
  token?: any
  tokenExpired?: any
  isApproved: boolean
  isActive: boolean
  registerDate: Date
  isEmailConfirm: boolean
  deletedAt?: any
  role: Role
}

export interface Block {
  id: string
  code: string
  blockArea: number
  totalTree: number
  plantingYear: string[]
  harvestChapel: string | number
  numberOfLine: number
  varieties: string[]
  createdAt: Date
  updatedAt: Date
  deletedAt?: any
}

export interface Tph {
  id: string
  name: string
  fileGeoJson?: any
  geoJson?: any
  createdAt: Date
  updatedAt: Date
  deletedAt?: any
  block: Block
}

export interface Doc {
  id: string
  absent: boolean
  cutNumber: string
  numberOfLength: number
  loose: number
  plantingYear?: string
  ripeFruitChecked: number
  rawFruitChecked: number
  lateRipeChecked: number
  rottenFruitChecked: number
  longHandleChecked: number
  looseChecked: number
  abnormalFruitChecked?: number
  sunburnFruitChecked?: number
  harvester: Harvester
  tph: Tph
  bpbks: Bpbks
}

export interface IBPBKSResponse {
  bpbks: Bpbks
  docs: Doc[]
}

export type BPBKSSyncStatus = 'pending' | 'syncing' | 'synced' | 'failed'

export type BPBKSPhotoField = 'photoFruitFront' | 'photoFruitBack' | 'photoFruitSide' | 'photoKrani'
export const BPBKS_PHOTO_FIELDS: BPBKSPhotoField[] = ['photoFruitFront', 'photoFruitBack', 'photoFruitSide', 'photoKrani']

/**
 * Photos of one saved BPBKS TPH waiting to be uploaded. The BPBKS is already on the server, so the form closes
 * right away and these upload in the background (they survive an app restart in the persisted store).
 * rejected: the server refused them (4xx, e.g. the TPH was deleted), so automatic retries skip them.
 */
export interface IBPBKSPhotoUpload {
  bpbksTphId: string
  photos: Partial<Record<BPBKSPhotoField, {uri: string; type?: string; fileName?: string}>>
  status: 'pending' | 'uploading' | 'failed'
  error?: string
  rejected?: boolean
  createdAt: number
}

export interface IBPBKSFormDataCreate {
  tempId?: string
  // Offline draft sync state. syncRejected: the server refused the draft (4xx), so auto sync skips it.
  syncStatus?: BPBKSSyncStatus
  syncError?: string
  syncRejected?: boolean
  divisionId: string
  date: string
  foremanId: string
  harvesterId: string
  cutNumber: number | string
  gardenTonnageId?: string
  tphs: {
    cutNumber: number | string
    tphId: string
    numberOfLength: number
    loose: number
    ripeFruitChecked: number
    rawFruitChecked: number
    lateRipeChecked: number
    rottenFruitChecked: number
    longHandleChecked: number
    looseChecked: number
    abnormalFruitChecked?: number
    sunburnFruitChecked?: number
    plantingYear: string
  }[]
}

export interface IBPBKSFormDataUpdate {
  id?: string
  tempId?: string
  harvesterId: string
  cutNumber: number
  tphId: string
  numberOfLength: number
  loose: number
  ripeFruitChecked: number
  rawFruitChecked: number
  lateRipeChecked: number
  rottenFruitChecked: number
  longHandleChecked: number
  looseChecked: number
  abnormalFruitChecked?: number
  sunburnFruitChecked?: number
}
