import appServices from '@app-services';
import { ApiResponse } from 'model/common';
import {
  CreateEvnReadingBatchReq,
  BatchPhotoReq,
  DeleteEvnReadingBatchRes,
  EvnReadingBatchIdReq,
  EvnReadingBatchRes,
  EvnBatchDetailRes,
  EvnBatchPhotoListRes,
  ExportEvnReadingBatchRecordRes,
  FeederMetersReq,
  FeederMetersRes,
  SaveEvnBatchReadingsReq,
  SearchEvnReadingBatchesReq,
  SearchEvnReadingBatchesRes,
  SaveEvnBatchReadingsReq,
  UpdateEvnReadingBatchReq
} from 'model/evn-reading-batch';
import { ApiConstants } from './networking/app-apis';

const getFileNameFromDisposition = (contentDisposition?: string) => {
  if (!contentDisposition) return undefined;
  const utf8FileName = contentDisposition.match(/filename\*=UTF-8''([^;]+)/i)?.[1];
  if (utf8FileName) return decodeURIComponent(utf8FileName);
  return contentDisposition.match(/filename="?([^";]+)"?/i)?.[1];
};

const call = async <T>(request: () => Promise<{ data: T }>): Promise<ApiResponse<T>> => {
  try {
    return (await request()).data as ApiResponse<T>;
  } catch (error: any) {
    return error;
  }
};

const evnReadingBatchServices = {
  search: (params: SearchEvnReadingBatchesReq) =>
    call<SearchEvnReadingBatchesRes>(() =>
      appServices.post(ApiConstants.BILLING_READING_BATCH_SEARCH, params)
    ),
  create: (params: CreateEvnReadingBatchReq) =>
    call<EvnReadingBatchRes>(() =>
      appServices.post(ApiConstants.BILLING_READING_BATCH_CREATE, params)
    ),
  detail: (params: EvnReadingBatchIdReq) =>
    call<EvnReadingBatchRes>(() =>
      appServices.post(ApiConstants.BILLING_READING_BATCH_DETAIL, params)
    ),
  update: (params: UpdateEvnReadingBatchReq) =>
    call<EvnReadingBatchRes>(() =>
      appServices.post(ApiConstants.BILLING_READING_BATCH_UPDATE, params)
    ),
  delete: (params: EvnReadingBatchIdReq) =>
    call<DeleteEvnReadingBatchRes>(() =>
      appServices.post(ApiConstants.BILLING_READING_BATCH_DELETE, params)
    ),
  confirm: (params: EvnReadingBatchIdReq) =>
    call<EvnReadingBatchRes>(() =>
      appServices.post(ApiConstants.BILLING_READING_BATCH_CONFIRM, params)
    ),
  /** Nhập chỉ số theo lộ: BE tạo/cập nhật kỳ ghi từng công tơ con và tính lại trạng thái lô. */
  saveReadings: (params: SaveEvnBatchReadingsReq) =>
    call<EvnReadingBatchRes>(() =>
      appServices.post(ApiConstants.BILLING_READING_BATCH_SAVE_READINGS, params)
    ),
  metersByFeeder: (params: FeederMetersReq) =>
    call<FeederMetersRes>(() =>
      appServices.post(ApiConstants.BILLING_READING_BATCH_METERS_BY_FEEDER, params)
    ),
  saveReadings: (params: SaveEvnBatchReadingsReq) =>
    call<EvnBatchDetailRes>(() =>
      appServices.post(ApiConstants.BILLING_READING_BATCH_SAVE_READINGS, params)
    ),
  detailForInput: (params: EvnReadingBatchIdReq) =>
    call<EvnBatchDetailRes>(() =>
      appServices.post(ApiConstants.BILLING_READING_BATCH_DETAIL, params)
    ),
  listBatchPhotos: (params: BatchPhotoReq) =>
    call<EvnBatchPhotoListRes>(() =>
      appServices.post(ApiConstants.BILLING_READING_BATCH_PHOTO_LIST, params)
    ),
  uploadBatchPhoto: async (params: BatchPhotoReq & { file: File }) => {
    try {
      const form = new FormData();
      form.append('file', params.file);
      return (
        await appServices.post(ApiConstants.BILLING_READING_BATCH_PHOTO_UPLOAD, form, {
          params: { batchId: params.batchId, meterNumber: params.meterNumber }
        })
      ).data;
    } catch (error: any) {
      return error;
    }
  },
  deleteBatchPhoto: (params: { id: number }) =>
    call(() => appServices.post(ApiConstants.BILLING_READING_BATCH_PHOTO_DELETE, params)),
  exportRecord: async (params: EvnReadingBatchIdReq): Promise<ExportEvnReadingBatchRecordRes> => {
    try {
      const response = await appServices.post(
        ApiConstants.BILLING_READING_BATCH_EXPORT_RECORD,
        params,
        {
          responseType: 'blob'
        }
      );
      return {
        data: response.data,
        fileName:
          getFileNameFromDisposition(response.headers['content-disposition']) ||
          `bien-ban-chot-so-evn-${params.id}.xlsx`
      };
    } catch (error: any) {
      return error;
    }
  }
};

export default evnReadingBatchServices;
