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
import { FORMAT_DATE_API, normalizeDateToApi } from 'utils/date';
import {
  parseFormattedNumber,
  parseVietnameseDecimalInput,
  toDecimalInputValue
} from 'utils/number-input';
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
    serialNo: row.serialNo || meterCode,
    customerCode: row.customerCode || '',
    customerName: row.customerName || '',
    address: row.customerAddress || row.address || '',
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
    newIndex: toDecimalInputValue(reading.newIndex),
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
    customerId: period.customerId ?? meter.customerId,
    meterCode: period.meterNumber || meter.meterCode,
    customerCode: period.customerCode || meter.customerCode,
    customerName: period.customerName || meter.customerName,
    address: period.customerAddress || meter.address,
    status: period.status ? getManualReadingStatus(period.status) : meter.status,
    registers: mapReadingsToRegisters(detail?.readings, meter.multiplier),
    reactiveIndex: toDecimalInputValue(period.reactiveEnergyIndex),
    note: period.note ?? '',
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
    note: '',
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

const getManualReadingValues = (meter?: ManualReadingMeter) => {
  if (!meter) return undefined;

  const readings = meter.registers.flatMap(({ tou, newIndex }) => {
    const value = parseVietnameseDecimalInput(newIndex);
    return value === undefined ? [] : [{ tou, newIndex: value }];
  });
  if (readings.length !== meter.registers.length) return undefined;

  const values = meter.registers.map(({ newIndex }) => newIndex.replace(/\./g, '').split(','));
  const scale = Math.max(...values.map(([, fraction = '']) => fraction.length));
  const sum = values.reduce(
    (total, [integer, fraction = '']) => total + BigInt(integer + fraction.padEnd(scale, '0')),
    BigInt(0)
  );
  const activeEnergyIndex = Number(`${sum}e-${scale}`);
  if (!Number.isFinite(activeEnergyIndex)) return undefined;

  return { readings, activeEnergyIndex };
};

export interface ManualMeterReadingOptions {
  scope?: 'customer' | 'feeder';
  feederId?: string;
  /** Kỳ của lô chốt EVN (mở từ danh sách lô); ngày dạng dd-MM-yyyy như API. */
  batchPeriod?: {
    periodCode?: string;
    periodNo?: string;
    periodFrom?: string;
    periodTo?: string;
    readingDate?: string;
  };
}

export default function useManualMeterReading(options: ManualMeterReadingOptions = {}) {
  const isFeederScope = options.scope === 'feeder';
  const objectUrlsRef = useRef<Set<string>>(new Set());
  const searchLookupRequestIdRef = useRef<number>(K_SIZE_0);
  const meterSearchRequestIdRef = useRef<number>(K_SIZE_0);
  const meterDetailRequestIdRef = useRef<number>(K_SIZE_0);
  const savingRef = useRef(false);
  const initialFilter = useMemo<ManualReadingFilter>(
    () =>
      isFeederScope
        ? {
            ...DEFAULT_FILTER,
            searchBy: 'FEEDER',
            customerCode: options.feederId || '',
            periodCode: options.batchPeriod?.periodCode || DEFAULT_FILTER.periodCode,
            periodNo: options.batchPeriod?.periodNo || DEFAULT_FILTER.periodNo,
            periodFrom: options.batchPeriod?.periodFrom || DEFAULT_FILTER.periodFrom,
            periodTo: options.batchPeriod?.periodTo || DEFAULT_FILTER.periodTo,
            readingDate: options.batchPeriod?.readingDate || DEFAULT_FILTER.readingDate
          }
        : DEFAULT_FILTER,
    [
      isFeederScope,
      options.feederId,
      options.batchPeriod?.periodCode,
      options.batchPeriod?.periodNo,
      options.batchPeriod?.periodFrom,
      options.batchPeriod?.periodTo,
      options.batchPeriod?.readingDate
    ]
  );
  const [filterDraft, setFilterDraft] = useState<ManualReadingFilter>(initialFilter);
  const [filterApplied, setFilterApplied] = useState<ManualReadingFilter>(initialFilter);
  const [meters, setMeters] = useState<ManualReadingMeter[]>([]);
  const [selectedMeterId, setSelectedMeterId] = useState<string>('');
  const [changedMeterIds, setChangedMeterIds] = useState<Set<string>>(new Set());
  const [loadingMeters, setLoadingMeters] = useState<boolean>(false);
  const [loadingDetail, setLoadingDetail] = useState<boolean>(false);
  const [detailLoadError, setDetailLoadError] = useState('');
  const [savingConfirm, setSavingConfirm] = useState<boolean>(false);
  const [searchLookupOptions, setSearchLookupOptions] = useState<AppSelectOption[]>([]);
  const [searchLookupSearch, setSearchLookupSearch] = useState<string>('');
  const [searchLookupLoading, setSearchLookupLoading] = useState<boolean>(false);
  const [selectedFeeder, setSelectedFeeder] = useState<Meter>();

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
        const lookupMeterType = isFeederScope ? METER_TYPE.FEEDER : METER_TYPE.CUSTOMER;
        const response = await meterServices.getMeterSearchList({
          page: K_SIZE_0,
          size: DEFAULT_PAGE_SIZE,
          meterCodeContains: normalizedSearch,
          filter: normalizedSearch,
          meterType: lookupMeterType
        });

        if (requestId !== searchLookupRequestIdRef.current) return;
        setSearchLookupLoading(false);

        if (hasApiError(response) || !response.data) {
          setSearchLookupOptions([]);
          return;
        }

        const meters = (response.data.items || [])
          .map(normalizeMeterSearchItem)
          .filter((meter): meter is Meter => Boolean(meter?.meterType === lookupMeterType));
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
  const manualReadingValues = useMemo(
    () => (isFeederScope ? undefined : getManualReadingValues(selectedMeter)),
    [isFeederScope, selectedMeter]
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
      if (
        !meter.meterCode ||
        !(isFeederScope ? appliedFilter.periodCode : appliedFilter.readingDate)
      ) {
        return;
      }

      const requestId = ++meterDetailRequestIdRef.current;
      setDetailLoadError('');
      setLoadingDetail(true);
      const showLoadError = (message: string) => {
        if (!isFeederScope) setDetailLoadError(message);
        setLoadingDetail(false);
        showToast({ type: TYPE_TOAST.ERROR, content: message });
      };

      const searchResponse = await manualMeterReadingServices.searchReadingPeriods({
        page: K_SIZE_0,
        size: DEFAULT_PAGE_SIZE,
        typeInput: '1',
        meterNumber: meter.meterCode,
        ...(isFeederScope
          ? { periodCode: appliedFilter.periodCode, periodNo: appliedFilter.periodNo }
          : { from: appliedFilter.readingDate, to: appliedFilter.readingDate })
      });
      if (requestId !== meterDetailRequestIdRef.current) return;

      if (hasApiError(searchResponse) || !searchResponse.data) {
        showLoadError(getErrorMessage(searchResponse, 'Tải kỳ ghi chỉ số thất bại'));
        return;
      }

      const periods = searchResponse.data.items ?? [];
      const period = isFeederScope
        ? periods[K_SIZE_0]
        : periods.find(
            ({ meterNumber, readingDate }) =>
              meterNumber === meter.meterCode &&
              normalizeDateToApi(readingDate) === appliedFilter.readingDate
          );
      if (!period?.id) {
        const preparedRows = isFeederScope
          ? await fetchPreparedRows(meter, appliedFilter)
          : undefined;
        if (requestId !== meterDetailRequestIdRef.current) return;
        setMeters((prev) =>
          updateMeter(prev, meter.id, (item) => mapPreparedToNewPeriodMeter(item, preparedRows))
        );
        setLoadingDetail(false);
        return;
      }

      const detailResponse = await manualMeterReadingServices.getReadingPeriod({ id: period.id });
      if (requestId !== meterDetailRequestIdRef.current) return;
      const detail =
        !hasApiError(detailResponse) && detailResponse.data?.period
          ? detailResponse.data
          : undefined;
      if (!isFeederScope && !detail) {
        showLoadError(getErrorMessage(detailResponse, 'Tải chi tiết chỉ số công tơ thất bại'));
        return;
      }

      const photoResponse = await manualMeterReadingServices.listReadingPhotos({
        periodId: period.id
      });
      if (requestId !== meterDetailRequestIdRef.current) return;

      const photos =
        !hasApiError(photoResponse) && Array.isArray(photoResponse.data)
          ? await loadPhotoPreviews(photoResponse.data)
          : undefined;
      if (requestId !== meterDetailRequestIdRef.current) {
        photos?.forEach((photo) => revokeObjectUrl(photo.previewUrl));
        return;
      }

      setMeters((prev) =>
        updateMeter(prev, meter.id, (item) =>
          mapPeriodDetailToMeter(item, detail || { period }, photos)
        )
      );
      setLoadingDetail(false);
    },
    [fetchPreparedRows, isFeederScope, loadPhotoPreviews, revokeObjectUrl]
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
    async (
      nextFilter: ManualReadingFilter,
      currentManualSelection?: { meterId: string; changedIds: ReadonlySet<string> }
    ) => {
      const requestId = meterSearchRequestIdRef.current + K_SIZE_1;
      meterSearchRequestIdRef.current = requestId;
      meterDetailRequestIdRef.current += K_SIZE_1;
      if (!currentManualSelection) setChangedMeterIds(new Set());
      setLoadingMeters(true);
      setLoadingDetail(false);
      setDetailLoadError('');
      const keyword = optionalValue(nextFilter.keyword);
      const searchValue = optionalValue(nextFilter.customerCode) || keyword;
      const response = isFeederScope
        ? await evnReadingBatchServices.metersByFeeder({ masterMeterId: nextFilter.customerCode })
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

      const rows = isFeederScope
        ? Array.isArray(response.data)
          ? response.data.filter((meter) => meter.meterType === METER_TYPE.CONG_TO_TONG)
          : []
        : !Array.isArray(response.data)
          ? response.data.items || []
          : [];
      const mappedMeters = rows.map(mapMeterSearchRowToManualMeter);
      const nextMeters = isFeederScope
        ? await fetchMeterStatuses(mappedMeters, nextFilter)
        : mappedMeters.map((meter) => ({ ...meter, status: 'NOT_ENTERED' as const }));
      if (requestId !== meterSearchRequestIdRef.current) return;
      setLoadingMeters(false);
      const nextSelectedMeter =
        nextMeters.find(({ id }) => id === currentManualSelection?.meterId) ?? nextMeters[K_SIZE_0];
      if (currentManualSelection) {
        setMeters((previous) =>
          nextMeters.map((meter) => previous.find(({ id }) => id === meter.id) || meter)
        );
      } else {
        setMeters(nextMeters);
      }

      setSelectedMeterId(nextSelectedMeter?.id || '');
      if (nextSelectedMeter && !currentManualSelection?.changedIds.has(nextSelectedMeter.id)) {
        await fetchMeterPeriod(nextSelectedMeter, nextFilter);
      }
    },
    [fetchMeterPeriod, fetchMeterStatuses, isFeederScope]
  );

  useEffect(() => {
    if (!isFeederScope || initialFilter.customerCode) {
      fetchMeters(initialFilter);
      return;
    }

    const loadFirstFeeder = async () => {
      setLoadingMeters(true);
      const response = await meterServices.getMeterSearchList({
        page: K_SIZE_0,
        size: DEFAULT_PAGE_SIZE,
        meterType: METER_TYPE.FEEDER
      });

      if (hasApiError(response) || !response.data?.items?.length) {
        setLoadingMeters(false);
        setMeters([]);
        setSelectedMeterId('');
        showToast({
          type: TYPE_TOAST.ERROR,
          content: getErrorMessage(response, 'Không tìm thấy lộ để nhập chỉ số')
        });
        return;
      }

      const feeders = (response.data.items || [])
        .map(normalizeMeterSearchItem)
        .filter(Boolean) as Meter[];
      const firstFeeder = feeders[K_SIZE_0];
      const feederId = String(firstFeeder?.id || firstFeeder?.meterId || '');
      if (!feederId) {
        setLoadingMeters(false);
        return;
      }

      const nextFilter = { ...initialFilter, customerCode: feederId };
      setSearchLookupOptions(
        feeders.map((meter) => ({
          value: String(meter.id || meter.meterId),
          label: [meter.meterCode, meter.customerName].filter(Boolean).join(' - '),
          data: meter
        }))
      );
      setFilterDraft(nextFilter);
      setFilterApplied(nextFilter);
      await fetchMeters(nextFilter);
    };

    void loadFirstFeeder();
  }, [fetchMeters, initialFilter, isFeederScope]);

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
        isFeederScope &&
        (key === 'periodCode' ||
          key === 'periodNo' ||
          key === 'periodFrom' ||
          key === 'periodTo' ||
          key === 'readingDate')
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
        meterDetailRequestIdRef.current += K_SIZE_1;
        setSelectedMeterId('');
        setLoadingMeters(false);
        setLoadingDetail(false);
        setDetailLoadError('');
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
      if (isFeederScope || key !== 'readingDate') clearStaleMeterData();
      setFilterDraft((prev) => ({ ...prev, [key]: value }));
    },
    [
      changedMeterIds,
      debouncedFetchSearchLookupOptions,
      filterApplied,
      filterDraft,
      isFeederScope,
      meters.length,
      reloadForPeriod
    ]
  );

  const onApplyFilter = useCallback(async () => {
    if (savingRef.current) return;
    if (!isFeederScope && !dayjs(filterDraft.readingDate, FORMAT_DATE_API, true).isValid()) {
      showToast({ type: TYPE_TOAST.ERROR, content: 'Vui lòng chọn ngày ghi chỉ số' });
      return;
    }

    setFilterApplied(filterDraft);
    await fetchMeters(
      filterDraft,
      !isFeederScope &&
        filterDraft.readingDate === filterApplied.readingDate &&
        filterDraft.searchBy === filterApplied.searchBy &&
        filterDraft.customerCode === filterApplied.customerCode
        ? { meterId: selectedMeterId, changedIds: changedMeterIds }
        : undefined
    );
  }, [changedMeterIds, fetchMeters, filterApplied, filterDraft, isFeederScope, selectedMeterId]);

  const onResetFilter = useCallback(async () => {
    if (savingRef.current) return;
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
      if (!isFeederScope && changedMeterIds.has(meterId)) {
        meterDetailRequestIdRef.current += K_SIZE_1;
        setLoadingDetail(false);
        setDetailLoadError('');
        return;
      }

      const meter = meters.find((item) => item.id === meterId);
      if (meter) {
        fetchMeterPeriod(meter, filterApplied);
      }
    },
    [changedMeterIds, fetchMeterPeriod, filterApplied, isFeederScope, meters]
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

  const onSelectPhotos = useCallback(
    (meterId: string, files: File[]) => {
      const meter = meters.find((item) => item.id === meterId);
      if (!meter) return;

      const validFiles = files.filter((file) => {
        if (!isValidUploadFileSize(file)) {
          showToast({
            type: TYPE_TOAST.ERROR,
            content: getUploadFileSizeError('ảnh chụp công tơ')
          });
          return false;
        }

        if (!['image/jpeg', 'image/png'].includes(file.type)) {
          showToast({ type: TYPE_TOAST.ERROR, content: 'Vui lòng chọn ảnh JPG hoặc PNG' });
          return false;
        }
        return true;
      });
      const remaining =
        MAX_READING_PHOTOS - meter.uploadedPhotos.length - meter.pendingPhotos.length;
      if (validFiles.length > remaining) {
        showToast({
          type: TYPE_TOAST.WARNING,
          content: `Chỉ được upload tối đa ${MAX_READING_PHOTOS} ảnh công tơ`
        });
      }

      const photos = validFiles.slice(0, remaining).map((file) => {
        const previewUrl = createObjectUrl(file);
        return { uid: previewUrl, name: file.name, file, previewUrl };
      });
      if (!photos.length) return;

      setMeters((previous) =>
        updateMeter(previous, meterId, (item) => ({
          ...item,
          status: item.status === 'SAVED' || item.status === 'CONFIRMED' ? 'DRAFT' : item.status,
          pendingPhotos: [...item.pendingPhotos, ...photos]
        }))
      );
      setChangedMeterIds((previous) => new Set(previous).add(meterId));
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
      const response = await manualMeterReadingServices.deleteReadingPhoto({ id });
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
        status: !isFeederScope && meter.periodId ? meter.status : 'NOT_ENTERED',
        registers: meter.registers.map((register) => ({ ...register, newIndex: '' })),
        reactiveIndex: '',
        reactiveUnitPrice: '',
        note: '',
        pendingPhotos: []
      }))
    );
    setChangedMeterIds((previous) => new Set(previous).add(selectedMeter.id));
  }, [isFeederScope, revokeObjectUrl, selectedMeter]);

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

  /**
   * Lô chốt EVN của lộ + kỳ đang chọn; chưa có thì tạo. Lô đã có mà khác ngày ghi / khoảng ngày thì
   * báo để người dùng chọn đúng kỳ của lô (BE cũng chặn vì kỳ ghi công tơ phải khớp lô).
   */
  const resolveFeederBatchId = useCallback(async (): Promise<number | undefined> => {
    const masterMeterId = filterApplied.customerCode;
    const periodNo = Number(filterApplied.periodNo);
    const search = await evnReadingBatchServices.search({
      masterMeterId,
      periodCode: filterApplied.periodCode,
      page: K_SIZE_0,
      size: 100
    });
    if (hasApiError(search)) {
      showToast({
        type: TYPE_TOAST.ERROR,
        content: getErrorMessage(search, 'Không tải được lô chốt của lộ')
      });
      return undefined;
    }

    const batch = (search.data?.items || []).find(
      (item) =>
        item.masterMeterId === masterMeterId &&
        item.periodCode === filterApplied.periodCode &&
        Number(item.periodNo || 1) === periodNo
    );
    if (batch) {
      const sameDates =
        batch.readingDate === filterApplied.readingDate &&
        (!batch.periodFrom || batch.periodFrom === filterApplied.periodFrom) &&
        (!batch.periodTo || batch.periodTo === filterApplied.periodTo);
      if (!sameDates) {
        showToast({
          type: TYPE_TOAST.ERROR,
          content: `Lộ đã có lô kỳ ${batch.periodCode} - Kỳ ${batch.periodNo || 1} (${
            batch.periodFrom || '?'
          } → ${batch.periodTo || '?'}, ngày ghi ${
            batch.readingDate || '?'
          }). Vui lòng chọn đúng khoảng ngày và ngày ghi của lô`
        });
        return undefined;
      }
      return batch.id;
    }

    const created = await evnReadingBatchServices.create({
      masterMeterId,
      periodCode: filterApplied.periodCode,
      periodNo,
      periodFrom: filterApplied.periodFrom,
      periodTo: filterApplied.periodTo,
      readingDate: filterApplied.readingDate
    });
    if (hasApiError(created) || !created.data?.id) {
      showToast({
        type: TYPE_TOAST.ERROR,
        content: getErrorMessage(created, 'Tạo lô chốt cho lộ thất bại')
      });
      return undefined;
    }
    return created.data.id;
  }, [
    filterApplied.customerCode,
    filterApplied.periodCode,
    filterApplied.periodFrom,
    filterApplied.periodNo,
    filterApplied.periodTo,
    filterApplied.readingDate
  ]);

  const saveMeterToServer = useCallback(
    async (meter: ManualReadingMeter, saveMode: ReadingPeriodSaveMode) => {
      if (hasUnsyncedFilter) {
        showToast({
          type: TYPE_TOAST.ERROR,
          content: 'Bộ lọc đã thay đổi. Vui lòng tìm kiếm lại trước khi lưu'
        });
        return false;
      }

      if (!isFeederScope) {
        let periodId = meter.periodId;
        let status = meter.status;
        if (!periodId || status !== 'SAVED') {
          const values = getManualReadingValues(meter);
          const reactiveEnergyIndex = parseVietnameseDecimalInput(meter.reactiveIndex);
          if (!values || (meter.reactiveIndex && reactiveEnergyIndex === undefined)) {
            showToast({ type: TYPE_TOAST.ERROR, content: 'Vui lòng nhập đủ chỉ số hợp lệ' });
            return false;
          }

          if (!dayjs(filterApplied.readingDate, FORMAT_DATE_API, true).isValid()) {
            showToast({ type: TYPE_TOAST.ERROR, content: 'Vui lòng chọn ngày ghi chỉ số' });
            return false;
          }

          const payload = {
            readingDate: filterApplied.readingDate,
            saveMode,
            ...values,
            note: meter.note
          };

          if (periodId) {
            const response = await manualMeterReadingServices.updateReadingPeriod({
              id: periodId,
              ...payload,
              reactiveEnergyIndex: reactiveEnergyIndex ?? null
            });
            if (hasApiError(response)) {
              showToast({
                type: TYPE_TOAST.ERROR,
                content: getErrorMessage(response, 'Cập nhật chỉ số công tơ thất bại')
              });
              return false;
            }
          } else {
            const customerId = meter.customerId ?? optionalValue(meter.customerCode);
            if (customerId === undefined) {
              showToast({
                type: TYPE_TOAST.ERROR,
                content: 'Không xác định được khách hàng của công tơ'
              });
              return false;
            }

            const response = await manualMeterReadingServices.createReadingPeriod({
              meterNumber: meter.meterCode,
              customerId,
              ...payload,
              reactiveEnergyIndex
            });
            if (hasApiError(response) || !response.data?.period?.id) {
              showToast({
                type: TYPE_TOAST.ERROR,
                content: getErrorMessage(response, 'Lưu chỉ số công tơ thất bại')
              });
              return false;
            }
            periodId = response.data.period.id;
          }
          status = saveMode;
        }

        const savedMeter = await uploadPendingPhoto({ ...meter, periodId, status }, periodId);
        setMeters((previous) => updateMeter(previous, meter.id, () => savedMeter));
        if (savedMeter.pendingPhotos.length) return false;

        showToast({
          type: TYPE_TOAST.SUCCESS,
          content: status === 'DRAFT' ? 'Đã lưu nháp chỉ số công tơ' : 'Đã lưu chỉ số công tơ'
        });
        return true;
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
      if (
        !periodInfo.from ||
        !periodInfo.to ||
        !filterApplied.readingDate ||
        !periodFrom.isValid() ||
        !periodTo.isValid() ||
        !periodTo.isAfter(periodFrom, 'day')
      ) {
        showToast({
          type: TYPE_TOAST.ERROR,
          content: 'Vui lòng chọn khoảng ngày hợp lệ trong kỳ ghi chỉ số'
        });
        return false;
      }

      const batchId = await resolveFeederBatchId();
      if (batchId === undefined) return false;

      const response = await evnReadingBatchServices.saveReadings({
        id: batchId,
        meters: [
          {
            meterNumber: meter.meterCode,
            reactiveIndex: toNumber(meter.reactiveIndex),
            readings: meter.registers.map((register) => ({
              tou: register.tou || register.id,
              oldIndex: register.oldIndex,
              newIndex: toNumber(register.newIndex) ?? K_SIZE_0
            }))
          }
        ]
      });
      const savedRow = response.data?.meters?.find((row) => row.meterNumber === meter.meterCode);
      if (hasApiError(response) || !savedRow?.periodId) {
        showToast({
          type: TYPE_TOAST.ERROR,
          content: getErrorMessage(response, 'Lưu chỉ số công tơ theo lộ thất bại')
        });
        return false;
      }

      const detail = await manualMeterReadingServices.getReadingPeriod({ id: savedRow.periodId });
      const savedMeter =
        hasApiError(detail) || !detail.data
          ? { ...meter, periodId: savedRow.periodId, status: 'SAVED' as const }
          : mapPeriodDetailToMeter(meter, detail.data);

      const meterWithPhotos = await uploadPendingPhoto(
        { ...savedMeter, pendingPhotos: meter.pendingPhotos },
        savedRow.periodId
      );
      setMeters((prev) => updateMeter(prev, meter.id, () => meterWithPhotos));

      showToast({
        type: TYPE_TOAST.SUCCESS,
        content: saveMode === 'DRAFT' ? 'Đã lưu nháp chỉ số công tơ' : 'Đã lưu chỉ số công tơ'
      });

      return true;
    },
    [
      filterApplied.periodFrom,
      filterApplied.periodTo,
      filterApplied.readingDate,
      hasUnsyncedFilter,
      isFeederScope,
      periodInfo.from,
      periodInfo.to,
      resolveFeederBatchId,
      uploadPendingPhoto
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
        title: saveMode === 'DRAFT' ? 'Lưu nháp chỉ số' : 'Xác nhận và Lưu',
        content:
          saveMode === 'DRAFT'
            ? 'Bạn có chắc chắn muốn lưu nháp chỉ số công tơ này?'
            : 'Bạn có chắc chắn muốn xác nhận và lưu chỉ số công tơ này?',
        type: TYPE_MESSAGE.CONFIRM,
        disableTouchOutSide: true,
        actions: [
          {
            title: saveMode === 'DRAFT' ? 'Lưu nháp' : 'Xác nhận và Lưu',
            type: TYPE_ACTION.PRIMARY,
            stopHide: true,
            onPress: async () => {
              if (savingRef.current) return;
              savingRef.current = true;
              setSavingConfirm(true);
              try {
                await saveSelectedChangedMeter(saveMode);
              } finally {
                savingRef.current = false;
                setSavingConfirm(false);
                hideDialog();
              }
            }
          },
          { title: 'Hủy', type: TYPE_ACTION.SECONDARY }
        ]
      });
    },
    [saveSelectedChangedMeter]
  );

  const onSelectMeterWithUnsavedCheck = useCallback(
    (meterId: string) => {
      if (meterId === selectedMeterId || savingRef.current) return;
      if (!isFeederScope) {
        onSelectMeter(meterId);
        return;
      }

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
      isFeederScope,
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
    manualActiveEnergyIndex: manualReadingValues?.activeEnergyIndex ?? K_SIZE_0,
    canSaveManualReading:
      Boolean(manualReadingValues) &&
      (selectedMeter?.status !== 'SAVED' || selectedMeter.pendingPhotos.length > 0),
    canSaveManualDraft: Boolean(
      selectedMeter && selectedMeter.status !== 'SAVED' && changedMeterIds.has(selectedMeter.id)
    ),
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
    detailLoadError,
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
    onSelectPhotos,
    onRemovePendingPhoto,
    onRemoveUploadedPhoto,
    onClearSelectedMeter,
    onSave
  };
}
