import { CONSTANTS, DEFAULT_PAGE_SIZE, K_SIZE_0, K_SIZE_1, K_SIZE_5 } from '@constant';
import type { AppSelectOption } from 'components/select';
import { hideDialog, showDialog } from 'components/dialog';
import { TYPE_ACTION, TYPE_MESSAGE } from 'components/dialog/type';
import { showToast } from 'components/toast';
import { TYPE_TOAST } from 'components/toast/type';
import dayjs from 'dayjs';
import customParseFormat from 'dayjs/plugin/customParseFormat';
import { debounce } from 'lodash';
import {
  MeterReading,
  MeterSearchForReadingRow,
  PrepareReadingRow,
  ReadingItem,
  ReadingPeriodDetail,
  ReadingPeriodSaveMode,
  ReadingPeriodStatus,
  ReadingPhoto
} from 'model/manual-meter-reading';
import { Customer } from 'model/customer';
import { Meter, normalizeMeterSearchItem } from 'model/meter';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import customerServices from 'services/customer-services';
import evnReadingBatchServices from 'services/evn-reading-batch-services';
import manualMeterReadingServices from 'services/manual-meter-reading-services';
import meterServices from 'services/meter-services';
import { METER_TYPE } from '../meter-management/utils/constant';
import { FORMAT_DATE_API } from 'utils/date';
import { parseFormattedNumber } from 'utils/number-input';
import { getUploadFileSizeError, isValidUploadFileSize } from 'utils/upload';

dayjs.extend(customParseFormat);

export type ManualReadingStatus = 'NOT_ENTERED' | ReadingPeriodStatus;

export interface ManualReadingFilter {
  keyword: string;
  searchBy: string;
  customerCode: string;
  periodCode: string;
  periodNo: string;
  periodFrom: string;
  periodTo: string;
  readingDate: string;
}

export interface ManualReadingRegister {
  id: string;
  tou: string;
  label: string;
  oldIndex: number;
  newIndex: string;
  multiplier: number;
}

export interface ManualReadingUploadedPhoto extends ReadingPhoto {
  previewUrl?: string;
}

export interface ManualReadingPendingPhoto {
  uid: string;
  name: string;
  file: File;
  previewUrl: string;
}

export interface ManualReadingMeter {
  id: string;
  periodId?: number;
  customerId?: number;
  meterCode: string;
  serialNo: string;
  customerCode: string;
  customerName: string;
  address: string;
  voltageLevel?: string;
  meterType?: string;
  multiplier: number;
  status: ManualReadingStatus;
  registers: ManualReadingRegister[];
  reactiveIndex: string;
  reactiveUnitPrice: string;
  note: string;
  uploadedPhotos: ManualReadingUploadedPhoto[];
  pendingPhotos: ManualReadingPendingPhoto[];
}

const MAX_READING_PHOTOS = K_SIZE_5;
const SEARCH_BY_OPTIONS = [
  { value: 'CUSTOMER_CODE', label: 'Khách hàng' },
  { value: 'METER_CODE', label: 'Mã công tơ' }
];

const SEARCH_LOOKUP_FIELD_META = {
  CUSTOMER_CODE: {
    label: 'Mã KH - Tên KH',
    placeholder: 'Chọn khách hàng'
  },
  METER_CODE: {
    label: 'Mã công tơ',
    placeholder: 'Chọn mã công tơ'
  }
} as const;

const TOU_REGISTERS = [
  { tou: 'BT', label: 'T1 - Bình thường' },
  { tou: 'CD', label: 'T2 - Cao điểm' },
  { tou: 'TD', label: 'T3 - Thấp điểm' }
];

const DEFAULT_FILTER: ManualReadingFilter = {
  keyword: '',
  searchBy: 'CUSTOMER_CODE',
  customerCode: '',
  periodCode: dayjs().format('MM/YYYY'),
  periodNo: '1',
  periodFrom: dayjs().startOf('month').format(FORMAT_DATE_API),
  periodTo: dayjs().endOf('month').format(FORMAT_DATE_API),
  readingDate: dayjs().format(FORMAT_DATE_API)
};

const PERIOD_OPTIONS = Array.from({ length: 12 }, (_, index) => {
  const value = dayjs().subtract(index, 'month').format('MM/YYYY');
  return { value, label: value };
});
const PERIOD_NO_OPTIONS = [1, 2, 3].map((periodNo) => ({
  value: String(periodNo),
  label: String(periodNo)
}));

const SUCCESS_MESSAGES = ['success', 'ok'];
const SUCCESS_CODE_STATUSES = ['0', '00', '000', '0000', '00000', '000000', '200', '201', '204'];

const normalizeApiText = (value?: unknown) =>
  String(value || '')
    .trim()
    .toLowerCase();

const hasApiError = (response?: any) => {
  if (!response) return true;

  const status = Number(response.status ?? response.statusCode);
  const codeStatus = normalizeApiText(response.codeStatus);
  const message = normalizeApiText(response.message);

  if (
    (Number.isFinite(status) && status >= 400) ||
    response.businessErrorMessage ||
    response.systemErrorMessage ||
    response.detailMessage ||
    response.error
  ) {
    return true;
  }

  if (SUCCESS_MESSAGES.includes(message)) return false;

  return Boolean(
    codeStatus &&
      !SUCCESS_CODE_STATUSES.includes(codeStatus) &&
      !codeStatus.startsWith('2') &&
      codeStatus !== 'success'
  );
};

const getErrorMessage = (error?: any, fallback = 'Thao tác thất bại') => {
  const message =
    error?.businessErrorMessage ||
    error?.systemErrorMessage ||
    error?.detailMessage ||
    error?.message;
  return message && !SUCCESS_MESSAGES.includes(normalizeApiText(message)) ? message : fallback;
};

const optionalValue = (value?: string) => {
  const trimmedValue = value?.trim();
  return trimmedValue || undefined;
};

const getSearchLookupFieldMeta = (searchBy?: string) =>
  SEARCH_LOOKUP_FIELD_META[searchBy as keyof typeof SEARCH_LOOKUP_FIELD_META] ||
  SEARCH_LOOKUP_FIELD_META.CUSTOMER_CODE;

const getSearchMeterParamsByField = (searchBy: string, searchValue?: string) => {
  const normalizedValue = optionalValue(searchValue);

  return {
    customerCode: searchBy === 'CUSTOMER_CODE' ? normalizedValue : undefined,
    meterCode: searchBy === 'METER_CODE' ? normalizedValue : undefined
  };
};

function buildUniqueLookupOptions<T>(
  rows: T[],
  getValue: (row: T) => string | number | undefined | null,
  getLabel?: (row: T) => string
): AppSelectOption[] {
  const optionMap = new Map<string, AppSelectOption>();

  rows.forEach((row) => {
    const value = String(getValue(row) ?? '').trim();
    if (!value || optionMap.has(value)) return;

    optionMap.set(value, {
      value,
      label: getLabel?.(row) || value,
      data: row
    });
  });

  return Array.from(optionMap.values());
}

const buildCustomerLookupOptions = (customers: Customer[]): AppSelectOption[] =>
  buildUniqueLookupOptions(
    customers,
    (customer) => customer.customerCode,
    (customer) => [customer.customerCode, customer.fullName].filter(Boolean).join(' - ')
  );

const buildMeterLookupOptions = (meters: Meter[]): AppSelectOption[] =>
  buildUniqueLookupOptions(meters, (meter) => meter.meterCode);

const toNumber = (value?: string | number) => {
  return parseFormattedNumber(value);
};

const getRegisterRawKwh = (register: ManualReadingRegister) => {
  const newIndex = toNumber(register.newIndex);
  if (newIndex === undefined) return undefined;
  return newIndex - register.oldIndex;
};

const isRegisterValid = (register: ManualReadingRegister) => {
  const rawKwh = getRegisterRawKwh(register);
  return rawKwh !== undefined && rawKwh >= K_SIZE_0;
};

const getTouLabel = (tou?: string) => {
  const normalizedTou = String(tou || '').toUpperCase();
  return TOU_REGISTERS.find((item) => item.tou === normalizedTou)?.label || normalizedTou || 'TOU';
};

const buildDefaultRegisters = (multiplier: number): ManualReadingRegister[] =>
  TOU_REGISTERS.map((register) => ({
    id: register.tou,
    tou: register.tou,
    label: register.label,
    oldIndex: K_SIZE_0,
    newIndex: '',
    multiplier
  }));

const mapMeterSearchRowToManualMeter = (row: MeterSearchForReadingRow): ManualReadingMeter => {
  const meterCode = row.meterCode || row.meterId || '';
  const multiplier = row.multiplier || K_SIZE_1;

  return {
    id: row.meterId || meterCode,
    customerId: row.customerId,
    meterCode,
    serialNo: meterCode,
    customerCode: row.customerCode || '',
    customerName: row.customerName || '',
    address: '',
    voltageLevel: row.voltageLevel,
    meterType: row.meterType,
    multiplier,
    status: getManualReadingStatus(row.inputStatus || row.status),
    registers: buildDefaultRegisters(multiplier),
    reactiveIndex: '',
    reactiveUnitPrice: '',
    note: '',
    uploadedPhotos: [],
    pendingPhotos: []
  };
};

const mapReadingsToRegisters = (
  readings: MeterReading[] | undefined,
  multiplier: number
): ManualReadingRegister[] => {
  if (!readings?.length) return buildDefaultRegisters(multiplier);

  return readings.map((reading) => ({
    id: reading.tou,
    tou: reading.tou,
    label: getTouLabel(reading.tou),
    oldIndex: toNumber(reading.oldIndex) ?? K_SIZE_0,
    newIndex:
      reading.newIndex === undefined || reading.newIndex === null ? '' : String(reading.newIndex),
    multiplier
  }));
};

// Chỉ số cũ của kỳ mới do BE tính (/reading-periods/prepare): chỉ số mới của kỳ gần nhất trước
// đó (mọi nguồn nhập: tay, đo xa, theo lộ); công tơ chưa có kỳ nào thì lấy chỉ số đầu cấu hình
// trên công tơ theo từng khung giờ.
const mapPreparedRowsToRegisters = (
  rows: PrepareReadingRow[] | undefined,
  multiplier: number
): ManualReadingRegister[] => {
  if (!rows?.length) return buildDefaultRegisters(multiplier);

  const rowByTou = new Map(rows.map((row) => [String(row.tou || '').toUpperCase(), row]));

  return TOU_REGISTERS.map((register) => {
    const oldIndex = toNumber(rowByTou.get(register.tou)?.oldIndex ?? undefined) ?? K_SIZE_0;

    return {
      id: register.tou,
      tou: register.tou,
      label: register.label,
      oldIndex,
      newIndex: '',
      multiplier
    };
  });
};

const mapPeriodDetailToMeter = (
  meter: ManualReadingMeter,
  detail?: ReadingPeriodDetail,
  photos?: ManualReadingUploadedPhoto[]
): ManualReadingMeter => {
  const period = detail?.period;
  const nextPhotos = photos || meter.uploadedPhotos;

  if (!period) {
    return {
      ...meter,
      uploadedPhotos: nextPhotos
    };
  }

  return {
    ...meter,
    periodId: period.id,
    customerId: period.customerId || meter.customerId,
    meterCode: period.meterNumber || meter.meterCode,
    serialNo: period.meterNumber || meter.serialNo,
    status: period.status ? getManualReadingStatus(period.status) : meter.status,
    registers: mapReadingsToRegisters(detail?.readings, meter.multiplier),
    reactiveIndex:
      period.reactiveEnergyIndex === undefined || period.reactiveEnergyIndex === null
        ? meter.reactiveIndex
        : String(period.reactiveEnergyIndex),
    uploadedPhotos: nextPhotos,
    pendingPhotos: []
  };
};

const mapPreparedToNewPeriodMeter = (
  meter: ManualReadingMeter,
  rows?: PrepareReadingRow[]
): ManualReadingMeter => {
  return {
    ...meter,
    periodId: undefined,
    status: 'NOT_ENTERED',
    registers: mapPreparedRowsToRegisters(rows, meter.multiplier),
    reactiveIndex: '',
    uploadedPhotos: [],
    pendingPhotos: []
  };
};

const getPeriodDateRange = (periodCode: string) => {
  const monthPeriod = dayjs(periodCode, 'MM/YYYY', true);
  const codePeriodMatch = /^KY-(\d{4})-(\d{2})$/.exec(periodCode);
  const start = codePeriodMatch
    ? dayjs(`${codePeriodMatch[1]}-${codePeriodMatch[2]}-01`)
    : monthPeriod.isValid()
      ? monthPeriod.startOf('month')
      : undefined;

  if (!start?.isValid()) {
    return {
      label: '',
      from: '',
      to: ''
    };
  }

  const end = start.endOf('month');
  return {
    label: `${periodCode} (${start.format('DD/MM/YYYY')} - ${end.format('DD/MM/YYYY')})`,
    from: start.format(FORMAT_DATE_API),
    to: end.format(FORMAT_DATE_API)
  };
};

const getCustomerIdForRequest = (meter: ManualReadingMeter) => {
  if (meter.customerId !== undefined && meter.customerId !== null) {
    return meter.customerId;
  }

  return undefined;
};

const getManualReadingStatus = (status?: string): ManualReadingStatus => {
  switch (status?.toUpperCase()) {
    case 'CONFIRMED':
    case 'DA_CHOT':
      return 'CONFIRMED';
    case 'SAVED':
    case 'COMPLETED':
    case 'ENTERED':
    case 'IMPORTED':
      return 'SAVED';
    case 'DRAFT':
      return 'DRAFT';
    case 'REJECTED':
      return 'REJECTED';
    default:
      return 'NOT_ENTERED';
  }
};

const buildReadingItems = (meter: ManualReadingMeter): ReadingItem[] =>
  meter.registers.map((register) => {
    const newIndex = toNumber(register.newIndex) || K_SIZE_0;
    const energyRaw = newIndex - register.oldIndex;

    return {
      tou: register.tou || register.id,
      oldIndex: register.oldIndex,
      newIndex,
      energyRaw,
      energyAdjusted: energyRaw * register.multiplier
    };
  });

const updateMeter = (
  meters: ManualReadingMeter[],
  meterId: string,
  updater: (meter: ManualReadingMeter) => ManualReadingMeter
) => meters.map((meter) => (meter.id === meterId ? updater(meter) : meter));

export const getMeterReadingMetrics = (meter?: ManualReadingMeter) => {
  if (!meter) {
    return {
      completedRegisters: K_SIZE_0,
      totalRawKwh: K_SIZE_0,
      totalAdjustedKwh: K_SIZE_0,
      effectiveIndex: K_SIZE_0,
      oldEffectiveIndex: K_SIZE_0,
      hasInvalidReading: false,
      canSave: false
    };
  }

  const registerMetrics = meter.registers.map((register) => {
    const rawKwh = getRegisterRawKwh(register);
    return {
      rawKwh,
      adjustedKwh: rawKwh === undefined ? undefined : rawKwh * register.multiplier,
      newIndex: toNumber(register.newIndex),
      valid: isRegisterValid(register)
    };
  });

  const completedRegisters = registerMetrics.filter(
    (metric) => metric.newIndex !== undefined
  ).length;
  const totalRawKwh = registerMetrics.reduce(
    (sum, metric) => sum + (metric.rawKwh && metric.rawKwh > K_SIZE_0 ? metric.rawKwh : K_SIZE_0),
    K_SIZE_0
  );
  const totalAdjustedKwh = registerMetrics.reduce(
    (sum, metric) =>
      sum + (metric.adjustedKwh && metric.adjustedKwh > K_SIZE_0 ? metric.adjustedKwh : K_SIZE_0),
    K_SIZE_0
  );
  const effectiveIndex = registerMetrics.reduce(
    (sum, metric) => sum + (metric.newIndex || K_SIZE_0),
    K_SIZE_0
  );
  const oldEffectiveIndex = meter.registers.reduce(
    (sum, register) => sum + register.oldIndex,
    K_SIZE_0
  );
  const hasInvalidReading = registerMetrics.some(
    (metric) => metric.newIndex !== undefined && !metric.valid
  );
  return {
    completedRegisters,
    totalRawKwh,
    totalAdjustedKwh,
    effectiveIndex,
    oldEffectiveIndex,
    hasInvalidReading,
    canSave: completedRegisters === meter.registers.length && !hasInvalidReading
  };
};

export default function useEvnReadingInput() {
  const isFeederScope = true;
  const objectUrlsRef = useRef<Set<string>>(new Set());
  const searchLookupRequestIdRef = useRef<number>(K_SIZE_0);
  const meterSearchRequestIdRef = useRef<number>(K_SIZE_0);
  const initialFilter = useMemo<ManualReadingFilter>(
    () => ({ ...DEFAULT_FILTER, searchBy: 'FEEDER', customerCode: '' }),
    []
  );
  const [filterDraft, setFilterDraft] = useState<ManualReadingFilter>(initialFilter);
  const [filterApplied, setFilterApplied] = useState<ManualReadingFilter>(initialFilter);
  const [meters, setMeters] = useState<ManualReadingMeter[]>([]);
  const [selectedMeterId, setSelectedMeterId] = useState<string>('');
  const [changedMeterIds, setChangedMeterIds] = useState<Set<string>>(new Set());
  const [loadingMeters, setLoadingMeters] = useState<boolean>(false);
  const [loadingDetail, setLoadingDetail] = useState<boolean>(false);
  const [savingConfirm, setSavingConfirm] = useState<boolean>(false);
  const [searchLookupOptions, setSearchLookupOptions] = useState<AppSelectOption[]>([]);
  const [searchLookupSearch, setSearchLookupSearch] = useState<string>('');
  const [searchLookupLoading, setSearchLookupLoading] = useState<boolean>(false);
  const [selectedFeeder, setSelectedFeeder] = useState<Meter>();
  const [activeBatchId, setActiveBatchId] = useState<number>();

  const filteredMeters = meters;
  const hasUnsyncedFilter = useMemo(
    () =>
      filterDraft.keyword !== filterApplied.keyword ||
      filterDraft.searchBy !== filterApplied.searchBy ||
      filterDraft.customerCode !== filterApplied.customerCode ||
      filterDraft.periodCode !== filterApplied.periodCode ||
      filterDraft.periodNo !== filterApplied.periodNo ||
      filterDraft.periodFrom !== filterApplied.periodFrom ||
      filterDraft.periodTo !== filterApplied.periodTo ||
      filterDraft.readingDate !== filterApplied.readingDate,
    [filterApplied, filterDraft]
  );

  const searchLookupField = useMemo(
    () =>
      isFeederScope
        ? { label: 'Lộ', placeholder: 'Chọn hoặc nhập mã lộ, tên lộ' }
        : getSearchLookupFieldMeta(filterDraft.searchBy),
    [filterDraft.searchBy, isFeederScope]
  );

  useEffect(() => {
    if (!isFeederScope || !filterApplied.customerCode) {
      setSelectedFeeder(undefined);
      return;
    }

    const selectedOption = searchLookupOptions.find(
      (option) => String(option.value) === filterApplied.customerCode
    );
    const feederFromLookup = selectedOption?.data as Meter | undefined;
    if (feederFromLookup?.meterCode) {
      setSelectedFeeder(feederFromLookup);
      return;
    }

    let isActive = true;
    const loadSelectedFeeder = async () => {
      const response = await meterServices.getMeterDetail({ meterId: filterApplied.customerCode });
      if (!isActive) return;

      setSelectedFeeder(normalizeMeterSearchItem(response?.data));
    };

    void loadSelectedFeeder();

    return () => {
      isActive = false;
    };
  }, [filterApplied.customerCode, isFeederScope, searchLookupOptions]);

  const fetchSearchLookupOptions = useCallback(
    async (searchBy: string, search = '') => {
      const requestId = searchLookupRequestIdRef.current + K_SIZE_1;
      searchLookupRequestIdRef.current = requestId;
      setSearchLookupLoading(true);

      if (isFeederScope || searchBy === 'METER_CODE') {
        const normalizedSearch = optionalValue(search);
        const lookupMeterTypes: string[] = isFeederScope
          ? [METER_TYPE.FEEDER, METER_TYPE.CONG_TO_TONG]
          : [METER_TYPE.CUSTOMER];
        const responses = await Promise.all(
          lookupMeterTypes.map((meterType) =>
            meterServices.getMeterSearchList({
              page: K_SIZE_0,
              size: DEFAULT_PAGE_SIZE,
              meterCodeContains: normalizedSearch,
              filter: normalizedSearch,
              meterType
            })
          )
        );

        if (requestId !== searchLookupRequestIdRef.current) return;
        setSearchLookupLoading(false);

        if (responses.every((response) => hasApiError(response) || !response.data)) {
          setSearchLookupOptions([]);
          return;
        }

        const meters = responses
          .flatMap((response) => response.data?.items || [])
          .map(normalizeMeterSearchItem)
          .filter((meter): meter is Meter =>
            Boolean(meter && (lookupMeterTypes.includes(meter.meterType || '') || !isFeederScope))
          );
        setSearchLookupOptions(
          isFeederScope
            ? meters.map((meter) => ({
                value: String(meter.id || meter.meterId),
                label: [meter.meterCode, meter.customerName].filter(Boolean).join(' - '),
                data: meter
              }))
            : buildMeterLookupOptions(meters)
        );
        return;
      }

      const normalizedSearch = optionalValue(search);
      const responses = normalizedSearch
        ? await Promise.all([
            customerServices.searchCustomer({
              page: K_SIZE_0,
              size: DEFAULT_PAGE_SIZE,
              customerCodeContains: normalizedSearch
            }),
            customerServices.searchCustomer({
              page: K_SIZE_0,
              size: DEFAULT_PAGE_SIZE,
              fullNameContains: normalizedSearch
            })
          ])
        : [
            await customerServices.searchCustomer({
              page: K_SIZE_0,
              size: DEFAULT_PAGE_SIZE
            })
          ];

      if (requestId !== searchLookupRequestIdRef.current) return;
      setSearchLookupLoading(false);

      if (responses.some((response) => hasApiError(response) || !response.data)) {
        setSearchLookupOptions([]);
        return;
      }

      setSearchLookupOptions(
        buildCustomerLookupOptions(responses.flatMap((response) => response.data?.items || []))
      );
    },
    [isFeederScope]
  );

  const debouncedFetchSearchLookupOptions = useMemo(
    () => debounce(fetchSearchLookupOptions, CONSTANTS.TIME_DEBOUNCE),
    [fetchSearchLookupOptions]
  );

  const createObjectUrl = useCallback((blob: Blob | File) => {
    const objectUrl = URL.createObjectURL(blob);
    objectUrlsRef.current.add(objectUrl);
    return objectUrl;
  }, []);

  const revokeObjectUrl = useCallback((objectUrl?: string) => {
    if (!objectUrl) return;
    URL.revokeObjectURL(objectUrl);
    objectUrlsRef.current.delete(objectUrl);
  }, []);

  useEffect(
    () => () => {
      objectUrlsRef.current.forEach((objectUrl) => URL.revokeObjectURL(objectUrl));
      objectUrlsRef.current.clear();
    },
    []
  );

  useEffect(
    () => () => {
      debouncedFetchSearchLookupOptions.cancel();
    },
    [debouncedFetchSearchLookupOptions]
  );

  const selectedMeter = useMemo(
    () =>
      selectedMeterId ? filteredMeters.find((meter) => meter.id === selectedMeterId) : undefined,
    [filteredMeters, selectedMeterId]
  );

  const selectedMeterMetrics = useMemo(
    () => getMeterReadingMetrics(selectedMeter),
    [selectedMeter]
  );

  const periodInfo = useMemo(() => {
    const range = getPeriodDateRange(filterApplied.periodCode || DEFAULT_FILTER.periodCode);
    const from = dayjs(filterApplied.periodFrom, FORMAT_DATE_API, true);
    const to = dayjs(filterApplied.periodTo, FORMAT_DATE_API, true);
    const readingDate = dayjs(filterApplied.readingDate, FORMAT_DATE_API);

    return {
      ...range,
      from: from.isValid() ? from.format(FORMAT_DATE_API) : range.from,
      to: to.isValid() ? to.format(FORMAT_DATE_API) : range.to,
      periodNo: filterApplied.periodNo,
      readingDate: readingDate.isValid() ? readingDate.format('DD/MM/YYYY') : ''
    };
  }, [
    filterApplied.periodCode,
    filterApplied.periodFrom,
    filterApplied.periodTo,
    filterApplied.periodNo,
    filterApplied.readingDate
  ]);

  const loadPhotoPreviews = useCallback(
    async (photos: ReadingPhoto[]): Promise<ManualReadingUploadedPhoto[]> => {
      const previewPhotos = await Promise.all(
        photos.map(async (photo) => {
          if (!photo.id) return photo;

          const response = await manualMeterReadingServices.viewReadingPhoto(photo.id);
          if (!response?.data) return photo;

          return {
            ...photo,
            previewUrl: createObjectUrl(response.data)
          };
        })
      );

      return previewPhotos;
    },
    [createObjectUrl]
  );

  const fetchPreparedRows = useCallback(
    async (meter: ManualReadingMeter, appliedFilter: ManualReadingFilter) => {
      const response = await manualMeterReadingServices.prepareReadingPeriod({
        meterNumber: meter.meterCode,
        periodCode: appliedFilter.periodCode,
        periodNo: Number(appliedFilter.periodNo),
        periodFrom: appliedFilter.periodFrom,
        readingDate: appliedFilter.readingDate
      });
      return hasApiError(response) ? undefined : response.data?.rows;
    },
    []
  );

  const fetchMeterPeriod = useCallback(
    async (meter: ManualReadingMeter, appliedFilter: ManualReadingFilter) => {
      if (isFeederScope) return;
      if (!meter.meterCode || !appliedFilter.periodCode) return;

      setLoadingDetail(true);
      const searchResponse = await manualMeterReadingServices.searchReadingPeriods({
        page: K_SIZE_0,
        size: DEFAULT_PAGE_SIZE,
        typeInput: '1',
        periodNo: appliedFilter.periodNo,
        meterNumber: meter.meterCode,
        // Mọi nguồn nhập (tay, đo xa, theo lộ): mỗi công tơ chỉ có 1 kỳ / mã kỳ. Lọc riêng kỳ nhập
        // tay thì kỳ đo xa bị bỏ sót → lưu sẽ gọi tạo mới và trùng kỳ (uq_meter_period).
        periodCode: appliedFilter.periodCode
      });

      if (hasApiError(searchResponse)) {
        setLoadingDetail(false);
        showToast({
          type: TYPE_TOAST.ERROR,
          content: getErrorMessage(searchResponse, 'Tải kỳ ghi chỉ số thất bại')
        });
        return;
      }

      const period = searchResponse.data?.items?.[K_SIZE_0];
      if (!period?.id) {
        const preparedRows = await fetchPreparedRows(meter, appliedFilter);
        setMeters((prev) =>
          updateMeter(prev, meter.id, (item) => mapPreparedToNewPeriodMeter(item, preparedRows))
        );
        setLoadingDetail(false);
        return;
      }

      const detailResponse = await manualMeterReadingServices.getReadingPeriod({ id: period.id });
      const photoResponse = await manualMeterReadingServices.listReadingPhotos({
        periodId: period.id
      });

      const photos =
        !hasApiError(photoResponse) && Array.isArray(photoResponse.data)
          ? await loadPhotoPreviews(photoResponse.data)
          : undefined;
      const detail =
        !hasApiError(detailResponse) && detailResponse.data
          ? detailResponse.data
          : { period, readings: [] };

      setMeters((prev) =>
        updateMeter(prev, meter.id, (item) => mapPeriodDetailToMeter(item, detail, photos))
      );
      setLoadingDetail(false);
    },
    [fetchPreparedRows, isFeederScope, loadPhotoPreviews]
  );

  const fetchMeterStatuses = useCallback(
    async (meterList: ManualReadingMeter[], appliedFilter: ManualReadingFilter) => {
      const response = await manualMeterReadingServices.searchReadingPeriods({
        page: K_SIZE_0,
        size: DEFAULT_PAGE_SIZE,
        customerId: appliedFilter.customerCode,
        typeInput: '1',
        periodCode: appliedFilter.periodCode,
        periodNo: appliedFilter.periodNo
      });
      if (hasApiError(response)) return meterList;

      const statusByMeterNumber = new Map(
        (response.data?.items || [])
          .filter((period) => Boolean(period.meterNumber))
          .map((period) => [period.meterNumber, getManualReadingStatus(period.status)])
      );

      return meterList.map((meter) => ({
        ...meter,
        status: statusByMeterNumber.get(meter.meterCode) || 'NOT_ENTERED'
      }));
    },
    []
  );

  const fetchMeters = useCallback(
    async (nextFilter: ManualReadingFilter) => {
      const requestId = meterSearchRequestIdRef.current + K_SIZE_1;
      meterSearchRequestIdRef.current = requestId;
      setChangedMeterIds(new Set());
      setLoadingMeters(true);
      setActiveBatchId(undefined);
      if (!nextFilter.customerCode) {
        setMeters([]);
        setSelectedMeterId('');
        setSelectedFeeder(undefined);
        setLoadingMeters(false);
        return;
      }
      const keyword = optionalValue(nextFilter.keyword);
      const searchValue = optionalValue(nextFilter.customerCode) || keyword || '';
      let batchId: number | undefined;
      const batchSearchResponse = await evnReadingBatchServices.search({
        page: K_SIZE_0,
        size: DEFAULT_PAGE_SIZE,
        masterMeterId: searchValue,
        periodCode: nextFilter.periodCode
      });
      if (requestId !== meterSearchRequestIdRef.current) return;
      if (hasApiError(batchSearchResponse)) {
        setLoadingMeters(false);
        setMeters([]);
        showToast({
          type: TYPE_TOAST.ERROR,
          content: getErrorMessage(batchSearchResponse, 'Tìm lộ theo kỳ ghi thất bại')
        });
        return;
      }
      batchId = batchSearchResponse.data?.items?.[0]?.id;
      if (!batchId) {
        const createResponse = await evnReadingBatchServices.create({
          masterMeterId: searchValue,
          readingDate: nextFilter.readingDate,
          periodCode: nextFilter.periodCode,
          periodNo: Number(nextFilter.periodNo),
          periodFrom: nextFilter.periodFrom,
          periodTo: nextFilter.periodTo
        });
        if (requestId !== meterSearchRequestIdRef.current) return;
        batchId = createResponse.data?.id;
        if (hasApiError(createResponse) || !batchId) {
          setLoadingMeters(false);
          setMeters([]);
          showToast({
            type: TYPE_TOAST.ERROR,
            content: getErrorMessage(createResponse, 'Không tạo được kỳ nhập chỉ số cho lộ')
          });
          return;
        }
      }
      setActiveBatchId(batchId);
      const response = isFeederScope
        ? await evnReadingBatchServices.detailForInput({ id: batchId })
        : await manualMeterReadingServices.searchMetersForReading({
            page: K_SIZE_0,
            size: DEFAULT_PAGE_SIZE,
            ...getSearchMeterParamsByField(nextFilter.searchBy, searchValue)
          });
      if (requestId !== meterSearchRequestIdRef.current) return;

      if (hasApiError(response) || !response.data) {
        setLoadingMeters(false);
        setMeters([]);
        setSelectedMeterId('');
        showToast({
          type: TYPE_TOAST.ERROR,
          content: getErrorMessage(response, 'Tải danh sách công tơ thất bại')
        });
        return;
      }

      if (isFeederScope) {
        const detail = response.data as any;
        const feeder = {
          id: String(detail.masterMeterId || ''),
          meterId: String(detail.masterMeterId || ''),
          meterCode: detail.feederCode || '',
          customerName: detail.feederName || ''
        } as Meter;
        setSelectedFeeder(feeder);
        setSearchLookupOptions([
          {
            value: String(detail.masterMeterId || ''),
            label: `${detail.feederCode || ''} - ${detail.feederName || ''}`,
            data: feeder
          }
        ]);
        if (detail.periodCode) {
          const from =
            detail.periodFrom ||
            dayjs(detail.periodCode, 'MM/YYYY').startOf('month').format(FORMAT_DATE_API);
          const to =
            detail.periodTo ||
            dayjs(detail.periodCode, 'MM/YYYY').endOf('month').format(FORMAT_DATE_API);
          const next = {
            ...nextFilter,
            customerCode: String(detail.masterMeterId || ''),
            periodCode: detail.periodCode,
            periodNo: String(detail.periodNo || 1),
            periodFrom: from,
            periodTo: to,
            readingDate: detail.readingDate
              ? dayjs(detail.readingDate, ['DD-MM-YYYY', FORMAT_DATE_API]).format(FORMAT_DATE_API)
              : nextFilter.readingDate
          };
          setFilterDraft(next);
          setFilterApplied(next);
        }
        const mapped = await Promise.all(
          (detail.meters || []).map(async (row: any) => {
            const photoResponse = await evnReadingBatchServices.listBatchPhotos({
              batchId: batchId as number,
              meterNumber: row.meterNumber
            });
            const meter = mapMeterSearchRowToManualMeter({
              meterId: row.meterNumber,
              meterCode: row.meterNumber,
              customerId: 0,
              customerCode: row.customerCode,
              customerName: row.customerName,
              multiplier: row.multiplier,
              meterType: 'CONG_TO_TONG'
            });
            return {
              ...meter,
              id: row.meterNumber,
              address: row.address || '',
              periodId: row.periodId,
              status: row.readings?.length ? 'SAVED' : 'NOT_ENTERED',
              registers: (row.readings?.length
                ? row.readings
                : buildDefaultRegisters(meter.multiplier)
              ).map((r: any) => ({
                id: r.tou,
                tou: r.tou,
                label: getTouLabel(r.tou),
                oldIndex: Number(r.oldIndex || 0),
                newIndex: r.newIndex == null ? '' : String(r.newIndex),
                multiplier: meter.multiplier
              })),
              reactiveIndex: row.reactiveIndex == null ? '' : String(row.reactiveIndex),
              uploadedPhotos: (!hasApiError(photoResponse) && Array.isArray(photoResponse.data)
                ? photoResponse.data
                : []) as any
            };
          })
        );
        setMeters(mapped);
        setSelectedMeterId(mapped[0]?.id || '');
        setLoadingMeters(false);
        return;
      }
      const rows = (response.data as any)?.items || [];
      const nextMeters = await fetchMeterStatuses(
        rows.map(mapMeterSearchRowToManualMeter),
        nextFilter
      );
      if (requestId !== meterSearchRequestIdRef.current) return;
      setLoadingMeters(false);
      setMeters(nextMeters);

      const firstMeter = nextMeters[K_SIZE_0];
      setSelectedMeterId(firstMeter?.id || '');
      if (firstMeter) {
        await fetchMeterPeriod(firstMeter, nextFilter);
      }
    },
    [fetchMeterPeriod, fetchMeterStatuses, isFeederScope]
  );

  useEffect(() => {
    void fetchMeters(initialFilter);
  }, [fetchMeters, initialFilter]);

  const onSearchLookupOptions = useCallback(
    (search: string) => {
      setSearchLookupSearch(search);
      debouncedFetchSearchLookupOptions(isFeederScope ? 'FEEDER' : filterDraft.searchBy, search);
    },
    [debouncedFetchSearchLookupOptions, filterDraft.searchBy, isFeederScope]
  );

  const onOpenSearchLookupDropdown = useCallback(
    (open?: boolean) => {
      if (open && !searchLookupOptions.length && !searchLookupLoading) {
        fetchSearchLookupOptions(
          isFeederScope ? 'FEEDER' : filterDraft.searchBy,
          searchLookupSearch
        );
      }
    },
    [
      fetchSearchLookupOptions,
      filterDraft.searchBy,
      isFeederScope,
      searchLookupLoading,
      searchLookupOptions.length,
      searchLookupSearch
    ]
  );

  // Đổi kỳ: tải lại trạng thái các công tơ đang hiển thị + dữ liệu công tơ đang chọn theo kỳ mới
  // (không bắt bấm Tìm kiếm — trước đây chọn công tơ vẫn ra dữ liệu của kỳ cũ).
  const reloadForPeriod = useCallback(
    async (nextFilter: ManualReadingFilter) => {
      if (!meters.length) return;
      const requestId = meterSearchRequestIdRef.current + K_SIZE_1;
      meterSearchRequestIdRef.current = requestId;
      setChangedMeterIds(new Set());
      setLoadingMeters(true);
      const nextMeters = await fetchMeterStatuses(meters, nextFilter);
      if (requestId !== meterSearchRequestIdRef.current) return;
      setLoadingMeters(false);
      setMeters(nextMeters);
      const current =
        nextMeters.find((meter) => meter.id === selectedMeterId) || nextMeters[K_SIZE_0];
      setSelectedMeterId(current?.id || '');
      if (current) {
        await fetchMeterPeriod(current, nextFilter);
      }
    },
    [fetchMeterPeriod, fetchMeterStatuses, meters, selectedMeterId]
  );

  const onChangeFilter = useCallback(
    (key: keyof ManualReadingFilter, value: string) => {
      // Kỳ / khoảng ngày / ngày ghi áp dụng ngay (giữ nguyên bộ lọc khách hàng đã tìm).
      if (
        key === 'periodCode' ||
        key === 'periodNo' ||
        key === 'periodFrom' ||
        key === 'periodTo' ||
        key === 'readingDate'
      ) {
        if (filterDraft[key] === value && filterApplied[key] === value) return;
        const nextApplied =
          key === 'periodCode'
            ? {
                ...filterApplied,
                periodCode: value,
                periodFrom: getPeriodDateRange(value).from,
                periodTo: getPeriodDateRange(value).to
              }
            : { ...filterApplied, [key]: value };
        const apply = () => {
          setFilterDraft((prev) =>
            key === 'periodCode'
              ? {
                  ...prev,
                  periodCode: value,
                  periodFrom: nextApplied.periodFrom,
                  periodTo: nextApplied.periodTo
                }
              : { ...prev, [key]: value }
          );
          setFilterApplied(nextApplied);
          if (key !== 'readingDate') {
            void reloadForPeriod(nextApplied);
          }
        };
        // Đổi kỳ khi đã có danh sách công tơ: xác nhận trước khi tải dữ liệu kỳ mới; Hủy thì ô kỳ
        // giữ nguyên kỳ cũ (giá trị ô bám theo filterDraft chưa đổi).
        if (key !== 'periodCode' || !meters.length) {
          apply();
          return;
        }
        const unsaved = changedMeterIds.size;
        showDialog({
          title: 'Đổi kỳ ghi chỉ số',
          content: unsaved
            ? `Có ${unsaved} công tơ đã sửa chưa lưu ở kỳ ${filterApplied.periodCode}. Thay đổi thông tin kỳ sẽ bỏ các thay đổi này và tải lại dữ liệu. Bạn có muốn tiếp tục?`
            : `Tải lại dữ liệu chỉ số theo thông tin kỳ đã chọn cho các công tơ đang hiển thị?`,
          type: TYPE_MESSAGE.CONFIRM,
          disableTouchOutSide: true,
          actions: [
            { title: 'Đồng ý', type: TYPE_ACTION.PRIMARY, onPress: apply },
            { title: 'Hủy', type: TYPE_ACTION.SECONDARY }
          ]
        });
        return;
      }

      const clearStaleMeterData = () => {
        meterSearchRequestIdRef.current += K_SIZE_1;
        setSelectedMeterId('');
        setLoadingDetail(false);
      };

      if (key === 'searchBy') {
        searchLookupRequestIdRef.current += K_SIZE_1;
        debouncedFetchSearchLookupOptions.cancel();
        setSearchLookupSearch('');
        setSearchLookupOptions([]);
        setSearchLookupLoading(false);
        if (filterDraft.searchBy === value && !filterDraft.customerCode) return;
        clearStaleMeterData();
        setFilterDraft((prev) => ({ ...prev, searchBy: value, customerCode: '' }));
        return;
      }

      if (filterDraft[key] === value) return;
      clearStaleMeterData();
      setFilterDraft((prev) => ({ ...prev, [key]: value }));
    },
    [
      changedMeterIds,
      debouncedFetchSearchLookupOptions,
      filterApplied,
      filterDraft,
      meters.length,
      reloadForPeriod
    ]
  );

  const onApplyFilter = useCallback(async () => {
    setFilterApplied(filterDraft);
    await fetchMeters(filterDraft);
  }, [fetchMeters, filterDraft]);

  const onResetFilter = useCallback(async () => {
    searchLookupRequestIdRef.current += K_SIZE_1;
    debouncedFetchSearchLookupOptions.cancel();
    setSearchLookupSearch('');
    setSearchLookupOptions([]);
    setSearchLookupLoading(false);
    setFilterDraft(initialFilter);
    setFilterApplied(initialFilter);
    await fetchMeters(initialFilter);
  }, [debouncedFetchSearchLookupOptions, fetchMeters, initialFilter]);

  const onSelectMeter = useCallback(
    (meterId: string) => {
      setSelectedMeterId(meterId);
      const meter = meters.find((item) => item.id === meterId);
      if (meter) {
        fetchMeterPeriod(meter, filterApplied);
      }
    },
    [fetchMeterPeriod, filterApplied, meters]
  );

  const onChangeRegister = useCallback((meterId: string, registerId: string, value: string) => {
    setChangedMeterIds((previous) => new Set(previous).add(meterId));
    setMeters((prev) =>
      updateMeter(prev, meterId, (meter) => ({
        ...meter,
        status: meter.status === 'SAVED' || meter.status === 'CONFIRMED' ? 'DRAFT' : meter.status,
        registers: meter.registers.map((register) =>
          register.id === registerId ? { ...register, newIndex: value } : register
        )
      }))
    );
  }, []);

  const onChangeReactiveIndex = useCallback((meterId: string, value: string) => {
    setChangedMeterIds((previous) => new Set(previous).add(meterId));
    setMeters((prev) =>
      updateMeter(prev, meterId, (meter) => ({
        ...meter,
        status: meter.status === 'SAVED' || meter.status === 'CONFIRMED' ? 'DRAFT' : meter.status,
        reactiveIndex: value
      }))
    );
  }, []);

  const onChangeReactiveUnitPrice = useCallback((meterId: string, value: string) => {
    setChangedMeterIds((previous) => new Set(previous).add(meterId));
    setMeters((prev) =>
      updateMeter(prev, meterId, (meter) => ({
        ...meter,
        status: meter.status === 'SAVED' || meter.status === 'CONFIRMED' ? 'DRAFT' : meter.status,
        reactiveUnitPrice: value
      }))
    );
  }, []);

  const onChangeNote = useCallback((meterId: string, value: string) => {
    setChangedMeterIds((previous) => new Set(previous).add(meterId));
    setMeters((prev) =>
      updateMeter(prev, meterId, (meter) => ({
        ...meter,
        status: meter.status === 'SAVED' || meter.status === 'CONFIRMED' ? 'DRAFT' : meter.status,
        note: value
      }))
    );
  }, []);

  const onSelectPhoto = useCallback(
    (meterId: string, file: File) => {
      if (!isValidUploadFileSize(file)) {
        showToast({
          type: TYPE_TOAST.ERROR,
          content: getUploadFileSizeError('ảnh chụp công tơ')
        });
        return;
      }

      if (!['image/jpeg', 'image/png'].includes(file.type)) {
        showToast({
          type: TYPE_TOAST.ERROR,
          content: 'Vui lòng chọn ảnh JPG hoặc PNG'
        });
        return;
      }

      const meter = meters.find((item) => item.id === meterId);
      const photoCount =
        (meter?.uploadedPhotos.length || K_SIZE_0) + (meter?.pendingPhotos.length || K_SIZE_0);
      if (photoCount >= MAX_READING_PHOTOS) {
        showToast({
          type: TYPE_TOAST.ERROR,
          content: `Chỉ được upload tối đa ${MAX_READING_PHOTOS} ảnh công tơ`
        });
        return;
      }

      const previewUrl = createObjectUrl(file);
      const pendingPhoto: ManualReadingPendingPhoto = {
        uid: `${file.name}-${file.lastModified}-${Date.now()}`,
        name: file.name,
        file,
        previewUrl
      };

      setMeters((prev) =>
        updateMeter(prev, meterId, (item) => ({
          ...item,
          status: item.status === 'SAVED' || item.status === 'CONFIRMED' ? 'DRAFT' : item.status,
          pendingPhotos: [...item.pendingPhotos, pendingPhoto]
        }))
      );
      setChangedMeterIds((previous) => new Set(previous).add(meterId));
      showToast({ type: TYPE_TOAST.SUCCESS, content: 'Đã chọn ảnh công tơ' });
    },
    [createObjectUrl, meters]
  );

  const onRemovePendingPhoto = useCallback(
    (meterId: string, uid: string) => {
      const meter = meters.find((item) => item.id === meterId);
      const pendingPhoto = meter?.pendingPhotos.find((photo) => photo.uid === uid);
      revokeObjectUrl(pendingPhoto?.previewUrl);

      setMeters((prev) =>
        updateMeter(prev, meterId, (item) => ({
          ...item,
          pendingPhotos: item.pendingPhotos.filter((photo) => photo.uid !== uid)
        }))
      );
      setChangedMeterIds((previous) => new Set(previous).add(meterId));
    },
    [meters, revokeObjectUrl]
  );

  const onRemoveUploadedPhoto = useCallback(
    async (meterId: string, id: number) => {
      const meter = meters.find((item) => item.id === meterId);
      const uploadedPhoto = meter?.uploadedPhotos.find((photo) => photo.id === id);
      const response = await evnReadingBatchServices.deleteBatchPhoto({ id });
      if (hasApiError(response)) {
        showToast({
          type: TYPE_TOAST.ERROR,
          content: getErrorMessage(response, 'Xóa ảnh công tơ thất bại')
        });
        return;
      }

      revokeObjectUrl(uploadedPhoto?.previewUrl);
      setMeters((prev) =>
        updateMeter(prev, meterId, (item) => ({
          ...item,
          uploadedPhotos: item.uploadedPhotos.filter((photo) => photo.id !== id)
        }))
      );
    },
    [meters, revokeObjectUrl]
  );

  const onClearSelectedMeter = useCallback(() => {
    if (!selectedMeter) return;

    selectedMeter.pendingPhotos.forEach((photo) => revokeObjectUrl(photo.previewUrl));
    setMeters((prev) =>
      updateMeter(prev, selectedMeter.id, (meter) => ({
        ...meter,
        status: 'NOT_ENTERED',
        registers: meter.registers.map((register) => ({ ...register, newIndex: '' })),
        reactiveIndex: '',
        reactiveUnitPrice: '',
        note: '',
        pendingPhotos: []
      }))
    );
    setChangedMeterIds((previous) => new Set(previous).add(selectedMeter.id));
  }, [revokeObjectUrl, selectedMeter]);

  const uploadPendingPhoto = useCallback(async (meter: ManualReadingMeter, periodId: number) => {
    if (!meter.pendingPhotos.length) return meter;

    const uploadedPhotos = [...meter.uploadedPhotos];
    const failedPendingPhotos: ManualReadingPendingPhoto[] = [];

    for (const pendingPhoto of meter.pendingPhotos) {
      const response = await manualMeterReadingServices.uploadReadingPhoto({
        periodId,
        file: pendingPhoto.file
      });

      if (hasApiError(response) || !response.data) {
        failedPendingPhotos.push(pendingPhoto);
        continue;
      }

      uploadedPhotos.push({
        ...response.data,
        previewUrl: pendingPhoto.previewUrl
      });
    }

    if (failedPendingPhotos.length) {
      showToast({
        type: TYPE_TOAST.WARNING,
        content: `Đã upload ${meter.pendingPhotos.length - failedPendingPhotos.length}/${
          meter.pendingPhotos.length
        } ảnh công tơ`
      });
    }

    return {
      ...meter,
      uploadedPhotos,
      pendingPhotos: failedPendingPhotos
    };
  }, []);

  const saveMeterToServer = useCallback(
    async (meter: ManualReadingMeter, saveMode: ReadingPeriodSaveMode, showSuccess = true) => {
      if (hasUnsyncedFilter) {
        showToast({
          type: TYPE_TOAST.ERROR,
          content: 'Bộ lọc đã thay đổi. Vui lòng tìm kiếm lại trước khi lưu'
        });
        return false;
      }

      const metrics = getMeterReadingMetrics(meter);
      if (!metrics.canSave) {
        showToast({
          type: TYPE_TOAST.ERROR,
          content: 'Vui lòng nhập đủ chỉ số mới và đảm bảo chỉ số mới không nhỏ hơn chỉ số cũ'
        });
        return false;
      }

      const periodFrom = dayjs(filterApplied.periodFrom, FORMAT_DATE_API, true);
      const periodTo = dayjs(filterApplied.periodTo, FORMAT_DATE_API, true);
      const selectedPeriodRange = getPeriodDateRange(filterApplied.periodCode);
      const selectedPeriodStart = dayjs(selectedPeriodRange.from, FORMAT_DATE_API, true);
      const selectedPeriodEnd = dayjs(selectedPeriodRange.to, FORMAT_DATE_API, true);
      if (
        !periodInfo.from ||
        !periodInfo.to ||
        !filterApplied.readingDate ||
        !periodFrom.isValid() ||
        !periodTo.isValid() ||
        !periodTo.isAfter(periodFrom, 'day') ||
        periodFrom.isBefore(selectedPeriodStart, 'day') ||
        periodTo.isAfter(selectedPeriodEnd, 'day')
      ) {
        showToast({
          type: TYPE_TOAST.ERROR,
          content: 'Vui lòng chọn khoảng ngày hợp lệ trong kỳ ghi chỉ số'
        });
        return false;
      }

      const customerId = getCustomerIdForRequest(meter);
      if (customerId === undefined) {
        showToast({
          type: TYPE_TOAST.ERROR,
          content: 'Không xác định được khách hàng của công tơ'
        });
        return false;
      }

      const readings = buildReadingItems(meter);
      const reactiveEnergyIndex = toNumber(meter.reactiveIndex);
      let savedMeter: ManualReadingMeter | undefined;

      if (isFeederScope) {
        if (!activeBatchId) {
          showToast({
            type: TYPE_TOAST.ERROR,
            content: 'Chọn lộ và tìm kiếm kỳ ghi chỉ số trước khi lưu'
          });
          return false;
        }
        if (meter.pendingPhotos.length) {
          const uploaded = [...meter.uploadedPhotos];
          const failed: ManualReadingPendingPhoto[] = [];
          for (const photo of meter.pendingPhotos) {
            const photoResponse = await evnReadingBatchServices.uploadBatchPhoto({
              batchId: activeBatchId,
              meterNumber: meter.meterCode,
              file: photo.file
            });
            if (hasApiError(photoResponse) || !photoResponse?.data) failed.push(photo);
            else
              uploaded.push({
                ...photoResponse.data,
                previewUrl: photo.previewUrl
              } as ManualReadingUploadedPhoto);
          }
          meter = { ...meter, uploadedPhotos: uploaded, pendingPhotos: failed };
          if (failed.length)
            showToast({
              type: TYPE_TOAST.WARNING,
              content: `Không tải được ${failed.length} ảnh công tơ`
            });
        }
        const batchResponse = await evnReadingBatchServices.saveReadings({
          id: activeBatchId,
          meters: [
            {
              meterNumber: meter.meterCode,
              activeIndex: meter.registers.reduce(
                (sum, register) => sum + (toNumber(register.newIndex) || 0),
                0
              ),
              reactiveIndex: reactiveEnergyIndex,
              readings: readings.map(({ tou, oldIndex, newIndex }) => ({ tou, oldIndex, newIndex }))
            }
          ],
          note: optionalValue(meter.note)
        });
        if (hasApiError(batchResponse) || !batchResponse.data) {
          showToast({
            type: TYPE_TOAST.ERROR,
            content: getErrorMessage(batchResponse, 'Lưu chỉ số theo lộ thất bại')
          });
          return false;
        }
        savedMeter = { ...meter, status: saveMode === 'DRAFT' ? 'DRAFT' : 'SAVED' };
        setMeters((prev) => updateMeter(prev, meter.id, () => savedMeter as ManualReadingMeter));
        if (showSuccess)
          showToast({ type: TYPE_TOAST.SUCCESS, content: 'Đã lưu chỉ số công tơ theo lộ' });
        return true;
      }

      if (meter.periodId) {
        const response = await manualMeterReadingServices.updateReadingPeriod({
          id: meter.periodId,
          saveMode,
          periodCode: filterApplied.periodCode,
          periodNo: Number(filterApplied.periodNo),
          periodFrom: periodInfo.from,
          periodTo: periodInfo.to,
          readingDate: filterApplied.readingDate,
          readings,
          reactiveEnergyIndex,
          note: optionalValue(meter.note)
        });

        if (hasApiError(response) || !response.data) {
          showToast({
            type: TYPE_TOAST.ERROR,
            content: getErrorMessage(response, 'Cập nhật chỉ số công tơ thất bại')
          });
          return false;
        }

        savedMeter = mapPeriodDetailToMeter(meter, response.data);
      } else {
        const response = await manualMeterReadingServices.createReadingPeriod({
          meterNumber: meter.meterCode,
          customerId,
          periodCode: filterApplied.periodCode,
          periodNo: Number(filterApplied.periodNo),
          periodFrom: periodInfo.from,
          periodTo: periodInfo.to,
          readingDate: filterApplied.readingDate,
          saveMode,
          readings,
          reactiveEnergyIndex,
          note: optionalValue(meter.note)
        });

        if (hasApiError(response) || !response.data?.period) {
          showToast({
            type: TYPE_TOAST.ERROR,
            content: getErrorMessage(response, 'Lưu chỉ số công tơ thất bại')
          });
          return false;
        }

        savedMeter = mapPeriodDetailToMeter(meter, {
          period: response.data.period,
          readings: response.data.readings
        });
      }

      if (savedMeter.periodId) {
        savedMeter = await uploadPendingPhoto(savedMeter, savedMeter.periodId);
      }

      setMeters((prev) => updateMeter(prev, meter.id, () => savedMeter as ManualReadingMeter));

      if (showSuccess) {
        showToast({
          type: TYPE_TOAST.SUCCESS,
          content: saveMode === 'DRAFT' ? 'Đã lưu nháp chỉ số công tơ' : 'Đã lưu chỉ số công tơ'
        });
      }

      return true;
    },
    [
      filterApplied.periodCode,
      filterApplied.periodNo,
      filterApplied.periodFrom,
      filterApplied.periodTo,
      filterApplied.readingDate,
      hasUnsyncedFilter,
      periodInfo.from,
      periodInfo.to,
      uploadPendingPhoto,
      isFeederScope,
      activeBatchId
    ]
  );

  const saveSelectedChangedMeter = useCallback(
    async (saveMode: ReadingPeriodSaveMode) => {
      if (hasUnsyncedFilter) {
        showToast({
          type: TYPE_TOAST.ERROR,
          content: 'Bộ lọc đã thay đổi. Vui lòng tìm kiếm lại trước khi lưu'
        });
        return false;
      }

      const meter = meters.find((item) => item.id === selectedMeterId);
      if (!meter) {
        showToast({ type: TYPE_TOAST.ERROR, content: 'Vui lòng chọn công tơ cần lưu' });
        return false;
      }

      if (!changedMeterIds.has(meter.id) && !(saveMode === 'SAVED' && meter.status === 'DRAFT')) {
        showToast({ type: TYPE_TOAST.WARNING, content: 'Công tơ chưa có thay đổi để lưu' });
        return false;
      }

      const saved = await saveMeterToServer(meter, saveMode);
      if (saved) {
        setChangedMeterIds((previous) => {
          const next = new Set(previous);
          next.delete(meter.id);
          return next;
        });
      }
      return saved;
    },
    [changedMeterIds, hasUnsyncedFilter, meters, saveMeterToServer, selectedMeterId]
  );

  const onSave = useCallback(
    (saveMode: ReadingPeriodSaveMode) => {
      showDialog({
        title: isFeederScope
          ? 'Lưu chỉ số theo lộ'
          : saveMode === 'DRAFT'
            ? 'Lưu nháp chỉ số'
            : 'Xác nhận và Lưu',
        content: isFeederScope
          ? 'Bạn có chắc chắn muốn lưu chỉ số công tơ cho lộ này?'
          : saveMode === 'DRAFT'
            ? 'Bạn có chắc chắn muốn lưu nháp chỉ số công tơ này?'
            : 'Bạn có chắc chắn muốn xác nhận và lưu chỉ số công tơ này?',
        type: TYPE_MESSAGE.CONFIRM,
        disableTouchOutSide: true,
        actions: [
          {
            title: isFeederScope
              ? 'Lưu chỉ số'
              : saveMode === 'DRAFT'
                ? 'Lưu nháp'
                : 'Xác nhận và Lưu',
            type: TYPE_ACTION.PRIMARY,
            stopHide: true,
            onPress: async () => {
              setSavingConfirm(true);
              try {
                const saved = await saveSelectedChangedMeter(saveMode);
                if (saved) hideDialog();
              } finally {
                setSavingConfirm(false);
              }
            }
          },
          { title: 'Hủy', type: TYPE_ACTION.SECONDARY }
        ]
      });
    },
    [isFeederScope, saveSelectedChangedMeter]
  );

  const onSelectMeterWithUnsavedCheck = useCallback(
    (meterId: string) => {
      if (meterId === selectedMeterId) return;

      const currentMeter = meters.find((meter) => meter.id === selectedMeterId);
      if (!currentMeter || !changedMeterIds.has(currentMeter.id)) {
        onSelectMeter(meterId);
        return;
      }

      showDialog({
        title: 'Dữ liệu chưa được lưu',
        content: `Công tơ ${currentMeter.meterCode} có thay đổi chưa được lưu. Bạn có muốn lưu nháp không?`,
        type: TYPE_MESSAGE.CONFIRM,
        disableTouchOutSide: true,
        actions: [
          {
            title: 'Lưu nháp',
            type: TYPE_ACTION.PRIMARY,
            stopHide: true,
            onPress: async () => {
              setSavingConfirm(true);
              const saved = await saveSelectedChangedMeter('DRAFT');
              setSavingConfirm(false);
              if (saved) {
                hideDialog();
                onSelectMeter(meterId);
              }
            }
          },
          {
            title: 'Không lưu',
            type: TYPE_ACTION.SECONDARY,
            stopHide: true,
            onPress: async () => {
              currentMeter.pendingPhotos.forEach((photo) => revokeObjectUrl(photo.previewUrl));
              setChangedMeterIds((previous) => {
                const next = new Set(previous);
                next.delete(currentMeter.id);
                return next;
              });
              setMeters((previous) =>
                updateMeter(previous, currentMeter.id, (meter) => ({
                  ...meter,
                  pendingPhotos: []
                }))
              );
              await fetchMeterPeriod(currentMeter, filterApplied);
              hideDialog();
              onSelectMeter(meterId);
            }
          },
          { title: 'Hủy', type: TYPE_ACTION.LINK }
        ]
      });
    },
    [
      changedMeterIds,
      fetchMeterPeriod,
      filterApplied,
      meters,
      onSelectMeter,
      revokeObjectUrl,
      saveSelectedChangedMeter,
      selectedMeterId
    ]
  );

  return {
    filterDraft,
    filterApplied,
    filteredMeters,
    selectedMeter,
    selectedMeterId,
    selectedMeterMetrics,
    periodInfo,
    searchByOptions: isFeederScope ? [{ value: 'FEEDER', label: 'Lộ' }] : SEARCH_BY_OPTIONS,
    searchLookupField,
    searchLookupOptions,
    searchLookupSearch,
    searchLookupLoading,
    selectedFeederCode: selectedFeeder?.meterCode || '',
    selectedFeederName: selectedFeeder?.customerName || '',
    periodOptions: PERIOD_OPTIONS,
    periodNoOptions: PERIOD_NO_OPTIONS,
    maxPhotoCount: MAX_READING_PHOTOS,
    hasUnsyncedFilter,
    loadingMeters,
    loadingDetail,
    savingConfirm,
    onSearchLookupOptions,
    onOpenSearchLookupDropdown,
    onChangeFilter,
    onApplyFilter,
    onResetFilter,
    onSelectMeter,
    onSelectMeterWithUnsavedCheck,
    onChangeRegister,
    onChangeReactiveIndex,
    onChangeReactiveUnitPrice,
    onChangeNote,
    onSelectPhoto,
    onRemovePendingPhoto,
    onRemoveUploadedPhoto,
    onClearSelectedMeter,
    onSave
  };
}
