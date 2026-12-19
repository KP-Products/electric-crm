import { PaginationReq, PaginationRes, ResultBase } from './common';
import { MeterSearchForReadingRow } from './manual-meter-reading';

export type EvnReadingBatchStatus = 'DRAFT' | 'SUBMITTED' | 'CONFIRMED' | 'REJECTED';

export interface EvnReadingBatch {
  id: number;
  /** Thông tin lộ trả về từ API danh sách (tương thích dữ liệu API cũ theo meterCode). */
  feederCode?: string;
  feederName?: string;
  feederAddress?: string;
  meterCode?: string;
  masterMeterId?: string;
  readingPeriod?: string;
  periodFrom?: string;
  periodTo?: string;
  readingDate?: string;
  inputStatus?: string;
  inputBy?: string;
  inputAt?: string;
  status?: EvnReadingBatchStatus | string;
  totalMeterCount?: number;
  enteredMeterCount?: number;
  submittedBy?: string;
  submittedAt?: string;
  confirmedBy?: string;
  confirmedAt?: string;
  rejectedBy?: string;
  rejectedAt?: string;
  rejectionReason?: string;
  note?: string;
}

export interface SearchEvnReadingBatchesReq extends PaginationReq {
  meterCode?: string;
  feederCode?: string;
  periodCode?: string;
  masterMeterId?: string;
  status?: EvnReadingBatchStatus;
  from?: string;
  to?: string;
}

export interface SearchEvnReadingBatchesRes extends ResultBase<PaginationRes<EvnReadingBatch>> {}

export interface CreateEvnReadingBatchReq {
  masterMeterId: string;
  readingDate: string;
  note?: string;
  periodCode?: string;
  periodNo?: number;
  periodFrom?: string;
  periodTo?: string;
}

export interface UpdateEvnReadingBatchReq {
  id: number;
  readingDate?: string;
  note?: string;
}

export interface EvnReadingBatchIdReq {
  id: number;
}

export interface RejectEvnReadingBatchReq extends EvnReadingBatchIdReq {
  reason?: string;
}

export interface FeederMetersReq {
  masterMeterId: string;
}

export interface EvnReadingBatchRes extends ResultBase<EvnReadingBatch> {}
export interface FeederMetersRes extends ResultBase<MeterSearchForReadingRow[]> {}
export interface EvnBatchTouReading {
  tou: string;
  oldIndex?: number;
  newIndex?: number;
}
export interface EvnBatchMeterRow {
  periodId?: number;
  meterNumber: string;
  customerCode?: string;
  customerName?: string;
  address?: string;
  multiplier?: number;
  activeIndex?: number;
  reactiveIndex?: number;
  readings?: EvnBatchTouReading[];
}
export interface EvnBatchDetail extends EvnReadingBatch {
  periodCode?: string;
  periodNo?: number;
  periodFrom?: string;
  periodTo?: string;
  meters?: EvnBatchMeterRow[];
}
export interface SaveEvnBatchReadingsReq {
  id: number;
  note?: string;
  meters: Array<{
    meterNumber: string;
    activeIndex?: number;
    reactiveIndex?: number;
    readings: EvnBatchTouReading[];
  }>;
}
export interface BatchPhotoReq {
  batchId: number;
  meterNumber: string;
}
export interface EvnBatchPhoto {
  id: number;
  fileName?: string;
  filePath?: string;
  fileType?: string;
  fileSize?: number;
  createdBy?: string;
}
export interface EvnBatchDetailRes extends ResultBase<EvnBatchDetail> {}
export interface EvnBatchPhotoListRes extends ResultBase<EvnBatchPhoto[]> {}
export interface DeleteEvnReadingBatchRes extends ResultBase {}

export interface ExportEvnReadingBatchRecordRes {
  data?: Blob;
  fileName?: string;
  businessErrorMessage?: string;
  systemErrorMessage?: string;
  detailMessage?: string;
  message?: string;
}
